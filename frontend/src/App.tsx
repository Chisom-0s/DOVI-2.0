import { Toaster } from 'react-hot-toast';
import '@/utils/toastDedupe';
import { AuthProvider } from '@/contexts/AuthContext';
import { CartProvider } from '@/contexts/CartContext';
import { GiveawayProvider } from '@/contexts/GiveawayContext';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { PromptEngineProvider } from '@/contexts/PromptEngineContext';
import { PWAInstallProvider } from '@/contexts/PWAInstallContext';
import { AppUpdateProvider } from '@/contexts/AppUpdateContext';
import AppRouter from '@/router';
import SmartsuppChat from '@/components/common/SmartsuppChat';

// ============================================================
// App
// Root component — wraps everything in:
//   ErrorBoundary → AuthProvider → CartProvider → Router
// Toaster is outside router so toasts work on any page.
// ============================================================
export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <PromptEngineProvider>
          <PWAInstallProvider>
            <AppUpdateProvider>
              <CartProvider>
                <GiveawayProvider>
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
            </AppUpdateProvider>
          </PWAInstallProvider>
        </PromptEngineProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

