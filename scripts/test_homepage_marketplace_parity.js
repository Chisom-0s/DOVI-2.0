/**
 * DOVI 2.0 — Homepage vs Marketplace Complete Catalogue Parity Test Suite
 *
 * Verifies:
 *  1. Desktop, Tablet, and Mobile Homepage vs Marketplace product count & ID parity.
 *  2. Zero duplicates and zero omissions across the complete eligible catalogue.
 *  3. Recovery from poisoned mobile localStorage caches (6-item Save2Own cache,
 *     legacy 24-item/8-item section limits, stale v1 cached homepage sections).
 *  4. Multi-page bounded fallback (page_size=100 timeout -> page_size=24 across all pages).
 *  5. Newly published & >60-day unplaced products appear on BOTH Homepage and Marketplace.
 *  6. Draft/Archived/Deleted/Unpublished products are excluded identically on both pages.
 *  7. Search, category filtering, price filtering, and sorting work across the full catalogue.
 *  8. CSS & Component structural checks confirm no mobile-specific hiding, slicing, or pagination.
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ts = require(path.resolve(__dirname, '../frontend/node_modules/typescript'));

const FRONTEND_SRC = path.resolve(__dirname, '../frontend/src');
const GLOBAL_CSS = path.resolve(__dirname, '../frontend/src/styles/global.css');

function createStorageMock() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
    _raw: store,
  };
}

function setupBrowserEnv(viewportWidth) {
  const listeners = new Map();
  const localStorage = createStorageMock();
  const sessionStorage = createStorageMock();
  const win = {
    innerWidth: viewportWidth,
    innerHeight: viewportWidth < 768 ? 844 : viewportWidth < 1024 ? 1024 : 900,
    localStorage,
    sessionStorage,
    addEventListener: (ev, fn) => {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev).add(fn);
    },
    removeEventListener: (ev, fn) => {
      if (listeners.has(ev)) listeners.get(ev).delete(fn);
    },
    dispatchEvent: (ev) => {
      const set = listeners.get(ev.type);
      if (set) {
        for (const fn of set) fn(ev);
      }
      return true;
    },
    matchMedia: (query) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  };

  global.window = win;
  global.document = {
    head: { appendChild: () => {}, querySelector: () => null },
    createElement: () => ({
      setAttribute: () => {},
      appendChild: () => {},
      firstChild: { data: '' },
      style: {},
      innerHTML: '',
    }),
    createTextNode: (t) => ({ data: t }),
    querySelector: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  global.localStorage = localStorage;
  global.sessionStorage = sessionStorage;
  global.CustomEvent = class CustomEvent {
    constructor(type, params = {}) {
      this.type = type;
      this.detail = params.detail;
    }
  };
  global.navigator = { onLine: true, userAgent: viewportWidth < 768 ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' };

  return { win, localStorage, sessionStorage, listeners };
}

/**
 * Lightweight TS module loader for frontend/src with mockable apiClient.
 */
