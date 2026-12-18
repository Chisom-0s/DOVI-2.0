import { useEffect, useRef } from 'react';

interface TrailPoint {
  x: number;
  y: number;
}

interface FireworkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  trail: TrailPoint[];
  color: string;
  secondaryColor?: string;
  alpha: number;
  decay: number;
  size: number;
  gravity: number;
  drag: number;
  twinkle: boolean;
  phase: number;
  maxTrail: number;
}

interface BurstFlash {
  x: number;
  y: number;
  radius: number;
  color: string;
  alpha: number;
}

interface FireworkRocket {
  x: number;
  y: number;
  targetY: number;
  vx: number;
  vy: number;
  color: string;
  palette: string[];
  pattern: 'chrysanthemum' | 'doubleRing' | 'willow' | 'starburst';
  scale: number;
  trail: TrailPoint[];
}

const PALETTES: string[][] = [
  ['#FF6B00', '#FF9424', '#F4B942', '#FFD97D'], // Dovi Vibrant Orange & Gold
  ['#138A36', '#28A745', '#6FD37F', '#F4C542'], // Dovi Deep & Emerald Green + Gold
  ['#E89D1E', '#F7BE38', '#FF7A00', '#FFE394'], // Festive Warm Gold & Orange
  ['#FF6B00', '#15803D', '#F4B942', '#FFE8A3'], // Dovi Brand Celebration Mix
  ['#FF7A00', '#D93B3B', '#F4B942', '#FFD269'], // Festive Orange, Gold & Subtle Crimson
];

const PATTERNS: Array<FireworkRocket['pattern']> = [
  'chrysanthemum',
  'doubleRing',
  'willow',
  'starburst',
];

// Curated explosion zones framing the central Dovi logo & top marquee without obscuring them
const LAUNCH_ZONES = [
  { xMin: 0.16, xMax: 0.38, yMin: 0.22, yMax: 0.33 }, // Upper-left main sky
  { xMin: 0.64, xMax: 0.87, yMin: 0.23, yMax: 0.35 }, // Upper-right main sky
  { xMin: 0.08, xMax: 0.23, yMin: 0.33, yMax: 0.46 }, // Upper-mid left flank
  { xMin: 0.78, xMax: 0.94, yMin: 0.36, yMax: 0.52 }, // Mid-right flank
  { xMin: 0.08, xMax: 0.23, yMin: 0.59, yMax: 0.74 }, // Lower-left flank
  { xMin: 0.75, xMax: 0.91, yMin: 0.60, yMax: 0.75 }, // Lower-right flank
  { xMin: 0.43, xMax: 0.60, yMin: 0.22, yMax: 0.28 }, // Upper-center crown sky
];

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/**
 * ChristmasFireworksCanvas
 * Lightweight, mobile-optimized continuous fireworks particle engine.
 * Renders tapered starburst trails, multi-ring explosions, willow sparkles, and soft
 * center flashes on a single 2D Canvas behind all branding.
 * Automatically pauses when tab is backgrounded, caps DPR for low-end Android GPUs,
 * and respects prefers-reduced-motion.
 */
