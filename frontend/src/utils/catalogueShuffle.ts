// ============================================================
// DOVI 2.0 — Smart Catalogue Shuffling
// Produces a deterministic, 24-hour stable, category-balanced
// product sequence shared by Homepage and Marketplace across
// desktop, tablet, and mobile.
//
// Performance & Stability Guarantees:
//  - Memoized by (24h seed + product ID set) so repeated calls during
//    renders, navigation, or syncs are O(1) without recomputing buckets.
//  - Session-stable order lock: existing products keep their exact
//    positions during a browsing session; newly published products are
//    inserted into balanced non-adjacent slots without rearranging
//    already-visible products or disturbing scroll position.
//  - Rotates automatically once every 24 hours (00:00 WAT).
//  - Includes every eligible product with zero omissions and zero duplicates.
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
  cursor: number;
}

/**
 * Low-allocation O(N * K) greedy max-remaining interleaver with immediate-neighbor
 * avoidance. Avoids per-iteration array allocations and sorting overhead so even
 * 200+ product catalogues interleave in sub-millisecond time on mobile CPUs.
 */
function interleaveBuckets<T>(buckets: Bucket<T>[], seed: string): T[] {
  const active: Bucket<T>[] = [];
  let totalRemaining = 0;
  for (let i = 0; i < buckets.length; i++) {
    const b = buckets[i];
    if (b.items.length > 0) {
      active.push({ key: b.key, rank: b.rank, items: b.items, cursor: 0 });
      totalRemaining += b.items.length;
    }
  }

  if (active.length === 0) return [];
  if (active.length === 1) return [...active[0].items];

  const result: T[] = new Array(totalRemaining);
  let outIdx = 0;
  let lastKey: string | null = null;
  let prevKey: string | null = null;

  while (totalRemaining > 0) {
    // 1. Find max remaining count among non-consecutive buckets (fallback to all if only 1 bucket left)
    let maxNonConsec = 0;
    let nonConsecCount = 0;
    let maxAll = 0;

    for (let i = 0; i < active.length; i++) {
      const rem = active[i].items.length - active[i].cursor;
      if (rem <= 0) continue;
      if (rem > maxAll) maxAll = rem;
      if (active[i].key !== lastKey) {
        nonConsecCount++;
        if (rem > maxNonConsec) maxNonConsec = rem;
      }
    }

    const useNonConsec = nonConsecCount > 0;
    const targetMax = useNonConsec ? maxNonConsec : maxAll;
    const mustLockLargest = targetMax >= Math.ceil(totalRemaining / 2);

    // 2. Single-pass deterministic winner selection without creating temp arrays
    let chosen: Bucket<T> | null = null;
    let chosenHash = 0;
    let chosenMatchesPrev = true;

    for (let i = 0; i < active.length; i++) {
      const b = active[i];
      const rem = b.items.length - b.cursor;
      if (rem <= 0) continue;
      if (useNonConsec && b.key === lastKey) continue;

      const isPrev = prevKey !== null && b.key === prevKey;
      const eligible =
        rem === targetMax ||
        (!mustLockLargest && !isPrev && rem >= targetMax - 1);
      if (!eligible) continue;

      const bHash = hashString32(`${seed}:slot:${outIdx}:${b.key}`);

      if (!chosen) {
        chosen = b;
        chosenHash = bHash;
        chosenMatchesPrev = isPrev;
        continue;
      }

      const chosenRem = chosen.items.length - chosen.cursor;

      // Prefer avoiding 2-step repeat when not locked to strictly largest bucket
      if (!mustLockLargest && chosenMatchesPrev && !isPrev) {
        chosen = b;
        chosenHash = bHash;
        chosenMatchesPrev = isPrev;
        continue;
      }
      if (!mustLockLargest && !chosenMatchesPrev && isPrev) {
        continue;
      }

      // Higher remaining count wins; ties break deterministically by slot hash then bucket rank
      if (
        rem > chosenRem ||
        (rem === chosenRem &&
          (bHash < chosenHash || (bHash === chosenHash && b.rank < chosen.rank)))
      ) {
        chosen = b;
        chosenHash = bHash;
        chosenMatchesPrev = isPrev;
      }
    }

    if (!chosen) break;
    result[outIdx++] = chosen.items[chosen.cursor++];
    totalRemaining--;
    prevKey = lastKey;
    lastKey = chosen.key;
  }

  return outIdx === result.length ? result : result.slice(0, outIdx);
}

