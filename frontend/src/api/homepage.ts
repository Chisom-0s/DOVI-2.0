// Homepage API — /api/v1/homepage/*
import apiClient from './client';
import { SEED_RAW_PRODUCTS } from './seedProducts';
import { parsePriceNumber } from '@/utils/currency';
import { normalizeUrl } from '@/utils/image';
import { enrichProductWithDelivery } from '@/services/deliveryPricingService';
import { enrichProductWithCategory } from '@/services/categoryService';
import {
  getProductHomepagePlacement,
  isDiscountActiveNow,
  syncHomepagePlacementsFromServer,
  listMerchandisingSections,
  DEFAULT_CORE_SECTIONS,
} from '@/services/homepagePlacementService';
import {
  isEligibleStorefrontProduct,
  deduplicateProducts,
  mergeProductsById,
  sortProductsNewestFirst,
  getDeletedProductIds,
  ensureCompleteHomepageCatalogue,
} from '@/utils/catalogueEligibility';
import { shuffleCatalogueBalanced } from '@/utils/catalogueShuffle';
import {
  buildRotationQueryParams,
  recordRefreshShownSelection,
  updateServerClockOffset,
  type ActiveRotationsResponse,
} from './homepageRotation';
import type { HomepageData, HomepageBanner, HomepageSection, ProductSummary } from '@/types';

const SEED_SECTIONS: HomepageSection[] = [
  {
    id: 'sec-best-sellers',
    name: 'Best Sellers',
    key: 'BEST_SELLERS',
    title: 'Best Sellers',
    subtitle: 'Top performing products in the catalog',
    is_active: true,
    visible: true,
    sort_order: 1,
    display_order: 1,
    display_limit: 0,
    configuration: {
      layout: 'PRODUCT_GRID',
      source: 'AUTOMATIC',
      cta_text: 'View All',
      cta_url: '/products?section=best-sellers',
    },
    config: {},
  },
  {
    id: 'sec-discounts',
    name: 'Deals & Discounts',
    key: 'DISCOUNTS',
    title: 'Deals & Discounts',
    subtitle: 'Exclusive markdowns and limited-time discounts',
    is_active: true,
    visible: true,
    sort_order: 2,
    display_order: 2,
    display_limit: 0,
    configuration: {
      layout: 'HORIZONTAL_CAROUSEL',
      source: 'AUTOMATIC',
      cta_text: 'View All',
      cta_url: '/products?section=deals-and-discounts',
    },
    config: {},
  },
  {
    id: 'sec-trending',
    name: 'Trending Now',
    key: 'TRENDING_NOW',
    title: 'Trending Now',
    subtitle: 'High demand products right now',
    is_active: true,
    visible: true,
    sort_order: 3,
    display_order: 3,
    display_limit: 0,
    configuration: {
      layout: 'HORIZONTAL_CAROUSEL',
      source: 'AUTOMATIC',
      cta_text: 'View All',
      cta_url: '/products?section=trending',
    },
    config: {},
  },
  {
    id: 'sec-special-promo',
    name: 'Save2Own',
    key: 'SPECIAL_PROMO',
    title: 'Unlock Save2Own Benefits',
    subtitle: 'Contribute in bits towards purchasing high-value items without any interest.',
    is_active: true,
    visible: true,
    sort_order: 4,
    display_order: 4,
    display_limit: 1,
    configuration: {
      layout: 'BANNER',
      source: 'AUTOMATIC',
      cta_text: 'Start Saving',
      cta_url: '/save2own',
      background_color: 'rgba(255, 122, 0, 0.05)',
    },
    config: {},
  },
  {
    id: 'sec-new-arrivals',
    name: 'New Arrivals',
    key: 'NEW_ARRIVALS',
    title: 'New Arrivals',
    subtitle: 'Freshly added to the catalog',
    is_active: true,
    visible: true,
    sort_order: 5,
    display_order: 5,
    display_limit: 0,
    configuration: {
      layout: 'PRODUCT_GRID',
      source: 'AUTOMATIC',
      cta_text: 'View All',
      cta_url: '/products?section=new-arrivals',
    },
    config: {},
  },
  {
    id: 'sec-hot-sales',
    name: 'Hot Sales',
    key: 'HOT_SALES',
    title: 'Hot Sales',
    subtitle: 'Most popular purchases this week',
    is_active: true,
    visible: true,
    sort_order: 6,
    display_order: 6,
    display_limit: 0,
    configuration: {
      layout: 'HORIZONTAL_CAROUSEL',
      source: 'AUTOMATIC',
      cta_text: 'View All',
      cta_url: '/products?section=hot-sales',
    },
    config: {},
  },
  {
    id: 'sec-featured',
    name: 'Featured Products',
    key: 'FEATURED_PRODUCTS',
    title: 'Featured Products',
    subtitle: 'Hand-picked essentials curated for you',
    is_active: true,
    visible: true,
    sort_order: 7,
    display_order: 7,
    display_limit: 0,
    configuration: {
      layout: 'PRODUCT_GRID',
      source: 'AUTOMATIC',
      cta_text: 'View All',
      cta_url: '/products?section=featured',
    },
    config: {},
  },
  {
    id: 'sec-all-products',
    name: 'All Products',
    key: 'ALL_PRODUCTS',
    title: 'All Products',
    subtitle: 'Browse the complete DOVI catalogue',
    is_active: true,
    visible: true,
    sort_order: 8,
    display_order: 8,
    display_limit: 0,
    configuration: {
      layout: 'PRODUCT_GRID',
      source: 'AUTOMATIC',
      cta_text: 'View Marketplace',
      cta_url: '/products',
    },
    config: {},
  },
];

export const MOCK_PRODUCTS: ProductSummary[] = [];

export const SEED_REAL_PRODUCTS: ProductSummary[] = (SEED_RAW_PRODUCTS || []).map((p: any) =>
  normalizeBackendProductToSummary(p)
);

/**
 * Normalizes a raw product from GET /api/v1/products/ into a typed ProductSummary
 * and enriches it with configured DOVI parcel classification & delivery attributes.
 */
