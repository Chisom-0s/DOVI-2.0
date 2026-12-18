import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import ChristmasFireworksCanvas from './splash/ChristmasFireworksCanvas';
import ChristmasDecorations from './splash/ChristmasDecorations';
import MerryChristmasMarquee from './splash/MerryChristmasMarquee';
import DoviChristmasLogo from './splash/DoviChristmasLogo';
import ChristmasSpinner from './splash/ChristmasSpinner';
import './splash/splash.css';

export const MIN_SPLASH_DURATION_MS = 5000;
export const SPLASH_FADE_MS = 480;
export const MAX_SPLASH_WAIT_MS = 10000;

export interface DoviSplashScreenProps {
  onComplete: () => void;
  /**
   * Optional readiness signal from parent/route initialization.
   * Splash stays visible for at least MIN_SPLASH_DURATION_MS (5 seconds)
   * and waits for both isReady and auth/DOM initialization (up to MAX_SPLASH_WAIT_MS).
   */
  isReady?: boolean;
  /** Override minimum presentation duration in ms (default: 5000ms) */
  minDurationMs?: number;
}

/**
 * DoviSplashScreen — Premium Animated Christmas Edition
 *
 * Orchestrates:
 *  - Continuous background fireworks canvas (behind all branding)
 *  - Flowing Dovi orange & green decorative waves + subtle Christmas accents
 *  - Continuous seamless left-to-right "MERRY CHRISTMAS" marquee
 *  - Official Dovi brand logo with proportional Christmas Santa hat + slogan
 *  - Continuously rotating orange-to-gold loading spinner
 *  - Crisp "POWERED BY / DOVIGRADE VENTURES LIMITED" company wordmark
 *
 * Transitions out smoothly only after BOTH:
 *  1) The minimum splash duration (5 seconds) has elapsed, AND
 *  2) Essential application initialization is ready.
 */
export default function DoviSplashScreen({
  onComplete,
  isReady = true,
  minDurationMs = MIN_SPLASH_DURATION_MS,
}: DoviSplashScreenProps) {
  const { isLoading: authLoading } = useAuth();

  const [isEntered, setIsEntered] = useState(false);
  const [minElapsed, setMinElapsed] = useState(false);
  const [domReady, setDomReady] = useState(() =>
    typeof document !== 'undefined' ? document.readyState !== 'loading' : true
  );
  const [logoReady, setLogoReady] = useState(false);
  const [initTimedOut, setInitTimedOut] = useState(false);
  const [isExiting, setIsExiting] = useState(false);

  const hasCompletedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  // 1. Trigger smooth entrance animation on mount
  useEffect(() => {
    const enterRaf = window.requestAnimationFrame(() => {
      setIsEntered(true);
    });
    return () => window.cancelAnimationFrame(enterRaf);
  }, []);

  // 2. Minimum splash presentation timer (3.5s default)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setMinElapsed(true);
    }, minDurationMs);
    return () => window.clearTimeout(timer);
  }, [minDurationMs]);

  // 3. Track DOM readiness & logo load fallback (never blocked by slow 3rd-party widgets)
  useEffect(() => {
    const logoFallback = window.setTimeout(() => {
      setLogoReady(true);
    }, 600);

    let onDomReady: (() => void) | null = null;
    if (!domReady && typeof document !== 'undefined') {
      onDomReady = () => setDomReady(true);
      document.addEventListener('DOMContentLoaded', onDomReady, { once: true });
    }

    // Safety ceiling so an unreachable backend never traps the user indefinitely
    const maxWaitTimer = window.setTimeout(() => {
      setInitTimedOut(true);
    }, MAX_SPLASH_WAIT_MS);

    return () => {
      window.clearTimeout(logoFallback);
      window.clearTimeout(maxWaitTimer);
      if (onDomReady) {
        document.removeEventListener('DOMContentLoaded', onDomReady);
      }
    };
  }, [domReady]);

  const isAppReady = initTimedOut || (isReady && !authLoading && domReady && logoReady);

  // 4. Begin smooth fade-out once BOTH minimum duration AND app initialization are satisfied
  useEffect(() => {
    if (!minElapsed || !isAppReady || isExiting) return;
    setIsExiting(true);
  }, [minElapsed, isAppReady, isExiting]);

  // 5. Unmount cleanly after CSS fade-out transition completes
  useEffect(() => {
    if (!isExiting || hasCompletedRef.current) return;
    const finishTimer = window.setTimeout(() => {
      if (hasCompletedRef.current) return;
      hasCompletedRef.current = true;
      onCompleteRef.current();
    }, SPLASH_FADE_MS);

    return () => window.clearTimeout(finishTimer);
  }, [isExiting]);

  return (
    <div
      className={`dovi-xmas-splash${isExiting ? ' dovi-xmas-splash--exiting' : ''}`}
      style={{ touchAction: 'none' }}
      aria-label="Dovi Shop Christmas Welcome Screen"
    >
      {/* Background Layer 1: Continuously Animated Fireworks */}
      <ChristmasFireworksCanvas />

      {/* Background Layer 2: Flowing Orange/Green Waves & Subtle Festive Decorations */}
      <ChristmasDecorations />

      {/* Foreground Top Zone: Continuous Left-to-Right "MERRY CHRISTMAS" */}
      <header className="dovi-xmas-top-zone">
        <MerryChristmasMarquee />
      </header>

      {/* Foreground Center Zone: Official Dovi Christmas Logo, Slogan & Rotating Spinner */}
      <main
        className={`dovi-xmas-center-zone${isEntered ? ' dovi-xmas-center-zone--visible' : ''}`}
      >
        <DoviChristmasLogo onLogoLoad={() => setLogoReady(true)} />
        <ChristmasSpinner />
      </main>

      {/* Foreground Bottom Zone: Official Company Wordmark */}
      <footer
        className={`dovi-xmas-bottom-zone${isEntered ? ' dovi-xmas-bottom-zone--visible' : ''}`}
      >
        <div className="dovi-xmas-wordmark-backdrop">
          <div className="dovi-xmas-powered-row">
            <span className="dovi-xmas-powered-line" aria-hidden="true" />
            <span className="dovi-xmas-powered-label">POWERED BY</span>
            <span
              className="dovi-xmas-powered-line dovi-xmas-powered-line--right"
              aria-hidden="true"
            />
          </div>
          <p className="dovi-xmas-company-name">DOVIGRADE VENTURES LIMITED</p>
        </div>
      </footer>
    </div>
  );
}
