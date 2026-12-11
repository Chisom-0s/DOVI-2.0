/**
 * DOVI 2.0 — Product Sharing Metadata & Admin Product Overview Verification Suite
 *
 * Tests all 7 required verification scenarios:
 *  1. Sharing different products produces their respective product images (in initial HTML).
 *  2. Product titles, cleaned descriptions, canonical URLs, and DOVI branding are correct.
 *  3. Homepage HTML still uses the DOVI branding and logo (not overridden by product metadata).
 *  4. Products without images (or only data:/blob: placeholders) fall back cleanly to DOVI logo.
 *  5. Private R2 / presigned URLs / storage keys rewrite to publicly accessible HTTPS URLs.
 *  6. Admin Total Products matches authoritative database count across multi-page datasets with deduplication.
 *  7. Product counts accurately reflect Published / Draft / Inactive-Unpublished changes and API error states.
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { pathToFileURL } = require('url');
const ts = require(path.resolve(__dirname, '../admin/node_modules/typescript'));

const ROOT = path.resolve(__dirname, '..');
const FRONTEND_DIR = path.join(ROOT, 'frontend');
const ADMIN_SRC = path.join(ROOT, 'admin', 'src');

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

function loadAdminTsModule(relPath) {
  const abs = path.join(ADMIN_SRC, relPath);
  const source = fs.readFileSync(abs, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: abs,
  }).outputText;

  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', transpiled);
  fn(require, mod, mod.exports);
  return mod.exports;
}

function extractMeta(html, attr, key) {
  const regex = new RegExp(`<meta\\s+${attr}=["']${key}["']\\s+content=["']([^"']*)["']`, 'i');
  const m = html.match(regex);
  return m ? m[1] : null;
}

function extractCanonical(html) {
  const m = html.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']*)["']/i);
  return m ? m[1] : null;
}

function extractTitle(html) {
  const m = html.match(/<title>([\s\S]*?)<\/title>/i);
  return m ? m[1] : null;
}

async function run() {
  console.log('========================================================================');
  console.log('DOVI 2.0 — PRODUCT SHARING PREVIEWS & ADMIN PRODUCT OVERVIEW TEST SUITE');
  console.log('========================================================================\n');

  const metaHelper = await import(pathToFileURL(path.join(FRONTEND_DIR, 'api', '_productMetaHelper.js')).href);
  const productPageHandler = await import(pathToFileURL(path.join(FRONTEND_DIR, 'api', 'product-page.js')).href);
  const baseHtml = fs.readFileSync(path.join(FRONTEND_DIR, 'index.html'), 'utf8');

  console.log('--- PART 1: Server-Side Product Sharing Previews (Initial HTML) ---');

  await test('Scenario 1 & 2: Sharing two different products produces their respective product images, titles, cleaned descriptions, and canonical URLs', async () => {
    const prodA = {
      id: '11111111-2222-4333-8444-555555555555',
      name: 'Astronaut Galaxy Light Projector',
      description: 'Projects vivid nebula stars across your ceiling. <!-- DOVI_CATEGORY: {"main":"electronics"} --> <!-- DOVI_DELIVERY: {"weight":1.2} -->',
      base_price: '28500.00',
      status: 'PUBLISHED',
      primary_image_url: 'https://pub-bea1ef75b06a40ca80bc2e2ce5c71fef.r2.dev/product-images/astronaut-projector.jpg',
      images: [
        {
          id: 'img-a1',
          image_url: 'https://pub-bea1ef75b06a40ca80bc2e2ce5c71fef.r2.dev/product-images/astronaut-projector-full.jpg',
          thumbnail_url: 'https://pub-bea1ef75b06a40ca80bc2e2ce5c71fef.r2.dev/product-images/astronaut-projector-thumb.jpg',
          is_primary: true,
        },
      ],
    };

    const prodB = {
      id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      name: 'Oraimo 20000mAh Fast Power Bank',
      description: 'High-capacity dual-USB power bank with LED display & fast charge.',
      base_price: '19500.00',
      status: 'PUBLISHED',
      primary_image_url: 'https://account123.r2.cloudflarestorage.com/dovi-media/product-images/oraimo-pb.webp?X-Amz-Signature=expired123',
      images: [],
    };

    const mockFetch = async (url) => {
      if (url.includes(prodA.id)) {
        return { ok: true, json: async () => prodA };
      }
      if (url.includes(prodB.id)) {
        return { ok: true, json: async () => prodB };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const resA = await productPageHandler.renderProductPageHtml(
      { productId: prodA.id, siteOrigin: 'https://dovishop.com', baseHtml },
      { fetchImpl: mockFetch }
    );
    const resB = await productPageHandler.renderProductPageHtml(
      { productId: prodB.id, siteOrigin: 'https://dovishop.com', baseHtml },
      { fetchImpl: mockFetch }
    );

    assert.strictEqual(resA.found, true);
    assert.strictEqual(resB.found, true);

    // Product A checks (full resolution primary image preferred, rewritten to HTTPS /r2-media)
    assert.strictEqual(extractMeta(resA.html, 'property', 'og:image'), 'https://dovishop.com/r2-media/product-images/astronaut-projector-full.jpg');
    assert.strictEqual(extractMeta(resA.html, 'name', 'twitter:image'), 'https://dovishop.com/r2-media/product-images/astronaut-projector-full.jpg');
    assert.strictEqual(extractMeta(resA.html, 'property', 'og:title'), 'Astronaut Galaxy Light Projector | Dovi');
    assert.strictEqual(extractTitle(resA.html), 'Astronaut Galaxy Light Projector | Dovi');
    assert.strictEqual(extractMeta(resA.html, 'property', 'og:site_name'), 'Dovi');
    assert.strictEqual(extractMeta(resA.html, 'property', 'og:type'), 'product');
    assert.strictEqual(extractMeta(resA.html, 'property', 'og:url'), `https://dovishop.com/products/${prodA.id}`);
    assert.strictEqual(extractCanonical(resA.html), `https://dovishop.com/products/${prodA.id}`);
    assert(!extractMeta(resA.html, 'property', 'og:description').includes('DOVI_CATEGORY'), 'Internal metadata comments must be stripped from og:description');
    assert(extractMeta(resA.html, 'property', 'og:description').includes('Projects vivid nebula stars'));

    // Product B checks (private R2 endpoint + presigned signature stripped & converted to public HTTPS proxy)
    assert.strictEqual(extractMeta(resB.html, 'property', 'og:image'), 'https://dovishop.com/r2-media/product-images/oraimo-pb.webp');
    assert.strictEqual(extractMeta(resB.html, 'name', 'twitter:image'), 'https://dovishop.com/r2-media/product-images/oraimo-pb.webp');
    assert.strictEqual(extractMeta(resB.html, 'property', 'og:title'), 'Oraimo 20000mAh Fast Power Bank | Dovi');
    assert.strictEqual(extractMeta(resB.html, 'property', 'og:url'), `https://dovishop.com/products/${prodB.id}`);

    // Product A and Product B images must be distinct and neither should be logo.jpg
    assert.notStrictEqual(extractMeta(resA.html, 'property', 'og:image'), extractMeta(resB.html, 'property', 'og:image'));
    assert(!extractMeta(resA.html, 'property', 'og:image').endsWith('/logo.jpg'));
    assert(!extractMeta(resB.html, 'property', 'og:image').endsWith('/logo.jpg'));
  });

  await test('Scenario 3: Homepage index.html preserves DOVI logo and homepage branding untouched', async () => {
    assert.strictEqual(extractMeta(baseHtml, 'property', 'og:image'), 'https://dovishop.com/logo.jpg');
    assert.strictEqual(extractMeta(baseHtml, 'name', 'twitter:image'), 'https://dovishop.com/logo.jpg');
    assert.strictEqual(extractMeta(baseHtml, 'property', 'og:url'), 'https://dovishop.com/');
    assert.strictEqual(extractMeta(baseHtml, 'property', 'og:site_name'), 'Dovi');
    assert.strictEqual(extractCanonical(baseHtml), 'https://dovishop.com/');
  });

  await test('Scenario 4: Product genuinely without usable image (null or data: SVG placeholder) falls back safely to DOVI logo', async () => {
    const noImgProduct = {
      id: '22222222-3333-4444-8555-666666666666',
      name: 'Minimalist Ceramic Mug',
      description: '',
      base_price: '4500',
      status: 'PUBLISHED',
      primary_image_url: 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E',
      images: [],
    };

    const res = await productPageHandler.renderProductPageHtml(
      { productId: noImgProduct.id, siteOrigin: 'https://dovishop.com', baseHtml },
      { fetchImpl: async () => ({ ok: true, json: async () => noImgProduct }) }
    );

    assert.strictEqual(res.found, true);
    assert.strictEqual(res.meta.usedFallbackImage, true);
    assert.strictEqual(extractMeta(res.html, 'property', 'og:image'), 'https://dovishop.com/logo.jpg');
    assert.strictEqual(extractMeta(res.html, 'name', 'twitter:image'), 'https://dovishop.com/logo.jpg');
    assert.strictEqual(extractMeta(res.html, 'property', 'og:title'), 'Minimalist Ceramic Mug | Dovi');
    assert(extractMeta(res.html, 'property', 'og:description').includes('Minimalist Ceramic Mug'));
  });

  await test('Vercel routing & cold-start resilience: vercel.json routes /products/:id to /api/product-page and preserves / and /r2-media/*', async () => {
    const vercelCfg = JSON.parse(fs.readFileSync(path.join(FRONTEND_DIR, 'vercel.json'), 'utf8'));
    const rewrites = vercelCfg.rewrites || [];
    const r2Idx = rewrites.findIndex((r) => r.source === '/r2-media/:path*');
    const prodIdx = rewrites.findIndex((r) => r.source === '/products/:id');
    const spaIdx = rewrites.findIndex((r) => r.source === '/(.*)');

    assert(r2Idx >= 0, 'Must preserve /r2-media/:path* proxy rewrite');
    assert(prodIdx > r2Idx && prodIdx < spaIdx, '/products/:id rewrite must appear after /r2-media/* and before catch-all /(.*)');
    assert.strictEqual(rewrites[prodIdx].destination, '/api/product-page?id=:id');

    // Cold-start fallback test: if live Render times out, known product with image still gets its full-res product image
    const fallbackRes = await productPageHandler.renderProductPageHtml(
      { productId: '7eef659c-893b-4863-ba97-bba1c43edfe2', siteOrigin: 'https://dovishop.com', baseHtml },
      { fetchImpl: async () => { throw new Error('AbortError: timeout'); } }
    );
    assert.strictEqual(fallbackRes.found, true);
    assert.strictEqual(fallbackRes.fromFallback, true);
    assert.strictEqual(
      extractMeta(fallbackRes.html, 'property', 'og:image'),
      'https://dovishop.com/r2-media/product-images/ca901bff-43ad-40c7-a59e-7a8b6fbd7934/7eef659c-893b-4863-ba97-bba1c43edfe2/original/image_9fe1d309.jpeg',
      'Cold-start fallback should use actual full-resolution product image'
    );
  });

  await test('HTML escaping & XSS safety in injected Open Graph tags', async () => {
    const tricky = {
      id: '33333333-4444-4555-8666-777777777777',
      name: '24" Smart TV & <Soundbar>',
      description: 'Includes "4K" HDR & <script>alert(1)</script> support.',
      base_price: '210000',
      primary_image_url: 'https://cdn.example.com/tv.jpg',
    };
    const meta = metaHelper.buildProductShareMeta(tricky, tricky.id, 'https://dovishop.com');
    const html = metaHelper.injectProductMetaIntoHtml(baseHtml, meta);
    assert(!html.includes('<script>alert(1)</script>'), 'Script tags must be stripped/escaped');
    assert(html.includes('24&quot; Smart TV &amp; &lt;Soundbar&gt; | Dovi'), 'Special HTML chars must be safely escaped');
  });

  console.log('\n--- PART 2: Admin Dashboard Total Product Overview ---');

  const { computeAnalytics, computeProductOverview } = loadAdminTsModule('services/analyticsAggregator.ts');

  await test('Scenario 5: Admin Total Products deduplicates multi-page records and counts Published, Draft, Paused, and Archived accurately', async () => {
    // 58 published + 3 draft + 2 paused + 4 archived = 67 unique products, plus 2 duplicate rows simulating pagination overlap
    const allProducts = [];
    for (let i = 1; i <= 58; i++) allProducts.push({ id: `pub-${i}`, name: `Published ${i}`, status: 'PUBLISHED' });
    for (let i = 1; i <= 3; i++) allProducts.push({ id: `draft-${i}`, name: `Draft ${i}`, status: 'DRAFT' });
    for (let i = 1; i <= 2; i++) allProducts.push({ id: `paused-${i}`, name: `Paused ${i}`, status: 'PAUSED' });
    for (let i = 1; i <= 4; i++) allProducts.push({ id: `arch-${i}`, name: `Archived ${i}`, status: 'ARCHIVED' });
    // Inject duplicates across page boundaries
    allProducts.push({ id: 'pub-1', name: 'Published 1 Duplicate', status: 'PUBLISHED' });
    allProducts.push({ id: 'draft-2', name: 'Draft 2 Duplicate', status: 'DRAFT' });

    const overview = computeAnalytics({
      orders: [],
      users: [],
      vendors: [],
      products: allProducts,
      productsMeta: { ok: true, reportedCount: 67, truncated: false, serverOverview: null },
      refunds: [],
      goals: [],
      contributions: [],
      range: 'ALL',
    });

    assert.strictEqual(overview.products.source_ok, true);
    assert.strictEqual(overview.products.total, 67, 'Total must equal exact deduplicated DB count (67)');
    assert.strictEqual(overview.products.published, 58);
    assert.strictEqual(overview.products.draft, 3);
    assert.strictEqual(overview.products.paused, 2);
    assert.strictEqual(overview.products.archived, 4);
    assert.strictEqual(overview.products.inactive_or_unpublished, 6, 'Inactive/Unpublished = paused (2) + archived (4)');
    assert.strictEqual(
      overview.products.published + overview.products.draft + overview.products.inactive_or_unpublished,
      overview.products.total
    );
  });

  await test('Scenario 6: Counts update accurately when a product is created, published, unpublished/paused, or archived', async () => {
    const records = [
      { id: 'p-1', status: 'PUBLISHED' },
      { id: 'p-2', status: 'PUBLISHED' },
      { id: 'p-3', status: 'DRAFT' },
    ];
    let res = computeProductOverview(records, { ok: true }).metrics;
    assert.deepStrictEqual([res.total, res.published, res.draft, res.inactive_or_unpublished], [3, 2, 1, 0]);

    // Create a new draft product
    records.push({ id: 'p-4', status: 'DRAFT' });
    res = computeProductOverview(records, { ok: true }).metrics;
    assert.deepStrictEqual([res.total, res.published, res.draft, res.inactive_or_unpublished], [4, 2, 2, 0]);

    // Publish p-4
    records[3].status = 'PUBLISHED';
    res = computeProductOverview(records, { ok: true }).metrics;
    assert.deepStrictEqual([res.total, res.published, res.draft, res.inactive_or_unpublished], [4, 3, 1, 0]);

    // Unpublish / pause p-2 and archive p-1
    records[1].status = 'PAUSED';
    records[0].status = 'ARCHIVED';
    res = computeProductOverview(records, { ok: true }).metrics;
    assert.deepStrictEqual([res.total, res.published, res.draft, res.inactive_or_unpublished], [4, 1, 1, 2]);
  });

  await test('Scenario 6b & Error Handling: Reconciles with backend aggregate overview & handles API errors without fake 0s', async () => {
    // Case A: /api/v1/products/ only returned 58 published items, while /admin/analytics/overview/ reports 64 total (4 drafts, 2 archived)
    const publishedOnly = Array.from({ length: 58 }, (_, i) => ({ id: `p-${i}`, status: 'PUBLISHED' }));
    const reconciled = computeProductOverview(publishedOnly, {
      ok: true,
      reportedCount: 58,
      truncated: false,
      serverOverview: {
        total_products: 64,
        published_products: 58,
        draft_products: 4,
        archived_products: 2,
      },
    }).metrics;
    assert.strictEqual(reconciled.total, 64);
    assert.strictEqual(reconciled.published, 58);
    assert.strictEqual(reconciled.draft, 4);
    assert.strictEqual(reconciled.inactive_or_unpublished, 2);
    assert.strictEqual(reconciled.source, 'reconciled');

    // Case B: /api/v1/products/ failed, but /admin/analytics/overview/ succeeded
    const fromAgg = computeProductOverview(null, {
      ok: false,
      serverOverview: { total_products: 64, published_products: 58, draft_products: 4, paused_products: 2 },
    }).metrics;
    assert.strictEqual(fromAgg.source_ok, true);
    assert.strictEqual(fromAgg.total, 64);
    assert.strictEqual(fromAgg.source, 'backend_aggregate');

    // Case C: Both endpoints failed -> must report source_ok: false (UI shows Unavailable + Retry, NEVER fake 0)
    const unavailable = computeProductOverview(null, { ok: false, serverOverview: null }).metrics;
    assert.strictEqual(unavailable.source_ok, false);
    assert.strictEqual(unavailable.source, 'unavailable');
  });

  await test('Admin UI & cache invalidation checks: DashboardOverviewPage displays Total Products + status breakdown and listens to dovi-products-updated', async () => {
    const dashSource = fs.readFileSync(path.join(ADMIN_SRC, 'pages', 'DashboardOverviewPage.tsx'), 'utf8');
    const adminApiSource = fs.readFileSync(path.join(ADMIN_SRC, 'api', 'admin.ts'), 'utf8');

    assert(dashSource.includes("label: 'Total Products'"), 'Dashboard KPI grid must include Total Products card');
    assert(dashSource.includes('Product Catalogue Overview'), 'Dashboard must include Product Catalogue Overview breakdown');
    assert(dashSource.includes('Published Products'), 'Breakdown must display Published Products');
    assert(dashSource.includes('Draft Products'), 'Breakdown must display Draft Products');
    assert(dashSource.includes('Inactive / Unpublished'), 'Breakdown must display Inactive / Unpublished');
    assert(dashSource.includes("dovi-products-updated"), 'Dashboard must refresh when products change');
    assert(adminApiSource.includes("adminApi.createProduct = wrapMutation") && adminApiSource.includes("'analytics'"), 'createProduct must invalidate analytics cache');
    assert(adminApiSource.includes("adminApi.updateProduct = wrapMutation") && adminApiSource.includes("'analytics'"), 'updateProduct must invalidate analytics cache');
    assert(adminApiSource.includes("adminApi.archiveProduct = wrapMutation") && adminApiSource.includes("'analytics'"), 'archiveProduct must invalidate analytics cache');
  });

  console.log('\n========================================================================');
  if (failed === 0) {
    console.log(`ALL ${passed} TESTS PASSED SUCCESSFULLY!`);
  } else {
    console.log(`${passed} PASSED, ${failed} FAILED`);
    process.exitCode = 1;
  }
  console.log('========================================================================');
}

run().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