export function normalizeBackendProductToSummary(p: any): ProductSummary {
  const stock =
    Array.isArray(p.variants) && p.variants.length > 0
      ? p.variants.reduce((sum: number, v: any) => sum + (Number(v.stock ?? v.quantity) || 0), 0)
      : Number(p.stock_quantity ?? p.stock) || 10;

  const priceStr = String(p.base_price ?? p.price ?? '0');

  let primaryImg: string | null = p.primary_image_url || null;
  if (!primaryImg && Array.isArray(p.images) && p.images.length > 0) {
    const prim = p.images.find((img: any) => img.is_primary);
    primaryImg =
      prim?.thumbnail_url || prim?.image_url || p.images[0]?.thumbnail_url || p.images[0]?.image_url || null;
  }
  const resolvedPrimary = normalizeUrl(primaryImg) || primaryImg;

  const vendorName = p.vendor_name || (typeof p.vendor === 'object' ? p.vendor?.name : 'Verified Vendor');
  const vendorObj =
    typeof p.vendor === 'object' && p.vendor !== null
      ? p.vendor
      : {
        id: String(p.vendor || 'vend-real'),
        name: vendorName,
        logo_url: null,
        rating: 0,
        review_count: 0,
        location: 'Lagos, Nigeria',
        slug: vendorName.toLowerCase().replace(/\s+/g, '-'),
      };

  const categoryName = p.category_name || (typeof p.category === 'object' ? p.category?.name : 'General');
  const categoryObj =
    typeof p.category === 'object' && p.category !== null
      ? p.category
      : {
        id: String(p.category || 'cat-real'),
        name: categoryName,
        slug: (p.category_slug || categoryName).toLowerCase().replace(/\s+/g, '-'),
        icon_url: null,
      };

  const normalizedImages = (Array.isArray(p.images) ? p.images : []).map((img: any) => {
    if (!img) return img;
    if (typeof img === 'string') {
      return normalizeUrl(img) || img;
    }
    return {
      ...img,
      image_url: normalizeUrl(img.image_url) || img.image_url,
      thumbnail_url: normalizeUrl(img.thumbnail_url) || img.thumbnail_url,
      url: normalizeUrl(img.url || img.image_url) || img.url,
    };
  });

  // Authoritative Admin-controlled Homepage Placement & Discount configuration
  const placement = getProductHomepagePlacement({ id: p.id, description: p.description });
  const isBestSeller = Boolean(placement ? placement.is_best_seller : p.is_best_seller);
  const isTrending = Boolean(placement ? placement.is_trending : p.is_trending);
  const isHotSale = Boolean(placement ? placement.is_hot_sale : p.is_hot_sale);
  const isNewArrival = Boolean(placement ? placement.is_new_arrival : p.is_new_arrival);
  const isFeatured = Boolean(placement ? placement.is_featured : (p as any).is_featured);

  // Deals & Discounts is the ONLY section responsible for product discounts across DOVI.
  const discountConfig = placement?.discount_config ?? p.discount_config ?? null;
  const isDiscountActive = isDiscountActiveNow(discountConfig);
  const isDiscount = Boolean((placement ? placement.is_discount : (p as any).is_discount) && isDiscountActive);

  let finalPrice = priceStr;
  let finalOriginalPrice: string | null = p.original_price != null ? String(p.original_price) : null;
  let finalDiscount = Number(p.discount_percentage) || 0;

  if (isDiscount && discountConfig?.discount_price) {
    finalPrice = String(discountConfig.discount_price);
    finalOriginalPrice = discountConfig.original_price ? String(discountConfig.original_price) : priceStr;
    const origNum = Number(finalOriginalPrice) || Number(priceStr);
    if (origNum > discountConfig.discount_price) {
      finalDiscount = Math.round(((origNum - discountConfig.discount_price) / origNum) * 100);
    }
  }

  const summary: ProductSummary = {
    id: p.id,
    name: p.name,
    description: p.description || '',
    price: finalPrice,
    base_price: finalPrice,
    original_price: finalOriginalPrice,
    primary_image_url: resolvedPrimary,
    image_url: resolvedPrimary || undefined,
    images: normalizedImages,
    variants: p.variants || [],
    category: categoryObj,
    category_name: categoryName,
    vendor: vendorObj,
    vendor_name: vendorName,
    average_rating: Number(p.average_rating) || 0,
    review_count: Number(p.review_count) || (p.reviews ? p.reviews.length : 0),
    stock_quantity: stock,
    status: (p.status || 'PUBLISHED') as any,
    discount_percentage: finalDiscount,
    is_flash_deal: false,
    flash_sale: null,
    is_discount: isDiscount,
    discount_config: discountConfig,
    is_trending: isTrending,
    is_best_seller: isBestSeller,
    is_hot_sale: isHotSale,
    is_new_arrival: isNewArrival,
    is_featured: isFeatured,
    created_at: p.created_at || (p.images && p.images[0]?.created_at) || (p.id === '95260c69-b43e-4dfd-a3f5-32a7ae6fae8b' ? '2026-11-24T07:15:00.000Z' : new Date().toISOString()),
    in_stock: stock > 0,
    delivery_classification: p.delivery_classification,
    weight_kg: p.weight_kg,
    dimensions_cm: p.dimensions_cm,
    requires_special_handling: p.requires_special_handling,
    can_consolidate_with_furniture: p.can_consolidate_with_furniture,
    max_items_per_shipment: p.max_items_per_shipment,
    delivery_notes: p.delivery_notes,
  };

  return enrichProductWithCategory(enrichProductWithDelivery(summary));
}

/**
 * Single authoritative complete-catalogue store shared by BOTH the Homepage
 * and the Marketplace (/products) across desktop, tablet, and mobile.
 *
 * Prevents partial page caches (e.g. Save2Own's page_size=6 request or stale
 * 24-item mobile caches) from ever truncating the storefront catalogue.
 */
const COMPLETE_CATALOGUE_CACHE_KEY = 'dovi_complete_catalogue_v1';
const COMPLETE_CATALOGUE_TIME_KEY = 'dovi_complete_catalogue_v1_time';
const HOMEPAGE_SECTIONS_CACHE_KEY = 'dovi_cached_homepage_sections_v2';
const HERO_BANNERS_CACHE_KEY = 'dovi_hero_banners_cache_v1';
const MAX_CATALOGUE_PAGES = 30;

let inMemoryProductsCache: ProductSummary[] | null = null;
let inMemoryBannersCache: { items: HomepageBanner[]; timestamp: number } | null = null;
let pendingHomepageFetch: Promise<any> | null = null;
let isCompleteLiveSnapshot = false;
let lastProductsFetchTime = 0;
let lastProductsFailureTime = 0;
let pendingProductsFetch: Promise<ProductSummary[]> | null = null;
let lastKnownCatalogueCount: number | null = null;
let lastKnownNewestId: string | null = null;
let lastKnownNewestUpdatedAt: string | null = null;
let lastFreshnessCheckTime = 0;
let pendingFreshnessCheck: Promise<{ changed: boolean; count?: number; newestId?: string | null }> | null = null;
const PRODUCTS_CACHE_TTL_MS = 2 * 60 * 1000; // 2m SWR revalidation threshold
const PRODUCTS_FAILURE_COOLDOWN_MS = 15 * 1000; // Back off 15s after network/429 failure
const CATALOGUE_POLL_INTERVAL_MS = 60 * 1000; // 60s lightweight freshness check while tab is visible
const MIN_VISIBILITY_CHECK_INTERVAL_MS = 30 * 1000; // Throttle rapid tab-focus / visibility checks

function filterAndEnrichEligible(list: ProductSummary[], deletedIds: string[]): ProductSummary[] {
  return shuffleCatalogueBalanced(
    deduplicateProducts(
      (list || [])
        .filter((p) => isEligibleStorefrontProduct(p, deletedIds))
        .map((p) => enrichProductWithCategory(enrichProductWithDelivery(p)))
    )
  );
}

function readVerifiedCompleteCache(): { items: ProductSummary[]; timestamp: number } | null {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(COMPLETE_CATALOGUE_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const ts = Number(sessionStorage.getItem(COMPLETE_CATALOGUE_TIME_KEY) || '0');
          return { items: parsed, timestamp: Number.isFinite(ts) ? ts : 0 };
        }
      }
    }
  } catch { }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(COMPLETE_CATALOGUE_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const ts = Number(localStorage.getItem(COMPLETE_CATALOGUE_TIME_KEY) || '0');
          return { items: parsed, timestamp: Number.isFinite(ts) ? ts : 0 };
        }
      }
    }
  } catch { }

  return null;
}

