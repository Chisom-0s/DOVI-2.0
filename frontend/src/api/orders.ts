import { resolveOrderDisplay } from '@/utils/orderImageHelper';
// Orders API — /api/v1/orders/*
import apiClient, { normalizeApiError, tokenStore } from './client';
import { getLocalOrdersMap, saveLocalOrder } from './checkout';
import {
  syncPaymentsAndOrdersFromServer,
  getPaymentByOrderRef,
} from '@/services/orderPaymentSync';
import {
  syncDeliveryStoreFromServer,
  getOrderShipments,
  calculateOrderDelivery,
  buildOrderShipmentsFromCalculation,
  customerRespondToManualQuote,
} from '@/services/deliveryPricingService';
import { getSimplifiedCustomerOrderStatus } from '@/utils/orderStatus';
import {
  resolveAuthoritativeOrderPricing,
  alignShipmentsWithAuthoritativeOrder,
} from '@/utils/orderPricing';
import type { Order, OrderSummary, PaginatedResponse, User } from '@/types';

function enrichOrderWithShipments(order: Order, paymentEvidence?: any): Order {
  const ref = order.reference || (order as any).reference_code || order.id;
  let shipments = getOrderShipments(ref);
  if ((!shipments || shipments.length === 0) && order.id) {
    shipments = getOrderShipments(order.id);
  }
  if ((!shipments || shipments.length === 0) && Array.isArray(order.shipments) && order.shipments.length > 0) {
    shipments = order.shipments;
  }

  // If an existing order does not yet have persisted shipment records, synthesize them cleanly
  // from its items and actual delivery address (checking both delivery_address and shipping_* fields).
  if ((!shipments || shipments.length === 0) && Array.isArray(order.items) && order.items.length > 0) {
    const addrObj = typeof order.delivery_address === 'object' && order.delivery_address ? order.delivery_address : null;
    const destState =
      addrObj?.state ||
      (order as any).shipping_state ||
      (order as any).destination_state ||
      '';
    const destCity =
      addrObj?.city ||
      (order as any).shipping_city ||
      (order as any).destination_city ||
      '';
    const destLine1 =
      addrObj?.address_line_1 ||
      (order as any).shipping_address_line_1 ||
      (order as any).destination_address ||
      '';

    const calc = calculateOrderDelivery({
      destinationState: destState,
      destinationCity: destCity,
      dispatchOrigin: '',
      items: order.items.map((oi: any) => ({
        id: oi.id,
        product_id: String(oi.product?.id || oi.product_id || oi.id),
        product_name: oi.product?.name || oi.product_name || 'Order Item',
        variant_id: oi.variant?.id || oi.variant_id || null,
        variant_name: oi.variant?.name || oi.variant_name || null,
        quantity: oi.quantity,
        unit_price: Number(oi.unit_price || oi.product?.price || 0),
        delivery_classification: oi.product?.delivery_classification || oi.delivery_classification || 'SMALL_PARCEL',
        weight_kg: oi.product?.weight_kg ?? null,
        dimensions_cm: oi.product?.dimensions_cm ?? null,
        requires_special_handling: oi.product?.requires_special_handling ?? false,
        image_url: oi.product?.primary_image_url || oi.product?.image_url || oi.image_url || null,
      })),
    });

    const addrStr = [destLine1, destCity, destState].filter(Boolean).join(', ');
    shipments = buildOrderShipmentsFromCalculation(
      order.id || ref,
      ref,
      calc,
      addrStr
    );
  }

  const effectivePayment = paymentEvidence || (order as any).payment_evidence || getPaymentByOrderRef(ref);
  const statusInfo = getSimplifiedCustomerOrderStatus(
    order.status,
    effectivePayment?.status || order.payment_status
  );

  // Authoritative order status MUST NOT be reverted by stale local shipment status
  let effectiveStatus = order.status;
  if (statusInfo.isCancelled) {
    effectiveStatus = 'CANCELLED';
  } else if (statusInfo.isDelivered) {
    effectiveStatus = 'DELIVERED';
  } else if (statusInfo.isPaid && ['PENDING_PAYMENT', 'ORDER_PLACED', 'PENDING', ''].includes(String(effectiveStatus || '').toUpperCase())) {
    effectiveStatus = 'PAID';
  }

  const pricing = resolveAuthoritativeOrderPricing(order, shipments || [], effectivePayment);
  const alignedShipments = alignShipmentsWithAuthoritativeOrder(
    shipments || [],
    pricing.deliveryFee,
    statusInfo
  );

  const anyRequiresQuote = alignedShipments.some(
    (s) => s.requires_manual_quote && s.manual_quote_status === 'PENDING_ADMIN_QUOTE'
  );
  const anyFeeConfirmed = alignedShipments.some((s) => s.status === 'DELIVERY_FEE_CONFIRMED');

  let confirmationStatus = order.delivery_confirmation_status || 'NOT_REQUIRED';
  if (pricing.requiresManualQuote || anyRequiresQuote) {
    confirmationStatus = 'PENDING_ADMIN_QUOTE';
  } else if (anyFeeConfirmed) {
    confirmationStatus = 'QUOTED_AWAITING_CUSTOMER';
  }

  const resolvedPaymentStatus = statusInfo.isPaid
    ? 'PAID'
    : effectivePayment?.status || order.payment_status || 'PENDING_PAYMENT';

  return {
    ...order,
    status: effectiveStatus,
    payment_status: resolvedPaymentStatus,
    subtotal: String(pricing.subtotal),
    delivery_fee: pricing.deliveryFee !== null ? String(pricing.deliveryFee) : order.delivery_fee,
    total: String(pricing.total),
    shipments: alignedShipments,
    shipment_count: alignedShipments.length || 1,
    requires_manual_quote: pricing.requiresManualQuote,
    requires_delivery_confirmation: pricing.requiresManualQuote || anyFeeConfirmed,
    delivery_confirmation_status: confirmationStatus,
    dispatch_origin: 'Onitsha',
  };
}

