import { resolveItemDisplay } from '@/utils/orderImageHelper';
import { resolveProductSellingPrice } from '@/services/homepagePlacementService';
// Checkout API — /api/v1/checkout/*
import apiClient, { normalizeApiError, tokenStore } from './client';
import { deliveryApi } from './delivery';
import { paymentsApi } from './payments';
import { save2ownApi } from './save2own';
import { pushPaymentsAndOrdersToServer } from '@/services/orderPaymentSync';
import {
  getSave2OwnDeliveryRecord,
  saveSave2OwnDeliveryRecord,
} from '@/utils/save2ownDeliveryCheckout';
import {
  syncDeliveryStoreFromServer,
  calculateOrderDelivery,
  buildOrderShipmentsFromCalculation,
  findRouteInList,
  type EvaluableOrderItem,
} from '@/services/deliveryPricingService';
import type {
  Address,
  Cart,
  CheckoutSession,
  DeliveryCalculationResult,
  Order,
  User,
  VendorDeliverySelection,
} from '@/types';

const CHECKOUT_SESSION_STORAGE_KEY = 'dovi_checkout_sessions_v1';
const LOCAL_ORDERS_STORAGE_KEY = 'dovi_local_orders_v1';

interface StoredSessionOverlay {
  id: string;
  cart_snapshot?: Cart;
  delivery_address?: Address | null;
  delivery_calculation: DeliveryCalculationResult;
  route_updated_at_snapshot: string | null;
  subtotal: string;
  delivery_fee: string;
  total: string;
  created_at: string;
  expires_at: string;
  source?: string;
  order_type?: string;
  is_save2own_delivery_only?: boolean;
  save2own_goal_id?: string;
  save2own_goal_reference?: string;
  save2own_paid_product_amount?: string;
}

