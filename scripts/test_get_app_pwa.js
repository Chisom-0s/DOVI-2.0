/**
 * DOVI 2.0 — Verification Suite for "Get App" PWA Installation Feature
 * Verifies:
 *  1. Browser & device detection (iOS Safari, iPadOS, iOS Chrome, Android, Desktop, In-App WebView)
 *  2. Shared PWAInstallContext runtime flows (beforeinstallprompt accepted/dismissed, duplicate guard,
 *     appinstalled event, iOS Safari guide modal, unsupported fallback, standalone already-installed state)
 *  3. Strategic customer-facing placements & minimal visibility on Homepage/Marketplace
 *  4. Complete exclusion from Admin Dashboard (admin/)
 *  5. Preservation of existing PWA manifest, service worker, and PWAInstallPrompt compatibility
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

/**
 * Lightweight stateful React hook harness for testing PWAInstallProvider in Node.
 */
function createProviderHarness(env) {
  const states = [];
  const refs = [];
  const effects = [];
  let hookIdx = 0;
  let capturedCtx = null;
  let renderFn = null;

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
  const storage = new Map();
  const mockWindow = {
    navigator: {
      userAgent: env.userAgent || 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
      maxTouchPoints: env.maxTouchPoints ?? 0,
      standalone: env.iosStandalone ?? false,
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
    addEventListener: () => {},
    removeEventListener: () => {},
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
    }
  );

  renderFn = () => pwaMod.PWAInstallProvider({ children: null });
  rerender();

  return {
    pwaMod,
    mockWindow,
    mockLocalStorage,
    promptEngineCalls,
    get ctx() {
      return capturedCtx;
    },
    get tree() {
      return lastTree;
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
  console.log('\n=== DOVI 2.0 — "Get App" PWA Installation Verification Suite ===\n');

  // ------------------------------------------------------------------
  // 1. Platform & Device Detection Tests
  // ------------------------------------------------------------------
  await test('detectPWAPlatform accurately identifies iOS Safari, iPadOS, iOS Chrome, Android, Desktop, and In-App browsers', () => {
    const { pwaMod } = createProviderHarness({});
    const { detectPWAPlatform } = pwaMod;

    // iPhone Safari
    const iphoneSafari = detectPWAPlatform(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      5
    );
    assert.strictEqual(iphoneSafari.platform, 'ios-safari');
    assert.strictEqual(iphoneSafari.isIOSSafari, true);

    // iPadOS 17 Safari (reports Macintosh + touch points)
    const ipadSafari = detectPWAPlatform(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
      5
    );
    assert.strictEqual(ipadSafari.platform, 'ios-safari');
    assert.strictEqual(ipadSafari.isIOSSafari, true);

    // iOS Chrome
    const iosChrome = detectPWAPlatform(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.108 Mobile/15E148 Safari/604.1',
      5
    );
    assert.strictEqual(iosChrome.platform, 'ios-other');
    assert.strictEqual(iosChrome.isIOSSafari, false);

    // Android Chrome
    const androidChrome = detectPWAPlatform(
      'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.122 Mobile Safari/537.36',
      5
    );
    assert.strictEqual(androidChrome.platform, 'android');

    // Desktop Chrome / Edge
    const desktopChrome = detectPWAPlatform(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      0
    );
    assert.strictEqual(desktopChrome.platform, 'desktop');

    // In-App Browser (Instagram / WhatsApp WebView)
    const igInApp = detectPWAPlatform(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 330.0.0',
      5
    );
    assert.strictEqual(igInApp.platform, 'in-app');
  });

  // ------------------------------------------------------------------
  // 2. Supported Android / Desktop Native Prompt Flow
  // ------------------------------------------------------------------
  await test('Supported Android/Desktop browser triggers native beforeinstallprompt and updates state on accept', async () => {
    const h = createProviderHarness({
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
    });

    assert.strictEqual(h.ctx.pwaState, 'UNAVAILABLE');
    assert.strictEqual(h.ctx.canPromptInstall, false);

    let prevented = false;
    let prompted = 0;
    h.mockWindow.dispatch('beforeinstallprompt', {
      preventDefault: () => { prevented = true; },
      prompt: async () => { prompted++; },
      userChoice: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
    });

    assert.strictEqual(prevented, true, 'Must call preventDefault() on beforeinstallprompt');
    assert.strictEqual(h.ctx.pwaState, 'AVAILABLE');
    assert.strictEqual(h.ctx.canPromptInstall, true);

    const res = await h.ctx.triggerInstall();
    assert.strictEqual(prompted, 1, 'Native prompt() must be called once');
    assert.strictEqual(res.outcome, 'accepted');
    assert.strictEqual(h.ctx.pwaState, 'INSTALLED');
    assert.strictEqual(h.ctx.isInstalled, true);
    assert.strictEqual(h.ctx.canPromptInstall, false);
    assert.ok(h.promptEngineCalls.accepted.includes('pwa'), 'Should notify PromptEngine on accept');
  });

  await test('Dismissed native install prompt does NOT falsely mark app as installed', async () => {
    const h = createProviderHarness({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
    });

    h.mockWindow.dispatch('beforeinstallprompt', {
      preventDefault: () => {},
      prompt: async () => {},
      userChoice: Promise.resolve({ outcome: 'dismissed', platform: 'web' }),
    });

    const res = await h.ctx.triggerInstall();
    assert.strictEqual(res.outcome, 'dismissed');
    assert.strictEqual(h.ctx.isInstalled, false, 'Must NOT report installed when user dismissed prompt');
    assert.notStrictEqual(h.ctx.pwaState, 'INSTALLED');
    assert.ok(h.promptEngineCalls.dismissed.includes('pwa'));
  });

  await test('appinstalled browser event updates shared installation state across all pages', () => {
    const h = createProviderHarness({});
    assert.strictEqual(h.ctx.isInstalled, false);
    h.mockWindow.dispatch('appinstalled');
    assert.strictEqual(h.ctx.pwaState, 'INSTALLED');
    assert.strictEqual(h.ctx.isInstalled, true);
    assert.strictEqual(h.ctx.isGuideOpen, false);
  });

  // ------------------------------------------------------------------
  // 3. iOS Safari, Unsupported Browser & Already-Installed Standalone Flows
  // ------------------------------------------------------------------
  await test('iOS Safari opens Add to Home Screen guide modal without claiming automatic install', async () => {
    const h = createProviderHarness({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
    });

    assert.strictEqual(h.ctx.isIOS, true);
    assert.strictEqual(h.ctx.platform, 'ios-safari');

    const res = await h.ctx.triggerInstall();
    assert.strictEqual(res.outcome, 'guide-opened');
    assert.strictEqual(h.ctx.isGuideOpen, true);
    assert.strictEqual(h.ctx.guideMode, 'ios-safari');
    assert.strictEqual(h.ctx.isInstalled, false, 'Must never falsely claim iOS install succeeded');

    h.ctx.closeInstallGuide();
    assert.strictEqual(h.ctx.isGuideOpen, false);
  });

  await test('Unsupported browser (no beforeinstallprompt) opens helpful manual guide instead of failing silently', async () => {
    const h = createProviderHarness({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0',
    });

    const res = await h.ctx.triggerInstall();
    assert.strictEqual(res.outcome, 'guide-opened');
    assert.strictEqual(h.ctx.isGuideOpen, true);
    assert.strictEqual(h.ctx.guideMode, 'manual');
    assert.strictEqual(h.ctx.isInstalled, false);
  });

  await test('Already-installed standalone mode prevents unnecessary install prompts', async () => {
    const h = createProviderHarness({ standalone: true });
    assert.strictEqual(h.ctx.isStandalone, true);
    assert.strictEqual(h.ctx.isInstalled, true);
    assert.strictEqual(h.ctx.pwaState, 'INSTALLED');

    const res = await h.ctx.triggerInstall();
    assert.strictEqual(res.outcome, 'already-installed');
    assert.strictEqual(h.ctx.isGuideOpen, false);
  });

  // ------------------------------------------------------------------
  // 4. Button Design, Strategic Placements & Strict Exclusions
  // ------------------------------------------------------------------
  await test('GetAppButton uses DOVI orange-green gradient, curved horizontal shape, icon, and responsive CSS', () => {
    const btnSrc = readFrontend('src/components/common/GetAppButton.tsx');
    const css = readFrontend('src/styles/global.css');

    assert.ok(btnSrc.includes("Get App"), 'Button must display "Get App" label');
    assert.ok(btnSrc.includes('if (isStandalone)') && btnSrc.includes('return null;'), 'Must hide in standalone installed app');
    assert.ok(css.includes('.dovi-get-app-btn'), 'Get App CSS classes must exist');
    assert.ok(css.includes('linear-gradient(135deg, #ff7a00') && css.includes('#27ae60'), 'Must use DOVI orange & green brand gradient');
    assert.ok(css.includes('border-radius: 14px'), 'Must use generously curved horizontal button edges');
    assert.ok(css.includes('@media (max-width: 560px)'), 'Must adapt cleanly on small mobile viewports');
  });

  await test('Strategic customer-facing placements match high/standard/minimal visibility requirements', () => {
    const dashboardOverview = readFrontend('src/pages/Dashboard/DashboardOverviewPage.tsx');
    const dashboardLayout = readFrontend('src/pages/Dashboard/DashboardLayout.tsx');
    const profilePage = readFrontend('src/pages/Dashboard/ProfilePage.tsx');
    const loginPage = readFrontend('src/pages/Auth/LoginPage.tsx');
    const registerPage = readFrontend('src/pages/Auth/RegisterPage.tsx');
    const pdpPage = readFrontend('src/pages/Products/Detail/ProductDetailPage.tsx');
    const footer = readFrontend('src/components/layout/MarketplaceFooter.tsx');
    const header = readFrontend('src/components/layout/Header.tsx');
    const homePage = readFrontend('src/pages/Home/HomePage.tsx');
    const listingPage = readFrontend('src/pages/Products/ProductListingPage.tsx');
    const appSrc = readFrontend('src/App.tsx');

    // Root provider mounted once in App.tsx
    assert.ok(appSrc.includes('<PWAInstallProvider>'), 'App.tsx must mount shared PWAInstallProvider at root');

    // A. Customer Dashboard HIGH VISIBILITY (above dashboard grid, right below welcome banner)
    const welcomeIdx = dashboardOverview.indexOf('dashboard-welcome-banner');
    const getAppCardIdx = dashboardOverview.indexOf('<GetAppCard density="prominent"');
    const gridIdx = dashboardOverview.indexOf('Active Save2Own Goal Card');
    assert.ok(getAppCardIdx > welcomeIdx && getAppCardIdx < gridIdx, 'Dashboard GetAppCard must appear prominently right after Welcome Banner and above widgets');

    // B & C. Registration & Login (after auth-card__footer, separated from submit button)
    assert.ok(loginPage.indexOf('<GetAppAuthSection') > loginPage.indexOf('auth-card__footer'), 'Login GetApp must be clearly separated after footer');
    assert.ok(registerPage.indexOf('<GetAppAuthSection') > registerPage.indexOf('auth-card__footer'), 'Register GetApp must be clearly separated after footer');

    // D. Customer Profile & Account Sidebar/Drawer
    assert.ok(profilePage.includes('<GetAppCard'), 'ProfilePage must expose accessible GetAppCard');
    assert.ok(dashboardLayout.includes('<GetAppButton'), 'DashboardLayout account menu/sidebar must include compact GetAppButton');

    // E. Product Details (below description, clear of Add to Cart / Save2Own)
    const descIdx = pdpPage.indexOf('Product Description');
    const pdpStripIdx = pdpPage.indexOf('<GetAppProductStrip');
    assert.ok(pdpStripIdx > descIdx, 'ProductDetailPage GetApp strip must sit unobtrusively below Product Description');

    // F. Homepage & Marketplace — MINIMAL VISIBILITY (no inline banners between products!)
    assert.ok(!homePage.includes('GetApp'), 'HomePage must NOT insert install banners between product sections');
    assert.ok(!listingPage.includes('GetApp'), 'ProductListingPage must NOT obstruct Marketplace listings');
    assert.ok(footer.includes('<GetAppButton'), 'MarketplaceFooter must provide subtle compact GetApp access');
    assert.ok(header.includes('<GetAppButton'), 'Header collapsible Account dropdown must provide subtle compact GetApp access');
  });

  await test('Admin Dashboard is 100% EXCLUDED from Get App button and PWA install UI', () => {
    const adminFiles = walkFiles(path.join(ADMIN_DIR, 'src'), ['.ts', '.tsx', '.css', '.html']);
    assert.ok(adminFiles.length > 0, 'Admin source directory should exist');
    for (const file of adminFiles) {
      const content = fs.readFileSync(file, 'utf8');
      assert.ok(
        !content.includes('GetAppButton') && !content.includes('GetAppCard') && !content.includes('PWAInstallProvider'),
        `Admin file ${path.relative(ROOT_DIR, file)} must NOT reference GetApp or PWAInstallProvider`
      );
    }
  });

  await test('Existing PWA infrastructure (manifest, service worker, registration, PWAInstallPrompt) is preserved', () => {
    const manifest = JSON.parse(readFrontend('public/manifest.json'));
    const indexHtml = readFrontend('index.html');
    const swExists = fs.existsSync(path.join(FRONTEND_DIR, 'public/sw.js'));
    const promptSrc = readFrontend('src/components/common/PWAInstallPrompt.tsx');
    const hookSrc = readFrontend('src/hooks/usePWAInstall.ts');

    assert.strictEqual(manifest.name, 'Dovi Marketplace');
    assert.strictEqual(manifest.display, 'standalone');
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
    assert.ok(swExists, 'Existing public/sw.js must be preserved');
    assert.ok(indexHtml.includes("serviceWorker.register('/sw.js')"), 'Existing service worker registration must remain intact');
    assert.ok(promptSrc.includes('usePWAInstall'), 'Existing PWAInstallPrompt must continue reusing usePWAInstall');
    assert.ok(hookSrc.includes('usePWAInstallContext'), 'usePWAInstall must delegate to shared PWAInstallContext');
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
})();
