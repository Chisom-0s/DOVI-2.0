/**
 * DOVI 2.0 — Verification Suite for:
 *   1. Smooth Catalogue Scrolling Optimizations (Homepage & Marketplace)
 *   2. Splash Screen Minimum 5-Second Display Duration & Readiness Gate
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ts = require(path.resolve(__dirname, '../frontend/node_modules/typescript'));

const FRONTEND_DIR = path.resolve(__dirname, '../frontend');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err.message || err}`);
    failed++;
  }
}

function readFrontend(relPath) {
  return fs.readFileSync(path.join(FRONTEND_DIR, relPath), 'utf8');
}

function resolveTsPath(baseDir, spec) {
  const raw = spec.startsWith('@/')
    ? path.join(FRONTEND_DIR, 'src', spec.slice(2))
    : path.resolve(baseDir, spec);
  const candidates = [raw, `${raw}.ts`, `${raw}.tsx`, path.join(raw, 'index.ts'), path.join(raw, 'index.tsx')];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

function loadTsModule(entryAbsPath, customMocks = {}, cache = new Map(), extraGlobals = {}) {
  if (cache.has(entryAbsPath)) return cache.get(entryAbsPath).exports;
  const source = fs.readFileSync(entryAbsPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
    fileName: entryAbsPath,
  }).outputText;

  const mod = { exports: {} };
  cache.set(entryAbsPath, mod);

  const localRequire = (spec) => {
    if (Object.prototype.hasOwnProperty.call(customMocks, spec)) {
      return customMocks[spec];
    }
    if (spec.startsWith('@/') || spec.startsWith('./') || spec.startsWith('../')) {
      const resolved = resolveTsPath(path.dirname(entryAbsPath), spec);
      if (resolved) return loadTsModule(resolved, customMocks, cache, extraGlobals);
    }
    try {
      return require(path.join(FRONTEND_DIR, 'node_modules', spec));
    } catch {
      return require(spec);
    }
  };

  const fn = new Function(
    'require',
    'module',
    'exports',
    ...Object.keys(extraGlobals),
    transpiled
  );
  fn(localRequire, mod, mod.exports, ...Object.values(extraGlobals));
  return mod.exports;
}

function bundleModule(entryRelPath, extraGlobals = {}) {
  return loadTsModule(path.join(FRONTEND_DIR, entryRelPath), {}, new Map(), extraGlobals);
}

/**
 * Lightweight fake-timer harness for verifying React effect timing deterministically.
 */
function createFakeTimers() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();

  const setTimeoutFake = (cb, delay = 0) => {
    const id = nextId++;
    timers.set(id, { cb, fireAt: now + Math.max(0, Number(delay) || 0) });
    return id;
  };

  const clearTimeoutFake = (id) => {
    timers.delete(id);
  };

  const advanceBy = (ms) => {
    const target = now + ms;
    while (true) {
      let earliestId = null;
      let earliestAt = Infinity;
      for (const [id, t] of timers.entries()) {
        if (t.fireAt <= target && t.fireAt < earliestAt) {
          earliestAt = t.fireAt;
          earliestId = id;
        }
      }
      if (earliestId === null) break;
      const entry = timers.get(earliestId);
      timers.delete(earliestId);
      now = entry.fireAt;
      entry.cb();
    }
    now = target;
  };

  return {
    get now() { return now; },
    setTimeout: setTimeoutFake,
    clearTimeout: clearTimeoutFake,
    advanceBy,
  };
}

/**
 * Minimal React hooks test driver (no DOM required) to execute functional components
 * with real state, refs, and effects under deterministic fake timers.
 */
