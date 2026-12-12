import apiClient, { normalizeApiError } from './client';
import { adminCache } from '@/services/adminCache';
import { normalizeUrl } from '@/utils/image';
import { computeAnalytics } from '@/services/analyticsAggregator';
import type {
  AnalyticsRange,
  AnalyticsOverviewResult,
  AnalyticsSourceStatus,
} from '@/services/analyticsAggregator';
import {
  listMainCategories,
  syncCategoriesFromServer,
  enrichProductWithCategory,
  doesProductMatchCategoryFilter,
  createSubcategory,
  updateMainCategory,
  updateSubcategory,
  deleteSubcategory,
  deleteMainCategory,
  findMainCategory,
  findSubcategory,
  mapCategoryToDatabaseUuid,
  isCategoryUuid,
  setCachedBackendCategories,
  getCachedBackendCategories,
  slugifyCategoryName,
} from '@/services/categoryService';
import type { DatabaseCategoryRecord } from '@/services/categoryService';
import type {
  PaginatedResponse,
  User,
  AdminCreateUserPayload,
  AdminUpdateUserPayload,
  Vendor,
  ProductSummary,
  Category,
  Order,
  OrderSummary,
  Payment,
  Refund,
  Review,
  AuditLog,
  HomepageBanner,
  HomepageSection,
  Save2OwnGoal,
  Save2OwnContribution,
  PaymentAccount,
  PaymentAccountType,
  MinimumOrderSettings,
  PaymentSession,
  AdminSave2OwnParticipant,
  Save2OwnUnlockCode,
  Save2OwnUnlockConfig,
  Save2OwnIdentityAuditLog,
  PaymentAccountAuditLog,
  Save2OwnRefund,
  Save2OwnDashboardMetrics,
  EmailLog,
  EmailMetrics,
  EmailConfigData,
  SendTestEmailPayload,
  PlatformAnnouncementPayload,
} from '@/types';

const PAGE_SIZE_MAX = 100;

export async function fetchAllPagesWithMeta(
  path: string,
  extraParams: Record<string, any> = {}
): Promise<{ items: any[]; reportedCount: number | null; truncated: boolean }> {
  const items: any[] = [];
  let page = 1;
  let totalExpected: number | null = null;
  let hasNextAfterLoop = false;

  while (page <= 50) {
    const { data } = await apiClient.get(path, {
      params: { ...extraParams, page, page_size: PAGE_SIZE_MAX },
    });

    if (Array.isArray(data)) {
      items.push(...data);
      totalExpected = items.length;
      hasNextAfterLoop = false;
      break;
    }

    const pageItems = Array.isArray(data?.results) ? data.results : [];
    items.push(...pageItems);

    if (typeof data?.count === 'number') {
      totalExpected = data.count;
    }

    if (!data?.next || pageItems.length === 0 || (totalExpected !== null && items.length >= totalExpected)) {
      hasNextAfterLoop = false;
      break;
    }
    hasNextAfterLoop = true;
    page += 1;
  }

  const truncated =
    hasNextAfterLoop || (totalExpected !== null && totalExpected > items.length);

  return {
    items,
    reportedCount: totalExpected,
    truncated,
  };
}

export async function fetchAllPages(
  path: string,
  extraParams: Record<string, any> = {}
): Promise<any[]> {
  const { items } = await fetchAllPagesWithMeta(path, extraParams);
  return items;
}

function normalizeBanner(b: any): HomepageBanner {
  return {
    ...b,
    image_url: normalizeUrl(b?.image_url) || b?.image_url,
    desktop_image_url: normalizeUrl(b?.desktop_image_url) || b?.desktop_image_url,
    mobile_image_url: normalizeUrl(b?.mobile_image_url) || b?.mobile_image_url,
  };
}

