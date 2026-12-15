import { useEffect } from 'react';
import type { DeployedVersionManifest, UpgradeRequiredDetail } from '@/utils/appVersion';
import type { AppUpdateStatus, MeasurableProgress } from '@/contexts/AppUpdateContext';

interface AppUpdateUIProps {
  currentVersion: string;
  availableManifest: DeployedVersionManifest | null;
  criticalDetail: UpgradeRequiredDetail | null;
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
  onStartUpdate: () => void;
  onRemindLater: () => void;
  onCloseModal: () => void;
  onDismissCompleted: () => void;
}

/**
 * Unified DOVI Software Update UI — shares the exact orange/green visual language,
 * rounded progress indicators, and responsive card geometry as PWAInstallModal.
 *
 * Strictly displays measurable percentages ONLY when actual transferred/total bytes
 * are exposed by the browser, and an honest indeterminate progress bar otherwise.
 */
export function AppUpdateUI({
  currentVersion,
  availableManifest,
  criticalDetail,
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
  onStartUpdate,
  onRemindLater,
  onCloseModal,
  onDismissCompleted,
}: AppUpdateUIProps) {
  // Auto-dismiss the post-update confirmation toast after 6 seconds
  useEffect(() => {
    if (!justUpdatedVersion) return;
    const timer = setTimeout(onDismissCompleted, 6000);
    return () => clearTimeout(timer);
  }, [justUpdatedVersion, onDismissCompleted]);

  // Escape key closes modal only when dismissal is allowed
  useEffect(() => {
    if (!isUpdateModalOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseModal();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isUpdateModalOpen, onCloseModal]);

  const isInProgress =
    status === 'checking' ||
    status === 'preparing' ||
    status === 'downloading' ||
    status === 'installing' ||
    status === 'activating' ||
    status === 'verifying';

  const hasMeasurablePercent = progress.percent !== null && progress.totalBytes > 0;
  const targetVersion =
    criticalDetail?.requiredVersion ||
    criticalDetail?.minSupportedVersion ||
    availableManifest?.version ||
    null;

  return (
    <>
      {/* 1. Post-Update Verified Confirmation Pill (shown ONLY after the new version is active) */}
      {justUpdatedVersion && !isUpdateModalOpen && (
        <div className="dovi-update-toast" role="status" aria-live="polite">
          <span className="dovi-update-toast__check" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </span>
          <span className="dovi-update-toast__text">
            DOVI updated to <strong>v{justUpdatedVersion}</strong>
          </span>
          <button
            type="button"
            onClick={onDismissCompleted}
            className="dovi-update-toast__close"
            aria-label="Dismiss update confirmation"
          >
            &times;
          </button>
        </div>
      )}

      {/* 2. Discreet Non-Intrusive Update Notification Banner (Normal / Important / Deferred) */}
      {isBannerVisible && (
        <div className="dovi-update-banner" role="region" aria-label="Application update available">
          <div className="dovi-update-banner__body">
            <img
              src="/logo-192.png"
              alt="DOVI"
              className="dovi-update-banner__icon"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/logo.jpg?v=2';
              }}
            />
            <div className="dovi-update-banner__copy">
              <div className="dovi-update-banner__title">
                {status === 'deferred-transaction'
                  ? 'DOVI update ready after checkout'
                  : availableManifest?.releaseType === 'important'
                  ? `Important DOVI update${targetVersion ? ` (v${targetVersion})` : ''} ready`
                  : 'An improved version of DOVI is ready!'}
              </div>
              <div className="dovi-update-banner__sub">
                {status === 'deferred-transaction'
                  ? 'Finish your current checkout or payment first—no unsaved details will be lost.'
                  : availableManifest?.releaseNotes
                  ? availableManifest.releaseNotes.length > 110
                    ? `${availableManifest.releaseNotes.slice(0, 107).trim()}...`
                    : availableManifest.releaseNotes
                  : targetVersion
                  ? `Version ${targetVersion} is ready with the latest improvements.`
                  : 'Update now to enjoy the latest improvements.'}
              </div>
            </div>
          </div>

          <div className="dovi-update-banner__actions">
            {status !== 'deferred-transaction' && (
              <button
                type="button"
                onClick={onStartUpdate}
                className="dovi-update-banner__primary"
              >
                Update Now
              </button>
            )}
            <button
              type="button"
              onClick={onRemindLater}
              className="dovi-update-banner__secondary"
            >
              {status === 'deferred-transaction' ? 'OK' : 'Remind Me Later'}
            </button>
          </div>
        </div>
      )}

      {/* 3. Full DOVI Branded Update Progress & Mandatory Upgrade Modal */}
      {isUpdateModalOpen && (
        <div
          className="dovi-pwa-modal-backdrop"
          onClick={() => {
            if (!isCriticalMandatory || isProtectedRouteActive || status === 'completed') {
              onCloseModal();
            }
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="dovi-app-update-title"
        >
          <div className="dovi-pwa-modal-card" onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div className="dovi-pwa-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                <img
                  src="/logo-192.png"
                  alt="DOVI"
                  className="dovi-pwa-modal-icon"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = '/logo.jpg?v=2';
                  }}
                />
                <div style={{ minWidth: 0 }}>
                  <h3 id="dovi-app-update-title" className="dovi-pwa-modal-title">
                    {isCriticalMandatory
                      ? 'Important DOVI Update Required'
                      : status === 'completed'
                      ? 'DOVI Updated Successfully'
                      : status === 'failed'
                      ? 'Update Could Not Complete'
                      : 'Updating DOVI'}
                  </h3>
                  <p className="dovi-pwa-modal-brand">
                    Current: v{currentVersion}
                    {targetVersion ? ` → Target: v${targetVersion}` : ''}
                  </p>
                </div>
              </div>

              {(!isCriticalMandatory || isProtectedRouteActive || status === 'completed') && (
                <button
                  type="button"
                  onClick={onCloseModal}
                  className="dovi-pwa-modal-close"
                  aria-label="Close update dialog"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              )}
            </div>

            {/* Release Explanation (for critical or available updates) */}
            {(status === 'available' || isCriticalMandatory) && !isInProgress && status !== 'failed' && status !== 'completed' && (
              <div className="dovi-pwa-status-panel dovi-pwa-status-panel--warn">
                <p className="dovi-pwa-status-label">
                  {criticalDetail?.message ||
                    statusMessage ||
                    'A newer version of DOVI is ready to install.'}
                </p>
                {(criticalDetail?.releaseNotes || availableManifest?.releaseNotes) && (
                  <p className="dovi-pwa-status-hint">
                    {criticalDetail?.releaseNotes || availableManifest?.releaseNotes}
                  </p>
                )}
                {isProtectedRouteActive && (
                  <p className="dovi-pwa-status-hint" style={{ color: '#9a3412', fontWeight: 600 }}>
                    You appear to be in an active checkout or payment step. Finish or save your transaction safely before refreshing.
                  </p>
                )}
              </div>
            )}

            {/* Genuine Progress Panel (Real % ONLY when measurable bytes exist; indeterminate otherwise) */}
            {isInProgress && (
              <div className="dovi-pwa-status-panel" role="status" aria-live="polite">
                {hasMeasurablePercent ? (
                  <>
                    <div className="dovi-pwa-progress-header">
                      <span className="dovi-pwa-progress-caption">Downloading update</span>
                      <span className="dovi-pwa-progress-pct">{progress.percent}%</span>
                    </div>
                    <div className="dovi-pwa-progress-track">
                      <div
                        className="dovi-pwa-progress-bar-determinate"
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                  </>
                ) : (
                  <div className="dovi-pwa-progress-track" aria-hidden="true">
                    <div className="dovi-pwa-progress-bar" />
                  </div>
                )}

                <p className="dovi-pwa-status-label">
                  {status === 'checking' && 'Checking for updates...'}
                  {status === 'preparing' && 'Preparing the new version...'}
                  {status === 'downloading' && 'Downloading application assets...'}
                  {status === 'installing' && 'Installing the new service worker...'}
                  {status === 'activating' && 'Activating the new version...'}
                  {status === 'verifying' && 'Verifying the update...'}
                </p>
                {statusMessage && (
                  <p className="dovi-pwa-status-hint">{statusMessage}</p>
                )}
              </div>
            )}

            {/* Failure / Offline Panel */}
            {status === 'failed' && (
              <div className="dovi-pwa-status-panel dovi-pwa-status-panel--warn" role="alert">
                <p className="dovi-pwa-status-label">
                  {isOfflineError
                    ? 'Internet connection required'
                    : 'Update could not be completed'}
                </p>
                <p className="dovi-pwa-status-hint">
                  {errorMessage ||
                    'Please check your connection and try again. Your existing DOVI session has been preserved.'}
                </p>
              </div>
            )}

            {/* Completed Panel */}
            {status === 'completed' && (
              <div className="dovi-pwa-status-panel dovi-pwa-status-panel--success" role="status" aria-live="polite">
                <div className="dovi-pwa-status-icon dovi-pwa-status-icon--success" aria-hidden="true">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </div>
                <p className="dovi-pwa-status-label">DOVI is up to date (v{currentVersion})!</p>
              </div>
            )}

            {/* Footer Controls */}
            <div className="dovi-pwa-modal-footer">
              {(status === 'available' || status === 'deferred-transaction' || status === 'failed') && (
                <button
                  type="button"
                  onClick={onStartUpdate}
                  className="dovi-pwa-modal-done-btn"
                >
                  {status === 'failed' ? 'Retry Update' : 'Update Now'}
                </button>
              )}

              {isCriticalMandatory && isProtectedRouteActive && !isInProgress && (
                <button
                  type="button"
                  onClick={onCloseModal}
                  className="dovi-pwa-modal-secondary-btn"
                >
                  Finish Active Checkout First
                </button>
              )}

              {!isCriticalMandatory && !isInProgress && status !== 'completed' && (
                <button
                  type="button"
                  onClick={onRemindLater}
                  className="dovi-pwa-modal-secondary-btn"
                >
                  Remind Me Later
                </button>
              )}

              {status === 'completed' && (
                <button
                  type="button"
                  onClick={onCloseModal}
                  className="dovi-pwa-modal-done-btn"
                >
                  Done
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
