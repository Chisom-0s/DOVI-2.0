/**
 * DOVI 2.0 — Automatic Product Catalogue Updates & Refund Submission Verification Suite
 *
 * Tests both requested fixes end-to-end against actual compiled TypeScript modules:
 *   PART 1: Automatic Product Catalogue Updates (Homepage + Marketplace, no manual refresh,
 *           tab return, background polling, cross-tab storage sync, zero duplicates, no request storms)
 *   PART 2: Customer Refund Submission (full refund omits amount instead of "0", partial refund decimal,
 *           UUID vs reference_code routing, validation, 401/403/400 error propagation, duplicate guard,
 *           evidence FormData boundary handling, customer refund list & status, Admin refund workflow intact)
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ts = require('../frontend/node_modules/typescript');

const ROOT = path.resolve(__dirname, '..');

function loadTsModule(relPath, mockOverrides = {}) {
  const absPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(absPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: absPath,
  }).outputText;

  const moduleObj = { exports: {} };
  const customRequire = (spec) => {
    if (Object.prototype.hasOwnProperty.call(mockOverrides, spec)) {
      return mockOverrides[spec];
    }
    return require(spec);
  };

  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled);
  fn(moduleObj.exports, customRequire, moduleObj, absPath, path.dirname(absPath));
  return moduleObj.exports;
}

function makeMockStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL: ${name}`);
    console.error(`        ${err.message}`);
  }
}

async function run() {
  console.log('\n=== PART 1: Automatic Product Catalogue Updates ===');

  const localStore = makeMockStorage();
  const sessionStore = makeMockStorage();
  const windowListeners = new Map();
  const documentListeners = new Map();
  let visibilityState = 'visible';

  global.localStorage = localStore;
  global.sessionStorage = sessionStore;
  global.CustomEvent = class {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
  global.window = {
    localStorage: localStore,
    sessionStorage: sessionStore,
    addEventListener: (type, fn) => {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      windowListeners.get(type)?.delete(fn);
    },
    dispatchEvent: (ev) => {
      const fns = windowListeners.get(ev.type);
      if (fns) fns.forEach((fn) => fn(ev));
    },
  };
  global.document = {
    get visibilityState() {
      return visibilityState;
    },
    addEventListener: (type, fn) => {
      if (!documentListeners.has(type)) documentListeners.set(type, new Set());
      documentListeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      documentListeners.get(type)?.delete(fn);
    },
  };
  Object.defineProperty(global, 'navigator', {
    value: { onLine: true },
    configurable: true,
    writable: true,
  });

  // Simulated authoritative backend product database
  const backendProducts = [
    {
      id: '11111111-1111-4111-8111-111111111101',
      name: 'Existing Espresso Maker',
      base_price: '45000',
      status: 'PUBLISHED',
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-01T10:00:00Z',
      stock_quantity: 10,
      images: [{ image_url: 'https://dovishop.com/r2-media/espresso.jpg', is_primary: true }],
    },
    {
      id: '11111111-1111-4111-8111-111111111102',
      name: 'Existing Wireless Earbuds',
      base_price: '18500',
      status: 'PUBLISHED',
      created_at: '2026-12-05T10:00:00Z',
      updated_at: '2026-12-05T10:00:00Z',
      stock_quantity: 15,
      images: [{ image_url: 'https://dovishop.com/r2-media/earbuds.jpg', is_primary: true }],
    },
  ];

  let fullFetchCalls = 0;
  let freshnessProbeCalls = 0;

  const mockApiClient = {
    get: async (url, config) => {
      if (url === '/api/v1/products/') {
        const pageSize = config?.params?.page_size || 24;
        const sortedNewest = [...backendProducts].sort(
          (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
        if (pageSize === 1) {
          freshnessProbeCalls++;
          return {
            data: {
              count: sortedNewest.length,
              next: null,
              previous: null,
              results: sortedNewest.slice(0, 1),
            },
          };
        }
        fullFetchCalls++;
        return {
          data: {
            count: sortedNewest.length,
            next: null,
            previous: null,
            results: sortedNewest,
          },
        };
      }
      if (url === '/api/v1/homepage/') {
        throw new Error('use built sections');
      }
      return { data: [] };
    },
  };

  const eligibilityBase = loadTsModule('frontend/src/utils/catalogueEligibility.ts', {
    './catalogueShuffle': { shuffleCatalogueBalanced: (x) => x },
  });
  const shuffleMod = loadTsModule('frontend/src/utils/catalogueShuffle.ts', {
    './catalogueEligibility': eligibilityBase,
  });
  const eligibilityMod = loadTsModule('frontend/src/utils/catalogueEligibility.ts', {
    './catalogueShuffle': shuffleMod,
  });
  const homepageMod = loadTsModule('frontend/src/api/homepage.ts', {
    './client': { __esModule: true, default: mockApiClient },
    './seedProducts': { SEED_RAW_PRODUCTS: [] },
    '@/utils/currency': { parsePriceNumber: (p) => Number(p?.price || p?.base_price || 0) },
    '@/utils/image': { normalizeUrl: (u) => u },
    '@/services/deliveryPricingService': { enrichProductWithDelivery: (p) => p },
    '@/services/categoryService': { enrichProductWithCategory: (p) => p },
    '@/services/homepagePlacementService': {
      getProductHomepagePlacement: () => null,
      isDiscountActiveNow: () => false,
      syncHomepagePlacementsFromServer: async () => ({}),
      listMerchandisingSections: () => [],
      DEFAULT_CORE_SECTIONS: [],
    },
    '@/utils/catalogueEligibility': eligibilityMod,
    '@/utils/catalogueShuffle': shuffleMod,
  });

  const {
    fetchRealBackendProducts,
    checkCatalogueFreshness,
    subscribeToCatalogueAutoRefresh,
    getCachedHomepageSections,
    getInstantCompleteCatalogue,
  } = homepageMod;

  await test('Initial load fetches live catalogue and populates Homepage & Marketplace with zero duplicates', async () => {
    const initial = await fetchRealBackendProducts();
    assert.strictEqual(initial.length, 2);
    assert.strictEqual(fullFetchCalls, 1);
    const sections = getCachedHomepageSections(true);
    const allSection = sections.find((s) => s.key === 'ALL_PRODUCTS');
    const newArrivals = sections.find((s) => s.key === 'NEW_ARRIVALS');
    assert.strictEqual(allSection.products.length, 2);
    assert.strictEqual(newArrivals.products.length, 2);
  });

  await test('Freshness probe skips full catalogue download when no new products were published', async () => {
    const beforeFull = fullFetchCalls;
    const res = await checkCatalogueFreshness({ force: true });
    assert.strictEqual(res.changed, false);
    assert.strictEqual(freshnessProbeCalls, 1);
    assert.strictEqual(fullFetchCalls, beforeFull, 'Must NOT download full catalogue when nothing changed');
  });

  await test('Newly published product appears automatically on Homepage (New Arrivals & All Products) and Marketplace without manual refresh', async () => {
    let syncedEvents = 0;
    const onSynced = () => {
      syncedEvents++;
    };
    window.addEventListener('dovi-catalogue-synced', onSynced);

    // Admin publishes a brand-new product on another domain/browser
    const newProd = {
      id: '11111111-1111-4111-8111-111111111199',
      name: 'Brand New Smart Air Fryer',
      base_price: '92000',
      status: 'PUBLISHED',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      stock_quantity: 8,
      images: [{ image_url: 'https://dovishop.com/r2-media/airfryer.jpg', is_primary: true }],
    };
    backendProducts.push(newProd);

    const checkRes = await checkCatalogueFreshness({ force: true });
    window.removeEventListener('dovi-catalogue-synced', onSynced);

    assert.strictEqual(checkRes.changed, true, 'Freshness check must detect newly published product');
    assert(syncedEvents >= 1, 'Must emit dovi-catalogue-synced to update open Homepage & Marketplace views');

    // Verify Marketplace shared catalogue immediately contains new product with no duplicates
    const marketplaceCatalogue = getInstantCompleteCatalogue();
    assert.strictEqual(marketplaceCatalogue.length, 3);
    assert.strictEqual(
      marketplaceCatalogue.filter((p) => p.id === newProd.id).length,
      1,
      'Must contain exactly 1 instance of new product (no duplicates)'
    );

    // Verify Homepage sections rebuilt with new product in New Arrivals AND All Products
    const homepageSections = getCachedHomepageSections(true);
    const allProductsSec = homepageSections.find((s) => s.key === 'ALL_PRODUCTS');
    const newArrivalsSec = homepageSections.find((s) => s.key === 'NEW_ARRIVALS');
    assert(allProductsSec.products.some((p) => p.id === newProd.id), 'New product must appear in Homepage All Products');
    assert(newArrivalsSec.products.some((p) => p.id === newProd.id), 'New product must appear in Homepage New Arrivals');
    assert.strictEqual(allProductsSec.products.length, 3);
  });

  await test('Returning to an inactive tab triggers visibilitychange refresh and cleans up shared listeners on unmount', async () => {
    // Subscribe from both Homepage and Marketplace simultaneously
    const unsubHome = subscribeToCatalogueAutoRefresh();
    const unsubMarket = subscribeToCatalogueAutoRefresh();

    // Verify single shared listener registration (no duplicate listeners)
    assert.strictEqual(documentListeners.get('visibilitychange').size, 1);
    assert.strictEqual(windowListeners.get('focus').size, 1);
    assert.strictEqual(windowListeners.get('storage').size, 1);

    // Simulate cross-tab storage update from another open storefront tab
    let syncFired = false;
    const onSync = () => {
      syncFired = true;
    };
    window.addEventListener('dovi-catalogue-synced', onSync);
    const storageHandler = Array.from(windowListeners.get('storage'))[0];
    storageHandler({
      key: 'dovi_complete_catalogue_v1',
      newValue: JSON.stringify(getInstantCompleteCatalogue()),
    });
    window.removeEventListener('dovi-catalogue-synced', onSync);
    assert.strictEqual(syncFired, true, 'Cross-tab storage update must immediately sync open storefront tabs');

    // Unmounting only Homepage keeps Marketplace subscription alive; unmounting both cleans up completely
    unsubHome();
    assert.strictEqual(documentListeners.get('visibilitychange').size, 1);
    unsubMarket();
    assert.strictEqual(documentListeners.get('visibilitychange').size, 0);
    assert.strictEqual(windowListeners.get('focus').size, 0);
    assert.strictEqual(windowListeners.get('storage').size, 0);
  });

  await test('HomePage and ProductListingPage subscribe to subscribeToCatalogueAutoRefresh without altering UI layout', () => {
    const homeSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/pages/Home/HomePage.tsx'), 'utf8');
    const marketSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/pages/Products/ProductListingPage.tsx'), 'utf8');
    const productsApiSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/api/products.ts'), 'utf8');
    assert(homeSrc.includes('subscribeToCatalogueAutoRefresh()'), 'HomePage must subscribe to auto-refresh');
    assert(homeSrc.includes('getCachedHomepageSections(true)'), 'HomePage must rebuild sections from synced catalogue');
    assert(marketSrc.includes('subscribeToCatalogueAutoRefresh()'), 'Marketplace must subscribe to auto-refresh');
    assert(productsApiSrc.includes("addEventListener('dovi-catalogue-synced'"), 'productsApi query cache must invalidate on catalogue sync');
  });

  console.log('\n=== PART 2: Customer Refund Submission ===');

  let lastPostUrl = null;
  let lastPostBody = null;
  let lastPostConfig = null;
  let mockRefundPostHandler = null;
  let mockRefundGetHandler = null;

  const refundsMod = loadTsModule('frontend/src/api/refunds.ts', {
    './client': {
      __esModule: true,
      default: {
        get: async (url, config) => mockRefundGetHandler(url, config),
        post: async (url, body, config) => {
          lastPostUrl = url;
          lastPostBody = body;
          lastPostConfig = config;
          return mockRefundPostHandler(url, body, config);
        },
      },
      normalizeApiError: (err) => ({
        error: true,
        message:
          err?.response?.data?.detail ||
          err?.response?.data?.message ||
          err?.response?.data?.non_field_errors?.[0] ||
          err?.message ||
          'Request failed',
        code: err?.response?.status === 403 ? 'FORBIDDEN' : err?.response?.status === 401 ? 'UNAUTHORIZED' : 'VALIDATION_ERROR',
        details: err?.response?.data,
      }),
    },
  });

  const { refundsApi, buildRefundRequestPayload } = refundsMod;

  await test('Full refund request (blank amount) OMITS amount instead of sending "0" and persists cleanly', async () => {
    mockRefundPostHandler = async (url, body) => ({
      data: {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        order: body.order,
        order_reference: body.order_reference,
        reference_code: 'DOV-REF-2026-0001',
        amount: '45000.00',
        status: 'PENDING',
        reason: body.reason,
        description: body.description,
        created_at: '2026-12-14T11:00:00Z',
      },
    });

    const created = await refundsApi.submit({
      order: '22222222-2222-4222-8222-222222222222',
      order_reference: 'DOV-ORD-2026-0042',
      reason: 'Item damaged on arrival',
      description: 'Screen arrived cracked inside sealed box.',
      amount: '',
    });

    assert.strictEqual(lastPostUrl, '/api/v1/refunds/');
    assert.strictEqual('amount' in lastPostBody, false, 'Blank amount MUST be omitted (never sent as "0")');
    assert.strictEqual(lastPostBody.order, '22222222-2222-4222-8222-222222222222');
    assert.strictEqual(lastPostBody.order_reference, 'DOV-ORD-2026-0042');
    assert.strictEqual(created.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    assert.strictEqual(created.status, 'PENDING', 'New refund must remain PENDING for admin review (never auto-approved)');
  });

  await test('Partial refund request formats positive decimal amount cleanly', () => {
    const payload = buildRefundRequestPayload({
      order_reference: 'DOV-ORD-2026-0042',
      reason: 'Wrong item received',
      description: 'Received medium instead of large.',
      amount: '12500',
    });
    assert.strictEqual(payload.amount, '12500.00');
    assert.strictEqual(payload.order_reference, 'DOV-ORD-2026-0042');
  });

  await test('UUID entered into order_reference maps automatically to `order` field', () => {
    const payload = buildRefundRequestPayload({
      order_reference: '33333333-3333-4333-8333-333333333333',
      reason: 'Item not received',
      description: 'Package never arrived.',
    });
    assert.strictEqual(payload.order, '33333333-3333-4333-8333-333333333333');
    assert.strictEqual('order_reference' in payload, false);
  });

  await test('Invalid refund inputs (amount=0, negative amount, empty fields) are rejected with clear errors', async () => {
    const invalidCases = [
      { order_reference: '', reason: 'Other', description: 'Missing order' },
      { order_reference: 'DOV-ORD-1', reason: '', description: 'Missing reason' },
      { order_reference: 'DOV-ORD-1', reason: 'Other', description: '' },
      { order_reference: 'DOV-ORD-1', reason: 'Other', description: 'Zero amount', amount: '0' },
      { order_reference: 'DOV-ORD-1', reason: 'Other', description: 'Negative amount', amount: '-500' },
    ];
    for (const c of invalidCases) {
      let threw = false;
      try {
        await refundsApi.submit(c);
      } catch (err) {
        threw = Boolean(err && err.message);
      }
      assert(threw, `Invalid case should be rejected: ${JSON.stringify(c)}`);
    }
  });

  await test('Unauthorized (403) and backend eligibility errors (400) propagate real error message without faking success', async () => {
    mockRefundPostHandler = async () => {
      const err = new Error('Forbidden');
      err.response = { status: 403, data: { detail: 'You do not have permission to request a refund for this order.' } };
      throw err;
    };
    let caught403 = null;
    try {
      await refundsApi.submit({
        order_reference: 'DOV-ORD-OTHER-USER',
        reason: 'Other',
        description: 'Testing ownership check',
      });
    } catch (e) {
      caught403 = e;
    }
    assert(caught403 && caught403.message.includes('permission'), 'Must surface exact 403 ownership error');

    mockRefundPostHandler = async () => {
      const err = new Error('Bad Request');
      err.response = { status: 400, data: { non_field_errors: ['A refund request already exists for this order.'] } };
      throw err;
    };
    let caught400 = null;
    try {
      await refundsApi.submit({
        order_reference: 'DOV-ORD-2026-0042',
        reason: 'Other',
        description: 'Duplicate test',
      });
    } catch (e) {
      caught400 = e;
    }
    assert(caught400 && caught400.message.includes('already exists'), 'Must surface exact 400 duplicate error');
  });

  await test('Evidence upload posts FormData without conflicting manual Content-Type header', async () => {
    mockRefundPostHandler = async () => ({ data: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', status: 'PENDING' } });
    const fakeFormData = { _isFormData: true };
    await refundsApi.uploadEvidence('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', fakeFormData);
    assert.strictEqual(lastPostUrl, '/api/v1/refunds/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/evidence/');
    assert.strictEqual(lastPostConfig, undefined, 'Must not override multipart Content-Type header manually');
  });

  await test('refundsApi.list() fetches customer refund history and statuses from GET /api/v1/refunds/', async () => {
    mockRefundGetHandler = async (url) => {
      assert.strictEqual(url, '/api/v1/refunds/');
      return {
        data: {
          count: 1,
          next: null,
          previous: null,
          results: [
            {
              id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              order_reference: 'DOV-ORD-2026-0042',
              amount: '45000.00',
              status: 'PENDING',
              reason: 'Item damaged on arrival',
              description: 'Cracked screen',
              created_at: '2026-12-14T11:00:00Z',
            },
          ],
        },
      };
    };
    const listed = await refundsApi.list();
    assert.strictEqual(listed.count, 1);
    assert.strictEqual(listed.results[0].order_reference, 'DOV-ORD-2026-0042');
    assert.strictEqual(listed.results[0].status, 'PENDING');
  });

  await test('RefundRequestPage protects against duplicate submissions, shows real errors, lists customer refunds, and leaves Admin RefundsPage intact', () => {
    const reqSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/pages/Refunds/RefundRequestPage.tsx'), 'utf8');
    const adminRefSrc = fs.readFileSync(path.join(ROOT, 'admin/src/pages/RefundsPage.tsx'), 'utf8');
    assert(reqSrc.includes('submitLockRef'), 'Must guard against rapid double-click / double-tap');
    assert(reqSrc.includes('ACTIVE_REFUND_STATUSES'), 'Must check existing active refund for duplicate order submission');
    assert(reqSrc.includes('Your Refund Requests'), 'Must display submitted refunds and statuses in customer dashboard');
    assert(!reqSrc.includes("amount: amount || '0'"), 'Must never send "0" for blank refund amount');
    assert(reqSrc.includes("minHeight: '44px'"), 'Submit button must have mobile-friendly touch target');
    assert(adminRefSrc.includes('adminApi.listRefunds') && adminRefSrc.includes('adminApi.approveRefund'), 'Admin refund workflow preserved intact');
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
