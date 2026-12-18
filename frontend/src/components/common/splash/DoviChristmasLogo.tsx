import { useState } from 'react';

interface DoviChristmasLogoProps {
  onLogoLoad?: () => void;
}

/**
 * DoviChristmasLogo
 * Renders the genuine existing Dovi brand logo asset (/logo-512.png with /logo.jpg fallback)
 * at its exact original undistorted proportions, adds a proportionally anchored vector
 * Christmas Santa hat perched atop the 'o' of Dovi, and renders the crisp official
 * "Shop Smart, Feel Good!" slogan below with Dovi orange brand accents.
 */
export default function DoviChristmasLogo({ onLogoLoad }: DoviChristmasLogoProps) {
  const [imgSrc, setImgSrc] = useState('/logo-512.png');

  return (
    <div className="dovi-xmas-logo-stage">
      {/* Pure white soft radial halo keeps white dove brilliant over background fireworks */}
      <div className="dovi-xmas-logo-halo" aria-hidden="true" />

      <div className="dovi-xmas-logo-frame">
        <div className="dovi-xmas-logo-canvas-box">
          <img
            src={imgSrc}
            alt="Dovi Shop Logo"
            className="dovi-xmas-logo-img"
            width={512}
            height={512}
            decoding="sync"
            onLoad={onLogoLoad}
            onError={() => {
              if (imgSrc !== '/logo.jpg') {
                setImgSrc('/logo.jpg');
              } else {
                onLogoLoad?.();
              }
            }}
          />

          {/* Christmas Santa Hat SVG anchored accurately on the 'o' of Dovi */}
          <svg
            className="dovi-xmas-santa-hat"
            viewBox="0 0 120 96"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="doviSantaVelvet" x1="18%" y1="10%" x2="88%" y2="85%">
                <stop offset="0%" stopColor="#EF233C" />
                <stop offset="48%" stopColor="#C8102E" />
                <stop offset="100%" stopColor="#8A061B" />
              </linearGradient>
              <linearGradient id="doviSantaHighlight" x1="20%" y1="0%" x2="70%" y2="100%">
                <stop offset="0%" stopColor="#FF758F" stopOpacity="0.62" />
                <stop offset="100%" stopColor="#C8102E" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="doviSantaFur" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="65%" stopColor="#F5F7FA" />
                <stop offset="100%" stopColor="#DFE5EC" />
              </linearGradient>
              <radialGradient id="doviSantaPom" cx="38%" cy="34%" r="65%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="70%" stopColor="#F1F4F8" />
                <stop offset="100%" stopColor="#D3DBE4" />
              </radialGradient>
            </defs>

            {/* Draped plush red Santa cap */}
            <path
              d="M15 56 C20 26 48 6 76 12 C95 16 105 33 102 58 C100 66 93 68 88 61 C83 49 76 42 63 39 C44 35 28 48 15 56 Z"
              fill="url(#doviSantaVelvet)"
            />
            {/* Soft velvet sheen on crown */}
            <path
              d="M27 42 C34 22 55 12 75 16 C83 18 89 23 92 31 C76 23 51 24 27 42 Z"
              fill="url(#doviSantaHighlight)"
            />
            {/* Crease shadow where tip folds over */}
            <path
              d="M65 26 C81 29 90 42 89 58"
              stroke="#6F0415"
              strokeWidth="2.4"
              strokeLinecap="round"
              opacity="0.35"
            />
            {/* Fluffy curved white fur trim hugging the top curve of the 'o' */}
            <path
              d="M10 56 C10 47 26 42 48 45 C70 48 86 58 88 68 C90 77 78 81 66 76 C50 69 32 67 16 70 C10 71 10 62 10 56 Z"
              fill="url(#doviSantaFur)"
              stroke="#E6EBF1"
              strokeWidth="1"
            />
            {/* Fluffy pom-pom dangling gently at top-right */}
            <circle cx="98" cy="68" r="12.5" fill="url(#doviSantaPom)" stroke="#E4E9F0" strokeWidth="1" />
          </svg>
        </div>
      </div>

      {/* Crisp Official Slogan */}
      <div className="dovi-xmas-slogan-row">
        <span className="dovi-xmas-slogan-bar" aria-hidden="true" />
        <p className="dovi-xmas-slogan-text">Shop Smart, Feel Good!</p>
        <span className="dovi-xmas-slogan-bar" aria-hidden="true" />
      </div>
    </div>
  );
}

