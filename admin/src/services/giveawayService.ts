import apiClient, { normalizeApiError } from '@/api/client';
import type {
  LaunchGiveawayPromotion,
  GiveawayClaim,
  GiveawayStatus,
} from '@/types';

let memoryGiveaway: LaunchGiveawayPromotion | null = null;

export function computeGiveawayStatus(promo: LaunchGiveawayPromotion): GiveawayStatus {
  if (promo.status === 'DISABLED') return 'DISABLED';
  if (promo.status === 'PAUSED') return 'PAUSED';
  const now = new Date();
  const start = new Date(promo.start_date);
  const end = new Date(promo.end_date);
  if (!isNaN(start.getTime()) && now < start) return 'SCHEDULED';
  if (!isNaN(end.getTime()) && now > end) return 'EXPIRED';
  if (promo.available_stock <= 0) return 'OUT_OF_STOCK';
  return 'ACTIVE';
}

export function getLocalGiveawayPromotion(): LaunchGiveawayPromotion | null {
  return memoryGiveaway;
}

export async function fetchAuthoritativeGiveawayPromotion(): Promise<LaunchGiveawayPromotion> {
  try {
    const { data } = await apiClient.get<LaunchGiveawayPromotion>('/api/v1/admin/promotions/giveaway/');
    const promo = { ...data, status: computeGiveawayStatus(data) };
    memoryGiveaway = promo;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dovi-giveaway-updated', { detail: promo }));
    }
    return promo;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function pushAuthoritativeGiveawayPromotion(promo: Partial<LaunchGiveawayPromotion>): Promise<LaunchGiveawayPromotion> {
  try {
    const { data } = await apiClient.post<LaunchGiveawayPromotion>('/api/v1/admin/promotions/giveaway/', promo);
    memoryGiveaway = data;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dovi-giveaway-updated', { detail: data }));
    }
    return data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export function checkCustomerGiveawayEligibility(params: {
  productSubtotal: number;
  customerId?: string;
  customerPhone?: string;
  promo?: LaunchGiveawayPromotion;
}): { eligible: boolean; reason?: string; promo: LaunchGiveawayPromotion | null } {
  const promo = params.promo || memoryGiveaway;
  if (!promo) {
    return { eligible: false, reason: 'Giveaway configuration unavailable.', promo: null };
  }
  const effectiveStatus = computeGiveawayStatus(promo);
  if (effectiveStatus === 'DISABLED') return { eligible: false, reason: 'Promotion is currently disabled.', promo };
  if (effectiveStatus === 'EXPIRED') return { eligible: false, reason: 'Promotion has ended.', promo };
  if (effectiveStatus === 'SCHEDULED') return { eligible: false, reason: 'Promotion has not started yet.', promo };
  if (effectiveStatus === 'OUT_OF_STOCK' || promo.available_stock <= 0) {
    return { eligible: false, reason: 'All promotional gifts have been claimed.', promo };
  }
  if (params.productSubtotal < promo.qualifying_subtotal) {
    const diff = promo.qualifying_subtotal - params.productSubtotal;
    return {
      eligible: false,
      reason: `Add ₦${diff.toLocaleString()} more in products to unlock a FREE EarPod!`,
      promo,
    };
  }
  const cleanPhone = (params.customerPhone || '').replace(/[^0-9]/g, '');
  const existingClaim = (promo.claims || []).find((c) => {
    if (c.status === 'RELEASED') return false;
    const matchId = Boolean(params.customerId && c.customer_id && c.customer_id === params.customerId);
    const matchPhone = Boolean(cleanPhone && cleanPhone.length >= 10 && c.customer_phone && c.customer_phone.replace(/[^0-9]/g, '') === cleanPhone);
    return matchId || matchPhone;
  });
  if (existingClaim) {
    return {
      eligible: false,
      reason: 'You have already claimed your complimentary Launch Giveaway EarPod (Limit 1 per customer).',
      promo,
    };
  }
  return { eligible: true, promo };
}

export async function reserveGiveawayGift(params: {
  orderReference: string;
  productSubtotal: number;
  customerId?: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  isTest?: boolean;
}): Promise<{ success: boolean; claim?: GiveawayClaim; error?: string }> {
  try {
    const { data } = await apiClient.post('/api/v1/promotions/giveaway/reserve/', {
      order_reference: params.orderReference,
      subtotal: params.productSubtotal,
      customer_id: params.customerId,
      customer_name: params.customerName,
      customer_email: params.customerEmail,
      customer_phone: params.customerPhone,
      is_test: Boolean(params.isTest),
    });
    if (data?.promotion) memoryGiveaway = data.promotion;
    return { success: true, claim: data };
  } catch (err: any) {
    const normalized = normalizeApiError(err);
    return { success: false, error: normalized.message || 'Failed to reserve giveaway gift.' };
  }
}

export async function releaseGiveawayReservation(params: {
  orderReference: string;
  reason: string;
}): Promise<boolean> {
  try {
    const { data } = await apiClient.post('/api/v1/promotions/giveaway/release/', {
      order_reference: params.orderReference,
      reason: params.reason,
    });
    if (data?.promotion) memoryGiveaway = data.promotion;
    return Boolean(data?.released);
  } catch {
    return false;
  }
}

export async function updateAdminGiveawayConfig(params: {
  status?: GiveawayStatus;
  total_stock?: number;
  qualifying_subtotal?: number;
  start_date?: string;
  end_date?: string;
  headline?: string;
  first_display_delay_seconds?: number;
  repeat_frequency_hours?: number;
  display_limit_per_customer?: number;
  close_suppression_hours?: number;
  stop_permanently_on_claim?: boolean;
  impressions?: number;
  unique_reach?: number;
  claim_clicks?: number;
}): Promise<{ success: boolean; promo?: LaunchGiveawayPromotion; error?: string }> {
  try {
    const updated = await pushAuthoritativeGiveawayPromotion(params);
    return { success: true, promo: updated };
  } catch (err) {
    const normalized = normalizeApiError(err);
    return { success: false, error: normalized.message || 'Failed to update giveaway configuration.' };
  }
}
