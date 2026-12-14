// ============================================================
// DOVI 2.0 — Smart Catalogue Shuffling
// Produces a deterministic, 24-hour stable, category-balanced
// product sequence shared by Homepage and Marketplace across
// desktop, tablet, and mobile.
//
// Guarantees:
//  - Mixes products across categories (and subcategories) to avoid
//    consecutive same-category clusters from upload batches.
//  - Stable during browsing; rotates automatically once every 24h (WAT).
//  - Includes every eligible product with zero omissions and zero duplicates.
//  - Newly published products are immediately included mid-day without
//    waiting for the next 24-hour rotation.
// ============================================================

import type { ProductSummary } from '@/types';
import { deduplicateProducts } from './catalogueEligibility';

const SHUFFLE_VERSION = 'dovi-catalogue-v1';
const WAT_OFFSET_MS = 60 * 60 * 1000; // UTC+1 (West Africa Time)

/**
 * Deterministic 32-bit FNV-1a hash used to produce stable daily ordering
 * without Math.random() flicker across renders or devices.
 */
export function hashString32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Returns the 24-hour seed key (refreshes once per day at 00:00 WAT).
 */
export function getDailyShuffleSeed(asOfDate: Date = new Date()): string {
  const safeMs = Number.isFinite(asOfDate.getTime()) ? asOfDate.getTime() : Date.now();
  const watDay = new Date(safeMs + WAT_OFFSET_MS).toISOString().slice(0, 10);
  return `${SHUFFLE_VERSION}:${watDay}`;
}

/**
 * Resolves a product's normalized main category key for cross-category mixing.
 */
export function resolveProductCategoryKey(product: Partial<ProductSummary> | any): string {
  if (!product) return 'general';
  const catSlug =
    typeof product.category_slug === 'string' && product.category_slug.trim()
      ? product.category_slug
      : null;
  const catObj =
    typeof product.category === 'object' && product.category !== null
      ? product.category.slug || product.category.name || product.category.id
      : typeof product.category === 'string' && product.category.trim()
      ? product.category
      : null;
  const catName =
    typeof product.category_name === 'string' && product.category_name.trim()
      ? product.category_name
      : null;

  const raw = catSlug || catObj || catName || 'general';
  const normalized = String(raw)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'general';
}

/**
 * Resolves a product's normalized subcategory key for intra-category diversity
 * (e.g. mixing necklaces, handbags, and watches even within one main category).
 */
export function resolveProductSubcategoryKey(product: Partial<ProductSummary> | any): string {
  if (!product) return '_default';
  const raw =
    product.subcategory_slug ||
    (typeof product.subcategory === 'object' && product.subcategory !== null
      ? product.subcategory.slug || product.subcategory.name || product.subcategory.id
      : product.subcategory) ||
    product.subcategory_name ||
    '';
  const normalized = String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || '_default';
}

interface Bucket<T> {
  key: string;
  rank: number;
  items: T[];
}

/**
 * Interleaves pre-ordered buckets using greedy max-remaining scheduling with
 * immediate-neighbor avoidance. Guarantees 0 consecutive items from the same
 * bucket whenever maxBucketSize <= ceil(N / 2), and mathematically minimizes
 * consecutive runs otherwise.
 */