function normalizeOrderRecord(o: any): OrderSummary {
  const ref = String(o?.reference_code || o?.reference || o?.id || '');
  const paymentEvidence = o?.payment_evidence || o?.payment || null;
  let pStatus = o?.payment_status;
  if (paymentEvidence?.status === 'VERIFIED' || paymentEvidence?.status === 'SUCCESSFUL') {
    pStatus = 'PAID';
  } else if (paymentEvidence?.status && !pStatus) {
    pStatus = paymentEvidence.status;
  } else if (!pStatus) {
    const st = String(o?.status || '').toUpperCase();
    if (['PAID', 'PROCESSING', 'READY_FOR_DISPATCH', 'SHIPPED', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED', 'RECEIVED', 'COMPLETED'].includes(st)) {
      pStatus = 'PAID';
    } else if (st === 'PENDING_VERIFICATION') {
      pStatus = 'PENDING_VERIFICATION';
    } else {
      pStatus = 'PENDING_PAYMENT';
    }
  }

  return {
    ...o,
    id: String(o?.id || ref),
    reference: ref,
    reference_code: ref,
    status: o?.status || 'PENDING_PAYMENT',
    payment_status: pStatus,
    payment_evidence: paymentEvidence
      ? {
          ...paymentEvidence,
          payment_proof_url: normalizeUrl(paymentEvidence.payment_proof_url || paymentEvidence.receipt_url) || paymentEvidence.payment_proof_url,
        }
      : null,
    item_count: o?.item_count ?? (Array.isArray(o?.items) ? o.items.length : 0),
    subtotal: String(o?.subtotal ?? '0.00'),
    delivery_fee: String(o?.delivery_fee ?? '0.00'),
    discount: String(o?.discount ?? '0.00'),
    total: String(o?.total ?? o?.total_amount ?? '0.00'),
    total_amount: String(o?.total_amount ?? o?.total ?? '0.00'),
    items: Array.isArray(o?.items) ? o.items : [],
    tracking: Array.isArray(o?.tracking) ? o.tracking : [],
    created_at: o?.created_at || new Date().toISOString(),
  } as any;
}

function normalizePaymentRecord(p: any): Payment {
  const proofUrl = normalizeUrl(p?.payment_proof_url || p?.receipt_url);
  return {
    ...p,
    id: String(p?.id || ''),
    reference: p?.reference || p?.payment_reference || '',
    payment_reference: p?.payment_reference || p?.reference || '',
    order_reference: p?.order_reference || '',
    payment_proof_url: proofUrl || p?.payment_proof_url || undefined,
    receipt_url: proofUrl || p?.receipt_url || undefined,
    amount: String(p?.amount ?? '0.00'),
    currency: p?.currency || 'NGN',
    status: p?.status || 'PENDING',
    created_at: p?.created_at || new Date().toISOString(),
  } as Payment;
}

function normalizeAuditLogRecord(l: any): AuditLog {
  const actorObj =
    l?.actor && typeof l.actor === 'object'
      ? {
          id: String(l.actor.id || ''),
          email: l.actor.email || '',
          first_name: l.actor.first_name || 'System',
          last_name: l.actor.last_name || '',
        }
      : {
          id: String(l?.actor || 'system'),
          email: l?.actor_email || '',
          first_name: l?.actor_name || 'System',
          last_name: '',
        };

  return {
    ...l,
    id: String(l?.id || ''),
    actor: actorObj,
    action: l?.action || '',
    description: l?.description || l?.details || '',
    entity_type: l?.entity_type || 'SYSTEM',
    entity_id: String(l?.entity_id || ''),
    ip_address: l?.ip_address || null,
    result: l?.result || 'SUCCESS',
    created_at: l?.created_at || new Date().toISOString(),
  };
}

function normalizeParticipantRecord(p: any): AdminSave2OwnParticipant {
  const id = String(p?.id || p?.participant_id || p?.goal_id || p?.goal || '');
  return {
    ...p,
    id,
    user_id: String(p?.user_id || p?.user || p?.buyer || id),
    user_email: p?.user_email || p?.email || '',
    goal_id: String(p?.goal_id || p?.goal || ''),
    goal_reference: p?.goal_reference || p?.reference_code || '',
    product_name: p?.product_name || p?.product?.name || '',
    target_amount: String(p?.target_amount ?? '0.00'),
    saved_amount: String(p?.saved_amount ?? p?.total_contributed ?? '0.00'),
    remaining_amount: String(p?.remaining_amount ?? '0.00'),
    progress_percent: p?.progress_percent ?? p?.progress_percentage ?? 0,
    goal_status: String(p?.goal_status || p?.status || 'ACTIVE').toUpperCase(),
    full_name: p?.full_name || p?.registered_name || p?.user_name || p?.name || '',
    email: p?.email || p?.user_email || '',
    phone: p?.phone || p?.phone_number || '',
    phone_number: p?.phone_number || p?.phone || '',
    whatsapp_number: p?.whatsapp_number || p?.phone || p?.phone_number || '',
    selfie_url: normalizeUrl(p?.selfie_url || p?.passport_photo) || p?.selfie_url || null,
    identity_locked: Boolean(p?.identity_locked),
    created_at: p?.created_at || new Date().toISOString(),
    updated_at: p?.updated_at || p?.created_at || new Date().toISOString(),
  } as AdminSave2OwnParticipant;
}

export const adminApi = {
  // ============================================================
  // Homepage Banners CMS
  // ============================================================
  listHomepageBanners: async (): Promise<HomepageBanner[]> => {
    try {
      const { data } = await apiClient.get('/api/v1/admin/homepage/banners/');
      const list = Array.isArray(data) ? data : (data?.results || []);
      return list.map(normalizeBanner);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  reorderHomepageBanners: async (ids: string[]): Promise<any> => {
    try {
      const { data } = await apiClient.post('/api/v1/admin/homepage/banners/reorder/', { ids });
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  createHomepageBanner: async (payload: {
    title: string;
    subtitle?: string | null;
    cta_text?: string | null;
    cta_url?: string | null;
    campaign_key?: string | null;
    desktop_image_url: string;
    mobile_image_url: string;
    image_url?: string;
    slide_interval_ms?: number;
    start_date?: string | null;
    end_date?: string | null;
    is_active?: boolean;
    product_ids?: string[];
  }): Promise<HomepageBanner> => {
    try {
      const { data } = await apiClient.post('/api/v1/admin/homepage/banners/', payload);
      return normalizeBanner(data);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  updateHomepageBanner: async (
    id: string,
    payload: {
      title?: string;
      subtitle?: string | null;
      cta_text?: string | null;
      cta_url?: string | null;
      campaign_key?: string | null;
      desktop_image_url?: string;
      mobile_image_url?: string;
      image_url?: string;
      slide_interval_ms?: number;
      start_date?: string | null;
      end_date?: string | null;
      is_active?: boolean;
      product_ids?: string[];
    }
  ): Promise<HomepageBanner> => {
    try {
      const { data } = await apiClient.patch(`/api/v1/admin/homepage/banners/${id}/`, payload);
      return normalizeBanner(data);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  deleteHomepageBanner: async (id: string): Promise<any> => {
    try {
      const { data } = await apiClient.delete(`/api/v1/admin/homepage/banners/${id}/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  activateHomepageBanner: async (id: string): Promise<any> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/homepage/banners/${id}/activate/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  deactivateHomepageBanner: async (id: string): Promise<any> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/homepage/banners/${id}/deactivate/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getCampaignProducts: async (
    campaignKey: string
  ): Promise<{ campaign_key: string; banner: HomepageBanner | null; total_products: number; products: any[] }> => {
    try {
      const { data } = await apiClient.get(`/api/v1/campaigns/${encodeURIComponent(campaignKey)}/products/`);
      return {
        ...data,
        banner: data?.banner ? normalizeBanner(data.banner) : null,
        products: Array.isArray(data?.products) ? data.products.map((p: any) => enrichProductWithCategory(p)) : [],
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  assignCampaignProducts: async (campaignKey: string, productIds: string[]): Promise<any> => {
    try {
      const { data } = await apiClient.post(
        `/api/v1/admin/campaigns/${encodeURIComponent(campaignKey)}/products/`,
        { product_ids: productIds }
      );
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  // ============================================================
  // Homepage Sections CMS
  // ============================================================
  listHomepageSections: async (): Promise<HomepageSection[]> => {
    try {
      const { data } = await apiClient.get('/api/v1/admin/homepage/sections/', {
        params: { include_products: 'true' },
      });
      return Array.isArray(data) ? data : (data?.results || []);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  reorderHomepageSections: async (ids: string[]): Promise<any> => {
    try {
      const { data } = await apiClient.post('/api/v1/admin/homepage/sections/reorder/', { ids });
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  updateHomepageSection: async (
    id: string,
    payload: Partial<HomepageSection>
  ): Promise<HomepageSection> => {
    try {
      const { data } = await apiClient.patch(`/api/v1/admin/homepage/sections/${id}/`, payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  createHomepageSection: async (
    payload: Omit<HomepageSection, 'id' | 'sort_order' | 'display_order' | 'visible'>
  ): Promise<HomepageSection> => {
    try {
      const { data } = await apiClient.post('/api/v1/admin/homepage/sections/', payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  deleteHomepageSection: async (id: string): Promise<any> => {
    try {
      const { data } = await apiClient.delete(`/api/v1/admin/homepage/sections/${id}/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  duplicateHomepageSection: async (id: string): Promise<HomepageSection> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/homepage/sections/${id}/duplicate/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  // ============================================================
  // Dashboard Analytics
  // ============================================================
  getAnalyticsOverview: async (
    range: AnalyticsRange = 'ALL',
    _force = false
  ): Promise<AnalyticsOverviewResult & { sources: AnalyticsSourceStatus[]; discrepancies: string[] }> => {
    const sources: AnalyticsSourceStatus[] = [];
    let productsMetaState: { ok: boolean; reportedCount: number | null; truncated: boolean } = {
      ok: false,
      reportedCount: null,
      truncated: false,
    };

    const loadAll = async (
      name: string,
      path: string,
      params: Record<string, any> = {}
    ): Promise<any[] | null> => {
      try {
        const { items, reportedCount, truncated } = await fetchAllPagesWithMeta(path, params);
        sources.push({ name, ok: true, count: items.length, truncated });
        if (name === 'Products') {
          productsMetaState = { ok: true, reportedCount, truncated };
        }
        return items;
      } catch (err: any) {
        const msg = err?.response?.status ? `HTTP ${err.response.status}` : err?.message || 'request failed';
        sources.push({ name, ok: false, count: 0, error: msg });
        if (name === 'Products') {
          productsMetaState = { ok: false, reportedCount: null, truncated: false };
        }
        return null;
      }
    };

    const sourceSpecs: Array<[string, string]> = [
      ['Orders', '/api/v1/orders/'],
      ['Users', '/api/v1/admin/users/'],
      ['Vendors', '/api/v1/admin/vendors/'],
      ['Products', '/api/v1/products/'],
      ['Refunds', '/api/v1/refunds/'],
      ['Save2Own goals', '/api/v1/admin/save2own/goals/'],
      ['Save2Own contributions', '/api/v1/admin/save2own/contributions/'],
      ['Payments', '/api/v1/admin/payments/'],
      ['Deliveries', '/api/v1/delivery/'],
    ];

    // Fetch in pairs instead of a 10-way burst to avoid saturating backend workers or edge rate limits.
    const loaded: Array<any[] | null> = [];
    for (let i = 0; i < sourceSpecs.length; i += 2) {
      const batch = sourceSpecs.slice(i, i + 2);
      const batchResults = await Promise.all(batch.map(([name, path]) => loadAll(name, path)));
      loaded.push(...batchResults);
    }

    const [orders, users, vendors, products, refunds, goals, contributions, payments, deliveries] = loaded;
    const serverOverview = await apiClient
      .get('/api/v1/admin/analytics/overview/')
      .then((r) => r.data)
      .catch(() => null);

    if (orders === null && users === null) {
      throw normalizeApiError(
        new Error('Unable to load orders or users from the backend. Dashboard analytics are unavailable.')
      );
    }

    const result = computeAnalytics({
      orders: orders || [],
      payments: payments || [],
      users: users || [],
      vendors: vendors || [],
      products,
      productsMeta: {
        ok: productsMetaState.ok,
        reportedCount: productsMetaState.reportedCount,
        truncated: productsMetaState.truncated,
        serverOverview,
      },
      refunds: refunds || [],
      goals: goals || [],
      contributions: contributions || [],
      deliveries: deliveries || [],
      range,
    });

    for (const s of sources) {
      if (!s.ok) {
        if (s.name === 'Products' && result.products.source_ok) {
          continue; // Authoritative product counts were recovered from /admin/analytics/overview/
        }
        result.warnings.push(`${s.name} could not be loaded (${s.error}); related figures are excluded.`);
      }
    }

    const discrepancies: string[] = [];
    if (serverOverview && typeof serverOverview === 'object' && range === 'ALL') {
      if (orders && typeof serverOverview.total_orders === 'number' && serverOverview.total_orders !== orders.length) {
        discrepancies.push(
          `Backend overview reports ${serverOverview.total_orders} orders, but /orders returned ${orders.length}.`
        );
      }
      if (users && typeof serverOverview.total_users === 'number' && serverOverview.total_users !== users.length) {
        discrepancies.push(
          `Backend overview reports ${serverOverview.total_users} users, but /admin/users returned ${users.length}.`
        );
      }
    }

    return { ...result, sources, discrepancies };
  },

  // ============================================================
  // User Management
  // ============================================================
  listUsers: async (params?: { page?: number; q?: string; search?: string; role?: string }): Promise<PaginatedResponse<User>> => {
    try {
      const queryParams: Record<string, any> = {};
      if (params?.page) queryParams.page = params.page;
      if (params?.role && params.role !== 'ALL') queryParams.role = params.role;
      if (params?.q || params?.search) queryParams.q = params?.q || params?.search;

      const { data } = await apiClient.get('/api/v1/admin/users/', { params: queryParams });
      const results = Array.isArray(data?.results) ? data.results : (Array.isArray(data) ? data : []);
      return {
        count: typeof data?.count === 'number' ? data.count : results.length,
        next: data?.next || null,
        previous: data?.previous || null,
        results,
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  listAllUsers: async (params?: { role?: string; q?: string }): Promise<User[]> => {
    try {
      return await fetchAllPages('/api/v1/admin/users/', params);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getUser: async (id: string): Promise<User> => {
    try {
      const { data } = await apiClient.get(`/api/v1/admin/users/${id}/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  suspendUser: async (id: string): Promise<User> => {
    try {
      const { data } = await apiClient.patch(`/api/v1/admin/users/${id}/suspend/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  activateUser: async (id: string): Promise<User> => {
    try {
      const { data } = await apiClient.patch(`/api/v1/admin/users/${id}/activate/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  createAdmin: async (payload: AdminCreateUserPayload): Promise<User> => {
    try {
      const { data } = await apiClient.post('/api/v1/admin/users/create-admin/', payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  updateUser: async (id: string, payload: AdminUpdateUserPayload): Promise<User> => {
    try {
      const { data } = await apiClient.patch(`/api/v1/admin/users/${id}/`, payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  promoteToAdmin: async (id: string): Promise<User> => {
    try {
      const { data } = await apiClient.patch(`/api/v1/admin/users/${id}/promote/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  demoteAdmin: async (id: string, role: 'BUYER' | 'VENDOR' = 'BUYER'): Promise<User> => {
    try {
      const { data } = await apiClient.patch(`/api/v1/admin/users/${id}/demote/`, { role });
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  deleteUser: async (id: string): Promise<void> => {
    try {
      await apiClient.delete(`/api/v1/admin/users/${id}/`);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  // ============================================================
  // Vendor Management
  // ============================================================
  listVendors: async (params?: { page?: number; status?: string; q?: string }): Promise<PaginatedResponse<Vendor>> => {
    try {
      const { data } = await apiClient.get('/api/v1/admin/vendors/', { params });
      const results = Array.isArray(data?.results) ? data.results : (Array.isArray(data) ? data : []);
      return {
        count: typeof data?.count === 'number' ? data.count : results.length,
        next: data?.next || null,
        previous: data?.previous || null,
        results,
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getVendor: async (id: string): Promise<Vendor> => {
    try {
      const { data } = await apiClient.get(`/api/v1/admin/vendors/${id}/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  approveVendor: async (id: string): Promise<Vendor> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/vendors/${id}/approve/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  rejectVendor: async (id: string, reason: string): Promise<Vendor> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/vendors/${id}/reject/`, { reason });
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  suspendVendor: async (id: string): Promise<Vendor> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/vendors/${id}/suspend/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  // ============================================================
  // Product Management
  // ============================================================
  listAllProducts: async (): Promise<ProductSummary[]> => {
    try {
      const rawList = await fetchAllPages('/api/v1/products/');
      const seen = new Set<string>();
      const cleaned: ProductSummary[] = [];
      for (const p of rawList) {
        if (!p || !p.id || seen.has(p.id)) continue;
        if (p.status === 'ARCHIVED' || p.status === 'DELETED') continue;
        seen.add(p.id);
        cleaned.push(enrichProductWithCategory(p));
      }
      return cleaned;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  listProducts: async (params?: {
    page?: number;
    q?: string;
    search?: string;
    category?: string;
    vendor?: string;
  }): Promise<PaginatedResponse<ProductSummary>> => {
    try {
      const queryParams: Record<string, any> = { page: params?.page };
      if (params?.category) queryParams.category = params.category;
      if (params?.vendor) queryParams.vendor = params.vendor;
      if (params?.q || params?.search) queryParams.search = params?.q || params?.search;

      const { data } = await apiClient.get('/api/v1/products/', { params: queryParams });
      const rawList: any[] = Array.isArray(data) ? data : (data?.results || []);

      const filtered = rawList.filter(
        (p: any) => p && p.status !== 'ARCHIVED' && p.status !== 'DELETED'
      );

      const results = filtered
        .map((p: any) => enrichProductWithCategory(p))
        .filter((p: any) => !params?.category || doesProductMatchCategoryFilter(p, params.category));

      return {
        count: typeof data?.count === 'number' ? data.count : results.length,
        next: data?.next || null,
        previous: data?.previous || null,
        results,
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getProduct: async (id: string): Promise<any> => {
    try {
      const { data } = await apiClient.get(`/api/v1/products/${id}/`);
      return enrichProductWithCategory(data);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  createProduct: async (payload: {
    name: string;
    category: string;
    subcategory?: string | null;
    base_price: number;
    description?: string;
    status?: string;
    delivery_classification?: string;
    weight_kg?: number | null;
    dimensions_cm?: string | null;
    requires_special_handling?: boolean;
    can_consolidate_with_furniture?: boolean;
    max_items_per_shipment?: number | null;
    delivery_notes?: string | null;
    variants?: Array<{
      name: string;
      sku: string;
      quantity: number;
      price_override?: number | null;
    }>;
  }): Promise<any> => {
    try {
      const resolvedCategory = await adminApi.ensureDatabaseCategoryUuid(payload.category);
      const { data } = await apiClient.post('/api/v1/products/', {
        ...payload,
        category: resolvedCategory,
      });
      return enrichProductWithCategory(data);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  updateProduct: async (
    id: string,
    payload: {
      name?: string;
      category?: string;
      subcategory?: string | null;
      base_price?: number;
      description?: string;
      status?: string;
      delivery_classification?: string;
      weight_kg?: number | null;
      dimensions_cm?: string | null;
      requires_special_handling?: boolean;
      can_consolidate_with_furniture?: boolean;
      max_items_per_shipment?: number | null;
      delivery_notes?: string | null;
    }
  ): Promise<any> => {
    try {
      const finalPayload = { ...payload };
      if (payload.category) {
        finalPayload.category = await adminApi.ensureDatabaseCategoryUuid(payload.category);
      }
      const { data } = await apiClient.patch(`/api/v1/products/${id}/`, finalPayload);
      return enrichProductWithCategory(data);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  uploadProductImage: async (
    productId: string,
    imageFile: File,
    isPrimary: boolean = false
  ): Promise<{
    id: string;
    product: string;
    image_url: string;
    thumbnail_url: string;
    storage_key: string;
    is_primary: boolean;
    created_at: string;
  }> => {
    try {
      const formData = new FormData();
      formData.append('image', imageFile, imageFile.name);
      formData.append('file', imageFile, imageFile.name);
      formData.append('is_primary', isPrimary ? 'true' : 'false');

      const { data } = await apiClient.post(
        `/api/v1/products/${productId}/images/`,
        formData
      );
      return {
        ...data,
        image_url: normalizeUrl(data.image_url) || data.image_url,
        thumbnail_url: normalizeUrl(data.thumbnail_url) || data.thumbnail_url,
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  deleteProductImage: async (productId: string, imageId: string): Promise<void> => {
    try {
      await apiClient.delete(`/api/v1/products/${productId}/images/${imageId}/`);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  archiveProduct: async (id: string): Promise<any> => {
    try {
      const { data } = await apiClient.delete(`/api/v1/products/${id}/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  // ============================================================
  // Category Management & UUID Resolution
  // ============================================================
  syncBackendCategories: async (): Promise<DatabaseCategoryRecord[]> => {
    try {
      const { data } = await apiClient.get('/api/v1/categories/', {
        params: { flat: '1' },
      });
      const list: DatabaseCategoryRecord[] = Array.isArray(data) ? data : (data?.results || []);
      setCachedBackendCategories(list);
      return list;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  ensureDatabaseCategoryUuid: async (
    categoryIdOrSlugOrName: string,
    categoryNameHint?: string,
    categoryDescHint?: string
  ): Promise<string> => {
    const rawInput = (categoryIdOrSlugOrName || '').trim();
    if (!rawInput) {
      throw new Error('A category must be selected for the product.');
    }

    if (isCategoryUuid(rawInput)) {
      return rawInput;
    }

    let backendCats = getCachedBackendCategories();
    if (backendCats.length === 0) {
      backendCats = await adminApi.syncBackendCategories();
    }

    const targetMainCat = findMainCategory(rawInput);
    const desiredName = targetMainCat?.name || categoryNameHint || rawInput;
    const desiredSlug = targetMainCat?.slug || slugifyCategoryName(desiredName);

    const existingExact = backendCats.find(
      (c) =>
        c.id.toLowerCase() === rawInput.toLowerCase() ||
        c.slug?.toLowerCase() === desiredSlug.toLowerCase() ||
        c.name.trim().toLowerCase() === desiredName.trim().toLowerCase()
    );

    if (existingExact && isCategoryUuid(existingExact.id)) {
      return existingExact.id;
    }

    try {
      const { data: createdCat } = await apiClient.post('/api/v1/categories/', {
        name: desiredName,
        slug: desiredSlug,
        description: targetMainCat?.description || categoryDescHint || '',
        is_active: true,
      });
      if (createdCat?.id && isCategoryUuid(createdCat.id)) {
        const updatedList = [...backendCats.filter((c) => c.id !== createdCat.id), createdCat];
        setCachedBackendCategories(updatedList);
        return createdCat.id;
      }
    } catch {
      const refreshed = await adminApi.syncBackendCategories();
      const matchAgain = refreshed.find(
        (c) =>
          c.slug?.toLowerCase() === desiredSlug.toLowerCase() ||
          c.name.trim().toLowerCase() === desiredName.trim().toLowerCase()
      );
      if (matchAgain && isCategoryUuid(matchAgain.id)) {
        return matchAgain.id;
      }
    }

    const mappedUuid = mapCategoryToDatabaseUuid(rawInput, backendCats);
    if (mappedUuid && isCategoryUuid(mappedUuid)) {
      return mappedUuid;
    }

    throw new Error(`Unable to resolve category "${rawInput}" to a valid database UUID.`);
  },

  listCategories: async (allProducts?: any[]): Promise<Category[]> => {
    try {
      await syncCategoriesFromServer();
      const backendCats = getCachedBackendCategories();
      return listMainCategories({
        includeInactive: true,
        products: allProducts,
        backendCategories: backendCats,
      });
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  createCategory: async (payload: {
    name: string;
    slug: string;
    parent?: string | null;
    icon_url?: string;
    description?: string;
    is_active?: boolean;
    display_order?: number;
  }): Promise<Category> => {
    try {
      if (!payload.parent) {
        const { data } = await apiClient.post('/api/v1/categories/', {
          name: payload.name,
          slug: payload.slug,
          icon: payload.icon_url || '',
          description: payload.description || '',
          is_active: payload.is_active ?? true,
          display_order: payload.display_order ?? 1,
        });
        await syncCategoriesFromServer();
        return data;
      }

      const sub = await createSubcategory({
        name: payload.name,
        slug: payload.slug,
        parent_category_id: payload.parent,
        description: payload.description,
        is_active: payload.is_active,
        display_order: payload.display_order,
      });
      return {
        id: sub.id,
        name: sub.name,
        slug: sub.slug,
        parent: sub.parent_category_id || sub.parent_id,
        icon_url: payload.icon_url || '',
        description: sub.description || '',
        is_active: sub.is_active,
        display_order: sub.display_order,
        children: [],
        product_count: sub.product_count ?? 0,
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  updateCategory: async (
    id: string,
    payload: {
      name?: string;
      slug?: string;
      parent?: string | null;
      icon_url?: string;
      description?: string;
      is_active?: boolean;
      display_order?: number;
    }
  ): Promise<Category> => {
    try {
      const isMain = Boolean(findMainCategory(id));
      if (isMain) {
        return await updateMainCategory(id, {
          name: payload.name,
          description: payload.description,
          is_active: payload.is_active,
          display_order: payload.display_order,
          icon_url: payload.icon_url,
        });
      }
      const sub = await updateSubcategory(id, {
        name: payload.name,
        slug: payload.slug,
        parent_category_id: payload.parent || undefined,
        description: payload.description,
        is_active: payload.is_active,
        display_order: payload.display_order,
      });
      return {
        id: sub.id,
        name: sub.name,
        slug: sub.slug,
        parent: sub.parent_category_id || sub.parent_id,
        icon_url: payload.icon_url || '',
        description: sub.description || '',
        is_active: sub.is_active,
        display_order: sub.display_order,
        children: [],
        product_count: sub.product_count ?? 0,
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  deleteCategory: async (
    id: string,
    options?: { reassignToCategoryId?: string; reassignToSubcategoryId?: string; confirmed?: boolean }
  ): Promise<any> => {
    try {
      const isSub = Boolean(findSubcategory(id));
      if (isSub) {
        return await deleteSubcategory(id, {
          reassignToSubcategoryId: options?.reassignToSubcategoryId,
          confirmed: options?.confirmed,
        });
      }
      return await deleteMainCategory(id, {
        reassignToCategoryId: options?.reassignToCategoryId,
      });
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  // ============================================================
  // Order Management
  // ============================================================
  listOrders: async (
    params?: {
      page?: number;
      status?: string;
      q?: string;
      search?: string;
    },
    _force = false
  ): Promise<PaginatedResponse<OrderSummary>> => {
    try {
      const queryParams: Record<string, any> = {};
      if (params?.page) queryParams.page = params.page;
      if (params?.status) queryParams.status = params.status;
      if (params?.q || params?.search) queryParams.search = params?.q || params?.search;

      const { data } = await apiClient.get('/api/v1/orders/', { params: queryParams });
      const rawList: any[] = Array.isArray(data) ? data : (data?.results || []);
      const results = rawList.map(normalizeOrderRecord);

      return {
        count: typeof data?.count === 'number' ? data.count : results.length,
        next: data?.next || null,
        previous: data?.previous || null,
        results,
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getOrder: async (id: string): Promise<Order> => {
    try {
      const { data } = await apiClient.get(`/api/v1/orders/${encodeURIComponent(id)}/`);
      const order = normalizeOrderRecord(data) as unknown as Order;

      if (!order.payment_evidence || !order.payment_evidence.sender_bank) {
        try {
          const ev = await apiClient.get<Payment>(
            `/api/v1/payments/evidence/?order_reference=${encodeURIComponent(order.reference)}`
          );
          if (ev.data && (ev.data.order_reference || ev.data.sender_bank || ev.data.payment_proof_url)) {
            order.payment_evidence = normalizePaymentRecord(ev.data);
          }
        } catch {
          // Order may not have bank-transfer evidence yet
        }
      }

      return order;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  updateOrderStatus: async (id: string, status: string, notes?: string): Promise<Order> => {
    try {
      await apiClient.post(`/api/v1/orders/${encodeURIComponent(id)}/transition/`, {
        status,
        notes,
        reason: notes,
      });
      return await adminApi.getOrder(id);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  markOrderDelivered: async (id: string, notes?: string, orderReference?: string): Promise<Order> => {
    const candidateIds = Array.from(
      new Set([id, orderReference].map((v) => String(v || '').trim()).filter(Boolean))
    );
    if (candidateIds.length === 0) {
      throw { message: 'Invalid order identifier.', status: 400 };
    }

    const isPersistedDelivered = (order: any): boolean => {
      const s = String(order?.status || '').toUpperCase();
      return s === 'DELIVERED' || s === 'RECEIVED' || s === 'COMPLETED';
    };

    const tryTransitionIdentifier = async (identifier: string): Promise<Order> => {
      const encoded = encodeURIComponent(identifier);
      const transitionTo = async (status: string, includeNotes = false) => {
        await apiClient.post(`/api/v1/orders/${encoded}/transition/`, {
          status,
          ...(includeNotes && notes ? { notes, reason: notes } : {}),
        });
      };

      // 1. Attempt direct transition to DELIVERED
      try {
        await transitionTo('DELIVERED', true);
      } catch (directErr: any) {
        const httpStatus = directErr?.response?.status;
        if (httpStatus === 401 || httpStatus === 403 || httpStatus === 404) {
          throw directErr;
        }
        // 2. Backend state machine enforces intermediate transitions:
        // PENDING_PAYMENT -> PAID -> PROCESSING -> SHIPPED -> IN_TRANSIT -> DELIVERED
        const orderedPath = ['PAID', 'PROCESSING', 'SHIPPED', 'IN_TRANSIT', 'DELIVERED'];
        let currentOrder: any = null;
        try {
          currentOrder = await adminApi.getOrder(identifier);
        } catch {}

        if (currentOrder && isPersistedDelivered(currentOrder)) {
          return currentOrder;
        }

        const currentStatus = String(currentOrder?.status || '').toUpperCase();
        const startIdx = orderedPath.indexOf(currentStatus);
        const remainingSteps =
          startIdx >= 0 ? orderedPath.slice(startIdx + 1) : orderedPath;

        let lastErr: any = directErr;
        let reachedDelivered = false;

        for (const step of remainingSteps) {
          try {
            await transitionTo(step, step === 'DELIVERED');
            if (step === 'DELIVERED') {
              reachedDelivered = true;
              break;
            }
          } catch (stepErr: any) {
            lastErr = stepErr;
            // If SHIPPED -> DELIVERED is allowed directly without IN_TRANSIT, try DELIVERED right after SHIPPED
            if (step === 'IN_TRANSIT') {
              try {
                await transitionTo('DELIVERED', true);
                reachedDelivered = true;
                break;
              } catch (skipErr) {
                lastErr = skipErr;
              }
            }
          }
        }

        if (!reachedDelivered) {
          // Verify whether backend actually reached DELIVERED despite an intermediate response
          try {
            const checkOrder = await adminApi.getOrder(identifier);
            if (isPersistedDelivered(checkOrder)) {
              return checkOrder;
            }
          } catch {}
          throw lastErr;
        }
      }

      // 3. Authoritative post-write verification: re-fetch from backend to confirm DELIVERED persisted
      const verifiedOrder = await adminApi.getOrder(identifier);
      if (!isPersistedDelivered(verifiedOrder)) {
        throw {
          message: `Backend did not persist DELIVERED status for order ${identifier} (current status: ${verifiedOrder?.status || 'UNKNOWN'}).`,
          status: 409,
        };
      }
      return verifiedOrder;
    };

    let lastError: any = null;
    for (const candidate of candidateIds) {
      try {
        return await tryTransitionIdentifier(candidate);
      } catch (err: any) {
        lastError = err;
        const status = err?.response?.status ?? err?.status;
        // Only try alternate identifier (reference_code vs UUID) on 404
        if (status !== 404) {
          throw normalizeApiError(err);
        }
      }
    }
    throw normalizeApiError(lastError);
  },

  // ============================================================
  // Payments Verification & Monitoring
  // ============================================================
  listPayments: async (params?: {
    page?: number;
    status?: string;
    provider?: string;
  }): Promise<PaginatedResponse<Payment>> => {
    try {
      const { data } = await apiClient.get('/api/v1/admin/payments/', { params });
      const rawList: any[] = Array.isArray(data) ? data : (data?.results || []);
      const results = rawList.map(normalizePaymentRecord);
      return {
        count: typeof data?.count === 'number' ? data.count : results.length,
        next: data?.next || null,
        previous: data?.previous || null,
        results,
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  verifyPayment: async (id: string, payload?: { notes?: string; orderId?: string }): Promise<any> => {
    let verifyData: any = null;
    let verifyErr: any = null;
    try {
      const { data } = await apiClient.post(
        `/api/v1/admin/payments/${encodeURIComponent(id)}/verify/`,
        { notes: payload?.notes }
      );
      verifyData = data;
    } catch (err: any) {
      verifyErr = err;
    }

    // Synchronize payment approval to the live Order transition endpoint so the customer
    // immediately sees "Payment Approved" across domains (never automatically Delivered).
    const orderTarget = payload?.orderId || id;
    let orderTransitioned = false;
    if (orderTarget) {
      try {
        await apiClient.post(`/api/v1/orders/${encodeURIComponent(orderTarget)}/transition/`, {
          status: 'PAID',
          notes: payload?.notes || 'Payment verified and approved by Admin',
          reason: payload?.notes || 'Payment verified and approved by Admin',
        });
        orderTransitioned = true;
      } catch {
        // Order may already be PAID or transition handled by verify endpoint
      }
    }

    if (verifyData) {
      return verifyData;
    }
    if (orderTransitioned) {
      return { success: true, message: 'Payment approved successfully.' };
    }
    throw normalizeApiError(verifyErr);
  },

  rejectPayment: async (id: string, payload: { rejection_reason: string }): Promise<any> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/payments/${encodeURIComponent(id)}/reject/`, payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getPayment: async (ref: string): Promise<Payment> => {
    try {
      const { data } = await apiClient.get<Payment>(`/api/v1/admin/payments/${encodeURIComponent(ref)}/`);
      return normalizePaymentRecord(data);
    } catch (primaryErr) {
      try {
        const { data } = await apiClient.get<Payment>(
          `/api/v1/payments/evidence/?order_reference=${encodeURIComponent(ref)}`
        );
        return normalizePaymentRecord(data);
      } catch {
        throw normalizeApiError(primaryErr);
      }
    }
  },

  listPaymentSessions: async (params?: { status?: string; search?: string }): Promise<PaymentSession[]> => {
    try {
      const { data } = await apiClient.get('/api/v1/admin/payment-sessions/', { params });
      const list = Array.isArray(data) ? data : (data?.results || []);
      return list;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  // ============================================================
  // Refunds Management
  // ============================================================
  listRefunds: async (params?: { page?: number; status?: string }): Promise<PaginatedResponse<Refund>> => {
    try {
      const { data } = await apiClient.get('/api/v1/refunds/', { params });
      const results = Array.isArray(data?.results) ? data.results : (Array.isArray(data) ? data : []);
      return {
        count: typeof data?.count === 'number' ? data.count : results.length,
        next: data?.next || null,
        previous: data?.previous || null,
        results,
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getRefund: async (id: string): Promise<Refund> => {
    try {
      const { data } = await apiClient.get(`/api/v1/refunds/${encodeURIComponent(id)}/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  reviewRefund: async (
    id: string,
    payload: { action: 'approve' | 'reject'; notes?: string }
  ): Promise<Refund> => {
    try {
      const { data } = await apiClient.post(`/api/v1/refunds/${encodeURIComponent(id)}/review/`, payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  approveRefund: async (id: string, notes = 'Approved by admin'): Promise<Refund> => {
    return adminApi.reviewRefund(id, { action: 'approve', notes });
  },

  rejectRefund: async (id: string, reason: string): Promise<Refund> => {
    return adminApi.reviewRefund(id, { action: 'reject', notes: reason });
  },

  // ============================================================
  // Review Moderation
  // ============================================================
  listReviews: async (params?: {
    page?: number;
    rating?: number;
    q?: string;
    search?: string;
  }): Promise<PaginatedResponse<Review>> => {
    try {
      const queryParams: Record<string, any> = {
        page: params?.page,
        rating: params?.rating,
      };
      if (params?.q || params?.search) queryParams.search = params?.q || params?.search;

      const { data } = await apiClient.get('/api/v1/reviews/', { params: queryParams });
      const results = Array.isArray(data?.results) ? data.results : (Array.isArray(data) ? data : []);
      return {
        count: typeof data?.count === 'number' ? data.count : results.length,
        next: data?.next || null,
        previous: data?.previous || null,
        results,
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  removeReview: async (id: string): Promise<any> => {
    try {
      const { data } = await apiClient.delete(`/api/v1/reviews/${id}/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  // ============================================================
  // Audit Logs
  // ============================================================
  listAuditLogs: async (params?: {
    page?: number;
    user?: string;
    action?: string;
  }): Promise<PaginatedResponse<AuditLog>> => {
    try {
      const { data } = await apiClient.get('/api/v1/admin/audit-logs/', { params });
      const rawResults = Array.isArray(data?.results) ? data.results : (Array.isArray(data) ? data : []);
      return {
        count: typeof data?.count === 'number' ? data.count : rawResults.length,
        next: data?.next || null,
        previous: data?.previous || null,
        results: rawResults.map(normalizeAuditLogRecord),
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  createAuditLog: async (payload: {
    action: string;
    details?: string;
    target_id?: string;
    actor_email?: string;
  }): Promise<void> => {
    try {
      await apiClient.post('/api/v1/admin/audit-logs/', payload);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  // ============================================================
  // Payment Accounts & Minimum Order Settings
  // ============================================================
  listPaymentAccounts: async (): Promise<PaymentAccount[]> => {
    try {
      const { data } = await apiClient.get('/api/v1/admin/payment-accounts/');
      if (Array.isArray(data)) return data;
      if (data && Array.isArray(data.results)) return data.results;
      return [];
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getPaymentAccount: async (id: string): Promise<PaymentAccount> => {
    try {
      const { data } = await apiClient.get(`/api/v1/admin/payment-accounts/${id}/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  createPaymentAccount: async (payload: {
    account_type: PaymentAccountType;
    bank_name: string;
    account_name: string;
    account_number: string;
    currency?: string;
    instructions?: string;
    is_active?: boolean;
  }): Promise<PaymentAccount> => {
    try {
      const { data } = await apiClient.post('/api/v1/admin/payment-accounts/', payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  updatePaymentAccount: async (
    id: string,
    payload: Partial<PaymentAccount>
  ): Promise<PaymentAccount> => {
    try {
      const { data } = await apiClient.patch(`/api/v1/admin/payment-accounts/${id}/`, payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  activatePaymentAccount: async (id: string): Promise<PaymentAccount> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/payment-accounts/${id}/activate/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  deactivatePaymentAccount: async (id: string): Promise<PaymentAccount> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/payment-accounts/${id}/deactivate/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  deletePaymentAccount: async (id: string): Promise<any> => {
    try {
      const { data } = await apiClient.delete(`/api/v1/admin/payment-accounts/${id}/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getPaymentAccountAuditLogs: async (params?: {
    account_type?: string;
    page?: number;
  }): Promise<PaginatedResponse<PaymentAccountAuditLog>> => {
    try {
      const { data } = await apiClient.get('/api/v1/admin/payment-accounts/audit-logs/', { params });
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getMinimumOrderSettings: async (): Promise<MinimumOrderSettings> => {
    try {
      const { data } = await apiClient.get('/api/v1/settings/minimum-order/');
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  updateMinimumOrderSettings: async (payload: {
    enabled: boolean;
    minimum_amount: number;
  }): Promise<MinimumOrderSettings> => {
    try {
      const { data } = await apiClient.post('/api/v1/admin/settings/minimum-order/', payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  // ============================================================
  // Save2Own Admin Management
  // ============================================================
  listSave2OwnGoals: async (params?: {
    page?: number;
    status?: string;
    q?: string;
    search?: string;
  }): Promise<PaginatedResponse<Save2OwnGoal>> => {
    try {
      const queryParams: Record<string, any> = {
        page: params?.page,
        status: params?.status,
      };
      if (params?.q || params?.search) queryParams.search = params?.q || params?.search;

      const { data } = await apiClient.get('/api/v1/admin/save2own/goals/', { params: queryParams });
      const results = Array.isArray(data?.results) ? data.results : (Array.isArray(data) ? data : []);
      return {
        count: typeof data?.count === 'number' ? data.count : results.length,
        next: data?.next || null,
        previous: data?.previous || null,
        results,
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getSave2OwnGoal: async (id: string): Promise<Save2OwnGoal> => {
    try {
      const { data } = await apiClient.get(`/api/v1/admin/save2own/goals/${id}/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  suspendSave2OwnGoal: async (id: string, reason: string): Promise<Save2OwnGoal> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/save2own/goals/${id}/cancel/`, {
        reason: reason || 'Suspended by administrator',
      });
      return data?.goal || data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  cancelSave2OwnGoal: async (
    id: string,
    payload?: {
      reason?: string;
      destination_bank_name?: string;
      destination_account_name?: string;
      destination_account_number?: string;
    }
  ): Promise<any> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/save2own/goals/${id}/cancel/`, payload || {});
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  changeSave2OwnGoalProduct: async (
    id: string,
    payload: { new_variant_id: string; reason?: string }
  ): Promise<any> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/save2own/goals/${id}/change-product/`, payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  listSave2OwnContributions: async (params?: {
    page?: number;
    status?: string;
    search?: string;
    goal_id?: string;
  }): Promise<PaginatedResponse<any>> => {
    try {
      const { data } = await apiClient.get('/api/v1/admin/save2own/contributions/', { params });
      const results = Array.isArray(data?.results) ? data.results : (Array.isArray(data) ? data : []);
      return {
        count: typeof data?.count === 'number' ? data.count : results.length,
        next: data?.next || null,
        previous: data?.previous || null,
        results,
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getSave2OwnContribution: async (id: string): Promise<Save2OwnContribution> => {
    try {
      const { data } = await apiClient.get(`/api/v1/admin/save2own/contributions/${id}/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  confirmSave2OwnContribution: async (id: string, notes?: string): Promise<any> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/save2own/contributions/${id}/confirm/`, {
        admin_notes: notes || '',
        notes: notes || '',
      });
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  rejectSave2OwnContribution: async (id: string, reason: string): Promise<any> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/save2own/contributions/${id}/reject/`, {
        rejection_reason: reason,
        reason,
      });
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  reverseSave2OwnContribution: async (id: string, reason: string): Promise<any> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/save2own/contributions/${id}/reverse/`, { reason });
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  listSave2OwnParticipants: async (params?: {
    page?: number;
    q?: string;
    search?: string;
    status?: string;
    identity_locked?: string;
  }): Promise<PaginatedResponse<AdminSave2OwnParticipant>> => {
    try {
      const queryParams: Record<string, any> = {};
      if (params?.page) queryParams.page = params.page;
      if (params?.status) queryParams.status = params.status;
      if (params?.identity_locked !== undefined && params?.identity_locked !== '') {
        queryParams.identity_locked = params.identity_locked;
      }
      if (params?.q || params?.search) queryParams.search = params?.search || params?.q;

      const { data } = await apiClient.get('/api/v1/admin/save2own/participants/', {
        params: queryParams,
      });
      const rawResults = Array.isArray(data?.results) ? data.results : (Array.isArray(data) ? data : []);
      return {
        count: typeof data?.count === 'number' ? data.count : rawResults.length,
        next: data?.next || null,
        previous: data?.previous || null,
        results: rawResults.map(normalizeParticipantRecord),
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getSave2OwnParticipant: async (id: string): Promise<AdminSave2OwnParticipant> => {
    try {
      const { data } = await apiClient.get(`/api/v1/admin/save2own/participants/${id}/`);
      return normalizeParticipantRecord(data);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  lockSave2OwnParticipant: async (id: string): Promise<AdminSave2OwnParticipant> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/save2own/participants/${id}/lock/`);
      return normalizeParticipantRecord(data);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  unlockSave2OwnParticipant: async (id: string, hours = 24): Promise<AdminSave2OwnParticipant> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/save2own/participants/${id}/unlock/`, { hours });
      return normalizeParticipantRecord(data);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  generateSave2OwnUnlockCode: async (
    id: string,
    payload?: { fee_amount?: string | number; expires_hours?: number }
  ): Promise<{
    id: string;
    code: string;
    fee_amount: string;
    expires_at: string;
    participant_id: string;
    participant_name: string;
  }> => {
    try {
      const { data } = await apiClient.post(
        `/api/v1/admin/save2own/participants/${id}/generate-unlock-code/`,
        payload || {}
      );
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getSave2OwnParticipantHistory: async (
    id: string
  ): Promise<{
    participant_id: string;
    full_name: string;
    identity_locked: boolean;
    audit_logs: Save2OwnIdentityAuditLog[];
    unlock_codes: Save2OwnUnlockCode[];
  }> => {
    try {
      const { data } = await apiClient.get(`/api/v1/admin/save2own/participants/${id}/history/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getSave2OwnUnlockFee: async (): Promise<Save2OwnUnlockConfig> => {
    try {
      const { data } = await apiClient.get('/api/v1/admin/save2own/participants/unlock-fee/');
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  updateSave2OwnUnlockFee: async (payload: {
    fee_amount: string | number;
    reason?: string;
  }): Promise<{
    message: string;
    fee_amount: string;
    currency: string;
    updated_at: string;
    updated_by?: string;
  }> => {
    try {
      const { data } = await apiClient.post('/api/v1/admin/save2own/participants/unlock-fee/', payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  listSave2OwnRefunds: async (params?: {
    page?: number;
    status?: string;
    goal_id?: string;
    q?: string;
  }): Promise<PaginatedResponse<Save2OwnRefund>> => {
    try {
      const { data } = await apiClient.get('/api/v1/admin/save2own/refunds/', { params });
      const results = Array.isArray(data?.results) ? data.results : (Array.isArray(data) ? data : []);
      return {
        count: typeof data?.count === 'number' ? data.count : results.length,
        next: data?.next || null,
        previous: data?.previous || null,
        results,
      };
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  approveSave2OwnRefund: async (id: string): Promise<Save2OwnRefund> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/save2own/refunds/${id}/approve/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  processSave2OwnRefund: async (
    id: string,
    payload?: { admin_notes?: string; payout_reference?: string }
  ): Promise<Save2OwnRefund> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/save2own/refunds/${id}/process/`, payload || {});
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  rejectSave2OwnRefund: async (id: string, reason: string): Promise<Save2OwnRefund> => {
    try {
      const { data } = await apiClient.post(`/api/v1/admin/save2own/refunds/${id}/reject/`, { reason });
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getSave2OwnDashboardMetrics: async (): Promise<Save2OwnDashboardMetrics> => {
    try {
      const { data } = await apiClient.get('/api/v1/admin/save2own/dashboard/');
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  downloadSave2OwnCsv: async (
    kind: 'goals' | 'contributions' | 'refunds' | 'participants',
    params?: Record<string, any>
  ): Promise<void> => {
    try {
      const cleanParams: Record<string, any> = {};
      if (params) {
        for (const [k, v] of Object.entries(params)) {
          if (v !== undefined && v !== null && v !== '') {
            cleanParams[k] = v;
          }
        }
      }
      const response = await apiClient.get(`/api/v1/admin/save2own/${kind}/export-csv/`, {
        params: cleanParams,
        responseType: 'blob',
      });
      const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' });
      const blobUrl = window.URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = `save2own-${kind}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  // ============================================================
  // Resend Email Delivery & Monitoring
  // ============================================================
  listEmails: async (params?: {
    page?: number;
    status?: string;
    category?: string;
    email_type?: string;
    q?: string;
  }): Promise<PaginatedResponse<EmailLog>> => {
    try {
      const cleanParams: Record<string, any> = {};
      if (params?.page) cleanParams.page = params.page;
      if (params?.status && params.status !== 'ALL') cleanParams.status = params.status;
      if (params?.category && params.category !== 'ALL') cleanParams.category = params.category;
      if (params?.email_type && params.email_type !== 'ALL') cleanParams.email_type = params.email_type;
      if (params?.q) cleanParams.q = params.q;

      const { data } = await apiClient.get<PaginatedResponse<EmailLog>>('/api/v1/admin/emails/', {
        params: cleanParams,
      });
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getEmail: async (id: string): Promise<EmailLog> => {
    try {
      const { data } = await apiClient.get<EmailLog>(`/api/v1/admin/emails/${id}/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  retryEmail: async (id: string): Promise<EmailLog> => {
    try {
      const { data } = await apiClient.post<EmailLog>(`/api/v1/admin/emails/${id}/retry/`);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getEmailMetrics: async (): Promise<EmailMetrics> => {
    try {
      const { data } = await apiClient.get<EmailMetrics>('/api/v1/admin/emails/metrics/');
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  getEmailConfig: async (): Promise<EmailConfigData> => {
    try {
      const { data } = await apiClient.get<EmailConfigData>('/api/v1/admin/emails/config/');
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  sendTestEmail: async (
    payload: SendTestEmailPayload
  ): Promise<{ success: boolean; message: string; email_log?: EmailLog }> => {
    try {
      const { data } = await apiClient.post('/api/v1/admin/emails/test/', payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },

  sendPlatformAnnouncement: async (
    payload: PlatformAnnouncementPayload
  ): Promise<{ success: boolean; message: string; recipients_count: number }> => {
    try {
      const { data } = await apiClient.post('/api/v1/admin/emails/announcements/', payload);
      return data;
    } catch (err) {
      throw normalizeApiError(err);
    }
  },
};

// ============================================================
// Navigation Caching & Mutation Invalidation Layer
// ============================================================
const rawGetAnalyticsOverview = adminApi.getAnalyticsOverview.bind(adminApi);
adminApi.getAnalyticsOverview = (async (range: AnalyticsRange = 'ALL', force = false) => {
  return adminCache.fetchWithCache(
    `analytics:overview:${range}`,
    () => rawGetAnalyticsOverview(range),
    { ttl: 2 * 60 * 1000, staleTtl: 10 * 60 * 1000, force }
  );
}) as any;

const rawListOrders = adminApi.listOrders.bind(adminApi);
adminApi.listOrders = (async (params: any, force = false) => {
  const cacheKey = `orders:list:${params?.page || 1}:${params?.status || ''}:${params?.q || params?.search || ''}`;
  return adminCache.fetchWithCache(
    cacheKey,
    () => rawListOrders(params),
    { ttl: 60 * 1000, staleTtl: 5 * 60 * 1000, force }
  );
}) as any;

const rawListProducts = adminApi.listProducts.bind(adminApi);
adminApi.listProducts = (async (params: any, force = false) => {
  const cacheKey = `products:list:${params?.page || 1}:${params?.category || ''}:${params?.status || ''}:${params?.vendor || ''}:${params?.q || params?.search || ''}`;
  return adminCache.fetchWithCache(
    cacheKey,
    () => rawListProducts(params),
    { ttl: 90 * 1000, staleTtl: 5 * 60 * 1000, force }
  );
}) as any;

const rawListCategories = adminApi.listCategories.bind(adminApi);
adminApi.listCategories = (async (allProducts?: any[], force = false) => {
  const cacheKey = allProducts ? `categories:list:${allProducts.length}` : 'categories:list:base';
  return adminCache.fetchWithCache(
    cacheKey,
    () => rawListCategories(allProducts),
    { ttl: 120 * 1000, staleTtl: 10 * 60 * 1000, force }
  );
}) as any;

const rawListPayments = adminApi.listPayments.bind(adminApi);
adminApi.listPayments = (async (params: any, force = false) => {
  const cacheKey = `payments:list:${params?.page || 1}:${params?.status || ''}:${params?.provider || ''}`;
  return adminCache.fetchWithCache(
    cacheKey,
    () => rawListPayments(params),
    { ttl: 60 * 1000, staleTtl: 5 * 60 * 1000, force }
  );
}) as any;

const rawListPaymentSessions = adminApi.listPaymentSessions.bind(adminApi);
adminApi.listPaymentSessions = (async (params: any, force = false) => {
  const cacheKey = `payments:sessions:${params?.status || ''}:${params?.search || ''}`;
  return adminCache.fetchWithCache(
    cacheKey,
    () => rawListPaymentSessions(params),
    { ttl: 30 * 1000, staleTtl: 3 * 60 * 1000, force }
  );
}) as any;

const rawListPaymentAccounts = adminApi.listPaymentAccounts.bind(adminApi);
adminApi.listPaymentAccounts = (async (force = false) => {
  return adminCache.fetchWithCache(
    'payment_accounts:list',
    () => rawListPaymentAccounts(),
    { ttl: 120 * 1000, staleTtl: 10 * 60 * 1000, force }
  );
}) as any;

const rawGetMinOrder = adminApi.getMinimumOrderSettings.bind(adminApi);
adminApi.getMinimumOrderSettings = (async (force = false) => {
  return adminCache.fetchWithCache(
    'settings:min_order',
    () => rawGetMinOrder(),
    { ttl: 120 * 1000, staleTtl: 10 * 60 * 1000, force }
  );
}) as any;

const rawListUsers = adminApi.listUsers.bind(adminApi);
adminApi.listUsers = (async (params: any, force = false) => {
  const cacheKey = `users:list:${params?.page || 1}:${params?.role || ''}:${params?.q || ''}`;
  return adminCache.fetchWithCache(
    cacheKey,
    () => rawListUsers(params),
    { ttl: 60 * 1000, staleTtl: 5 * 60 * 1000, force }
  );
}) as any;

const rawListVendors = adminApi.listVendors.bind(adminApi);
adminApi.listVendors = (async (params: any, force = false) => {
  const cacheKey = `vendors:list:${params?.page || 1}:${params?.status || ''}:${params?.q || ''}`;
  return adminCache.fetchWithCache(
    cacheKey,
    () => rawListVendors(params),
    { ttl: 120 * 1000, staleTtl: 10 * 60 * 1000, force }
  );
}) as any;

const rawListBanners = adminApi.listHomepageBanners.bind(adminApi);
adminApi.listHomepageBanners = (async (force = false) => {
  return adminCache.fetchWithCache('homepage:banners', () => rawListBanners(), { ttl: 120 * 1000, force });
}) as any;

const rawListSections = adminApi.listHomepageSections.bind(adminApi);
adminApi.listHomepageSections = (async (force = false) => {
  return adminCache.fetchWithCache('homepage:sections', () => rawListSections(), { ttl: 120 * 1000, force });
}) as any;

const rawListS2OGoals = adminApi.listSave2OwnGoals.bind(adminApi);
adminApi.listSave2OwnGoals = (async (params: any, force = false) => {
  const cacheKey = `save2own:goals:${params?.page || 1}:${params?.status || ''}:${params?.q || params?.search || ''}`;
  return adminCache.fetchWithCache(
    cacheKey,
    () => rawListS2OGoals(params),
    { ttl: 60 * 1000, staleTtl: 5 * 60 * 1000, force }
  );
}) as any;

const rawListS2OContribs = adminApi.listSave2OwnContributions.bind(adminApi);
adminApi.listSave2OwnContributions = (async (params: any, force = false) => {
  const cacheKey = `save2own:contribs:${params?.page || 1}:${params?.status || ''}:${params?.search || ''}:${params?.goal_id || ''}`;
  return adminCache.fetchWithCache(
    cacheKey,
    () => rawListS2OContribs(params),
    { ttl: 60 * 1000, staleTtl: 5 * 60 * 1000, force }
  );
}) as any;

const rawGetS2OMetrics = adminApi.getSave2OwnDashboardMetrics.bind(adminApi);
adminApi.getSave2OwnDashboardMetrics = (async (force = false) => {
  return adminCache.fetchWithCache(
    'save2own:metrics',
    () => rawGetS2OMetrics(),
    { ttl: 60 * 1000, staleTtl: 5 * 60 * 1000, force }
  );
}) as any;

const rawListRefunds = adminApi.listRefunds.bind(adminApi);
adminApi.listRefunds = (async (params: any, force = false) => {
  const cacheKey = `refunds:list:${params?.page || 1}:${params?.status || ''}`;
  return adminCache.fetchWithCache(cacheKey, () => rawListRefunds(params), { ttl: 60 * 1000, force });
}) as any;

const rawListReviews = adminApi.listReviews.bind(adminApi);
adminApi.listReviews = (async (params: any, force = false) => {
  const cacheKey = `reviews:list:${params?.page || 1}:${params?.rating || ''}:${params?.q || params?.search || ''}`;
  return adminCache.fetchWithCache(cacheKey, () => rawListReviews(params), { ttl: 60 * 1000, force });
}) as any;

const rawListAuditLogs = adminApi.listAuditLogs.bind(adminApi);
adminApi.listAuditLogs = (async (params: any, force = false) => {
  const cacheKey = `audit_logs:list:${params?.page || 1}:${params?.user || ''}:${params?.action || ''}`;
  return adminCache.fetchWithCache(cacheKey, () => rawListAuditLogs(params), { ttl: 60 * 1000, force });
}) as any;

function wrapMutation<T extends (...args: any[]) => Promise<any>>(
  fn: T,
  namespacesToInvalidate: string[]
): T {
  return (async function (this: any, ...args: any[]) {
    const result = await fn.apply(this, args);
    for (const ns of namespacesToInvalidate) {
      adminCache.invalidate(ns);
      if (typeof window !== 'undefined') {
        if (ns === 'products') {
          window.dispatchEvent(new CustomEvent('dovi-products-updated'));
        }
        if (ns === 'categories') {
          window.dispatchEvent(new CustomEvent('dovi-categories-updated'));
        }
      }
    }
    return result;
  }) as T;
}

adminApi.updateOrderStatus = wrapMutation(adminApi.updateOrderStatus.bind(adminApi), ['orders', 'payments', 'analytics']);
adminApi.markOrderDelivered = wrapMutation(adminApi.markOrderDelivered.bind(adminApi), ['orders', 'payments', 'analytics']);
adminApi.verifyPayment = wrapMutation(adminApi.verifyPayment.bind(adminApi), ['payments', 'orders', 'analytics']);
adminApi.rejectPayment = wrapMutation(adminApi.rejectPayment.bind(adminApi), ['payments', 'orders', 'analytics']);

adminApi.createProduct = wrapMutation(adminApi.createProduct.bind(adminApi), ['products', 'homepage', 'analytics']);
adminApi.updateProduct = wrapMutation(adminApi.updateProduct.bind(adminApi), ['products', 'homepage', 'analytics']);
adminApi.archiveProduct = wrapMutation(adminApi.archiveProduct.bind(adminApi), ['products', 'homepage', 'analytics']);
adminApi.uploadProductImage = wrapMutation(adminApi.uploadProductImage.bind(adminApi), ['products']);
adminApi.deleteProductImage = wrapMutation(adminApi.deleteProductImage.bind(adminApi), ['products']);

adminApi.createCategory = wrapMutation(adminApi.createCategory.bind(adminApi), ['categories', 'products']);
adminApi.updateCategory = wrapMutation(adminApi.updateCategory.bind(adminApi), ['categories', 'products']);
adminApi.deleteCategory = wrapMutation(adminApi.deleteCategory.bind(adminApi), ['categories', 'products']);

adminApi.createAdmin = wrapMutation(adminApi.createAdmin.bind(adminApi), ['users', 'analytics']);
adminApi.suspendUser = wrapMutation(adminApi.suspendUser.bind(adminApi), ['users', 'analytics']);
adminApi.activateUser = wrapMutation(adminApi.activateUser.bind(adminApi), ['users', 'analytics']);
adminApi.updateUser = wrapMutation(adminApi.updateUser.bind(adminApi), ['users', 'analytics']);
adminApi.promoteToAdmin = wrapMutation(adminApi.promoteToAdmin.bind(adminApi), ['users', 'analytics']);
adminApi.demoteAdmin = wrapMutation(adminApi.demoteAdmin.bind(adminApi), ['users', 'analytics']);
adminApi.deleteUser = wrapMutation(adminApi.deleteUser.bind(adminApi), ['users', 'analytics']);

adminApi.approveVendor = wrapMutation(adminApi.approveVendor.bind(adminApi), ['vendors', 'users', 'analytics']);
adminApi.rejectVendor = wrapMutation(adminApi.rejectVendor.bind(adminApi), ['vendors', 'users', 'analytics']);
adminApi.suspendVendor = wrapMutation(adminApi.suspendVendor.bind(adminApi), ['vendors', 'users', 'analytics']);

adminApi.createPaymentAccount = wrapMutation(adminApi.createPaymentAccount.bind(adminApi), ['payment_accounts']);
adminApi.updatePaymentAccount = wrapMutation(adminApi.updatePaymentAccount.bind(adminApi), ['payment_accounts']);
adminApi.activatePaymentAccount = wrapMutation(adminApi.activatePaymentAccount.bind(adminApi), ['payment_accounts']);
adminApi.deactivatePaymentAccount = wrapMutation(adminApi.deactivatePaymentAccount.bind(adminApi), ['payment_accounts']);
adminApi.deletePaymentAccount = wrapMutation(adminApi.deletePaymentAccount.bind(adminApi), ['payment_accounts']);
adminApi.updateMinimumOrderSettings = wrapMutation(adminApi.updateMinimumOrderSettings.bind(adminApi), ['settings:min_order']);

adminApi.createHomepageBanner = wrapMutation(adminApi.createHomepageBanner.bind(adminApi), ['homepage']);
adminApi.updateHomepageBanner = wrapMutation(adminApi.updateHomepageBanner.bind(adminApi), ['homepage']);
adminApi.deleteHomepageBanner = wrapMutation(adminApi.deleteHomepageBanner.bind(adminApi), ['homepage']);
adminApi.activateHomepageBanner = wrapMutation(adminApi.activateHomepageBanner.bind(adminApi), ['homepage']);
adminApi.deactivateHomepageBanner = wrapMutation(adminApi.deactivateHomepageBanner.bind(adminApi), ['homepage']);
adminApi.reorderHomepageBanners = wrapMutation(adminApi.reorderHomepageBanners.bind(adminApi), ['homepage']);
adminApi.assignCampaignProducts = wrapMutation(adminApi.assignCampaignProducts.bind(adminApi), ['homepage', 'products']);
adminApi.createHomepageSection = wrapMutation(adminApi.createHomepageSection.bind(adminApi), ['homepage']);
adminApi.updateHomepageSection = wrapMutation(adminApi.updateHomepageSection.bind(adminApi), ['homepage']);
adminApi.deleteHomepageSection = wrapMutation(adminApi.deleteHomepageSection.bind(adminApi), ['homepage']);
adminApi.duplicateHomepageSection = wrapMutation(adminApi.duplicateHomepageSection.bind(adminApi), ['homepage']);
adminApi.reorderHomepageSections = wrapMutation(adminApi.reorderHomepageSections.bind(adminApi), ['homepage']);

adminApi.approveRefund = wrapMutation(adminApi.approveRefund.bind(adminApi), ['refunds', 'analytics']);
adminApi.rejectRefund = wrapMutation(adminApi.rejectRefund.bind(adminApi), ['refunds', 'analytics']);
adminApi.removeReview = wrapMutation(adminApi.removeReview.bind(adminApi), ['reviews']);

adminApi.confirmSave2OwnContribution = wrapMutation(adminApi.confirmSave2OwnContribution.bind(adminApi), ['save2own', 'analytics']);
adminApi.rejectSave2OwnContribution = wrapMutation(adminApi.rejectSave2OwnContribution.bind(adminApi), ['save2own', 'analytics']);
adminApi.reverseSave2OwnContribution = wrapMutation(adminApi.reverseSave2OwnContribution.bind(adminApi), ['save2own', 'analytics']);
adminApi.suspendSave2OwnGoal = wrapMutation(adminApi.suspendSave2OwnGoal.bind(adminApi), ['save2own', 'analytics']);
adminApi.cancelSave2OwnGoal = wrapMutation(adminApi.cancelSave2OwnGoal.bind(adminApi), ['save2own', 'refunds', 'analytics']);
adminApi.changeSave2OwnGoalProduct = wrapMutation(adminApi.changeSave2OwnGoalProduct.bind(adminApi), ['save2own']);
adminApi.approveSave2OwnRefund = wrapMutation(adminApi.approveSave2OwnRefund.bind(adminApi), ['save2own', 'refunds', 'analytics']);
adminApi.processSave2OwnRefund = wrapMutation(adminApi.processSave2OwnRefund.bind(adminApi), ['save2own', 'refunds', 'analytics']);
adminApi.rejectSave2OwnRefund = wrapMutation(adminApi.rejectSave2OwnRefund.bind(adminApi), ['save2own', 'refunds', 'analytics']);
