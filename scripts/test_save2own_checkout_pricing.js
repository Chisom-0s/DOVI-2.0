/**
 * DOVI 2.0 — Save2Own Universal Checkout Product Amount Verification Suite
 *
 * Verifies that Total Product Amount = Unit Product Price × Selected Quantity
 * universally across all products, categories, unit prices, and quantities
 * (1, 2, 3, 4, 5, 10) without ever double-multiplying an already calculated total.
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
  console.log('\n=== DOVI 2.0 — Save2Own Universal Product Amount Verification ===');

  const store = new Map();
  global.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };

  const s2oCheckoutMod = loadTsModule('frontend/src/utils/save2ownDeliveryCheckout.ts');
  const save2ownApiMod = loadTsModule('frontend/src/api/save2own.ts', {
    './client': { __esModule: true, default: { get: async () => ({ data: {} }), post: async () => ({ data: {} }) }, normalizeApiError: (e) => e },
    '@/utils/image': { normalizeUrl: (u) => u },
    '@/services/orderPaymentSync': { pushSave2OwnToServer: async () => {} },
  });

  const {
    resolveSave2OwnProductPricing,
    computeSave2OwnDeliverySummary,
    buildSave2OwnCartItem,
  } = s2oCheckoutMod;
  const { normalizeGoal } = save2ownApiMod;

  await test('1. Blood Pressure Monitor (₦15,000) — Quantities 1, 2, 3 display ₦15,000, ₦30,000, ₦45,000 (never ₦60,000)', () => {
    const deliveryFee = 5000;
    for (const qty of [1, 2, 3]) {
      const expectedTotal = 15000 * qty;
      // Simulate exact backend goal response where raw.product lacks base_price and raw.variant_name is set
      const rawBackendGoal = {
        id: `goal-bpm-q${qty}`,
        reference_code: `S2O-BPM-${qty}`,
        product_id: 'prod-bpm-1',
        product_name: 'Blood Pressure Monitor',
        variant_name: 'Standard',
        quantity: qty,
        status: 'COMPLETED',
        target_amount: String(expectedTotal),
        confirmed_balance: String(expectedTotal),
        saved_amount: String(expectedTotal),
        remaining_amount: '0',
      };

      const normalized = normalizeGoal(rawBackendGoal);
      assert.strictEqual(Number(normalized.product.price), 15000, `normalizeGoal product unit price must be ₦15,000 for qty=${qty}`);
      assert.strictEqual(Number(normalized.variant.price), 15000, `normalizeGoal variant unit price must be ₦15,000 for qty=${qty}`);
      assert.strictEqual(Number(normalized.target_amount), expectedTotal);

      const cartItem = buildSave2OwnCartItem(normalized);
      assert.strictEqual(cartItem.quantity, qty);
      assert.strictEqual(Number(cartItem.unit_price), 15000, `Line item unit_price must be ₦15,000 for qty=${qty}`);
      assert.strictEqual(Number(cartItem.line_total), expectedTotal, `Line item total must be ₦${expectedTotal} for qty=${qty}`);
      assert.strictEqual(Number(cartItem.unit_price) * cartItem.quantity, expectedTotal);

      const summary = computeSave2OwnDeliverySummary(normalized, deliveryFee);
      assert.strictEqual(summary.productPricePaid, expectedTotal);
      assert.strictEqual(summary.savingsCompletedAmount, expectedTotal);
      assert.strictEqual(summary.remainingProductBalance, 0);
      assert.strictEqual(summary.deliveryFee, 5000);
      assert.strictEqual(summary.totalPayableNow, 5000, 'Customer pays ONLY delivery fee');
    }
  });

  await test('2. Even if an existing cached/polluted goal has variant.price == target_amount, checkout STILL displays exact unit price × qty', () => {
    const pollutedGoal = {
      id: 'goal-polluted-2',
      status: 'COMPLETED',
      quantity: 2,
      target_amount: '30000',
      confirmed_balance: '30000',
      saved_amount: '30000',
      product: { id: 'prod-bpm', name: 'Blood Pressure Monitor', price: '30000' },
      variant: { id: 'var-1', name: 'Standard', price: '30000' },
    };

    const pricing = resolveSave2OwnProductPricing(pollutedGoal);
    assert.strictEqual(pricing.quantity, 2);
    assert.strictEqual(pricing.unitPrice, 15000);
    assert.strictEqual(pricing.productTotal, 30000);

    const cartItem = buildSave2OwnCartItem(pollutedGoal);
    assert.strictEqual(Number(cartItem.unit_price), 15000);
    assert.strictEqual(Number(cartItem.line_total), 30000);
  });

  await test('3. Universal across diverse products, prices, and higher quantities (1, 2, 3, 4, 5, 10)', () => {
    const cases = [
      { name: 'Gold Chain Necklace', unit: 8500, qty: 4, delivery: 3500 },
      { name: 'Chronograph Wristwatch', unit: 42500, qty: 3, delivery: 4500 },
      { name: 'Smart 4K UHD TV', unit: 185000, qty: 2, delivery: 12000 },
      { name: 'Industrial Blender', unit: 12750, qty: 5, delivery: 6000 },
      { name: 'Ceramic Dinner Set', unit: 24000, qty: 10, delivery: 8500 },
      { name: 'Bluetooth Earbuds', unit: 19999.5, qty: 1, delivery: 2500 },
    ];

    for (const c of cases) {
      const expectedTotal = Math.round((c.unit * c.qty + Number.EPSILON) * 100) / 100;
      const rawGoal = {
        id: `goal-${c.name.replace(/\s+/g, '-')}-${c.qty}`,
        product_name: c.name,
        variant_name: 'Default',
        quantity: c.qty,
        status: 'COMPLETED',
        target_amount: String(expectedTotal),
        confirmed_balance: String(expectedTotal),
        saved_amount: String(expectedTotal),
      };

      const goal = normalizeGoal(rawGoal);
      const item = buildSave2OwnCartItem(goal);
      const summary = computeSave2OwnDeliverySummary(goal, c.delivery);

      assert.strictEqual(item.quantity, c.qty);
      assert.strictEqual(Number(item.unit_price), c.unit, `${c.name} unit price mismatch`);
      assert.strictEqual(Number(item.line_total), expectedTotal, `${c.name} line_total mismatch`);
      assert.strictEqual(summary.productPricePaid, expectedTotal);
      assert.strictEqual(summary.remainingProductBalance, 0);
      assert.strictEqual(summary.deliveryFee, c.delivery);
      assert.strictEqual(summary.totalPayableNow, c.delivery);
    }
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
