import apiClient from '@/api/client';
import type {
  LaunchGiveawayPromotion,
  GiveawayClaim,
  GiveawayStatus,
} from '@/types';

export const DEFAULT_LAUNCH_GIVEAWAY_PROMOTION: LaunchGiveawayPromotion = {
  id: 'promo-launch-earpod-2026',
  name: 'DOVI Launch Giveaway',
  headline: 'SHOP ₦30,000 OR MORE AND GET A FREE EARPOD!',
  subheadline: 'Limited gifts available. Offer ends 20 December 2026.',
  status: 'ACTIVE',
  qualifying_subtotal: 30000,
  gift_item: {
    id: 'promo-gift-earpod-2026',
    product_id: 'promo-gift-earpod-2026',
    name: 'DOVI Free EarPod (Launch Edition)',
    description: 'Complimentary DOVI Wireless EarPod with high-definition audio and charging case.',
    price: '0.00',
    unit_price: '0.00',
    quantity: 1,
    line_total: '0.00',
    is_promotional_gift: true,
    sku: 'DOV-GIFT-EARPOD-2026',
    image_url: 'https://images.unsplash.com/photo-1590658268037-6bf12165a8df?auto=format&fit=crop&w=600&q=80',
  },
  initial_stock: 20,
  total_stock: 20,
  max_allowed_stock: 50,
  available_stock: 20,
  reserved_stock: 0,
  confirmed_stock: 0,
  released_reservations_count: 0,
  start_date: '2026-11-22T00:00:00Z',
  end_date: '2026-12-20T23:59:59Z',
  max_per_customer: 1,
  first_display_delay_seconds: 12,
  repeat_frequency_hours: 4,
  display_limit_per_customer: 3,
  close_suppression_hours: 4,
  stop_permanently_on_claim: true,
  user_has_claimed: false,
  impressions: 0,
  unique_reach: 0,
  claim_clicks: 0,
  claims: [],
  updated_at: '2026-11-22T20:00:00Z',
};

const STORAGE_KEY = 'dovi_launch_giveaway_db';
const CLAIMED_GLOBAL_KEY = 'dovi_giveaway_claimed';
const CLAIMED_USERS_KEY = 'dovi_giveaway_claimed_users';

export interface GiveawayClaimIdentity {
  userId?: string | null;
  email?: string | null;
}

function getIdentityTokens(identity?: GiveawayClaimIdentity): string[] {
  const tokens: string[] = [];
  const uid = identity?.userId ? String(identity.userId).trim() : '';
  const email = identity?.email ? String(identity.email).trim().toLowerCase() : '';
  if (uid) tokens.push(`user:${uid}`);
  if (email) tokens.push(`email:${email}`);
  return tokens;
}

function readClaimedUsers(): string[] {
  try {
    const raw = localStorage.getItem(CLAIMED_USERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(String);
    }
  } catch {}
  return [];
}

export function hasUserClaimedGiveawayLocally(identity?: GiveawayClaimIdentity): boolean {
  try {
    const tokens = getIdentityTokens(identity);
    if (tokens.length > 0) {
      const claimedUsers = readClaimedUsers();
      return tokens.some((t) => claimedUsers.includes(t));
    }
    return localStorage.getItem(CLAIMED_GLOBAL_KEY) === 'true';
  } catch {
    return false;
  }
}

export function markGiveawayClaimedLocally(identity?: GiveawayClaimIdentity): void {
  try {
    const tokens = getIdentityTokens(identity);
    if (tokens.length > 0) {
      const existing = readClaimedUsers();
      const merged = Array.from(new Set([...existing, ...tokens]));
      localStorage.setItem(CLAIMED_USERS_KEY, JSON.stringify(merged));
    } else {
      localStorage.setItem(CLAIMED_GLOBAL_KEY, 'true');
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dovi-giveaway-claimed', { detail: { claimed: true } }));
    }
  } catch {}
}

