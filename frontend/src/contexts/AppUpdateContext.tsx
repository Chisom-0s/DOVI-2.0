import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  APP_BUILD_ID,
  APP_VERSION,
  UPGRADE_REQUIRED_EVENT,
  isNewerDeployedBuild,
  isProtectedTransactionRoute,
  isVersionBelow,
  type DeployedVersionManifest,
  type UpgradeRequiredDetail,
} from '@/utils/appVersion';
import { AppUpdateUI } from '@/components/common/AppUpdateUI';
import {
  fetchActiveReleasePolicy,
  mergeManifestWithReleasePolicy,
  sendAppCheckIn,
} from '@/api/releases';

export const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
export const UPDATE_MIN_CHECK_GAP_MS = 60 * 1000; // 1 minute throttle on focus/visibility
export const REMIND_LATER_COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes
export const UPDATE_ACTIVATION_TIMEOUT_MS = 15000;
export const UPDATE_CHANNEL_NAME = 'dovi-app-update-channel';

const LAST_RELOADED_BUILD_KEY = 'dovi_last_reloaded_build';
const JUST_UPDATED_VERSION_KEY = 'dovi_just_updated_version';
const REMIND_UNTIL_KEY = 'dovi_update_remind_until';
const MULTI_TAB_STORAGE_KEY = 'dovi_update_broadcast_event';

export type UpdateClassification = 'normal' | 'important' | 'critical';

export type AppUpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'preparing'
  | 'downloading'
  | 'installing'
  | 'activating'
  | 'verifying'
  | 'completed'
  | 'failed'
  | 'deferred-transaction';

export interface MeasurableProgress {
  loadedBytes: number;
  totalBytes: number;
  /** Strictly genuine percentage (0-99 during download; 100 ONLY once completed). Null when unmeasurable. */
  percent: number | null;
}

export interface AppUpdateContextValue {
  currentVersion: string;
  currentBuildId: string;
  availableManifest: DeployedVersionManifest | null;
  classification: UpdateClassification;
  status: AppUpdateStatus;
  statusMessage: string | null;
  errorMessage: string | null;
  isOfflineError: boolean;
  progress: MeasurableProgress;
  isUpdateModalOpen: boolean;
  isBannerVisible: boolean;
  isCriticalMandatory: boolean;
  isProtectedRouteActive: boolean;
  justUpdatedVersion: string | null;
  checkForUpdates: (options?: { manual?: boolean }) => Promise<boolean>;
  startUpdate: () => Promise<void>;
  remindMeLater: () => void;
  closeUpdateModal: () => void;
  dismissCompletedNotice: () => void;
}

declare global {
  interface Window {
    __doviSwRegistrationPromise?: Promise<ServiceWorkerRegistration | null>;
  }
}

interface BroadcastPayload {
  type: 'UPDATE_AVAILABLE' | 'UPDATE_ACTIVATING' | 'UPGRADE_REQUIRED';
  senderId: string;
  manifest?: DeployedVersionManifest;
  upgradeDetail?: UpgradeRequiredDetail;
  timestamp: number;
}

/**
 * Fetches /version.json with cache: 'no-store' and measures real byte transfer
 * progress when the response exposes a valid Content-Length header.
 */
