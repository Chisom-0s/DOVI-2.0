import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { usePromptEngine } from '@/contexts/PromptEngineContext';

export const PWA_INSTALLED_STORAGE_KEY = 'dovi_pwa_installed';

export type PWAInstallState = 'UNAVAILABLE' | 'AVAILABLE' | 'INSTALLED';
export type PWAPlatform = 'ios-safari' | 'ios-other' | 'android' | 'desktop' | 'in-app';
export type PWAGuideMode = 'ios-safari' | 'ios-other' | 'manual' | 'in-app';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export interface TriggerInstallResult {
  outcome: 'accepted' | 'dismissed' | 'guide-opened' | 'already-installed' | 'busy';
}

export interface PWAInstallContextValue {
  pwaState: PWAInstallState;
  isIOS: boolean;
  isStandalone: boolean;
  isInstalled: boolean;
  canPromptInstall: boolean;
  isPrompting: boolean;
  platform: PWAPlatform;
  isGuideOpen: boolean;
  guideMode: PWAGuideMode;
  triggerInstall: () => Promise<TriggerInstallResult>;
  openInstallGuide: (mode?: PWAGuideMode) => void;
  closeInstallGuide: () => void;
}

export function detectPWAPlatform(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0
): { platform: PWAPlatform; isIOSSafari: boolean; isIOSDevice: boolean } {
  const ua = (userAgent || '').toLowerCase();

  // Detect common social/messaging in-app browsers (WhatsApp, Instagram, Facebook, TikTok, Line, Snapchat)
  const isInAppBrowser =
    /fban|fbav|instagram|line\/|snapchat|tiktok|musical_ly|micromessenger|whatsapp/i.test(ua) ||
    (/; wv\)/.test(ua) && /android/.test(ua));

  const isIPhoneIPodIPad = /iphone|ipad|ipod/.test(ua);
  // iPadOS 13+ identifies as Macintosh with touch points
  const isIPadOSDesktopUA = /macintosh/.test(ua) && maxTouchPoints > 1;
  const isIOSDevice = isIPhoneIPodIPad || isIPadOSDesktopUA;

  const isSafari =
    /safari/.test(ua) &&
    !/chrome|crios|fxios|edgios|edga|opera|opios|ucbrowser|samsungbrowser|duckduckgo/.test(ua);

  if (isInAppBrowser) {
    return { platform: 'in-app', isIOSSafari: false, isIOSDevice };
  }
  if (isIOSDevice && isSafari) {
    return { platform: 'ios-safari', isIOSSafari: true, isIOSDevice: true };
  }
  if (isIOSDevice) {
    return { platform: 'ios-other', isIOSSafari: false, isIOSDevice: true };
  }
  if (/android/.test(ua)) {
    return { platform: 'android', isIOSSafari: false, isIOSDevice: false };
  }
  return { platform: 'desktop', isIOSSafari: false, isIOSDevice: false };
}

export function checkStandaloneDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const mediaStandalone =
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches);
    const iosStandalone = (window.navigator as any)?.standalone === true;
    return Boolean(mediaStandalone || iosStandalone);
  } catch {
    return false;
  }
}

const PWAInstallContext = createContext<PWAInstallContextValue | null>(null);

