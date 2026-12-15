import { getApiBaseUrl, tokenStore } from '@/api/client';
import {
  APP_BUILD_ID,
  APP_VERSION,
  compareSemver,
  isVersionBelow,
  type DeployedVersionManifest,
  type UpgradeRequiredDetail,
} from '@/utils/appVersion';

export const INSTALL_ID_STORAGE_KEY = 'dovi_app_install_id';
export const CHECK_IN_THROTTLE_MS = 10 * 60 * 1000; // 10 minutes between periodic CHECK_IN heartbeats

export type BackendReleaseType = 'NORMAL' | 'IMPORTANT' | 'CRITICAL';
export type BackendNotificationStatus = 'PENDING' | 'PUBLISHED' | 'PAUSED';
export type TelemetryInstallStatus = 'BROWSER' | 'STANDALONE';
export type TelemetryPlatformCategory = 'ANDROID' | 'IOS' | 'DESKTOP' | 'OTHER';
export type TelemetryBrowserCategory =
  | 'CHROME'
  | 'SAFARI'
  | 'EDGE'
  | 'FIREFOX'
  | 'SAMSUNG'
  | 'IN_APP'
  | 'OTHER';
export type TelemetryEventType =
  | 'CHECK_IN'
  | 'UPDATE_DETECTED'
  | 'UPDATE_STARTED'
  | 'UPDATE_COMPLETED'
  | 'UPDATE_FAILED'
  | 'INSTALL_COMPLETED';

export interface BackendReleasePolicy {
  has_published_release: boolean;
  id?: string;
  latest_version: string | null;
  release_id: string | null;
  release_type: BackendReleaseType;
  release_notes: string;
  min_supported_version: string | null;
  is_mandatory: boolean;
  notification_status: BackendNotificationStatus;
  published_at: string | null;
  has_mandatory_critical: boolean;
}

export interface AppCheckInPayload {
  install_id: string;
  app_version: string;
  build_id: string;
  install_status: TelemetryInstallStatus;
  platform_category: TelemetryPlatformCategory;
  browser_category: TelemetryBrowserCategory;
  event: TelemetryEventType;
  error_code: string;
}

export interface MergedReleaseEvaluation {
  mergedManifest: DeployedVersionManifest | null;
  hasPolicyNewerVersion: boolean;
  isPolicyMandatoryCritical: boolean;
  policyCriticalDetail: UpgradeRequiredDetail | null;
}

let inMemoryInstallId: string | null = null;
let lastPeriodicCheckInAt = 0;

