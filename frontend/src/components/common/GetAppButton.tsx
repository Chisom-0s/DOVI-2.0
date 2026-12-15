import React from 'react';
import { usePWAInstall } from '@/hooks/usePWAInstall';

export type GetAppButtonVariant = 'prominent' | 'default' | 'compact';

export interface GetAppButtonProps {
  variant?: GetAppButtonVariant;
  fullWidth?: boolean;
  /**
   * When true, renders a subtle "App Installed" status pill right after
   * installation completes in the browser (still hidden in standalone mode).
   * When false (default), hides cleanly whenever DOVI is already installed.
   */
  showInstalledBadge?: boolean;
  onActionComplete?: () => void;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Reusable, branded horizontal "Get App" PWA installation button.
 * Uses DOVI's orange-to-green brand gradient, generously curved edges,
 * recognizable app-install icon, and connects to the shared PWAInstallProvider.
 */
export function GetAppButton({
  variant = 'default',
  fullWidth = false,
  showInstalledBadge = false,
  onActionComplete,
  className = '',
  style,
}: GetAppButtonProps) {
  const { isInstalled, isStandalone, isPrompting, installFlowState, triggerInstall } = usePWAInstall();

  // Never show an install prompt inside the already-installed standalone app
  if (isStandalone) {
    return null;
  }

  // After successful installation in browser, either show confirmation badge or hide cleanly
  if (isInstalled) {
    if (!showInstalledBadge) return null;
    return (
      <span
        className={`dovi-get-app-installed-badge dovi-get-app-installed-badge--${variant} ${className}`.trim()}
        style={style}
        role="status"
        aria-live="polite"
      >
        <svg
          width={variant === 'compact' ? 14 : 16}
          height={variant === 'compact' ? 14 : 16}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="20 6 9 17 4 12" />
        </svg>
        <span>App Installed</span>
      </span>
    );
  }

  const handleClick = async () => {
    await triggerInstall();
    onActionComplete?.();
  };

  const iconSize = variant === 'prominent' ? 19 : variant === 'compact' ? 15 : 17;

  const buttonLabel =
    installFlowState === 'preparing'
      ? 'Preparing...'
      : installFlowState === 'confirming'
      ? 'Confirm...'
      : installFlowState === 'installing'
      ? 'Installing...'
      : 'Get App';

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={isPrompting}
      aria-busy={isPrompting}
      aria-label="Get App — Install DOVI on your device"
      className={`dovi-get-app-btn dovi-get-app-btn--${variant} ${fullWidth ? 'dovi-get-app-btn--full' : ''} ${className}`.trim()}
      style={style}
    >
      <span className="dovi-get-app-btn__icon" aria-hidden="true">
        {isPrompting ? (
          <span className="dovi-get-app-btn__spinner" />
        ) : (
          <svg
            width={iconSize}
            height={iconSize}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="5" y="2" width="14" height="20" rx="3" ry="3" />
            <path d="M12 7v7" />
            <polyline points="9 11.5 12 14.5 15 11.5" />
            <line x1="9.5" y1="18" x2="14.5" y2="18" />
          </svg>
        )}
      </span>
      <span className="dovi-get-app-btn__label">{buttonLabel}</span>
    </button>
  );
}

export interface GetAppCardProps {
  title?: string;
  subtitle?: string;
  density?: 'prominent' | 'standard';
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Branded high-visibility installation card for Customer Dashboard & Profile.
 * Automatically hides when running inside the installed standalone PWA.
 */
export function GetAppCard({
  title = 'Get the DOVI App on Your Device',
  subtitle = 'Faster browsing, one-tap access from your home screen, and instant order & Save2Own updates.',
  density = 'prominent',
  className = '',
  style,
}: GetAppCardProps) {
  const { isStandalone, isInstalled } = usePWAInstall();

  if (isStandalone) {
    return null;
  }

  return (
    <section
      className={`dovi-get-app-card dovi-get-app-card--${density} ${className}`.trim()}
      style={style}
      aria-label="Install the DOVI app"
    >
      <div className="dovi-get-app-card__content">
        <div className="dovi-get-app-card__icon-wrap">
          <img
            src="/logo-192.png"
            alt="DOVI"
            className="dovi-get-app-card__logo"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = '/logo.jpg?v=2';
            }}
          />
        </div>
        <div className="dovi-get-app-card__text">
          <div className="dovi-get-app-card__eyebrow">
            {isInstalled ? 'DOVI Web App Ready' : 'Official DOVI App'}
          </div>
          <h3 className="dovi-get-app-card__title">
            {isInstalled ? 'DOVI is Installed on Your Device' : title}
          </h3>
          <p className="dovi-get-app-card__subtitle">
            {isInstalled
              ? 'You can launch DOVI anytime directly from your home screen or apps menu.'
              : subtitle}
          </p>
        </div>
      </div>

      <div className="dovi-get-app-card__action">
        <GetAppButton
          variant={density === 'prominent' ? 'prominent' : 'default'}
          showInstalledBadge
        />
      </div>
    </section>
  );
}

/**
 * Clean separated install block for Login & Registration pages.
 * Automatically unmounts when DOVI is already installed so zero empty dividers remain.
 */
export function GetAppAuthSection({
  caption = 'Prefer an app experience? Install DOVI directly on your device.',
}: {
  caption?: string;
}) {
  const { isStandalone, isInstalled } = usePWAInstall();
  if (isStandalone || isInstalled) return null;

  return (
    <div className="dovi-auth-get-app">
      <p className="dovi-auth-get-app__caption">{caption}</p>
      <GetAppButton variant="default" />
    </div>
  );
}

/**
 * Subtle secondary install strip for Product Detail pages (placed below description).
 * Automatically hides when DOVI is already installed.
 */
export function GetAppProductStrip() {
  const { isStandalone, isInstalled } = usePWAInstall();
  if (isStandalone || isInstalled) return null;

  return (
    <div className="dovi-pdp-get-app-strip" aria-label="Install DOVI App">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, flex: '1 1 220px' }}>
        <strong style={{ fontSize: '13.5px', color: 'var(--color-text)' }}>
          Shop faster with the DOVI App
        </strong>
        <span style={{ fontSize: '12px', color: 'var(--color-text-muted)', lineHeight: 1.4 }}>
          Get one-tap home screen access to products, deals, and order updates.
        </span>
      </div>
      <GetAppButton variant="compact" />
    </div>
  );
}

export default GetAppButton;
