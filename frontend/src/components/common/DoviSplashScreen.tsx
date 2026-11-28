import { useState, useEffect } from 'react';

interface DoviSplashScreenProps {
  onComplete: () => void;
}

export default function DoviSplashScreen({ onComplete }: DoviSplashScreenProps) {
  const [isAnimated, setIsAnimated] = useState(false);
  const [isFadingOut, setIsFadingOut] = useState(false);

  useEffect(() => {
    // 1. Logo animations trigger shortly after mounting
    const animTimer = setTimeout(() => {
      setIsAnimated(true);
    }, 100);

    // 2. Splash screen duration
    const fadeTimer = setTimeout(() => { setIsFadingOut(true); }, 1000);

    // 3. Complete callback triggers after fade-out transition concludes (500ms transition)
    const completeTimer = setTimeout(() => { onComplete(); }, 1400);

    return () => {
      clearTimeout(animTimer);
      clearTimeout(fadeTimer);
      clearTimeout(completeTimer);
    };
  }, [onComplete]);

  // Centered single-column layout keeping elements grouped and visible on all mobile viewports
  const containerStyles: React.CSSProperties = {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100vw',
    height: '100dvh',
    minHeight: '100vh',
    backgroundColor: '#ffffff',
    background: '#ffffff',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center', // Center group vertically
    zIndex: 999999, // Ensure it covers everything
    overflow: 'hidden',
    transition: 'opacity 500ms ease-in-out',
    opacity: isFadingOut ? 0 : 1,
    pointerEvents: isFadingOut ? 'none' : 'auto',
    padding: 0,
    margin: 0,
    border: 'none',
    boxSizing: 'border-box',
  };

  const centerSectionStyles: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    maxWidth: '360px',
    padding: '0 24px',
    boxSizing: 'border-box',
    border: 'none',
    background: 'transparent',
  };

  const logoStyles: React.CSSProperties = {
    width: 'auto',
    height: 'auto',
    maxWidth: 'min(220px, 65vw)',
    maxHeight: 'min(220px, 32vh)',
    aspectRatio: '1 / 1',
    objectFit: 'contain',
    objectPosition: 'center',
    mixBlendMode: 'multiply',
    display: 'block',
    border: 'none',
    outline: 'none',
    boxShadow: 'none',
    transition: 'transform 800ms cubic-bezier(0.16, 1, 0.3, 1), opacity 800ms ease-out',
    transform: isAnimated ? 'scale(1)' : 'scale(0.92)',
    opacity: isAnimated ? 1 : 0,
  };

  // Embed CSS keyframes dynamically in JSX for self-contained Sequential Dot Bounce
  const inlineStyles = `
    @keyframes doviDotBounce {
      0%, 80%, 100% { transform: scale(0.4); opacity: 0.4; }
      40% { transform: scale(1); opacity: 1; }
    }
    .dovi-dot-loader {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      margin-top: 36px;
      height: 20px;
    }
    .dovi-dot {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background-color: var(--color-primary, #ff7a00);
      animation: doviDotBounce 1.4s infinite ease-in-out both;
    }
    .dovi-dot:nth-child(1) { animation-delay: -0.32s; }
    .dovi-dot:nth-child(2) { animation-delay: -0.16s; background-color: var(--color-success, #27ae60); }
    .dovi-dot:nth-child(3) { animation-delay: 0s; }
  `;

  return (
    <div style={{ ...containerStyles, cursor: 'pointer' }} onClick={onComplete}>
      <style dangerouslySetInnerHTML={{ __html: inlineStyles }} />

      <div style={centerSectionStyles}>
        {/* Middle Area: Official Dovi Dove Logo */}
        <img
          src="/logo.jpg?v=2"
          alt="Dovi Logo"
          style={logoStyles}
        />

        {/* Tagline directly beneath the logo */}
        <p
          style={{
            margin: '14px 0 0 0',
            fontSize: '16px',
            fontWeight: 600,
            color: '#4b5563',
            letterSpacing: '0.2px',
            transition: 'opacity 1000ms ease-out',
            opacity: isAnimated ? 1 : 0,
            textAlign: 'center',
          }}
        >
          Shop Smart. Feel Good.
        </p>

        {/* Circular Dot Pulsing Loader */}
        <div className="dovi-dot-loader">
          <div className="dovi-dot" />
          <div className="dovi-dot" />
          <div className="dovi-dot" />
        </div>
      </div>

      {/* Bottom of Splash Screen: Subtle, Professional Company Attribution */}
      <div
        style={{
          position: 'absolute',
          bottom: 'calc(24px + env(safe-area-inset-bottom, 0px))',
          left: 0,
          right: 0,
          textAlign: 'center',
          fontSize: '13px',
          fontWeight: 500,
          color: '#9ca3af',
          letterSpacing: '0.2px',
          transition: 'opacity 1000ms ease-out',
          opacity: isAnimated ? 1 : 0,
          padding: '0 16px',
          boxSizing: 'border-box',
        }}
      >
        Powered by DOVIGRADE VENTURES LTD.
      </div>
    </div>
  );
}