function persistCompleteCatalogueSnapshot(items: ProductSummary[], timestamp: number): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(COMPLETE_CATALOGUE_CACHE_KEY, JSON.stringify(items));
      sessionStorage.setItem(COMPLETE_CATALOGUE_TIME_KEY, String(timestamp));
      sessionStorage.setItem('dovi_real_products_cache', JSON.stringify(items));
      sessionStorage.setItem('dovi_real_products_cache_time', String(timestamp));
    }
  } catch { }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(COMPLETE_CATALOGUE_CACHE_KEY, JSON.stringify(items));
      localStorage.setItem(COMPLETE_CATALOGUE_TIME_KEY, String(timestamp));
      localStorage.setItem('dovi_real_products_cache', JSON.stringify(items));
    }
  } catch { }
}

function emitCatalogueSynced(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('dovi-catalogue-synced'));
  }
}

function getProductsFallbackList(deletedIds: string[]): ProductSummary[] {
  const verified = readVerifiedCompleteCache();
  if (verified && verified.items.length > 0) {
    return filterAndEnrichEligible(verified.items, deletedIds);
  }

  // Merge legacy cache ON TOP OF SEED_REAL_PRODUCTS so a stale partial mobile cache
  // (e.g. 6 items from Save2Own or 24 items from an old deploy) can never shrink the catalogue.
  let merged: ProductSummary[] = [...(SEED_REAL_PRODUCTS || [])];

  try {
    if (typeof localStorage !== 'undefined') {
      const fromLocal = localStorage.getItem('dovi_real_products_cache');
      if (fromLocal) {
        const parsed: ProductSummary[] = JSON.parse(fromLocal);
        if (Array.isArray(parsed)) merged = mergeProductsById(merged, parsed);
      }
    }
  } catch { }

  try {
    if (typeof sessionStorage !== 'undefined') {
      const fromSession = sessionStorage.getItem('dovi_real_products_cache');
      if (fromSession) {
        const parsed: ProductSummary[] = JSON.parse(fromSession);
        if (Array.isArray(parsed)) merged = mergeProductsById(merged, parsed);
      }
    }
  } catch { }

  return filterAndEnrichEligible(merged, deletedIds);
}

/**
 * Returns an instant synchronous snapshot of the complete eligible storefront catalogue
 * for 0ms mount on both Homepage and Marketplace without partial-cache truncation.
 */
export function getInstantCompleteCatalogue(): ProductSummary[] {
  const deletedIds = getDeletedProductIds();
  if (inMemoryProductsCache && inMemoryProductsCache.length > 0) {
    return filterAndEnrichEligible(inMemoryProductsCache, deletedIds);
  }
  const verified = readVerifiedCompleteCache();
  if (verified && verified.items.length > 0) {
    inMemoryProductsCache = verified.items;
    return filterAndEnrichEligible(verified.items, deletedIds);
  }
  return getProductsFallbackList(deletedIds);
}

/**
 * Marks the in-memory complete-catalogue snapshot stale so the next fetch
 * retrieves fresh live records (e.g. after admin creates/updates a product).
 */
export function invalidateCompleteCatalogueCache(): void {
  inMemoryProductsCache = null;
  isCompleteLiveSnapshot = false;
  lastProductsFetchTime = 0;
  lastProductsFailureTime = 0;
  lastKnownCatalogueCount = null;
  lastKnownNewestId = null;
  lastKnownNewestUpdatedAt = null;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(HOMEPAGE_SECTIONS_CACHE_KEY);
    }
  } catch { }
}

function updateCatalogueFingerprint(items: ProductSummary[], serverCount?: number): void {
  const sorted = sortProductsNewestFirst(items || []);
  const newest = sorted[0] || null;
  lastKnownCatalogueCount = typeof serverCount === 'number' ? serverCount : sorted.length;
  lastKnownNewestId = newest?.id ? String(newest.id) : null;
  lastKnownNewestUpdatedAt = newest ? String((newest as any).updated_at || newest.created_at || '') : null;
}

/**
 * Lightweight freshness probe (fetches only 1 newest product) to detect newly
 * published, updated, or unpublished products across devices/domains without
 * downloading the entire catalogue when nothing has changed.
 */
export async function checkCatalogueFreshness(options?: {
  minIntervalMs?: number;
  force?: boolean;
}): Promise<{ changed: boolean; count?: number; newestId?: string | null }> {
  const force = Boolean(options?.force);
  const minIntervalMs = options?.minIntervalMs ?? MIN_VISIBILITY_CHECK_INTERVAL_MS;
  const now = Date.now();

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { changed: false };
  }
  if (!force && lastProductsFailureTime > 0 && now - lastProductsFailureTime < PRODUCTS_FAILURE_COOLDOWN_MS) {
    return { changed: false };
  }
  if (!force && lastFreshnessCheckTime > 0 && now - lastFreshnessCheckTime < minIntervalMs) {
    return { changed: false };
  }
  if (pendingProductsFetch) {
    return { changed: false };
  }
  if (pendingFreshnessCheck) {
    return pendingFreshnessCheck;
  }

  lastFreshnessCheckTime = now;

  pendingFreshnessCheck = (async () => {
    try {
      const { data } = await apiClient.get('/api/v1/products/', {
        params: {
          page: 1,
          page_size: 1,
          ordering: '-created_at',
        },
      });
      const list: any[] = Array.isArray(data) ? data : data?.results || [];
      const serverCount = typeof data?.count === 'number' ? data.count : list.length;
      const newestRaw = list[0] || null;
      const newestId = newestRaw?.id ? String(newestRaw.id) : null;
      const newestUpdatedAt = newestRaw
        ? String(newestRaw.updated_at || newestRaw.created_at || '')
        : null;

      const currentItems = inMemoryProductsCache || getInstantCompleteCatalogue();
      const hasNewestInMemory = newestId
        ? currentItems.some((p) => String(p.id) === newestId)
        : true;

      const baselineCount =
        lastKnownCatalogueCount !== null ? lastKnownCatalogueCount : currentItems.length;
      const countChanged = serverCount !== baselineCount;
      const newestIdChanged =
        newestId !== null &&
        ((lastKnownNewestId !== null && newestId !== lastKnownNewestId) || !hasNewestInMemory);
      const newestUpdatedChanged =
        lastKnownNewestUpdatedAt !== null &&
        newestUpdatedAt !== null &&
        newestId === lastKnownNewestId &&
        newestUpdatedAt !== lastKnownNewestUpdatedAt;

      const verifiedCache = readVerifiedCompleteCache();
      const hasFreshCache = Boolean(
        isCompleteLiveSnapshot ||
        (verifiedCache && verifiedCache.timestamp > 0 && Date.now() - verifiedCache.timestamp < PRODUCTS_CACHE_TTL_MS)
      );

      if (countChanged || newestIdChanged || newestUpdatedChanged || !hasFreshCache) {
        await fetchRealBackendProducts({ forceRefresh: true });
        return { changed: true, count: serverCount, newestId };
      }

      return { changed: false, count: serverCount, newestId };
    } catch {
      return { changed: false };
    } finally {
      pendingFreshnessCheck = null;
    }
  })();

  return pendingFreshnessCheck;
}

