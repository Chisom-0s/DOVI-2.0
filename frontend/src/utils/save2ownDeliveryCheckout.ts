// ============================================================
// DOVI 2.0 — Save2Own Delivery-Only Completion Checkout Logic
// Enforces delivery-fee-only settlement after a Save2Own goal
// is fully funded, prevents charging the product price a second
// time, prevents duplicate delivery-fee charges, and tracks
// delivery checkout status linked to each Save2Own goal.
// ============================================================

import type { CartItem, Order, Save2OwnGoal } from '@/types';

const SAVE2OWN_DELIVERY_CHECKOUT_KEY = 'dovi_save2own_delivery_checkouts_v1';

export type Save2OwnDeliveryPaymentState =
  | 'NOT_STARTED'
  | 'SESSION_CREATED'
  | 'PENDING_VERIFICATION'
  | 'PAID'
  | 'REJECTED'
  | 'FAILED';

export interface Save2OwnDeliveryCheckoutRecord {
  goal_id: string;
  goal_reference?: string;
  checkout_session_id?: string;
  order_reference?: string;
  product_price_paid: number;
  delivery_fee: number;
  delivery_payment_status: Save2OwnDeliveryPaymentState;
  delivery_address_summary?: string;
  updated_at: string;
}

export interface Save2OwnDeliverySummary {
  productPricePaid: number;
  savingsCompletedAmount: number;
  remainingProductBalance: number; // Always 0 for a fully funded Save2Own goal
  deliveryFee: number | null;
  totalPayableNow: number | null; // Strictly deliveryFee ONLY — never productPrice + deliveryFee
  isFullyFunded: boolean;
}

export interface Save2OwnDeliveryGuardResult {
  canProceedToDeliveryCheckout: boolean;
  reason:
    | 'READY'
    | 'GOAL_NOT_FUNDED'
    | 'DELIVERY_ALREADY_PAID'
    | 'DELIVERY_PAYMENT_PENDING_VERIFICATION'
    | 'RETRY_AFTER_FAILURE';
  orderReference: string | null;
  checkoutSessionId: string | null;
  message: string;
}

export function parseSave2OwnAmount(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val === null || val === undefined || val === '') return 0;
  const cleaned = String(val).replace(/[^0-9.-]/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Verifies whether a Save2Own goal is genuinely 100% funded and eligible
 * for delivery-only completion checkout.
 */
export function isSave2OwnGoalFullyFunded(goal: Partial<Save2OwnGoal> | null | undefined): boolean {
  if (!goal) return false;
  const status = String(goal.status || '').toUpperCase();
  if (status === 'CANCELLED' || status === 'EXPIRED' || status === 'REFUNDED') {
    return false;
  }
  if (status === 'COMPLETED' || status === 'CHECKED_OUT') {
    return true;
  }
  const target = parseSave2OwnAmount(goal.target_amount);
  const confirmed = parseSave2OwnAmount(goal.confirmed_balance ?? goal.saved_amount);
  return target > 0 && confirmed >= target - 0.01;
}

/**
 * Computes the delivery-only checkout financial summary for a completed Save2Own goal.
 * Guarantees:
 * - Product price is marked as already paid through Save2Own.
 * - Remaining product balance is strictly ₦0.
 * - Total payable now is strictly the delivery fee ONLY (never charging product price again).
 */
export function computeSave2OwnDeliverySummary(
  goal: Partial<Save2OwnGoal> | null | undefined,
  deliveryFee: number | null
): Save2OwnDeliverySummary {
  const qty = Math.max(1, Number(goal?.quantity || 1));
  const unitPrice = parseSave2OwnAmount(
    goal?.variant?.price ?? goal?.product?.price ?? (goal?.product as any)?.base_price ?? 0
  );
  const targetAmount = parseSave2OwnAmount(goal?.target_amount);
  const productPricePaid = targetAmount > 0 ? targetAmount : unitPrice * qty;
  const savingsCompletedAmount = Math.max(
    parseSave2OwnAmount(goal?.confirmed_balance ?? goal?.saved_amount),
    productPricePaid
  );
  const isFullyFunded = isSave2OwnGoalFullyFunded(goal);
  const cleanDeliveryFee =
    deliveryFee !== null && Number.isFinite(deliveryFee) && deliveryFee >= 0
      ? Math.round((deliveryFee + Number.EPSILON) * 100) / 100
      : null;

  return {
    productPricePaid,
    savingsCompletedAmount,
    remainingProductBalance: 0,
    deliveryFee: cleanDeliveryFee,
    totalPayableNow: cleanDeliveryFee, // Delivery fee ONLY — product is already paid
    isFullyFunded,
  };
}

/**
 * Builds a single synthetic CartItem from a Save2Own goal so existing DOVI delivery
 * calculation (`deliveryApi.calculateConsolidatedDelivery`) computes the exact
 * destination route fee without modifying the customer's regular shopping cart.
 */
export function buildSave2OwnCartItem(goal: Save2OwnGoal): CartItem {
  const qty = Math.max(1, Number(goal.quantity || 1));
  const target = parseSave2OwnAmount(goal.target_amount);
  const unitPrice =
    parseSave2OwnAmount(goal.variant?.price ?? goal.product?.price ?? 0) ||
    (target > 0 ? target / qty : 0);

  return {
    id: `s2o-item-${goal.id}`,
    product_id: String(goal.product?.id || goal.id),
    product_name: goal.product?.name || 'Save2Own Product',
    name: goal.product?.name || 'Save2Own Product',
    product: goal.product
      ? {
          ...goal.product,
          price: String(unitPrice),
        }
      : {
          id: String(goal.id),
          name: 'Save2Own Product',
          price: String(unitPrice),
          primary_image_url: null,
          average_rating: 0,
          review_count: 0,
          stock_quantity: 1,
          status: 'ACTIVE',
        },
    variant: goal.variant || null,
    variant_name: goal.variant?.name,
    quantity: qty,
    unit_price: String(unitPrice),
    price: String(unitPrice),
    line_total: String(Math.round((unitPrice * qty + Number.EPSILON) * 100) / 100),
    is_in_stock: true,
    image_url: goal.variant?.image_url || goal.product?.primary_image_url || undefined,
  };
}

export function getAllSave2OwnDeliveryRecords(): Record<string, Save2OwnDeliveryCheckoutRecord> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(SAVE2OWN_DELIVERY_CHECKOUT_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getSave2OwnDeliveryRecord(goalId: string): Save2OwnDeliveryCheckoutRecord | null {
  if (!goalId) return null;
  const map = getAllSave2OwnDeliveryRecords();
  return map[String(goalId)] || null;
}

export function saveSave2OwnDeliveryRecord(record: Save2OwnDeliveryCheckoutRecord): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const map = getAllSave2OwnDeliveryRecords();
    map[String(record.goal_id)] = {
      ...map[String(record.goal_id)],
      ...record,
      updated_at: new Date().toISOString(),
    };
    window.localStorage.setItem(SAVE2OWN_DELIVERY_CHECKOUT_KEY, JSON.stringify(map));
  } catch {}
}