function generateAnonymousInstallId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // fallback below
  }
  return `dovi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Returns a persistent anonymous installation identifier (never tied to PII).
 * Distinguishes distinct browser/PWA installations cleanly for adoption metrics.
 */
export function getOrCreateInstallId(): string {
  if (inMemoryInstallId) return inMemoryInstallId;
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = localStorage.getItem(INSTALL_ID_STORAGE_KEY);
      if (existing && existing.length >= 8 && existing.length <= 64) {
        inMemoryInstallId = existing;
        return existing;
      }
      const created = generateAnonymousInstallId().slice(0, 64);
      localStorage.setItem(INSTALL_ID_STORAGE_KEY, created);
      inMemoryInstallId = created;
      return created;
    }
  } catch {
    // ignore storage restrictions
  }
  inMemoryInstallId = generateAnonymousInstallId().slice(0, 64);
  return inMemoryInstallId;
}

/**
 * Maps browser/device runtime signals to the coarse privacy-safe telemetry
 * categories accepted by POST /api/v1/releases/check-in/.
 */
export function detectTelemetryDeviceMeta(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0,
  standaloneOverride?: boolean
): {
  install_status: TelemetryInstallStatus;
  platform_category: TelemetryPlatformCategory;
  browser_category: TelemetryBrowserCategory;
} {
  const ua = (userAgent || '').toLowerCase();

  let isStandalone = Boolean(standaloneOverride);
  if (standaloneOverride === undefined && typeof window !== 'undefined') {
    try {
      const mediaStandalone =
        typeof window.matchMedia === 'function' &&
        (window.matchMedia('(display-mode: standalone)').matches ||
          window.matchMedia('(display-mode: fullscreen)').matches ||
          window.matchMedia('(display-mode: minimal-ui)').matches);
      const iosStandalone = (window.navigator as any)?.standalone === true;
      isStandalone = Boolean(mediaStandalone || iosStandalone);
    } catch {
      isStandalone = false;
    }
  }

  const isInApp =
    /fban|fbav|instagram|line\/|snapchat|tiktok|musical_ly|micromessenger|whatsapp/i.test(ua) ||
    (/; wv\)/.test(ua) && /android/.test(ua));
  const isIOS = /iphone|ipad|ipod/.test(ua) || (/macintosh/.test(ua) && maxTouchPoints > 1);
  const isAndroid = /android/.test(ua);

  let platform_category: TelemetryPlatformCategory = 'OTHER';
  if (isAndroid) platform_category = 'ANDROID';
  else if (isIOS) platform_category = 'IOS';
  else if (/windows|macintosh|linux|cros|x11/.test(ua)) platform_category = 'DESKTOP';

  let browser_category: TelemetryBrowserCategory = 'OTHER';
  if (isInApp) browser_category = 'IN_APP';
  else if (/samsungbrowser/.test(ua)) browser_category = 'SAMSUNG';
  else if (/edg\/|edga|edgios/.test(ua)) browser_category = 'EDGE';
  else if (/firefox|fxios/.test(ua)) browser_category = 'FIREFOX';
  else if (/chrome|crios|chromium/.test(ua)) browser_category = 'CHROME';
  else if (/safari/.test(ua)) browser_category = 'SAFARI';

  return {
    install_status: isStandalone ? 'STANDALONE' : 'BROWSER',
    platform_category,
    browser_category,
  };
}

/**
 * Fetches the authoritative administrator-published release policy from
 * GET /api/v1/releases/current/.
 *
 * Gracefully returns null on 404, timeout, or network failure so the storefront
 * continues operating smoothly even before the backend migration is deployed or
 * during Render cold starts.
 */
export async function fetchActiveReleasePolicy(timeoutMs = 6000): Promise<BackendReleasePolicy | null> {
  if (typeof fetch === 'undefined') return null;

  const base = getApiBaseUrl().replace(/\/+$/, '');
  const url = `${base}/api/v1/releases/current/?_ts=${Date.now()}`;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    if (!response.ok) return null;
    const data = (await response.json()) as Partial<BackendReleasePolicy>;
    if (typeof data?.has_published_release !== 'boolean') return null;
    return {
      has_published_release: data.has_published_release,
      id: data.id,
      latest_version: data.latest_version ?? null,
      release_id: data.release_id ?? null,
      release_type:
        data.release_type === 'CRITICAL' || data.release_type === 'IMPORTANT'
          ? data.release_type
          : 'NORMAL',
      release_notes: typeof data.release_notes === 'string' ? data.release_notes : '',
      min_supported_version: data.min_supported_version ?? null,
      is_mandatory: Boolean(data.is_mandatory),
      notification_status:
        data.notification_status === 'PUBLISHED' || data.notification_status === 'PAUSED'
          ? data.notification_status
          : 'PENDING',
      published_at: data.published_at ?? null,
      has_mandatory_critical: Boolean(data.has_mandatory_critical),
    };
  } catch {
    return null;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * Merges the live storefront /version.json build manifest with the authoritative
 * backend release policy (Normal / Important / Critical mandatory enforcement).
 */
export function mergeManifestWithReleasePolicy(
  manifest: DeployedVersionManifest | null,
  policy: BackendReleasePolicy | null,
  currentVersion: string = APP_VERSION
): MergedReleaseEvaluation {
  if (!policy || !policy.has_published_release) {
    return {
      mergedManifest: manifest,
      hasPolicyNewerVersion: false,
      isPolicyMandatoryCritical: false,
      policyCriticalDetail: null,
    };
  }

  const hasPolicyNewerVersion = Boolean(
    policy.latest_version && compareSemver(policy.latest_version, currentVersion) > 0
  );

  const isPolicyMandatoryCritical = Boolean(
    policy.has_mandatory_critical &&
      policy.is_mandatory &&
      policy.min_supported_version &&
      isVersionBelow(currentVersion, policy.min_supported_version)
  );

  const mappedReleaseType: DeployedVersionManifest['releaseType'] =
    isPolicyMandatoryCritical || policy.release_type === 'CRITICAL'
      ? 'critical'
      : policy.release_type === 'IMPORTANT'
      ? 'important'
      : 'normal';

  const baseManifest: DeployedVersionManifest | null = manifest
    ? {
        ...manifest,
        releaseType: mappedReleaseType,
        minSupportedVersion: policy.min_supported_version || manifest.minSupportedVersion,
        releaseNotes: policy.release_notes || manifest.releaseNotes,
      }
    : hasPolicyNewerVersion || isPolicyMandatoryCritical
    ? {
        version: policy.latest_version || policy.min_supported_version || currentVersion,
        buildId: policy.release_id || 'published',
        builtAt: policy.published_at || '',
        app: 'storefront',
        releaseType: mappedReleaseType,
        minSupportedVersion: policy.min_supported_version || undefined,
        releaseNotes: policy.release_notes || undefined,
      }
    : null;

  const policyCriticalDetail: UpgradeRequiredDetail | null = isPolicyMandatoryCritical
    ? {
        currentVersion,
        requiredVersion: policy.latest_version || policy.min_supported_version || undefined,
        minSupportedVersion: policy.min_supported_version || undefined,
        message:
          'A critical DOVI update is required to continue using protected shopping and checkout features safely.',
        releaseNotes: policy.release_notes || undefined,
        source: 'policy',
      }
    : null;

  return {
    mergedManifest: baseManifest,
    hasPolicyNewerVersion,
    isPolicyMandatoryCritical,
    policyCriticalDetail,
  };
}

/**
 * Builds the strictly privacy-conscious check-in payload (zero PII, zero tokens,
 * zero payment or personal account details).
 */
export function buildAppCheckInPayload(options?: {
  event?: TelemetryEventType;
  installStatus?: TelemetryInstallStatus;
  errorCode?: string;
}): AppCheckInPayload {
  const meta = detectTelemetryDeviceMeta(
    undefined,
    undefined,
    options?.installStatus === 'STANDALONE'
      ? true
      : options?.installStatus === 'BROWSER'
      ? false
      : undefined
  );

  return {
    install_id: getOrCreateInstallId(),
    app_version: APP_VERSION,
    build_id: APP_BUILD_ID,
    install_status: options?.installStatus || meta.install_status,
    platform_category: meta.platform_category,
    browser_category: meta.browser_category,
    event: options?.event || 'CHECK_IN',
    error_code: (options?.errorCode || '').slice(0, 64),
  };
}

/**
 * Sends a best-effort, privacy-conscious installation check-in or lifecycle event
 * to POST /api/v1/releases/check-in/. Never throws and never blocks shopping flows.
 */
export async function sendAppCheckIn(options?: {
  event?: TelemetryEventType;
  installStatus?: TelemetryInstallStatus;
  errorCode?: string;
  force?: boolean;
}): Promise<boolean> {
  if (typeof fetch === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  const eventType: TelemetryEventType = options?.event || 'CHECK_IN';
  const now = Date.now();
  if (eventType === 'CHECK_IN' && !options?.force && now - lastPeriodicCheckInAt < CHECK_IN_THROTTLE_MS) {
    return false;
  }

  const payload = buildAppCheckInPayload(options);
  const base = getApiBaseUrl().replace(/\/+$/, '');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  try {
    const token = tokenStore.get();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // anonymous check-in is valid
  }

  try {
    const response = await fetch(`${base}/api/v1/releases/check-in/`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      keepalive: true,
    });
    if (response.ok) {
      if (eventType === 'CHECK_IN') {
        lastPeriodicCheckInAt = now;
      }
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function __resetCheckInThrottleForTests(): void {
  lastPeriodicCheckInAt = 0;
  inMemoryInstallId = null;
}
