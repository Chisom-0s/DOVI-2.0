import type { OrderShipment, ShipmentFulfillmentStatus } from '@/types';

export type SimplifiedOrderStage =
  | 'PAYMENT_PENDING'
  | 'PAYMENT_APPROVED'
  | 'DELIVERED'
  | 'CANCELLED';

export interface SimplifiedOrderStatusInfo {
  stage: SimplifiedOrderStage;
  label: string;
  description: string;
  stepIndex: number; // 0 = Payment Pending, 1 = Payment Approved, 2 = Delivered, -1 = Cancelled
  bg: string;
  text: string;
  border: string;
  isPaid: boolean;
  isDelivered: boolean;
  isCancelled: boolean;
  isPaymentRejected: boolean;
  isPaymentUnderReview: boolean;
}

const PAID_PAYMENT_STATES = new Set([
  'PAID',
  'VERIFIED',
  'PAYMENT_VERIFIED',
  'CONFIRMED',
  'PAYMENT_CONFIRMED',
  'SUCCESS',
  'SUCCESSFUL',
]);

const PAID_ORDER_STATES = new Set([
  'PAID',
  'PROCESSING',
  'READY_FOR_DISPATCH',
  'DISPATCHED',
  'SHIPPED',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'IN_FULFILMENT',
  'CONFIRMED',
]);

const DELIVERED_ORDER_STATES = new Set(['DELIVERED', 'RECEIVED', 'COMPLETED']);

const CANCELLED_ORDER_STATES = new Set(['CANCELLED', 'REFUNDED']);

const REJECTED_PAYMENT_STATES = new Set(['REJECTED', 'PAYMENT_REJECTED', 'FAILED']);

const UNDER_REVIEW_PAYMENT_STATES = new Set([
  'PENDING_VERIFICATION',
  'AWAITING_PAYMENT_VERIFICATION',
  'UNDER_VERIFICATION',
  'EVIDENCE_SUBMITTED',
]);

/**
 * Maps raw order and payment records to the simplified 3-stage DOVI lifecycle:
 *   1. Payment Pending
 *   2. Payment Approved
 *   3. Delivered
 * (plus Cancelled for cancelled/refunded orders).
 *
 * Payment approval and delivery completion remain strictly separate:
 * approving payment NEVER automatically marks an order as Delivered.
 */
export function getSimplifiedOrderStatus(
  orderStatus?: string | null,
  paymentStatus?: string | null
): SimplifiedOrderStatusInfo {
  const o = String(orderStatus || '').toUpperCase().trim();
  const p = String(paymentStatus || '').toUpperCase().trim();

  const isPaymentRejected = REJECTED_PAYMENT_STATES.has(p);
  const isPaymentUnderReview = UNDER_REVIEW_PAYMENT_STATES.has(p);

  if (CANCELLED_ORDER_STATES.has(o)) {
    return {
      stage: 'CANCELLED',
      label: 'Cancelled',
      description: 'This order has been cancelled.',
      stepIndex: -1,
      bg: '#fef2f2',
      text: '#991b1b',
      border: '#fecaca',
      isPaid: PAID_PAYMENT_STATES.has(p),
      isDelivered: false,
      isCancelled: true,
      isPaymentRejected,
      isPaymentUnderReview: false,
    };
  }

  if (DELIVERED_ORDER_STATES.has(o)) {
    return {
      stage: 'DELIVERED',
      label: 'Delivered',
      description: 'This order has been marked as delivered to the customer.',
      stepIndex: 2,
      bg: '#ecfdf5',
      text: '#065f46',
      border: '#a7f3d0',
      isPaid: true,
      isDelivered: true,
      isCancelled: false,
      isPaymentRejected: false,
      isPaymentUnderReview: false,
    };
  }

  const isPaid = PAID_PAYMENT_STATES.has(p) || PAID_ORDER_STATES.has(o);
  if (isPaid) {
    return {
      stage: 'PAYMENT_APPROVED',
      label: 'Payment Approved',
      description: 'Payment has been approved. Ready to be marked as Delivered once physical delivery is completed.',
      stepIndex: 1,
      bg: '#eff6ff',
      text: '#1d4ed8',
      border: '#bfdbfe',
      isPaid: true,
      isDelivered: false,
      isCancelled: false,
      isPaymentRejected: false,
      isPaymentUnderReview: false,
    };
  }

  return {
    stage: 'PAYMENT_PENDING',
    label: 'Payment Pending',
    description: isPaymentRejected
      ? 'Payment evidence was rejected. Awaiting updated payment from customer.'
      : isPaymentUnderReview
      ? 'Customer submitted bank transfer proof. Awaiting admin approval.'
      : 'Awaiting customer bank transfer and payment verification.',
    stepIndex: 0,
    bg: '#fffbeb',
    text: '#b45309',
    border: '#fde68a',
    isPaid: false,
    isDelivered: false,
    isCancelled: false,
    isPaymentRejected,
    isPaymentUnderReview,
  };
}