function PWAInstallGuideModal({
  isOpen,
  mode,
  platform,
  onClose,
}: {
  isOpen: boolean;
  mode: PWAGuideMode;
  platform: PWAPlatform;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isIOSSafari = mode === 'ios-safari';
  const isIOSOther = mode === 'ios-other';
  const isInApp = mode === 'in-app';

  const heading = isIOSSafari
    ? 'Install DOVI on iPhone & iPad'
    : isIOSOther
    ? 'Install DOVI on iOS'
    : isInApp
    ? 'Open in Your Browser to Install'
    : 'Install the DOVI App';

  const intro = isIOSSafari
    ? 'Follow these 3 quick steps in Safari to add DOVI to your Home Screen:'
    : isIOSOther
    ? 'Your iOS browser does not trigger automatic app install prompts. You can still add DOVI in seconds:'
    : isInApp
    ? 'In-app browsers do not support direct app installation. Open DOVI in Chrome or Safari first:'
    : platform === 'android'
    ? 'Your browser did not display an automatic prompt yet. Install DOVI directly from your browser menu:'
    : 'Install DOVI for faster shopping and instant access from your desktop or home screen:';

  return (
    <div
      className="dovi-pwa-modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="dovi-pwa-guide-title"
    >
      <div
        className="dovi-pwa-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="dovi-pwa-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            <img
              src="/logo-192.png"
              alt="DOVI App Icon"
              className="dovi-pwa-modal-icon"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/logo.jpg?v=2';
              }}
            />
            <div style={{ minWidth: 0 }}>
              <h3 id="dovi-pwa-guide-title" className="dovi-pwa-modal-title">
                {heading}
              </h3>
              <p className="dovi-pwa-modal-brand">Dovi Marketplace · Official Web App</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="dovi-pwa-modal-close"
            aria-label="Close installation instructions"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <p className="dovi-pwa-modal-intro">{intro}</p>

        {/* Browser-Specific Visual Steps */}
        <ol className="dovi-pwa-steps-list">
          {isIOSSafari ? (
            <>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">1</span>
                <div className="dovi-pwa-step-text">
                  Tap the{' '}
                  <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', verticalAlign: 'middle' }}>
                    Share
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ff7a00" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                      <polyline points="16 6 12 2 8 6" />
                      <line x1="12" y1="2" x2="12" y2="15" />
                    </svg>
                  </strong>{' '}
                  button in Safari&apos;s toolbar.
                </div>
              </li>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">2</span>
                <div className="dovi-pwa-step-text">
                  Scroll down the share sheet and tap <strong>&ldquo;Add to Home Screen&rdquo;</strong>.
                </div>
              </li>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">3</span>
                <div className="dovi-pwa-step-text">
                  Tap <strong>&ldquo;Add&rdquo;</strong> in the top-right corner to place DOVI on your Home Screen.
                </div>
              </li>
            </>
          ) : isIOSOther ? (
            <>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">1</span>
                <div className="dovi-pwa-step-text">
                  Tap the <strong>Share</strong> icon in your browser&apos;s address bar, or open <strong>dovishop.com</strong> in <strong>Safari</strong>.
                </div>
              </li>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">2</span>
                <div className="dovi-pwa-step-text">
                  Select <strong>&ldquo;Add to Home Screen&rdquo;</strong> from the menu.
                </div>
              </li>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">3</span>
                <div className="dovi-pwa-step-text">
                  Tap <strong>&ldquo;Add&rdquo;</strong> to finish installing the DOVI app.
                </div>
              </li>
            </>
          ) : isInApp ? (
            <>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">1</span>
                <div className="dovi-pwa-step-text">
                  Tap the <strong>menu (&hellip; or &#8942;)</strong> button in the corner of this screen.
                </div>
              </li>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">2</span>
                <div className="dovi-pwa-step-text">
                  Choose <strong>&ldquo;Open in Chrome&rdquo;</strong> or <strong>&ldquo;Open in Safari&rdquo;</strong>.
                </div>
              </li>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">3</span>
                <div className="dovi-pwa-step-text">
                  Tap <strong>Get App</strong> again to install DOVI directly on your device.
                </div>
              </li>
            </>
          ) : platform === 'android' ? (
            <>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">1</span>
                <div className="dovi-pwa-step-text">
                  Tap the browser menu icon <strong>(&#8942;)</strong> in the top-right corner of Chrome or Edge.
                </div>
              </li>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">2</span>
                <div className="dovi-pwa-step-text">
                  Tap <strong>&ldquo;Install app&rdquo;</strong> or <strong>&ldquo;Add to Home screen&rdquo;</strong>.
                </div>
              </li>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">3</span>
                <div className="dovi-pwa-step-text">
                  Confirm <strong>&ldquo;Install&rdquo;</strong> to add DOVI to your apps.
                </div>
              </li>
            </>
          ) : (
            <>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">1</span>
                <div className="dovi-pwa-step-text">
                  In <strong>Chrome</strong> or <strong>Edge</strong>, click the <strong>Install icon</strong> in the right side of the address bar (or open the browser menu).
                </div>
              </li>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">2</span>
                <div className="dovi-pwa-step-text">
                  Select <strong>&ldquo;Install Dovi Marketplace&rdquo;</strong> or <strong>&ldquo;Add to Dock&rdquo;</strong> (macOS Safari File menu).
                </div>
              </li>
              <li className="dovi-pwa-step-item">
                <span className="dovi-pwa-step-num">3</span>
                <div className="dovi-pwa-step-text">
                  Click <strong>&ldquo;Install&rdquo;</strong> to launch DOVI in its own app window.
                </div>
              </li>
            </>
          )}
        </ol>

        <div className="dovi-pwa-modal-footer">
          <button type="button" onClick={onClose} className="dovi-pwa-modal-done-btn">
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}

export function PWAInstallProvider({ children }: { children: React.ReactNode }) {
  const { registerEligibility, acceptPrompt, dismissPrompt } = usePromptEngine();

  const platformInfo = useMemo(() => detectPWAPlatform(), []);
  const [isStandalone, setIsStandalone] = useState<boolean>(() => checkStandaloneDisplayMode());
  const [pwaState, setPwaState] = useState<PWAInstallState>(() => {
    if (checkStandaloneDisplayMode()) return 'INSTALLED';
    return 'UNAVAILABLE';
  });
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isPrompting, setIsPrompting] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [guideMode, setGuideMode] = useState<PWAGuideMode>(() => {
    if (platformInfo.platform === 'ios-safari') return 'ios-safari';
    if (platformInfo.platform === 'ios-other') return 'ios-other';
    if (platformInfo.platform === 'in-app') return 'in-app';
    return 'manual';
  });

  const isPromptingRef = useRef(false);

  // Sync standalone display mode and global beforeinstallprompt / appinstalled listeners once at app root
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const standaloneNow = checkStandaloneDisplayMode();
    if (standaloneNow) {
      setIsStandalone(true);
      setPwaState('INSTALLED');
      try {
        localStorage.setItem(PWA_INSTALLED_STORAGE_KEY, 'true');
      } catch {
        // ignore storage errors
      }
      registerEligibility('pwa', false);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      // If the browser fires beforeinstallprompt, the app is installable (not currently installed)
      try {
        localStorage.removeItem(PWA_INSTALLED_STORAGE_KEY);
      } catch {
        // ignore
      }
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setIsStandalone(false);
      setPwaState('AVAILABLE');
    };

    const handleAppInstalled = () => {
      try {
        localStorage.setItem(PWA_INSTALLED_STORAGE_KEY, 'true');
      } catch {
        // ignore
      }
      setDeferredPrompt(null);
      setPwaState('INSTALLED');
      setIsGuideOpen(false);
      acceptPrompt('pwa');
      registerEligibility('pwa', false);
    };

    let standaloneMedia: MediaQueryList | null = null;
    const handleDisplayModeChange = () => {
      if (checkStandaloneDisplayMode()) {
        setIsStandalone(true);
        setPwaState('INSTALLED');
        registerEligibility('pwa', false);
      }
    };

    if (typeof window.matchMedia === 'function') {
      standaloneMedia = window.matchMedia('(display-mode: standalone)');
      if (typeof standaloneMedia.addEventListener === 'function') {
        standaloneMedia.addEventListener('change', handleDisplayModeChange);
      }
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      if (standaloneMedia && typeof standaloneMedia.removeEventListener === 'function') {
        standaloneMedia.removeEventListener('change', handleDisplayModeChange);
      }
    };
  }, [acceptPrompt, registerEligibility]);

  // Keep existing PromptEngine eligibility in sync without interfering with existing PWA prompt flow
  useEffect(() => {
    if (pwaState === 'INSTALLED' || isStandalone) {
      registerEligibility('pwa', false);
    } else if (pwaState === 'AVAILABLE' || platformInfo.isIOSSafari) {
      registerEligibility('pwa', true);
    } else {
      registerEligibility('pwa', false);
    }
  }, [pwaState, isStandalone, platformInfo.isIOSSafari, registerEligibility]);

  const openInstallGuide = useCallback(
    (mode?: PWAGuideMode) => {
      if (mode) {
        setGuideMode(mode);
      } else if (platformInfo.platform === 'ios-safari') {
        setGuideMode('ios-safari');
      } else if (platformInfo.platform === 'ios-other') {
        setGuideMode('ios-other');
      } else if (platformInfo.platform === 'in-app') {
        setGuideMode('in-app');
      } else {
        setGuideMode('manual');
      }
      setIsGuideOpen(true);
    },
    [platformInfo.platform]
  );

  const closeInstallGuide = useCallback(() => {
    setIsGuideOpen(false);
  }, []);

  const triggerInstall = useCallback(async (): Promise<TriggerInstallResult> => {
    if (isStandalone || pwaState === 'INSTALLED') {
      return { outcome: 'already-installed' };
    }

    if (isPromptingRef.current) {
      return { outcome: 'busy' };
    }

    // iOS Safari & iOS browsers cannot call beforeinstallprompt -> open tailored instruction sheet
    if (platformInfo.isIOSSafari) {
      openInstallGuide('ios-safari');
      return { outcome: 'guide-opened' };
    }
    if (platformInfo.platform === 'ios-other') {
      openInstallGuide('ios-other');
      return { outcome: 'guide-opened' };
    }
    if (platformInfo.platform === 'in-app') {
      openInstallGuide('in-app');
      return { outcome: 'guide-opened' };
    }

    // Supported Android / Desktop Chromium browser with retained beforeinstallprompt event
    if (deferredPrompt) {
      isPromptingRef.current = true;
      setIsPrompting(true);
      try {
        await deferredPrompt.prompt();
        const choiceResult = await deferredPrompt.userChoice;
        if (choiceResult?.outcome === 'accepted') {
          try {
            localStorage.setItem(PWA_INSTALLED_STORAGE_KEY, 'true');
          } catch {
            // ignore
          }
          setPwaState('INSTALLED');
          acceptPrompt('pwa');
          registerEligibility('pwa', false);
          return { outcome: 'accepted' };
        }
        dismissPrompt('pwa');
        return { outcome: 'dismissed' };
      } catch (err) {
        console.error('Error during PWA installation prompt:', err);
        openInstallGuide('manual');
        return { outcome: 'guide-opened' };
      } finally {
        setDeferredPrompt(null);
        isPromptingRef.current = false;
        setIsPrompting(false);
      }
    }

    // Fallback for browsers where beforeinstallprompt is unsupported or not yet available
    openInstallGuide('manual');
    return { outcome: 'guide-opened' };
  }, [
    isStandalone,
    pwaState,
    platformInfo.isIOSSafari,
    platformInfo.platform,
    deferredPrompt,
    acceptPrompt,
    dismissPrompt,
    registerEligibility,
    openInstallGuide,
  ]);

  const value = useMemo<PWAInstallContextValue>(
    () => ({
      pwaState,
      isIOS: platformInfo.isIOSSafari,
      isStandalone,
      isInstalled: isStandalone || pwaState === 'INSTALLED',
      canPromptInstall: Boolean(deferredPrompt),
      isPrompting,
      platform: platformInfo.platform,
      isGuideOpen,
      guideMode,
      triggerInstall,
      openInstallGuide,
      closeInstallGuide,
    }),
    [
      pwaState,
      platformInfo.isIOSSafari,
      platformInfo.platform,
      isStandalone,
      deferredPrompt,
      isPrompting,
      isGuideOpen,
      guideMode,
      triggerInstall,
      openInstallGuide,
      closeInstallGuide,
    ]
  );

  return (
    <PWAInstallContext.Provider value={value}>
      {children}
      <PWAInstallGuideModal
        isOpen={isGuideOpen}
        mode={guideMode}
        platform={platformInfo.platform}
        onClose={closeInstallGuide}
      />
    </PWAInstallContext.Provider>
  );
}

export function usePWAInstallContext(): PWAInstallContextValue {
  const ctx = useContext(PWAInstallContext) as PWAInstallContextValue | null;
  if (!ctx) {
    throw new Error('usePWAInstallContext must be used within a PWAInstallProvider');
  }
  return ctx;
}
