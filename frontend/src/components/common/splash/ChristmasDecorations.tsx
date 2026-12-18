import React from 'react';

interface SparkleConfig {
  top?: string;
  bottom?: string;
  left?: string;
  right?: string;
  size: number;
  duration: string;
  delay: string;
  color: string;
}

const SPARKLES: SparkleConfig[] = [
  { top: '17%', left: '58%', size: 12, duration: '3.1s', delay: '0s', color: '#F0B429' },
  { top: '28%', left: '12%', size: 14, duration: '3.7s', delay: '-1.1s', color: '#F4C44E' },
  { top: '31%', right: '11%', size: 13, duration: '2.9s', delay: '-0.6s', color: '#FF9B35' },
  { top: '48%', left: '7%', size: 11, duration: '3.4s', delay: '-2.0s', color: '#F0B429' },
  { top: '46%', right: '8%', size: 12, duration: '3.8s', delay: '-1.5s', color: '#F5C451' },
  { bottom: '28%', left: '18%', size: 15, duration: '3.3s', delay: '-0.8s', color: '#E8A825' },
  { bottom: '24%', right: '15%', size: 13, duration: '3.5s', delay: '-2.2s', color: '#FF8A1E' },
  { bottom: '15%', left: '42%', size: 11, duration: '3.0s', delay: '-1.3s', color: '#F4C44E' },
];

/**
 * ChristmasDecorations
 * Lightweight, zero-network-request SVG brand waves, subtle Christmas pine/ornaments,
 * tasteful bottom-left wrapped gifts, and ambient golden twinkling sparkles.
 */
