import { useState, useCallback, useEffect } from 'react';
import { Toaster } from 'react-hot-toast';
import '@/utils/toastDedupe';
import { AuthProvider } from '@/contexts/AuthContext';
import { CartProvider } from '@/contexts/CartContext';
import { GiveawayProvider } from '@/contexts/GiveawayContext';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { PromptEngineProvider } from '@/contexts/PromptEngineContext';
import AppRouter from '@/router';
import DoviSplashScreen from '@/components/common/DoviSplashScreen';
import SmartsuppChat from '@/components/common/SmartsuppChat';

// ============================================================
// App
// Root component — wraps everything in:
//   ErrorBoundary → AuthProvider → CartProvider → Router
// Toaster is outside router so toasts work on any page.
// ============================================================
export default function App() {
  const [showSplash, setShowSplash] = useState(() => {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return !sessionStorage.getItem('dovi_splash_shown');
    }
    return false;
  });

  const [isAppReady, setIsAppReady] = useState(() => {
    if (typeof window === 'undefined') return true;
    // On the homepage, wait until initial homepage catalogue hydration settles
    // so the splash screen never transitions to an incomplete or blank screen.
    const isHomeRoute = window.location.pathname === '/' || window.location.pathname === '';
    if (!isHomeRoute) return true;
    return Boolean((window as any).__DOVI_HOMEPAGE_READY__);
  });

  useEffect(() => {
    if (!showSplash || isAppReady || typeof window === 'undefined') return;
    if ((window as any).__DOVI_HOMEPAGE_READY__) {
      setIsAppReady(true);
      return;
    }
    const handleHomepageReady = () => {
      setIsAppReady(true);
    };
    window.addEventListener('dovi-homepage-ready', handleHomepageReady);
    return () => {
      window.removeEventListener('dovi-homepage-ready', handleHomepageReady);
    };
  }, [showSplash, isAppReady]);

  const handleSplashComplete = useCallback(() => {
    try {
      sessionStorage.setItem('dovi_splash_shown', 'true');
    } catch {
      // ignore storage errors
    }
    setShowSplash(false);
  }, []);

  return (
    <ErrorBoundary>
      <AuthProvider>
        <PromptEngineProvider>
          <CartProvider>
            <GiveawayProvider>
            {showSplash && (
              <DoviSplashScreen
                onComplete={handleSplashComplete}
                isReady={isAppReady}
              />
            )}
            <AppRouter />
            <SmartsuppChat />
            <Toaster
              position="top-right"
              gutter={8}
              toastOptions={{
                duration: 3500,
                style: {
                  fontSize: '0.875rem',
                  fontFamily: 'var(--font-sans)',
                  maxWidth: '380px',
                  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.12)',
                },
                error: {
                  duration: 3500,
                },
              }}
            />
          </GiveawayProvider>
          </CartProvider>
        </PromptEngineProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

