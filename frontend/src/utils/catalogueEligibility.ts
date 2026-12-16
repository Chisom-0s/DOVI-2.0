import type { HomepageSection, ProductSummary } from '@/types';
import { shuffleCatalogueBalanced } from './catalogueShuffle';

const EXCLUDED_PRODUCT_STATUSES = new Set([
  'ARCHIVED',
  'DELETED',
  'DRAFT',
  'UNPUBLISHED',
  'INACTIVE',
  'REJECTED',
]);

/**
 * Single authoritative storefront product eligibility predicate shared by
 * BOTH the Homepage and the Marketplace (/products).
 *
 * Guarantees that the Homepage and Marketplace always evaluate the exact same
 * eligible published catalogue across desktop, tablet, and mobile.
 */
export function isEligibleStorefrontProduct(
  product: (Partial<ProductSummary> & { is_active?: boolean; is_published?: boolean }) | null | undefined,
  deletedIds: string[] = []
): product is ProductSummary {
  if (!product || !product.id) return false;
  const idStr = String(product.id).trim();
  if (!idStr || idStr.startsWith('prod-')) return false;
  if (deletedIds.length > 0 && deletedIds.includes(idStr)) return false;

  const status = String(product.status || 'PUBLISHED').toUpperCase().trim();
  if (EXCLUDED_PRODUCT_STATUSES.has(status)) return false;
  if (product.is_active === false || product.is_published === false) return false;

  return true;
}

/**
 * Deduplicates a list of products by product ID while preserving original order.
 */
export function deduplicateProducts<T extends { id?: string }>(products: T[] = []): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of products) {
    if (!item || !item.id) continue;
    const id = String(item.id);
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(item);
  }
  return result;
}

/**
 * Merges incoming products into a base list by ID so newer records update
 * existing ones without losing any products or creating duplicates.
 */
export function mergeProductsById<T extends { id?: string }>(base: T[] = [], incoming: T[] = []): T[] {
  const map = new Map<string, T>();
  for (const item of base) {
    if (item && item.id) map.set(String(item.id), item);
  }
  for (const item of incoming) {
    if (item && item.id) map.set(String(item.id), item);
  }
  return Array.from(map.values());
}

/**
 * Deterministic newest-first ordering matching Marketplace default sorting.
 */
export function sortProductsNewestFirst(products: ProductSummary[] = []): ProductSummary[] {
  return [...products].sort((a, b) => {
    const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
    const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
    const safeA = Number.isFinite(timeA) ? timeA : 0;
    const safeB = Number.isFinite(timeB) ? timeB : 0;
    return safeB - safeA;
  });
}

/**
 * Reads locally flagged deleted product IDs safely across browser/SSR contexts.
 */
export function getDeletedProductIds(): string[] {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const parsed = JSON.parse(window.localStorage.getItem('dovi_deleted_product_ids') || '[]');
      return Array.isArray(parsed) ? parsed.map(String) : [];
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

/**
 * Ensures Homepage sections:
 *  1. Contain only eligible storefront products with zero duplicates within each section.
 *  2. Always include the complete eligible Marketplace catalogue inside the
 *     `ALL_PRODUCTS` grid section so that every single eligible product displayed
 *     on Marketplace also appears on the Homepage on desktop, tablet, and mobile.
 */
export function ensureCompleteHomepageCatalogue(
  sections: HomepageSection[],
  completeCatalogue: ProductSummary[],
  deletedIds: string[] = getDeletedProductIds()
): { sections: HomepageSection[]; allProducts: ProductSummary[] } {
  const eligibleCatalogue = shuffleCatalogueBalanced(
    deduplicateProducts(
      (completeCatalogue || []).filter((p) => isEligibleStorefrontProduct(p, deletedIds))
    )
  );
  const eligibleById = new Map<string, ProductSummary>(
    eligibleCatalogue.map((p) => [String(p.id), p])
  );

  const cleanedSections: HomepageSection[] = [];
  let hasAllProductsSection = false;

  for (const section of sections || []) {
    if (!section) continue;
    if (section.key === 'ALL_PRODUCTS' || section.id === 'sec-all-products') {
      hasAllProductsSection = true;
      cleanedSections.push({
        ...section,
        id: section.id || 'sec-all-products',
        key: 'ALL_PRODUCTS',
        is_active: true,
        visible: true,
        display_limit: 0,
        configuration: {
          ...section.configuration,
          layout: 'PRODUCT_GRID',
          cta_text: section.configuration?.cta_text || 'View Marketplace',
          cta_url: section.configuration?.cta_url || '/products',
        },
        products: eligibleCatalogue,
      });
      continue;
    }

    const isBanner = section.configuration?.layout === 'BANNER' || section.key === 'SPECIAL_PROMO';
    if (isBanner) {
      cleanedSections.push(section);
      continue;
    }

    // Reconcile section items against the authoritative eligible catalogue so
    // unpublished/deleted products never linger and duplicates cannot occur.
    const normalizedProducts = deduplicateProducts(
      (section.products || [])
        .map((p) => (p && p.id && eligibleById.has(String(p.id)) ? eligibleById.get(String(p.id))! : p))
        .filter((p) => isEligibleStorefrontProduct(p, deletedIds))
    );

    cleanedSections.push({
      ...section,
      display_limit: section.rotation?.display_count || section.display_limit || 0,
      products: normalizedProducts,
    });
  }

  if (!hasAllProductsSection) {
    cleanedSections.push({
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
      products: eligibleCatalogue,
    });
  }

  return {
    sections: cleanedSections,
    allProducts: eligibleCatalogue,
  };
}