export async function fetchVersionManifestWithProgress(
  onProgress?: (progress: MeasurableProgress) => void
): Promise<DeployedVersionManifest | null> {
  if (typeof fetch === 'undefined') return null;
  const response = await fetch(`/version.json?_ts=${Date.now()}`, {
    method: 'GET',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Version check failed (HTTP ${response.status})`);
  }

  const contentLengthHeader = response.headers?.get?.('content-length');
  const totalBytes = contentLengthHeader ? parseInt(contentLengthHeader, 10) : 0;

  if (response.body && typeof response.body.getReader === 'function' && totalBytes > 0) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loadedBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loadedBytes += value.byteLength;
        // Cap download percentage at 99% until full activation & verification complete
        const pct = Math.min(99, Math.round((loadedBytes / totalBytes) * 100));
        onProgress?.({ loadedBytes, totalBytes, percent: pct });
      }
    }

    const merged = new Uint8Array(loadedBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const text = new TextDecoder().decode(merged);
    return JSON.parse(text) as DeployedVersionManifest;
  }

  onProgress?.({ loadedBytes: 0, totalBytes: 0, percent: null });
  return (await response.json()) as DeployedVersionManifest;
}

const AppUpdateContext = createContext<AppUpdateContextValue | null>(null);

export function AppUpdateProvider({ children }: { children: React.ReactNode }) {
  const [availableManifest, setAvailableManifest] = useState<DeployedVersionManifest | null>(null);
  const [classification, setClassification] = useState<UpdateClassification>('normal');
  const [status, setStatus] = useState<AppUpdateStatus>('idle');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isOfflineError, setIsOfflineError] = useState(false);
  const [progress, setProgress] = useState<MeasurableProgress>({
    loadedBytes: 0,
    totalBytes: 0,
    percent: null,
  });
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [isBannerDismissed, setIsBannerDismissed] = useState(false);
  const [criticalDetail, setCriticalDetail] = useState<UpgradeRequiredDetail | null>(null);
  const [isProtectedRouteActive, setIsProtectedRouteActive] = useState<boolean>(() =>
    isProtectedTransactionRoute()
  );
  const [justUpdatedVersion, setJustUpdatedVersion] = useState<string | null>(() => {
    if (typeof sessionStorage === 'undefined') return null;
    try {
      const target = sessionStorage.getItem(JUST_UPDATED_VERSION_KEY);
      if (target) {
        sessionStorage.removeItem(JUST_UPDATED_VERSION_KEY);
        // Only show "Updated!" confirmation if the running version matches or exceeds the updated build
        if (target === APP_VERSION || target === APP_BUILD_ID) {
          return APP_VERSION;
        }
      }
    } catch {
      // ignore storage errors
    }
    return null;
  });

  const tabIdRef = useRef<string>(`tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const lastCheckAtRef = useRef<number>(0);
  const isCheckingRef = useRef<boolean>(false);
  const isUpdatingRef = useRef<boolean>(false);
  const hasReloadedRef = useRef<boolean>(false);
  const pendingSafeReloadRef = useRef<boolean>(false);
  const activationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const broadcastChannelRef = useRef<BroadcastChannel | null>(null);
  const lastReportedDetectedKeyRef = useRef<string | null>(null);
  const hasReportedPostUpdateRef = useRef<boolean>(false);

  const statusRef = useRef<AppUpdateStatus>(status);
  statusRef.current = status;
  const availableManifestRef = useRef<DeployedVersionManifest | null>(availableManifest);
  availableManifestRef.current = availableManifest;

  const isCriticalMandatory = Boolean(
    criticalDetail ||
      (classification === 'critical' &&
        availableManifest?.minSupportedVersion &&
        isVersionBelow(APP_VERSION, availableManifest.minSupportedVersion))
  );

  const clearActivationTimer = useCallback(() => {
    if (activationTimerRef.current !== null) {
      clearTimeout(activationTimerRef.current);
      activationTimerRef.current = null;
    }
  }, []);

  const broadcastToTabs = useCallback((payload: Omit<BroadcastPayload, 'senderId' | 'timestamp'>) => {
    const full: BroadcastPayload = {
      ...payload,
      senderId: tabIdRef.current,
      timestamp: Date.now(),
    };
    try {
      broadcastChannelRef.current?.postMessage(full);
    } catch {
      // ignore BroadcastChannel failures
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(MULTI_TAB_STORAGE_KEY, JSON.stringify(full));
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const performSafeSingleReload = useCallback((targetVersionOrBuild?: string) => {
    if (typeof window === 'undefined' || hasReloadedRef.current) return;

    // Never forcibly reload in the middle of an active checkout or payment!
    if (isProtectedTransactionRoute(window.location.pathname)) {
      pendingSafeReloadRef.current = true;
      setIsProtectedRouteActive(true);
      setStatus('deferred-transaction');
      setStatusMessage(
        'Update is ready. Finish your current checkout or payment step first—DOVI will refresh safely right afterward.'
      );
      return;
    }

    const currentManifest = availableManifestRef.current;
    const reloadKey = targetVersionOrBuild || currentManifest?.buildId || currentManifest?.version || 'latest';
    try {
      if (typeof sessionStorage !== 'undefined') {
        const alreadyReloaded = sessionStorage.getItem(LAST_RELOADED_BUILD_KEY);
        if (alreadyReloaded === reloadKey && reloadKey !== 'latest') {
          // Reload-loop guard: never loop repeatedly on the exact same build ID
          setStatus('completed');
          setStatusMessage('You are running the latest version of DOVI.');
          setProgress({ loadedBytes: 0, totalBytes: 0, percent: 100 });
          isUpdatingRef.current = false;
          return;
        }
        sessionStorage.setItem(LAST_RELOADED_BUILD_KEY, reloadKey);
        sessionStorage.setItem(
          JUST_UPDATED_VERSION_KEY,
          currentManifest?.version || APP_VERSION
        );
      }
    } catch {
      // ignore storage errors
    }

    hasReloadedRef.current = true;
    window.location.reload();
  }, []);

  const registerUpdateAvailable = useCallback(
    (
      manifest: DeployedVersionManifest | null,
      options?: { fromBroadcast?: boolean; swWaiting?: boolean }
    ) => {
      const nextClassification: UpdateClassification =
        manifest?.releaseType === 'critical'
          ? 'critical'
          : manifest?.releaseType === 'important'
          ? 'important'
          : 'normal';

      if (manifest) {
        setAvailableManifest(manifest);
      }

      setClassification((prev) => {
        if (prev === 'critical' || nextClassification === 'critical') return 'critical';
        if (prev === 'important' || nextClassification === 'important') return 'important';
        return 'normal';
      });

      // Respect "Remind Me Later" cooldown for non-critical banners
      let inRemindCooldown = false;
      try {
        const until = Number(sessionStorage.getItem(REMIND_UNTIL_KEY) || '0');
        inRemindCooldown = Number.isFinite(until) && until > Date.now();
      } catch {
        inRemindCooldown = false;
      }

      if (nextClassification === 'critical') {
        setIsBannerDismissed(false);
        setIsUpdateModalOpen(true);
      } else if (!inRemindCooldown) {
        setIsBannerDismissed(false);
      }

      if (statusRef.current === 'idle' || statusRef.current === 'checking') {
        setStatus('available');
        setStatusMessage(
          options?.swWaiting
            ? 'A newer version of DOVI is downloaded and ready to apply.'
            : 'A newer version of DOVI is available.'
        );
      }

      if (!options?.fromBroadcast && manifest) {
        broadcastToTabs({ type: 'UPDATE_AVAILABLE', manifest });
      }
    },
    [broadcastToTabs]
  );

  const checkForUpdates = useCallback(
    async (options?: { manual?: boolean }): Promise<boolean> => {
      const manual = Boolean(options?.manual);
      const now = Date.now();

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (manual) {
          setIsOfflineError(true);
          setErrorMessage('An internet connection is required to check for updates.');
          setStatus('failed');
        }
        return false;
      }

      if (isCheckingRef.current || isUpdatingRef.current) return false;
      if (!manual && lastCheckAtRef.current > 0 && now - lastCheckAtRef.current < UPDATE_MIN_CHECK_GAP_MS) {
        return false;
      }

      isCheckingRef.current = true;
      lastCheckAtRef.current = now;

      if (manual) {
        setStatus('checking');
        setErrorMessage(null);
        setIsOfflineError(false);
        setStatusMessage('Checking for a newer version of DOVI...');
      }

      try {
        let foundUpdate = false;

        // 1. Trigger controlled Service Worker update check (if registered)
        const reg = swRegRef.current;
        if (reg) {
          if (reg.waiting) {
            waitingWorkerRef.current = reg.waiting;
            foundUpdate = true;
          } else {
            try {
              await reg.update();
              if (reg.waiting) {
                waitingWorkerRef.current = reg.waiting;
                foundUpdate = true;
              }
            } catch {
              // SW update network error handled cleanly below
            }
          }
        }

        // 2. Fetch live /version.json AND backend release policy in parallel (never cached)
        const [manifestOutcome, policyOutcome] = await Promise.allSettled([
          fetchVersionManifestWithProgress(),
          fetchActiveReleasePolicy(),
        ]);

        const manifest = manifestOutcome.status === 'fulfilled' ? manifestOutcome.value : null;
        const policy = policyOutcome.status === 'fulfilled' ? policyOutcome.value : null;

        if (manifestOutcome.status === 'rejected' && !policy) {
          throw manifestOutcome.reason;
        }

        const {
          mergedManifest,
          hasPolicyNewerVersion,
          isPolicyMandatoryCritical,
          policyCriticalDetail,
        } = mergeManifestWithReleasePolicy(manifest, policy, APP_VERSION);

        const isNewer = isNewerDeployedBuild(mergedManifest, APP_VERSION, APP_BUILD_ID);

        if (isPolicyMandatoryCritical && policyCriticalDetail) {
          setCriticalDetail(policyCriticalDetail);
          registerUpdateAvailable(mergedManifest, { swWaiting: Boolean(waitingWorkerRef.current) });
          setStatusMessage(
            policyCriticalDetail.message ||
              'A critical DOVI update is required before continuing.'
          );
          setIsUpdateModalOpen(true);
          broadcastToTabs({ type: 'UPGRADE_REQUIRED', upgradeDetail: policyCriticalDetail });

          const detectedKey = `${mergedManifest?.version || policy?.latest_version || 'critical'}:${mergedManifest?.buildId || ''}`;
          if (lastReportedDetectedKeyRef.current !== detectedKey) {
            lastReportedDetectedKeyRef.current = detectedKey;
            void sendAppCheckIn({ event: 'UPDATE_DETECTED', force: true });
          }
          return true;
        }

        if (isNewer || hasPolicyNewerVersion || foundUpdate) {
          registerUpdateAvailable(mergedManifest, { swWaiting: Boolean(waitingWorkerRef.current) });
          const detectedKey = `${mergedManifest?.version || 'sw'}:${mergedManifest?.buildId || ''}`;
          if (lastReportedDetectedKeyRef.current !== detectedKey) {
            lastReportedDetectedKeyRef.current = detectedKey;
            void sendAppCheckIn({ event: 'UPDATE_DETECTED', force: true });
          }
          return true;
        }

        // Throttled periodic version check-in so admin adoption metrics reflect live active installations
        void sendAppCheckIn({ event: 'CHECK_IN' });

        if (manual && statusRef.current === 'checking') {
          setStatus('idle');
          setStatusMessage('DOVI is up to date.');
        }
        return false;
      } catch (err: any) {
        if (manual) {
          const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
          setIsOfflineError(offline);
          setErrorMessage(
            offline
              ? 'An internet connection is required to complete this update.'
              : 'Could not check for updates right now. Please try again.'
          );
          setStatus('failed');
        }
        return false;
      } finally {
        isCheckingRef.current = false;
      }
    },
    [registerUpdateAvailable]
  );

  const startUpdate = useCallback(async (): Promise<void> => {
    if (isUpdatingRef.current) {
      setIsUpdateModalOpen(true);
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsOfflineError(true);
      setErrorMessage('An internet connection is required to download and apply the DOVI update.');
      setStatus('failed');
      setIsUpdateModalOpen(true);
      return;
    }

    isUpdatingRef.current = true;
    clearActivationTimer();
    setIsOfflineError(false);
    setErrorMessage(null);
    setIsUpdateModalOpen(true);
    setProgress({ loadedBytes: 0, totalBytes: 0, percent: null });
    void sendAppCheckIn({ event: 'UPDATE_STARTED', force: true });

    try {
      // Stage 1: Preparing & verifying deployed build manifest (with genuine byte progress if exposed)
      setStatus('preparing');
      setStatusMessage('Preparing the new version of DOVI...');

      setStatus('downloading');
      setStatusMessage('Downloading latest application information...');
      const latestManifest = await fetchVersionManifestWithProgress((p) => {
        setProgress(p);
      });
      if (latestManifest) {
        setAvailableManifest(latestManifest);
      }

      // Stage 2: Check for waiting or newly installing Service Worker
      const reg = swRegRef.current;
      if (reg && !waitingWorkerRef.current) {
        setStatus('installing');
        setProgress({ loadedBytes: 0, totalBytes: 0, percent: null });
        setStatusMessage('Installing the updated Service Worker...');
        try {
          await reg.update();
        } catch {
          // continue cleanly
        }
        if (reg.waiting) {
          waitingWorkerRef.current = reg.waiting;
        } else if (reg.installing) {
          const installingWorker = reg.installing;
          await new Promise<void>((resolve) => {
            const timeout = setTimeout(resolve, 8000);
            installingWorker.addEventListener('statechange', () => {
              if (installingWorker.state === 'installed' || installingWorker.state === 'activated' || installingWorker.state === 'redundant') {
                clearTimeout(timeout);
                resolve();
              }
            });
          });
          if (reg.waiting) {
            waitingWorkerRef.current = reg.waiting;
          }
        }
      }

      // Stage 3: Controlled activation
      setStatus('activating');
      setProgress({ loadedBytes: 0, totalBytes: 0, percent: null });
      setStatusMessage('Activating the new version of DOVI...');

      broadcastToTabs({
        type: 'UPDATE_ACTIVATING',
        manifest: latestManifest || availableManifest || undefined,
      });

      const waitingWorker = waitingWorkerRef.current || reg?.waiting || null;
      if (waitingWorker) {
        // Watchdog ensures the customer is NEVER trapped permanently in "Activating"
        activationTimerRef.current = setTimeout(() => {
          activationTimerRef.current = null;
          isUpdatingRef.current = false;
          if (!hasReloadedRef.current && statusRef.current === 'activating') {
            setStatus('verifying');
            setStatusMessage('Verifying the new version...');
            performSafeSingleReload(latestManifest?.buildId || latestManifest?.version);
          }
        }, UPDATE_ACTIVATION_TIMEOUT_MS);

        waitingWorker.postMessage({ type: 'SKIP_WAITING' });
        return;
      }

      // If no SW waiting worker exists (e.g. SW unsupported or fresh network build), verify and reload cleanly
      setStatus('verifying');
      setStatusMessage('Verifying and loading the updated version...');
      isUpdatingRef.current = false;
      performSafeSingleReload(latestManifest?.buildId || latestManifest?.version);
    } catch (err: any) {
      clearActivationTimer();
      isUpdatingRef.current = false;
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      setIsOfflineError(offline);
      setErrorMessage(
        offline
          ? 'Your internet connection dropped during the update. Reconnect and tap Retry.'
          : 'The update could not be completed right now. Your current version of DOVI is still safe to use.'
      );
      setStatus('failed');
      void sendAppCheckIn({
        event: 'UPDATE_FAILED',
        errorCode: offline ? 'OFFLINE' : 'UPDATE_ACTIVATION_FAILED',
        force: true,
      });
    }
  }, [availableManifest, broadcastToTabs, clearActivationTimer, performSafeSingleReload]);

  const remindMeLater = useCallback(() => {
    if (isCriticalMandatory) return; // Critical mandatory updates cannot be dismissed indefinitely
    setIsBannerDismissed(true);
    setIsUpdateModalOpen(false);
    try {
      sessionStorage.setItem(REMIND_UNTIL_KEY, String(Date.now() + REMIND_LATER_COOLDOWN_MS));
    } catch {
      // ignore
    }
  }, [isCriticalMandatory]);

  const closeUpdateModal = useCallback(() => {
    // Allow closing non-critical modals cleanly at any time; for critical updates allow hiding ONLY if on active checkout/payment
    if (isCriticalMandatory && !isProtectedRouteActive && status !== 'completed') {
      return;
    }
    setIsUpdateModalOpen(false);
  }, [isCriticalMandatory, isProtectedRouteActive, status]);

  const dismissCompletedNotice = useCallback(() => {
    setJustUpdatedVersion(null);
  }, []);

  // Report post-reload UPDATE_COMPLETED once when a freshly updated build starts cleanly
  useEffect(() => {
    if (justUpdatedVersion && !hasReportedPostUpdateRef.current) {
      hasReportedPostUpdateRef.current = true;
      void sendAppCheckIn({ event: 'UPDATE_COMPLETED', force: true });
    }
  }, [justUpdatedVersion]);

  // Attach to single root Service Worker registration, multi-tab BroadcastChannel, 426 events, and route checks
  useEffect(() => {
    if (typeof window === 'undefined') return;

    // 1. Multi-tab coordination via BroadcastChannel + storage fallback
    const handleIncomingBroadcast = (payload: BroadcastPayload | null) => {
      if (!payload || payload.senderId === tabIdRef.current) return;
      if (payload.type === 'UPDATE_AVAILABLE' && payload.manifest) {
        registerUpdateAvailable(payload.manifest, { fromBroadcast: true });
      } else if (payload.type === 'UPDATE_ACTIVATING') {
        if (isProtectedTransactionRoute(window.location.pathname)) {
          pendingSafeReloadRef.current = true;
          setIsProtectedRouteActive(true);
          setStatus('deferred-transaction');
          setStatusMessage(
            'A new version of DOVI was activated in another tab. Finish your current checkout/payment step and we will refresh safely.'
          );
        } else {
          performSafeSingleReload(payload.manifest?.buildId || payload.manifest?.version);
        }
      } else if (payload.type === 'UPGRADE_REQUIRED' && payload.upgradeDetail) {
        setCriticalDetail(payload.upgradeDetail);
        setClassification('critical');
        setStatus('available');
        setStatusMessage(payload.upgradeDetail.message || 'A critical DOVI update is required.');
        setIsUpdateModalOpen(true);
      }
    };

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const channel = new BroadcastChannel(UPDATE_CHANNEL_NAME);
        channel.onmessage = (event: MessageEvent) => {
          handleIncomingBroadcast(event.data as BroadcastPayload);
        };
        broadcastChannelRef.current = channel;
      } catch {
        broadcastChannelRef.current = null;
      }
    }

    const handleStorageBroadcast = (e: StorageEvent) => {
      if (e.key !== MULTI_TAB_STORAGE_KEY || !e.newValue) return;
      try {
        handleIncomingBroadcast(JSON.parse(e.newValue));
      } catch {
        // ignore
      }
    };
    window.addEventListener('storage', handleStorageBroadcast);

    // 2. Backend HTTP 426 Upgrade Required listener (Stage B readiness)
    const handleUpgradeRequired = (event: Event) => {
      const detail = (event as CustomEvent<UpgradeRequiredDetail>).detail;
      if (!detail) return;
      setCriticalDetail(detail);
      setClassification('critical');
      setStatus('available');
      setErrorMessage(null);
      setStatusMessage(
        detail.message || 'A critical update is required before using protected shopping features.'
      );
      setIsUpdateModalOpen(true);
      broadcastToTabs({ type: 'UPGRADE_REQUIRED', upgradeDetail: detail });
    };
    window.addEventListener(UPGRADE_REQUIRED_EVENT, handleUpgradeRequired);

    // 3. Controlled Service Worker registration listener (reusing single index.html registration)
    let isMounted = true;
    const attachSwRegistration = (reg: ServiceWorkerRegistration | null) => {
      if (!isMounted || !reg) return;
      swRegRef.current = reg;

      const handleWaitingWorker = (worker: ServiceWorker | null) => {
        if (!worker) return;
        waitingWorkerRef.current = worker;
        registerUpdateAvailable(availableManifestRef.current, { swWaiting: true });
      };

      if (reg.waiting) {
        handleWaitingWorker(reg.waiting);
      }

      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          // Only treat as an update when an existing controller was already managing the page
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            handleWaitingWorker(newWorker);
          }
        });
      });
    };

    if ('serviceWorker' in navigator) {
      const regPromise =
        window.__doviSwRegistrationPromise ||
        navigator.serviceWorker.getRegistration('/').then((r) => r || null);
      void regPromise.then(attachSwRegistration).catch(() => {});

      const handleControllerChange = () => {
        clearActivationTimer();
        setStatus('verifying');
        setStatusMessage('New version activated. Finishing up...');
        const currentManifest = availableManifestRef.current;
        performSafeSingleReload(currentManifest?.buildId || currentManifest?.version);
      };
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

      // 4. Periodic, focus, visibility, online, and route-transition checks
      const initialCheckTimer = setTimeout(() => {
        void checkForUpdates({ manual: false });
      }, 4000);

      const periodicTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        void checkForUpdates({ manual: false });
      }, UPDATE_CHECK_INTERVAL_MS);

      const handleFocusOrVisible = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        const onProtected = isProtectedTransactionRoute(window.location.pathname);
        setIsProtectedRouteActive(onProtected);
        if (!onProtected && pendingSafeReloadRef.current) {
          pendingSafeReloadRef.current = false;
          performSafeSingleReload();
          return;
        }
        void checkForUpdates({ manual: false });
      };

      const handleOnline = () => {
        setIsOfflineError(false);
        void checkForUpdates({ manual: false });
      };

      // Check route changes cleanly (popstate + low-cost history observer via click/hashchange)
      const handleRouteCheck = () => {
        const onProtected = isProtectedTransactionRoute(window.location.pathname);
        setIsProtectedRouteActive(onProtected);
        if (!onProtected && pendingSafeReloadRef.current) {
          pendingSafeReloadRef.current = false;
          performSafeSingleReload();
        }
      };

      window.addEventListener('focus', handleFocusOrVisible);
      document.addEventListener('visibilitychange', handleFocusOrVisible);
      window.addEventListener('online', handleOnline);
      window.addEventListener('popstate', handleRouteCheck);

      return () => {
        isMounted = false;
        clearTimeout(initialCheckTimer);
        clearInterval(periodicTimer);
        clearActivationTimer();
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
        window.removeEventListener('focus', handleFocusOrVisible);
        document.removeEventListener('visibilitychange', handleFocusOrVisible);
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('popstate', handleRouteCheck);
        window.removeEventListener('storage', handleStorageBroadcast);
        window.removeEventListener(UPGRADE_REQUIRED_EVENT, handleUpgradeRequired);
        try {
          broadcastChannelRef.current?.close();
        } catch {
          // ignore
        }
      };
    }

    return () => {
      isMounted = false;
      clearActivationTimer();
      window.removeEventListener('storage', handleStorageBroadcast);
      window.removeEventListener(UPGRADE_REQUIRED_EVENT, handleUpgradeRequired);
      try {
        broadcastChannelRef.current?.close();
      } catch {
        // ignore
      }
    };
  }, [
    broadcastToTabs,
    checkForUpdates,
    clearActivationTimer,
    performSafeSingleReload,
    registerUpdateAvailable,
  ]);

  const isBannerVisible =
    !isUpdateModalOpen &&
    !isBannerDismissed &&
    (status === 'available' || status === 'deferred-transaction') &&
    !isCriticalMandatory;

  const value = useMemo<AppUpdateContextValue>(
    () => ({
      currentVersion: APP_VERSION,
      currentBuildId: APP_BUILD_ID,
      availableManifest,
      classification,
      status,
      statusMessage,
      errorMessage,
      isOfflineError,
      progress,
      isUpdateModalOpen,
      isBannerVisible,
      isCriticalMandatory,
      isProtectedRouteActive,
      justUpdatedVersion,
      checkForUpdates,
      startUpdate,
      remindMeLater,
      closeUpdateModal,
      dismissCompletedNotice,
    }),
    [
      availableManifest,
      classification,
      status,
      statusMessage,
      errorMessage,
      isOfflineError,
      progress,
      isUpdateModalOpen,
      isBannerVisible,
      isCriticalMandatory,
      isProtectedRouteActive,
      justUpdatedVersion,
      checkForUpdates,
      startUpdate,
      remindMeLater,
      closeUpdateModal,
      dismissCompletedNotice,
    ]
  );

  return (
    <AppUpdateContext.Provider value={value}>
      {children}
      <AppUpdateUI
        currentVersion={APP_VERSION}
        availableManifest={availableManifest}
        criticalDetail={criticalDetail}
        status={status}
        statusMessage={statusMessage}
        errorMessage={errorMessage}
        isOfflineError={isOfflineError}
        progress={progress}
        isUpdateModalOpen={isUpdateModalOpen}
        isBannerVisible={isBannerVisible}
        isCriticalMandatory={isCriticalMandatory}
        isProtectedRouteActive={isProtectedRouteActive}
        justUpdatedVersion={justUpdatedVersion}
        onStartUpdate={() => {
          void startUpdate();
        }}
        onRemindLater={remindMeLater}
        onCloseModal={closeUpdateModal}
        onDismissCompleted={dismissCompletedNotice}
      />
    </AppUpdateContext.Provider>
  );
}

export function useAppUpdate(): AppUpdateContextValue {
  const ctx = useContext(AppUpdateContext) as AppUpdateContextValue | null;
  if (!ctx) {
    throw new Error('useAppUpdate must be used within an AppUpdateProvider');
  }
  return ctx;
}
