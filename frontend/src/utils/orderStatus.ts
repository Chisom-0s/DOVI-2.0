export type CustomerPaymentStatus =
  | 'Payment Pending'
  | 'Pending Verification'
  | 'Payment Approved'
  | 'Payment Rejected'
  | 'Refund Pending'
  | 'Refunded';

export type SimplifiedOrderStage =
  | 'PAYMENT_PENDING'
  | 'PAYMENT_APPROVED'
  | 'DELIVERED'
  | 'CANCELLED';

export interface StatusBadgeConfig {
  label: string;
  bg: string;
  text: string;
  border: string;
}

export interface SimplifiedOrderStatusInfo extends StatusBadgeConfig {
  stage: SimplifiedOrderStage;
  description: string;
  stepIndex: number; // 0 = Payment Pending, 1 = Payment Approved, 2 = Delivered, -1 = Cancelled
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
 * Derives the simplified customer-facing order status from existing order and payment records:
 *   - Payment Pending
 *   - Payment Approved
 *   - Delivered
 * (and Cancelled if cancelled/refunded).
 *
 * Approving payment NEVER automatically marks an order as Delivered.
 */
export function getSimplifiedCustomerOrderStatus(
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
      text: '#dc2626',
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
      description: 'Your order has been delivered.',
      stepIndex: 2,
      bg: '#ecfdf5',
      text: '#059669',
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
      description: 'Your payment has been approved. Your order is confirmed for delivery.',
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
      ? 'Payment could not be verified. Please resubmit your payment proof.'
      : isPaymentUnderReview
      ? 'Your payment proof has been received and is awaiting admin verification.'
      : 'Awaiting payment confirmation for your order.',
    stepIndex: 0,
    bg: '#fffbeb',
    text: '#d97706',
    border: '#fde68a',
    isPaid: false,
    isDelivered: false,
    isCancelled: false,
    isPaymentRejected,
    isPaymentUnderReview,
  };
}

export function getCustomerPaymentStatusInfo(paymentStatus?: string): StatusBadgeConfig {
  const s = (paymentStatus || 'PENDING_PAYMENT').toUpperCase();
  switch (s) {
    case 'PAID':
    case 'VERIFIED':
    case 'PAYMENT_VERIFIED':
    case 'CONFIRMED':
    case 'PAYMENT_CONFIRMED':
    case 'SUCCESS':
    case 'SUCCESSFUL':
      return {
        label: 'Payment Approved',
        bg: '#ecfdf5',
        text: '#059669',
        border: '#a7f3d0',
      };
    case 'PENDING_VERIFICATION':
    case 'AWAITING_PAYMENT_VERIFICATION':
    case 'UNDER_VERIFICATION':
    case 'EVIDENCE_SUBMITTED':
      return {
        label: 'Payment Pending',
        bg: '#fffbeb',
        text: '#d97706',
        border: '#fde68a',
      };
    case 'REJECTED':
    case 'PAYMENT_REJECTED':
    case 'FAILED':
      return {
        label: 'Payment Rejected',
        bg: '#fef2f2',
        text: '#dc2626',
        border: '#fecaca',
      };
    case 'REFUND_PENDING':
    case 'REFUND_QUEUED':
    case 'REFUND_INITIATED':
      return {
        label: 'Refund Pending',
        bg: '#fdf4ff',
        text: '#a21caf',
        border: '#f5d0fe',
      };
    case 'REFUNDED':
      return {
        label: 'Refunded',
        bg: '#f1f5f9',
        text: '#475569',
        border: '#cbd5e1',
      };
    case 'PENDING':
    case 'PENDING_PAYMENT':
    case 'AWAITING_PAYMENT':
    default:
      return {
        label: 'Payment Pending',
        bg: '#fffbeb',
        text: '#d97706',
        border: '#fde68a',
      };
  }
}

export function getCustomerFulfillmentStatusInfo(
  fulfillmentStatus?: string,
  orderStatus?: string,
  paymentStatus?: string
): StatusBadgeConfig {
  const simplified = getSimplifiedCustomerOrderStatus(
    orderStatus || fulfillmentStatus,
    paymentStatus
  );
  return {
    label: simplified.label,
    bg: simplified.bg,
    text: simplified.text,
    border: simplified.border,
  };
}