export default function ChristmasDecorations() {
  return (
    <div className="dovi-xmas-decor-layer" aria-hidden="true">
      {/* Top Flowing Dovi Orange & Deep Green Wave */}
      <svg
        className="dovi-xmas-wave-top"
        viewBox="0 0 430 120"
        preserveAspectRatio="none"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="doviTopOrange" x1="0%" y1="0%" x2="100%" y2="85%">
            <stop offset="0%" stopColor="#FF6B00" />
            <stop offset="60%" stopColor="#FF881A" />
            <stop offset="100%" stopColor="#FFA23B" />
          </linearGradient>
          <linearGradient id="doviTopGreen" x1="15%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#085921" />
            <stop offset="60%" stopColor="#10782F" />
            <stop offset="100%" stopColor="#1B963E" />
          </linearGradient>
        </defs>
        {/* Outer sweeping vibrant Dovi orange ribbon */}
        <path
          d="M84 0 H430 V96 C348 118 265 92 204 42 C164 10 126 0 84 0 Z"
          fill="url(#doviTopOrange)"
        />
        {/* Clean crisp white separator curve */}
        <path
          d="M174 0 H430 V82 C356 105 292 78 240 28 C218 8 196 0 174 0 Z"
          fill="#FFFFFF"
        />
        {/* Inner deep Dovi green wave */}
        <path
          d="M214 0 H430 V74 C368 93 314 68 266 22 C248 6 232 0 214 0 Z"
          fill="url(#doviTopGreen)"
        />
        {/* Subtle deeper green depth highlight */}
        <path
          d="M276 0 H430 V58 C384 72 338 52 302 18 C292 9 284 0 276 0 Z"
          fill="#074B1B"
          opacity="0.32"
        />
      </svg>

      {/* Top-Left Subtle Evergreen Pine Sprig & Glossy Ornaments */}
      <svg
        className="dovi-xmas-pine-accent"
        viewBox="0 0 180 170"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <radialGradient id="doviGoldBauble" cx="35%" cy="30%" r="68%">
            <stop offset="0%" stopColor="#FFE79E" />
            <stop offset="38%" stopColor="#FF961F" />
            <stop offset="78%" stopColor="#CC5500" />
            <stop offset="100%" stopColor="#7C2D00" />
          </radialGradient>
          <radialGradient id="doviGreenBauble" cx="35%" cy="30%" r="68%">
            <stop offset="0%" stopColor="#78E08F" />
            <stop offset="40%" stopColor="#138534" />
            <stop offset="80%" stopColor="#09521E" />
            <stop offset="100%" stopColor="#043010" />
          </radialGradient>
          <linearGradient id="doviRibbonGold" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FDE293" />
            <stop offset="50%" stopColor="#D99B26" />
            <stop offset="100%" stopColor="#9A680D" />
          </linearGradient>
        </defs>

        {/* Subtle golden curling ribbon accent */}
        <path
          d="M28 52 C14 78 38 92 22 118 C14 131 24 142 35 134 C44 127 28 112 36 96"
          stroke="url(#doviRibbonGold)"
          strokeWidth="4.2"
          strokeLinecap="round"
          opacity="0.82"
        />

        {/* Hanging Green Bauble (Left) */}
        <g className="dovi-xmas-ornament-sway-a">
          <line x1="48" y1="22" x2="48" y2="70" stroke="#D9A438" strokeWidth="1.5" />
          <rect x="42.5" y="68" width="11" height="6" rx="2" fill="url(#doviRibbonGold)" />
          <circle cx="48" cy="94" r="21" fill="url(#doviGreenBauble)" />
          {/* Delicate gold snowflake motif on green ornament */}
          <g stroke="#FFE599" strokeWidth="1.1" strokeLinecap="round" opacity="0.65">
            <line x1="48" y1="84" x2="48" y2="104" />
            <line x1="38" y1="94" x2="58" y2="94" />
            <line x1="41" y1="87" x2="55" y2="101" />
            <line x1="55" y1="87" x2="41" y2="101" />
          </g>
          <ellipse cx="41" cy="85" rx="5.5" ry="3.2" transform="rotate(-32 41 85)" fill="#FFFFFF" opacity="0.45" />
        </g>

        {/* Hanging Dovi Orange-Gold Bauble (Right) */}
        <g className="dovi-xmas-ornament-sway-b">
          <line x1="94" y1="10" x2="94" y2="41" stroke="#D9A438" strokeWidth="1.5" />
          <rect x="89" y="39" width="10" height="5.5" rx="2" fill="url(#doviRibbonGold)" />
          <circle cx="94" cy="63" r="19" fill="url(#doviGoldBauble)" />
          <ellipse cx="87.5" cy="54.5" rx="5" ry="3" transform="rotate(-30 87.5 54.5)" fill="#FFFFFF" opacity="0.5" />
        </g>

        {/* Evergreen Pine Boughs at Top-Left Corner */}
        <g strokeLinecap="round">
          <path d="M-4 6 Q55 18 118 4" stroke="#08441A" strokeWidth="4.5" />
          <path d="M-4 18 Q48 44 88 52" stroke="#0C5B24" strokeWidth="3.8" />
          <path d="M-4 32 Q32 62 56 84" stroke="#0E6B2B" strokeWidth="3.2" />
          {/* Layered crisp pine needles */}
          <path
            d="M8 10 L20 -2 M18 12 L34 2 M30 14 L46 4 M44 16 L60 5 M58 17 L76 6 M74 16 L92 5 M88 14 L106 3 M102 10 L118 0"
            stroke="#167B35"
            strokeWidth="2.4"
          />
          <path
            d="M12 14 L24 28 M24 18 L36 32 M38 22 L48 36 M52 24 L64 38 M66 23 L78 36 M80 20 L92 32 M94 16 L108 26"
            stroke="#1D913F"
            strokeWidth="2.2"
          />
          <path
            d="M6 28 L22 36 M16 36 L34 44 M26 44 L44 52 M36 52 L54 58 M48 56 L66 60 M60 54 L78 56"
            stroke="#0F692A"
            strokeWidth="2.1"
          />
          <path
            d="M4 40 L18 56 M12 52 L24 68 M22 62 L32 78 M32 70 L42 84"
            stroke="#1A883A"
            strokeWidth="2"
          />
          {/* Subtle festive crimson holly berries */}
          <circle cx="30" cy="24" r="3.4" fill="#C9222B" />
          <circle cx="37" cy="28" r="3.1" fill="#E0313A" />
          <circle cx="29" cy="31" r="2.8" fill="#B01B24" />
        </g>
      </svg>

      {/* Bottom Flowing Dovi Orange & Deep Green Wave */}
      <svg
        className="dovi-xmas-wave-bottom"
        viewBox="0 0 430 116"
        preserveAspectRatio="none"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="doviBottomOrange" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FF6B00" />
            <stop offset="55%" stopColor="#FF881A" />
            <stop offset="100%" stopColor="#FF6E00" />
          </linearGradient>
          <linearGradient id="doviBottomGreen" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#074B1B" />
            <stop offset="55%" stopColor="#0E6F2B" />
            <stop offset="100%" stopColor="#1B963E" />
          </linearGradient>
        </defs>
        {/* Flowing orange upper crest */}
        <path
          d="M0 16 C68 64 134 84 218 68 C302 52 368 24 430 34 V116 H0 V16 Z"
          fill="url(#doviBottomOrange)"
        />
        {/* Clean white highlight ribbon */}
        <path
          d="M0 44 C78 88 158 96 244 76 C318 59 376 40 430 50 V116 H0 V44 Z"
          fill="#FFFFFF"
          opacity="0.95"
        />
        {/* Deep Dovi green lower wave */}
        <path
          d="M0 54 C84 96 164 102 252 82 C324 65 378 48 430 58 V116 H0 V54 Z"
          fill="url(#doviBottomGreen)"
        />
      </svg>

      {/* Bottom-Left Tasteful Christmas Gift Accent */}
      <svg
        className="dovi-xmas-gifts-accent"
        viewBox="0 0 210 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="doviGiftOrange" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FF8E24" />
            <stop offset="100%" stopColor="#D64900" />
          </linearGradient>
          <linearGradient id="doviGiftGreen" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#1C8C3D" />
            <stop offset="100%" stopColor="#084D1C" />
          </linearGradient>
          <linearGradient id="doviGiftGold" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFE499" />
            <stop offset="50%" stopColor="#E6A628" />
            <stop offset="100%" stopColor="#B37912" />
          </linearGradient>
        </defs>

        {/* Subtle pine sprigs peeking behind gifts */}
        <g stroke="#0D6427" strokeWidth="2.4" strokeLinecap="round">
          <path d="M98 76 L112 58 M104 78 L120 66 M112 84 L132 76" />
          <path d="M138 112 L166 96 M146 114 L176 104 M154 116 L186 112" />
        </g>

        {/* Primary Orange Dovi Gift Box */}
        <g>
          <rect x="8" y="42" width="76" height="68" rx="4" fill="url(#doviGiftOrange)" />
          {/* Box lid */}
          <rect x="4" y="34" width="84" height="14" rx="3.5" fill="#FF7A00" />
          <rect x="4" y="46" width="84" height="3" fill="#B53D00" opacity="0.35" />
          {/* Gold vertical & horizontal ribbon */}
          <rect x="39" y="34" width="14" height="76" fill="url(#doviGiftGold)" />
          {/* Sculpted gold bow */}
          <path
            d="M46 35 C34 20 18 22 22 33 C25 38 38 36 46 35 Z"
            fill="url(#doviGiftGold)"
          />
          <path
            d="M46 35 C58 20 74 22 70 33 C67 38 54 36 46 35 Z"
            fill="url(#doviGiftGold)"
          />
          <circle cx="46" cy="34" r="4.5" fill="#FFE69E" />
        </g>

        {/* Companion Deep Green Gift Box */}
        <g>
          <rect x="82" y="72" width="52" height="44" rx="3.5" fill="url(#doviGiftGreen)" />
          <rect x="79" y="66" width="58" height="10" rx="2.5" fill="#157A33" />
          <rect x="103" y="66" width="10" height="50" fill="url(#doviGiftGold)" />
          <path
            d="M108 66 C100 56 89 58 92 65 C94 68 102 67 108 66 Z"
            fill="url(#doviGiftGold)"
          />
          <path
            d="M108 66 C116 56 127 58 124 65 C122 68 114 67 108 66 Z"
            fill="url(#doviGiftGold)"
          />
          <circle cx="108" cy="65.5" r="3.4" fill="#FFE69E" />
        </g>

        {/* Small glossy gold ornament accent at base */}
        <circle cx="76" cy="108" r="11" fill="url(#doviGiftGold)" />
        <ellipse cx="72.5" cy="104" rx="3.2" ry="1.8" transform="rotate(-30 72.5 104)" fill="#FFFFFF" opacity="0.55" />
      </svg>

      {/* Ambient Twinkling 4-Point Golden Sparkles */}
      {SPARKLES.map((s, idx) => (
        <svg
          key={idx}
          className="dovi-xmas-sparkle"
          width={s.size}
          height={s.size}
          viewBox="0 0 24 24"
          fill="none"
          style={
            {
              top: s.top,
              bottom: s.bottom,
              left: s.left,
              right: s.right,
              '--sparkle-dur': s.duration,
              '--sparkle-delay': s.delay,
            } as React.CSSProperties
          }
        >
          <path
            d="M12 0 L14.4 9.6 L24 12 L14.4 14.4 L12 24 L9.6 14.4 L0 12 L9.6 9.6 Z"
            fill={s.color}
          />
        </svg>
      ))}
    </div>
  );
}

