import type { OrderShipment, ShipmentFulfillmentStatus } from '@/types';
import type { SimplifiedOrderStatusInfo } from './orderStatus';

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

export interface AuthoritativeOrderPricing {
  subtotal: number;
  discount: number;
  deliveryFee: number | null;
  total: number;
  requiresManualQuote: boolean;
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
 * matching the admin pricing resolver so customer-facing and admin-facing
 * amounts always agree without overwriting historical orders blindly.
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
      deliveryFee = shipmentFeeSum;
      source = 'payment_verified_shipment_fee';
    } else if (
      rawStoredDeliveryFee !== null &&
      rawStoredDeliveryFee >= 0 &&
      impliedFeeFromPayment >= 0 &&
      Math.abs(impliedFeeFromPayment - rawStoredDeliveryFee) <= 1
    ) {
      deliveryFee = round2(rawStoredDeliveryFee);
      source = 'payment_verified_order_fee';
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

  const total =
    deliveryFee !== null && subtotal > 0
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
    source,
    rawStoredDeliveryFee,
    hasStoredFeeMismatch,
  };
}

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