// ============================================================
// Memoization & Session-Stable Incremental Order Cache
// ============================================================
interface CachedOrderEntry {
  orderedIds: string[];
}

const ORDER_MEMO_CACHE = new Map<string, CachedOrderEntry>();
const MAX_MEMO_ENTRIES = 32;

// Tracks the stable base session order for the main storefront catalogue per 24h seed
let sessionSeed: string | null = null;
let sessionBaseOrderedIds: string[] = [];

/**
 * Resets internal shuffle memoization caches (primarily for deterministic testing).
 */
export function resetShuffleSessionCache(): void {
  ORDER_MEMO_CACHE.clear();
  sessionSeed = null;
  sessionBaseOrderedIds = [];
}

function buildOrderKey(seed: string, unique: ProductSummary[]): string {
  // Fast order-independent set signature using sorted IDs (so same catalogue in
  // any input order hits the exact same cached shuffled ID list)
  const ids = new Array<string>(unique.length);
  for (let i = 0; i < unique.length; i++) {
    ids[i] = String(unique[i].id);
  }
  ids.sort();
  return `${seed}|${unique.length}|${ids.join(',')}`;
}

function computeFreshShuffledIds(unique: ProductSummary[], seed: string): string[] {
  // 1. Group products by main category
  const byCategory = new Map<string, ProductSummary[]>();
  for (let i = 0; i < unique.length; i++) {
    const product = unique[i];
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
    for (let i = 0; i < catItems.length; i++) {
      const item = catItems[i];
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
      const hashed = subItems.map((item) => ({
        item,
        h: hashString32(`${seed}:prod:${String(item.id)}`),
      }));
      hashed.sort((a, b) =>
        a.h !== b.h ? a.h - b.h : String(a.item.id).localeCompare(String(b.item.id))
      );
      subBuckets.push({
        key: subKey,
        rank: hashString32(`${seed}:sub:${catKey}:${subKey}`),
        items: hashed.map((x) => x.item),
        cursor: 0,
      });
    });

    const mixedWithinCategory = interleaveBuckets(subBuckets, `${seed}:in:${catKey}`);
    categoryBuckets.push({
      key: catKey,
      rank: hashString32(`${seed}:cat:${catKey}`),
      items: mixedWithinCategory,
      cursor: 0,
    });
  });

  // 3. Interleave across all main categories for natural cross-category diversity
  return interleaveBuckets(categoryBuckets, seed).map((p) => String(p.id));
}

/**
 * Inserts newly published products mid-session into balanced non-adjacent category
 * positions without rearranging existing products in the customer's active view.
 */
function mergeNewProductsStably(
  existingOrderIds: string[],
  byId: Map<string, ProductSummary>,
  seed: string
): string[] {
  const resultIds: string[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < existingOrderIds.length; i++) {
    const id = existingOrderIds[i];
    if (byId.has(id) && !seen.has(id)) {
      seen.add(id);
      resultIds.push(id);
    }
  }

  const newItems: ProductSummary[] = [];
  byId.forEach((prod, id) => {
    if (!seen.has(id)) {
      newItems.push(prod);
    }
  });

  if (newItems.length === 0) {
    return resultIds;
  }

  // Deterministic order for incoming new items
  newItems.sort((a, b) => {
    const ha = hashString32(`${seed}:new:${String(a.id)}`);
    const hb = hashString32(`${seed}:new:${String(b.id)}`);
    return ha !== hb ? ha - hb : String(a.id).localeCompare(String(b.id));
  });

  for (let n = 0; n < newItems.length; n++) {
    const item = newItems[n];
    const itemId = String(item.id);
    const itemCat = resolveProductCategoryKey(item);

    // Pick a deterministic preferred insertion slot (preferring non-adjacent category neighbors)
    const len = resultIds.length;
    if (len === 0) {
      resultIds.push(itemId);
      continue;
    }

    const startSlot = hashString32(`${seed}:ins:${itemId}`) % (len + 1);
    let chosenSlot = len;
    for (let offset = 0; offset <= len; offset++) {
      const idx = (startSlot + offset) % (len + 1);
      const prevCat = idx > 0 ? resolveProductCategoryKey(byId.get(resultIds[idx - 1])) : null;
      const nextCat = idx < len ? resolveProductCategoryKey(byId.get(resultIds[idx])) : null;
      if (prevCat !== itemCat && nextCat !== itemCat) {
        chosenSlot = idx;
        break;
      }
    }

    resultIds.splice(chosenSlot, 0, itemId);
  }

  return resultIds;
}

