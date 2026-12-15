/**
 * DOVI 2.0 — Comprehensive PWA Installation Diagnostic & Permanent Fix Verification Suite
 *
 * Verifies:
 *  1. Granular device & browser detection (iPhone/iPad Safari, iOS Chrome, iOS Firefox,
 *     Android Chrome/Samsung/Firefox, Desktop Chrome/Safari/Firefox, In-App WebViews)
 *  2. Early window.__doviDeferredInstallPrompt hydration (beforeinstallprompt fired before React mount)
 *  3. Honest Android/Desktop install lifecycle:
 *     idle -> confirming -> installing (on accepted) -> installed (ONLY on appinstalled!)
 *  4. 15s confirmation timeout watchdog: never hangs forever on "Installing", never fakes "Installed"
 *  5. Dismissed prompt -> cancelled state (never marks installed)
 *  6. Prompt error -> failed state with recovery
 *  7. Duplicate concurrent request guard ('busy')
 *  8. Standalone display mode & navigator.getInstalledRelatedApps() detection + focus re-check
 *  9. Manifest spec compliance (id, scope, start_url, separate any/maskable 192 & 512 PNG icons)
 * 10. Service Worker offline safety (GET-only, caches '/', never returns undefined Response)
 * 11. index.html iOS meta tags + early capture buffer + single SW registration + vercel.json header
 * 12. Customer-facing placements & 100% Admin exclusion
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ts = require(path.resolve(__dirname, '../frontend/node_modules/typescript'));

const ROOT_DIR = path.resolve(__dirname, '..');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');
const ADMIN_DIR = path.join(ROOT_DIR, 'admin');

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
  }).outputText.replace(/import\.meta/g, '({ env: {} })');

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

function createFakeTimers() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  return {
    get now() { return now; },
    setTimeout(cb, delay = 0) {
      const id = nextId++;
      timers.set(id, { cb, fireAt: now + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    advanceBy(ms) {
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
    },
  };
}

function createProviderHarness(env = {}) {
  const states = [];
  const refs = [];
  const effects = [];
  let hookIdx = 0;
  let capturedCtx = null;
  let renderFn = null;
  const fakeTimers = createFakeTimers();

  const mockReact = {
    createContext(def) {
      const ctx = {
        _value: def,
        Provider({ value, children }) {
          ctx._value = value;
          capturedCtx = value;
          return { type: 'Provider', props: { value, children } };
        },
      };
      return ctx;
    },
    useContext(ctx) {
      return ctx._value;
    },
    useState(init) {
      const idx = hookIdx++;
      if (!(idx in states)) {
        states[idx] = typeof init === 'function' ? init() : init;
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
    useRef(init) {
      const idx = hookIdx++;
      if (!(idx in refs)) refs[idx] = { current: init };
      return refs[idx];
    },
    useMemo(fn) {
      return fn();
    },
    useCallback(fn) {
      return fn;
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
        if (typeof eff.cleanup === 'function') eff.cleanup();
        const ret = eff.cb();
        eff.cleanup = typeof ret === 'function' ? ret : undefined;
      }
    }
  }

  let lastTree = null;
  function rerender() {
    if (!renderFn) return;
    hookIdx = 0;
    lastTree = renderFn();
    if (lastTree && lastTree.props && lastTree.props.value) {
      capturedCtx = lastTree.props.value;
    }
    flushEffects();
  }

  const promptEngineCalls = { eligible: [], accepted: [], dismissed: [] };
  const mockPromptEngine = {
    usePromptEngine: () => ({
      registerEligibility: (id, val) => promptEngineCalls.eligible.push([id, val]),
      acceptPrompt: (id) => promptEngineCalls.accepted.push(id),
      dismissPrompt: (id) => promptEngineCalls.dismissed.push(id),
    }),
  };

  const listeners = new Map();
  const docListeners = new Map();
  const storage = new Map();
  const mockWindow = {
    __doviDeferredInstallPrompt: env.earlyPrompt ?? null,
    __doviAppInstalled: Boolean(env.earlyInstalled),
    navigator: {
      userAgent:
        env.userAgent ||
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
      maxTouchPoints: env.maxTouchPoints ?? 0,
      standalone: env.iosStandalone ?? false,
      getInstalledRelatedApps: env.relatedApps
        ? async () => env.relatedApps
        : undefined,
    },
    matchMedia: (query) => ({
      matches: Boolean(env.standalone && query.includes('standalone')),
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
    addEventListener: (evt, cb) => {
      if (!listeners.has(evt)) listeners.set(evt, new Set());
      listeners.get(evt).add(cb);
    },
    removeEventListener: (evt, cb) => {
      listeners.get(evt)?.delete(cb);
    },
    dispatch: (evt, payload = {}) => {
      const set = listeners.get(evt);
      if (set) set.forEach((fn) => fn(payload));
    },
  };

  const mockDocument = {
    visibilityState: 'visible',
    addEventListener: (evt, cb) => {
      if (!docListeners.has(evt)) docListeners.set(evt, new Set());
      docListeners.get(evt).add(cb);
    },
    removeEventListener: (evt, cb) => {
      docListeners.get(evt)?.delete(cb);
    },
    dispatch: (evt) => {
      const set = docListeners.get(evt);
      if (set) set.forEach((fn) => fn());
    },
  };

  const mockLocalStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };

  const pwaMod = loadTsModule(
    path.join(FRONTEND_DIR, 'src/contexts/PWAInstallContext.tsx'),
    {
      react: mockReact,
      'react/jsx-runtime': mockJsx,
      '@/contexts/PromptEngineContext': mockPromptEngine,
    },
    new Map(),
    {
      window: mockWindow,
      navigator: mockWindow.navigator,
      document: mockDocument,
      localStorage: mockLocalStorage,
      setTimeout: fakeTimers.setTimeout,
      clearTimeout: fakeTimers.clearTimeout,
    }
  );

  renderFn = () => pwaMod.PWAInstallProvider({ children: null });
  rerender();

  return {
    pwaMod,
    mockWindow,
    mockDocument,
    mockLocalStorage,
    promptEngineCalls,
    fakeTimers,
    get ctx() {
      return capturedCtx;
    },
  };
}

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, exts, out);
    else if (exts.some((e) => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

(async () => {
  console.log('\n=== DOVI 2.0 — Complete PWA Installation Diagnostic & Fix Verification ===\n');

  // 1. Granular platform & browser detection
  await test('Detects all target mobile & desktop browsers accurately', () => {
    const { pwaMod } = createProviderHarness({});
    const { detectPWAPlatform } = pwaMod;

    assert.strictEqual(
      detectPWAPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1', 5).platform,
      'ios-safari'
    );
    assert.strictEqual(
      detectPWAPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15', 5).platform,
      'ios-safari'
    );
    assert.strictEqual(
      detectPWAPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 CriOS/126.0.6478.108 Mobile/15E148 Safari/604.1', 5).platform,
      'ios-chrome'
    );
    assert.strictEqual(
      detectPWAPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 FxiOS/127.0 Mobile/15E148 Safari/605.1.15', 5).platform,
      'ios-firefox'
    );
    assert.strictEqual(
      detectPWAPlatform('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36', 5).platform,
      'android-chromium'
    );
    assert.strictEqual(
      detectPWAPlatform('Mozilla/5.0 (Android 14; Mobile; rv:127.0) Gecko/127.0 Firefox/127.0', 5).platform,
      'android-firefox'
    );
    assert.strictEqual(
      detectPWAPlatform('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 SamsungBrowser/25.0 Chrome/121.0 Mobile Safari/537.36', 5).platform,
      'android-samsung'
    );
    assert.strictEqual(
      detectPWAPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36', 0).platform,
      'desktop-chromium'
    );
    assert.strictEqual(
      detectPWAPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15', 0).platform,
      'desktop-safari'
    );
    assert.strictEqual(
      detectPWAPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0', 0).platform,
      'desktop-firefox'
    );
    assert.strictEqual(
      detectPWAPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Mobile/15E148 Instagram 330.0.0', 5).platform,
      'in-app'
    );
  });

  // 2. Early beforeinstallprompt capture before React mounts
  await test('Hydrates early window.__doviDeferredInstallPrompt fired before React mounts', async () => {
    let prompted = 0;
    const earlyEvt = {
      preventDefault: () => {},
      prompt: async () => { prompted++; },
      userChoice: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
    };

    const h = createProviderHarness({ earlyPrompt: earlyEvt });
    assert.strictEqual(h.ctx.canPromptInstall, true, 'Early buffered prompt must be hydrated immediately');
    assert.strictEqual(h.ctx.pwaState, 'AVAILABLE');

    const res = await h.ctx.triggerInstall();
    assert.strictEqual(prompted, 1, 'Native prompt() must fire using early buffered event');
    assert.strictEqual(res.outcome, 'installing', 'Must enter honest installing state awaiting appinstalled');
  });

  // 3. Honest Android lifecycle: accepted != installed until appinstalled fires
  await test('Android native install stays in installing state on accept and transitions to installed ONLY on appinstalled', async () => {
    const h = createProviderHarness({
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
    });

    h.mockWindow.dispatch('beforeinstallprompt', {
      preventDefault: () => {},
      prompt: async () => {},
      userChoice: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
    });

    const res = await h.ctx.triggerInstall();
    assert.strictEqual(res.outcome, 'installing');
    assert.strictEqual(h.ctx.installFlowState, 'installing');
    assert.strictEqual(h.ctx.isInstalled, false, 'Must NOT falsely claim installed before appinstalled event');
    assert.strictEqual(h.ctx.isGuideOpen, true, 'Progress feedback modal must be visible');

    // Duplicate click while installing must be ignored (returns busy)
    const dup = await h.ctx.triggerInstall();
    assert.strictEqual(dup.outcome, 'busy', 'Must prevent duplicate concurrent install requests');

    // Browser confirms WebAPK installation via appinstalled
    h.mockWindow.dispatch('appinstalled');
    assert.strictEqual(h.ctx.installFlowState, 'installed');
    assert.strictEqual(h.ctx.isInstalled, true);
    assert.strictEqual(h.ctx.pwaState, 'INSTALLED');
    assert.ok(h.promptEngineCalls.accepted.includes('pwa'));
  });

  // 4. Android unconfirmed timeout watchdog prevents infinite "Installing" hang
  await test('Android 15s watchdog exits installing cleanly into failed/unconfirmed state (never hangs or fakes success)', async () => {
    const h = createProviderHarness({
      userAgent: 'Mozilla/5.0 (Linux; Android 14; TECNO) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
    });

    h.mockWindow.dispatch('beforeinstallprompt', {
      preventDefault: () => {},
      prompt: async () => {},
      userChoice: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
    });

    await h.ctx.triggerInstall();
    assert.strictEqual(h.ctx.installFlowState, 'installing');

    // Advance 15 seconds without appinstalled firing
    h.fakeTimers.advanceBy(15000);
    assert.strictEqual(h.ctx.installFlowState, 'failed', 'Must exit installing cleanly after 15s timeout');
    assert.strictEqual(h.ctx.isInstalled, false, 'Must NEVER falsely mark installed on timeout');
    assert.ok(h.ctx.installMessage && h.ctx.installMessage.includes('confirmation'), 'Must explain unconfirmed status honestly');

    // Late appinstalled arrival still promotes cleanly to installed
    h.mockWindow.dispatch('appinstalled');
    assert.strictEqual(h.ctx.installFlowState, 'installed');
    assert.strictEqual(h.ctx.isInstalled, true);
  });

  // 5. Dismissed prompt -> cancelled (never marks installed)
  await test('Dismissed native prompt enters cancelled state and never marks installed', async () => {
    const h = createProviderHarness({});
    h.mockWindow.dispatch('beforeinstallprompt', {
      preventDefault: () => {},
      prompt: async () => {},
      userChoice: Promise.resolve({ outcome: 'dismissed', platform: 'web' }),
    });

    const res = await h.ctx.triggerInstall();
    assert.strictEqual(res.outcome, 'dismissed');
    assert.strictEqual(h.ctx.installFlowState, 'cancelled');
    assert.strictEqual(h.ctx.isInstalled, false);
    assert.ok(h.promptEngineCalls.dismissed.includes('pwa'));
  });

  // 6. Native prompt error -> failed state
  await test('Native prompt rejection transitions cleanly into failed state with recovery', async () => {
    const h = createProviderHarness({});
    h.mockWindow.dispatch('beforeinstallprompt', {
      preventDefault: () => {},
      prompt: async () => { throw new Error('Gesture expired'); },
      userChoice: Promise.resolve({ outcome: 'dismissed', platform: 'web' }),
    });

    const res = await h.ctx.triggerInstall();
    assert.strictEqual(res.outcome, 'failed');
    assert.strictEqual(h.ctx.installFlowState, 'failed');
    assert.strictEqual(h.ctx.isInstalled, false);
  });

  // 7. iOS Safari & iOS Chrome & iOS Firefox open browser-accurate manual guides
  await test('iOS Safari, iOS Chrome, and iOS Firefox open tailored manual guides without fake progress', async () => {
    const safari = createProviderHarness({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
    });
    const r1 = await safari.ctx.triggerInstall();
    assert.strictEqual(r1.outcome, 'guide-opened');
    assert.strictEqual(safari.ctx.installFlowState, 'manual-required');
    assert.strictEqual(safari.ctx.guideMode, 'ios-safari');
    assert.strictEqual(safari.ctx.isInstalled, false);

    const chrome = createProviderHarness({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 CriOS/126.0.0.0 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
    });
    const r2 = await chrome.ctx.triggerInstall();
    assert.strictEqual(r2.outcome, 'guide-opened');
    assert.strictEqual(chrome.ctx.guideMode, 'ios-chrome');

    const firefox = createProviderHarness({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 FxiOS/127.0 Mobile/15E148 Safari/605.1.15',
      maxTouchPoints: 5,
    });
    const r3 = await firefox.ctx.triggerInstall();
    assert.strictEqual(r3.outcome, 'guide-opened');
    assert.strictEqual(firefox.ctx.guideMode, 'ios-firefox');
  });

  // 8. Standalone display mode & navigator.getInstalledRelatedApps()
  await test('Detects already-installed state via standalone display mode and getInstalledRelatedApps()', async () => {
    const standalone = createProviderHarness({ standalone: true });
    assert.strictEqual(standalone.ctx.isStandalone, true);
    assert.strictEqual(standalone.ctx.isInstalled, true);
    assert.strictEqual(standalone.ctx.installFlowState, 'already-installed');
    const r1 = await standalone.ctx.triggerInstall();
    assert.strictEqual(r1.outcome, 'already-installed');

    const related = createProviderHarness({ relatedApps: [{ platform: 'webapp', url: 'https://dovishop.com/manifest.json' }] });
    await related.ctx.recheckInstallState();
    assert.strictEqual(related.ctx.isInstalled, true);
    assert.strictEqual(related.ctx.installFlowState, 'already-installed');

    // Regression guard: standalone mode must sync PromptEngine at most once (never loop infinitely)
    assert.strictEqual(
      standalone.promptEngineCalls.accepted.filter((p) => p === 'pwa').length,
      1,
      'Standalone startup must invoke acceptPrompt("pwa") once, not in an infinite loop'
    );
    const mobileAppSrc = readFrontend('src/components/common/MobileAppPrompt.tsx');
    assert.ok(
      mobileAppSrc.includes('isStandalone') && mobileAppSrc.includes('isInstalled'),
      'MobileAppPrompt must suppress itself when running in standalone or already-installed mode'
    );
  });

  // 9. Manifest spec compliance & verified PNG icon dimensions
  await test('manifest.json includes id, scope, start_url, separate any/maskable 192 & 512 PNG icons', () => {
    const manifest = JSON.parse(readFrontend('public/manifest.json'));
    assert.strictEqual(manifest.id, '/');
    assert.strictEqual(manifest.name, 'Dovi Marketplace');
    assert.strictEqual(manifest.short_name, 'Dovi');
    assert.strictEqual(manifest.start_url, '/');
    assert.strictEqual(manifest.scope, '/');
    assert.strictEqual(manifest.display, 'standalone');
    assert.strictEqual(manifest.background_color, '#ffffff');
    assert.strictEqual(manifest.theme_color, '#ff7a00');
    assert.strictEqual(manifest.prefer_related_applications, false);

    const any192 = manifest.icons.find((i) => i.sizes === '192x192' && i.purpose === 'any');
    const mask192 = manifest.icons.find((i) => i.sizes === '192x192' && i.purpose === 'maskable');
    const any512 = manifest.icons.find((i) => i.sizes === '512x512' && i.purpose === 'any');
    const mask512 = manifest.icons.find((i) => i.sizes === '512x512' && i.purpose === 'maskable');
    assert.ok(any192 && mask192 && any512 && mask512, 'Separate any and maskable icons required for 192x192 and 512x512');

    // Verify real PNG headers & dimensions on disk
    for (const [file, dim] of [['logo-192.png', 192], ['logo-512.png', 512]]) {
      const buf = fs.readFileSync(path.join(FRONTEND_DIR, 'public', file));
      assert.strictEqual(buf[0], 0x89);
      assert.strictEqual(buf[1], 0x50);
      assert.strictEqual(buf.readUInt32BE(16), dim, `${file} width must be ${dim}`);
      assert.strictEqual(buf.readUInt32BE(20), dim, `${file} height must be ${dim}`);
    }
  });

  // 10. Service Worker offline safety & index.html + vercel.json PWA setup
  await test('sw.js, index.html, and frontend/vercel.json enforce reliable PWA installability', () => {
    const sw = readFrontend('public/sw.js');
    const html = readFrontend('index.html');
    const vercel = JSON.parse(readFrontend('vercel.json'));

    assert.ok(sw.includes("event.request.method !== 'GET'"), 'SW must ignore non-GET requests');
    assert.ok(sw.includes("'/'"), 'SW must pre-cache start_url "/"');
    assert.ok(sw.includes('OFFLINE_FALLBACK_HTML'), 'SW must guarantee a valid HTML Response when offline');
    assert.ok(sw.includes("new Response('', { status: 503"), 'SW static fallback must never resolve undefined');

    assert.ok(html.includes('apple-mobile-web-app-capable'), 'iOS web app capable meta tag required');
    assert.ok(html.includes('apple-mobile-web-app-title'), 'iOS web app title meta tag required');
    assert.ok(html.includes('__doviDeferredInstallPrompt'), 'Early inline beforeinstallprompt buffer required in index.html');
    assert.ok(html.includes(".register('/sw.js', { scope: '/' })"), 'Single root-scoped SW registration required');

    const manifestHeader = vercel.headers.find((h) => h.source === '/manifest.json');
    assert.ok(
      manifestHeader && manifestHeader.headers.some((h) => h.value.includes('application/manifest+json')),
      'frontend/vercel.json must serve /manifest.json with application/manifest+json'
    );
  });

  // 11. Strategic placements & Admin exclusion preserved
  await test('Customer-facing placements and 100% Admin exclusion remain intact', () => {
    assert.ok(readFrontend('src/pages/Dashboard/DashboardOverviewPage.tsx').includes('<GetAppCard density="prominent"'));
    assert.ok(readFrontend('src/pages/Auth/LoginPage.tsx').includes('<GetAppAuthSection'));
    assert.ok(readFrontend('src/pages/Auth/RegisterPage.tsx').includes('<GetAppAuthSection'));
    assert.ok(readFrontend('src/pages/Dashboard/ProfilePage.tsx').includes('<GetAppCard'));
    assert.ok(readFrontend('src/pages/Dashboard/DashboardLayout.tsx').includes('<GetAppButton'));
    assert.ok(readFrontend('src/pages/Products/Detail/ProductDetailPage.tsx').includes('<GetAppProductStrip'));
    assert.ok(readFrontend('src/components/layout/MarketplaceFooter.tsx').includes('<GetAppButton'));
    assert.ok(!readFrontend('src/pages/Home/HomePage.tsx').includes('GetApp'));
    assert.ok(!readFrontend('src/pages/Products/ProductListingPage.tsx').includes('GetApp'));

    const adminFiles = walkFiles(path.join(ADMIN_DIR, 'src'), ['.ts', '.tsx']);
    for (const f of adminFiles) {
      const c = fs.readFileSync(f, 'utf8');
      assert.ok(!c.includes('GetAppButton') && !c.includes('PWAInstallProvider'));
    }
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
})();
