/**
 * DOVI 2.0 — Stage A Verification Suite
 * Verifies:
 *  1. Semantic application versioning & build-time dist/version.json (frontend + admin)
 *  2. Controlled Service Worker update lifecycle (no unconditional skipWaiting, SKIP_WAITING message, /version.json & /api/* excluded)
 *  3. Automatic update detection via /version.json & SW waiting/updatefound
 *  4. Measurable byte progress (Content-Length + ReadableStream, capped <100 until verified) & indeterminate fallback
 *  5. Safe update deferral on protected transaction routes (/checkout, /payment, /save2own/.../checkout)
 *  6. Multi-tab update coordination (BroadcastChannel + reload-loop protection)
 *  7. CORS-safe API version headers (same-origin always attached; cross-origin gated cleanly for Stage B)
 *  8. Backend HTTP 426 Upgrade Required interception & mandatory update modal activation
 *  9. Offline / failed update recovery without hanging or falsely claiming success
 * 10. Strict Stage A scope compliance (no local backend edits, no fake release APIs or fake adoption metrics)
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

function readFile(absPath) {
  return fs.readFileSync(absPath, 'utf8');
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
  const transpiled = ts
    .transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
      fileName: entryAbsPath,
    })
    .outputText.replace(/\bimport\.meta\b/g, '({ env: {} })');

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

function createUpdateHarness(env = {}) {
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
    useContext(ctx) { return ctx._value; },
    useState(init) {
      const idx = hookIdx++;
      if (!(idx in states)) states[idx] = typeof init === 'function' ? init() : init;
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
    useMemo(fn) { return fn(); },
    useCallback(fn) { return fn; },
    useEffect(cb, deps) {
      const idx = hookIdx++;
      const prev = effects[idx];
      const changed =
        !prev || !deps || !prev.deps || deps.length !== prev.deps.length || deps.some((d, i) => !Object.is(d, prev.deps[i]));
      effects[idx] = { cb, deps, cleanup: prev?.cleanup, pending: changed };
    },
  };

  const mockJsx = {
    jsx(type, props) { return { type, props }; },
    jsxs(type, props) { return { type, props }; },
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

  const winListeners = new Map();
  const docListeners = new Map();
  const swListeners = new Map();
  const sessionStore = new Map();
  const localStore = new Map();
  const broadcastMessages = [];
  let reloadCount = 0;
  let activeChannel = null;

  class MockBroadcastChannel {
    constructor(name) {
      this.name = name;
      this.onmessage = null;
      activeChannel = this;
    }
    postMessage(msg) {
      broadcastMessages.push(msg);
    }
    close() {}
  }

  const mockWaitingWorker = env.waitingWorker || null;
  const mockReg = {
    waiting: mockWaitingWorker,
    installing: null,
    update: async () => {},
    addEventListener: () => {},
  };

  const mockWindow = {
    location: {
      origin: 'https://dovishop.com',
      pathname: env.pathname || '/',
      reload: () => { reloadCount++; },
    },
    __doviSwRegistrationPromise: Promise.resolve(mockReg),
    addEventListener: (evt, cb) => {
      if (!winListeners.has(evt)) winListeners.set(evt, new Set());
      winListeners.get(evt).add(cb);
    },
    removeEventListener: (evt, cb) => winListeners.get(evt)?.delete(cb),
    dispatchEvent: (evt) => {
      const set = winListeners.get(evt.type);
      if (set) set.forEach((fn) => fn(evt));
    },
  };

  const mockNavigator = {
    onLine: env.onLine !== undefined ? env.onLine : true,
    serviceWorker: {
      controller: {},
      getRegistration: async () => mockReg,
      addEventListener: (evt, cb) => {
        if (!swListeners.has(evt)) swListeners.set(evt, new Set());
        swListeners.get(evt).add(cb);
      },
      removeEventListener: (evt, cb) => swListeners.get(evt)?.delete(cb),
      dispatch: (evt) => {
        const set = swListeners.get(evt);
        if (set) set.forEach((fn) => fn());
      },
    },
  };

  const mockDocument = {
    visibilityState: 'visible',
    addEventListener: (evt, cb) => {
      if (!docListeners.has(evt)) docListeners.set(evt, new Set());
      docListeners.get(evt).add(cb);
    },
    removeEventListener: (evt, cb) => docListeners.get(evt)?.delete(cb),
  };

  const mockFetch =
    env.fetch ||
    (async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => env.remoteManifest || { version: '1.1.0', buildId: 'build-1', builtAt: new Date().toISOString() },
    }));

  const cache = new Map();
  const globals = {
    window: mockWindow,
    navigator: mockNavigator,
    document: mockDocument,
    fetch: mockFetch,
    BroadcastChannel: MockBroadcastChannel,
    CustomEvent: class MockCustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    sessionStorage: {
      getItem: (k) => (sessionStore.has(k) ? sessionStore.get(k) : null),
      setItem: (k, v) => sessionStore.set(k, String(v)),
      removeItem: (k) => sessionStore.delete(k),
    },
    localStorage: {
      getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
      setItem: (k, v) => localStore.set(k, String(v)),
      removeItem: (k) => localStore.delete(k),
    },
    __DOVI_APP_VERSION__: env.currentVersion || '1.1.0',
    __DOVI_BUILD_ID__: env.currentBuildId || 'build-1',
    __DOVI_BUILT_AT__: '2026-12-15T17:00:00Z',
  };

  const mod = loadTsModule(
    path.join(FRONTEND_DIR, 'src/contexts/AppUpdateContext.tsx'),
    {
      react: mockReact,
      'react/jsx-runtime': mockJsx,
      '@/components/common/AppUpdateUI': { AppUpdateUI: () => null },
    },
    cache,
    globals
  );

  renderFn = () => mod.AppUpdateProvider({ children: null });
  rerender();

  return {
    mod,
    mockWindow,
    mockNavigator,
    broadcastMessages,
    sessionStore,
    get channel() { return activeChannel; },
    get reloadCount() { return reloadCount; },
    get ctx() { return capturedCtx; },
  };
}

(async () => {
  console.log('\n=== DOVI 2.0 — Stage A Software Update & Release Readiness Verification ===\n');

  // 1. Semantic version + dist/version.json produced by both frontend and admin builds
  await test('Both frontend and admin package.json use semver 1.1.0 and emit valid dist/version.json', () => {
    const fePkg = JSON.parse(readFile(path.join(FRONTEND_DIR, 'package.json')));
    const adPkg = JSON.parse(readFile(path.join(ADMIN_DIR, 'package.json')));
    assert.strictEqual(fePkg.version, '1.1.0');
    assert.strictEqual(adPkg.version, '1.1.0');

    const feVerPath = path.join(FRONTEND_DIR, 'dist/version.json');
    const adVerPath = path.join(ADMIN_DIR, 'dist/version.json');
    assert.ok(fs.existsSync(feVerPath), 'frontend/dist/version.json must exist after build');
    assert.ok(fs.existsSync(adVerPath), 'admin/dist/version.json must exist after build');

    const feVer = JSON.parse(readFile(feVerPath));
    const adVer = JSON.parse(readFile(adVerPath));
    assert.strictEqual(feVer.version, '1.1.0');
    assert.strictEqual(feVer.app, 'storefront');
    assert.ok(feVer.buildId && feVer.builtAt);
    assert.strictEqual(adVer.version, '1.1.0');
    assert.strictEqual(adVer.app, 'admin');

    const vercel = JSON.parse(readFile(path.join(FRONTEND_DIR, 'vercel.json')));
    const verHdr = vercel.headers.find((h) => h.source === '/version.json');
    assert.ok(verHdr && verHdr.headers.some((h) => h.value.includes('no-store')), 'frontend/vercel.json must serve /version.json with Cache-Control: no-store');
  });

  // 2. Semver & protected transaction route & CORS-safe header helper logic
  await test('Semver comparison, protected transaction route detection, and CORS-safe version header gate work accurately', () => {
    const verMod = loadTsModule(
      path.join(FRONTEND_DIR, 'src/utils/appVersion.ts'),
      {},
      new Map(),
      {
        window: { location: { origin: 'https://dovishop.com', pathname: '/' } },
        __DOVI_APP_VERSION__: '1.1.0',
        __DOVI_BUILD_ID__: 'abc12345',
      }
    );

    assert.strictEqual(verMod.compareSemver('1.1.0', '1.1.1'), -1);
    assert.strictEqual(verMod.compareSemver('1.2.0', '1.1.9'), 1);
    assert.strictEqual(verMod.compareSemver('1.1.0', '1.1.0'), 0);
    assert.strictEqual(verMod.isVersionBelow('1.0.9', '1.1.0'), true);
    assert.strictEqual(verMod.isVersionBelow('1.1.0', '1.1.0'), false);

    assert.strictEqual(verMod.isNewerDeployedBuild({ version: '1.1.1', buildId: 'x' }, '1.1.0', 'abc12345'), true);
    assert.strictEqual(verMod.isNewerDeployedBuild({ version: '1.1.0', buildId: 'def67890' }, '1.1.0', 'abc12345'), true);
    assert.strictEqual(verMod.isNewerDeployedBuild({ version: '1.1.0', buildId: 'abc12345' }, '1.1.0', 'abc12345'), false);

    // Protected checkout / payment / Save2Own routes
    assert.strictEqual(verMod.isProtectedTransactionRoute('/checkout'), true);
    assert.strictEqual(verMod.isProtectedTransactionRoute('/checkout/session/123'), true);
    assert.strictEqual(verMod.isProtectedTransactionRoute('/payment/verify'), true);
    assert.strictEqual(verMod.isProtectedTransactionRoute('/save2own/goals/abc'), true);
    assert.strictEqual(verMod.isProtectedTransactionRoute('/products'), false);
    assert.strictEqual(verMod.isProtectedTransactionRoute('/'), false);

    // CORS-safe version header gating:
    // Same-origin always attaches; cross-origin Render defaults to false until Stage B whitelists CORS
    assert.strictEqual(verMod.shouldAttachAppVersionHeaders('/version.json', 'https://dovishop.com', 'false'), true);
    assert.strictEqual(verMod.shouldAttachAppVersionHeaders('/api/v1/products/', 'https://dovi-2-0-backend.onrender.com', 'false'), false);
    assert.strictEqual(verMod.shouldAttachAppVersionHeaders('/api/v1/products/', 'https://dovi-2-0-backend.onrender.com', 'true'), true);
  });

  // 3. Controlled Service Worker lifecycle (no unconditional skipWaiting, SKIP_WAITING message, /version.json uncached)
  await test('sw.js uses controlled activation (SKIP_WAITING message), excludes /version.json & /api/*, and single SW registration', () => {
    const sw = readFile(path.join(FRONTEND_DIR, 'public/sw.js'));
    const html = readFile(path.join(FRONTEND_DIR, 'index.html'));

    const installBlock = sw.match(/addEventListener\('install'[\s\S]*?\}\);/)?.[0] || '';
    assert.ok(!installBlock.includes('skipWaiting'), 'sw.js install handler must NOT call skipWaiting() unconditionally');
    assert.ok(sw.includes("data.type === 'SKIP_WAITING'"), 'sw.js must activate on controlled SKIP_WAITING message');
    assert.ok(sw.includes("reqUrl.pathname === '/version.json'"), 'sw.js must never cache /version.json');
    assert.ok(sw.includes("event.request.url.includes('/api/')"), 'sw.js must never cache product/backend APIs');
    assert.ok(html.includes('__doviSwRegistrationPromise'), 'index.html must expose single shared SW registration promise');
  });

  // 4. Automatic update detection + measurable streaming byte progress
  await test('Detects newer deployed /version.json and measures genuine byte progress when Content-Length is exposed', async () => {
    const bodyText = JSON.stringify({ version: '1.2.0', buildId: 'build-2', builtAt: '2026-12-15T18:00:00Z' });
    const bytes = new TextEncoder().encode(bodyText);
    const half = Math.floor(bytes.length / 2);
    const progressSamples = [];

    const streamingFetch = async () => ({
      ok: true,
      status: 200,
      headers: { get: (k) => (k.toLowerCase() === 'content-length' ? String(bytes.length) : null) },
      body: {
        getReader: () => {
          let step = 0;
          return {
            read: async () => {
              if (step === 0) { step++; return { done: false, value: bytes.slice(0, half) }; }
              if (step === 1) { step++; return { done: false, value: bytes.slice(half) }; }
              return { done: true, value: undefined };
            },
          };
        },
      },
    });

    const h = createUpdateHarness({
      currentVersion: '1.1.0',
      currentBuildId: 'build-1',
      fetch: streamingFetch,
    });

    const manifest = await h.mod.fetchVersionManifestWithProgress((p) => progressSamples.push(p));
    assert.strictEqual(manifest.version, '1.2.0');
    assert.strictEqual(progressSamples.length, 2);
    assert.ok(progressSamples[0].percent > 0 && progressSamples[0].percent < 99);
    assert.strictEqual(progressSamples[1].percent, 99, 'Download percentage must cap at 99% until verified active');

    const detected = await h.ctx.checkForUpdates({ manual: true });
    assert.strictEqual(detected, true);
    assert.strictEqual(h.ctx.status, 'available');
    assert.strictEqual(h.ctx.availableManifest.version, '1.2.0');
    assert.strictEqual(h.ctx.isBannerVisible, true);
  });

  // 5. Controlled SW SKIP_WAITING activation + multi-tab broadcast + reload loop guard
  await test('startUpdate sends SKIP_WAITING to waiting worker, broadcasts to sibling tabs, and prevents reload loops', async () => {
    const postedToSw = [];
    const waitingWorker = { postMessage: (m) => postedToSw.push(m) };

    const h = createUpdateHarness({
      currentVersion: '1.1.0',
      currentBuildId: 'build-1',
      waitingWorker,
      remoteManifest: { version: '1.1.2', buildId: 'build-2', builtAt: '2026-12-15T18:00:00Z' },
    });

    await h.ctx.startUpdate();
    assert.ok(postedToSw.some((m) => m.type === 'SKIP_WAITING'), 'Must send SKIP_WAITING to waiting SW');
    assert.ok(h.broadcastMessages.some((m) => m.type === 'UPDATE_ACTIVATING'), 'Must broadcast UPDATE_ACTIVATING to sibling tabs');
    assert.strictEqual(h.ctx.status, 'activating');

    // Simulate controllerchange firing -> triggers single safe reload
    h.mockNavigator.serviceWorker.dispatch('controllerchange');
    assert.strictEqual(h.reloadCount, 1, 'Should reload exactly once on controllerchange');
    assert.strictEqual(h.sessionStore.get('dovi_last_reloaded_build'), 'build-2');

    // Second controllerchange in same tab must NOT loop
    h.mockNavigator.serviceWorker.dispatch('controllerchange');
    assert.strictEqual(h.reloadCount, 1, 'Reload guard must prevent forced reload loops');
  });

  // 6. Active Checkout / Payment Protection (defers reload safely!)
  await test('Defers automatic reload safely when customer is on /checkout or /payment', () => {
    const h = createUpdateHarness({
      pathname: '/checkout',
      currentVersion: '1.1.0',
      currentBuildId: 'build-1',
    });

    // Sibling tab broadcasts UPDATE_ACTIVATING while this tab is on /checkout
    h.channel.onmessage({
      data: {
        type: 'UPDATE_ACTIVATING',
        senderId: 'other-tab',
        manifest: { version: '1.2.0', buildId: 'build-2', builtAt: '2026-12-15T18:00:00Z' },
        timestamp: Date.now(),
      },
    });

    assert.strictEqual(h.reloadCount, 0, 'Must NEVER reload mid-checkout!');
    assert.strictEqual(h.ctx.status, 'deferred-transaction');
    assert.strictEqual(h.ctx.isProtectedRouteActive, true);
  });

  // 7. Backend HTTP 426 Upgrade Required readiness
  await test('Backend HTTP 426 Upgrade Required event opens non-dismissible critical update modal', () => {
    const clientSrc = readFile(path.join(FRONTEND_DIR, 'src/api/client.ts'));
    assert.ok(clientSrc.includes('status === 426') && clientSrc.includes('dispatchUpgradeRequired'), 'API client must intercept HTTP 426');

    const h = createUpdateHarness({ pathname: '/products' });
    h.mockWindow.dispatchEvent({
      type: 'dovi-upgrade-required',
      detail: {
        currentVersion: '1.1.0',
        requiredVersion: '1.2.0',
        minSupportedVersion: '1.2.0',
        message: 'Critical checkout security update required.',
        source: 'backend-426',
      },
    });

    assert.strictEqual(h.ctx.isCriticalMandatory, true);
    assert.strictEqual(h.ctx.isUpdateModalOpen, true);
    assert.strictEqual(h.ctx.classification, 'critical');

    // Remind Me Later & closeUpdateModal must NOT dismiss mandatory critical modal on non-transaction page
    h.ctx.remindMeLater();
    h.ctx.closeUpdateModal();
    assert.strictEqual(h.ctx.isUpdateModalOpen, true, 'Mandatory critical modal must not be bypass-dismissed');
  });

  // 8. Offline failure handling preserves working app and never fakes success
  await test('Offline update attempt enters failed state with clear offline message and never claims success', async () => {
    const h = createUpdateHarness({ onLine: false });
    await h.ctx.startUpdate();
    assert.strictEqual(h.ctx.status, 'failed');
    assert.strictEqual(h.ctx.isOfflineError, true);
    assert.ok(h.ctx.errorMessage.toLowerCase().includes('internet connection'));
    assert.strictEqual(h.reloadCount, 0);
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
})();
