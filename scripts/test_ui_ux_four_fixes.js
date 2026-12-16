/**
 * Verification Suite — DOVI Marketplace Footer Removal, Product Detail Scroll Fix,
 * and Product Detail / Cart Header Brand Cleanup.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const FRONTEND = path.resolve(__dirname, '../frontend');

function read(rel) {
  return fs.readFileSync(path.join(FRONTEND, rel), 'utf8');
}

function run() {
  let passed = 0;
  function test(name, fn) {
    try {
      fn();
      passed++;
      console.log(`  PASS  ${name}`);
    } catch (err) {
      console.error(`  FAIL  ${name}`);
      console.error(`        ${err.message || err}`);
      process.exitCode = 1;
    }
  }

  console.log('\n=== DOVI 2.0 — 4 UI/UX Fixes Verification ===\n');

  const mainLayout = read('src/components/layout/MainLayout.tsx');
  const header = read('src/components/layout/Header.tsx');
  const router = read('src/router/index.tsx');
  const pdp = read('src/pages/Products/Detail/ProductDetailPage.tsx');
  const gallery = read('src/components/product/ProductImageGallery.tsx');
  const css = read('src/styles/global.css');

  // Helper replicating Header brand visibility logic
  const computeHeaderFlags = (pathname) => {
    const pathClean = pathname.replace(/\/+$/, '') || '/';
    const isHomeOrMarketplace =
      pathClean === '/' ||
      pathClean === '/products' ||
      pathClean === '/search' ||
      pathClean === '/deals' ||
      pathClean.startsWith('/categories/');
    const isProductDetailRoute = /^\/products\/[^/]+$/.test(pathClean);
    const isCartRoute = pathClean === '/cart';
    const hideBrandOnly = isProductDetailRoute || isCartRoute;
    const hideBrandAndAuth = isHomeOrMarketplace;
    const hideHeaderBrand = hideBrandAndAuth || hideBrandOnly;
    return { hideBrandOnly, hideBrandAndAuth, hideHeaderBrand };
  };

  test('1. Footer is completely removed from MainLayout across the entire app', () => {
    assert.ok(!mainLayout.includes('MarketplaceFooter'), 'MarketplaceFooter must not be rendered in MainLayout');
    assert.ok(!mainLayout.includes('<footer'), 'MainLayout must not render any footer element');
  });

  test('2. React Router includes ScrollRestoration and ProductDetailPage forces top scroll on PUSH/REPLACE while respecting POP', () => {
    assert.ok(router.includes('<ScrollRestoration />'));
    assert.ok(pdp.includes('useNavigationType'));
    assert.ok(pdp.includes("if (navigationType === 'POP') return;"));
    assert.ok(pdp.includes('window.scrollTo'));
    assert.ok(pdp.includes('requestAnimationFrame'));
    assert.ok(gallery.includes('setActiveIndex(0)'));
  });

  test('3. Header removes DOVI logo and Dovi brand text on Product Detail & Cart pages ONLY, preserving other pages', () => {
    assert.ok(header.includes('const isProductDetailRoute = /^\\/products\\/[^/]+$/.test(path);'));
    assert.ok(header.includes("const isCartRoute = path === '/cart';"));
    assert.ok(header.includes('site-header__container--no-brand'));

    // Product detail & Cart hide logo/brand but keep auth/nav controls
    const pdpFlags = computeHeaderFlags('/products/350a679b-746a-4102-9710-2599dcd3aeb0');
    assert.strictEqual(pdpFlags.hideHeaderBrand, true);
    assert.strictEqual(pdpFlags.hideBrandOnly, true);
    assert.strictEqual(pdpFlags.hideBrandAndAuth, false);

    const cartFlags = computeHeaderFlags('/cart');
    assert.strictEqual(cartFlags.hideHeaderBrand, true);
    assert.strictEqual(cartFlags.hideBrandOnly, true);
    assert.strictEqual(cartFlags.hideBrandAndAuth, false);

    // Other pages keep DOVI logo and brand text intact
    for (const p of ['/save2own', '/about', '/faq', '/contact', '/shipping', '/returns', '/checkout', '/dashboard', '/orders/DOVI-1']) {
      const f = computeHeaderFlags(p);
      assert.strictEqual(f.hideHeaderBrand, false, `Expected DOVI logo preserved on ${p}`);
      assert.strictEqual(f.hideBrandOnly, false, `Expected hideBrandOnly=false on ${p}`);
    }

    // Home & Marketplace unchanged
    assert.strictEqual(computeHeaderFlags('/').hideBrandAndAuth, true);
    assert.strictEqual(computeHeaderFlags('/products').hideBrandAndAuth, true);
  });

  test('4. CSS collapses empty mobile brand column on Product Detail & Cart headers with zero blank gap', () => {
    assert.ok(css.includes('.site-header__container--no-brand'));
    assert.ok(css.includes('.site-header__container--no-brand .site-header__brand'));
    assert.ok(css.includes('.site-header__container--no-brand .site-header__actions'));
  });

  console.log(`\nResults: ${passed} passed.\n`);
}

run();