let autoRefreshSubscriberCount = 0;
let autoRefreshIntervalId: ReturnType<typeof setInterval> | null = null;
let autoRefreshCleanupFns: Array<() => void> = [];

/**
 * Reference-counted background catalogue auto-refresh shared by Homepage and
 * Marketplace. Refreshes automatically while the tab is open, when returning
 * to an inactive tab, on bfcache restore, on network reconnect, or when
 * another storefront tab syncs a newer snapshot — without duplicate timers.
 */
export function subscribeToCatalogueAutoRefresh(): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  autoRefreshSubscriberCount += 1;

  if (autoRefreshSubscriberCount === 1) {
    const triggerCheck = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void checkCatalogueFreshness({ minIntervalMs: MIN_VISIBILITY_CHECK_INTERVAL_MS });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerCheck();
      }
    };

    const handlePageShow = (ev: PageTransitionEvent) => {
      if (ev.persisted || document.visibilityState === 'visible') {
        triggerCheck();
      }
    };

    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === COMPLETE_CATALOGUE_CACHE_KEY && ev.newValue) {
        try {
          const parsed = JSON.parse(ev.newValue);
          if (Array.isArray(parsed) && parsed.length > 0) {
            inMemoryProductsCache = parsed;
            isCompleteLiveSnapshot = true;
            lastProductsFetchTime = Date.now();
            updateCatalogueFingerprint(parsed);
            emitCatalogueSynced();
          }
        } catch { }
      }
    };

    autoRefreshIntervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void checkCatalogueFreshness({ minIntervalMs: CATALOGUE_POLL_INTERVAL_MS - 1000 });
    }, CATALOGUE_POLL_INTERVAL_MS);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', triggerCheck);
    window.addEventListener('online', triggerCheck);
    window.addEventListener('pageshow', handlePageShow as EventListener);
    window.addEventListener('storage', handleStorage);

    autoRefreshCleanupFns = [
      () => {
        if (autoRefreshIntervalId !== null) {
          clearInterval(autoRefreshIntervalId);
          autoRefreshIntervalId = null;
        }
      },
      () => document.removeEventListener('visibilitychange', handleVisibilityChange),
      () => window.removeEventListener('focus', triggerCheck),
      () => window.removeEventListener('online', triggerCheck),
      () => window.removeEventListener('pageshow', handlePageShow as EventListener),
      () => window.removeEventListener('storage', handleStorage),
    ];
  }

  let unsubscribed = false;
  return () => {
    if (unsubscribed) return;
    unsubscribed = true;
    autoRefreshSubscriberCount = Math.max(0, autoRefreshSubscriberCount - 1);
    if (autoRefreshSubscriberCount === 0) {
      autoRefreshCleanupFns.forEach((fn) => {
        try { fn(); } catch { }
      });
      autoRefreshCleanupFns = [];
    }
  };
}

async function fetchProductPageWithRetry(page: number, pageSize: number, cacheBust?: number): Promise<any> {
  const params: Record<string, any> = { page, page_size: pageSize };
  if (cacheBust) params._ts = cacheBust;
  try {
    const { data } = await apiClient.get('/api/v1/products/', { params });
    return data;
  } catch (firstErr) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    const { data } = await apiClient.get('/api/v1/products/', { params });
    return data;
  }
}

