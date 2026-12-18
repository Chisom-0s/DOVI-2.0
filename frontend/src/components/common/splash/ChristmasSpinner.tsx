const SPOKE_COLORS = [
  '#FF6200',
  '#FF7300',
  '#FF8212',
  '#FF9124',
  '#FFA036',
  '#F5AE42',
  '#F2BC54',
  '#F5C96B',
  '#F7D586',
  '#F9E0A4',
  '#FCEBC3',
  '#FDF3DC',
];

const SPOKE_OPACITIES = [
  1.0,
  0.94,
  0.88,
  0.82,
  0.75,
  0.68,
  0.60,
  0.52,
  0.44,
  0.36,
  0.28,
  0.22,
];

/**
 * ChristmasSpinner
 * Premium 12-spoke segmented radial loader in Dovi orange fading smoothly to warm gold.
 * Continuously rotates clockwise via GPU-accelerated CSS transform until splash unmounts.
 */
export default function ChristmasSpinner() {
  return (
    <div
      className="dovi-xmas-spinner-wrap"
      role="status"
      aria-label="Loading Dovi Shop"
    >
      <svg
        className="dovi-xmas-spinner-svg"
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {SPOKE_COLORS.map((color, index) => {
          const angle = index * 30;
          return (
            <rect
              key={index}
              x="21.8"
              y="3.5"
              width="4.4"
              height="11.2"
              rx="2.2"
              fill={color}
              fillOpacity={SPOKE_OPACITIES[index]}
              transform={`rotate(${angle} 24 24)`}
            />
          );
        })}
      </svg>
    </div>
  );
}