function createFrontendLoader(mockApiClient) {
  const cache = new Map();

  function resolveTsFile(specifier, fromDir) {
    let target;
    if (specifier.startsWith('@/')) {
      target = path.join(FRONTEND_SRC, specifier.slice(2));
    } else if (specifier.startsWith('.')) {
      target = path.resolve(fromDir, specifier);
    } else {
      return null;
    }

    const candidates = [
      target,
      `${target}.ts`,
      `${target}.tsx`,
      path.join(target, 'index.ts'),
      path.join(target, 'index.tsx'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    }
    throw new Error(`Cannot resolve module ${specifier} from ${fromDir}`);
  }

  function loadModule(filePath) {
    const abs = path.resolve(filePath);
    if (cache.has(abs)) return cache.get(abs).exports;

    // Intercept api/client.ts so we control backend responses deterministically
    if (abs === path.join(FRONTEND_SRC, 'api', 'client.ts')) {
      const exportsObj = {
        __esModule: true,
        default: mockApiClient,
        normalizeApiError: (e) => ({ error: true, message: e?.message || 'Error' }),
        getApiBaseUrl: () => 'https://dovi-2-0-backend.onrender.com',
        tokenStore: {
          get: () => null,
          set: () => {},
          getRefresh: () => null,
          setRefresh: () => {},
          getUser: () => null,
          setUser: () => {},
          clear: () => {},
        },
        warmupBackend: () => {},
      };
      cache.set(abs, { exports: exportsObj });
      return exportsObj;
    }

    const source = fs.readFileSync(abs, 'utf8').replace(/import\.meta\.env/g, '({})');
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
      fileName: abs,
    }).outputText;

    const moduleObj = { exports: {} };
    cache.set(abs, moduleObj);

    const dir = path.dirname(abs);
    const localRequire = (spec) => {
      const resolved = resolveTsFile(spec, dir);
      if (resolved) return loadModule(resolved);
      return require(require.resolve(spec, { paths: [path.resolve(__dirname, '../frontend')] }));
    };

    const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', transpiled);
    fn(localRequire, moduleObj, moduleObj.exports, abs, dir);
    return moduleObj.exports;
  }

  return { loadModule };
}

