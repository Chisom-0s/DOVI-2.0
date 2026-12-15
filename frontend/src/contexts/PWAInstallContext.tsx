import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { usePromptEngine } from '@/contexts/PromptEngineContext';
import { sendAppCheckIn } from '@/api/releases';

export const PWA_INSTALLED_STORAGE_KEY = 'dovi_pwa_installed';
export const INSTALL_CONFIRMATION_TIMEOUT_MS = 15000;

export type PWAInstallState = 'UNAVAILABLE' | 'AVAILABLE' | 'INSTALLED';

export type InstallFlowState =
  | 'checking'
  | 'idle'
  | 'preparing'
  | 'confirming'
  | 'installing'
  | 'installed'
  | 'cancelled'
  | 'failed'
  | 'already-installed'
  | 'manual-required';

export type PWAPlatform =
  | 'ios-safari'
  | 'ios-chrome'
  | 'ios-firefox'
  | 'ios-other'
  | 'android-chromium'
  | 'android-firefox'
  | 'android-samsung'
  | 'android-other'
  | 'desktop-chromium'
  | 'desktop-safari'
  | 'desktop-firefox'
  | 'desktop-other'
  | 'in-app';

export type PWAGuideMode = PWAPlatform | 'manual';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

declare global {
  interface Window {
    __doviDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
    __doviAppInstalled?: boolean;
  }
}

export interface TriggerInstallResult {
  outcome:
    | 'installing'
    | 'accepted'
    | 'dismissed'
    | 'guide-opened'
    | 'already-installed'
    | 'failed'
    | 'busy';
}

export interface PWAInstallContextValue {
  pwaState: PWAInstallState;
  installFlowState: InstallFlowState;
  installMessage: string | null;
  isIOS: boolean;
  isStandalone: boolean;
  isInstalled: boolean;
  canPromptInstall: boolean;
  isPrompting: boolean;
  platform: PWAPlatform;
  isGuideOpen: boolean;
  guideMode: PWAGuideMode;
  triggerInstall: () => Promise<TriggerInstallResult>;
  retryInstall: () => Promise<TriggerInstallResult>;
  openInstallGuide: (mode?: PWAGuideMode) => void;
  closeInstallGuide: () => void;
  recheckInstallState: () => Promise<boolean>;
}

export function detectPWAPlatform(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0
): { platform: PWAPlatform; isIOSSafari: boolean; isIOSDevice: boolean; supportsNativePrompt: boolean } {
  const ua = (userAgent || '').toLowerCase();

  // Common social / messaging in-app WebViews that block native PWA installation
  const isInAppBrowser =
    /fban|fbav|instagram|line\/|snapchat|tiktok|musical_ly|micromessenger|whatsapp/i.test(ua) ||
    (/; wv\)/.test(ua) && /android/.test(ua));

  const isIPhoneIPodIPad = /iphone|ipad|ipod/.test(ua);
  // iPadOS 13+ reports Macintosh with multi-touch points
  const isIPadOSDesktopUA = /macintosh/.test(ua) && maxTouchPoints > 1;
  const isIOSDevice = isIPhoneIPodIPad || isIPadOSDesktopUA;

  if (isInAppBrowser) {
    return { platform: 'in-app', isIOSSafari: false, isIOSDevice, supportsNativePrompt: false };
  }

  if (isIOSDevice) {
    if (/crios/.test(ua)) {
      return { platform: 'ios-chrome', isIOSSafari: false, isIOSDevice: true, supportsNativePrompt: false };
    }
    if (/fxios/.test(ua)) {
      return { platform: 'ios-firefox', isIOSSafari: false, isIOSDevice: true, supportsNativePrompt: false };
    }
    const isSafari =
      /safari/.test(ua) &&
      !/chrome|crios|fxios|edgios|edga|opera|opios|ucbrowser|samsungbrowser|duckduckgo/.test(ua);
    if (isSafari) {
      return { platform: 'ios-safari', isIOSSafari: true, isIOSDevice: true, supportsNativePrompt: false };
    }
    return { platform: 'ios-other', isIOSSafari: false, isIOSDevice: true, supportsNativePrompt: false };
  }

  if (/android/.test(ua)) {
    if (/firefox|fxios/.test(ua)) {
      return { platform: 'android-firefox', isIOSSafari: false, isIOSDevice: false, supportsNativePrompt: false };
    }
    if (/samsungbrowser/.test(ua)) {
      return { platform: 'android-samsung', isIOSSafari: false, isIOSDevice: false, supportsNativePrompt: true };
    }
    if (/chrome|chromium|edga|opr|brave/.test(ua)) {
      return { platform: 'android-chromium', isIOSSafari: false, isIOSDevice: false, supportsNativePrompt: true };
    }
    return { platform: 'android-other', isIOSSafari: false, isIOSDevice: false, supportsNativePrompt: false };
  }

  // Desktop browsers
  if (/firefox/.test(ua) && !/seamonkey/.test(ua)) {
    return { platform: 'desktop-firefox', isIOSSafari: false, isIOSDevice: false, supportsNativePrompt: false };
  }
  if (/chrome|chromium|edg\//.test(ua) && !/opr\//.test(ua)) {
    return { platform: 'desktop-chromium', isIOSSafari: false, isIOSDevice: false, supportsNativePrompt: true };
  }
  if (/safari/.test(ua) && !/chrome|chromium|edg\//.test(ua)) {
    return { platform: 'desktop-safari', isIOSSafari: false, isIOSDevice: false, supportsNativePrompt: false };
  }

  return { platform: 'desktop-other', isIOSSafari: false, isIOSDevice: false, supportsNativePrompt: false };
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