export async function fetchRealBackendProducts(options?: { forceRefresh?: boolean }): Promise<ProductSummary[]> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const deletedIds = getDeletedProductIds();
  const now = Date.now();

  // 1. Return fresh verified in-memory live snapshot immediately (0 ms)
  if (
    !forceRefresh &&
    isCompleteLiveSnapshot &&
    inMemoryProductsCache &&
    inMemoryProductsCache.length > 0 &&
    now - lastProductsFetchTime < PRODUCTS_CACHE_TTL_MS
  ) {
    return filterAndEnrichEligible(inMemoryProductsCache, deletedIds);
  }

  // 2. Return fresh verified complete-catalogue storage snapshot immediately if within TTL
  if (!forceRefresh) {
    const verified = readVerifiedCompleteCache();
    if (verified && verified.items.length > 0 && verified.timestamp > 0 && now - verified.timestamp < PRODUCTS_CACHE_TTL_MS) {
      inMemoryProductsCache = verified.items;
      isCompleteLiveSnapshot = true;
      lastProductsFetchTime = verified.timestamp;
      updateCatalogueFingerprint(verified.items);
      return filterAndEnrichEligible(verified.items, deletedIds);
    }
  }

  // 2b. Cooldown guard after network/rate-limit failure so retries never storm backend
  if (!forceRefresh && lastProductsFailureTime > 0 && now - lastProductsFailureTime < PRODUCTS_FAILURE_COOLDOWN_MS) {
    return getProductsFallbackList(deletedIds);
  }

  // 2c. Deduplicate concurrent callers (Homepage + Marketplace) into one shared fetch
  if (pendingProductsFetch) {
    return pendingProductsFetch;
  }

  pendingProductsFetch = (async () => {
    void syncHomepagePlacementsFromServer().catch(() => { });
    const cacheBust = forceRefresh ? Date.now() : undefined;

    // 3. Fetch complete live catalogue using bounded pages.
    // Try page_size=100 first for single-roundtrip speed; automatically fall back to
    // bounded page_size=24 batches on slower mobile networks or cold-start timeouts.
    try {
      let activePageSize = 100;
      let firstPageData: any = null;

      try {
        const firstParams: Record<string, any> = { page: 1, page_size: 100 };
        if (cacheBust) firstParams._ts = cacheBust;
        const { data } = await apiClient.get('/api/v1/products/', {
          params: firstParams,
        });
        firstPageData = data;
      } catch (largeBatchErr: any) {
        console.warn('page_size=100 catalogue fetch failed, falling back to bounded 24-item batches:', largeBatchErr?.message || largeBatchErr);
        activePageSize = 24;
        try {
          firstPageData = await fetchProductPageWithRetry(1, 24, cacheBust);
        } catch (smallBatchErr: any) {
          lastProductsFailureTime = Date.now();
          console.warn('Initial bounded product page fetch failed, falling back to cache:', smallBatchErr?.message || smallBatchErr);
        }
      }

      if (firstPageData) {
        const collectedMap = new Map<string, any>();
        const firstList: any[] = Array.isArray(firstPageData) ? firstPageData : firstPageData?.results || [];
        firstList.forEach((p: any) => {
          if (p && p.id) collectedMap.set(String(p.id), p);
        });

        const expectedTotal = typeof firstPageData?.count === 'number' ? firstPageData.count : firstList.length;
        let nextPage = 2;
        let hasMore = Boolean(firstPageData?.next) || (expectedTotal > 0 && collectedMap.size < expectedTotal && firstList.length > 0);
        let completedAllPages = !hasMore;

        // Progressive non-shrinking update when multiple pages remain
        if (hasMore && collectedMap.size > 0) {
          const partialNormalized = Array.from(collectedMap.values())
            .filter((raw) => isEligibleStorefrontProduct(raw, deletedIds))
            .map((p) => normalizeBackendProductToSummary(p))
            .filter((p) => isEligibleStorefrontProduct(p, deletedIds));
          const baseline = getInstantCompleteCatalogue();
          inMemoryProductsCache = filterAndEnrichEligible(mergeProductsById(baseline, partialNormalized), deletedIds);
          emitCatalogueSynced();
        }

        while (hasMore && nextPage <= MAX_CATALOGUE_PAGES) {
          try {
            const nextData = await fetchProductPageWithRetry(nextPage, activePageSize, cacheBust);
            const nextList: any[] = Array.isArray(nextData) ? nextData : nextData?.results || [];
            if (nextList.length === 0) {
              completedAllPages = true;
              break;
            }
            const beforeSize = collectedMap.size;
            nextList.forEach((p: any) => {
              if (p && p.id) collectedMap.set(String(p.id), p);
            });

            const reportedTotal = typeof nextData?.count === 'number' ? nextData.count : expectedTotal;
            const morePagesRemain =
              Boolean(nextData?.next) ||
              (reportedTotal > 0 && collectedMap.size < reportedTotal && collectedMap.size > beforeSize);

            if (!morePagesRemain) {
              completedAllPages = true;
              hasMore = false;
            } else {
              // Emit progressive batch update so mobile/slow devices never stall waiting for final page
              const partialNormalized = Array.from(collectedMap.values())
                .filter((raw) => isEligibleStorefrontProduct(raw, deletedIds))
                .map((p) => normalizeBackendProductToSummary(p))
                .filter((p) => isEligibleStorefrontProduct(p, deletedIds));
              const baseline = getInstantCompleteCatalogue();
              inMemoryProductsCache = filterAndEnrichEligible(mergeProductsById(baseline, partialNormalized), deletedIds);
              emitCatalogueSynced();
              nextPage++;
            }
          } catch (pageErr: any) {
            console.warn(`Catalogue batch page ${nextPage} failed after retry:`, pageErr?.message || pageErr);
            completedAllPages = false;
            break;
          }
        }

        const normalizedLive = filterAndEnrichEligible(
          Array.from(collectedMap.values())
            .filter((raw) => isEligibleStorefrontProduct(raw, deletedIds))
            .map((p) => normalizeBackendProductToSummary(p)),
          deletedIds
        );

        if (completedAllPages && normalizedLive.length > 0) {
          inMemoryProductsCache = normalizedLive;
          isCompleteLiveSnapshot = true;
          lastProductsFetchTime = Date.now();
          lastProductsFailureTime = 0;
          updateCatalogueFingerprint(normalizedLive, expectedTotal);
          persistCompleteCatalogueSnapshot(normalizedLive, lastProductsFetchTime);
          try {
            const rebuiltSections = getCachedHomepageSections(true);
            if (rebuiltSections.length > 0 && typeof localStorage !== 'undefined') {
              localStorage.setItem(HOMEPAGE_SECTIONS_CACHE_KEY, JSON.stringify(rebuiltSections));
            }
          } catch { }
          emitCatalogueSynced();
          return normalizedLive;
        }

        if (normalizedLive.length > 0) {
          // Partial batch recovery: merge with baseline so already-known products are never lost
          const mergedFallback = filterAndEnrichEligible(
            mergeProductsById(getProductsFallbackList(deletedIds), normalizedLive),
            deletedIds
          );
          inMemoryProductsCache = mergedFallback;
          emitCatalogueSynced();
          return mergedFallback;
        }
      }
    } catch (err) {
      lastProductsFailureTime = Date.now();
      console.warn('Could not fetch real products from backend, checking local cache:', err);
    }

    return getProductsFallbackList(deletedIds);
  })();

  try {
    return await pendingProductsFetch;
  } finally {
    pendingProductsFetch = null;
  }
}

function getMockSections(): HomepageSection[] {
  const data = typeof localStorage !== 'undefined' ? localStorage.getItem('dovi_homepage_sections_db') : null;
  let sections: HomepageSection[] = [];
  if (!data || data === '[]' || !data.includes('sec-new-arrivals') || !data.includes('sec-all-products') || data.includes('sec-flash-deals')) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('dovi_homepage_sections_db', JSON.stringify(SEED_SECTIONS));
      }
    } catch { }
    sections = SEED_SECTIONS;
  } else {
    try {
      sections = JSON.parse(data);
    } catch {
      sections = SEED_SECTIONS;
    }
  }
  const CANONICAL_ORDER_RANK: Record<string, number> = {
    BEST_SELLERS: 1,
    'sec-best-sellers': 1,
    DISCOUNTS: 2,
    DEALS_AND_DISCOUNTS: 2,
    'sec-discounts': 2,
    TRENDING_NOW: 3,
    TRENDING: 3,
    'sec-trending': 3,
    SPECIAL_PROMO: 4,
    SAVE2OWN: 4,
    'sec-special-promo': 4,
    NEW_ARRIVALS: 5,
    'sec-new-arrivals': 5,
    HOT_SALES: 6,
    'sec-hot-sales': 6,
    FEATURED_PRODUCTS: 7,
    FEATURED: 7,
    'sec-featured': 7,
    ALL_PRODUCTS: 8,
    'sec-all-products': 8,
  };

  return sections
    .filter(
      (s) =>
        s.key !== 'FLASH_DEALS' &&
        s.id !== 'sec-flash-deals' &&
        s.key !== 'FEATURED_CATEGORIES' &&
        s.key !== 'TOP_VENDORS' &&
        s.configuration?.layout !== 'VENDOR_GRID' &&
        s.configuration?.layout !== 'CATEGORY_GRID' &&
        s.configuration?.layout !== 'CATEGORY_CIRCLES' &&
        s.configuration?.layout !== 'CATEGORY_PILLS' &&
        s.configuration?.layout !== 'BRAND_GRID'
    )
    .map((s) => {
      const rank = CANONICAL_ORDER_RANK[s.key] || CANONICAL_ORDER_RANK[s.id] || s.sort_order || 99;
      if (s.key === 'DISCOUNTS' || s.id === 'sec-discounts') {
        return {
          ...s,
          name: 'Deals & Discounts',
          title: 'Deals & Discounts',
          sort_order: 2,
          display_order: 2,
          display_limit: 0,
        };
      }
      return {
        ...s,
        sort_order: rank,
        display_order: rank,
        display_limit: s.key === 'SPECIAL_PROMO' ? 1 : 0,
      };
    })
    .sort((a, b) => (CANONICAL_ORDER_RANK[a.key] || a.sort_order || 99) - (CANONICAL_ORDER_RANK[b.key] || b.sort_order || 99));
}

