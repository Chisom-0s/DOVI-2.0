const MARQUEE_REPEATS = [0, 1, 2, 3, 4];

/**
 * MerryChristmasMarquee
 * Seamlessly loops "MERRY CHRISTMAS" horizontally from left to right.
 * Uses two identical flex groups shifted from -50% to 0% on the GPU compositor thread
 * so there is zero visible jump and zero layout shift.
 */
export default function MerryChristmasMarquee() {
  return (
    <div
      className="dovi-xmas-marquee"
      aria-label="Merry Christmas"
      role="presentation"
    >
      <div className="dovi-xmas-marquee-track">
        {/* Primary track */}
        <div className="dovi-xmas-marquee-group">
          {MARQUEE_REPEATS.map((idx) => (
            <span key={`a-${idx}`} className="dovi-xmas-marquee-item">
              <span className="dovi-xmas-marquee-star" aria-hidden="true">
                ✦
              </span>
              <span className="dovi-xmas-marquee-text">MERRY CHRISTMAS</span>
            </span>
          ))}
        </div>
        {/* Exact seamless duplicate track */}
        <div
          className="dovi-xmas-marquee-group dovi-xmas-marquee-group--clone"
          aria-hidden="true"
        >
          {MARQUEE_REPEATS.map((idx) => (
            <span key={`b-${idx}`} className="dovi-xmas-marquee-item">
              <span className="dovi-xmas-marquee-star">✦</span>
              <span className="dovi-xmas-marquee-text">MERRY CHRISTMAS</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