export default function ChristmasFireworksCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let isPaused = document.hidden;
    let lastTimestamp = performance.now();
    let nextLaunchInMs = 340;
    let zoneCursor = 0;

    const rockets: FireworkRocket[] = [];
    const particles: FireworkParticle[] = [];
    const flashes: BurstFlash[] = [];
    const pendingTimers: number[] = [];

    // Bounded particle ceiling tuned for smooth 60fps on lower-end Android devices
    const getMaxParticles = () => (width < 520 ? 300 : 440);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const pickZone = (explicitIndex?: number) => {
      const idx =
        explicitIndex !== undefined
          ? explicitIndex % LAUNCH_ZONES.length
          : (zoneCursor = (zoneCursor + 1 + Math.floor(Math.random() * 2)) % LAUNCH_ZONES.length);
      const z = LAUNCH_ZONES[idx];
      return {
        x: rand(z.xMin, z.xMax) * width,
        y: rand(z.yMin, z.yMax) * height,
      };
    };

    const explodeAt = (
      x: number,
      y: number,
      palette: string[],
      pattern: FireworkRocket['pattern'],
      scale: number,
      preAdvanceFrames = 0
    ) => {
      const maxParticles = getMaxParticles();
      const responsiveScale = scale * (width < 460 ? 0.88 : width < 900 ? 1.0 : 1.15);

      // Soft celebratory glow flash at burst center
      flashes.push({
        x,
        y,
        radius: 56 * responsiveScale,
        color: palette[0],
        alpha: preAdvanceFrames > 0 ? 0.14 : 0.28,
      });

      const created: FireworkParticle[] = [];

      if (pattern === 'chrysanthemum') {
        const outerRays = Math.round(rand(34, 44));
        for (let i = 0; i < outerRays; i++) {
          if (particles.length + created.length >= maxParticles) break;
          const angle = (Math.PI * 2 * i) / outerRays + rand(-0.045, 0.045);
          const speed = rand(3.6, 6.8) * responsiveScale;
          created.push({
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            trail: [{ x, y }],
            color: palette[i % palette.length],
            alpha: rand(0.84, 1.0),
            decay: rand(0.011, 0.017),
            size: rand(1.6, 2.5),
            gravity: 0.028,
            drag: 0.946,
            twinkle: i % 3 === 0,
            phase: rand(0, Math.PI * 2),
            maxTrail: 7,
          });
        }
        // Inner shimmering core burst
        const innerRays = 16;
        for (let i = 0; i < innerRays; i++) {
          if (particles.length + created.length >= maxParticles) break;
          const angle = (Math.PI * 2 * i) / innerRays + 0.12;
          const speed = rand(1.8, 3.2) * responsiveScale;
          created.push({
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            trail: [{ x, y }],
            color: palette[2] || '#F4B942',
            alpha: 0.92,
            decay: rand(0.015, 0.021),
            size: rand(1.4, 2.0),
            gravity: 0.022,
            drag: 0.942,
            twinkle: true,
            phase: rand(0, Math.PI * 2),
            maxTrail: 5,
          });
        }
      } else if (pattern === 'doubleRing') {
        const outerCount = 30;
        const innerCount = 18;
        for (let i = 0; i < outerCount; i++) {
          if (particles.length + created.length >= maxParticles) break;
          const angle = (Math.PI * 2 * i) / outerCount + rand(-0.03, 0.03);
          const speed = rand(5.0, 6.2) * responsiveScale;
          created.push({
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            trail: [{ x, y }],
            color: palette[0],
            alpha: 0.94,
            decay: rand(0.012, 0.017),
            size: rand(1.8, 2.6),
            gravity: 0.024,
            drag: 0.944,
            twinkle: i % 4 === 0,
            phase: rand(0, Math.PI * 2),
            maxTrail: 7,
          });
        }
        for (let i = 0; i < innerCount; i++) {
          if (particles.length + created.length >= maxParticles) break;
          const angle = (Math.PI * 2 * i) / innerCount;
          const speed = rand(2.6, 3.6) * responsiveScale;
          created.push({
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            trail: [{ x, y }],
            color: palette[2] || '#F4B942',
            alpha: 0.92,
            decay: rand(0.014, 0.02),
            size: rand(1.5, 2.2),
            gravity: 0.02,
            drag: 0.94,
            twinkle: true,
            phase: rand(0, Math.PI * 2),
            maxTrail: 6,
          });
        }
      } else if (pattern === 'willow') {
        const count = Math.round(rand(28, 36));
        for (let i = 0; i < count; i++) {
          if (particles.length + created.length >= maxParticles) break;
          const angle = (Math.PI * 2 * i) / count + rand(-0.07, 0.07);
          const speed = rand(2.8, 5.8) * responsiveScale;
          created.push({
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 0.5,
            trail: [{ x, y }],
            color: i % 2 === 0 ? '#E8A525' : palette[1],
            alpha: 0.92,
            decay: rand(0.01, 0.015),
            size: rand(1.5, 2.2),
            gravity: 0.054,
            drag: 0.955,
            twinkle: true,
            phase: rand(0, Math.PI * 2),
            maxTrail: 8,
          });
        }
      } else {
        // Crisp geometric starburst (smaller accent burst)
        const count = Math.round(rand(22, 28));
        for (let i = 0; i < count; i++) {
          if (particles.length + created.length >= maxParticles) break;
          const angle = (Math.PI * 2 * i) / count + rand(-0.08, 0.08);
          const speed = rand(2.4, 4.9) * responsiveScale;
          created.push({
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            trail: [{ x, y }],
            color: palette[i % palette.length],
            alpha: 0.9,
            decay: rand(0.014, 0.021),
            size: rand(1.4, 2.2),
            gravity: 0.022,
            drag: 0.94,
            twinkle: true,
            phase: rand(0, Math.PI * 2),
            maxTrail: 6,
          });
        }
      }

      // Optional pre-advance so initial frame already shows lush open starburst blooms
      if (preAdvanceFrames > 0) {
        for (let f = 0; f < preAdvanceFrames; f++) {
          for (const p of created) {
            p.trail.push({ x: p.x, y: p.y });
            if (p.trail.length > p.maxTrail) p.trail.shift();
            p.vx *= p.drag;
            p.vy = p.vy * p.drag + p.gravity;
            p.x += p.vx;
            p.y += p.vy;
            p.alpha = Math.max(0.15, p.alpha - p.decay * 0.7);
          }
        }
      }

      for (const p of created) {
        particles.push(p);
      }
    };

    const launchRocket = (options?: {
      immediate?: boolean;
      zoneIndex?: number;
      paletteIndex?: number;
      pattern?: FireworkRocket['pattern'];
      scale?: number;
      preAdvanceFrames?: number;
    }) => {
      const target = pickZone(options?.zoneIndex);
      const palette =
        options?.paletteIndex !== undefined
          ? PALETTES[options.paletteIndex % PALETTES.length]
          : PALETTES[Math.floor(Math.random() * PALETTES.length)];
      const pattern =
        options?.pattern || PATTERNS[Math.floor(Math.random() * PATTERNS.length)];
      const scale = options?.scale ?? rand(0.76, 1.18);

      if (options?.immediate) {
        explodeAt(
          target.x,
          target.y,
          palette,
          pattern,
          scale,
          options.preAdvanceFrames ?? 0
        );
        return;
      }

      const startX = target.x + rand(-36, 36);
      const startY = Math.min(height * 0.88, target.y + rand(120, 210));
      const framesToTarget = rand(18, 28);

      rockets.push({
        x: startX,
        y: startY,
        targetY: target.y,
        vx: (target.x - startX) / framesToTarget,
        vy: (target.y - startY) / framesToTarget,
        color: palette[0],
        palette,
        pattern,
        scale,
        trail: [],
      });
    };

    // Static graceful festive starbursts for prefers-reduced-motion users
    const drawReducedMotionScene = () => {
      ctx.clearRect(0, 0, width, height);
      const accents = [
        { x: width * 0.28, y: height * 0.22, r: 58, color: '#FF7A00' },
        { x: width * 0.78, y: height * 0.25, r: 64, color: '#15803D' },
        { x: width * 0.14, y: height * 0.66, r: 38, color: '#168036' },
        { x: width * 0.84, y: height * 0.67, r: 46, color: '#F0AD2B' },
      ];
      for (const a of accents) {
        const rays = 24;
        ctx.save();
        ctx.strokeStyle = a.color;
        ctx.lineCap = 'round';
        ctx.lineWidth = 1.8;
        for (let i = 0; i < rays; i++) {
          const ang = (Math.PI * 2 * i) / rays;
          ctx.globalAlpha = i % 2 === 0 ? 0.42 : 0.26;
          ctx.beginPath();
          ctx.moveTo(a.x + Math.cos(ang) * (a.r * 0.22), a.y + Math.sin(ang) * (a.r * 0.22));
          ctx.lineTo(a.x + Math.cos(ang) * a.r, a.y + Math.sin(ang) * a.r);
          ctx.stroke();
        }
        ctx.restore();
      }
    };

    resize();

    if (prefersReducedMotion) {
      drawReducedMotionScene();
      const onResizeReduced = () => {
        resize();
        drawReducedMotionScene();
      };
      window.addEventListener('resize', onResizeReduced);
      return () => {
        window.removeEventListener('resize', onResizeReduced);
      };
    }

    // Celebratory opening choreography: staggered pre-bloomed orange + green starbursts
    // so the screen opens alive immediately and never looks empty
    launchRocket({
      immediate: true,
      zoneIndex: 0,
      paletteIndex: 0, // Vibrant Dovi orange & gold top-left
      pattern: 'chrysanthemum',
      scale: 1.08,
      preAdvanceFrames: 10,
    });
    launchRocket({
      immediate: true,
      zoneIndex: 1,
      paletteIndex: 1, // Dovi green & gold top-right
      pattern: 'doubleRing',
      scale: 1.05,
      preAdvanceFrames: 6,
    });
    pendingTimers.push(
      window.setTimeout(() => {
        if (!isPaused) {
          launchRocket({
            immediate: true,
            zoneIndex: 5,
            paletteIndex: 2, // Warm gold/orange lower-right
            pattern: 'willow',
            scale: 0.92,
            preAdvanceFrames: 4,
          });
        }
      }, 240)
    );
    pendingTimers.push(
      window.setTimeout(() => {
        if (!isPaused) {
          launchRocket({ zoneIndex: 4, paletteIndex: 1, scale: 0.85 });
        }
      }, 480)
    );

    const tick = (now: number) => {
      if (isPaused) return;

      const rawDt = now - lastTimestamp;
      lastTimestamp = now;
      const step = Math.min(rawDt / 16.667, 2.2);

      ctx.clearRect(0, 0, width, height);

      // Staggered independent firework launches throughout splash lifetime
      nextLaunchInMs -= rawDt;
      if (nextLaunchInMs <= 0) {
        launchRocket();
        if (Math.random() < 0.38) {
          pendingTimers.push(
            window.setTimeout(() => {
              if (!isPaused) launchRocket({ scale: rand(0.68, 0.95) });
            }, rand(150, 320))
          );
        }
        nextLaunchInMs = rand(420, 780);
      }

      // Draw brief glowing explosion center flashes
      for (let i = flashes.length - 1; i >= 0; i--) {
        const fl = flashes[i];
        fl.alpha -= 0.022 * step;
        fl.radius += 1.4 * step;
        if (fl.alpha <= 0.005) {
          flashes.splice(i, 1);
          continue;
        }
        const grad = ctx.createRadialGradient(fl.x, fl.y, 0, fl.x, fl.y, fl.radius);
        grad.addColorStop(0, fl.color);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.save();
        ctx.globalAlpha = fl.alpha;
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(fl.x, fl.y, fl.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Update & draw ascending rockets
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.trail.push({ x: r.x, y: r.y });
        if (r.trail.length > 7) r.trail.shift();

        r.x += r.vx * step;
        r.y += r.vy * step;

        if (r.trail.length > 1) {
          ctx.save();
          ctx.strokeStyle = r.color;
          ctx.lineWidth = 1.8;
          ctx.lineCap = 'round';
          ctx.globalAlpha = 0.42;
          ctx.beginPath();
          ctx.moveTo(r.trail[0].x, r.trail[0].y);
          for (let t = 1; t < r.trail.length; t++) {
            ctx.lineTo(r.trail[t].x, r.trail[t].y);
          }
          ctx.stroke();
          ctx.restore();
        }

        ctx.save();
        ctx.fillStyle = r.color;
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        if (r.y <= r.targetY) {
          explodeAt(r.x, r.y, r.palette, r.pattern, r.scale);
          rockets.splice(i, 1);
        }
      }

      // Update & draw exploding firework particles with lush tapered starburst streaks
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.trail.push({ x: p.x, y: p.y });
        if (p.trail.length > p.maxTrail) p.trail.shift();

        const dragFactor = Math.pow(p.drag, step);
        p.vx *= dragFactor;
        p.vy = p.vy * dragFactor + p.gravity * step;
        p.x += p.vx * step;
        p.y += p.vy * step;
        p.alpha -= p.decay * step;

        if (p.alpha <= 0.025) {
          particles.splice(i, 1);
          continue;
        }

        const twinkleFactor = p.twinkle
          ? 0.68 + 0.32 * Math.sin(now * 0.024 + p.phase)
          : 1;
        const drawAlpha = Math.max(0, Math.min(0.84, p.alpha * 0.85 * twinkleFactor));

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Tapered starburst trail from oldest point to current bright tip
        if (p.trail.length > 1) {
          const tail = p.trail[0];
          const grad = ctx.createLinearGradient(tail.x, tail.y, p.x, p.y);
          grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
          grad.addColorStop(0.45, p.color);
          grad.addColorStop(1, p.color);

          ctx.globalAlpha = drawAlpha * 0.85;
          ctx.strokeStyle = grad;
          ctx.lineWidth = p.size;
          ctx.beginPath();
          ctx.moveTo(tail.x, tail.y);
          for (let t = 1; t < p.trail.length; t++) {
            ctx.lineTo(p.trail[t].x, p.trail[t].y);
          }
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        }

        // Crisp glowing spark head
        ctx.globalAlpha = drawAlpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.65, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        isPaused = true;
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        isPaused = false;
        lastTimestamp = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    if (!isPaused) {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      for (const id of pendingTimers) {
        window.clearTimeout(id);
      }
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="dovi-xmas-fireworks"
      aria-hidden="true"
    />
  );
}