// Helper to populate eligible products for each homepage section without arbitrary truncation
function populateProductsForSection(section: HomepageSection, realProducts: ProductSummary[] = []): ProductSummary[] {
  if (!realProducts || realProducts.length === 0) return [];
  if (section.configuration?.layout === 'BANNER' || section.key === 'SPECIAL_PROMO') return [];

  const deletedIds = getDeletedProductIds();
  const eligibleProducts = deduplicateProducts(
    realProducts.filter((p) => isEligibleStorefrontProduct(p, deletedIds))
  );
  if (eligibleProducts.length === 0) return [];

  if (section.key === 'ALL_PRODUCTS' || section.id === 'sec-all-products') {
    return shuffleCatalogueBalanced(eligibleProducts);
  }

  const mSections = listMerchandisingSections();
  const mSec = mSections.find((s) => s.id === section.id || s.key === section.key);
  const orderedIds = mSec?.product_ids || section.configuration?.manual_product_ids || [];

  let candidates: ProductSummary[] = [];

  switch (section.key) {
    case 'BEST_SELLERS': {
      let effectiveBestIds = [...orderedIds];
      if (effectiveBestIds.length === 0) {
        const defaultBestSec = DEFAULT_CORE_SECTIONS.find((s) => s.key === 'BEST_SELLERS');
        if (defaultBestSec?.product_ids && defaultBestSec.product_ids.length > 0) {
          effectiveBestIds = [...defaultBestSec.product_ids];
        }
      }

      candidates = eligibleProducts.filter(
        (p) => Boolean(p.is_best_seller) || effectiveBestIds.includes(p.id)
      );
      break;
    }

    case 'DISCOUNTS':
    case 'DEALS_AND_DISCOUNTS': {
      candidates = eligibleProducts.filter(
        (p) => (Boolean((p as any).is_discount) || orderedIds.includes(p.id)) &&
          isDiscountActiveNow((p as any).discount_config)
      );
      if (candidates.length === 0 && orderedIds.length > 0) {
        candidates = eligibleProducts.filter((p) => orderedIds.includes(p.id));
      }
      break;
    }

    case 'TRENDING_NOW': {
      candidates = eligibleProducts.filter(
        (p) => Boolean(p.is_trending) || orderedIds.includes(p.id)
      );
      break;
    }

    case 'NEW_ARRIVALS': {
      candidates = eligibleProducts.filter(
        (p) =>
          Boolean(p.is_new_arrival) ||
          orderedIds.includes(p.id) ||
          !p.created_at ||
          Date.now() - new Date(p.created_at).getTime() < 60 * 24 * 3600 * 1000
      );
      candidates = shuffleCatalogueBalanced(candidates);
      break;
    }

    case 'HOT_SALES': {
      candidates = eligibleProducts.filter(
        (p) => Boolean(p.is_hot_sale) || orderedIds.includes(p.id)
      );
      break;
    }

    case 'FEATURED_PRODUCTS':
    case 'FEATURED': {
      candidates = eligibleProducts.filter(
        (p) => Boolean(p.is_featured) || orderedIds.includes(p.id)
      );
      break;
    }

    case 'SAVE2OWN_FEATURED':
    case 'SAVE2OWN_PRODUCTS': {
      candidates = eligibleProducts.filter((p) => parsePriceNumber(p) >= 40000);
      break;
    }

    default: {
      candidates = eligibleProducts.filter((p) => {
        const placement = getProductHomepagePlacement({ id: p.id, description: p.description });
        const hasCustom =
          placement?.custom_section_ids?.includes(section.id) ||
          placement?.custom_section_ids?.includes(section.key);
        return orderedIds.includes(p.id) || Boolean(hasCustom);
      });
      break;
    }
  }

  // Deduplicate and preserve explicit admin order when orderedIds are configured;
  // apply balanced category shuffling to unpinned automatic candidates.
  if (orderedIds.length > 0) {
    const candidateMap = new Map(candidates.map((p) => [p.id, p]));
    const orderedCandidates: ProductSummary[] = [];
    orderedIds.forEach((id) => {
      const p = candidateMap.get(id);
      if (p) {
        orderedCandidates.push(p);
        candidateMap.delete(id);
      }
    });
    const remainingUnpinned = shuffleCatalogueBalanced(Array.from(candidateMap.values()));
    candidates = [...orderedCandidates, ...remainingUnpinned];
  } else {
    candidates = shuffleCatalogueBalanced(candidates);
  }

  // Never impose an arbitrary 24-item cap on homepage sections
  return deduplicateProducts(candidates);
}

function normalizeHeroBannerList(rawList: any[]): HomepageBanner[] {
  return (Array.isArray(rawList) ? rawList : []).map((b: any) => ({
    ...b,
    desktop_image_url: normalizeUrl(b.desktop_image_url) || b.desktop_image_url,
    mobile_image_url: normalizeUrl(b.mobile_image_url) || b.mobile_image_url,
    image_url: normalizeUrl(b.image_url || b.desktop_image_url) || b.image_url,
  }));
}

export function getCachedHeroBanners(): HomepageBanner[] | null {
  if (inMemoryBannersCache && inMemoryBannersCache.items.length > 0) {
    return inMemoryBannersCache.items;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(HERO_BANNERS_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.items) && parsed.items.length > 0) {
          inMemoryBannersCache = {
            items: parsed.items,
            timestamp: Number(parsed.timestamp) || 0,
          };
          return parsed.items;
        }
      }
    }
  } catch { }
  return null;
}

function saveHeroBannersCache(banners: HomepageBanner[]): void {
  if (!Array.isArray(banners) || banners.length === 0) return;
  const payload = { items: banners, timestamp: Date.now() };
  inMemoryBannersCache = payload;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(HERO_BANNERS_CACHE_KEY, JSON.stringify(payload));
    }
  } catch { }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('dovi-banners-updated', { detail: banners }));
  }
}

