/**
 * DOVI 2.0 — Pre-Launch Five Functional Improvements Verification Suite
 *
 * Tests all five pre-launch areas directly against compiled TypeScript modules
 * and source contracts:
 *   1. Customer Notification Deletion (user-scoping, single-item delete, backend confirmation, no fake delete on 404/405/403)
 *   2. Wishlist Removal from Customer Dashboard (nav + router redirect, DB/API untouched)
 *   3. Deals & Discounts Countdown (1 Jan 2027, 20 days on 12 Dec 2026, advancing dates, expired state, legacy migration)
 *   4. Admin Mark as Delivered (IN_TRANSIT state-machine step, authoritative persistence verification, separation from Approve Payment, mobile-safe UI)
 *   5. Save2Own Delivery-Only Completion Checkout (delivery-only total, ₦0 remaining product balance, duplicate-charge prevention, pending/failed/retry flows, Admin Save2Own recognition)
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..');
const ts = require(path.join(ROOT, 'frontend/node_modules/typescript'));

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

function makeMockStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

async function run() {
  console.log('\n=== AREA 1: Customer Notification Deletion ===');

  const storage = makeMockStorage();
  let activeUser = { id: 'cust-A', email: 'a@example.com' };
  let dispatchedEvents = [];
  global.localStorage = storage;
  global.window = {
    localStorage: storage,
    dispatchEvent: (ev) => dispatchedEvents.push(ev.type || 'event'),
  };
  global.CustomEvent = class {
    constructor(type) {
      this.type = type;
    }
  };

  let lastDeleteUrl = null;
  let mockDeleteImpl = async () => ({ status: 204, data: null });

  const notificationsMod = loadTsModule('frontend/src/api/notifications.ts', {
    './client': {
      __esModule: true,
      default: {
        get: async (url) => {
          if (url.includes('unread-count')) return { data: { unread_count: 1 } };
          return {
            data: {
              count: 1,
              next: null,
              previous: null,
              results: [
                {
                  id: '11111111-1111-4111-8111-111111111111',
                  title: 'Order Update',
                  message: 'Server notification',
                  type: 'ORDER_CREATED',
                  action_url: '/dashboard/orders/DOVI-1',
                  is_read: false,
                  created_at: '2026-12-12T10:00:00Z',
                },
              ],
            },
          };
        },
        post: async () => ({ data: {} }),
        delete: async (url) => {
          lastDeleteUrl = url;
          return mockDeleteImpl(url);
        },
      },
      normalizeApiError: (e) => ({ message: e?.message || 'API error', status: e?.response?.status || 500 }),
      tokenStore: {
        getUser: () => activeUser,
      },
    },
  });

  const { notificationsApi } = notificationsMod;

  await test('Deleting one user-scoped notification removes only that item and persists across refresh', async () => {
    storage.clear();
    dispatchedEvents = [];
    const n1 = await notificationsApi.create('First', 'First message');
    const n2 = await notificationsApi.create('Second', 'Second message');

    await notificationsApi.delete(n1.id);

    // Simulate page refresh by re-reading list
    const listed = await notificationsApi.list(1);
    const ids = listed.results.map((x) => x.id);
    assert(!ids.includes(n1.id), 'Deleted notification must remain absent after refresh');
    assert(ids.includes(n2.id), 'Other notifications must remain untouched');
    assert(dispatchedEvents.includes('dovi-notifications-updated'), 'Must notify Header to refresh badge');
  });

  await test('Customer B cannot see or delete Customer A local notifications', async () => {
    activeUser = { id: 'cust-A', email: 'a@example.com' };
    const nA = await notificationsApi.create('Private A', 'Only for A');

    activeUser = { id: 'cust-B', email: 'b@example.com' };
    let blocked = false;
    try {
      await notificationsApi.delete(nA.id);
    } catch (err) {
      blocked = err.status === 404;
    }
    assert(blocked, 'Customer B must not be able to delete Customer A notification');

    activeUser = { id: 'cust-A', email: 'a@example.com' };
    const listA = await notificationsApi.list(1);
    assert(listA.results.some((x) => x.id === nA.id), 'Customer A notification must still exist');
  });

  await test('Server notification deletion calls DELETE /api/v1/notifications/{id}/ and succeeds on 204', async () => {
    dispatchedEvents = [];
    mockDeleteImpl = async () => ({ status: 204, data: null });
    await notificationsApi.delete('11111111-1111-4111-8111-111111111111');
    assert.strictEqual(lastDeleteUrl, '/api/v1/notifications/11111111-1111-4111-8111-111111111111/');
    assert(dispatchedEvents.includes('dovi-notifications-updated'));
  });

  await test('Server notification deletion rejects honestly on 404/405/403 without fake local deletion', async () => {
    for (const statusCode of [403, 404, 405]) {
      mockDeleteImpl = async () => {
        const err = new Error(`HTTP ${statusCode}`);
        err.response = { status: statusCode };
        throw err;
      };
      let caught = null;
      try {
        await notificationsApi.delete('11111111-1111-4111-8111-111111111111');
      } catch (e) {
        caught = e;
      }
      assert(caught && caught.status === statusCode, `Must throw status ${statusCode} honestly`);
    }
  });

  await test('NotificationsPage implements per-item confirmation and deletingId guard, and Header syncs badge', () => {
    const pageSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/pages/Dashboard/NotificationsPage.tsx'), 'utf8');
    const headerSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/components/layout/Header.tsx'), 'utf8');
    assert(pageSrc.includes('confirmDeleteId'), 'NotificationsPage must confirm per-item deletion');
    assert(pageSrc.includes('deletingId'), 'NotificationsPage must lock row while deleting');
    assert(pageSrc.includes('e.stopPropagation()'), 'Delete button must stop event propagation');
    assert(headerSrc.includes("addEventListener('dovi-notifications-updated'"), 'Header must listen for notification updates');
  });

  console.log('\n=== AREA 2: Remove Wishlist from Customer Dashboard ===');

  await test('DashboardLayout no longer displays Wishlist navigation item', () => {
    const layoutSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/pages/Dashboard/DashboardLayout.tsx'), 'utf8');
    assert(!layoutSrc.includes('/dashboard/wishlist'), 'DashboardLayout must not link to /dashboard/wishlist');
    assert(!layoutSrc.includes("label: 'Wishlist'"), 'DashboardLayout must not display Wishlist nav item');
    assert(layoutSrc.includes("label: 'Orders'"), 'Orders nav item preserved');
    assert(layoutSrc.includes("label: 'Save2Own'"), 'Save2Own nav item preserved');
    assert(layoutSrc.includes("label: 'Notifications'"), 'Notifications nav item preserved');
  });

  await test('Router redirects /dashboard/wishlist to /dashboard while preserving other routes and wishlist API', () => {
    const routerSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/router/index.tsx'), 'utf8');
    assert(routerSrc.includes("{ path: 'wishlist', element: <Navigate to=\"/dashboard\" replace /> }"), '/dashboard/wishlist must redirect safely');
    assert(!routerSrc.includes('WishlistPage'), 'Router should not render WishlistPage');
    assert(fs.existsSync(path.join(ROOT, 'frontend/src/api/wishlist.ts')), 'Wishlist API file preserved (no destructive deletion)');
  });

  console.log('\n=== AREA 3: Deals & Discounts Countdown ===');

  const countdownMod = loadTsModule('frontend/src/utils/dealsCountdown.ts');
  const { DEALS_CAMPAIGN_END_ISO, getDealsCountdownState, normalizeDealsEndTime } = countdownMod;

  await test('Campaign end date is 1 January 2027 and zero 2028-12-31 dates remain in homepagePlacementService', () => {
    assert.strictEqual(DEALS_CAMPAIGN_END_ISO, '2027-01-01T23:59:59+01:00');
    const placementSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/services/homepagePlacementService.ts'), 'utf8');
    assert(!placementSrc.includes('"2028-12-31'), 'No hardcoded "2028-12-31" dates may remain');
  });

  await test('Countdown is dynamically 20 days on 12 December 2026 (morning, midday, evening WAT)', () => {
    for (const iso of [
      '2026-12-12T00:05:00+01:00',
      '2026-12-12T12:30:00+01:00',
      '2026-12-12T23:55:00+01:00',
    ]) {
      const state = getDealsCountdownState(DEALS_CAMPAIGN_END_ISO, new Date(iso));
      assert.strictEqual(state.days, 20, `Expected 20 days at ${iso}, got ${state.days}`);
      assert.strictEqual(state.isExpired, false);
      assert(state.formatted.startsWith('20 DAYS : '), `Expected formatted countdown starting with "20 DAYS : ", got ${state.formatted}`);
    }
  });

  await test('Countdown advances dynamically as dates progress toward 1 January 2027', () => {
    const dec13 = getDealsCountdownState(DEALS_CAMPAIGN_END_ISO, new Date('2026-12-13T12:00:00+01:00'));
    const dec25 = getDealsCountdownState(DEALS_CAMPAIGN_END_ISO, new Date('2026-12-25T12:00:00+01:00'));
    const jan1 = getDealsCountdownState(DEALS_CAMPAIGN_END_ISO, new Date('2027-01-01T12:00:00+01:00'));
    assert.strictEqual(dec13.days, 19);
    assert.strictEqual(dec25.days, 7);
    assert.strictEqual(jan1.days, 0);
    assert.strictEqual(jan1.isExpired, false);
    assert.strictEqual(jan1.formatted, '00 DAYS : 11 HRS : 59 MINS : 59 SECS');
  });

  await test('Expired campaign state displays Offer Ended and never shows negative values', () => {
    for (const iso of ['2027-01-02T00:00:00+01:00', '2027-02-01T10:00:00+01:00']) {
      const state = getDealsCountdownState(DEALS_CAMPAIGN_END_ISO, new Date(iso));
      assert.strictEqual(state.isExpired, true);
      assert.strictEqual(state.days, 0);
      assert.strictEqual(state.remainingMs, 0);
      assert.strictEqual(state.formatted, 'Offer Ended');
      assert(!state.formatted.includes('-'), 'Countdown must never be negative');
    }
  });

  await test('Legacy 2028-12-31 cached end_time auto-normalizes to 1 January 2027', () => {
    assert.strictEqual(normalizeDealsEndTime('2028-12-31T23:59:59.000Z'), DEALS_CAMPAIGN_END_ISO);
    const state = getDealsCountdownState('2028-12-31T23:59:59.000Z', new Date('2026-12-12T12:00:00+01:00'));
    assert.strictEqual(state.days, 20);
  });

  console.log('\n=== AREA 4: Admin Mark as Delivered Button & Persistence ===');

  const adminOrderStatusMod = loadTsModule('admin/src/utils/orderPricingAndStatus.ts');
  const customerOrderStatusMod = loadTsModule('frontend/src/utils/orderStatus.ts');

  await test('Approving payment (PAID) stays separate and NEVER marks order as Delivered', () => {
    const adminStatus = adminOrderStatusMod.getSimplifiedOrderStatus('PAID', 'PAID');
    const custStatus = customerOrderStatusMod.getSimplifiedCustomerOrderStatus('PAID', 'PAID');
    assert.strictEqual(adminStatus.label, 'Payment Approved');
    assert.strictEqual(adminStatus.isPaid, true);
    assert.strictEqual(adminStatus.isDelivered, false);
    assert.strictEqual(custStatus.label, 'Payment Approved');
    assert.strictEqual(custStatus.isDelivered, false);
  });

  await test('Marking order DELIVERED reflects Delivered for both Admin and Customer', () => {
    const adminStatus = adminOrderStatusMod.getSimplifiedOrderStatus('DELIVERED', 'PAID');
    const custStatus = customerOrderStatusMod.getSimplifiedCustomerOrderStatus('DELIVERED', 'PAID');
    assert.strictEqual(adminStatus.label, 'Delivered');
    assert.strictEqual(adminStatus.isDelivered, true);
    assert.strictEqual(custStatus.label, 'Delivered');
    assert.strictEqual(custStatus.isDelivered, true);
  });

  await test('adminApi.markOrderDelivered steps through IN_TRANSIT and verifies persisted backend DELIVERED status', () => {
    const adminApiSrc = fs.readFileSync(path.join(ROOT, 'admin/src/api/admin.ts'), 'utf8');
    assert(adminApiSrc.includes("['PAID', 'PROCESSING', 'SHIPPED', 'IN_TRANSIT', 'DELIVERED']"), 'Must include IN_TRANSIT state-machine step');
    assert(adminApiSrc.includes('Backend did not persist DELIVERED status'), 'Must verify backend actually persisted DELIVERED');
  });

  await test('Admin OrdersPage Mark as Delivered button uses inline confirmation, ref lock, and 44px touch target', () => {
    const ordersSrc = fs.readFileSync(path.join(ROOT, 'admin/src/pages/OrdersPage.tsx'), 'utf8');
    assert(ordersSrc.includes('deliverLockRef'), 'Must guard against duplicate submissions via ref lock');
    assert(ordersSrc.includes('confirmingDelivery'), 'Must use inline confirmation instead of unreliable window.confirm');
    assert(ordersSrc.includes("minHeight: '44px'"), 'Button must meet 44px responsive touch target');
    assert(ordersSrc.includes('minmax(min(100%, 260px), 1fr)'), 'Grid must prevent mobile overflow/clipping');
    assert(ordersSrc.includes("touchAction: 'manipulation'"), 'Button must be responsive on mobile tap');
  });

  console.log('\n=== AREA 5: Save2Own Delivery-Only Completion Checkout ===');

  const s2oMod = loadTsModule('frontend/src/utils/save2ownDeliveryCheckout.ts');
  const {
    isSave2OwnGoalFullyFunded,
    computeSave2OwnDeliverySummary,
    buildSave2OwnCartItem,
    evaluateSave2OwnDeliveryGuard,
    saveSave2OwnDeliveryRecord,
    getSave2OwnDeliveryRecord,
  } = s2oMod;

  const completedGoal = {
    id: 'goal-123',
    reference_code: 'S2O-2026-001',
    status: 'COMPLETED',
    quantity: 1,
    target_amount: '150000',
    confirmed_balance: '150000',
    saved_amount: '150000',
    remaining_amount: '0',
    product: {
      id: 'prod-abc',
      name: 'Ergonomic Office Chair',
      price: '150000',
      primary_image_url: 'https://dovishop.com/chair.jpg',
    },
    variant: null,
  };

  await test('Unfunded active goal is blocked from delivery checkout', () => {
    const partialGoal = { ...completedGoal, status: 'ACTIVE', confirmed_balance: '75000', saved_amount: '75000' };
    assert.strictEqual(isSave2OwnGoalFullyFunded(partialGoal), false);
    const guard = evaluateSave2OwnDeliveryGuard(partialGoal, null, null);
    assert.strictEqual(guard.canProceedToDeliveryCheckout, false);
    assert.strictEqual(guard.reason, 'GOAL_NOT_FUNDED');
  });

  await test('Completed goal delivery-only summary charges ONLY delivery fee and keeps product balance ₦0', () => {
    const summary = computeSave2OwnDeliverySummary(completedGoal, 5000);
    assert.strictEqual(summary.isFullyFunded, true);
    assert.strictEqual(summary.productPricePaid, 150000);
    assert.strictEqual(summary.savingsCompletedAmount, 150000);
    assert.strictEqual(summary.remainingProductBalance, 0);
    assert.strictEqual(summary.deliveryFee, 5000);
    assert.strictEqual(summary.totalPayableNow, 5000, 'Total payable now MUST be delivery fee ONLY (₦5,000), NEVER ₦155,000');
  });

  await test('Save2Own synthetic cart item preserves product details for delivery pricing without mutating savings', () => {
    const item = buildSave2OwnCartItem(completedGoal);
    assert.strictEqual(item.product_id, 'prod-abc');
    assert.strictEqual(item.quantity, 1);
    assert.strictEqual(Number(item.unit_price), 150000);
    assert.strictEqual(completedGoal.confirmed_balance, '150000', 'Completed savings balance must remain intact');
  });

  await test('Pending verification and already-paid delivery payments block duplicate delivery-fee charges', () => {
    storage.clear();
    saveSave2OwnDeliveryRecord({
      goal_id: completedGoal.id,
      goal_reference: completedGoal.reference_code,
      order_reference: 'DOVI-S2O-101',
      product_price_paid: 150000,
      delivery_fee: 5000,
      delivery_payment_status: 'PENDING_VERIFICATION',
      updated_at: new Date().toISOString(),
    });
    const rec = getSave2OwnDeliveryRecord(completedGoal.id);
    const pendingGuard = evaluateSave2OwnDeliveryGuard(completedGoal, rec, null);
    assert.strictEqual(pendingGuard.canProceedToDeliveryCheckout, false);
    assert.strictEqual(pendingGuard.reason, 'DELIVERY_PAYMENT_PENDING_VERIFICATION');

    const paidGuard = evaluateSave2OwnDeliveryGuard(completedGoal, { ...rec, delivery_payment_status: 'PAID' }, null);
    assert.strictEqual(paidGuard.canProceedToDeliveryCheckout, false);
    assert.strictEqual(paidGuard.reason, 'DELIVERY_ALREADY_PAID');
  });

  await test('Failed or rejected delivery payment allows safe retry without double charging product', () => {
    const failedGuard = evaluateSave2OwnDeliveryGuard(
      completedGoal,
      {
        goal_id: completedGoal.id,
        order_reference: 'DOVI-S2O-101',
        product_price_paid: 150000,
        delivery_fee: 5000,
        delivery_payment_status: 'FAILED',
        updated_at: new Date().toISOString(),
      },
      null
    );
    assert.strictEqual(failedGuard.canProceedToDeliveryCheckout, true);
    assert.strictEqual(failedGuard.reason, 'RETRY_AFTER_FAILURE');
    assert.strictEqual(failedGuard.orderReference, 'DOVI-S2O-101', 'Reuses existing order reference on retry');
  });

  await test('Admin distinguishes Save2Own-funded orders and reconciles delivery-only checkout payable accurately', () => {
    const s2oOrder = {
      id: 'ord-s2o-1',
      reference: 'DOVI-S2O-101',
      source: 'SAVE2OWN',
      order_type: 'SAVE2OWN',
      save2own_goal_id: 'goal-123',
      product_paid_via_save2own: true,
      subtotal: '150000',
      delivery_fee: '5000',
      total: '5000',
      status: 'PENDING_PAYMENT',
      payment_status: 'PENDING_VERIFICATION',
    };
    assert.strictEqual(adminOrderStatusMod.isSave2OwnFundedOrder(s2oOrder), true);
    const pricing = adminOrderStatusMod.resolveAuthoritativeOrderPricing(s2oOrder, [], {
      amount: '5000',
      delivery_fee: '5000',
    });
    assert.strictEqual(pricing.isSave2OwnDeliveryOnly, true);
    assert.strictEqual(pricing.subtotal, 150000);
    assert.strictEqual(pricing.deliveryFee, 5000);
    assert.strictEqual(pricing.total, 5000, 'Admin checkout payable for Save2Own order must equal delivery fee only');
  });

  await test('Save2OwnGoalDetailPage redirects Complete Checkout to /checkout?save2ownGoalId=...', () => {
    const s2oPageSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/pages/Save2Own/Save2OwnGoalDetailPage.tsx'), 'utf8');
    assert(s2oPageSrc.includes('/checkout?save2ownGoalId='), 'Complete Checkout must redirect to delivery checkout page');
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