export function parseMoney(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const cleaned = String(val).replace(/[^0-9.-]/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function isSave2OwnFundedOrder(order: any, paymentEvidence?: any): boolean {
  if (!order) return false;
  const source = String(order.source || '').toUpperCase();
  const orderType = String(order.order_type || '').toUpperCase();
  const notes = String(
    paymentEvidence?.notes || order.payment_evidence?.notes || order.notes || ''
  ).toUpperCase();
  return (
    source === 'SAVE2OWN' ||
    orderType === 'SAVE2OWN' ||
    Boolean(order.save2own_goal_id || order.save2own_goal || order.product_paid_via_save2own) ||
    notes.includes('[SAVE2OWN DELIVERY FEE ONLY')
  );
}

export interface AuthoritativeOrderPricing {
  subtotal: number;
  discount: number;
  deliveryFee: number | null;
  total: number;
  requiresManualQuote: boolean;
  isSave2OwnDeliveryOnly?: boolean;
  source:
    | 'confirmed_quote'
    | 'checkout_calculation'
    | 'payment_record_fee'
    | 'payment_verified_shipment_fee'
    | 'payment_verified_order_fee'
    | 'stored_order_fee'
    | 'shipment_fee'
    | 'manual_quote_pending'
    | 'fallback_zero';
  rawStoredDeliveryFee: number | null;
  hasStoredFeeMismatch: boolean;
}

/**
 * Establishes a single authoritative delivery fee and order total for an order,
 * ensuring the admin order summary, shipment details, and customer-facing view
 * always agree without blindly overwriting historical orders or weakening
 * payment verification checks.
 */
export function resolveAuthoritativeOrderPricing(
  order: any,
  shipments: OrderShipment[] = [],
  paymentEvidence?: any
): AuthoritativeOrderPricing {
  const itemsSubtotal = Array.isArray(order?.items)
    ? round2(
        order.items.reduce((sum: number, it: any) => {
          const line = parseMoney(it?.line_total);
          if (line !== null && line >= 0) return sum + line;
          const unit = parseMoney(it?.unit_price ?? it?.price) ?? 0;
          const qty = Math.max(1, Number(it?.quantity || 1));
          return sum + unit * qty;
        }, 0)
      )
    : 0;

  const shipmentsSubtotal =
    shipments.length > 0
      ? round2(
          shipments.reduce(
            (sum, s) =>
              sum +
              (s.items || []).reduce(
                (iSum, it) => iSum + (Number(it.unit_price) || 0) * Math.max(1, Number(it.quantity) || 1),
                0
              ),
            0
          )
        )
      : 0;

  const rawSubtotal = parseMoney(order?.subtotal);
  const subtotal =
    rawSubtotal !== null && rawSubtotal > 0
      ? round2(rawSubtotal)
      : itemsSubtotal > 0
      ? itemsSubtotal
      : shipmentsSubtotal;

  const discount = Math.max(0, parseMoney(order?.discount) ?? 0);
  const rawStoredDeliveryFee = parseMoney(order?.delivery_fee);
  const rawStoredTotal = parseMoney(order?.total_amount ?? order?.total);

  const anyPendingManualQuote = shipments.some(
    (s) => s.requires_manual_quote && s.manual_quote_status === 'PENDING_ADMIN_QUOTE'
  );

  const shipmentFeeSum =
    shipments.length > 0 && shipments.every((s) => parseMoney(s.delivery_fee) !== null)
      ? round2(shipments.reduce((sum, s) => sum + (parseMoney(s.delivery_fee) ?? 0), 0))
      : null;

  const paymentAmount = parseMoney(paymentEvidence?.amount ?? order?.payment_amount);
  const explicitPaymentFee = parseMoney(paymentEvidence?.delivery_fee);
  const confirmedQuoteFee = parseMoney(order?.confirmed_delivery_fee);
  const calcDeliveryFee = parseMoney(order?.delivery_calculation?.total_delivery_fee);

  let deliveryFee: number | null = null;
  let source: AuthoritativeOrderPricing['source'] = 'fallback_zero';

  if (confirmedQuoteFee !== null && confirmedQuoteFee >= 0) {
    deliveryFee = round2(confirmedQuoteFee);
    source = 'confirmed_quote';
  } else if (calcDeliveryFee !== null && calcDeliveryFee >= 0) {
    deliveryFee = round2(calcDeliveryFee);
    source = 'checkout_calculation';
  } else if (explicitPaymentFee !== null && explicitPaymentFee >= 0) {
    deliveryFee = round2(explicitPaymentFee);
    source = 'payment_record_fee';
  } else if (paymentAmount !== null && paymentAmount > 0 && subtotal > 0) {
    const impliedFeeFromPayment = round2(paymentAmount - (subtotal - discount));
    if (
      shipmentFeeSum !== null &&
      shipmentFeeSum >= 0 &&
      impliedFeeFromPayment >= 0 &&
      Math.abs(impliedFeeFromPayment - shipmentFeeSum) <= 1
    ) {
      // Customer's payment matches subtotal + route-based shipment fee
      // (resolves backend flat default ₦1,500 / mismatched order.delivery_fee)
      deliveryFee = shipmentFeeSum;
      source = 'payment_verified_shipment_fee';
    } else if (
      rawStoredDeliveryFee !== null &&
      rawStoredDeliveryFee >= 0 &&
      impliedFeeFromPayment >= 0 &&
      Math.abs(impliedFeeFromPayment - rawStoredDeliveryFee) <= 1
    ) {
      // Customer's payment matches subtotal + stored order delivery_fee (preserves historical orders)
      deliveryFee = round2(rawStoredDeliveryFee);
      source = 'payment_verified_order_fee';
    } else if (rawStoredDeliveryFee !== null && rawStoredDeliveryFee > 0) {
      // Payment amount does not match either fee — keep stored fee so admin sees the mismatch
      deliveryFee = round2(rawStoredDeliveryFee);
      source = 'stored_order_fee';
    } else if (shipmentFeeSum !== null && shipmentFeeSum >= 0) {
      deliveryFee = shipmentFeeSum;
      source = 'shipment_fee';
    } else {
      deliveryFee = 0;
      source = 'fallback_zero';
    }
  } else if (anyPendingManualQuote) {
    deliveryFee = null;
    source = 'manual_quote_pending';
  } else if (rawStoredDeliveryFee !== null && rawStoredDeliveryFee > 0) {
    deliveryFee = round2(rawStoredDeliveryFee);
    source = 'stored_order_fee';
  } else if (shipmentFeeSum !== null && shipmentFeeSum >= 0) {
    deliveryFee = shipmentFeeSum;
    source = 'shipment_fee';
  } else {
    deliveryFee = 0;
    source = 'fallback_zero';
  }

  const isSave2OwnDeliveryOnly = isSave2OwnFundedOrder(order, paymentEvidence);

  // For Save2Own delivery-only orders, the product price was already paid via Save2Own savings;
  // checkout total payable is strictly the delivery fee only.
  const total = isSave2OwnDeliveryOnly
    ? round2(Math.max(0, deliveryFee ?? 0))
    : deliveryFee !== null && subtotal > 0
    ? round2(Math.max(0, subtotal - discount + deliveryFee))
    : rawStoredTotal !== null && rawStoredTotal > 0
    ? round2(rawStoredTotal)
    : round2(Math.max(0, subtotal - discount + (deliveryFee ?? 0)));

  const hasStoredFeeMismatch =
    rawStoredDeliveryFee !== null &&
    deliveryFee !== null &&
    Math.abs(rawStoredDeliveryFee - deliveryFee) > 1;

  return {
    subtotal,
    discount,
    deliveryFee,
    total,
    requiresManualQuote: anyPendingManualQuote && deliveryFee === null,
    isSave2OwnDeliveryOnly,
    source,
    rawStoredDeliveryFee,
    hasStoredFeeMismatch,
  };
}

/**
 * Aligns shipment fee(s) and simplified shipment status with the authoritative
 * order pricing & order status so shipment cards never contradict the order summary.
 */
export function alignShipmentsWithAuthoritativeOrder(
  shipments: OrderShipment[],
  authoritativeDeliveryFee: number | null,
  statusInfo: SimplifiedOrderStatusInfo
): OrderShipment[] {
  if (!Array.isArray(shipments) || shipments.length === 0) return [];

  const targetStatus: ShipmentFulfillmentStatus | null = statusInfo.isCancelled
    ? 'CANCELLED'
    : statusInfo.isDelivered
    ? 'DELIVERED'
    : null;

  const cloned = shipments.map((s) => ({
    ...s,
    status: targetStatus || s.status,
  }));

  if (authoritativeDeliveryFee === null || authoritativeDeliveryFee < 0) {
    return cloned;
  }

  const nonQuoted = cloned.filter(
    (s) => !(s.requires_manual_quote && s.manual_quote_status === 'PENDING_ADMIN_QUOTE')
  );
  if (nonQuoted.length === 0) return cloned;

  if (cloned.length === 1) {
    cloned[0].delivery_fee = round2(authoritativeDeliveryFee);
    cloned[0].requires_manual_quote = false;
    return cloned;
  }

  const currentSum = round2(
    cloned.reduce((sum, s) => sum + (parseMoney(s.delivery_fee) ?? 0), 0)
  );
  if (Math.abs(currentSum - authoritativeDeliveryFee) <= 0.01) {
    return cloned;
  }

  // Proportionally align multi-shipment fees to match the authoritative order delivery fee exactly
  let allocated = 0;
  for (let i = 0; i < cloned.length; i++) {
    if (i === cloned.length - 1) {
      cloned[i].delivery_fee = round2(Math.max(0, authoritativeDeliveryFee - allocated));
    } else if (currentSum > 0) {
      const share = round2(((parseMoney(cloned[i].delivery_fee) ?? 0) / currentSum) * authoritativeDeliveryFee);
      cloned[i].delivery_fee = share;
      allocated = round2(allocated + share);
    } else {
      const equalShare = round2(authoritativeDeliveryFee / cloned.length);
      cloned[i].delivery_fee = equalShare;
      allocated = round2(allocated + equalShare);
    }
  }
  return cloned;
}