export const ordersApi = {
  list: async (page?: number): Promise<PaginatedResponse<OrderSummary>> => {
    await syncDeliveryStoreFromServer();
    await syncPaymentsAndOrdersFromServer().catch(() => {});

    const currentUser = tokenStore.getUser<User>();
    const uId = currentUser ? String(currentUser.id).trim() : '';
    const uEmail = currentUser ? String(currentUser.email).toLowerCase().trim() : '';

    const isUserOrder = (order: any): boolean => {
      if (!currentUser) return true; // Guest or unauthenticated fallback
      const cId = String(order.customer_id || order.buyer_id || order.buyer?.id || order.user_id || '').trim();
      const cEmail = String(order.buyer_email || order.buyer?.email || order.email || order.delivery_address?.email || '').toLowerCase().trim();

      if (uId && cId && cId === uId) return true;
      if (uEmail && cEmail && cEmail === uEmail) return true;

      // If order in local storage has neither customer_id nor buyer_email, claim it for this active session
      if (!cId && !cEmail) {
        order.customer_id = uId;
        order.buyer_id = uId;
        order.buyer_email = uEmail;
        return true;
      }
      return false;
    };

    const localOrders = Object.values(getLocalOrdersMap());
    const uniqueLocalMap = new Map<string, Order>();
    for (const lo of localOrders) {
      if (isUserOrder(lo)) {
        uniqueLocalMap.set(lo.reference, enrichOrderWithShipments(lo));
      }
    }

    try {
      const { data } = await apiClient.get('/api/v1/orders/', {
        params: {
          page,
          customer_id: uId || undefined,
          buyer_email: uEmail || undefined,
        },
      });
      const results: any[] = Array.isArray(data?.results) ? data.results : [];

      // Index backend results by reference so authoritative backend status & payment_status
      // always update any locally cached order when admin approves payment or marks delivered.
      const serverByRef = new Map<string, any>();
      for (const r of results) {
        const ref = r.reference || r.reference_code || r.order_reference || r.id;
        if (ref) serverByRef.set(String(ref), r);
      }

      const seenRefs = new Set<string>();
      const merged: OrderSummary[] = [];

      // Include local scoped orders first, merged with latest authoritative backend status
      for (const lo of uniqueLocalMap.values()) {
        const ref = lo.reference || lo.id;
        seenRefs.add(ref);
        const serverMatch = serverByRef.get(String(ref));
        const payment = getPaymentByOrderRef(ref) || serverMatch?.payment_evidence || (lo as any).payment_evidence || null;
        const mergedRaw: Order = serverMatch
          ? enrichOrderWithShipments(
              {
                ...lo,
                status: serverMatch.status || lo.status,
                payment_status: serverMatch.payment_status || lo.payment_status,
              },
              payment
            )
          : lo;

        const items = mergedRaw.items || [];
        const display = resolveOrderDisplay(mergedRaw);
        const productNames = display.allNames.length > 0 ? display.allNames : items.map((i: any) => i.product?.name || i.product_name || i.name).filter(Boolean);
        const productImages = display.allImages;

        merged.push({
          id: mergedRaw.id || ref,
          reference: mergedRaw.reference,
          reference_code: mergedRaw.reference,
          order_reference: mergedRaw.reference,
          customer_id: mergedRaw.customer_id || uId || undefined,
          buyer_id: mergedRaw.buyer_id || uId || undefined,
          buyer_email: mergedRaw.buyer_email || uEmail || undefined,
          buyer_name: mergedRaw.buyer_name || undefined,
          status: mergedRaw.status,
          payment_status: mergedRaw.payment_status,
          fulfillment_status: mergedRaw.status,
          payment_evidence: payment,
          item_count: items.reduce((sum, i) => sum + (i.quantity || 1), 0),
          items,
          product_names: productNames,
          product_images: productImages,
          total: mergedRaw.total,
          created_at: mergedRaw.created_at || new Date().toISOString(),
        });
      }

      // Merge server results not in local cache (also scoped to user)
      for (const r of results) {
        if (!isUserOrder(r)) continue;
        const ref = r.reference || r.reference_code || r.order_reference || r.id;
        if (!seenRefs.has(ref)) {
          seenRefs.add(ref);
          const payment = getPaymentByOrderRef(ref) || r.payment_evidence || null;
          const enrichedServer = enrichOrderWithShipments(
            {
              ...r,
              id: r.id || ref,
              reference: ref,
              reference_code: ref,
            },
            payment
          );

          const items = enrichedServer.items || [];
          const display = resolveOrderDisplay(enrichedServer);
          const productNames = display.allNames.length > 0 ? display.allNames : (r.product_names || items.map((i: any) => i.product?.name || i.name).filter(Boolean));
          const productImages = display.allImages;

          merged.push({
            ...enrichedServer,
            id: enrichedServer.id || ref,
            reference: ref,
            reference_code: ref,
            order_reference: ref,
            customer_id: r.customer_id || uId || undefined,
            buyer_id: r.buyer_id || uId || undefined,
            buyer_email: r.buyer_email || uEmail || undefined,
            status: enrichedServer.status,
            payment_status: enrichedServer.payment_status,
            fulfillment_status: enrichedServer.status,
            payment_evidence: payment,
            item_count: r.item_count || items.reduce((sum: number, i: any) => sum + (i.quantity || 1), 0),
            items,
            product_names: productNames,
            product_images: productImages,
            total: enrichedServer.total,
          });
        }
      }

      // Sort descending (newest first)
      merged.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

      return {
        count: Math.max(data?.count || 0, merged.length),
        next: data?.next || null,
        previous: data?.previous || null,
        results: merged,
      };
    } catch {
      // Graceful fallback to local scoped orders
      const localSummaries: OrderSummary[] = Array.from(uniqueLocalMap.values()).map((lo) => {
        const ref = lo.reference || lo.id;
        const payment = getPaymentByOrderRef(ref);
        const pStatus =
          payment?.status === 'VERIFIED'
            ? 'PAID'
            : payment?.status || lo.payment_status || 'PENDING_PAYMENT';
        const items = lo.items || [];
        const productNames = items
          .map((i: any) => i.product?.name || i.product_name || i.name)
          .filter(Boolean);
        const productImages = items
          .map((i: any) => i.product?.primary_image_url || i.product?.image_url || i.image_url)
          .filter(Boolean);

        return {
          id: lo.id || ref,
          reference: lo.reference,
          reference_code: lo.reference,
          order_reference: lo.reference,
          customer_id: lo.customer_id || uId || undefined,
          buyer_id: lo.buyer_id || uId || undefined,
          buyer_email: lo.buyer_email || uEmail || undefined,
          buyer_name: lo.buyer_name || undefined,
          status: lo.status,
          payment_status: pStatus,
          fulfillment_status: lo.hub_fulfillment_status || lo.status,
          payment_evidence: payment || null,
          item_count: items.reduce((sum, i) => sum + (i.quantity || 1), 0),
          items,
          product_names: productNames,
          product_images: productImages,
          total: lo.total,
          created_at: lo.created_at || new Date().toISOString(),
        };
      });

      localSummaries.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

      return {
        count: localSummaries.length,
        next: null,
        previous: null,
        results: localSummaries,
      };
    }
  },

  getByRef: async (ref: string): Promise<Order> => {
    await syncDeliveryStoreFromServer();
    await syncPaymentsAndOrdersFromServer().catch(() => {});
    let payment: any = getPaymentByOrderRef(ref);

    let rawOrder: any = null;
    try {
      const { data } = await apiClient.get(`/api/v1/orders/${ref}/`);
      rawOrder = data;
    } catch (err) {
      const localMap = getLocalOrdersMap();
      const match = localMap[ref] || Object.values(localMap).find(
        (o: any) => o && (o.reference === ref || o.id === ref || o.reference_code === ref || o.order_reference === ref)
      );
      if (match) {
        rawOrder = match;
      } else {
        throw normalizeApiError(err);
      }
    }

    // Fetch live payment evidence from backend if not present locally (cross-domain sync)
    if (!payment || (payment.status !== 'VERIFIED' && payment.status !== 'PAID')) {
      try {
        const orderRefKey = rawOrder?.reference || rawOrder?.reference_code || ref;
        const { data: remotePayment } = await apiClient.get(
          `/api/v1/payments/evidence/?order_reference=${encodeURIComponent(orderRefKey)}`
        );
        if (remotePayment && (remotePayment.status || remotePayment.amount)) {
          payment = remotePayment;
        }
      } catch {}
    }

    // Merge local checkout metadata (e.g. delivery_calculation / address) without overriding backend status
    const localMap = getLocalOrdersMap();
    const localMatch =
      localMap[ref] ||
      localMap[rawOrder?.reference] ||
      localMap[rawOrder?.reference_code];
    const mergedRawOrder = localMatch
      ? {
          ...localMatch,
          ...rawOrder,
          status: rawOrder.status || localMatch.status,
          payment_status: rawOrder.payment_status || localMatch.payment_status,
          delivery_calculation: rawOrder.delivery_calculation || localMatch.delivery_calculation,
          delivery_address:
            typeof rawOrder.delivery_address === 'object' && rawOrder.delivery_address
              ? rawOrder.delivery_address
              : localMatch.delivery_address || rawOrder.delivery_address,
        }
      : rawOrder;

    const enriched = enrichOrderWithShipments(mergedRawOrder, payment);
    if (payment) {
      (enriched as any).payment_evidence = payment;
    }
    return enriched;
  },

  respondToDeliveryQuote: async (
    ref: string,
    shipmentIdOrAccepted: string | boolean,
    acceptedMaybe?: boolean
  ): Promise<Order> => {
    await syncDeliveryStoreFromServer();
    const accepted =
      typeof shipmentIdOrAccepted === 'boolean' ? shipmentIdOrAccepted : Boolean(acceptedMaybe);
    const { status } = customerRespondToManualQuote(ref, accepted);
    const localOrder = getLocalOrdersMap()[ref];
    if (localOrder) {
      localOrder.delivery_confirmation_status = status;
      saveLocalOrder(localOrder);
    }
    return ordersApi.getByRef(ref);
  },

  cancel: async (ref: string): Promise<Order> => {
    try {
      const { data } = await apiClient.post(`/api/v1/orders/${ref}/cancel/`);
      return enrichOrderWithShipments(data);
    } catch (err) {
      const localOrder = getLocalOrdersMap()[ref];
      if (localOrder) {
        localOrder.status = 'CANCELLED';
        localOrder.can_cancel = false;
        saveLocalOrder(localOrder);
        return enrichOrderWithShipments(localOrder);
      }
      throw normalizeApiError(err);
    }
  },

  confirmReceipt: async (ref: string): Promise<Order> => {
    try {
      const { data } = await apiClient.post(`/api/v1/orders/${ref}/confirm-receipt/`);
      return enrichOrderWithShipments(data);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getTracking: async (ref: string) => {
    try {
      const { data } = await apiClient.get(`/api/v1/orders/${ref}/tracking/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },
};