export function clearGiveawayClaimLocally(identity?: GiveawayClaimIdentity): void {
  try {
    const tokens = getIdentityTokens(identity);
    if (tokens.length > 0) {
      const filtered = readClaimedUsers().filter((t) => !tokens.includes(t));
      localStorage.setItem(CLAIMED_USERS_KEY, JSON.stringify(filtered));
    } else {
      localStorage.removeItem(CLAIMED_GLOBAL_KEY);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dovi-giveaway-claimed', { detail: { claimed: false } }));
    }
  } catch {}
}

export function computeGiveawayStatus(promo: LaunchGiveawayPromotion): GiveawayStatus {
  if (promo.status === 'DISABLED') return 'DISABLED';
  if (promo.status === 'PAUSED') return 'PAUSED';
  const now = new Date();
  const start = new Date(promo.start_date);
  const end = new Date(promo.end_date);

  if (now < start) return 'SCHEDULED';
  if (now > end) return 'EXPIRED';
  if (promo.available_stock <= 0) return 'OUT_OF_STOCK';
  return 'ACTIVE';
}

export function getLocalGiveawayPromotion(): LaunchGiveawayPromotion {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.id) {
        parsed.status = computeGiveawayStatus(parsed);
        return parsed;
      }
    }
  } catch {}
  return { ...DEFAULT_LAUNCH_GIVEAWAY_PROMOTION };
}

export function saveLocalGiveawayPromotion(promo: LaunchGiveawayPromotion): void {
  try {
    promo.status = computeGiveawayStatus(promo);
    promo.updated_at = new Date().toISOString();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(promo));
    // Dispatch local event for real-time reactive sync across components
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dovi-giveaway-updated', { detail: promo }));
    }
  } catch {}
}

export async function fetchAuthoritativeGiveawayPromotion(): Promise<LaunchGiveawayPromotion> {
  try {
    const { data } = await apiClient.get('/api/v1/promotions/giveaway/');
    const remote = data?.promo || data;
    if (remote && (remote.qualifying_subtotal !== undefined || remote.status)) {
      const promo: LaunchGiveawayPromotion = {
        ...DEFAULT_LAUNCH_GIVEAWAY_PROMOTION,
        ...remote,
      };
      promo.status = computeGiveawayStatus(promo);
      saveLocalGiveawayPromotion(promo);
      return promo;
    }
  } catch {}

  // Fallback to local store
  return getLocalGiveawayPromotion();
}

export async function pushAuthoritativeGiveawayPromotion(promo: LaunchGiveawayPromotion): Promise<void> {
  saveLocalGiveawayPromotion(promo);
  try {
    const { data } = await apiClient.post('/api/v1/admin/promotions/giveaway/', promo);
    if (data && (data.qualifying_subtotal !== undefined || data.status)) {
      saveLocalGiveawayPromotion({
        ...DEFAULT_LAUNCH_GIVEAWAY_PROMOTION,
        ...data,
      });
    }
  } catch {}
}

/**
 * Checks if an order or customer qualifies for the giveaway.
 * Evaluates product subtotal (excluding delivery fee and free gifts).
 */