export const homepageApi = {
  getData: async (options?: { forceRefresh?: boolean }): Promise<HomepageData> => {
    const deletedIds = getDeletedProductIds();

    // Start homepage overview and complete catalogue fetches in parallel instead of a waterfall
    const overviewPromise = (pendingHomepageFetch && !options?.forceRefresh)
      ? pendingHomepageFetch
      : (() => {
          const req = apiClient
            .get('/api/v1/homepage/', {
              params: buildRotationQueryParams({ _ts: Date.now() }),
            })
            .then((res) => res.data)
            .catch(() => null);
          pendingHomepageFetch = req;
          req.finally(() => {
            if (pendingHomepageFetch === req) {
              pendingHomepageFetch = null;
            }
          });
          return req;
        })();

    const productsPromise = fetchRealBackendProducts(options);

    // Hydrate hero banners and initial sections as soon as overview arrives (even before full catalogue completes)
    overviewPromise.then((earlyData) => {
      if (!earlyData) return;
      if (Array.isArray(earlyData.banners) && earlyData.banners.length > 0) {
        saveHeroBannersCache(normalizeHeroBannerList(earlyData.banners));
      }
      if (Array.isArray(earlyData.sections) && earlyData.sections.length > 0) {
        try {
          const earlySections: HomepageSection[] = earlyData.sections
            .filter((s: any) => s && s.is_active !== false)
            .sort((a: any, b: any) => (a.sort_order ?? 99) - (b.sort_order ?? 99))
            .map((s: any) => ({
              ...s,
              products: Array.isArray(s.products)
                ? s.products.map((p: any) => normalizeBackendProductToSummary(p))
                : [],
            }));
          const fallbackPool = getInstantCompleteCatalogue();
          const quickResult = ensureCompleteHomepageCatalogue(earlySections, fallbackPool, deletedIds);
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(HOMEPAGE_SECTIONS_CACHE_KEY, JSON.stringify(quickResult.sections));
          }
          emitCatalogueSynced();
        } catch { }
      }
    }).catch(() => { });

    const [data, realProducts] = await Promise.all([overviewPromise, productsPromise]);

    if (data && Array.isArray(data.sections) && data.sections.length > 0) {
      if (data.server_time) {
        updateServerClockOffset(data.server_time);
      }
      const normalizedBanners: HomepageBanner[] = Array.isArray(data.banners)
        ? normalizeHeroBannerList(data.banners)
        : DEFAULT_HERO_BANNERS;
      if (normalizedBanners.length > 0) {
        saveHeroBannersCache(normalizedBanners);
      }

      const rawBackendSections: HomepageSection[] = data.sections
        .filter((s: any) => s && s.is_active !== false)
        .sort((a: any, b: any) => (a.sort_order ?? 99) - (b.sort_order ?? 99))
        .map((s: any) => {
          const backendProducts = Array.isArray(s.products)
            ? s.products.map((p: any) => normalizeBackendProductToSummary(p))
            : [];
          const hasAuthoritativeServerRotation = Boolean(s.rotation);
          const populatedProducts =
            backendProducts.length > 0 || hasAuthoritativeServerRotation
              ? backendProducts
              : populateProductsForSection(s, realProducts);

          if (
            s.rotation?.rotation_enabled &&
            s.rotation?.rotation_mode === 'REFRESH' &&
            populatedProducts.length > 0
          ) {
            recordRefreshShownSelection(
              s.key,
              populatedProducts.map((p: ProductSummary) => String(p.id))
            );
          }

          return {
            ...s,
            rotation: s.rotation || null,
            products: populatedProducts,
          };
        });

      const completeResult = ensureCompleteHomepageCatalogue(rawBackendSections, realProducts, deletedIds);

      try {
        localStorage.setItem(HOMEPAGE_SECTIONS_CACHE_KEY, JSON.stringify(completeResult.sections));
      } catch { }

      return {
        server_time: data.server_time,
        banners: normalizedBanners.length > 0 ? normalizedBanners : DEFAULT_HERO_BANNERS,
        sections: completeResult.sections,
        allProducts: completeResult.allProducts,
      };
    }

    const rawSections = getMockSections();
    const builtSections = rawSections
      .filter((s) => s.is_active)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((s) => {
        const populatedProducts = populateProductsForSection(s, realProducts);

        let vendors = s.vendors;
        if (s.key === 'TOP_VENDORS' && realProducts.length > 0) {
          const realVendorsMap = new Map<string, any>();
          realProducts.forEach((rp) => {
            if (rp.vendor_name && rp.vendor_name !== 'Verified Vendor') {
              const vId = typeof rp.vendor === 'object' ? rp.vendor.id : rp.vendor || rp.vendor_name;
              if (!realVendorsMap.has(vId)) {
                realVendorsMap.set(vId, {
                  id: vId,
                  name: rp.vendor_name,
                  rating: rp.average_rating || '0.0',
                  location: 'Lagos, Nigeria',
                });
              }
            }
          });
          const realVendors = Array.from(realVendorsMap.values());
          vendors = [...realVendors, ...(s.vendors || [])].slice(0, 6);
        }

        return {
          ...s,
          vendors,
          products: populatedProducts,
        };
      });

    const completeResult = ensureCompleteHomepageCatalogue(builtSections, realProducts, deletedIds);

    try {
      localStorage.setItem(HOMEPAGE_SECTIONS_CACHE_KEY, JSON.stringify(completeResult.sections));
    } catch { }

    return {
      banners: DEFAULT_HERO_BANNERS,
      sections: completeResult.sections,
      allProducts: completeResult.allProducts,
    };
  },

  getBanners: async (): Promise<HomepageBanner[]> => {
    if (pendingHomepageFetch) {
      try {
        const overviewData = await pendingHomepageFetch;
        if (overviewData && Array.isArray(overviewData.banners) && overviewData.banners.length > 0) {
          const normalized = normalizeHeroBannerList(overviewData.banners);
          saveHeroBannersCache(normalized);
          return normalized;
        }
      } catch { }
    }
    if (inMemoryBannersCache && Date.now() - inMemoryBannersCache.timestamp < PRODUCTS_CACHE_TTL_MS) {
      return inMemoryBannersCache.items;
    }
    try {
      const { data } = await apiClient.get('/api/v1/homepage/banners/');
      if (Array.isArray(data) && data.length > 0) {
        const normalized = normalizeHeroBannerList(data);
        saveHeroBannersCache(normalized);
        return normalized;
      }
    } catch { }
    return getCachedHeroBanners() || DEFAULT_HERO_BANNERS;
  },

  getCampaignProducts: async (campaignKey: string): Promise<{ campaign_key: string; banner: HomepageBanner | null; total_products: number; products: ProductSummary[] }> => {
    try {
      const { data } = await apiClient.get(`/api/v1/campaigns/${campaignKey}/products/`);
      if (data && Array.isArray(data.products)) {
        return data;
      }
    } catch { }
    return {
      campaign_key: campaignKey,
      banner: DEFAULT_HERO_BANNERS.find(b => b.campaign_key === campaignKey || b.id === campaignKey) || null,
      total_products: 0,
      products: [],
    };
  },

  getSections: async (): Promise<HomepageSection[]> => {
    const realProducts = await fetchRealBackendProducts();
    try {
      const { data } = await apiClient.get('/api/v1/homepage/sections/', {
        params: buildRotationQueryParams({ _ts: Date.now() }),
      });
      return data;
    } catch {
      return getMockSections().map((s) => ({
        ...s,
        products: populateProductsForSection(s, realProducts),
      }));
    }
  },
};

/**
 * Applies a targeted server rotation payload (`GET /api/v1/homepage/rotations/active/`)
 * strictly to the affected featured homepage sections while preserving ALL_PRODUCTS,
 * unchanged sections, and customer scroll position.
 */