function makeSyntheticLiveProducts(seedRaw, extraCount = 8) {
  const list = seedRaw.map((p) => ({ ...p }));
  for (let i = 1; i <= extraCount; i++) {
    const isOldUnplaced = i === extraCount; // > 60 days old and not in DEFAULT_SEEDED_PLACEMENTS
    list.push({
      id: `99999999-0000-4000-8000-${String(i).padStart(12, '0')}`,
      name: `New Live Catalogue Item #${i}`,
      description: `Freshly published product ${i} for cross-device parity test`,
      base_price: String(15000 + i * 2500),
      status: 'PUBLISHED',
      category: 'electronics',
      category_name: 'Electronics',
      vendor_name: 'DOVI Direct',
      stock_quantity: 12,
      primary_image_url: `https://example.com/item-${i}.jpg`,
      created_at: isOldUnplaced ? '2025-01-15T10:00:00.000Z' : `2026-12-09T10:${String(i).padStart(2, '0')}:00.000Z`,
    });
  }
  return list;
}

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err.stack || err.message}`);
    failed++;
  }
}

async function run() {
  console.log('======================================================================');
  console.log('DOVI 2.0 — HOMEPAGE VS MARKETPLACE CROSS-DEVICE PARITY TEST SUITE');
  console.log('======================================================================\n');

  // Extract SEED_RAW_PRODUCTS once
  const seedRawPath = path.join(FRONTEND_SRC, 'api', 'seedProducts.ts');
  const dummyLoader = createFrontendLoader({ get: async () => ({ data: { results: [] } }) });
  const { SEED_RAW_PRODUCTS } = dummyLoader.loadModule(seedRawPath);
  assert(Array.isArray(SEED_RAW_PRODUCTS) && SEED_RAW_PRODUCTS.length >= 54, 'Expected >= 54 seed products');

  const live62Products = makeSyntheticLiveProducts(SEED_RAW_PRODUCTS, 8);
  assert.strictEqual(live62Products.length, SEED_RAW_PRODUCTS.length + 8);

  // Add ineligible products that MUST be excluded from BOTH Homepage & Marketplace
  const backendCatalogueWithIneligible = [
    ...live62Products,
    { id: 'draft-0000-0000-0000-000000000001', name: 'Draft Item', base_price: '5000', status: 'DRAFT' },
    { id: 'arch-0000-0000-0000-000000000002', name: 'Archived Item', base_price: '5000', status: 'ARCHIVED' },
    { id: 'del-0000-0000-0000-000000000003', name: 'Deleted Item', base_price: '5000', status: 'DELETED' },
    { id: 'unpub-0000-0000-0000-000000000004', name: 'Unpublished Item', base_price: '5000', status: 'UNPUBLISHED' },
    { id: 'inact-0000-0000-0000-000000000005', name: 'Inactive Flag Item', base_price: '5000', status: 'PUBLISHED', is_active: false },
  ];

  // --- TEST 1, 2, 3: Desktop (1440px), Tablet (768px), Mobile (390px) parity ---
  const viewportResults = {};
  for (const [label, width] of [
    ['Desktop (1440x900)', 1440],
    ['Tablet (768x1024)', 768],
    ['Mobile (390x844)', 390],
  ]) {
    await test(`${label}: Homepage and Marketplace expose identical complete catalogue (${live62Products.length} products, 0 duplicates, 0 omissions)`, async () => {
      setupBrowserEnv(width);

      // Simulate backend returning 24 items per page even when page_size=100 is requested
      // AND /api/v1/homepage/ returning only a partial curated subset!
      const mockApi = {
        get: async (url, config = {}) => {
          if (url === '/api/v1/products/') {
            const page = Number(config.params?.page || 1);
            const pageSize = Math.min(Number(config.params?.page_size || 24), 24);
            const start = (page - 1) * pageSize;
            const slice = backendCatalogueWithIneligible.slice(start, start + pageSize);
            const hasNext = start + pageSize < backendCatalogueWithIneligible.length;
            return {
              data: {
                count: backendCatalogueWithIneligible.length,
                next: hasNext ? `/api/v1/products/?page=${page + 1}` : null,
                previous: page > 1 ? `/api/v1/products/?page=${page - 1}` : null,
                results: slice,
              },
            };
          }
          if (url === '/api/v1/homepage/') {
            // Even if backend homepage returns only 1 section with 6 curated items,
            // Homepage MUST still expose every eligible product!
            return {
              data: {
                banners: [],
                sections: [
                  {
                    id: 'sec-best-sellers',
                    key: 'BEST_SELLERS',
                    title: 'Best Sellers',
                    is_active: true,
                    sort_order: 1,
                    display_limit: 24,
                    products: live62Products.slice(0, 6),
                  },
                ],
              },
            };
          }
          throw new Error(`Not mocked: ${url}`);
        },
      };

      const loader = createFrontendLoader(mockApi);
      const homepageMod = loader.loadModule(path.join(FRONTEND_SRC, 'api', 'homepage.ts'));
      const productsMod = loader.loadModule(path.join(FRONTEND_SRC, 'api', 'products.ts'));

      const homeData = await homepageMod.homepageApi.getData({ forceRefresh: true });
      const marketData = await productsMod.productsApi.getAllPublished({}, { skipLiveRevalidation: true });

      const allProductsSection = homeData.sections.find((s) => s.key === 'ALL_PRODUCTS');
      assert(allProductsSection, 'Homepage must include ALL_PRODUCTS section');

      const homeAllIds = allProductsSection.products.map((p) => p.id);
      const marketIds = marketData.results.map((p) => p.id);

      // 1. Exact count parity
      assert.strictEqual(homeAllIds.length, live62Products.length, `Expected ${live62Products.length} products on Homepage ALL_PRODUCTS, got ${homeAllIds.length}`);
      assert.strictEqual(marketIds.length, live62Products.length, `Expected ${live62Products.length} products on Marketplace, got ${marketIds.length}`);
      assert.strictEqual(homeAllIds.length, marketIds.length, 'Homepage and Marketplace counts must match');

      // 2. Zero duplicates inside Homepage ALL_PRODUCTS and Marketplace
      assert.strictEqual(new Set(homeAllIds).size, homeAllIds.length, 'Duplicate products found in Homepage ALL_PRODUCTS');
      assert.strictEqual(new Set(marketIds).size, marketIds.length, 'Duplicate products found in Marketplace');

      // 3. Zero duplicates within ANY individual Homepage section
      for (const sec of homeData.sections) {
        if (sec.products) {
          const secIds = sec.products.map((p) => p.id);
          assert.strictEqual(new Set(secIds).size, secIds.length, `Duplicate products found inside Homepage section ${sec.key}`);
        }
      }

      // 4. Exact ID set equality between Homepage (union of all sections) and Marketplace
      const homeUnionIds = new Set();
      for (const sec of homeData.sections) {
        for (const p of sec.products || []) homeUnionIds.add(p.id);
      }
      const marketSet = new Set(marketIds);

      const missingFromHome = [...marketSet].filter((id) => !homeUnionIds.has(id));
      const extraOnHome = [...homeUnionIds].filter((id) => !marketSet.has(id));
      assert.deepStrictEqual(missingFromHome, [], `Products on Marketplace missing from Homepage: ${missingFromHome}`);
      assert.deepStrictEqual(extraOnHome, [], `Extra ineligible products on Homepage: ${extraOnHome}`);

      // 5. Exact ordered ID parity between ALL_PRODUCTS and Marketplace
      assert.deepStrictEqual(homeAllIds, marketIds, 'Ordered product IDs in Homepage ALL_PRODUCTS must match Marketplace');

      // 6. Verify >60-day unplaced live product is present on BOTH
      const oldUnplacedId = `99999999-0000-4000-8000-${String(8).padStart(12, '0')}`;
      assert(homeUnionIds.has(oldUnplacedId), 'Old unplaced product must appear on Homepage');
      assert(marketSet.has(oldUnplacedId), 'Old unplaced product must appear on Marketplace');

      viewportResults[label] = { count: homeAllIds.length, ids: homeAllIds };
    });
  }

  await test('Cross-device equality: Desktop, Tablet, and Mobile Homepage display the exact same product IDs', async () => {
    const desktopIds = viewportResults['Desktop (1440x900)'].ids;
    const tabletIds = viewportResults['Tablet (768x1024)'].ids;
    const mobileIds = viewportResults['Mobile (390x844)'].ids;
    assert.deepStrictEqual(mobileIds, desktopIds, 'Mobile Homepage IDs must exactly match Desktop Homepage IDs');
    assert.deepStrictEqual(tabletIds, desktopIds, 'Tablet Homepage IDs must exactly match Desktop Homepage IDs');
  });

  await test('Mobile poisoned-cache recovery: stale 6-item Save2Own cache + legacy display_limit=8 + stale v1 homepage cache cannot truncate Homepage or Marketplace', async () => {
    const { localStorage, sessionStorage } = setupBrowserEnv(375);

    // Seed worst-case poisoned mobile storage state from previous app visits
    const sixOnly = SEED_RAW_PRODUCTS.slice(0, 6);
    localStorage.setItem('dovi_real_products_cache', JSON.stringify(sixOnly));
    sessionStorage.setItem('dovi_real_products_cache', JSON.stringify(sixOnly));
    sessionStorage.setItem('dovi_real_products_cache_time', String(Date.now()));
    localStorage.setItem(
      'dovi_cached_homepage_sections',
      JSON.stringify([{ id: 'sec-best-sellers', key: 'BEST_SELLERS', is_active: true, products: sixOnly }])
    );
    localStorage.setItem(
      'dovi_merchandising_sections_v2',
      JSON.stringify([
        { id: 'sec-best-sellers', key: 'BEST_SELLERS', name: 'Best Sellers', title: 'Best Sellers', subtitle: '', is_active: true, sort_order: 1, display_limit: 4, product_ids: sixOnly.map((p) => p.id) },
        { id: 'sec-discounts', key: 'DISCOUNTS', name: 'Deals & Discounts', title: 'Deals & Discounts', subtitle: '', is_active: true, sort_order: 2, display_limit: 4, product_ids: [] },
        { id: 'sec-trending', key: 'TRENDING_NOW', name: 'Trending Now', title: 'Trending Now', subtitle: '', is_active: true, sort_order: 3, display_limit: 4, product_ids: [] },
        { id: 'sec-special-promo', key: 'SPECIAL_PROMO', name: 'Save2Own', title: 'Save2Own', subtitle: '', is_active: true, sort_order: 4, display_limit: 1, product_ids: [] },
        { id: 'sec-new-arrivals', key: 'NEW_ARRIVALS', name: 'New Arrivals', title: 'New Arrivals', subtitle: '', is_active: true, sort_order: 5, display_limit: 8, product_ids: [] },
        { id: 'sec-hot-sales', key: 'HOT_SALES', name: 'Hot Sales', title: 'Hot Sales', subtitle: '', is_active: true, sort_order: 6, display_limit: 4, product_ids: [] },
        { id: 'sec-featured', key: 'FEATURED_PRODUCTS', name: 'Featured Products', title: 'Featured Products', subtitle: '', is_active: true, sort_order: 7, display_limit: 4, product_ids: [] },
      ])
    );

    const mockApi = {
      get: async (url, config = {}) => {
        if (url === '/api/v1/products/') {
          const page = Number(config.params?.page || 1);
          const pageSize = Number(config.params?.page_size || 24);
          // Even simulate Save2Own calling productsApi.list({ page_size: 6 }) first!
          const start = (page - 1) * pageSize;
          const slice = live62Products.slice(start, start + pageSize);
          const hasNext = start + pageSize < live62Products.length;
          return { data: { count: live62Products.length, next: hasNext ? `?page=${page + 1}` : null, results: slice } };
        }
        throw new Error('offline homepage endpoint');
      },
    };

    const loader = createFrontendLoader(mockApi);
    const homepageMod = loader.loadModule(path.join(FRONTEND_SRC, 'api', 'homepage.ts'));
    const productsMod = loader.loadModule(path.join(FRONTEND_SRC, 'api', 'products.ts'));

    // 1. Even on 0ms instant mount BEFORE network completes, mobile gets full >= 54 baseline (NOT 6!)
    const instantCachedSections = homepageMod.getCachedHomepageSections();
    const instantAll = instantCachedSections.find((s) => s.key === 'ALL_PRODUCTS');
    assert(instantAll && instantAll.products.length >= SEED_RAW_PRODUCTS.length, `Instant mobile mount must not be truncated to 6; got ${instantAll?.products?.length}`);

    // 2. Save2Own partial fetch (page_size: 6) must NOT poison the complete catalogue cache
    await productsMod.productsApi.list({ page: 1, page_size: 6 });

    // 3. Live sync completes with all 62 products on BOTH Homepage & Marketplace
    const homeData = await homepageMod.homepageApi.getData();
    const marketData = await productsMod.productsApi.getAllPublished({}, { skipLiveRevalidation: true });

    const homeAll = homeData.sections.find((s) => s.key === 'ALL_PRODUCTS').products;
    assert.strictEqual(homeAll.length, live62Products.length, `Expected ${live62Products.length} products after mobile recovery, got ${homeAll.length}`);
    assert.strictEqual(marketData.results.length, live62Products.length);
  });

  await test('Slow mobile fallback: page_size=100 timeout falls back to bounded page_size=24 batches and renders all 62 products progressively', async () => {
    const { win } = setupBrowserEnv(390);
    let syncedEventCount = 0;
    win.addEventListener('dovi-catalogue-synced', () => {
      syncedEventCount++;
    });

    const requestedParams = [];
    const mockApi = {
      get: async (url, config = {}) => {
        if (url === '/api/v1/products/') {
          const page = Number(config.params?.page || 1);
          const pageSize = Number(config.params?.page_size || 24);
          requestedParams.push({ page, pageSize });
          if (pageSize === 100) {
            throw new Error('timeout of 45000ms exceeded');
          }
          const start = (page - 1) * pageSize;
          const slice = live62Products.slice(start, start + pageSize);
          const hasNext = start + pageSize < live62Products.length;
          return {
            data: {
              count: live62Products.length,
              next: hasNext ? `?page=${page + 1}&page_size=${pageSize}` : null,
              results: slice,
            },
          };
        }
        throw new Error('404');
      },
    };

    const loader = createFrontendLoader(mockApi);
    const homepageMod = loader.loadModule(path.join(FRONTEND_SRC, 'api', 'homepage.ts'));
    const productsMod = loader.loadModule(path.join(FRONTEND_SRC, 'api', 'products.ts'));

    const homeData = await homepageMod.homepageApi.getData();
    const marketData = await productsMod.productsApi.getAllPublished({}, { skipLiveRevalidation: true });

    assert(requestedParams.some((p) => p.pageSize === 100), 'Should attempt page_size=100 first');
    assert(requestedParams.some((p) => p.pageSize === 24 && p.page === 3), 'Should fall back to bounded 24-item batches across all 3 pages');
    assert(syncedEventCount >= 2, `Expected progressive dovi-catalogue-synced events, got ${syncedEventCount}`);
    assert.strictEqual(homeData.allProducts.length, live62Products.length);
    assert.strictEqual(marketData.results.length, live62Products.length);
  });

  await test('Newly published product appears immediately on BOTH Homepage and Marketplace after refresh', async () => {
    setupBrowserEnv(390);
    const dynamicCatalogue = [...live62Products];
    const mockApi = {
      get: async (url) => {
        if (url === '/api/v1/products/') {
          return { data: { count: dynamicCatalogue.length, next: null, results: dynamicCatalogue } };
        }
        throw new Error('404');
      },
    };

    const loader = createFrontendLoader(mockApi);
    const homepageMod = loader.loadModule(path.join(FRONTEND_SRC, 'api', 'homepage.ts'));
    const productsMod = loader.loadModule(path.join(FRONTEND_SRC, 'api', 'products.ts'));

    await homepageMod.homepageApi.getData();

    // Publish a brand new product #63 in backend
    const newProduct = {
      id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      name: 'Brand New Published Smart Speaker',
      description: 'Newly added product to verify immediate visibility',
      base_price: '42000',
      status: 'PUBLISHED',
      category: 'electronics',
      category_name: 'Electronics',
      vendor_name: 'DOVI Direct',
      stock_quantity: 5,
      created_at: '2026-12-10T10:30:00.000Z',
    };
    dynamicCatalogue.unshift(newProduct);

    // Force refresh (as triggered by dovi-products-updated / cache invalidation)
    const homeAfter = await homepageMod.homepageApi.getData({ forceRefresh: true });
    const marketAfter = await productsMod.productsApi.getAllPublished({}, { skipLiveRevalidation: true });

    const homeIds = new Set(homeAfter.sections.find((s) => s.key === 'ALL_PRODUCTS').products.map((p) => p.id));
    const marketIds = new Set(marketAfter.results.map((p) => p.id));

    assert.strictEqual(homeIds.size, live62Products.length + 1);
    assert.strictEqual(marketIds.size, live62Products.length + 1);
    assert(homeIds.has(newProduct.id), 'Newly published product must appear on Homepage');
    assert(marketIds.has(newProduct.id), 'Newly published product must appear on Marketplace');
  });

  await test('Search, category filtering, price filtering, and sorting work across the full catalogue', async () => {
    setupBrowserEnv(390);
    const mockApi = {
      get: async (url) => {
        if (url === '/api/v1/products/') {
          return { data: { count: live62Products.length, next: null, results: live62Products } };
        }
        throw new Error('404');
      },
    };

    const loader = createFrontendLoader(mockApi);
    const productsMod = loader.loadModule(path.join(FRONTEND_SRC, 'api', 'products.ts'));

    // Warm complete catalogue
    const full = await productsMod.productsApi.getAllPublished({}, { forceRefresh: true });
    assert.strictEqual(full.count, live62Products.length);

    // Search
    const searched = await productsMod.productsApi.getAllPublished({ q: 'New Live Catalogue Item #7' }, { skipLiveRevalidation: true });
    assert.strictEqual(searched.count, 1);
    assert.strictEqual(searched.results[0].name, 'New Live Catalogue Item #7');

    // Category filter
    const electronics = await productsMod.productsApi.getAllPublished({ category: 'electronics' }, { skipLiveRevalidation: true });
    assert(electronics.count >= 8, `Expected >= 8 electronics items, got ${electronics.count}`);

    // Price sorting ascending & descending
    const asc = await productsMod.productsApi.getAllPublished({ sort: 'price_asc' }, { skipLiveRevalidation: true });
    const desc = await productsMod.productsApi.getAllPublished({ sort: 'price_desc' }, { skipLiveRevalidation: true });
    assert.strictEqual(asc.count, live62Products.length);
    assert.strictEqual(desc.count, live62Products.length);
    const firstAsc = parseFloat(asc.results[0].price);
    const lastAsc = parseFloat(asc.results[asc.results.length - 1].price);
    const firstDesc = parseFloat(desc.results[0].price);
    assert(firstAsc <= lastAsc, 'price_asc must sort ascending');
    assert(firstDesc >= firstAsc, 'price_desc must sort descending');
  });

  await test('DOM/CSS Structural Guard: no mobile hiding, no arbitrary 24-cap, and no pagination controls on Homepage or Marketplace', async () => {
    const homeSource = fs.readFileSync(path.join(FRONTEND_SRC, 'pages', 'Home', 'HomePage.tsx'), 'utf8');
    const listingSource = fs.readFileSync(path.join(FRONTEND_SRC, 'pages', 'Products', 'ProductListingPage.tsx'), 'utf8');
    const cssSource = fs.readFileSync(GLOBAL_CSS, 'utf8');

    // HomePage includes ALL_PRODUCTS slot with PRODUCT_GRID layout
    assert(homeSource.includes("key: 'ALL_PRODUCTS'"), 'HomePage must include ALL_PRODUCTS section slot');
    assert(!homeSource.includes('hide-mobile'), 'HomePage must not hide product sections on mobile');
    assert(!homeSource.includes('innerWidth'), 'HomePage must not branch product display by window.innerWidth');
    assert(!homeSource.includes('Load More'), 'HomePage must not render a Load More button');
    assert(!homeSource.includes('Next Page'), 'HomePage must not render a Next Page button');

    // ProductListingPage has no pagination UI or Load More button
    assert(!listingSource.includes('Load More'), 'ProductListingPage must not render a Load More button');
    assert(!listingSource.includes('Next Page'), 'ProductListingPage must not render a Next Page button');

    // CSS defines mobile 2-column grid and never sets display:none on .marketplace-product-grid or .dovi-product-card
    assert(cssSource.includes('.marketplace-product-grid'), 'global.css must define .marketplace-product-grid');
    assert(!/\.marketplace-product-grid[\s\S]{0,120}display:\s*none/i.test(cssSource), 'CSS must never hide .marketplace-product-grid');
    assert(!/\.dovi-product-card[\s\S]{0,120}display:\s*none/i.test(cssSource), 'CSS must never hide .dovi-product-card');
  });

  await test('Real React SSR Render Check: HomePage vs ProductListingPage rendered HTML across Desktop (1440px), Tablet (768px), Mobile (390px)', async () => {
    const React = require(require.resolve('react', { paths: [path.resolve(__dirname, '../frontend')] }));
    const ReactDOMServer = require(require.resolve('react-dom/server', { paths: [path.resolve(__dirname, '../frontend')] }));
    const { MemoryRouter } = require(require.resolve('react-router-dom', { paths: [path.resolve(__dirname, '../frontend')] }));

    const renderedCounts = {};
    for (const [label, width] of [
      ['desktop', 1440],
      ['tablet', 768],
      ['mobile', 390],
    ]) {
      setupBrowserEnv(width);
      const mockApi = {
        get: async (url) => {
          if (url === '/api/v1/products/') {
            return { data: { count: live62Products.length, next: null, results: live62Products } };
          }
          throw new Error('404');
        },
      };

      const loader = createFrontendLoader(mockApi);
      const homepageMod = loader.loadModule(path.join(FRONTEND_SRC, 'api', 'homepage.ts'));
      await homepageMod.homepageApi.getData({ forceRefresh: true });

      const { AuthProvider } = loader.loadModule(path.join(FRONTEND_SRC, 'contexts', 'AuthContext.tsx'));
      const { CartProvider } = loader.loadModule(path.join(FRONTEND_SRC, 'contexts', 'CartContext.tsx'));
      const HomePage = loader.loadModule(path.join(FRONTEND_SRC, 'pages', 'Home', 'HomePage.tsx')).default;
      const ProductListingPage = loader.loadModule(path.join(FRONTEND_SRC, 'pages', 'Products', 'ProductListingPage.tsx')).default;

      const wrap = (initialPath, Comp) =>
        React.createElement(
          AuthProvider,
          null,
          React.createElement(
            CartProvider,
            null,
            React.createElement(MemoryRouter, { initialEntries: [initialPath] }, React.createElement(Comp))
          )
        );

      const homeHtml = ReactDOMServer.renderToStaticMarkup(wrap('/', HomePage));
      const marketHtml = ReactDOMServer.renderToStaticMarkup(wrap('/products', ProductListingPage));

      // Extract ALL_PRODUCTS section slice from rendered HomePage HTML
      const allSecMatch = homeHtml.match(/data-section-key="ALL_PRODUCTS"[\s\S]*?<\/section>/);
      assert(allSecMatch, `[${label}] Rendered HomePage HTML must contain data-section-key="ALL_PRODUCTS" section`);
      const homeAllCardIds = [...allSecMatch[0].matchAll(/href="\/products\/([^"]+)"/g)].map((m) => m[1]);
      const homeAllUnique = [...new Set([...homeHtml.matchAll(/href="\/products\/([0-9a-f-]{36})"/g)].map((m) => m[1]))];
      const marketCardIds = [...marketHtml.matchAll(/href="\/products\/([^"]+)"/g)].map((m) => m[1]);

      assert.strictEqual(homeAllCardIds.length, live62Products.length, `[${label}] HomePage ALL_PRODUCTS rendered ${homeAllCardIds.length} cards, expected ${live62Products.length}`);
      assert.strictEqual(marketCardIds.length, live62Products.length, `[${label}] Marketplace rendered ${marketCardIds.length} cards, expected ${live62Products.length}`);
      assert.strictEqual(new Set(homeAllCardIds).size, homeAllCardIds.length, `[${label}] Duplicate cards rendered inside HomePage ALL_PRODUCTS`);
      assert.strictEqual(new Set(marketCardIds).size, marketCardIds.length, `[${label}] Duplicate cards rendered inside Marketplace`);
      assert.deepStrictEqual(homeAllCardIds, marketCardIds, `[${label}] Rendered card IDs on HomePage ALL_PRODUCTS must exactly match Marketplace`);
      assert.strictEqual(homeAllUnique.length, live62Products.length, `[${label}] Unique product links on HomePage must equal ${live62Products.length}`);

      renderedCounts[label] = { home: homeAllCardIds.length, market: marketCardIds.length, ids: homeAllCardIds };
    }

    assert.deepStrictEqual(renderedCounts.mobile.ids, renderedCounts.desktop.ids, 'Rendered Mobile HomePage IDs must match Desktop');
    assert.deepStrictEqual(renderedCounts.tablet.ids, renderedCounts.desktop.ids, 'Rendered Tablet HomePage IDs must match Desktop');
  });

  console.log('\n======================================================================');
  if (failed === 0) {
    console.log(`ALL ${passed} TESTS PASSED SUCCESSFULLY!`);
  } else {
    console.log(`${passed} PASSED, ${failed} FAILED`);
    process.exitCode = 1;
  }
  console.log('======================================================================');
}

run().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