export function checkCustomerGiveawayEligibility(params: {
  productSubtotal: number;
  customerId?: string;
  customerEmail?: string;
  customerPhone?: string;
  promo?: LaunchGiveawayPromotion;
}): { eligible: boolean; reason?: string; promo: LaunchGiveawayPromotion } {
  const promo = params.promo || getLocalGiveawayPromotion();
  const effectiveStatus = computeGiveawayStatus(promo);

  if (effectiveStatus === 'DISABLED') {
    return { eligible: false, reason: 'Promotion is currently disabled.', promo };
  }
  if (effectiveStatus === 'EXPIRED') {
    return { eligible: false, reason: 'Promotion has ended on 20 December 2026.', promo };
  }
  if (effectiveStatus === 'SCHEDULED') {
    return { eligible: false, reason: 'Promotion has not started yet.', promo };
  }
  if (effectiveStatus === 'OUT_OF_STOCK' || promo.available_stock <= 0) {
    return { eligible: false, reason: 'All promotional gifts have been claimed.', promo };
  }

  // Minimum qualifying product subtotal check
  if (params.productSubtotal < promo.qualifying_subtotal) {
    const diff = promo.qualifying_subtotal - params.productSubtotal;
    return {
      eligible: false,
      reason: `Add ₦${diff.toLocaleString()} more in products to unlock a FREE EarPod!`,
      promo,
    };
  }

  // Check 1 gift per customer rule (authoritative backend flag + local claimed state + admin claims list)
  if (
    promo.user_has_claimed ||
    hasUserClaimedGiveawayLocally({ userId: params.customerId, email: params.customerEmail })
  ) {
    return {
      eligible: false,
      reason: 'You have already claimed your complimentary Launch Giveaway EarPod (Limit 1 per customer).',
      promo,
    };
  }

  const cleanPhone = (params.customerPhone || '').replace(/[^0-9]/g, '');
  const cleanEmail = (params.customerEmail || '').trim().toLowerCase();
  const existingClaim = (promo.claims || []).find((c) => {
    if (c.status === 'RELEASED' || c.is_test) return false; // Released or test reservations do not block customer
    const matchId = Boolean(params.customerId && c.customer_id && c.customer_id === params.customerId);
    const matchEmail = Boolean(cleanEmail && c.customer_email && c.customer_email.trim().toLowerCase() === cleanEmail);
    const matchPhone = Boolean(cleanPhone && cleanPhone.length >= 10 && c.customer_phone && c.customer_phone.replace(/[^0-9]/g, '') === cleanPhone);
    return matchId || matchEmail || matchPhone;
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

/**
 * Concurrency-safe authoritative reservation of one giveaway gift.
 */
export async function reserveGiveawayGift(params: {
  orderReference: string;
  productSubtotal: number;
  customerId?: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  isTest?: boolean;
}): Promise<{ success: boolean; claim?: GiveawayClaim; error?: string }> {
  const promo = await fetchAuthoritativeGiveawayPromotion();

  const eligibility = checkCustomerGiveawayEligibility({
    productSubtotal: params.productSubtotal,
    customerId: params.customerId,
    customerEmail: params.customerEmail,
    customerPhone: params.customerPhone,
    promo,
  });

  if (!eligibility.eligible && !params.isTest) {
    return { success: false, error: eligibility.reason || 'Not eligible for giveaway.' };
  }

  if (promo.available_stock <= 0) {
    return { success: false, error: 'Promotional EarPod stock is exhausted.' };
  }

  const normRef = String(params.orderReference || '').trim();
  try {
    const { data } = await apiClient.post('/api/v1/promotions/giveaway/reserve/', {
      order_reference: normRef,
      subtotal: params.productSubtotal,
      customer_name: params.customerName || '',
      customer_email: params.customerEmail || '',
      customer_phone: params.customerPhone || '',
      is_test: Boolean(params.isTest),
    });

    if (data?.promotion) {
      saveLocalGiveawayPromotion({
        ...DEFAULT_LAUNCH_GIVEAWAY_PROMOTION,
        ...data.promotion,
      });
    }

    if (!params.isTest) {
      markGiveawayClaimedLocally({
        userId: params.customerId,
        email: params.customerEmail,
      });
    }

    const claim: GiveawayClaim = {
      id: data?.claim_id || `claim-${Date.now()}`,
      customer_id: params.customerId,
      customer_name: params.customerName,
      customer_email: params.customerEmail,
      customer_phone: params.customerPhone,
      order_reference: normRef,
      status: 'RESERVED',
      reserved_at: new Date().toISOString(),
      confirmed_at: null,
      released_at: null,
      release_reason: null,
      is_test: Boolean(params.isTest),
    };

    return { success: true, claim };
  } catch (err: any) {
    const backendError = err?.response?.data?.error || err?.message || 'Failed to reserve giveaway gift.';
    if (!params.isTest && String(backendError).toLowerCase().includes('already claimed')) {
      markGiveawayClaimedLocally({
        userId: params.customerId,
        email: params.customerEmail,
      });
    }
    return { success: false, error: backendError };
  }
}

/**
 * Releases a reserved gift back to available stock.
 */
export async function releaseGiveawayReservation(params: {
  orderReference: string;
  reason: string;
  customerId?: string;
  customerEmail?: string;
  isTest?: boolean;
}): Promise<boolean> {
  try {
    const { data } = await apiClient.post('/api/v1/promotions/giveaway/release/', {
      order_reference: String(params.orderReference || '').trim(),
      reason: params.reason,
    });
    if (data?.promotion) {
      saveLocalGiveawayPromotion({
        ...DEFAULT_LAUNCH_GIVEAWAY_PROMOTION,
        ...data.promotion,
      });
    }
    if (data?.released && !params.isTest) {
      clearGiveawayClaimLocally({
        userId: params.customerId,
        email: params.customerEmail,
      });
    }
    return Boolean(data?.released);
  } catch {
    return false;
  }
}

/**
 * Confirms a reserved gift allocation when order payment is verified.
 */
export async function confirmGiveawayReservation(params: {
  orderReference: string;
  isTest?: boolean;
}): Promise<boolean> {
  const promo = await fetchAuthoritativeGiveawayPromotion();
  const normRef = params.orderReference.toUpperCase().trim();

  const claim = promo.claims.find(
    (c) => c.order_reference.toUpperCase().trim() === normRef && c.status === 'RESERVED'
  );

  if (!claim) return false;

  claim.status = 'CONFIRMED';
  claim.confirmed_at = new Date().toISOString();

  if (!params.isTest) {
    promo.reserved_stock = Math.max(0, promo.reserved_stock - 1);
    promo.confirmed_stock = promo.confirmed_stock + 1;
    await pushAuthoritativeGiveawayPromotion(promo);
  }

  return true;
}

/**
 * Admin: updates promotional stock, status, qualifying subtotal, and dates.
 * Enforces the strict 50 unit maximum.
 */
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
  const promo = await fetchAuthoritativeGiveawayPromotion();

  // Validate total_stock against maximum planned stock of 50
  if (params.total_stock !== undefined) {
    if (params.total_stock > 50) {
      return {
        success: false,
        error: 'Promotional stock cannot exceed the maximum configured limit of 50 units.',
      };
    }
    const minRequired = promo.reserved_stock + promo.confirmed_stock;
    if (params.total_stock < minRequired) {
      return {
        success: false,
        error: `Cannot reduce total stock below currently allocated units (${minRequired} units reserved/confirmed).`,
      };
    }
    promo.total_stock = params.total_stock;
    promo.available_stock = params.total_stock - minRequired;
  }

  if (params.status !== undefined) promo.status = params.status;
  if (params.qualifying_subtotal !== undefined) promo.qualifying_subtotal = Math.max(0, params.qualifying_subtotal);
  if (params.start_date !== undefined) promo.start_date = params.start_date;
  if (params.end_date !== undefined) promo.end_date = params.end_date;
  if (params.headline !== undefined) promo.headline = params.headline;
  if (params.first_display_delay_seconds !== undefined) promo.first_display_delay_seconds = params.first_display_delay_seconds;
  if (params.repeat_frequency_hours !== undefined) promo.repeat_frequency_hours = params.repeat_frequency_hours;
  if (params.display_limit_per_customer !== undefined) promo.display_limit_per_customer = params.display_limit_per_customer;
  if (params.close_suppression_hours !== undefined) promo.close_suppression_hours = params.close_suppression_hours;
  if (params.stop_permanently_on_claim !== undefined) promo.stop_permanently_on_claim = params.stop_permanently_on_claim;
  if (params.impressions !== undefined) promo.impressions = params.impressions;
  if (params.unique_reach !== undefined) promo.unique_reach = params.unique_reach;
  if (params.claim_clicks !== undefined) promo.claim_clicks = params.claim_clicks;

  promo.status = computeGiveawayStatus(promo);
  await pushAuthoritativeGiveawayPromotion(promo);
  return { success: true, promo };
}