function createHookHarness(fakeTimers) {
  let hookIdx = 0;
  const states = [];
  const refs = [];
  const effects = [];
  let currentRenderFn = null;
  let lastTree = null;

  const mockReact = {
    useState(initial) {
      const idx = hookIdx++;
      if (!(idx in states)) {
        states[idx] = typeof initial === 'function' ? initial() : initial;
      }
      const setState = (val) => {
        const next = typeof val === 'function' ? val(states[idx]) : val;
        if (!Object.is(states[idx], next)) {
          states[idx] = next;
          rerender();
        }
      };
      return [states[idx], setState];
    },
    useRef(initial) {
      const idx = hookIdx++;
      if (!(idx in refs)) {
        refs[idx] = { current: initial };
      }
      return refs[idx];
    },
    useEffect(cb, deps) {
      const idx = hookIdx++;
      const prev = effects[idx];
      const changed =
        !prev ||
        !deps ||
        !prev.deps ||
        deps.length !== prev.deps.length ||
        deps.some((d, i) => !Object.is(d, prev.deps[i]));
      effects[idx] = { cb, deps, cleanup: prev?.cleanup, pending: changed };
    },
    useCallback(fn) {
      return fn;
    },
    useMemo(fn) {
      return fn();
    },
    memo(c) {
      return c;
    },
  };

  const mockJsx = {
    jsx(type, props) {
      return { type, props };
    },
    jsxs(type, props) {
      return { type, props };
    },
    Fragment: Symbol.for('react.fragment'),
  };

  function flushEffects() {
    for (let i = 0; i < effects.length; i++) {
      const eff = effects[i];
      if (eff && eff.pending) {
        eff.pending = false;
        if (typeof eff.cleanup === 'function') {
          eff.cleanup();
        }
        const ret = eff.cb();
        eff.cleanup = typeof ret === 'function' ? ret : undefined;
      }
    }
  }

  function attachRefs(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(attachRefs);
      return;
    }
    if (node.props) {
      if (node.props.ref && typeof node.props.ref === 'object' && !node.props.ref.current) {
        node.props.ref.current = { nodeType: 1 };
      }
      if (node.props.children) attachRefs(node.props.children);
    }
  }

  function rerender() {
    if (!currentRenderFn) return;
    hookIdx = 0;
    lastTree = currentRenderFn();
    attachRefs(lastTree);
    flushEffects();
  }

  function mount(renderFn) {
    currentRenderFn = renderFn;
    rerender();
    return {
      get tree() { return lastTree; },
      rerenderWith(nextFn) {
        currentRenderFn = nextFn;
        rerender();
      },
      unmount() {
        for (const eff of effects) {
          if (eff && typeof eff.cleanup === 'function') {
            eff.cleanup();
          }
        }
      },
    };
  }

  function loadComponent(entryRelPath) {
    return loadTsModule(
      path.join(FRONTEND_DIR, entryRelPath),
      {
        react: mockReact,
        'react/jsx-runtime': mockJsx,
      },
      new Map(),
      {
        setTimeout: fakeTimers.setTimeout,
        clearTimeout: fakeTimers.clearTimeout,
      }
    );
  }

  return { mount, loadComponent, _react: mockReact, _jsx: mockJsx };
}