export function applyActiveRotationsToSections(
  currentSections: HomepageSection[],
  payload: ActiveRotationsResponse
): HomepageSection[] {
  if (!payload || !Array.isArray(payload.sections) || payload.sections.length === 0) {
    return currentSections;
  }

  const deletedIds = getDeletedProductIds();
  const catalogue = getInstantCompleteCatalogue();
  const catalogueById = new Map<string, ProductSummary>(
    catalogue.map((p) => [String(p.id), p])
  );

  const byKeyOrId = new Map<string, (typeof payload.sections)[number]>();
  for (const item of payload.sections) {
    if (item.section_key) byKeyOrId.set(item.section_key, item);
    if (item.section_id) byKeyOrId.set(item.section_id, item);
  }

  let anyChanged = false;
  const updated = currentSections.map((sec) => {
    if (sec.key === 'ALL_PRODUCTS' || sec.key === 'SPECIAL_PROMO' || sec.configuration?.layout === 'BANNER') {
      return sec;
    }
    const rot = byKeyOrId.get(sec.key) || byKeyOrId.get(sec.id);
    if (!rot) return sec;

    let nextProducts: ProductSummary[] = [];
    if (Array.isArray(rot.products) && rot.products.length > 0) {
      nextProducts = deduplicateProducts(
        rot.products
          .map((raw) => normalizeBackendProductToSummary(raw))
          .filter((p) => isEligibleStorefrontProduct(p, deletedIds))
      );
    } else if (Array.isArray(rot.active_product_ids)) {
      nextProducts = deduplicateProducts(
        rot.active_product_ids
          .map((pid) => catalogueById.get(String(pid)))
          .filter((p): p is ProductSummary => Boolean(p) && isEligibleStorefrontProduct(p, deletedIds))
      );
    }

    const prevIds = (sec.products || []).map((p) => String(p.id)).join(',');
    const nextIds = nextProducts.map((p) => String(p.id)).join(',');
    const prevCycle = sec.rotation?.rotation_cycle ?? -1;
    const prevNextAt = sec.rotation?.next_rotation_at ?? null;

    if (
      prevIds === nextIds &&
      prevCycle === rot.rotation_cycle &&
      prevNextAt === rot.next_rotation_at &&
      sec.rotation?.rotation_mode === rot.rotation_mode
    ) {
      return sec;
    }

    anyChanged = true;
    const { products: _omitProducts, section_title: _t, section_name: _n, ...rotationMeta } = rot;
    return {
      ...sec,
      display_limit: rot.display_count || sec.display_limit,
      rotation: rotationMeta,
      products: nextProducts,
    };
  });

  if (anyChanged) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(HOMEPAGE_SECTIONS_CACHE_KEY, JSON.stringify(updated));
      }
    } catch { }
  }

  return anyChanged ? updated : currentSections;
}

export const DEFAULT_HERO_BANNERS: HomepageBanner[] = [
  {
    id: 'ban-hero-launch',
    campaign_key: 'launch',
    title: 'DOVI Launch Campaign',
    subtitle: 'Discover More, Shop Smart',
    cta_text: 'Shop Now',
    cta_url: '/promotions/launch',
    desktop_image_url: '/images/hero/hero_launch_campaign.jpg',
    mobile_image_url: '/images/hero/hero_launch_campaign.jpg',
    image_url: '/images/hero/hero_launch_campaign.jpg',
    is_active: true,
    display_order: 1,
    slide_interval_ms: 5000,
    start_date: '2026-11-20T00:00:00Z',
    end_date: '2026-12-31T23:59:59Z',
  },
  {
    id: 'ban-hero-black-friday',
    campaign_key: 'black-friday',
    title: 'Black Friday Mega Deals',
    subtitle: 'Up to 70% OFF on Selected Products',
    cta_text: 'Shop the Deals',
    cta_url: '/promotions/black-friday',
    desktop_image_url: '/images/hero/hero_black_friday.jpg',
    mobile_image_url: '/images/hero/hero_black_friday.jpg',
    image_url: '/images/hero/hero_black_friday.jpg',
    is_active: true,
    display_order: 2,
    slide_interval_ms: 5000,
    start_date: '2026-11-20T00:00:00Z',
    end_date: '2026-12-31T23:59:59Z',
  },
  {
    id: 'ban-hero-price-drops',
    campaign_key: 'price-drops',
    title: 'Price Drops',
    subtitle: 'More Value, Less Spending on Selected Products',
    cta_text: 'Shop Price Drops',
    cta_url: '/promotions/price-drops',
    desktop_image_url: '/images/hero/hero_price_drops.jpg',
    mobile_image_url: '/images/hero/hero_price_drops.jpg',
    image_url: '/images/hero/hero_price_drops.jpg',
    is_active: true,
    display_order: 3,
    slide_interval_ms: 5000,
    start_date: '2026-11-20T00:00:00Z',
    end_date: '2026-12-31T23:59:59Z',
  },
  {
    id: 'ban-hero-free-gifts',
    campaign_key: 'rewards',
    title: 'Free Gifts & Shopping Rewards',
    subtitle: 'Shop qualifying products and unlock exciting rewards!',
    cta_text: 'Claim Your Free Gift',
    cta_url: '/promotions/giveaway',
    desktop_image_url: '/images/hero/hero_free_gifts.jpg',
    mobile_image_url: '/images/hero/hero_free_gifts.jpg',
    image_url: '/images/hero/hero_free_gifts.jpg',
    is_active: true,
    display_order: 4,
    slide_interval_ms: 5000,
    start_date: '2026-11-20T00:00:00Z',
    end_date: '2026-12-31T23:59:59Z',
  },
  {
    id: 'ban-hero-limited-deals',
    campaign_key: 'limited-deals',
    title: 'Limited-Time Deals',
    subtitle: "Don't Miss Out on Special Offers - Up to 50% OFF",
    cta_text: 'Shop Limited Deals',
    cta_url: '/promotions/limited-deals',
    desktop_image_url: '/images/hero/hero_limited_deals.jpg',
    mobile_image_url: '/images/hero/hero_limited_deals.jpg',
    image_url: '/images/hero/hero_limited_deals.jpg',
    is_active: true,
    display_order: 5,
    slide_interval_ms: 5000,
    start_date: '2026-11-20T00:00:00Z',
    end_date: '2026-12-31T23:59:59Z',
  },
  {
    id: 'ban-hero-christmas-deals',
    campaign_key: 'christmas',
    title: 'Christmas Deals',
    subtitle: 'Up to 60% OFF - Festive Gifts & Luxury Items',
    cta_text: 'Shop Now',
    cta_url: '/promotions/christmas',
    desktop_image_url: '/images/hero/hero_christmas_deals.jpg',
    mobile_image_url: '/images/hero/hero_christmas_deals.jpg',
    image_url: '/images/hero/hero_christmas_deals.jpg',
    is_active: true,
    display_order: 6,
    slide_interval_ms: 5000,
    start_date: '2026-11-20T00:00:00Z',
    end_date: '2026-12-31T23:59:59Z',
  },
];

export function getCachedHomepageSections(rebuildFromCatalogue = false): HomepageSection[] {
  const isExcluded = (s: HomepageSection) =>
    s.key === 'FEATURED_CATEGORIES' ||
    s.key === 'TOP_VENDORS' ||
    s.configuration?.layout === 'VENDOR_GRID' ||
    s.configuration?.layout === 'CATEGORY_GRID' ||
    s.configuration?.layout === 'CATEGORY_CIRCLES' ||
    s.configuration?.layout === 'CATEGORY_PILLS' ||
    s.configuration?.layout === 'BRAND_GRID';

  const completeCatalogue = getInstantCompleteCatalogue();
  const deletedIds = getDeletedProductIds();

  if (!rebuildFromCatalogue) {
    try {
      const cached = typeof localStorage !== 'undefined' ? localStorage.getItem(HOMEPAGE_SECTIONS_CACHE_KEY) : null;
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const filtered = parsed.filter((s: HomepageSection) => s.is_active && !isExcluded(s));
          return ensureCompleteHomepageCatalogue(filtered, completeCatalogue, deletedIds).sections;
        }
      }
    } catch { }
  }

  try {
    const rawSections = getMockSections();
    const built = rawSections
      .filter((s) => s.is_active && !isExcluded(s))
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((s) => ({
        ...s,
        products: populateProductsForSection(s, completeCatalogue),
      }));
    return ensureCompleteHomepageCatalogue(built, completeCatalogue, deletedIds).sections;
  } catch {
    return [];
  }
}
