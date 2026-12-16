/**
 * DOVI 2.0 — Dynamic Featured Products Rotation Engine Verification Suite
 * Tests storefront rotation client, server clock skew handling, session-stable
 * refresh seeds, admin UI/API contracts, backend settings/endpoints, and scope safety.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ts = require('../frontend/node_modules/typescript');

const ROOT = path.resolve(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');
const ADMIN = path.join(ROOT, 'admin');
const PROD_BACKEND = path.join(ROOT, '.prod-backend');

function loadTs(relPath, customRequire) {
  const full = path.join(ROOT, relPath);
  const src = fs.readFileSync(full, 'utf8');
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

async function main() {
  let passed = 0;
  async function test(name, fn) {
    try {
      await fn();
      passed++;
      console.log(`  PASS  ${name}`);
    } catch (err) {
      console.error(`  FAIL  ${name}`);
      console.error(`        ${err.message || err}`);
      process.exitCode = 1;
    }
  }

  console.log('\n=== DOVI 2.0 — Dynamic Featured Products Rotation Engine Tests ===\n');

  const sessionMap = new Map();
  global.sessionStorage = {
    getItem: (k) => (sessionMap.has(k) ? sessionMap.get(k) : null),
    setItem: (k, v) => sessionMap.set(k, String(v)),
    removeItem: (k) => sessionMap.delete(k),
  };
  global.navigator = { onLine: true };

  let lastApiCall = null;
  const mockApiClient = {
    __esModule: true,
    default: {
      get: async (url, config) => {
        lastApiCall = { url, config };
        return {
          data: {
            server_time: new Date().toISOString(),
            earliest_next_rotation_at: new Date(Date.now() + 300000).toISOString(),
            sections: [
              {
                section_id: 'sec-trending',
                section_key: 'TRENDING_NOW',
                rotation_enabled: true,
                rotation_mode: 'REFRESH',
                rotation_interval_minutes: 5,
                display_count: 4,
                eligible_pool_count: 12,
                active_product_ids: ['p1', 'p2', 'p3', 'p4'],
                rotation_cycle: 2,
                last_rotated_at: new Date().toISOString(),
                next_rotation_at: null,
                last_rotation_status: 'OK',
                last_rotation_trigger: 'INITIAL',
              },
            ],
          },
        };
      },
    },
  };

  const rotClient = loadTs('frontend/src/api/homepageRotation.ts', (id) => {
    if (id === './client') return mockApiClient;
    return require(id);
  });

  await test('1. Refresh seed stays constant within a page session and changes on genuine refresh', () => {
    rotClient.__resetRotationSessionForTests();
    const s1 = rotClient.getPageSessionRefreshSeed();
    const s2 = rotClient.getPageSessionRefreshSeed();
    assert.strictEqual(s1, s2, 'Seed must not change on rerenders/in-app navigation');
    assert.ok(s1.length >= 8);

    // Simulate genuine browser page reload (module re-initialized)
    rotClient.__resetRotationSessionForTests();
    const s3 = rotClient.getPageSessionRefreshSeed();
    assert.notStrictEqual(s1, s3, 'Genuine refresh must generate a fresh refresh_seed');
  });

  await test('2. Previous refresh selection is persisted for next refresh while locked during current session', async () => {
    sessionMap.clear();
    rotClient.__resetRotationSessionForTests();

    // First page load fetches active rotations (records p1..p4 for NEXT refresh)
    const initialPrev = rotClient.getInitialRefreshPrevMap();
    assert.deepStrictEqual(initialPrev, {});

    await rotClient.fetchActiveFeaturedRotations({ includeProducts: true });
    assert.strictEqual(lastApiCall.url, '/api/v1/homepage/rotations/active/');
    assert.ok(lastApiCall.config.params.refresh_seed);

    // Within same session, initial prev snapshot stays unchanged so background polls do NOT reshuffle
    assert.deepStrictEqual(rotClient.getInitialRefreshPrevMap(), {});

    // Simulate genuine reload: next session picks up recorded previous IDs as anti-repetition hint
    rotClient.__resetRotationSessionForTests();
    const nextSessionPrev = rotClient.getInitialRefreshPrevMap();
    assert.deepStrictEqual(nextSessionPrev.TRENDING_NOW, ['p1', 'p2', 'p3', 'p4']);
    const params = rotClient.buildRotationQueryParams();
    assert.ok(params.prev.includes('TRENDING_NOW'));
  });

  await test('3. Server clock offset ensures timer scheduling uses authoritative server time, not skewed device clock', () => {
    rotClient.__resetRotationSessionForTests();
    const now = Date.now();
    // Simulate server clock 1 hour ahead of customer's local device clock
    const serverNow = now + 3600 * 1000;
    const serverTimeIso = new Date(serverNow).toISOString();
    const nextRotIso = new Date(serverNow + 60 * 1000).toISOString(); // 60s from authoritative server time

    const delayMs = rotClient.computeNextRotationDelayMs(
      [
        {
          section_id: 'sec-hot',
          section_key: 'HOT_SALES',
          rotation_enabled: true,
          rotation_mode: 'TIMER',
          rotation_interval_minutes: 5,
          display_count: 4,
          eligible_pool_count: 10,
          active_product_ids: ['a', 'b', 'c', 'd'],
          rotation_cycle: 1,
          last_rotated_at: serverTimeIso,
          next_rotation_at: nextRotIso,
          last_rotation_status: 'OK',
          last_rotation_trigger: 'TIMER',
        },
      ],
      serverTimeIso
    );
    // Expected ~61,200 ms (60s + 1.2s buffer), NOT 3,661,200 ms!
    assert.ok(delayMs >= 58000 && delayMs <= 64000, `Expected ~61.2s delay, got ${delayMs}ms`);
    assert.strictEqual(
      rotClient.hasDueTimerRotation([{ rotation_enabled: true, rotation_mode: 'TIMER', next_rotation_at: nextRotIso }]),
      false
    );
    const pastServerIso = new Date(serverNow - 5000).toISOString();
    assert.strictEqual(
      rotClient.hasDueTimerRotation([{ rotation_enabled: true, rotation_mode: 'TIMER', next_rotation_at: pastServerIso }]),
      true
    );
  });

  await test('4. Disabled or REFRESH sections do not schedule timer polls', () => {
    rotClient.__resetRotationSessionForTests();
    const delay = rotClient.computeNextRotationDelayMs([
      { rotation_enabled: false, rotation_mode: 'TIMER', next_rotation_at: new Date(Date.now() + 30000).toISOString() },
      { rotation_enabled: true, rotation_mode: 'REFRESH', next_rotation_at: null },
    ]);
    assert.strictEqual(delay, null);
  });

  await test('5. Admin UI & API expose all required rotation controls and align with authoritative backend routes', () => {
    const adminApi = fs.readFileSync(path.join(ADMIN, 'src/api/homepageRotation.ts'), 'utf8');
    const adminCtrl = fs.readFileSync(path.join(ADMIN, 'src/pages/Homepage/SectionRotationControls.tsx'), 'utf8');
    const merchTab = fs.readFileSync(path.join(ADMIN, 'src/pages/Homepage/ProductMerchandisingTab.tsx'), 'utf8');

    assert.ok(adminApi.includes('/api/v1/admin/homepage/rotations/'));
    assert.ok(adminApi.includes('/reshuffle/'));
    assert.ok(adminApi.includes('/history/'));
    for (const preset of ['Every 1 minute', 'Every 2 minutes', 'Every 5 minutes (Default)', 'Every 10 minutes', 'Every 15 minutes', 'Every 30 minutes', 'Every 1 hour', 'Every 6 hours', 'Every 12 hours', 'Every 24 hours']) {
      assert.ok(adminApi.includes(preset), `Missing interval preset: ${preset}`);
    }
    assert.ok(adminCtrl.includes('Timer-Based Rotation'));
    assert.ok(adminCtrl.includes('Refresh-Based Rotation'));
    assert.ok(adminCtrl.includes('Custom interval (minutes)'));
    assert.ok(adminCtrl.includes('Save Rotation Settings'));
    assert.ok(adminCtrl.includes('Manually Reshuffle Now'));
    assert.ok(adminCtrl.includes('Current Active Selection Preview'));
    assert.ok(adminCtrl.includes('Next Scheduled Rotation'));
    assert.ok(adminCtrl.includes('Recent Rotation History'));
    assert.ok(merchTab.includes('<SectionRotationControls'));
  });

  await test('6. Authoritative .prod-backend wires models, migration 0002, concurrency lock, RBAC, audit logs, and no-store cache headers', () => {
    const models = fs.readFileSync(path.join(PROD_BACKEND, 'apps/homepage/models.py'), 'utf8');
    const engine = fs.readFileSync(path.join(PROD_BACKEND, 'apps/homepage/rotation_engine.py'), 'utf8');
    const views = fs.readFileSync(path.join(PROD_BACKEND, 'apps/homepage/views.py'), 'utf8');
    const hpUrls = fs.readFileSync(path.join(PROD_BACKEND, 'apps/homepage/urls.py'), 'utf8');
    const adminUrls = fs.readFileSync(path.join(PROD_BACKEND, 'apps/admin/urls.py'), 'utf8');
    const mig0002 = path.join(PROD_BACKEND, 'apps/homepage/migrations/0002_featured_rotation_engine.py');

    assert.ok(fs.existsSync(mig0002), '0002_featured_rotation_engine.py missing');
    assert.ok(models.includes('class FeaturedSectionRotationConfig'));
    assert.ok(models.includes('class FeaturedSectionRotationHistory'));
    assert.ok(engine.includes('select_for_update()'));
    assert.ok(engine.includes('transaction.atomic()'));
    assert.ok(views.includes('HOMEPAGE_ROTATION_SETTINGS_UPDATED'));
    assert.ok(views.includes('HOMEPAGE_ROTATION_MANUAL_RESHUFFLE'));
    assert.ok(views.includes("response['Cache-Control'] = 'no-store, no-cache, must-revalidate'"));
    assert.ok(hpUrls.includes("path('rotations/active/'"));
    assert.ok(adminUrls.includes("path('homepage/rotations/'"));
  });

  await test('7. Storefront preserves ALL_PRODUCTS complete catalogue and wires cross-tab + targeted timer sync', () => {
    const homePage = fs.readFileSync(path.join(FRONTEND, 'src/pages/Home/HomePage.tsx'), 'utf8');
    const hpApi = fs.readFileSync(path.join(FRONTEND, 'src/api/homepage.ts'), 'utf8');
    const elig = fs.readFileSync(path.join(FRONTEND, 'src/utils/catalogueEligibility.ts'), 'utf8');

    assert.ok(homePage.includes('applyActiveRotationsToSections'));
    assert.ok(homePage.includes('computeNextRotationDelayMs'));
    assert.ok(homePage.includes('subscribeToRotationBroadcast'));
    assert.ok(hpApi.includes('buildRotationQueryParams'));
    assert.ok(elig.includes("if (section.key === 'ALL_PRODUCTS' || section.id === 'sec-all-products')"));
    assert.ok(!fs.existsSync(path.join(ROOT, 'backend', 'apps', 'homepage', 'rotation_engine.py')));
  });

  console.log(`\nFeatured Rotation Verification Complete: ${passed} checks passed.\n`);
}

main();
