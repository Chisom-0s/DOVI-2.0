const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ts = require(path.resolve('frontend/node_modules/typescript'));

function loadTsModule(relPath) {
  const src = fs.readFileSync(path.resolve(relPath), 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', transpiled);
  fn(require, mod, mod.exports);
  return mod.exports;
}

const adminHelpers = loadTsModule('admin/src/utils/orderPricingAndStatus.ts');
const feStatus = loadTsModule('frontend/src/utils/orderStatus.ts');
const fePricing = loadTsModule('frontend/src/utils/orderPricing.ts');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  [PASS] ${name}`);
}

console.log('==================================================================');
console.log('DOVI 2.0 — SIMPLIFIED ORDER WORKFLOW & DELIVERY FEE TEST SUITE');
console.log('==================================================================\n');

console.log('--- PART 1 & 2: Order Status Lifecycle (Pending -> Approved -> Delivered) ---');

test('Scenario 1: Customer submits order and payment remains pending', () => {
  const order = { status: 'PENDING_PAYMENT', payment_status: 'PENDING_PAYMENT' };
  const adminSt = adminHelpers.getSimplifiedOrderStatus(order.status, order.payment_status);
  const custSt = feStatus.getSimplifiedCustomerOrderStatus(order.status, order.payment_status);
  assert.strictEqual(adminSt.label, 'Payment Pending');
  assert.strictEqual(custSt.label, 'Payment Pending');
  assert.strictEqual(adminSt.isPaid, false);
  assert.strictEqual(adminSt.isDelivered, false);
  assert.strictEqual(custSt.stepIndex, 0);

  // Evidence uploaded, still pending admin approval
  const underReview = feStatus.getSimplifiedCustomerOrderStatus('ORDER_PLACED', 'PENDING_VERIFICATION');
  assert.strictEqual(underReview.label, 'Payment Pending');
  assert.strictEqual(underReview.isPaymentUnderReview, true);
  assert.strictEqual(underReview.isPaid, false);
});

test('Scenario 2 & 3: Admin approves payment -> Customer sees Payment Approved (NEVER Delivered)', () => {
  const orderAfterApprove = { status: 'PAID', payment_status: 'PAID' };
  const adminSt = adminHelpers.getSimplifiedOrderStatus(orderAfterApprove.status, orderAfterApprove.payment_status);
  const custSt = feStatus.getSimplifiedCustomerOrderStatus(orderAfterApprove.status, orderAfterApprove.payment_status);
  assert.strictEqual(adminSt.label, 'Payment Approved');
  assert.strictEqual(custSt.label, 'Payment Approved');
  assert.strictEqual(adminSt.isPaid, true);
  assert.strictEqual(adminSt.isDelivered, false, 'Approving payment MUST NOT mark order as Delivered');
  assert.strictEqual(custSt.isDelivered, false, 'Customer MUST NOT see Delivered when only payment is approved');
  assert.strictEqual(custSt.stepIndex, 1);

  // Cross-domain case: backend order transitioned to PAID even if payment_status field is still omitted
  const crossDomainPaid = feStatus.getSimplifiedCustomerOrderStatus('PAID', undefined);
  assert.strictEqual(crossDomainPaid.label, 'Payment Approved');
  assert.strictEqual(crossDomainPaid.isPaid, true);
  assert.strictEqual(crossDomainPaid.isDelivered, false);

  // Legacy in-progress statuses map cleanly to Payment Approved (not 6-stage labels, not Delivered)
  for (const legacy of ['PROCESSING', 'READY_FOR_DISPATCH', 'DISPATCHED', 'OUT_FOR_DELIVERY', 'SHIPPED']) {
    const st = feStatus.getSimplifiedCustomerOrderStatus(legacy, 'PAID');
    assert.strictEqual(st.label, 'Payment Approved', `Legacy ${legacy} should display as Payment Approved`);
    assert.strictEqual(st.isDelivered, false);
  }
});

test('Scenario 4 & 5: Admin marks order Delivered -> Customer sees Delivered', () => {
  const deliveredOrder = { status: 'DELIVERED', payment_status: 'PAID' };
  const adminSt = adminHelpers.getSimplifiedOrderStatus(deliveredOrder.status, deliveredOrder.payment_status);
  const custSt = feStatus.getSimplifiedCustomerOrderStatus(deliveredOrder.status, deliveredOrder.payment_status);
  assert.strictEqual(adminSt.label, 'Delivered');
  assert.strictEqual(custSt.label, 'Delivered');
  assert.strictEqual(adminSt.isPaid, true);
  assert.strictEqual(adminSt.isDelivered, true);
  assert.strictEqual(custSt.stepIndex, 2);

  // Shipments alignment ensures stale local ORDER_PLACED shipments update to DELIVERED
  const staleShipments = [
    { id: 'shp-1', status: 'ORDER_PLACED', delivery_fee: 5000, requires_manual_quote: false },
  ];
  const aligned = fePricing.alignShipmentsWithAuthoritativeOrder(staleShipments, 5000, custSt);
  assert.strictEqual(aligned[0].status, 'DELIVERED');
});

test('Cancelled orders stay Cancelled and never show as Delivered', () => {
  const cancelled = feStatus.getSimplifiedCustomerOrderStatus('CANCELLED', 'PENDING_PAYMENT');
  assert.strictEqual(cancelled.label, 'Cancelled');
  assert.strictEqual(cancelled.isCancelled, true);
  assert.strictEqual(cancelled.isDelivered, false);
});

console.log('\n--- PART 3: Delivery Fee Consistency & Discrepancy Resolution ---');

test('Scenario 6a: Reconciles ₦5,000 customer-paid delivery fee vs stale backend ₦1,500 or ₦1,005', () => {
  // Exact reported discrepancy: customer paid ₦5,000 for delivery (subtotal ₦20,000 + ₦5,000 = ₦25,000),
  // shipment route fee is ₦5,000, while backend stored ₦1,005 or ₦1,500.
  for (const staleBackendFee of ['1005.00', '1500.00']) {
    const order = {
      id: 'ord-5000-case',
      subtotal: '20000.00',
      delivery_fee: staleBackendFee,
      total_amount: String(20000 + Number(staleBackendFee)),
      status: 'PENDING_PAYMENT',
      payment_status: 'PENDING_VERIFICATION',
    };
    const shipments = [
      { id: 'shp-1', delivery_fee: 5000, requires_manual_quote: false, status: 'ORDER_PLACED' },
    ];
    const paymentEvidence = {
      amount: '25000.00',
      status: 'PENDING_VERIFICATION',
    };

    const adminP = adminHelpers.resolveAuthoritativeOrderPricing(order, shipments, paymentEvidence);
    const custP = fePricing.resolveAuthoritativeOrderPricing(order, shipments, paymentEvidence);

    assert.strictEqual(adminP.deliveryFee, 5000, `Admin fee must be 5000 (was stale ${staleBackendFee})`);
    assert.strictEqual(custP.deliveryFee, 5000, `Customer fee must be 5000 (was stale ${staleBackendFee})`);
    assert.strictEqual(adminP.total, 25000);
    assert.strictEqual(custP.total, 25000);
    assert.strictEqual(adminP.hasStoredFeeMismatch, true);

    const statusInfo = adminHelpers.getSimplifiedOrderStatus(order.status, order.payment_status);
    const alignedShipments = adminHelpers.alignShipmentsWithAuthoritativeOrder(
      shipments,
      adminP.deliveryFee,
      statusInfo
    );
    assert.strictEqual(alignedShipments[0].delivery_fee, 5000);
  }
});

test('Scenario 6b: Payment security preserved — underpayment does NOT rewrite delivery fee', () => {
  const order = {
    subtotal: '20000.00',
    delivery_fee: '1500.00',
    total_amount: '21500.00',
    status: 'PENDING_PAYMENT',
  };
  const shipments = [
    { id: 'shp-1', delivery_fee: 5000, requires_manual_quote: false, status: 'ORDER_PLACED' },
  ];
  // Customer only paid ₦20,200 (₦200 over subtotal — matches neither ₦5,000 nor ₦1,500)
  const underpaidEvidence = { amount: '20200.00', status: 'PENDING_VERIFICATION' };
  const adminP = adminHelpers.resolveAuthoritativeOrderPricing(order, shipments, underpaidEvidence);
  assert.notStrictEqual(adminP.deliveryFee, 200, 'Underpaid transfer must NEVER become delivery fee');
  assert.strictEqual(adminP.deliveryFee, 1500);
  assert.strictEqual(adminP.total, 21500);
});

test('Scenario 7: Existing historical orders remain intact even if route prices later changed', () => {
  const historicalOrder = {
    id: 'DOV-2026-8801',
    subtotal: '20000.00',
    delivery_fee: '2500.00',
    total: '22500.00',
    status: 'DELIVERED',
    payment_status: 'PAID',
  };
  // Even if current route table recalculates ₦4,000 today:
  const synthesizedShipments = [
    { id: 'shp-hist', delivery_fee: 4000, requires_manual_quote: false, status: 'ORDER_PLACED' },
  ];
  const historicalPayment = { amount: '22500.00', status: 'VERIFIED' };

  const adminP = adminHelpers.resolveAuthoritativeOrderPricing(historicalOrder, synthesizedShipments, historicalPayment);
  const custP = fePricing.resolveAuthoritativeOrderPricing(historicalOrder, synthesizedShipments, historicalPayment);

  assert.strictEqual(adminP.deliveryFee, 2500, 'Historical ₦2,500 delivery fee must be preserved');
  assert.strictEqual(adminP.total, 22500, 'Historical ₦22,500 total must be preserved');
  assert.strictEqual(custP.deliveryFee, 2500);
  assert.strictEqual(custP.total, 22500);

  // Synthesized shipment fee aligns down to historical ₦2,500 instead of conflicting at ₦4,000
  const st = adminHelpers.getSimplifiedOrderStatus(historicalOrder.status, historicalOrder.payment_status);
  const aligned = adminHelpers.alignShipmentsWithAuthoritativeOrder(synthesizedShipments, adminP.deliveryFee, st);
  assert.strictEqual(aligned[0].delivery_fee, 2500);
  assert.strictEqual(aligned[0].status, 'DELIVERED');
});

test('Scenario 8: Orders with multiple products (consolidated & split shipments) stay consistent', () => {
  // Multi-product consolidated order (3 items in 1 shipment)
  const multiProductOrder = {
    id: 'ord-multi-1',
    items: [
      { id: 'i1', product_name: 'Oraimo Watch', quantity: 1, unit_price: '25000' },
      { id: 'i2', product_name: 'Iniu Power Bank', quantity: 2, unit_price: '15000' },
      { id: 'i3', product_name: 'Nivea Roll On', quantity: 1, unit_price: '3500' },
    ],
    subtotal: '58500.00',
    delivery_fee: '1500.00', // stale backend flat fee
    total_amount: '60000.00',
    status: 'PAID',
    payment_status: 'PAID',
  };
  const consolidatedShipment = [
    {
      id: 'shp-c1',
      delivery_fee: 5000,
      requires_manual_quote: false,
      status: 'ORDER_PLACED',
      items: multiProductOrder.items,
    },
  ];
  const payment = { amount: '63500.00', status: 'VERIFIED' };
  const p = adminHelpers.resolveAuthoritativeOrderPricing(multiProductOrder, consolidatedShipment, payment);
  assert.strictEqual(p.subtotal, 58500);
  assert.strictEqual(p.deliveryFee, 5000);
  assert.strictEqual(p.total, 63500);

  // Multi-shipment order (Small parcel ₦4,000 + Bulky furniture ₦20,000 = ₦24,000)
  const splitOrder = {
    id: 'ord-split-1',
    subtotal: '150000.00',
    delivery_fee: '24000.00',
    total: '174000.00',
    status: 'DELIVERED',
    payment_status: 'PAID',
  };
  const splitShipments = [
    { id: 'shp-s1', delivery_fee: 4000, requires_manual_quote: false, status: 'ORDER_PLACED' },
    { id: 'shp-s2', delivery_fee: 20000, requires_manual_quote: false, status: 'ORDER_PLACED' },
  ];
  const splitP = adminHelpers.resolveAuthoritativeOrderPricing(splitOrder, splitShipments, { amount: '174000.00', status: 'VERIFIED' });
  const splitSt = adminHelpers.getSimplifiedOrderStatus(splitOrder.status, splitOrder.payment_status);
  const alignedSplit = adminHelpers.alignShipmentsWithAuthoritativeOrder(splitShipments, splitP.deliveryFee, splitSt);
  assert.strictEqual(splitP.deliveryFee, 24000);
  assert.strictEqual(alignedSplit[0].delivery_fee + alignedSplit[1].delivery_fee, 24000);
  assert.strictEqual(alignedSplit[0].status, 'DELIVERED');
  assert.strictEqual(alignedSplit[1].status, 'DELIVERED');
});

console.log('\n--- PART 4: UI Removal of 6-Stage Fulfilment Controls ---');

test('Admin OrdersPage removed 6-stage fulfilment dropdown, 6-stage progress bar, and Lagos fallback', () => {
  const src = fs.readFileSync(path.resolve('admin/src/pages/OrdersPage.tsx'), 'utf8');
  assert(!src.includes('READY_FOR_DISPATCH'), 'Admin OrdersPage still references READY_FOR_DISPATCH');
  assert(!src.includes('OUT_FOR_DELIVERY'), 'Admin OrdersPage still references OUT_FOR_DELIVERY');
  assert(!src.includes('Advance Fulfillment Status'), 'Admin OrdersPage still has Advance Fulfillment Status dropdown');
  assert(!src.includes('SHIPMENT_STATUS_ORDER.map'), 'Admin OrdersPage still has per-shipment 6-stage dropdown');
  assert(!src.includes("|| 'Lagos'"), 'Admin OrdersPage still hardcodes Lagos fallback');
  assert(src.includes('Approve Payment'), 'Admin OrdersPage missing Approve Payment action');
  assert(src.includes('Mark as Delivered'), 'Admin OrdersPage missing Mark as Delivered action');
});

test('Customer OrderDetailPage removed 6-stage fulfilment timeline and shows 3 simplified stages', () => {
  const src = fs.readFileSync(path.resolve('frontend/src/pages/Orders/OrderDetailPage.tsx'), 'utf8');
  assert(!src.includes('TIMELINE_KEY_STEPS'), 'OrderDetailPage still has 6-stage TIMELINE_KEY_STEPS');
  assert(!src.includes('READY_FOR_DISPATCH'), 'OrderDetailPage still references READY_FOR_DISPATCH');
  assert(!src.includes('OUT_FOR_DELIVERY'), 'OrderDetailPage still references OUT_FOR_DELIVERY');
  assert(src.includes('Payment Pending'), 'OrderDetailPage missing Payment Pending');
  assert(src.includes('Payment Approved'), 'OrderDetailPage missing Payment Approved');
  assert(src.includes('Delivered'), 'OrderDetailPage missing Delivered');
});

console.log(`\n==================================================================`);
console.log(`ALL ${passed} TESTS PASSED SUCCESSFULLY!`);
console.log(`==================================================================`);