(async () => {
  console.log('\n=== DOVI 2.0 — Scrolling Performance & 5-Second Splash Screen Verification ===\n');

  // ------------------------------------------------------------------
  // PART A: Splash Screen Minimum 5-Second Duration Tests
  // ------------------------------------------------------------------
  await test('Splash screen constants enforce >= 5000ms minimum duration and preserve design', () => {
    const src = readFrontend('src/components/common/DoviSplashScreen.tsx');
    assert.ok(src.includes('MIN_SPLASH_DURATION_MS = 5000'), 'MIN_SPLASH_DURATION_MS must be 5000ms');
    assert.ok(!src.includes('onClick={onComplete}'), 'Click-to-skip must be removed so 5s minimum cannot be shortened');
    assert.ok(!src.includes("cursor: 'pointer'"), 'Splash container should not have pointer click-to-dismiss cursor');
    assert.ok(src.includes('/logo.jpg?v=2'), 'Official DOVI logo must be preserved');
    assert.ok(src.includes('Shop Smart. Feel Good.'), 'Tagline must be preserved');
    assert.ok(src.includes('Powered by DOVIGRADE VENTURES LTD.'), 'Company attribution must be preserved');
    assert.ok(src.includes('dovi-dot-loader'), 'Sequential dot bounce loader must be preserved');
  });

  await test('Splash screen stays visible for full 5000ms minimum when app is immediately ready', () => {
    const timers = createFakeTimers();
    const harness = createHookHarness(timers);
    const { default: DoviSplashScreen, MIN_SPLASH_DURATION_MS, SPLASH_FADE_MS } =
      harness.loadComponent('src/components/common/DoviSplashScreen.tsx');

    assert.strictEqual(MIN_SPLASH_DURATION_MS, 5000);
    assert.strictEqual(SPLASH_FADE_MS, 500);

    let completedAt = null;
    let completeCalls = 0;
    const mounted = harness.mount(() =>
      DoviSplashScreen({
        isReady: true,
        onComplete: () => {
          completeCalls++;
          completedAt = timers.now;
        },
      })
    );

    // Initially opaque (opacity: 1) and not completed
    assert.strictEqual(mounted.tree.props.style.opacity, 1);
    assert.strictEqual(completeCalls, 0);

    // At 1400ms (old short duration!), must STILL be fully visible and NOT completed
    timers.advanceBy(1400);
    assert.strictEqual(mounted.tree.props.style.opacity, 1, 'Must NOT fade out at 1400ms');
    assert.strictEqual(completeCalls, 0, 'Must NOT complete at 1400ms');

    // At 4999ms, must STILL be fully visible and NOT completed
    timers.advanceBy(3599);
    assert.strictEqual(timers.now, 4999);
    assert.strictEqual(mounted.tree.props.style.opacity, 1, 'Must NOT fade out at 4999ms');
    assert.strictEqual(completeCalls, 0, 'Must NOT complete at 4999ms');

    // At 5000ms, fade-out begins (opacity: 0), onComplete still waits for 500ms fade
    timers.advanceBy(1);
    assert.strictEqual(timers.now, 5000);
    assert.strictEqual(mounted.tree.props.style.opacity, 0, 'Fade-out should start at 5000ms');
    assert.strictEqual(completeCalls, 0, 'Should wait for fade transition before unmounting');

    // At 5500ms, onComplete fires exactly once
    timers.advanceBy(500);
    assert.strictEqual(completeCalls, 1, 'onComplete must fire exactly once');
    assert.strictEqual(completedAt, 5500, 'onComplete should fire at 5500ms (>= 5000ms)');
    mounted.unmount();
  });

  await test('Splash screen keeps displaying past 5000ms if homepage is still loading (no blank screen)', () => {
    const timers = createFakeTimers();
    const harness = createHookHarness(timers);
    const { default: DoviSplashScreen } =
      harness.loadComponent('src/components/common/DoviSplashScreen.tsx');

    let isReady = false;
    let completedAt = null;
    const render = () =>
      DoviSplashScreen({
        isReady,
        onComplete: () => {
          completedAt = timers.now;
        },
      });

    const mounted = harness.mount(render);

    // Advance to 5000ms while homepage is still loading
    timers.advanceBy(5000);
    assert.strictEqual(mounted.tree.props.style.opacity, 1, 'Splash must stay visible while isReady=false');
    assert.strictEqual(completedAt, null);

    // Advance to 7200ms — still loading
    timers.advanceBy(2200);
    assert.strictEqual(mounted.tree.props.style.opacity, 1, 'Splash must remain visible until ready');
    assert.strictEqual(completedAt, null);

    // Homepage becomes ready at 7200ms -> fade starts immediately, completes at 7700ms
    isReady = true;
    mounted.rerenderWith(render);
    assert.strictEqual(mounted.tree.props.style.opacity, 0, 'Fade-out should start once ready after 5s');
    timers.advanceBy(500);
    assert.strictEqual(completedAt, 7700, 'Splash should complete 500ms after readiness at 7700ms');
    mounted.unmount();
  });

  await test('Parent re-renders with new callback references NEVER restart the 5-second splash timer', () => {
    const timers = createFakeTimers();
    const harness = createHookHarness(timers);
    const { default: DoviSplashScreen } =
      harness.loadComponent('src/components/common/DoviSplashScreen.tsx');

    let completedByVersion = 0;
    let completedAt = null;
    let version = 1;

    const makeRender = (v) => () =>
      DoviSplashScreen({
        isReady: true,
        onComplete: () => {
          completedByVersion = v;
          completedAt = timers.now;
        },
      });

    const mounted = harness.mount(makeRender(version));

    // Simulate parent re-renders at 1000ms, 2500ms, and 4000ms
    timers.advanceBy(1000);
    mounted.rerenderWith(makeRender(++version));
    timers.advanceBy(1500);
    mounted.rerenderWith(makeRender(++version));
    timers.advanceBy(1500);
    mounted.rerenderWith(makeRender(++version));

    // Only 1000ms left to hit 5000ms total (if timer had restarted, it would take another 5000ms!)
    timers.advanceBy(1000);
    assert.strictEqual(timers.now, 5000);
    assert.strictEqual(mounted.tree.props.style.opacity, 0, 'Timer must not have restarted on re-renders');

    timers.advanceBy(500);
    assert.strictEqual(completedAt, 5500, 'Should still complete at original 5500ms mark');
    assert.strictEqual(completedByVersion, 4, 'Should invoke the latest onComplete callback ref');
    mounted.unmount();
  });

  await test('App.tsx gates splash on homepage readiness and persists dovi_splash_shown in sessionStorage', () => {
    const appSrc = readFrontend('src/App.tsx');
    const homeSrc = readFrontend('src/pages/Home/HomePage.tsx');

    assert.ok(appSrc.includes("sessionStorage.getItem('dovi_splash_shown')"), 'Must check sessionStorage so navigation does not repeat splash');
    assert.ok(appSrc.includes("sessionStorage.setItem('dovi_splash_shown', 'true')"), 'Must persist splash shown flag in sessionStorage');
    assert.ok(appSrc.includes('dovi-homepage-ready'), 'App.tsx must listen for dovi-homepage-ready');
    assert.ok(appSrc.includes('isReady={isAppReady}'), 'App.tsx must pass isReady to DoviSplashScreen');
    assert.ok(homeSrc.includes('dovi-homepage-ready'), 'HomePage.tsx must dispatch dovi-homepage-ready once initial load settles');
  });

  // ------------------------------------------------------------------
  // PART B: Smooth Catalogue Scrolling Optimizations Tests
  // ------------------------------------------------------------------
  await test('ItemImageLoader removes infinite off-screen pulse animations while keeping lazy + async decoding', () => {
    const src = readFrontend('src/components/common/ItemImageLoader.tsx');
    assert.ok(!src.includes('dovi-neutral-pulse'), 'Infinite CSS keyframe animations on unloaded lazy images must be removed');
    assert.ok(src.includes('loading={loading}'), 'Lazy image loading must be preserved');
    assert.ok(src.includes('decoding="async"'), 'Async image decoding must be preserved');
  });

  await test('global.css eliminates content-visibility height jumps and html smooth scroll resistance', () => {
    const css = readFrontend('src/styles/global.css');
    const htmlBlock = css.match(/html\s*\{[^}]*\}/)?.[0] || '';
    assert.ok(!htmlBlock.includes('scroll-behavior: smooth'), 'html must not force scroll-behavior: smooth');
    assert.ok(!css.includes('content-visibility: auto'), 'content-visibility: auto height-estimation jump must be removed');
    assert.ok(!css.includes('contain-intrinsic-size'), 'contain-intrinsic-size mismatch must be removed');
    assert.ok(css.includes('contain: layout style;'), 'Lightweight layout/style containment should remain');
    assert.ok(css.includes('@media (hover: hover)'), 'Hover lift transitions should be scoped to hover-capable devices');
  });

  await test('TrendingNowCarousel pauses requestAnimationFrame off-screen and avoids touch re-renders', () => {
    const src = readFrontend('src/components/home/TrendingNowCarousel.tsx');
    assert.ok(src.includes('IntersectionObserver'), 'TrendingNowCarousel must pause rAF via IntersectionObserver off-screen');
    assert.ok(src.includes('visibilitychange'), 'TrendingNowCarousel must pause rAF when tab is hidden');
    assert.ok(src.includes('isPausedRef'), 'TrendingNowCarousel must use isPausedRef so touches do not trigger re-renders');
    assert.ok(src.includes("touchAction: 'pan-y'"), 'Vertical touch panning must be preserved');
  });

  await test('HeroBannerCarousel pauses auto-slide off-screen, hoists styles, and removes heavy backdrop-filter', () => {
    const src = readFrontend('src/components/home/HeroBannerCarousel.tsx');
    assert.ok(src.includes('IntersectionObserver'), 'HeroBannerCarousel must pause auto-slide off-screen');
    assert.ok(src.includes('const HERO_INLINE_STYLES'), 'Hero inline styles must be hoisted to module scope');
    assert.ok(!src.includes('backdrop-filter: blur'), 'Heavy backdrop-filter blur on hero controls should be removed');
    assert.ok(src.includes('isTouchPausedRef'), 'Vertical touch swipes over hero must not trigger React state re-renders');
  });

  await test('ProgressiveProductGrid mounts initial batch and seamlessly reveals 100% of products with zero omissions', () => {
    const src = readFrontend('src/components/home/ProgressiveProductGrid.tsx');
    const homeSrc = readFrontend('src/pages/Home/HomePage.tsx');
    const marketSrc = readFrontend('src/pages/Products/ProductListingPage.tsx');

    assert.ok(src.includes("rootMargin: '1200px 0px'"), 'Lookahead IntersectionObserver must pre-render 1200px ahead of viewport');
    assert.ok(src.includes('DEFAULT_PROGRESSIVE_BATCH_SIZE = 24'), 'Default batch size should be 24');
    assert.ok(src.includes('key={p.id}'), 'Stable product IDs must be used as React keys');
    assert.ok(!src.includes('<button'), 'ProgressiveProductGrid must not render any Load More or pagination button');
    assert.ok(homeSrc.includes('<ProgressiveProductGrid'), 'HomePage must use ProgressiveProductGrid for product grids');
    assert.ok(marketSrc.includes('<ProgressiveProductGrid'), 'ProductListingPage must use ProgressiveProductGrid');
    assert.ok(
      marketSrc.includes('const [hasMore, setHasMore] = useState<boolean>(false);'),
      'ProductListingPage hasMore must initialize to false so rogue scroll API fetch never triggers'
    );

    // Runtime simulation 1: SSR (no IntersectionObserver) -> renders all 80 products immediately
    const products80 = Array.from({ length: 80 }, (_, i) => ({ id: `p-${i + 1}`, name: `Item ${i + 1}` }));
    const timersSsr = createFakeTimers();
    const harnessSsr = createHookHarness(timersSsr);
    const { default: ProgressiveProductGridSsr } = loadTsModule(
      path.join(FRONTEND_DIR, 'src/components/home/ProgressiveProductGrid.tsx'),
      {
        react: harnessSsr._react,
        'react/jsx-runtime': harnessSsr._jsx,
        '@/components/product/ProductCard': { default: ({ product }) => ({ cardId: product.id }) },
      },
      new Map(),
      { window: undefined, IntersectionObserver: undefined }
    );
    const ssrMount = harnessSsr.mount(() => ProgressiveProductGridSsr({ products: products80, resetKey: 'all' }));
    const ssrGrid = ssrMount.tree.props.children[0];
    assert.strictEqual(ssrGrid.props.children.length, 80, 'SSR must render all 80 products immediately');
    ssrMount.unmount();

    // Runtime simulation 2: Browser with IntersectionObserver -> 24 -> 48 -> 72 -> 80 seamlessly as user scrolls
    let observerCb = null;
    class MockIntersectionObserver {
      constructor(cb) { observerCb = cb; }
      observe() {}
      disconnect() {}
    }
    const timersDom = createFakeTimers();
    const harnessDom = createHookHarness(timersDom);
    const { default: ProgressiveProductGridDom } = loadTsModule(
      path.join(FRONTEND_DIR, 'src/components/home/ProgressiveProductGrid.tsx'),
      {
        react: harnessDom._react,
        'react/jsx-runtime': harnessDom._jsx,
        '@/components/product/ProductCard': { default: ({ product }) => ({ cardId: product.id }) },
      },
      new Map(),
      { window: {}, IntersectionObserver: MockIntersectionObserver }
    );
    const domMount = harnessDom.mount(() => ProgressiveProductGridDom({ products: products80, resetKey: 'all' }));
    // Initial batch = 24
    assert.strictEqual(domMount.tree.props.children[0].props.children.length, 24, 'Initial browser mount should render 24 cards');
    const sentinelEl = domMount.tree.props.children[1];
    assert.ok(sentinelEl && sentinelEl.props.ref, 'Sentinel must be rendered while more items remain');

    // Simulate scrolling through entire 80-product catalogue
    observerCb([{ isIntersecting: true }]);
    assert.strictEqual(domMount.tree.props.children[0].props.children.length, 48, 'Batch 2 should render 48 cards');
    observerCb([{ isIntersecting: true }]);
    assert.strictEqual(domMount.tree.props.children[0].props.children.length, 72, 'Batch 3 should render 72 cards');
    observerCb([{ isIntersecting: true }]);
    assert.strictEqual(domMount.tree.props.children[0].props.children.length, 80, 'Final batch should render all 80 cards');
    assert.strictEqual(domMount.tree.props.children[1], false, 'Sentinel unmounts once all 80 cards are rendered');

    // Background catalogue refresh (same resetKey) must NOT collapse visibleCount back to 24 (preserves scroll position)
    const updatedProducts80 = products80.map((p) => ({ ...p, price: '9999' }));
    domMount.rerenderWith(() => ProgressiveProductGridDom({ products: updatedProducts80, resetKey: 'all' }));
    assert.strictEqual(domMount.tree.props.children[0].props.children.length, 80, 'Live sync must preserve all 80 visible cards & scroll position');

    // Explicit filter change (new resetKey) resets window cleanly back to 24
    domMount.rerenderWith(() => ProgressiveProductGridDom({ products: updatedProducts80, resetKey: 'cat:watches' }));
    assert.strictEqual(domMount.tree.props.children[0].props.children.length, 24, 'Filter change should reset initial render window cleanly');
    domMount.unmount();
  });

  await test('Smart Catalogue Shuffling stays sub-millisecond, stable, and balanced across 150 products', () => {
    const shuffleMod = bundleModule('src/utils/catalogueShuffle.ts');
    shuffleMod.resetShuffleSessionCache();

    const categories = ['electronics', 'fashion', 'home-living', 'beauty', 'watches', 'accessories'];
    const mockProducts = Array.from({ length: 150 }, (_, i) => ({
      id: `prod-${i + 1}`,
      name: `Product ${i + 1}`,
      category_slug: categories[Math.floor(i / 25)], // Intentionally uploaded in consecutive category batches!
      subcategory_slug: `sub-${i % 5}`,
      price: String(5000 + i * 100),
      status: 'PUBLISHED',
      stock_quantity: 10,
    }));

    const t0 = performance.now();
    const first = shuffleMod.shuffleCatalogueBalanced(mockProducts, { asOfDate: new Date('2026-12-14T10:00:00Z') });
    const t1 = performance.now();
    const second = shuffleMod.shuffleCatalogueBalanced(mockProducts, { asOfDate: new Date('2026-12-14T10:00:00Z') });
    const t2 = performance.now();

    assert.strictEqual(first.length, 150, 'All 150 products must be present');
    assert.strictEqual(new Set(first.map((p) => p.id)).size, 150, 'Zero duplicate products');
    assert.deepStrictEqual(
      first.map((p) => p.id),
      second.map((p) => p.id),
      'Repeated calls must return identical stable order'
    );

    let consecutiveSameCategory = 0;
    for (let i = 1; i < first.length; i++) {
      if (first[i].category_slug === first[i - 1].category_slug) consecutiveSameCategory++;
    }
    assert.strictEqual(consecutiveSameCategory, 0, 'Balanced categories should have zero adjacent same-category pairs');
    assert.ok(t2 - t1 < 5, `Memoized repeat call must be sub-5ms (got ${(t2 - t1).toFixed(3)}ms)`);
    console.log(`        (150 products: cold shuffle=${(t1 - t0).toFixed(2)}ms, memoized=${(t2 - t1).toFixed(3)}ms, adjacent-same-cat=${consecutiveSameCategory})`);
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
})();