function getStoredSessionMap(): Record<string, StoredSessionOverlay> {
  try {
    const raw = localStorage.getItem(CHECKOUT_SESSION_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveStoredSessionOverlay(overlay: StoredSessionOverlay): void {
  try {
    const map = getStoredSessionMap();
    map[overlay.id] = overlay;
    localStorage.setItem(CHECKOUT_SESSION_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function getLocalOrdersMap(): Record<string, Order> {
  try {
    const raw = localStorage.getItem(LOCAL_ORDERS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveLocalOrder(order: Order): void {
  try {
    const map = getLocalOrdersMap();
    map[order.reference] = order;
    map[order.id] = order;
    localStorage.setItem(LOCAL_ORDERS_STORAGE_KEY, JSON.stringify(map));
    localStorage.setItem('dovi_orders', JSON.stringify(Object.values(map)));
    void pushPaymentsAndOrdersToServer(undefined, map);
  } catch {
    // Ignore storage errors
  }
}

export function sanitizeCartSnapshot(snapshot?: Cart | null): Cart | undefined {
  if (!snapshot || !Array.isArray(snapshot.items) || snapshot.items.length === 0) {
    return snapshot || undefined;
  }
  const sanitizedItems = snapshot.items.map((it: any) => {
    const pricing = resolveProductSellingPrice({
      id: it.product_id || (typeof it.product === 'object' ? it.product?.id : undefined),
      name: it.product_name || it.name || (typeof it.product === 'object' ? it.product?.name : undefined),
      base_price: it.price ?? it.unit_price ?? (typeof it.product === 'object' ? it.product?.price : 0),
      price: it.price ?? it.unit_price ?? (typeof it.product === 'object' ? it.product?.price : 0),
      description: typeof it.product === 'object' ? it.product?.description : undefined,
    });
    const unitPriceNum = pricing.sellingPrice > 0 ? pricing.sellingPrice : Number(it.unit_price || it.price || 0);
    const qty = Number(it.quantity) || 1;
    const lineTotal = (unitPriceNum * qty).toFixed(2);
    return {
      ...it,
      unit_price: String(unitPriceNum),
      price: String(unitPriceNum),
      line_total: lineTotal,
    };
  });
  const subtotal = sanitizedItems.reduce((acc, it) => acc + Number(it.line_total), 0).toFixed(2);
  return {
    ...snapshot,
    items: sanitizedItems,
    item_count: sanitizedItems.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0),
    subtotal,
    total: subtotal,
  };
}

async function createBackendOrderFallback(
  addressObj: Partial<Address> | null | undefined,
  fallbackCity: string,
  fallbackState: string,
  rawItems: any[],
  pricing?: { subtotal?: string; delivery_fee?: string; total_amount?: string }
): Promise<{ orderRef?: string; backendOrderId?: string }> {
  try {
    const city = addressObj?.city || fallbackCity || '';
    const state = addressObj?.state || fallbackState || '';
    const { data } = await apiClient.post('/api/v1/orders/', {
      shipping_address_line_1:
        addressObj?.address_line_1 || [city, state].filter(Boolean).join(', '),
      shipping_address_line_2: addressObj?.address_line_2 || '',
      shipping_city: city,
      shipping_state: state,
      shipping_postal_code: addressObj?.postal_code || '',
      shipping_country: addressObj?.country || 'Nigeria',
      ...(pricing?.subtotal ? { subtotal: pricing.subtotal } : {}),
      ...(pricing?.delivery_fee ? { delivery_fee: pricing.delivery_fee } : {}),
      ...(pricing?.total_amount ? { total_amount: pricing.total_amount } : {}),
      items: (rawItems || []).map((ci: any) => ({
        product_id: ci.product_id || (typeof ci.product === 'object' ? ci.product?.id : ci.product),
        variant_id: typeof ci.variant === 'object' ? ci.variant?.id : ci.variant,
        quantity: Number(ci.quantity) || 1,
      })),
    });
    const ref = data?.reference_code || data?.reference;
    return {
      orderRef: ref ? String(ref) : undefined,
      backendOrderId: data?.id ? String(data.id) : undefined,
    };
  } catch {
    return {};
  }
}

export const checkoutApi = {
  initializeSession: async (payload: {
    delivery_address_id?: string;
    delivery_method_id?: string;
    delivery_method?: string;
    vendor_delivery_selections?: VendorDeliverySelection[];
    delivery_address?: Address | null;
    cart_snapshot?: Cart | null;
    delivery_calculation?: DeliveryCalculationResult;
    destination_state?: string;
    destination_city?: string;
    destination_address?: string;
    recipient_name?: string;
    recipient_phone?: string;
    is_save2own_delivery_only?: boolean;
    save2own_goal_id?: string;
    save2own_goal_reference?: string;
    save2own_paid_product_amount?: number;
  }): Promise<CheckoutSession> => {
    await syncDeliveryStoreFromServer();

    // Strict validation: Validate mandatory delivery information before creating session
    const recipName = (payload.recipient_name || payload.delivery_address?.full_name || '').trim();
    if (!recipName || recipName.toLowerCase() === 'customer') {
      throw new Error('Please enter your full name.');
    }

    const recipPhone = (payload.recipient_phone || payload.delivery_address?.phone || '').trim();
    const phoneDigits = recipPhone.replace(/[^0-9]/g, '');
    if (!recipPhone || phoneDigits.length < 10) {
      throw new Error('Please enter an active phone number (at least 10 digits).');
    }

    const destState = (payload.destination_state || payload.delivery_address?.state || '').trim();
    if (!destState) {
      throw new Error('Please select your state.');
    }

    const destCity = (payload.destination_city || payload.delivery_address?.city || '').trim();
    if (!destCity) {
      throw new Error('Please select your town.');
    }

    const destAddr = (payload.destination_address || payload.delivery_address?.address_line_1 || '').trim();
    if (!destAddr || destAddr.length < 5) {
      throw new Error('Please enter your complete delivery address.');
    }

    const calc = payload.delivery_calculation;
    const isSave2OwnDeliveryOnly = Boolean(
      payload.is_save2own_delivery_only && payload.save2own_goal_id
    );
    // Preserve exact locked Save2Own unit_price & line_total (do not overwrite via live catalog pricing)
    const effectiveCartSnapshot = isSave2OwnDeliveryOnly
      ? payload.cart_snapshot || undefined
      : sanitizeCartSnapshot(payload.cart_snapshot);
    const subtotalNum = isSave2OwnDeliveryOnly
      ? 0
      : calc
      ? calc.product_subtotal
      : Number(effectiveCartSnapshot?.subtotal || 0);

    // Save2Own delivery-only checkout: NEVER run normal cart checkout or charge product price again.
    if (isSave2OwnDeliveryOnly && calc) {
      const deliveryFeeNum = calc.total_delivery_fee;
      if (deliveryFeeNum === null || calc.requires_manual_quote) {
        throw new Error('Delivery fee must be confirmed for your destination before proceeding.');
      }

      const paidProductAmount = Number(
        payload.save2own_paid_product_amount ?? calc.product_subtotal ?? 0
      );
      const deliveryOnlyCalc: DeliveryCalculationResult = {
        ...calc,
        total_delivery_fee: deliveryFeeNum,
        total_payable: deliveryFeeNum, // Strictly delivery fee ONLY
      };

      const resolvedAddress: Address = payload.delivery_address || {
        id: payload.delivery_address_id || `addr_${Date.now()}`,
        label: 'Save2Own Delivery Address',
        full_name: recipName,
        phone: recipPhone,
        address_line_1: destAddr,
        address_line_2: null,
        city: destCity,
        state: destState,
        country: 'Nigeria',
        postal_code: null,
        is_default: false,
      };

      const sessionId = `s2o_del_${payload.save2own_goal_id}_${Date.now()}`;
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

      saveStoredSessionOverlay({
        id: sessionId,
        cart_snapshot: effectiveCartSnapshot,
        delivery_address: resolvedAddress,
        delivery_calculation: deliveryOnlyCalc,
        route_updated_at_snapshot: deliveryOnlyCalc.route_updated_at || null,
        subtotal: '0',
        delivery_fee: String(deliveryFeeNum),
        total: String(deliveryFeeNum), // Strictly delivery fee ONLY
        created_at: new Date().toISOString(),
        expires_at: expiresAt,
        source: 'SAVE2OWN',
        order_type: 'SAVE2OWN',
        is_save2own_delivery_only: true,
        save2own_goal_id: payload.save2own_goal_id,
        save2own_goal_reference: payload.save2own_goal_reference,
        save2own_paid_product_amount: String(paidProductAmount),
      });

      const existingRec = getSave2OwnDeliveryRecord(String(payload.save2own_goal_id));
      saveSave2OwnDeliveryRecord({
        goal_id: String(payload.save2own_goal_id),
        goal_reference: payload.save2own_goal_reference,
        checkout_session_id: sessionId,
        order_reference: existingRec?.order_reference,
        product_price_paid: paidProductAmount,
        delivery_fee: deliveryFeeNum,
        delivery_payment_status:
          existingRec?.delivery_payment_status === 'PAID' ||
          existingRec?.delivery_payment_status === 'PENDING_VERIFICATION'
            ? existingRec.delivery_payment_status
            : 'SESSION_CREATED',
        delivery_address_summary: `${resolvedAddress.address_line_1}, ${destCity}, ${destState}`,
        updated_at: new Date().toISOString(),
      });

      return {
        id: sessionId,
        cart_snapshot: effectiveCartSnapshot as Cart,
        delivery_address: resolvedAddress,
        delivery_method: {
          id: 'dovi-direct-delivery',
          name: 'DOVI Direct Delivery (Save2Own)',
          description: deliveryOnlyCalc.overall_explanation,
          estimated_days: '2-4 business days',
          price: String(deliveryFeeNum),
        },
        payment_method: null,
        subtotal: '0',
        delivery_fee: String(deliveryFeeNum),
        total: String(deliveryFeeNum),
        expires_at: expiresAt,
        delivery_calculation: deliveryOnlyCalc,
        shipment_count: deliveryOnlyCalc.shipment_count,
        requires_delivery_confirmation: false,
        delivery_confirmation_status: 'NOT_REQUIRED',
        route_updated_at_snapshot: deliveryOnlyCalc.route_updated_at || null,
        source: 'SAVE2OWN',
        order_type: 'SAVE2OWN',
        is_save2own_delivery_only: true,
        save2own_goal_id: payload.save2own_goal_id,
        save2own_goal_reference: payload.save2own_goal_reference,
        save2own_paid_product_amount: String(paidProductAmount),
      };
    }

    // Enforce server-configured minimum checkout subtotal for normal cart purchases
    const minSettings = await paymentsApi.getMinimumOrderSettings();
    if (minSettings.enabled && subtotalNum > 0 && subtotalNum < minSettings.minimum_amount) {
      const remaining = minSettings.minimum_amount - subtotalNum;
      throw new Error(`Minimum product subtotal of ₦${minSettings.minimum_amount.toLocaleString()} required to checkout. Please add ₦${remaining.toLocaleString()} more to proceed.`);
    }

    try {
      const addressPayload = payload.delivery_address || {
        full_name: recipName,
        phone: recipPhone,
        address_line_1: destAddr,
        city: destCity,
        state: destState,
        country: 'Nigeria',
      };
      const calculatedFeeStr =
        calc && calc.total_delivery_fee !== null ? String(calc.total_delivery_fee) : undefined;
      const calculatedTotalStr =
        calc && calc.total_payable !== null ? String(calc.total_payable) : undefined;
      const { data } = await apiClient.post('/api/v1/checkout/', {
        delivery_address_id: payload.delivery_address_id,
        delivery_address: addressPayload,
        delivery_method_id: payload.delivery_method_id,
        delivery_method: payload.delivery_method,
        vendor_delivery_selections: payload.vendor_delivery_selections,
        cart_snapshot: effectiveCartSnapshot,
        items: effectiveCartSnapshot?.items,
        shipping_address_line_1: addressPayload.address_line_1 || destAddr,
        shipping_city: destCity,
        shipping_state: destState,
        shipping_country: addressPayload.country || 'Nigeria',
        subtotal: String(subtotalNum),
        delivery_fee: calculatedFeeStr,
        total_amount: calculatedTotalStr,
      });

      const sessionId = String(data.id);
      if (calc) {
        saveStoredSessionOverlay({
          id: sessionId,
          cart_snapshot: effectiveCartSnapshot || data.cart_snapshot,
          delivery_address: payload.delivery_address || data.delivery_address,
          delivery_calculation: calc,
          route_updated_at_snapshot: calc.route_updated_at || null,
          subtotal: String(subtotalNum),
          delivery_fee: calc.total_delivery_fee !== null ? String(calc.total_delivery_fee) : 'MANUAL_QUOTE',
          total: calc.total_payable !== null ? String(calc.total_payable) : String(subtotalNum),
          created_at: new Date().toISOString(),
          expires_at: data.expires_at || new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        });
      }

      return {
        ...data,
        cart_snapshot: effectiveCartSnapshot || data.cart_snapshot,
        delivery_address: payload.delivery_address || data.delivery_address,
        subtotal: String(subtotalNum),
        delivery_fee: calc && calc.total_delivery_fee !== null ? String(calc.total_delivery_fee) : data.delivery_fee,
        total: calc && calc.total_payable !== null ? String(calc.total_payable) : data.total,
        delivery_calculation: calc,
        shipment_count: calc?.shipment_count ?? 1,
        requires_delivery_confirmation: calc?.requires_manual_quote ?? false,
        delivery_confirmation_status: calc?.requires_manual_quote ? 'PENDING_ADMIN_QUOTE' : 'NOT_REQUIRED',
        route_updated_at_snapshot: calc?.route_updated_at || null,
      };
    } catch (err) {
      // If backend checkout session fails when creating a manual-quote session or local session,
      // provide a resilient session when cart_snapshot and delivery_calculation are supplied
      if (effectiveCartSnapshot && calc) {
        const fallbackId = `chk_${Date.now()}`;
        const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
        saveStoredSessionOverlay({
          id: fallbackId,
          cart_snapshot: effectiveCartSnapshot,
          delivery_address: payload.delivery_address || null,
          delivery_calculation: calc,
          route_updated_at_snapshot: calc.route_updated_at || null,
          subtotal: String(subtotalNum),
          delivery_fee: calc.total_delivery_fee !== null ? String(calc.total_delivery_fee) : 'MANUAL_QUOTE',
          total: calc.total_payable !== null ? String(calc.total_payable) : String(subtotalNum),
          created_at: new Date().toISOString(),
          expires_at: expiresAt,
        });

        return {
          id: fallbackId,
          cart_snapshot: effectiveCartSnapshot,
          delivery_address: payload.delivery_address || null,
          delivery_method: {
            id: 'dovi-direct-delivery',
            name: 'DOVI Direct Delivery',
            description: calc.overall_explanation,
            estimated_days: '2-4 business days',
            price: calc.total_delivery_fee !== null ? String(calc.total_delivery_fee) : '0',
          },
          payment_method: null,
          subtotal: String(subtotalNum),
          delivery_fee: calc.total_delivery_fee !== null ? String(calc.total_delivery_fee) : '0',
          total: calc.total_payable !== null ? String(calc.total_payable) : String(subtotalNum),
          expires_at: expiresAt,
          delivery_calculation: calc,
          shipment_count: calc.shipment_count,
          requires_delivery_confirmation: calc.requires_manual_quote,
          delivery_confirmation_status: calc.requires_manual_quote ? 'PENDING_ADMIN_QUOTE' : 'NOT_REQUIRED',
          route_updated_at_snapshot: calc.route_updated_at || null,
        };
      }
      throw normalizeApiError(err);
    }
  },

  previewCheckout: async (payload: {
    delivery_method?: string;
    delivery_address_id?: string;
    vendor_delivery_selections?: VendorDeliverySelection[];
  }): Promise<{
    subtotal: string;
    delivery_fees?: Record<string, string>;
    total_delivery_fee: string;
    total: string;
  }> => {
    try {
      const { data } = await apiClient.post('/api/v1/checkout/preview/', payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getSession: async (id: string): Promise<CheckoutSession> => {
    await syncDeliveryStoreFromServer();
    const overlay = getStoredSessionMap()[id];

    // Save2Own delivery-only sessions live in the dedicated delivery session overlay
    if (overlay && overlay.is_save2own_delivery_only && overlay.cart_snapshot) {
      const feeStr =
        overlay.delivery_calculation.total_delivery_fee !== null
          ? String(overlay.delivery_calculation.total_delivery_fee)
          : overlay.delivery_fee || '0';
      return {
        id: overlay.id,
        cart_snapshot: overlay.cart_snapshot,
        delivery_address: overlay.delivery_address || null,
        delivery_method: {
          id: 'dovi-direct-delivery',
          name: 'DOVI Direct Delivery (Save2Own)',
          description: overlay.delivery_calculation.overall_explanation,
          estimated_days: '2-4 business days',
          price: feeStr,
        },
        payment_method: null,
        subtotal: '0',
        delivery_fee: feeStr,
        total: feeStr, // Strictly delivery fee ONLY
        expires_at: overlay.expires_at,
        delivery_calculation: {
          ...overlay.delivery_calculation,
          total_payable: Number(feeStr),
        },
        shipment_count: overlay.delivery_calculation.shipment_count,
        requires_delivery_confirmation: overlay.delivery_calculation.requires_manual_quote,
        delivery_confirmation_status: overlay.delivery_calculation.requires_manual_quote
          ? 'PENDING_ADMIN_QUOTE'
          : 'NOT_REQUIRED',
        route_updated_at_snapshot: overlay.route_updated_at_snapshot,
        source: 'SAVE2OWN',
        order_type: 'SAVE2OWN',
        is_save2own_delivery_only: true,
        save2own_goal_id: overlay.save2own_goal_id,
        save2own_goal_reference: overlay.save2own_goal_reference,
        save2own_paid_product_amount: overlay.save2own_paid_product_amount,
      };
    }

    try {
      const { data } = await apiClient.get(`/api/v1/checkout/${id}/`);
      if (overlay) {
        const effectiveSnapshot = overlay.cart_snapshot || data.cart_snapshot;
        const effectiveItems = effectiveSnapshot?.items || (overlay as any).items || data.items || [];
        return {
          ...data,
          cart_snapshot: effectiveSnapshot,
          items: effectiveItems,
          delivery_address: overlay.delivery_address || data.delivery_address,
          subtotal: overlay.subtotal,
          delivery_fee:
            overlay.delivery_calculation.total_delivery_fee !== null
              ? String(overlay.delivery_calculation.total_delivery_fee)
              : '0',
          total:
            overlay.delivery_calculation.total_payable !== null
              ? String(overlay.delivery_calculation.total_payable)
              : overlay.subtotal,
          delivery_calculation: overlay.delivery_calculation,
          shipment_count: overlay.delivery_calculation.shipment_count,
          requires_delivery_confirmation: overlay.delivery_calculation.requires_manual_quote,
          delivery_confirmation_status: overlay.delivery_calculation.requires_manual_quote
            ? 'PENDING_ADMIN_QUOTE'
            : 'NOT_REQUIRED',
          route_updated_at_snapshot: overlay.route_updated_at_snapshot,
        };
      }
      return data;
    } catch (err) {
      if (overlay && overlay.cart_snapshot) {
        return {
          id: overlay.id,
          cart_snapshot: overlay.cart_snapshot,
          delivery_address: overlay.delivery_address || null,
          delivery_method: {
            id: 'dovi-direct-delivery',
            name: 'DOVI Direct Delivery',
            description: overlay.delivery_calculation.overall_explanation,
            estimated_days: '2-4 business days',
            price:
              overlay.delivery_calculation.total_delivery_fee !== null
                ? String(overlay.delivery_calculation.total_delivery_fee)
                : '0',
          },
          payment_method: null,
          subtotal: overlay.subtotal,
          delivery_fee:
            overlay.delivery_calculation.total_delivery_fee !== null
              ? String(overlay.delivery_calculation.total_delivery_fee)
              : '0',
          total:
            overlay.delivery_calculation.total_payable !== null
              ? String(overlay.delivery_calculation.total_payable)
              : overlay.subtotal,
          expires_at: overlay.expires_at,
          delivery_calculation: overlay.delivery_calculation,
          shipment_count: overlay.delivery_calculation.shipment_count,
          requires_delivery_confirmation: overlay.delivery_calculation.requires_manual_quote,
          delivery_confirmation_status: overlay.delivery_calculation.requires_manual_quote
            ? 'PENDING_ADMIN_QUOTE'
            : 'NOT_REQUIRED',
          route_updated_at_snapshot: overlay.route_updated_at_snapshot,
        };
      }
      throw normalizeApiError(err);
    }
  },

  /**
   * Re-verifies delivery pricing right before payment (Section 7 & Edge Case 7).
   * If an administrator updated the delivery route rates after the checkout session was created,
   * recalculates the delivery fee and returns `priceChanged: true` so the customer can review
   * and approve the updated total before paying.
   */
  reverifySessionDeliveryPricing: async (
    session: CheckoutSession
  ): Promise<{
    priceChanged: boolean;
    changed: boolean;
    previousFee: string;
    newFee: string;
    newCalculation: DeliveryCalculationResult | null;
    updatedSession: CheckoutSession;
  }> => {
    await syncDeliveryStoreFromServer();
    const existingCalc = session.delivery_calculation;
    if (!existingCalc) {
      return {
        priceChanged: false,
        changed: false,
        previousFee: String(session.delivery_fee || '0'),
        newFee: String(session.delivery_fee || '0'),
        newCalculation: null,
        updatedSession: session,
      };
    }

    // Rebuild evaluable items from existing calculation shipments
    const evaluableItems: EvaluableOrderItem[] = existingCalc.shipments.flatMap((group) =>
      group.items.map((item) => ({
        id: item.id,
        product_id: item.product_id,
        product_name: item.product_name,
        variant_id: item.variant_id,
        variant_name: item.variant_name,
        quantity: item.quantity,
        unit_price: item.unit_price,
        delivery_classification: item.delivery_classification,
        weight_kg: item.weight_kg,
        dimensions_cm: item.dimensions_cm,
        requires_special_handling: item.requires_special_handling,
        image_url: item.image_url,
      }))
    );

    // Use the exact same route list as the checkout selectors (backend + shared admin store).
    const routesForVerify = await deliveryApi.getActiveRoutes();
    const verifyRoute = findRouteInList(
      routesForVerify,
      existingCalc.destination_state,
      existingCalc.destination_city,
      existingCalc.dispatch_origin
    ).route;

    const freshCalc = calculateOrderDelivery({
      items: evaluableItems,
      destinationState: existingCalc.destination_state,
      destinationCity: existingCalc.destination_city,
      dispatchOrigin: existingCalc.dispatch_origin,
      routeOverride: verifyRoute,
    });

    const isSave2OwnDelivery = Boolean(
      session.is_save2own_delivery_only || session.save2own_goal_id
    );
    const prevFee = existingCalc.total_delivery_fee;
    const nextFee = freshCalc.total_delivery_fee;
    const priceChanged =
      prevFee !== nextFee || existingCalc.requires_manual_quote !== freshCalc.requires_manual_quote;

    if (priceChanged) {
      const effectiveCalc: DeliveryCalculationResult = isSave2OwnDelivery
        ? {
            ...freshCalc,
            total_payable: nextFee !== null ? nextFee : 0,
          }
        : freshCalc;
      const nextTotalStr = isSave2OwnDelivery
        ? nextFee !== null
          ? String(nextFee)
          : '0'
        : effectiveCalc.total_payable !== null
        ? String(effectiveCalc.total_payable)
        : session.subtotal;

      const updatedSession: CheckoutSession = {
        ...session,
        subtotal: isSave2OwnDelivery ? '0' : session.subtotal,
        delivery_fee: nextFee !== null ? String(nextFee) : '0',
        total: nextTotalStr,
        delivery_calculation: effectiveCalc,
        shipment_count: effectiveCalc.shipment_count,
        requires_delivery_confirmation: effectiveCalc.requires_manual_quote,
        route_updated_at_snapshot: effectiveCalc.route_updated_at || null,
      };

      saveStoredSessionOverlay({
        id: session.id,
        cart_snapshot: session.cart_snapshot,
        delivery_address: session.delivery_address,
        delivery_calculation: effectiveCalc,
        route_updated_at_snapshot: effectiveCalc.route_updated_at || null,
        subtotal: isSave2OwnDelivery ? '0' : session.subtotal,
        delivery_fee: nextFee !== null ? String(nextFee) : 'MANUAL_QUOTE',
        total: nextTotalStr,
        created_at: new Date().toISOString(),
        expires_at: session.expires_at,
        source: session.source,
        order_type: session.order_type,
        is_save2own_delivery_only: session.is_save2own_delivery_only,
        save2own_goal_id: session.save2own_goal_id,
        save2own_goal_reference: session.save2own_goal_reference,
        save2own_paid_product_amount: session.save2own_paid_product_amount,
      });

      return {
        priceChanged: true,
        changed: true,
        previousFee: String(prevFee ?? '0'),
        newFee: String(nextFee ?? '0'),
        newCalculation: freshCalc,
        updatedSession,
      };
    }

    return {
      priceChanged: false,
      changed: false,
      previousFee: String(prevFee ?? '0'),
      newFee: String(nextFee ?? '0'),
      newCalculation: freshCalc,
      updatedSession: session,
    };
  },

  confirmSession: async (
    id: string,
    payload: { payment_provider: string }
  ): Promise<{ order_reference: string }> => {
    await syncDeliveryStoreFromServer();
    const overlay = getStoredSessionMap()[id];
    const currentUser = tokenStore.getUser<User>();
    const userId = currentUser?.id || undefined;
    const userEmail = currentUser?.email || (overlay?.delivery_address as any)?.email || undefined;
    const userName = currentUser
      ? `${currentUser.first_name} ${currentUser.last_name || ''}`.trim()
      : overlay?.delivery_address?.full_name || undefined;

    // Save2Own Delivery-Only Order Confirmation:
    // Creates/links the fulfilment order against the completed Save2Own goal
    // without charging the product price again or creating duplicate orders on retry.
    if (overlay && overlay.is_save2own_delivery_only && overlay.save2own_goal_id) {
      const goalId = String(overlay.save2own_goal_id);
      const existingRec = getSave2OwnDeliveryRecord(goalId);
      const deliveryFeeStr =
        overlay.delivery_calculation.total_delivery_fee !== null
          ? String(overlay.delivery_calculation.total_delivery_fee)
          : overlay.delivery_fee || '0';
      const paidProductAmountStr =
        overlay.save2own_paid_product_amount ||
        String(overlay.delivery_calculation.product_subtotal || 0);

      let orderRef = existingRec?.order_reference || '';
      let backendOrderId: string | null = null;

      if (!orderRef) {
        try {
          const s2oCheckoutRes = await save2ownApi.checkout(goalId, {
            delivery_address_id: overlay.delivery_address?.id,
            shipping_address_line_1: overlay.delivery_address?.address_line_1 || '',
            shipping_address_line_2: overlay.delivery_address?.address_line_2 || '',
            shipping_city:
              overlay.delivery_address?.city || overlay.delivery_calculation.destination_city,
            shipping_state:
              overlay.delivery_address?.state || overlay.delivery_calculation.destination_state,
            shipping_country: overlay.delivery_address?.country || 'Nigeria',
            delivery_fee: deliveryFeeStr,
            delivery_only: true,
          });
          if (s2oCheckoutRes?.order_reference || s2oCheckoutRes?.reference_code || s2oCheckoutRes?.reference) {
            orderRef = String(
              s2oCheckoutRes.order_reference || s2oCheckoutRes.reference_code || s2oCheckoutRes.reference
            );
            backendOrderId = s2oCheckoutRes?.order_id
              ? String(s2oCheckoutRes.order_id)
              : s2oCheckoutRes?.id
              ? String(s2oCheckoutRes.id)
              : null;
          }
        } catch {
          // If the backend Save2Own checkout endpoint is unavailable or already checked out,
          // preserve the fulfilment order cleanly without charging the product price again.
        }
      }

      if (!orderRef) {
        orderRef = `DOVI-S2O-${Date.now().toString().slice(-6)}`;
      }

      const addrStr = overlay.delivery_address
        ? `${overlay.delivery_address.address_line_1}, ${overlay.delivery_address.city}, ${overlay.delivery_address.state}`
        : `${overlay.delivery_calculation.destination_city}, ${overlay.delivery_calculation.destination_state}`;

      const shipments = buildOrderShipmentsFromCalculation(
        backendOrderId || orderRef,
        orderRef,
        overlay.delivery_calculation,
        addrStr,
        overlay.delivery_address?.full_name || userName,
        overlay.delivery_address?.phone
      );

      const now = new Date().toISOString();
      const s2oOrder: Order = {
        id: backendOrderId || orderRef,
        reference: orderRef,
        reference_code: orderRef,
        customer_id: userId,
        buyer_id: userId,
        buyer_email: userEmail,
        buyer_name: userName,
        source: 'SAVE2OWN',
        order_type: 'SAVE2OWN',
        save2own_goal_id: goalId,
        save2own_goal_reference: overlay.save2own_goal_reference,
        product_paid_via_save2own: true,
        save2own_paid_product_amount: paidProductAmountStr,
        status: 'PENDING_PAYMENT',
        items: (overlay.cart_snapshot?.items || []).map((ci, idx) => {
          const qty = Math.max(1, Number(ci.quantity) || 1);
          const rawLine = Number(ci.line_total);
          const unitPrice = Number(ci.unit_price || ci.price || 0);
          const lineTotalNum =
            Number.isFinite(rawLine) && rawLine > 0 ? rawLine : unitPrice * qty;
          return {
            id: ci.id || `s2o_oi_${idx}`,
            product: ci.product || {
              id: String(ci.product_id || `prod_${idx}`),
              name: ci.product_name || ci.name || 'Save2Own Product',
              price: String(unitPrice),
              primary_image_url: ci.image_url || null,
              average_rating: 0,
              review_count: 0,
              stock_quantity: 1,
              status: 'ACTIVE',
            },
            variant: typeof ci.variant === 'object' ? ci.variant : null,
            quantity: qty,
            unit_price: String(unitPrice),
            line_total: lineTotalNum.toFixed(2),
          };
        }),
        delivery_address: overlay.delivery_address || null,
        delivery_method: 'DOVI Direct Delivery (Save2Own)',
        subtotal: paidProductAmountStr,
        delivery_fee: deliveryFeeStr,
        total: deliveryFeeStr, // Strictly delivery fee payable at checkout (product paid via Save2Own)
        payment_status: 'PENDING_PAYMENT',
        payment_method: payload.payment_provider,
        tracking: [
          {
            status: 'PENDING_PAYMENT',
            location: 'Direct Delivery',
            description:
              'Save2Own product fully funded. Awaiting delivery fee payment verification.',
            timestamp: now,
          },
        ],
        can_cancel: false,
        can_request_refund: false,
        can_confirm_receipt: false,
        can_review: false,
        created_at: now,
        updated_at: now,
        shipments,
        shipment_count: shipments.length,
        delivery_calculation: {
          ...overlay.delivery_calculation,
          total_payable: Number(deliveryFeeStr),
        },
        requires_delivery_confirmation: false,
        delivery_confirmation_status: 'NOT_REQUIRED',
        hub_fulfillment_status: 'ORDER_PLACED',
        dispatch_origin: 'DOVI Direct Dispatch',
      };

      saveLocalOrder(s2oOrder);
      saveSave2OwnDeliveryRecord({
        goal_id: goalId,
        goal_reference: overlay.save2own_goal_reference,
        checkout_session_id: overlay.id,
        order_reference: orderRef,
        product_price_paid: Number(paidProductAmountStr) || 0,
        delivery_fee: Number(deliveryFeeStr) || 0,
        delivery_payment_status: 'SESSION_CREATED',
        delivery_address_summary: addrStr,
        updated_at: now,
      });

      return { order_reference: orderRef };
    }

    try {
      const confirmPayload: Record<string, any> = {
        ...payload,
        ...(overlay?.delivery_calculation?.total_delivery_fee !== null &&
        overlay?.delivery_calculation?.total_delivery_fee !== undefined
          ? {
              delivery_fee: String(overlay.delivery_calculation.total_delivery_fee),
              subtotal: overlay.subtotal,
              total_amount:
                overlay.delivery_calculation.total_payable !== null
                  ? String(overlay.delivery_calculation.total_payable)
                  : overlay.subtotal,
            }
          : {}),
        ...(overlay?.delivery_address
          ? {
              shipping_address_line_1: overlay.delivery_address.address_line_1,
              shipping_city: overlay.delivery_address.city,
              shipping_state: overlay.delivery_address.state,
              shipping_country: overlay.delivery_address.country || 'Nigeria',
            }
          : {}),
      };
      const { data } = await apiClient.post(`/api/v1/checkout/${id}/confirm/`, confirmPayload);
      const orderRef = data.order_reference;

      if (overlay && overlay.delivery_calculation) {
        const addrStr = overlay.delivery_address
          ? `${overlay.delivery_address.address_line_1}, ${overlay.delivery_address.city}, ${overlay.delivery_address.state}`
          : `${overlay.delivery_calculation.destination_city}, ${overlay.delivery_calculation.destination_state}`;
        const shipments = buildOrderShipmentsFromCalculation(orderRef, orderRef, overlay.delivery_calculation, addrStr);

        const now = new Date().toISOString();
        const fullOrder: Order = {
          id: orderRef,
          reference: orderRef,
          reference_code: orderRef,
          customer_id: userId,
          buyer_id: userId,
          buyer_email: userEmail,
          buyer_name: userName,
          status: 'PENDING_PAYMENT',
          items: (overlay.cart_snapshot?.items || []).map((ci, idx) => {
            const pricing = resolveProductSellingPrice({
              id: ci.product_id || (typeof ci.product === 'object' ? ci.product?.id : undefined),
              name: ci.product_name || ci.name || (typeof ci.product === 'object' ? ci.product?.name : undefined),
              base_price: ci.price ?? ci.unit_price ?? (typeof ci.product === 'object' ? ci.product?.price : 0),
              price: ci.price ?? ci.unit_price ?? (typeof ci.product === 'object' ? ci.product?.price : 0),
              description: typeof ci.product === 'object' ? ci.product?.description : undefined,
            });
            const effectiveUnitPrice = pricing.sellingPrice > 0 ? pricing.sellingPrice : Number(ci.unit_price || ci.price || 0);
            const qty = Number(ci.quantity) || 1;
            const lineTot = (effectiveUnitPrice * qty).toFixed(2);
            return {
              id: ci.id || `oi_${idx}`,
              product: ci.product || {
                id: String(ci.product_id || `prod_${idx}`),
                name: ci.product_name || ci.name || 'Product',
                price: String(effectiveUnitPrice),
                primary_image_url: ci.image_url || null,
                average_rating: 0,
                review_count: 0,
                stock_quantity: 10,
                status: 'ACTIVE',
              },
              variant: typeof ci.variant === 'object' ? ci.variant : null,
              quantity: qty,
              unit_price: String(effectiveUnitPrice),
              line_total: lineTot,
            };
          }),
          delivery_address: overlay.delivery_address || null,
          delivery_method: 'DOVI Direct Delivery',
          subtotal: overlay.subtotal,
          delivery_fee:
            overlay.delivery_calculation.total_delivery_fee !== null
              ? String(overlay.delivery_calculation.total_delivery_fee)
              : '0',
          total:
            overlay.delivery_calculation.total_payable !== null
              ? String(overlay.delivery_calculation.total_payable)
              : overlay.subtotal,
          payment_status: 'PENDING_PAYMENT',
          payment_method: payload.payment_provider,
          tracking: [
            {
              status: 'PENDING_PAYMENT',
              location: 'Direct Delivery',
              description: overlay.delivery_calculation.requires_manual_quote
                ? 'Order received — awaiting delivery fee confirmation from DOVI logistics team.'
                : 'Order created and consolidated for direct dispatch.',
              timestamp: now,
            },
          ],
          can_cancel: true,
          can_request_refund: false,
          can_confirm_receipt: false,
          can_review: false,
          created_at: now,
          updated_at: now,
          shipments,
          shipment_count: shipments.length,
          delivery_calculation: overlay.delivery_calculation,
          requires_delivery_confirmation: overlay.delivery_calculation.requires_manual_quote,
          delivery_confirmation_status: overlay.delivery_calculation.requires_manual_quote
            ? 'PENDING_ADMIN_QUOTE'
            : 'NOT_REQUIRED',
          hub_fulfillment_status: overlay.delivery_calculation.requires_manual_quote
            ? 'AWAITING_DELIVERY_CONFIRMATION'
            : 'ORDER_PLACED',
          dispatch_origin: 'DOVI Direct Dispatch',
        };

        saveLocalOrder(fullOrder);
      }

      return data;
    } catch (err) {
      // If local session or manual quotation confirmation
      if (overlay && overlay.cart_snapshot) {
        let orderRef = `DOVI-${Date.now().toString().slice(-6)}`;
        let backendOrderId: string | null = null;
        const fallbackItems = overlay.cart_snapshot.items || [];
        const created = await createBackendOrderFallback(
          overlay.delivery_address,
          overlay.delivery_calculation.destination_city,
          overlay.delivery_calculation.destination_state,
          fallbackItems,
          {
            subtotal: overlay.subtotal,
            delivery_fee:
              overlay.delivery_calculation.total_delivery_fee !== null
                ? String(overlay.delivery_calculation.total_delivery_fee)
                : undefined,
            total_amount:
              overlay.delivery_calculation.total_payable !== null
                ? String(overlay.delivery_calculation.total_payable)
                : overlay.subtotal,
          }
        );
        if (created.orderRef) {
          orderRef = created.orderRef;
          backendOrderId = created.backendOrderId || null;
        }

        const addrStr = overlay.delivery_address
          ? `${overlay.delivery_address.address_line_1}, ${overlay.delivery_address.city}, ${overlay.delivery_address.state}`
          : `${overlay.delivery_calculation.destination_city}, ${overlay.delivery_calculation.destination_state}`;

        const shipments = buildOrderShipmentsFromCalculation(
          backendOrderId || orderRef,
          orderRef,
          overlay.delivery_calculation,
          addrStr
        );

        const now = new Date().toISOString();
        const localOrder: Order = {
          id: backendOrderId || orderRef,
          reference: orderRef,
          reference_code: orderRef,
          customer_id: userId,
          buyer_id: userId,
          buyer_email: userEmail,
          buyer_name: userName,
          status: 'PENDING_PAYMENT',
          items: fallbackItems.map((ci, idx) => {
            const pricing = resolveProductSellingPrice({
              id: ci.product_id || (typeof ci.product === 'object' ? ci.product?.id : undefined),
              name: ci.product_name || ci.name || (typeof ci.product === 'object' ? ci.product?.name : undefined),
              base_price: ci.price ?? ci.unit_price ?? (typeof ci.product === 'object' ? ci.product?.price : 0),
              price: ci.price ?? ci.unit_price ?? (typeof ci.product === 'object' ? ci.product?.price : 0),
              description: typeof ci.product === 'object' ? ci.product?.description : undefined,
            });
            const effectiveUnitPrice = pricing.sellingPrice > 0 ? pricing.sellingPrice : Number(ci.unit_price || ci.price || 0);
            const qty = Number(ci.quantity) || 1;
            const lineTot = (effectiveUnitPrice * qty).toFixed(2);
            return {
              id: ci.id || `oi_${idx}`,
              product: ci.product || {
                id: String(ci.product_id || `prod_${idx}`),
                name: ci.product_name || ci.name || 'Product',
                price: String(effectiveUnitPrice),
                primary_image_url: ci.image_url || null,
                average_rating: 0,
                review_count: 0,
                stock_quantity: 10,
                status: 'ACTIVE',
              },
              variant: typeof ci.variant === 'object' ? ci.variant : null,
              quantity: qty,
              unit_price: String(effectiveUnitPrice),
              line_total: lineTot,
            };
          }),
          delivery_address: overlay.delivery_address || null,
          delivery_method: 'DOVI Direct Delivery',
          subtotal: overlay.subtotal,
          delivery_fee:
            overlay.delivery_calculation.total_delivery_fee !== null
              ? String(overlay.delivery_calculation.total_delivery_fee)
              : '0',
          total:
            overlay.delivery_calculation.total_payable !== null
              ? String(overlay.delivery_calculation.total_payable)
              : overlay.subtotal,
          payment_status: 'PENDING_PAYMENT',
          payment_method: payload.payment_provider,
          tracking: [
            {
              status: 'PENDING_PAYMENT',
              location: 'Direct Delivery',
              description: overlay.delivery_calculation.requires_manual_quote
                ? 'Order received — awaiting delivery fee confirmation from DOVI logistics team.'
                : 'Order created and consolidated for direct dispatch.',
              timestamp: now,
            },
          ],
          can_cancel: true,
          can_request_refund: false,
          can_confirm_receipt: false,
          can_review: false,
          created_at: now,
          updated_at: now,
          shipments,
          shipment_count: shipments.length,
          delivery_calculation: overlay.delivery_calculation,
          requires_delivery_confirmation: overlay.delivery_calculation.requires_manual_quote,
          delivery_confirmation_status: overlay.delivery_calculation.requires_manual_quote
            ? 'PENDING_ADMIN_QUOTE'
            : 'NOT_REQUIRED',
          hub_fulfillment_status: overlay.delivery_calculation.requires_manual_quote
            ? 'AWAITING_DELIVERY_CONFIRMATION'
            : 'ORDER_PLACED',
          dispatch_origin: 'DOVI Direct Dispatch',
        };

        saveLocalOrder(localOrder);
        return { order_reference: orderRef };
      }
      throw normalizeApiError(err);
    }
  },

  /**
   * Submits an order that requires manual delivery confirmation / quotation (Section 10 & Test G)
   * without charging an unverified or zero delivery fee upfront.
   */
  submitOrderForManualDeliveryQuote: async (payload: {
    cart?: Cart;
    deliveryAddress?: Address;
    deliveryCalculation?: DeliveryCalculationResult;
    destination_state?: string;
    destination_city?: string;
    destination_address?: string;
    recipient_name?: string;
    recipient_phone?: string;
    items?: any[];
    delivery_calculation?: DeliveryCalculationResult;
  }): Promise<{ order_reference: string; reference: string; order: Order }> => {
    await syncDeliveryStoreFromServer();
    const calc = (payload.deliveryCalculation || payload.delivery_calculation)!;
    const rawItems = payload.cart?.items || payload.items || [];
    const resolvedAddress: Address = payload.deliveryAddress || {
      id: `addr_${Date.now()}`,
      label: 'Delivery Address',
      full_name: payload.recipient_name || 'Customer',
      phone: payload.recipient_phone || '',
      address_line_1: payload.destination_address || `${payload.destination_city || ''}, ${payload.destination_state || ''}`,
      address_line_2: null,
      city: payload.destination_city || calc.destination_city,
      state: payload.destination_state || calc.destination_state,
      country: 'Nigeria',
      postal_code: null,
      is_default: true,
    };
    const addrStr = `${resolvedAddress.address_line_1}, ${resolvedAddress.city}, ${resolvedAddress.state}`;

    let orderRef = `DOVI-MQ-${Date.now().toString().slice(-6)}`;
    let backendOrderId: string | null = null;
    const created = await createBackendOrderFallback(
      resolvedAddress,
      calc.destination_city,
      calc.destination_state,
      rawItems
    );
    if (created.orderRef) {
      orderRef = created.orderRef;
      backendOrderId = created.backendOrderId || null;
    }

    const shipments = buildOrderShipmentsFromCalculation(
      backendOrderId || orderRef,
      orderRef,
      calc,
      addrStr,
      resolvedAddress.full_name,
      resolvedAddress.phone
    );

    const currentUser = tokenStore.getUser<User>();
    const userId = currentUser?.id || undefined;
    const userEmail = currentUser?.email || (resolvedAddress as any)?.email || undefined;
    const userName = currentUser
      ? `${currentUser.first_name} ${currentUser.last_name || ''}`.trim()
      : (resolvedAddress.full_name || 'Customer');

    const now = new Date().toISOString();
    const order: Order = {
      id: backendOrderId || orderRef,
      reference: orderRef,
      reference_code: orderRef,
      customer_id: userId,
      buyer_id: userId,
      buyer_email: userEmail,
      buyer_name: userName,
      status: 'PENDING_PAYMENT',
      items: rawItems.map((ci: any, idx: number) => {
        const itemDisplay = resolveItemDisplay(ci);
        return {
        id: ci.id || `oi_${idx}`,
        product: ci.product || {
          id: String(ci.product_id || `prod_${idx}`),
          name: ci.product_name || ci.name || itemDisplay.name || 'Product',
          price: String(ci.unit_price || ci.price || '0'),
          primary_image_url: ci.image_url || itemDisplay.imageUrl || null,
          average_rating: 0,
              review_count: 0,
          stock_quantity: 10,
          status: 'ACTIVE',
        },
        variant: typeof ci.variant === 'object' ? ci.variant : null,
        quantity: ci.quantity,
        unit_price: String(ci.unit_price || ci.price || '0'),
        line_total: String(Number(ci.unit_price || ci.price || 0) * Number(ci.quantity || 1)),
      };
      }),
      delivery_address: resolvedAddress,
      delivery_method: 'DOVI Direct Delivery — Custom Quotation',
      subtotal: String(calc.product_subtotal),
      delivery_fee: '0',
      total: String(calc.product_subtotal),
      payment_status: 'AWAITING_DELIVERY_QUOTE',
      payment_method: null,
      tracking: [
        {
          status: 'PENDING_PAYMENT',
          location: 'Direct Delivery',
          description:
            'Delivery Confirmation Required: Order submitted for transport fee confirmation by DOVI logistics team.',
          timestamp: now,
        },
      ],
      can_cancel: true,
      can_request_refund: false,
      can_confirm_receipt: false,
      can_review: false,
      created_at: now,
      updated_at: now,
      shipments,
      shipment_count: shipments.length,
      delivery_calculation: calc,
      requires_delivery_confirmation: true,
      requires_manual_quote: true,
      delivery_confirmation_status: 'PENDING_ADMIN_QUOTE',
      hub_fulfillment_status: 'AWAITING_DELIVERY_CONFIRMATION',
      dispatch_origin: 'DOVI Direct Dispatch',
    };

    saveLocalOrder(order);
    return { order_reference: orderRef, reference: orderRef, order };
  },

  getDeliveryMethods: async (): Promise<
    Array<{ id: string; name: string; description: string; estimated_days: string; price: string }>
  > => {
    try {
      const { data } = await apiClient.get('/api/v1/checkout/delivery-methods/');
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },
};