/**
 * Returns a balanced, category-mixed product sequence that:
 *  - Includes 100% of unique input products (0 omissions, 0 duplicates).
 *  - Mixes products across categories and subcategories.
 *  - Is memoized for O(1) instant repeat calls during renders & navigation.
 *  - Keeps existing product positions stable within a browsing session when new
 *    products arrive mid-day, preventing scroll jumps.
 *  - Refreshes automatically once every 24 hours.
 */
export function shuffleCatalogueBalanced(
  products: ProductSummary[] = [],
  options?: { asOfDate?: Date; seedOverride?: string; bypassSessionLock?: boolean }
): ProductSummary[] {
  const unique = deduplicateProducts(products || []);
  if (unique.length <= 1) return unique;

  const isCustomDateOrSeed = Boolean(options?.asOfDate || options?.seedOverride);
  const seed = options?.seedOverride || getDailyShuffleSeed(options?.asOfDate);

  const byId = new Map<string, ProductSummary>();
  for (let i = 0; i < unique.length; i++) {
    byId.set(String(unique[i].id), unique[i]);
  }

  // 1. O(1) Memoization hit for identical (seed + product ID set)
  const cacheKey = buildOrderKey(seed, unique);
  const cached = ORDER_MEMO_CACHE.get(cacheKey);
  if (cached) {
    const out: ProductSummary[] = new Array(cached.orderedIds.length);
    let valid = true;
    for (let i = 0; i < cached.orderedIds.length; i++) {
      const p = byId.get(cached.orderedIds[i]);
      if (!p) {
        valid = false;
        break;
      }
      out[i] = p;
    }
    if (valid) return out;
  }

  // 2. Session-stable incremental update when default daily browsing adds/removes
  //    a small number of products mid-session (prevents catalog reshuffle while scrolling)
  let orderedIds: string[];
  const canUseSessionLock =
    !isCustomDateOrSeed &&
    !options?.bypassSessionLock &&
    sessionSeed === seed &&
    sessionBaseOrderedIds.length >= 10 &&
    unique.length >= Math.floor(sessionBaseOrderedIds.length * 0.7);

  if (canUseSessionLock) {
    let overlapCount = 0;
    for (let i = 0; i < sessionBaseOrderedIds.length; i++) {
      if (byId.has(sessionBaseOrderedIds[i])) overlapCount++;
    }
    const mostlySameCatalogue = overlapCount >= Math.floor(sessionBaseOrderedIds.length * 0.7);
    if (mostlySameCatalogue) {
      orderedIds = mergeNewProductsStably(sessionBaseOrderedIds, byId, seed);
      if (orderedIds.length >= sessionBaseOrderedIds.length) {
        sessionBaseOrderedIds = orderedIds;
      }
    } else {
      orderedIds = computeFreshShuffledIds(unique, seed);
    }
  } else {
    orderedIds = computeFreshShuffledIds(unique, seed);
    if (
      !isCustomDateOrSeed &&
      !options?.bypassSessionLock &&
      (sessionSeed !== seed || orderedIds.length > sessionBaseOrderedIds.length)
    ) {
      sessionSeed = seed;
      sessionBaseOrderedIds = orderedIds;
    }
  }

  if (ORDER_MEMO_CACHE.size >= MAX_MEMO_ENTRIES) {
    const firstKey = ORDER_MEMO_CACHE.keys().next().value;
    if (firstKey !== undefined) ORDER_MEMO_CACHE.delete(firstKey);
  }
  ORDER_MEMO_CACHE.set(cacheKey, { orderedIds });

  const result: ProductSummary[] = new Array(orderedIds.length);
  for (let i = 0; i < orderedIds.length; i++) {
    result[i] = byId.get(orderedIds[i])!;
  }
  return result;
}