function interleaveBuckets<T>(buckets: Bucket<T>[], seed: string): T[] {
  const active = buckets
    .filter((b) => b.items.length > 0)
    .map((b) => ({ key: b.key, rank: b.rank, items: [...b.items] }));

  if (active.length === 0) return [];
  if (active.length === 1) return active[0].items;

  const result: T[] = [];
  let lastKey: string | null = null;
  let prevKey: string | null = null;

  while (true) {
    const remainingBuckets = active.filter((b) => b.items.length > 0);
    if (remainingBuckets.length === 0) break;

    if (remainingBuckets.length === 1) {
      result.push(...remainingBuckets[0].items);
      break;
    }

    // Prefer buckets different from the immediately preceding picked bucket
    const nonConsecutive = remainingBuckets.filter((b) => b.key !== lastKey);
    const pool = nonConsecutive.length > 0 ? nonConsecutive : remainingBuckets;

    const maxRemaining = Math.max(...pool.map((b) => b.items.length));
    const totalRemaining = remainingBuckets.reduce((sum, b) => sum + b.items.length, 0);

    // Must pick strictly from max-remaining bucket when a single category is near/above 50%
    // to guarantee optimal spacing across the tail; otherwise allow 2-step diversity among near-ties.
    const mustLockLargest = maxRemaining >= Math.ceil(totalRemaining / 2);
    let candidates = pool.filter((b) => b.items.length === maxRemaining);

    if (!mustLockLargest && prevKey && candidates.every((b) => b.key === prevKey)) {
      const alt = pool.filter((b) => b.key !== prevKey && b.items.length >= maxRemaining - 1);
      if (alt.length > 0) {
        candidates = alt;
      }
    }

    // Break ties deterministically using daily bucket rank + position salt for smooth daily rotation
    candidates.sort((a, b) => {
      if (b.items.length !== a.items.length) return b.items.length - a.items.length;
      const ha = hashString32(`${seed}:slot:${result.length}:${a.key}`);
      const hb = hashString32(`${seed}:slot:${result.length}:${b.key}`);
      if (ha !== hb) return ha - hb;
      return a.rank - b.rank;
    });

    const chosen = candidates[0];
    const nextItem = chosen.items.shift();
    if (nextItem !== undefined) {
      result.push(nextItem);
      prevKey = lastKey;
      lastKey = chosen.key;
    }
  }

  return result;
}

/**
 * Returns a balanced, category-mixed product sequence that:
 *  - Includes 100% of unique input products (0 omissions, 0 duplicates).
 *  - Mixes products across categories and subcategories.
 *  - Remains completely stable throughout a 24-hour window (no render-to-render jumping).
 *  - Refreshes automatically once every 24 hours.
 *  - Immediately integrates newly published products mid-day.
 */
export function shuffleCatalogueBalanced(
  products: ProductSummary[] = [],
  options?: { asOfDate?: Date; seedOverride?: string }
): ProductSummary[] {
  const unique = deduplicateProducts(products || []);
  if (unique.length <= 1) return unique;

  const seed = options?.seedOverride || getDailyShuffleSeed(options?.asOfDate);

  // 1. Group products by main category
  const byCategory = new Map<string, ProductSummary[]>();
  for (const product of unique) {
    const catKey = resolveProductCategoryKey(product);
    const list = byCategory.get(catKey);
    if (list) {
      list.push(product);
    } else {
      byCategory.set(catKey, [product]);
    }
  }

  // 2. Within each main category, deterministically shuffle and interleave subcategories
  const categoryBuckets: Bucket<ProductSummary>[] = [];
  byCategory.forEach((catItems, catKey) => {
    const bySub = new Map<string, ProductSummary[]>();
    for (const item of catItems) {
      const subKey = resolveProductSubcategoryKey(item);
      const list = bySub.get(subKey);
      if (list) {
        list.push(item);
      } else {
        bySub.set(subKey, [item]);
      }
    }

    const subBuckets: Bucket<ProductSummary>[] = [];
    bySub.forEach((subItems, subKey) => {
      const sortedSubItems = [...subItems].sort((a, b) => {
        const ha = hashString32(`${seed}:prod:${String(a.id)}`);
        const hb = hashString32(`${seed}:prod:${String(b.id)}`);
        if (ha !== hb) return ha - hb;
        return String(a.id).localeCompare(String(b.id));
      });
      subBuckets.push({
        key: subKey,
        rank: hashString32(`${seed}:sub:${catKey}:${subKey}`),
        items: sortedSubItems,
      });
    });

    const mixedWithinCategory = interleaveBuckets(subBuckets, `${seed}:in:${catKey}`);
    categoryBuckets.push({
      key: catKey,
      rank: hashString32(`${seed}:cat:${catKey}`),
      items: mixedWithinCategory,
    });
  });

  // 3. Interleave across all main categories for natural cross-category diversity
  return interleaveBuckets(categoryBuckets, seed);
}
