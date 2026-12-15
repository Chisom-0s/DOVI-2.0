/**
 * Stage B Verification Suite — Release Management, Policy Merging, Privacy-Safe Telemetry,
 * Admin-Backend Contract Alignment, and CORS/426 Configuration Verification.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ts = require('./../frontend/node_modules/typescript');

const ROOT = path.resolve(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');
const ADMIN = path.join(ROOT, 'admin');
const PROD_BACKEND = path.join(ROOT, '.prod-backend');

function loadTsModule(relPath, customRequire) {
  const fullPath = path.join(ROOT, relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts
    .transpileModule(src, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    })
    .outputText.replace(/import\.meta/g, '({ env: {} })');

  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', transpiled);
  fn(customRequire || require, mod, mod.exports);
  return mod.exports;
}

async function runTests() {
  let passed = 0;
  async function test(name, fn) {
    try {
      await fn();
      passed += 1;
      console.log(`  [PASS] ${name}`);
    } catch (err) {
      console.error(`  [FAIL] ${name}`);
      console.error(err);
      process.exitCode = 1;
    }
  }

  console.log('\n=== DOVI 2.0 Stage B Release Management & Telemetry Verification ===\n');

  // Mock browser globals for storefront module evaluation
  const storageMap = new Map();
  global.localStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
  };
  global.window = {
    location: { origin: 'https://dovishop.com', pathname: '/' },
    matchMedia: () => ({ matches: false }),
    navigator: {},
    dispatchEvent: () => true,
  };
  global.navigator = { onLine: true, userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/125.0.0.0 Mobile Safari/537.36', maxTouchPoints: 5 };

  const appVersionMod = loadTsModule('frontend/src/utils/appVersion.ts');
  const mockClientMod = {
    getApiBaseUrl: () => 'https://dovi-2-0-backend.onrender.com',
    tokenStore: { get: () => null },
  };
  const releasesMod = loadTsModule('frontend/src/api/releases.ts', (id) => {
    if (id === '@/utils/appVersion') return appVersionMod;
    if (id === '@/api/client') return mockClientMod;
    return require(id);
  });

  await test('1. Anonymous install_id persists across calls and contains no PII', () => {
    releasesMod.__resetCheckInThrottleForTests();
    storageMap.clear();
    const id1 = releasesMod.getOrCreateInstallId();
    const id2 = releasesMod.getOrCreateInstallId();
    assert.strictEqual(id1, id2);
    assert.ok(id1.length >= 8 && id1.length <= 64, `Unexpected install_id length: ${id1.length}`);
    assert.strictEqual(storageMap.get(releasesMod.INSTALL_ID_STORAGE_KEY), id1);
    assert.ok(!id1.includes('@'), 'install_id must never contain email/PII');
  });

  await test('2. Device & browser telemetry categorisation maps Android/iOS/Desktop/In-App/Standalone accurately', () => {
    const androidChrome = releasesMod.detectTelemetryDeviceMeta(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
      5,
      false
    );
    assert.deepStrictEqual(androidChrome, {
      install_status: 'BROWSER',
      platform_category: 'ANDROID',
      browser_category: 'CHROME',
    });

    const iosSafariStandalone = releasesMod.detectTelemetryDeviceMeta(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
      5,
      true
    );
    assert.deepStrictEqual(iosSafariStandalone, {
      install_status: 'STANDALONE',
      platform_category: 'IOS',
      browser_category: 'SAFARI',
    });

    const whatsappInApp = releasesMod.detectTelemetryDeviceMeta(
      'Mozilla/5.0 (Linux; Android 13; SM-A546B) AppleWebKit/537.36 WhatsApp/2.24.10',
      5,
      false
    );
    assert.strictEqual(whatsappInApp.browser_category, 'IN_APP');

    const samsung = releasesMod.detectTelemetryDeviceMeta(
      'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 SamsungBrowser/24.0 Chrome/117.0.0.0 Mobile Safari/537.36',
      5,
      false
    );
    assert.strictEqual(samsung.browser_category, 'SAMSUNG');

    const desktopEdge = releasesMod.detectTelemetryDeviceMeta(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36 Edg/125.0.0.0',
      0,
      false
    );
    assert.deepStrictEqual(desktopEdge, {
      install_status: 'BROWSER',
      platform_category: 'DESKTOP',
      browser_category: 'EDGE',
    });
  });

  await test('3. Privacy-conscious check-in payload contains strictly allowed minimal fields (zero PII/tokens/payments)', () => {
    const payload = releasesMod.buildAppCheckInPayload({
      event: 'UPDATE_COMPLETED',
      installStatus: 'STANDALONE',
      errorCode: '',
    });
    const keys = Object.keys(payload).sort();
    assert.deepStrictEqual(keys, [
      'app_version',
      'browser_category',
      'build_id',
      'error_code',
      'event',
      'install_id',
      'install_status',
      'platform_category',
    ]);
    assert.strictEqual(payload.event, 'UPDATE_COMPLETED');
    assert.strictEqual(payload.install_status, 'STANDALONE');
    assert.strictEqual(payload.app_version, '1.1.0');
  });

  await test('4. mergeManifestWithReleasePolicy handles Normal, Important, and Mandatory Critical policies accurately', () => {
    const baseManifest = { version: '1.2.0', buildId: 'build-120', builtAt: '2026-12-15T19:00:00Z' };

    // (a) No published backend release
    const noPolicy = releasesMod.mergeManifestWithReleasePolicy(
      baseManifest,
      {
        has_published_release: false,
        latest_version: null,
        release_id: null,
        release_type: 'NORMAL',
        release_notes: '',
        min_supported_version: null,
        is_mandatory: false,
        notification_status: 'PENDING',
        published_at: null,
        has_mandatory_critical: false,
      },
      '1.1.0'
    );
    assert.strictEqual(noPolicy.isPolicyMandatoryCritical, false);
    assert.strictEqual(noPolicy.hasPolicyNewerVersion, false);
    assert.strictEqual(noPolicy.mergedManifest.version, '1.2.0');

    // (b) Published IMPORTANT release
    const imp = releasesMod.mergeManifestWithReleasePolicy(
      baseManifest,
      {
        has_published_release: true,
        latest_version: '1.2.0',
        release_id: 'build-120',
        release_type: 'IMPORTANT',
        release_notes: 'Faster checkout and bug fixes',
        min_supported_version: null,
        is_mandatory: false,
        notification_status: 'PUBLISHED',
        published_at: '2026-12-15T19:10:00Z',
        has_mandatory_critical: false,
      },
      '1.1.0'
    );
    assert.strictEqual(imp.hasPolicyNewerVersion, true);
    assert.strictEqual(imp.isPolicyMandatoryCritical, false);
    assert.strictEqual(imp.mergedManifest.releaseType, 'important');
    assert.strictEqual(imp.mergedManifest.releaseNotes, 'Faster checkout and bug fixes');

    // (c) Published CRITICAL mandatory release blocking v1.1.0 when min is v1.2.0
    const crit = releasesMod.mergeManifestWithReleasePolicy(
      baseManifest,
      {
        has_published_release: true,
        latest_version: '1.2.0',
        release_id: 'build-120',
        release_type: 'CRITICAL',
        release_notes: 'Mandatory security & payment patch',
        min_supported_version: '1.2.0',
        is_mandatory: true,
        notification_status: 'PUBLISHED',
        published_at: '2026-12-15T19:15:00Z',
        has_mandatory_critical: true,
      },
      '1.1.0'
    );
    assert.strictEqual(crit.isPolicyMandatoryCritical, true);
    assert.strictEqual(crit.mergedManifest.releaseType, 'critical');
    assert.strictEqual(crit.policyCriticalDetail.minSupportedVersion, '1.2.0');
    assert.strictEqual(crit.policyCriticalDetail.source, 'policy');

    // (d) Same CRITICAL mandatory release does NOT block a device already on v1.2.0
    const compliant = releasesMod.mergeManifestWithReleasePolicy(
      baseManifest,
      {
        has_published_release: true,
        latest_version: '1.2.0',
        release_id: 'build-120',
        release_type: 'CRITICAL',
        release_notes: 'Mandatory security & payment patch',
        min_supported_version: '1.2.0',
        is_mandatory: true,
        notification_status: 'PUBLISHED',
        published_at: '2026-12-15T19:15:00Z',
        has_mandatory_critical: true,
      },
      '1.2.0'
    );
    assert.strictEqual(compliant.isPolicyMandatoryCritical, false);
    assert.strictEqual(compliant.policyCriticalDetail, null);
  });

  await test('5. fetchActiveReleasePolicy & sendAppCheckIn degrade gracefully on 404/network failure', async () => {
    const prevFetch = global.fetch;
    try {
      global.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
      const res404 = await releasesMod.fetchActiveReleasePolicy(1000);
      assert.strictEqual(res404, null);

      const checkin404 = await releasesMod.sendAppCheckIn({ event: 'CHECK_IN', force: true });
      assert.strictEqual(checkin404, false);

      global.fetch = async () => {
        throw new Error('Network offline');
      };
      const resErr = await releasesMod.fetchActiveReleasePolicy(1000);
      assert.strictEqual(resErr, null);

      const checkinErr = await releasesMod.sendAppCheckIn({ event: 'UPDATE_FAILED', errorCode: 'NET', force: true });
      assert.strictEqual(checkinErr, false);
    } finally {
      global.fetch = prevFetch;
    }
  });

  await test('6. Storefront AppUpdateContext & PWAInstallContext wire live release policy + lifecycle telemetry', () => {
    const appUpdateSrc = fs.readFileSync(path.join(FRONTEND, 'src/contexts/AppUpdateContext.tsx'), 'utf8');
    assert.ok(appUpdateSrc.includes('fetchActiveReleasePolicy'));
    assert.ok(appUpdateSrc.includes('mergeManifestWithReleasePolicy'));
    assert.ok(appUpdateSrc.includes("event: 'UPDATE_DETECTED'"));
    assert.ok(appUpdateSrc.includes("event: 'UPDATE_STARTED'"));
    assert.ok(appUpdateSrc.includes("event: 'UPDATE_COMPLETED'"));
    assert.ok(appUpdateSrc.includes("event: 'UPDATE_FAILED'"));
    assert.ok(appUpdateSrc.includes("event: 'CHECK_IN'"));

    const pwaSrc = fs.readFileSync(path.join(FRONTEND, 'src/contexts/PWAInstallContext.tsx'), 'utf8');
    assert.ok(pwaSrc.includes("event: 'INSTALL_COMPLETED'"));
  });

  await test('7. Admin AppUpdatesPage & API routes align with authoritative .prod-backend endpoints (zero mock data)', () => {
    const adminApiSrc = fs.readFileSync(path.join(ADMIN, 'src/api/releases.ts'), 'utf8');
    const adminPageSrc = fs.readFileSync(path.join(ADMIN, 'src/pages/AppUpdatesPage.tsx'), 'utf8');
    const adminAppSrc = fs.readFileSync(path.join(ADMIN, 'src/App.tsx'), 'utf8');
    const adminLayoutSrc = fs.readFileSync(path.join(ADMIN, 'src/components/layout/AdminLayout.tsx'), 'utf8');

    assert.ok(adminApiSrc.includes('/api/v1/admin/app-releases/'));
    assert.ok(adminApiSrc.includes('/verify-build/'));
    assert.ok(adminApiSrc.includes('/publish/'));
    assert.ok(adminApiSrc.includes('/archive/'));
    assert.ok(adminApiSrc.includes('/adoption/'));
    assert.ok(adminPageSrc.includes('confirm_critical'));
    assert.ok(adminPageSrc.includes('Confirm & Publish Critical Update'));
    assert.ok(!/MOCK_RELEASES|FAKE_ADOPTION|dummyData/i.test(adminPageSrc));
    assert.ok(adminAppSrc.includes('path="app-updates"'));
    assert.ok(adminLayoutSrc.includes("path: '/app-updates'"));
  });

  await test('8. Authoritative .prod-backend settings, URLs, CORS headers, RBAC & audit logging are properly wired', () => {
    const baseSettings = fs.readFileSync(path.join(PROD_BACKEND, 'config/settings/base.py'), 'utf8');
    const rootUrls = fs.readFileSync(path.join(PROD_BACKEND, 'config/urls.py'), 'utf8');
    const adminUrls = fs.readFileSync(path.join(PROD_BACKEND, 'apps/admin/urls.py'), 'utf8');
    const viewsSrc = fs.readFileSync(path.join(PROD_BACKEND, 'apps/releases/views.py'), 'utf8');

    assert.ok(baseSettings.includes("'apps.releases'"), 'apps.releases missing from LOCAL_APPS');
    assert.ok(baseSettings.includes('apps.releases.middleware.MinimumAppVersionMiddleware'));
    assert.ok(baseSettings.includes("'x-dovi-app-version'"));
    assert.ok(baseSettings.includes("'x-dovi-build-id'"));
    assert.ok(baseSettings.includes("'X-Dovi-Min-Version'"));
    assert.ok(rootUrls.includes("path('releases/', include('apps.releases.urls'))"));
    assert.ok(adminUrls.includes("path('app-releases/', include('apps.releases.urls_admin'))"));
    assert.ok(viewsSrc.includes('permission_classes = (IsAdmin,)'));
    assert.ok(viewsSrc.includes("action='APP_RELEASE_PUBLISHED'"));
    assert.ok(viewsSrc.includes('BUILD_NOT_DEPLOYED'));
    assert.ok(viewsSrc.includes('CRITICAL_CONFIRMATION_REQUIRED'));
  });

  await test('9. Incomplete local backend/ directory was NOT touched by Stage B', () => {
    const localBackendReleases = path.join(ROOT, 'backend', 'apps', 'releases');
    assert.strictEqual(fs.existsSync(localBackendReleases), false, 'Local incomplete backend/ must remain untouched');
  });

  console.log(`\nStage B Verification Complete: ${passed} checks passed.\n`);
}

runTests();