/**
 * Evaluates whether a Save2Own goal can initiate/complete delivery checkout or
 * whether it must be guarded against duplicate delivery-fee charges.
 */
export function evaluateSave2OwnDeliveryGuard(
  goal: Partial<Save2OwnGoal> | null | undefined,
  record?: Save2OwnDeliveryCheckoutRecord | null,
  matchingOrder?: Partial<Order> | null
): Save2OwnDeliveryGuardResult {
  if (!goal || !isSave2OwnGoalFullyFunded(goal)) {
    return {
      canProceedToDeliveryCheckout: false,
      reason: 'GOAL_NOT_FUNDED',
      orderReference: null,
      checkoutSessionId: null,
      message: 'Your Save2Own goal must be 100% funded before proceeding to delivery checkout.',
    };
  }

  const orderRef =
    matchingOrder?.reference_code ||
    matchingOrder?.reference ||
    record?.order_reference ||
    (goal as any)?.order_reference ||
    null;

  const orderStatus = String(matchingOrder?.status || '').toUpperCase();
  const orderPaymentStatus = String(matchingOrder?.payment_status || '').toUpperCase();
  const recordStatus = String(record?.delivery_payment_status || '').toUpperCase();

  const isOrderDeliveredOrPaid =
    ['PAID', 'VERIFIED', 'PAYMENT_VERIFIED', 'CONFIRMED', 'SUCCESS', 'SUCCESSFUL'].includes(
      orderPaymentStatus
    ) ||
    ['PAID', 'PROCESSING', 'SHIPPED', 'IN_TRANSIT', 'DELIVERED', 'RECEIVED', 'COMPLETED'].includes(
      orderStatus
    );

  // Delivery fee already approved/paid — block duplicate charge
  if (isOrderDeliveredOrPaid || recordStatus === 'PAID') {
    return {
      canProceedToDeliveryCheckout: false,
      reason: 'DELIVERY_ALREADY_PAID',
      orderReference: orderRef,
      checkoutSessionId: record?.checkout_session_id || null,
      message: 'Delivery payment for this Save2Own goal has already been confirmed. Track your delivery from your Orders dashboard.',
    };
  }

  // Delivery payment evidence submitted and awaiting admin verification — block duplicate charge
  const isPendingVerification =
    ['PENDING_VERIFICATION', 'EVIDENCE_SUBMITTED', 'UNDER_VERIFICATION', 'AWAITING_PAYMENT_VERIFICATION'].includes(
      orderPaymentStatus
    ) || recordStatus === 'PENDING_VERIFICATION';

  if (isPendingVerification) {
    return {
      canProceedToDeliveryCheckout: false,
      reason: 'DELIVERY_PAYMENT_PENDING_VERIFICATION',
      orderReference: orderRef,
      checkoutSessionId: record?.checkout_session_id || null,
      message: 'Your delivery fee payment evidence has been submitted and is currently pending verification. You do not need to pay again.',
    };
  }

  // Previous delivery payment failed or was rejected — allow safe retry without charging product price
  const isRejectedOrFailed =
    ['REJECTED', 'FAILED', 'PAYMENT_REJECTED'].includes(orderPaymentStatus) ||
    recordStatus === 'REJECTED' ||
    recordStatus === 'FAILED';

  if (isRejectedOrFailed) {
    return {
      canProceedToDeliveryCheckout: true,
      reason: 'RETRY_AFTER_FAILURE',
      orderReference: orderRef,
      checkoutSessionId: null,
      message: 'Your previous delivery fee payment was not completed. Please complete delivery checkout again to pay only the delivery fee.',
    };
  }

  // Backend already checked out goal with an order reference and no rejected status
  if (String(goal.status || '').toUpperCase() === 'CHECKED_OUT' && orderRef) {
    return {
      canProceedToDeliveryCheckout: false,
      reason: 'DELIVERY_ALREADY_PAID',
      orderReference: orderRef,
      checkoutSessionId: record?.checkout_session_id || null,
      message: 'This Save2Own goal already has a confirmed fulfilment order. Track your delivery from your Orders dashboard.',
    };
  }

  return {
    canProceedToDeliveryCheckout: true,
    reason: 'READY',
    orderReference: orderRef,
    checkoutSessionId: record?.checkout_session_id || null,
    message: 'Your savings goal is fully funded. Select your delivery address and pay only the delivery fee to dispatch your order.',
  };
}
