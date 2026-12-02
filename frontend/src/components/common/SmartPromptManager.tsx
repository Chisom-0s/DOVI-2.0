import { useLocation } from 'react-router-dom';
import CookieConsentBanner from './CookieConsentBanner';
import PWAInstallPrompt from './PWAInstallPrompt';
import NotificationPrompt from './NotificationPrompt';
import MobileAppPrompt from './MobileAppPrompt';

const AUTH_ROUTES = new Set(['/login', '/register', '/forgot-password', '/reset-password', '/verify-email']);

/**
 * SmartPromptManager sits at the root of the application (inside PromptEngineProvider)
 * and renders all prompt components.
 * The PromptEngineContext ensures that only ONE prompt is visible at a time.
 */
export default function SmartPromptManager() {
  const { pathname } = useLocation();
  if (AUTH_ROUTES.has(pathname)) {
    return null;
  }

  return (
    <>
      <CookieConsentBanner />
      <NotificationPrompt />
      <PWAInstallPrompt />
      <MobileAppPrompt />
    </>
  );
}
