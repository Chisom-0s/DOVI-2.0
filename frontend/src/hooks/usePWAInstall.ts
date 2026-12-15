import { usePWAInstallContext } from '@/contexts/PWAInstallContext';

/**
 * Shared PWA installation hook backed by the root-level PWAInstallProvider.
 * Preserves the existing { pwaState, isIOS, triggerInstall } API used by
 * PWAInstallPrompt while exposing full shared installation state to GetAppButton.
 */
export function usePWAInstall() {
  return usePWAInstallContext();
}