async function checkInstalledRelatedApps(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & {
    getInstalledRelatedApps?: () => Promise<Array<{ platform?: string; url?: string; id?: string }>>;
  };
  if (typeof nav.getInstalledRelatedApps !== 'function') return false;
  try {
    const related = await nav.getInstalledRelatedApps();
    return Array.isArray(related) && related.length > 0;
  } catch {
    return false;
  }
}

interface ManualGuideCopy {
  heading: string;
  intro: string;
  steps: Array<{ text: React.ReactNode }>;
  showCopyLink?: boolean;
  footnote?: string;
}

function getManualGuideCopy(mode: PWAGuideMode): ManualGuideCopy {
  switch (mode) {
    case 'ios-safari':
      return {
        heading: 'Install DOVI on iPhone & iPad',
        intro: 'Apple Safari requires adding web apps from the Share menu. Follow these 3 quick steps:',
        steps: [
          {
            text: (
              <>
                Tap the{' '}
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', verticalAlign: 'middle' }}>
                  Share
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ff7a00" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                    <polyline points="16 6 12 2 8 6" />
                    <line x1="12" y1="2" x2="12" y2="15" />
                  </svg>
                </strong>{' '}
                button in Safari&apos;s toolbar (bottom on iPhone, top-right on iPad).
              </>
            ),
          },
          {
            text: (
              <>
                Scroll down and tap <strong>&ldquo;Add to Home Screen&rdquo;</strong>.
              </>
            ),
          },
          {
            text: (
              <>
                Tap <strong>&ldquo;Add&rdquo;</strong> in the top-right corner. DOVI will appear on your Home Screen.
              </>
            ),
          },
        ],
      };

    case 'ios-chrome':
      return {
        heading: 'Install DOVI from Chrome on iOS',
        intro: 'On iPhone & iPad, Chrome installs web apps via the top-right Share icon:',
        steps: [
          {
            text: (
              <>
                Tap the{' '}
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', verticalAlign: 'middle' }}>
                  Share
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ff7a00" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                    <polyline points="16 6 12 2 8 6" />
                    <line x1="12" y1="2" x2="12" y2="15" />
                  </svg>
                </strong>{' '}
                icon in Chrome&apos;s top-right address bar.
              </>
            ),
          },
          {
            text: (
              <>
                Scroll down and tap <strong>&ldquo;Add to Home Screen&rdquo;</strong>, then tap <strong>&ldquo;Add&rdquo;</strong>.
              </>
            ),
          },
          {
            text: (
              <>
                If &ldquo;Add to Home Screen&rdquo; isn&apos;t shown on your iOS version, open <strong>dovishop.com</strong> in <strong>Safari</strong> instead.
              </>
            ),
          },
        ],
        showCopyLink: true,
      };

    case 'ios-firefox':
      return {
        heading: 'Install DOVI Using Safari on iOS',
        intro: 'Firefox on iPhone & iPad does not support Home Screen web app installation directly. Use Safari instead:',
        steps: [
          {
            text: (
              <>
                Tap <strong>Copy Link</strong> below to copy <strong>dovishop.com</strong>.
              </>
            ),
          },
          {
            text: (
              <>
                Open <strong>Safari</strong> and paste the link in the address bar.
              </>
            ),
          },
          {
            text: (
              <>
                Tap Safari&apos;s <strong>Share</strong> icon, select <strong>&ldquo;Add to Home Screen&rdquo;</strong>, then tap <strong>&ldquo;Add&rdquo;</strong>.
              </>
            ),
          },
        ],
        showCopyLink: true,
      };

    case 'ios-other':
      return {
        heading: 'Install DOVI on iPhone & iPad',
        intro: 'This iOS browser does not support one-tap installation. You can add DOVI in seconds:',
        steps: [
          {
            text: (
              <>
                Check your browser&apos;s <strong>Share</strong> menu for <strong>&ldquo;Add to Home Screen&rdquo;</strong>.
              </>
            ),
          },
          {
            text: (
              <>
                If unavailable, copy the link below and open <strong>dovishop.com</strong> in <strong>Safari</strong>.
              </>
            ),
          },
          {
            text: (
              <>
                In Safari, tap <strong>Share → Add to Home Screen → Add</strong>.
              </>
            ),
          },
        ],
        showCopyLink: true,
      };

    case 'in-app':
      return {
        heading: 'Open in Chrome or Safari to Install',
        intro: 'In-app browsers (such as WhatsApp, Instagram, or Facebook) block direct app installation:',
        steps: [
          {
            text: (
              <>
                Tap the <strong>menu (&hellip; or &#8942;)</strong> button in the corner of this window.
              </>
            ),
          },
          {
            text: (
              <>
                Choose <strong>&ldquo;Open in Chrome&rdquo;</strong> (Android) or <strong>&ldquo;Open in Safari&rdquo;</strong> (iPhone).
              </>
            ),
          },
          {
            text: (
              <>
                Tap <strong>Get App</strong> again to install DOVI onto your device.
              </>
            ),
          },
        ],
        showCopyLink: true,
      };

    case 'android-firefox':
      return {
        heading: 'Install DOVI in Firefox for Android',
        intro: 'Firefox installs web apps directly from its browser menu:',
        steps: [
          {
            text: (
              <>
                Tap the <strong>menu (&#8942;)</strong> icon next to the address bar.
              </>
            ),
          },
          {
            text: (
              <>
                Tap <strong>&ldquo;Install&rdquo;</strong> or <strong>&ldquo;Add app to Home screen&rdquo;</strong>.
              </>
            ),
          },
          {
            text: (
              <>
                Tap <strong>&ldquo;Add&rdquo;</strong> to finish placing DOVI on your Home Screen.
              </>
            ),
          },
        ],
      };

    case 'android-samsung':
      return {
        heading: 'Install DOVI in Samsung Internet',
        intro: 'Add DOVI from Samsung Internet in 2 quick taps:',
        steps: [
          {
            text: (
              <>
                Tap the <strong>Install arrow icon</strong> in the address bar, or open the bottom <strong>menu (&equiv;)</strong>.
              </>
            ),
          },
          {
            text: (
              <>
                Select <strong>&ldquo;Add page to&rdquo; → &ldquo;Home screen&rdquo;</strong> and tap <strong>&ldquo;Add&rdquo;</strong>.
              </>
            ),
          },
        ],
      };

    case 'android-chromium':
    case 'android-other':
      return {
        heading: 'Finish Installing DOVI on Android',
        intro: 'Your browser did not open an automatic install popup right now. You can install DOVI directly from the browser menu:',
        steps: [
          {
            text: (
              <>
                Tap the browser menu icon <strong>(&#8942;)</strong> in the top-right corner of Chrome or Edge.
              </>
            ),
          },
          {
            text: (
              <>
                Tap <strong>&ldquo;Install app&rdquo;</strong> or <strong>&ldquo;Add to Home screen&rdquo;</strong>.
              </>
            ),
          },
          {
            text: (
              <>
                Tap <strong>&ldquo;Install&rdquo;</strong> and wait a few seconds for DOVI to appear on your Home Screen.
              </>
            ),
          },
        ],
        footnote: 'If DOVI is already installed on your phone, open it directly from your Home Screen or app drawer.',
      };

    case 'desktop-safari':
      return {
        heading: 'Add DOVI to Your Mac Dock',
        intro: 'Safari on macOS installs web apps from the menu bar:',
        steps: [
          {
            text: (
              <>
                Click <strong>File</strong> in Safari&apos;s top menu bar (or click the <strong>Share</strong> button).
              </>
            ),
          },
          {
            text: (
              <>
                Select <strong>&ldquo;Add to Dock&hellip;&rdquo;</strong> and click <strong>&ldquo;Add&rdquo;</strong>.
              </>
            ),
          },
        ],
      };

    case 'desktop-firefox':
      return {
        heading: 'Browser Does Not Support Direct Install',
        intro: 'Desktop Firefox does not currently support installing web apps natively.',
        steps: [
          {
            text: (
              <>
                Copy the DOVI link below and open <strong>dovishop.com</strong> in <strong>Google Chrome</strong> or <strong>Microsoft Edge</strong>.
              </>
            ),
          },
          {
            text: (
              <>
                Click <strong>Get App</strong> (or the install icon in the address bar) to install DOVI as a desktop app.
              </>
            ),
          },
        ],
        showCopyLink: true,
      };

    case 'desktop-chromium':
    case 'desktop-other':
    case 'manual':
    default:
      return {
        heading: 'Install DOVI on Your Computer',
        intro: 'Use your browser&apos;s built-in install option to add DOVI to your desktop:',
        steps: [
          {
            text: (
              <>
                Look for the <strong>Install icon</strong> on the right side of the Chrome or Edge address bar.
              </>
            ),
          },
          {
            text: (
              <>
                Or open the browser menu <strong>(&#8942;)</strong> → <strong>&ldquo;Save and share&rdquo; / &ldquo;Apps&rdquo;</strong> → <strong>&ldquo;Install Dovi Marketplace&rdquo;</strong>.
              </>
            ),
          },
          {
            text: (
              <>
                Click <strong>&ldquo;Install&rdquo;</strong> to launch DOVI in its own app window.
              </>
            ),
          },
        ],
      };
  }
}

const PWAInstallContext = createContext<PWAInstallContextValue | null>(null);

function PWAInstallModal({
  isOpen,
  flowState,
  guideMode,
  installMessage,
  canRetryNative,
  onRetry,
  onShowManualSteps,
  onClose,
}: {
  isOpen: boolean;
  flowState: InstallFlowState;
  guideMode: PWAGuideMode;
  installMessage: string | null;
  canRetryNative: boolean;
  onRetry: () => void;
  onShowManualSteps: () => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setCopied(false);
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopyLink = async () => {
    const url = typeof window !== 'undefined' ? window.location.origin : 'https://dovishop.com';
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const isInProgress =
    flowState === 'checking' ||
    flowState === 'preparing' ||
    flowState === 'confirming' ||
    flowState === 'installing';

  const manualCopy = getManualGuideCopy(guideMode);

  let headerTitle = manualCopy.heading;
  if (flowState === 'checking') headerTitle = 'Checking Device Compatibility';
  else if (flowState === 'preparing') headerTitle = 'Preparing Installation';
  else if (flowState === 'confirming') headerTitle = 'Confirm Installation';
  else if (flowState === 'installing') headerTitle = 'Installing DOVI App';
  else if (flowState === 'installed' || flowState === 'already-installed') headerTitle = 'DOVI App Installed';
  else if (flowState === 'cancelled') headerTitle = 'Installation Cancelled';
  else if (flowState === 'failed') headerTitle = 'Installation Needs Attention';

  return (
    <div
      className="dovi-pwa-modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="dovi-pwa-guide-title"
    >
      <div className="dovi-pwa-modal-card" onClick={(e) => e.stopPropagation()}>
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
                {headerTitle}
              </h3>
              <p className="dovi-pwa-modal-brand">Dovi Marketplace · Official Web App</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="dovi-pwa-modal-close"
            aria-label="Close installation dialog"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* STAGE 1: Genuine In-Progress States (honest indeterminate bar — NEVER fake 1-100%) */}
        {isInProgress && (
          <div className="dovi-pwa-status-panel" role="status" aria-live="polite">
            <div className="dovi-pwa-progress-track" aria-hidden="true">
              <div className="dovi-pwa-progress-bar" />
            </div>
            <p className="dovi-pwa-status-label">
              {flowState === 'checking' && 'Checking browser installation support...'}
              {flowState === 'preparing' && 'Preparing native installation prompt...'}
              {flowState === 'confirming' && 'Waiting for your confirmation in the browser popup...'}
              {flowState === 'installing' &&
                'Browser accepted. Waiting for your device to finish adding DOVI to your Home Screen...'}
            </p>
            {flowState === 'installing' && (
              <p className="dovi-pwa-status-hint">
                This usually takes a few seconds on Android. You can close this window safely while your device finishes.
              </p>
            )}
          </div>
        )}

        {/* STAGE 2: Confirmed Installation Success */}
        {(flowState === 'installed' || flowState === 'already-installed') && (
          <div className="dovi-pwa-status-panel dovi-pwa-status-panel--success" role="status" aria-live="polite">
            <div className="dovi-pwa-status-icon dovi-pwa-status-icon--success" aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>
            <p className="dovi-pwa-status-label">
              {flowState === 'already-installed'
                ? 'DOVI is already installed on your device.'
                : 'DOVI has been installed successfully!'}
            </p>
            <p className="dovi-pwa-status-hint">
              Look for the DOVI icon on your Home Screen or app launcher to open it anytime.
            </p>
          </div>
        )}

        {/* STAGE 3: User Cancelled Native Prompt */}
        {flowState === 'cancelled' && (
          <div className="dovi-pwa-status-panel dovi-pwa-status-panel--neutral" role="status" aria-live="polite">
            <p className="dovi-pwa-status-label">Installation was cancelled.</p>
            <p className="dovi-pwa-status-hint">
              No changes were made to your device. You can tap Get App anytime later if you change your mind.
            </p>
          </div>
        )}

        {/* STAGE 4: Failed or Unconfirmed Browser Completion */}
        {flowState === 'failed' && (
          <div className="dovi-pwa-status-panel dovi-pwa-status-panel--warn" role="alert">
            <p className="dovi-pwa-status-label">
              {installMessage || 'Your browser did not confirm that DOVI finished installing.'}
            </p>
            <p className="dovi-pwa-status-hint">
              Please check your Home Screen or app drawer first. If DOVI is not there, you can retry or follow the manual browser steps below.
            </p>
          </div>
        )}

        {/* STAGE 5: Browser-Specific Manual Instructions */}
        {flowState === 'manual-required' && (
          <>
            <p className="dovi-pwa-modal-intro">{manualCopy.intro}</p>
            <ol className="dovi-pwa-steps-list">
              {manualCopy.steps.map((step, idx) => (
                <li key={idx} className="dovi-pwa-step-item">
                  <span className="dovi-pwa-step-num">{idx + 1}</span>
                  <div className="dovi-pwa-step-text">{step.text}</div>
                </li>
              ))}
            </ol>
            {manualCopy.footnote && (
              <p className="dovi-pwa-status-hint" style={{ margin: 0 }}>
                {manualCopy.footnote}
              </p>
            )}
          </>
        )}

        {/* Footer Actions */}
        <div className="dovi-pwa-modal-footer">
          {flowState === 'manual-required' && manualCopy.showCopyLink && (
            <button
              type="button"
              onClick={handleCopyLink}
              className="dovi-pwa-modal-secondary-btn"
            >
              {copied ? 'Link Copied ✓' : 'Copy Link'}
            </button>
          )}

          {(flowState === 'failed' || flowState === 'cancelled') && (
            <>
              <button
                type="button"
                onClick={canRetryNative ? onRetry : onShowManualSteps}
                className="dovi-pwa-modal-done-btn"
              >
                {canRetryNative ? 'Try Again' : 'View Manual Steps'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="dovi-pwa-modal-secondary-btn"
              >
                Close
              </button>
            </>
          )}

          {flowState !== 'failed' && flowState !== 'cancelled' && (
            <button type="button" onClick={onClose} className="dovi-pwa-modal-done-btn">
              {isInProgress ? 'Hide' : flowState === 'installed' || flowState === 'already-installed' ? 'Done' : 'Got it'}
            </button>
          )}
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
    if (typeof window !== 'undefined' && window.__doviAppInstalled) return 'INSTALLED';
    if (typeof window !== 'undefined' && window.__doviDeferredInstallPrompt) return 'AVAILABLE';
    return 'UNAVAILABLE';
  });
  const [installFlowState, setInstallFlowState] = useState<InstallFlowState>(() => {
    if (checkStandaloneDisplayMode() || (typeof window !== 'undefined' && window.__doviAppInstalled)) {
      return 'already-installed';
    }
    return 'checking';
  });
  const [installMessage, setInstallMessage] = useState<string | null>(null);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' && window.__doviDeferredInstallPrompt
      ? window.__doviDeferredInstallPrompt
      : null
  );
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [guideMode, setGuideMode] = useState<PWAGuideMode>(() => platformInfo.platform);

  const isBusyRef = useRef(false);
  const hasReportedInstallTelemetryRef = useRef(false);
  const hasSyncedPromptInstalledRef = useRef(false);
  const installTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const installFlowStateRef = useRef<InstallFlowState>(installFlowState);
  installFlowStateRef.current = installFlowState;
  const isStandaloneRef = useRef<boolean>(isStandalone);
  isStandaloneRef.current = isStandalone;
  const pwaStateRef = useRef<PWAInstallState>(pwaState);
  pwaStateRef.current = pwaState;
  const acceptPromptRef = useRef(acceptPrompt);
  acceptPromptRef.current = acceptPrompt;
  const registerEligibilityRef = useRef(registerEligibility);
  registerEligibilityRef.current = registerEligibility;

  const clearInstallTimeout = useCallback(() => {
    if (installTimeoutRef.current !== null) {
      clearTimeout(installTimeoutRef.current);
      installTimeoutRef.current = null;
    }
  }, []);

  const markConfirmedInstalled = useCallback(
    (source: 'event' | 'standalone' | 'related-apps') => {
      clearInstallTimeout();
      isBusyRef.current = false;
      if (typeof window !== 'undefined') {
        window.__doviDeferredInstallPrompt = null;
        if (source === 'event') {
          window.__doviAppInstalled = true;
        }
      }
      try {
        if (localStorage.getItem(PWA_INSTALLED_STORAGE_KEY) !== 'true') {
          localStorage.setItem(PWA_INSTALLED_STORAGE_KEY, 'true');
        }
      } catch {
        // ignore storage errors
      }
      setDeferredPrompt((prev) => (prev === null ? prev : null));
      setPwaState((prev) => (prev === 'INSTALLED' ? prev : 'INSTALLED'));
      setInstallMessage((prev) => (prev === null ? prev : null));
      if (source === 'standalone') {
        setIsStandalone(true);
        setInstallFlowState('already-installed');
        setIsGuideOpen(false);
      } else if (source === 'related-apps') {
        setInstallFlowState('already-installed');
      } else {
        setInstallFlowState('installed');
        if (!hasReportedInstallTelemetryRef.current) {
          hasReportedInstallTelemetryRef.current = true;
          void sendAppCheckIn({
            event: 'INSTALL_COMPLETED',
            installStatus: 'STANDALONE',
            force: true,
          });
        }
      }
      if (!hasSyncedPromptInstalledRef.current) {
        hasSyncedPromptInstalledRef.current = true;
        acceptPromptRef.current('pwa');
      }
      registerEligibilityRef.current('pwa', false);
    },
    [clearInstallTimeout]
  );

  const recheckInstallState = useCallback(async (): Promise<boolean> => {
    if (checkStandaloneDisplayMode()) {
      if (
        !isStandaloneRef.current ||
        pwaStateRef.current !== 'INSTALLED' ||
        installFlowStateRef.current !== 'already-installed' ||
        !hasSyncedPromptInstalledRef.current
      ) {
        markConfirmedInstalled('standalone');
      }
      return true;
    }
    if (typeof window !== 'undefined' && window.__doviAppInstalled) {
      if (
        pwaStateRef.current !== 'INSTALLED' ||
        installFlowStateRef.current !== 'installed' ||
        !hasSyncedPromptInstalledRef.current
      ) {
        markConfirmedInstalled('event');
      }
      return true;
    }
    const relatedInstalled = await checkInstalledRelatedApps();
    if (relatedInstalled) {
      if (
        pwaStateRef.current !== 'INSTALLED' ||
        installFlowStateRef.current !== 'already-installed' ||
        !hasSyncedPromptInstalledRef.current
      ) {
        markConfirmedInstalled('related-apps');
      }
      return true;
    }
    // Check if early inline script buffered a prompt
    if (typeof window !== 'undefined' && window.__doviDeferredInstallPrompt) {
      setDeferredPrompt(window.__doviDeferredInstallPrompt);
      setPwaState('AVAILABLE');
    }
    if (installFlowStateRef.current === 'checking') {
      setInstallFlowState('idle');
    }
    return false;
  }, [markConfirmedInstalled]);

  const markConfirmedInstalledRef = useRef(markConfirmedInstalled);
  markConfirmedInstalledRef.current = markConfirmedInstalled;
  const recheckInstallStateRef = useRef(recheckInstallState);
  recheckInstallStateRef.current = recheckInstallState;

  // Mount-time compatibility check + global browser event listeners + focus/visibility re-check
  useEffect(() => {
    if (typeof window === 'undefined') return;

    void recheckInstallStateRef.current();

    const capturePrompt = (promptEvent: BeforeInstallPromptEvent | null | undefined) => {
      if (!promptEvent) return;
      // If Chrome offers beforeinstallprompt, the app is installable (not currently installed)
      try {
        localStorage.removeItem(PWA_INSTALLED_STORAGE_KEY);
      } catch {
        // ignore
      }
      hasSyncedPromptInstalledRef.current = false;
      window.__doviAppInstalled = false;
      setDeferredPrompt(promptEvent);
      setIsStandalone(false);
      setPwaState('AVAILABLE');
      if (
        installFlowStateRef.current === 'checking' ||
        installFlowStateRef.current === 'already-installed'
      ) {
        setInstallFlowState('idle');
      }
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__doviDeferredInstallPrompt = promptEvent;
      capturePrompt(promptEvent);
    };

    const handleEarlyPromptCaptured = () => {
      capturePrompt(window.__doviDeferredInstallPrompt);
    };

    const handleAppInstalled = () => {
      markConfirmedInstalledRef.current('event');
    };

    const handleDisplayModeChange = () => {
      if (checkStandaloneDisplayMode()) {
        markConfirmedInstalledRef.current('standalone');
      }
    };

    const handleFocusOrVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void recheckInstallStateRef.current();
    };

    let standaloneMedia: MediaQueryList | null = null;
    if (typeof window.matchMedia === 'function') {
      standaloneMedia = window.matchMedia('(display-mode: standalone)');
      if (typeof standaloneMedia.addEventListener === 'function') {
        standaloneMedia.addEventListener('change', handleDisplayModeChange);
      }
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('dovi-pwa-prompt-captured', handleEarlyPromptCaptured);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('dovi-pwa-installed', handleAppInstalled);
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    return () => {
      clearInstallTimeout();
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('dovi-pwa-prompt-captured', handleEarlyPromptCaptured);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('dovi-pwa-installed', handleAppInstalled);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      if (standaloneMedia && typeof standaloneMedia.removeEventListener === 'function') {
        standaloneMedia.removeEventListener('change', handleDisplayModeChange);
      }
    };
  }, [clearInstallTimeout]);

  // Keep existing PromptEngine eligibility in sync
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
      setGuideMode(mode || platformInfo.platform);
      setInstallMessage(null);
      setInstallFlowState('manual-required');
      setIsGuideOpen(true);
    },
    [platformInfo.platform]
  );

  const closeInstallGuide = useCallback(() => {
    setIsGuideOpen(false);
    // Keep background appinstalled listener alive, but reset terminal modal states cleanly
    if (
      installFlowStateRef.current === 'cancelled' ||
      installFlowStateRef.current === 'failed' ||
      installFlowStateRef.current === 'manual-required'
    ) {
      setInstallFlowState('idle');
    }
  }, []);

  const triggerInstall = useCallback(async (): Promise<TriggerInstallResult> => {
    // 1. Check live installation status before doing anything
    if (isStandalone || pwaState === 'INSTALLED' || checkStandaloneDisplayMode()) {
      setInstallFlowState('already-installed');
      return { outcome: 'already-installed' };
    }

    // 2. Prevent duplicate concurrent install requests
    if (isBusyRef.current) {
      setIsGuideOpen(true);
      return { outcome: 'busy' };
    }

    // 3. Check for a retained native beforeinstallprompt event (early buffer or React state)
    const activePrompt =
      deferredPrompt ||
      (typeof window !== 'undefined' ? window.__doviDeferredInstallPrompt || null : null);

    // 4. Platforms without native prompt API (iOS Safari, iOS Chrome/Firefox, In-App browsers, Firefox)
    if (!activePrompt) {
      openInstallGuide(platformInfo.platform);
      return { outcome: 'guide-opened' };
    }

    // 5. Genuine native Android / Desktop Chromium installation flow
    isBusyRef.current = true;
    clearInstallTimeout();
    setInstallMessage(null);
    setInstallFlowState('preparing');
    setIsGuideOpen(true);

    try {
      setInstallFlowState('confirming');
      await activePrompt.prompt();
      const choiceResult = await activePrompt.userChoice;

      // Consume the single-use native prompt event
      if (typeof window !== 'undefined') {
        window.__doviDeferredInstallPrompt = null;
      }
      setDeferredPrompt(null);

      if (choiceResult?.outcome === 'accepted') {
        // IMPORTANT: Do NOT mark INSTALLED yet! Android WebAPK installation takes 2-15s
        // and may fail silently. Wait honestly for `appinstalled`, bounded by a 15s watchdog.
        if (
          installFlowStateRef.current === 'installed' ||
          (typeof window !== 'undefined' && window.__doviAppInstalled)
        ) {
          markConfirmedInstalled('event');
          return { outcome: 'accepted' };
        }

        setPwaState('UNAVAILABLE');
        setInstallFlowState('installing');

        installTimeoutRef.current = setTimeout(() => {
          installTimeoutRef.current = null;
          isBusyRef.current = false;
          if (installFlowStateRef.current === 'installing') {
            setInstallMessage(
              'Your browser accepted the installation, but we have not received final confirmation from your device yet.'
            );
            setInstallFlowState('failed');
            setIsGuideOpen(true);
          }
        }, INSTALL_CONFIRMATION_TIMEOUT_MS);

        return { outcome: 'installing' };
      }

      // User explicitly dismissed the native prompt — never mark installed
      isBusyRef.current = false;
      setPwaState('UNAVAILABLE');
      setInstallFlowState('cancelled');
      dismissPrompt('pwa');
      return { outcome: 'dismissed' };
    } catch (err) {
      console.error('Error during native PWA installation prompt:', err);
      clearInstallTimeout();
      isBusyRef.current = false;
      if (typeof window !== 'undefined') {
        window.__doviDeferredInstallPrompt = null;
      }
      setDeferredPrompt(null);
      setPwaState('UNAVAILABLE');
      setInstallMessage('The browser could not open the installation dialog right now.');
      setInstallFlowState('failed');
      setIsGuideOpen(true);
      return { outcome: 'failed' };
    }
  }, [
    isStandalone,
    pwaState,
    deferredPrompt,
    platformInfo.platform,
    clearInstallTimeout,
    dismissPrompt,
    markConfirmedInstalled,
    openInstallGuide,
  ]);

  const retryInstall = useCallback(async (): Promise<TriggerInstallResult> => {
    clearInstallTimeout();
    isBusyRef.current = false;
    setInstallMessage(null);
    return triggerInstall();
  }, [clearInstallTimeout, triggerInstall]);

  const isPrompting =
    installFlowState === 'preparing' ||
    installFlowState === 'confirming' ||
    installFlowState === 'installing';

  const isInstalled =
    isStandalone ||
    pwaState === 'INSTALLED' ||
    installFlowState === 'installed' ||
    installFlowState === 'already-installed';

  const canPromptInstall = Boolean(
    deferredPrompt || (typeof window !== 'undefined' && window.__doviDeferredInstallPrompt)
  );

  const value = useMemo<PWAInstallContextValue>(
    () => ({
      pwaState,
      installFlowState,
      installMessage,
      isIOS: platformInfo.isIOSSafari,
      isStandalone,
      isInstalled,
      canPromptInstall,
      isPrompting,
      platform: platformInfo.platform,
      isGuideOpen,
      guideMode,
      triggerInstall,
      retryInstall,
      openInstallGuide,
      closeInstallGuide,
      recheckInstallState,
    }),
    [
      pwaState,
      installFlowState,
      installMessage,
      platformInfo.isIOSSafari,
      platformInfo.platform,
      isStandalone,
      isInstalled,
      canPromptInstall,
      isPrompting,
      isGuideOpen,
      guideMode,
      triggerInstall,
      retryInstall,
      openInstallGuide,
      closeInstallGuide,
      recheckInstallState,
    ]
  );

  return (
    <PWAInstallContext.Provider value={value}>
      {children}
      <PWAInstallModal
        isOpen={isGuideOpen}
        flowState={installFlowState}
        guideMode={guideMode}
        installMessage={installMessage}
        canRetryNative={canPromptInstall}
        onRetry={() => {
          void retryInstall();
        }}
        onShowManualSteps={() => openInstallGuide(platformInfo.platform)}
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
