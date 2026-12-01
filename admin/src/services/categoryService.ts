import apiClient, { normalizeApiError } from '@/api/client';
import type {
  Category,
  Subcategory,
  Product,
  ProductSummary,
  ProductCategoryAssignment,
} from '@/types';

export interface MainCategorySeed {
  id: string;
  name: string;
  slug: string;
  icon: string;
  description: string;
  display_order: number;
  subcategories: Array<{
    id: string;
    name: string;
    slug: string;
    display_order: number;
  }>;
}

export const OFFICIAL_12_CATEGORIES_SEED: MainCategorySeed[] = [];

// Legacy category slug/name/ID -> New Main Category & optional default Subcategory mapping
export const LEGACY_CATEGORY_MAP: Record<
  string,
  { categoryId: string; categorySlug: string; subcategoryId?: string }
> = {
  // Fashion & Clothing
  fashion: { categoryId: 'cat-fashion-clothing', categorySlug: 'fashion-clothing' },
  'fashion & apparel': { categoryId: 'cat-fashion-clothing', categorySlug: 'fashion-clothing' },
  'fashion-apparel': { categoryId: 'cat-fashion-clothing', categorySlug: 'fashion-clothing' },
  'fashion-clothing': { categoryId: 'cat-fashion-clothing', categorySlug: 'fashion-clothing' },
  clothing: { categoryId: 'cat-fashion-clothing', categorySlug: 'fashion-clothing' },
  apparel: { categoryId: 'cat-fashion-clothing', categorySlug: 'fashion-clothing' },

  // Shoes & Footwear
  shoes: { categoryId: 'cat-shoes-footwear', categorySlug: 'shoes-footwear' },
  'shoes-footwear': { categoryId: 'cat-shoes-footwear', categorySlug: 'shoes-footwear' },
  footwear: { categoryId: 'cat-shoes-footwear', categorySlug: 'shoes-footwear' },

  // Beauty & Personal Care
  'beauty-health': { categoryId: 'cat-beauty-personal-care', categorySlug: 'beauty-personal-care' },
  'beauty & health': { categoryId: 'cat-beauty-personal-care', categorySlug: 'beauty-personal-care' },
  'beauty-personal-care': { categoryId: 'cat-beauty-personal-care', categorySlug: 'beauty-personal-care' },
  beauty: { categoryId: 'cat-beauty-personal-care', categorySlug: 'beauty-personal-care' },

  // Phones & Electronics
  electronics: { categoryId: 'cat-phones-electronics', categorySlug: 'phones-electronics', subcategoryId: 'sub-electronics-accessories' },
  gadgets: { categoryId: 'cat-phones-electronics', categorySlug: 'phones-electronics', subcategoryId: 'sub-electronics-accessories' },
  'phones-tablets': { categoryId: 'cat-phones-electronics', categorySlug: 'phones-electronics', subcategoryId: 'sub-smartphones' },
  'phones & tablets': { categoryId: 'cat-phones-electronics', categorySlug: 'phones-electronics', subcategoryId: 'sub-smartphones' },
  'cat-phones': { categoryId: 'cat-phones-electronics', categorySlug: 'phones-electronics', subcategoryId: 'sub-smartphones' },
  computers: { categoryId: 'cat-phones-electronics', categorySlug: 'phones-electronics', subcategoryId: 'sub-laptops' },
  'cat-computers': { categoryId: 'cat-phones-electronics', categorySlug: 'phones-electronics', subcategoryId: 'sub-laptops' },
  'audio-video': { categoryId: 'cat-phones-electronics', categorySlug: 'phones-electronics', subcategoryId: 'sub-headphones-audio' },
  'audio & video': { categoryId: 'cat-phones-electronics', categorySlug: 'phones-electronics', subcategoryId: 'sub-headphones-audio' },
  'audio & music': { categoryId: 'cat-phones-electronics', categorySlug: 'phones-electronics', subcategoryId: 'sub-headphones-audio' },
  'cat-audio': { categoryId: 'cat-phones-electronics', categorySlug: 'phones-electronics', subcategoryId: 'sub-headphones-audio' },
  gaming: { categoryId: 'cat-phones-electronics', categorySlug: 'phones-electronics', subcategoryId: 'sub-electronics-accessories' },
  'cat-gaming': { categoryId: 'cat-phones-electronics', categorySlug: 'phones-electronics', subcategoryId: 'sub-electronics-accessories' },
  'phones-electronics': { categoryId: 'cat-phones-electronics', categorySlug: 'phones-electronics' },

  // Home & Kitchen
  'home-kitchen': { categoryId: 'cat-home-kitchen', categorySlug: 'home-kitchen' },
  'home & kitchen': { categoryId: 'cat-home-kitchen', categorySlug: 'home-kitchen' },
  'smart-home': { categoryId: 'cat-home-kitchen', categorySlug: 'home-kitchen', subcategoryId: 'sub-home-appliances' },
  'smart home': { categoryId: 'cat-home-kitchen', categorySlug: 'home-kitchen', subcategoryId: 'sub-home-appliances' },

  // Furniture & Home Decor
  'furniture-home-decor': { categoryId: 'cat-furniture-home-decor', categorySlug: 'furniture-home-decor' },
  furniture: { categoryId: 'cat-furniture-home-decor', categorySlug: 'furniture-home-decor' },

  // Watches & Accessories
  'watches-accessories': { categoryId: 'cat-watches-accessories', categorySlug: 'watches-accessories' },
  watches: { categoryId: 'cat-watches-accessories', categorySlug: 'watches-accessories', subcategoryId: 'sub-wristwatches' },
  accessories: { categoryId: 'cat-watches-accessories', categorySlug: 'watches-accessories', subcategoryId: 'sub-fashion-accessories' },

  // Sports & Fitness
  'sports-outdoors': { categoryId: 'cat-sports-fitness', categorySlug: 'sports-fitness' },
  'sports & outdoors': { categoryId: 'cat-sports-fitness', categorySlug: 'sports-fitness' },
  'sports-fitness': { categoryId: 'cat-sports-fitness', categorySlug: 'sports-fitness' },

  // Automotive & Motor Accessories
  automotive: { categoryId: 'cat-automotive-motor', categorySlug: 'automotive-motor-accessories', subcategoryId: 'sub-car-accessories' },
  'automotive-motor-accessories': { categoryId: 'cat-automotive-motor', categorySlug: 'automotive-motor-accessories' },

  // Books & Stationery
  books: { categoryId: 'cat-books-stationery', categorySlug: 'books-stationery', subcategoryId: 'sub-books' },
  'books & media': { categoryId: 'cat-books-stationery', categorySlug: 'books-stationery', subcategoryId: 'sub-books' },
  'books-stationery': { categoryId: 'cat-books-stationery', categorySlug: 'books-stationery' },

  // Baby & Kids
  'toys-games': { categoryId: 'cat-baby-kids', categorySlug: 'baby-kids', subcategoryId: 'sub-toys' },
  'toys & games': { categoryId: 'cat-baby-kids', categorySlug: 'baby-kids', subcategoryId: 'sub-toys' },
  'baby-kids': { categoryId: 'cat-baby-kids', categorySlug: 'baby-kids' },

  // Travel & Bags
  'travel-bags': { categoryId: 'cat-travel-bags', categorySlug: 'travel-bags' },
  bags: { categoryId: 'cat-travel-bags', categorySlug: 'travel-bags' },
};

// ============================================================================
// SUPABASE / POSTGRESQL DATABASE CATEGORY UUID SUPPORT (SECTIONS 1-8)
// ============================================================================

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isCategoryUuid(value?: string | null): boolean {
  if (!value) return false;
  return UUID_REGEX.test(String(value).trim());
}

export interface DatabaseCategoryRecord {
  id: string; // UUID from Supabase
  name: string;
  slug: string;
  description?: string | null;
  parent?: string | null;
  subcategories?: any[];
}

const memoryCategoryStore = {
  tree: [] as Category[],
  assignments: {} as Record<string, ProductCategoryAssignment>,
  backendCategories: [] as DatabaseCategoryRecord[],
};

export function setCachedBackendCategories(backendList: DatabaseCategoryRecord[]): void {
  if (Array.isArray(backendList)) {
    memoryCategoryStore.backendCategories = backendList;
  }
}

export function getCachedBackendCategories(): DatabaseCategoryRecord[] {
  return memoryCategoryStore.backendCategories;
}

/**
 * Maps a category identifier (ID, slug, or name) to the corresponding Supabase database UUID.
 * Ensures the foreign key constraint is satisfied on the database.
 */
export function mapCategoryToDatabaseUuid(
  categoryIdOrSlugOrName: string | null | undefined,
  backendCategoriesList?: DatabaseCategoryRecord[]
): string | null {
  if (!categoryIdOrSlugOrName) return null;
  const raw = String(categoryIdOrSlugOrName).trim();
  if (isCategoryUuid(raw)) return raw;

  const dbList = (backendCategoriesList && backendCategoriesList.length > 0)
    ? backendCategoriesList
    : getCachedBackendCategories();

  if (!dbList || dbList.length === 0) return null;

  const targetKey = raw.toLowerCase();

  // 1. Direct match on database category id, slug, or name
  const direct = dbList.find((c) =>
    c.id.toLowerCase() === targetKey ||
    c.slug.toLowerCase() === targetKey ||
    c.name.trim().toLowerCase() === targetKey
  );
  if (direct && isCategoryUuid(direct.id)) return direct.id;

  // 2. Find our main category to get its canonical slug & name
  const mainCat = findMainCategory(raw);
  if (mainCat) {
    const byMain = dbList.find((c) =>
      c.slug.toLowerCase() === mainCat.slug.toLowerCase() ||
      c.name.trim().toLowerCase() === mainCat.name.trim().toLowerCase()
    );
    if (byMain && isCategoryUuid(byMain.id)) return byMain.id;
  }

  // 3. Keyword / semantic mapping for the 12 categories
  const aliasSlug = mainCat?.slug || targetKey;
  const matched = dbList.find((c) => {
    const dbSlug = (c.slug || '').toLowerCase();
    const dbName = (c.name || '').toLowerCase();

    if (aliasSlug.includes('furniture') && (dbSlug.includes('furniture') || dbName.includes('furniture'))) return true;
    if (aliasSlug.includes('phone') || aliasSlug.includes('electronic')) {
      if (dbSlug.includes('electronic') || dbName.includes('electronic')) return true;
      if (dbSlug.includes('smartphones') || dbName.includes('smartphones')) return true;
      if (dbSlug.includes('computing') || dbName.includes('computing')) return true;
    }
    if (aliasSlug.includes('fashion') || aliasSlug.includes('clothing') || aliasSlug.includes('shoe')) {
      if (dbSlug.includes('fashion') || dbName.includes('fashion') || dbSlug.includes('apparel')) return true;
    }
    if (aliasSlug.includes('beauty') && (dbSlug.includes('beauty') || dbName.includes('beauty'))) return true;
    if (aliasSlug.includes('kitchen') && (dbSlug.includes('kitchen') || dbName.includes('kitchen') || dbSlug.includes('home'))) return true;
    if (aliasSlug.includes('watch') && (dbSlug.includes('watch') || dbName.includes('watch') || dbSlug.includes('accessories'))) return true;
    if (aliasSlug.includes('sport') && (dbSlug.includes('sport') || dbName.includes('sport'))) return true;
    if (aliasSlug.includes('auto') && (dbSlug.includes('auto') || dbName.includes('auto') || dbSlug.includes('car'))) return true;
    if (aliasSlug.includes('book') && (dbSlug.includes('book') || dbName.includes('book'))) return true;
    if (aliasSlug.includes('baby') && (dbSlug.includes('baby') || dbName.includes('baby') || dbSlug.includes('kid'))) return true;
    if (aliasSlug.includes('travel') && (dbSlug.includes('travel') || dbName.includes('travel') || dbSlug.includes('bag'))) return true;
    return false;
  });
  if (matched && isCategoryUuid(matched.id)) return matched.id;

  // 4. Fallback to any valid UUID in database to guarantee valid foreign key
  const firstWithUuid = dbList.find((c) => isCategoryUuid(c.id));
  if (firstWithUuid) return firstWithUuid.id;

  return null;
}

export interface CategoryAdminActor {
  id?: string | null;
  email: string;
  name?: string | null;
  role?: string | null;
}

export function assertAuthorizedCategoryAdmin(actor?: CategoryAdminActor | null): void {
  if (!actor || !actor.email) {
    const err = new Error('Authentication required: Only authorized administrators can manage categories and subcategories.');
    (err as any).status = 401;
    throw err;
  }
  if (actor.role && actor.role !== 'ADMIN') {
    const err = new Error('403 FORBIDDEN: Only authorized administrators with ADMIN role can create, edit, reorder, activate, deactivate, or delete categories and subcategories.');
    (err as any).status = 403;
    throw err;
  }
}

export function slugifyCategoryName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/['’]/g, '')
    .replace(/&/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function readLocal<T>(key: string, fallback: T): T {
  if (key.includes('assignments')) return (memoryCategoryStore.assignments as unknown as T) ?? fallback;
  if (key.includes('database')) return (memoryCategoryStore.backendCategories as unknown as T) ?? fallback;
  return (memoryCategoryStore.tree as unknown as T) ?? fallback;
}

function writeLocal<T>(key: string, value: T): void {
  if (key.includes('assignments')) {
    memoryCategoryStore.assignments = value as unknown as Record<string, ProductCategoryAssignment>;
  } else if (key.includes('database')) {
    memoryCategoryStore.backendCategories = value as unknown as DatabaseCategoryRecord[];
  } else {
    memoryCategoryStore.tree = value as unknown as Category[];
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('dovi-categories-updated'));
  }
}

const STORAGE_KEYS = {
  CATEGORIES: 'dovi_categories_v2_store',
  PRODUCT_CATEGORY_ASSIGNMENTS: 'dovi_product_category_assignments_v2',
  BACKEND_DATABASE_CATEGORIES: 'dovi_backend_database_categories_v1',
};

function mapBackendCategoryTree(rawList: any[]): Category[] {
  const flat: DatabaseCategoryRecord[] = [];
  const mains: Category[] = (rawList || [])
    .filter((c) => c && !c.parent)
    .map((c, idx) => {
      flat.push({ id: String(c.id), name: c.name, slug: c.slug, description: c.description, parent: null, subcategories: c.subcategories });
      const rawSubs: any[] = Array.isArray(c.subcategories) ? c.subcategories : [];
      const children: Category[] = rawSubs.map((s, sIdx) => {
        flat.push({ id: String(s.id), name: s.name, slug: s.slug, description: s.description, parent: String(c.id) });
        return {
          id: String(s.id),
          uuid: String(s.id),
          database_id: String(s.id),
          name: s.name,
          slug: s.slug,
          description: s.description ?? null,
          icon: s.icon || null,
          icon_url: s.icon_url || s.icon || null,
          parent: String(c.id),
          display_order: s.display_order ?? sIdx + 1,
          is_active: s.is_active !== false,
          children: [],
          product_count: Number(s.product_count ?? 0),
        };
      });
      const subcategories: Subcategory[] = children.map((ch) => ({
        id: ch.id,
        name: ch.name,
        slug: ch.slug,
        parent_id: String(c.id),
        parent_name: c.name,
        parent_slug: c.slug,
        description: ch.description ?? null,
        display_order: ch.display_order ?? 1,
        is_active: ch.is_active !== false,
        product_count: ch.product_count ?? 0,
      }));
      return {
        id: String(c.id),
        uuid: String(c.id),
        database_id: String(c.id),
        name: c.name,
        slug: c.slug,
        description: c.description ?? null,
        icon: c.icon || null,
        icon_url: c.icon_url || c.icon || null,
        parent: null,
        display_order: c.display_order ?? idx + 1,
        is_active: c.is_active !== false,
        children,
        subcategories,
        subcategory_count: children.length,
        product_count: Number(c.product_count ?? 0),
      };
    });
  setCachedBackendCategories(flat);
  return mains;
}

export async function syncCategoriesFromServer(): Promise<Category[]> {
  try {
    const { data } = await apiClient.get('/api/v1/categories/');
    const rawList = Array.isArray(data) ? data : data?.results || [];
    const mapped = normalizeCategoryTree(mapBackendCategoryTree(rawList));
    memoryCategoryStore.tree = mapped;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dovi-categories-updated'));
    }
    return mapped;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export function ensureCategoriesInitialized(): Category[] {
  return normalizeCategoryTree(memoryCategoryStore.tree);
}

function normalizeCategoryTree(rawTree: Category[]): Category[] {
  const assignments = readLocal<Record<string, ProductCategoryAssignment>>(
    STORAGE_KEYS.PRODUCT_CATEGORY_ASSIGNMENTS,
    {}
  );
  const assignmentList = Object.values(assignments);

  const sortedMains = [...rawTree]
    .filter((c) => !c.parent)
    .sort((a, b) => (a.display_order ?? 99) - (b.display_order ?? 99));

  return sortedMains.map((main, idx) => {
    const rawSubs: any[] = Array.isArray(main.children) && main.children.length > 0
      ? main.children
      : Array.isArray(main.subcategories)
      ? main.subcategories
      : [];

    const sortedSubs = [...rawSubs].sort(
      (a, b) => (a.display_order ?? 99) - (b.display_order ?? 99)
    );

    const children: Category[] = sortedSubs.map((sub, sIdx) => {
      const subCount = assignmentList.filter(
        (a) => a.subcategory_id === sub.id || a.subcategory_slug === sub.slug
      ).length;
      return {
        id: sub.id,
        name: sub.name,
        slug: sub.slug,
        description: sub.description ?? null,
        icon: sub.icon ?? null,
        icon_url: sub.icon_url ?? null,
        parent: main.id,
        display_order: sub.display_order ?? sIdx + 1,
        is_active: sub.is_active !== false,
        children: [],
        product_count: Math.max(Number(sub.product_count || 0), subCount),
        updated_at: sub.updated_at || main.updated_at,
      };
    });

    const subcategories: Subcategory[] = children.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      parent_id: main.id,
      parent_name: main.name,
      parent_slug: main.slug,
      description: c.description ?? null,
      display_order: c.display_order ?? 1,
      is_active: c.is_active !== false,
      product_count: c.product_count,
      updated_at: c.updated_at,
    }));

    const directMainCount = assignmentList.filter(
      (a) => a.category_id === main.id || a.category_slug === main.slug
    ).length;
    const sumSubCounts = children.reduce((sum, c) => sum + (c.product_count || 0), 0);

    return {
      ...main,
      parent: null,
      display_order: main.display_order ?? idx + 1,
      is_active: main.is_active !== false,
      children,
      subcategories,
      subcategory_count: children.length,
      product_count: Math.max(Number(main.product_count || 0), directMainCount, sumSubCounts),
    };
  });
}

// ============================================================================
// QUERYING CATEGORIES & SUBCATEGORIES
// ============================================================================

export function listMainCategories(options?: {
  includeInactive?: boolean;
  products?: Array<Partial<Product & ProductSummary>>;
  backendCategories?: DatabaseCategoryRecord[];
}): Category[] {
  const includeInactive = options?.includeInactive ?? false;
  const tree = ensureCategoriesInitialized();

  // If a live products list is supplied, compute exact real-time product counts per category & subcategory
  let productCountsByCat = new Map<string, number>();
  let productCountsBySub = new Map<string, number>();

  if (Array.isArray(options?.products) && options!.products.length > 0) {
    for (const rawProd of options!.products) {
      const resolved = resolveProductCategoryAndSubcategory(rawProd);
      if (resolved.category_id) {
        productCountsByCat.set(
          resolved.category_id,
          (productCountsByCat.get(resolved.category_id) || 0) + 1
        );
      }
      if (resolved.subcategory_id) {
        productCountsBySub.set(
          resolved.subcategory_id,
          (productCountsBySub.get(resolved.subcategory_id) || 0) + 1
        );
      }
    }
  }

  const backendList = options?.backendCategories || getCachedBackendCategories();

  return tree
    .filter((cat) => includeInactive || cat.is_active !== false)
    .map((cat) => {
      const filteredChildren = (cat.children || [])
        .filter((sub) => includeInactive || sub.is_active !== false)
        .map((sub) => ({
          ...sub,
          product_count: productCountsBySub.has(sub.id)
            ? productCountsBySub.get(sub.id)!
            : sub.product_count,
        }));

      const filteredSubcategories: Subcategory[] = filteredChildren.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        parent_id: cat.id,
        parent_name: cat.name,
        parent_slug: cat.slug,
        description: c.description ?? null,
        display_order: c.display_order ?? 1,
        is_active: c.is_active !== false,
        product_count: c.product_count,
        updated_at: c.updated_at,
      }));

      const totalCatProducts = productCountsByCat.has(cat.id)
        ? productCountsByCat.get(cat.id)!
        : cat.product_count;

      const resolvedDbUuid =
        mapCategoryToDatabaseUuid(cat.id, backendList) ||
        mapCategoryToDatabaseUuid(cat.slug, backendList) ||
        cat.uuid ||
        cat.database_id;

      return {
        ...cat,
        uuid: resolvedDbUuid || undefined,
        database_id: resolvedDbUuid || undefined,
        children: filteredChildren,
        subcategories: filteredSubcategories,
        subcategory_count: filteredChildren.length,
        product_count: totalCatProducts,
      };
    });
}

export function findMainCategory(idOrSlugOrName?: string | null): Category | null {
  if (!idOrSlugOrName) return null;
  const key = String(idOrSlugOrName).trim().toLowerCase();
  if (!key) return null;

  const tree = ensureCategoriesInitialized();

  // 1. Direct match by id, slug, uuid, database_id, or exact name
  const direct = tree.find(
    (c) =>
      c.id.toLowerCase() === key ||
      c.slug.toLowerCase() === key ||
      (c.uuid && c.uuid.toLowerCase() === key) ||
      (c.database_id && c.database_id.toLowerCase() === key) ||
      c.name.trim().toLowerCase() === key
  );
  if (direct) return direct;

  // 2. If key is a UUID, check cached backend categories
  if (isCategoryUuid(key)) {
    const dbList = getCachedBackendCategories();
    const dbHit = dbList.find((c) => c.id.toLowerCase() === key);
    if (dbHit) {
      const matchByDbSlugOrName = tree.find(
        (c) =>
          c.slug.toLowerCase() === dbHit.slug.toLowerCase() ||
          c.name.trim().toLowerCase() === dbHit.name.trim().toLowerCase()
      );
      if (matchByDbSlugOrName) return matchByDbSlugOrName;

      // Check legacy map for dbHit.slug or dbHit.name
      const leg =
        LEGACY_CATEGORY_MAP[dbHit.slug.toLowerCase()] ||
        LEGACY_CATEGORY_MAP[dbHit.name.toLowerCase()];
      if (leg) {
        const matchLeg = tree.find((c) => c.id === leg.categoryId || c.slug === leg.categorySlug);
        if (matchLeg) return matchLeg;
      }
    }
  }

  // 3. Match via legacy category alias map
  const legacy = LEGACY_CATEGORY_MAP[key];
  if (legacy) {
    return tree.find((c) => c.id === legacy.categoryId || c.slug === legacy.categorySlug) || null;
  }

  return null;
}

export function findSubcategory(
  idOrSlugOrName?: string | null,
  parentCategoryIdOrSlug?: string | null
): { subcategory: Subcategory; parentCategory: Category } | null {
  if (!idOrSlugOrName) return null;
  const key = String(idOrSlugOrName).trim().toLowerCase();
  if (!key) return null;

  const tree = ensureCategoriesInitialized();
  const scopedCategories = parentCategoryIdOrSlug
    ? tree.filter((c) => {
        const pKey = parentCategoryIdOrSlug.trim().toLowerCase();
        return c.id.toLowerCase() === pKey || c.slug.toLowerCase() === pKey || c.name.toLowerCase() === pKey;
      })
    : tree;

  for (const cat of scopedCategories) {
    const subs = cat.subcategories || [];
    const match = subs.find(
      (s) =>
        s.id.toLowerCase() === key ||
        s.slug.toLowerCase() === key ||
        s.name.trim().toLowerCase() === key
    );
    if (match) {
      return { subcategory: match, parentCategory: cat };
    }
  }
  return null;
}

/**
 * Returns only the subcategories belonging to the specified main category (Section 6).
 */
export function getSubcategoriesForCategory(
  categoryIdOrSlug: string | null | undefined,
  options?: { includeInactive?: boolean }
): Subcategory[] {
  const main = findMainCategory(categoryIdOrSlug);
  if (!main) return [];
  const includeInactive = options?.includeInactive ?? false;
  return (main.subcategories || [])
    .filter((sub) => includeInactive || sub.is_active !== false)
    .sort((a, b) => (a.display_order ?? 99) - (b.display_order ?? 99));
}

// ============================================================================
// PRODUCT CATEGORY & SUBCATEGORY MAPPING, MIGRATION & VALIDATION (SECTIONS 3, 6, 10)
// ============================================================================

const CATEGORY_META_REGEX = /<!--\s*DOVI_CATEGORY:\s*([\s\S]*?)\s*-->/g;

export function serializeProductDescriptionWithCategory(
  cleanDescription: string,
  meta: {
    category_id: string;
    category_name: string;
    category_slug: string;
    subcategory_id?: string | null;
    subcategory_name?: string | null;
    subcategory_slug?: string | null;
  }
): string {
  const stripped = stripCategoryMetadataFromDescription(cleanDescription);
  const payload = {
    category_id: meta.category_id,
    category_name: meta.category_name,
    category_slug: meta.category_slug,
    subcategory_id: meta.subcategory_id || null,
    subcategory_name: meta.subcategory_name || null,
    subcategory_slug: meta.subcategory_slug || null,
  };
  return `${stripped}\n\n<!-- DOVI_CATEGORY: ${JSON.stringify(payload)} -->`.trim();
}

export function stripCategoryMetadataFromDescription(description?: string | null): string {
  if (!description) return '';
  return description.replace(CATEGORY_META_REGEX, '').trim();
}

export function parseCategoryMetadataFromDescription(
  description?: string | null
): Partial<ProductCategoryAssignment> | null {
  if (!description) return null;
  const match = /<!--\s*DOVI_CATEGORY:\s*([\s\S]*?)\s*-->/.exec(description);
  if (!match || !match[1]) return null;
  try {
    const parsed = JSON.parse(match[1]);
    if (parsed && typeof parsed === 'object' && parsed.category_id) {
      return parsed;
    }
  } catch {}
  return null;
}

/**
 * Infers a confident mapping to one of the 12 main categories + subcategory from product name/description
 * when migrating legacy products. Returns null if no confident match exists so the product can be
 * preserved and flagged for admin review (`needs_category_review: true`).
 */
function inferCategoryFromKeywords(
  name?: string | null,
  description?: string | null
): { categoryId: string; subcategoryId: string | null } | null {
  const text = `${name || ''} ${stripCategoryMetadataFromDescription(description)}`.toLowerCase();
  if (!text.trim()) return null;

  if (/\b(sneaker|sandal|slipper|heels|boots|loafer|footwear|shoe)\b/.test(text)) {
    const sub = /\bsneaker\b/.test(text)
      ? 'sub-sneakers'
      : /\bsandal\b/.test(text)
      ? 'sub-sandals'
      : /\bslipper\b/.test(text)
      ? 'sub-slippers'
      : /\bheel\b/.test(text)
      ? 'sub-heels'
      : /\bboot\b/.test(text)
      ? 'sub-boots'
      : 'sub-formal-shoes';
    return { categoryId: 'cat-shoes-footwear', subcategoryId: sub };
  }

  if (/\b(wristwatch|rolex|casio|chronograph|necklace|jewelry|sunglass|wallet|belt)\b/.test(text)) {
    const sub = /\b(watch|wristwatch|chronograph|rolex|casio)\b/.test(text)
      ? 'sub-wristwatches'
      : /\b(jewelry|necklace|ring|bracelet)\b/.test(text)
      ? 'sub-jewelry'
      : /\bsunglass\b/.test(text)
      ? 'sub-sunglasses'
      : /\bbelt\b/.test(text)
      ? 'sub-belts'
      : /\bwallet\b/.test(text)
      ? 'sub-wallets'
      : 'sub-fashion-accessories';
    return { categoryId: 'cat-watches-accessories', subcategoryId: sub };
  }

  if (/\b(shirt|trouser|jeans|dress|skirt|agbada|kaftan|ankara|underwear|sleepwear|blouse|hoodie|jacket|suit)\b/.test(text)) {
    const sub = /\b(shirt|top|blouse|polo|t-shirt)\b/.test(text)
      ? 'sub-shirts-tops'
      : /\b(trouser|jean|chino|pant)\b/.test(text)
      ? 'sub-trousers-jeans'
      : /\bdress\b/.test(text)
      ? 'sub-dresses'
      : /\bskirt\b/.test(text)
      ? 'sub-skirts'
      : /\b(agbada|kaftan|ankara|traditional|senator)\b/.test(text)
      ? 'sub-traditional-wear'
      : 'sub-mens-clothing';
    return { categoryId: 'cat-fashion-clothing', subcategoryId: sub };
  }

  if (/\b(iphone|samsung|smartphone|laptop|macbook|tablet|ipad|headphone|earbud|airpod|charger|powerbank|television|tv|speaker)\b/.test(text)) {
    const sub = /\b(iphone|samsung|smartphone|galaxy|redmi|infinix|tecno)\b/.test(text)
      ? 'sub-smartphones'
      : /\b(laptop|macbook|notebook pc|thinkpad|hp|dell)\b/.test(text)
      ? 'sub-laptops'
      : /\b(tablet|ipad)\b/.test(text)
      ? 'sub-tablets'
      : /\b(headphone|earbud|airpod|speaker|audio|soundbar)\b/.test(text)
      ? 'sub-headphones-audio'
      : /\b(charger|cable|adapter)\b/.test(text)
      ? 'sub-chargers-cables'
      : 'sub-electronics-accessories';
    return { categoryId: 'cat-phones-electronics', subcategoryId: sub };
  }

  if (/\b(chair|sofa|couch|mattress|bed|wardrobe|bookshelf|chandelier|dining table|office desk)\b/.test(text)) {
    const sub = /\bchair\b/.test(text)
      ? 'sub-chairs'
      : /\b(table|desk)\b/.test(text)
      ? 'sub-tables'
      : /\b(bed|mattress)\b/.test(text)
      ? 'sub-beds'
      : /\b(sofa|couch)\b/.test(text)
      ? 'sub-sofas'
      : /\b(lamp|chandelier|lighting)\b/.test(text)
      ? 'sub-lighting'
      : 'sub-home-decorations';
    return { categoryId: 'cat-furniture-home-decor', subcategoryId: sub };
  }

  if (/\b(blender|microwave|air fryer|fridge|refrigerator|fan|standing fan|pot|pan|cookware|utensil|kettle)\b/.test(text)) {
    const sub = /\b(pot|pan|cookware|frying)\b/.test(text)
      ? 'sub-cookware'
      : /\b(utensil|cutlery|knife|spoon)\b/.test(text)
      ? 'sub-kitchen-utensils'
      : 'sub-home-appliances';
    return { categoryId: 'cat-home-kitchen', subcategoryId: sub };
  }

  if (/\b(perfume|fragrance|skincare|lotion|serum|makeup|lipstick|shampoo|wig|haircare)\b/.test(text)) {
    const sub = /\b(perfume|fragrance|cologne)\b/.test(text)
      ? 'sub-perfumes-fragrances'
      : /\b(makeup|lipstick|foundation)\b/.test(text)
      ? 'sub-makeup'
      : /\b(hair|wig|shampoo)\b/.test(text)
      ? 'sub-haircare'
      : 'sub-skincare';
    return { categoryId: 'cat-beauty-personal-care', subcategoryId: sub };
  }

  if (/\b(dumbbell|treadmill|yoga|gym|fitness|jersey|football)\b/.test(text)) {
    return { categoryId: 'cat-sports-fitness', subcategoryId: 'sub-gym-equipment' };
  }

  if (/\b(helmet|car battery|tyre|tire|motor oil|dashcam|wiper|motorcycle)\b/.test(text)) {
    return { categoryId: 'cat-automotive-motor', subcategoryId: 'sub-car-accessories' };
  }

  if (/\b(novel|textbook|stationery|notebook|ballpoint|pen)\b/.test(text)) {
    return { categoryId: 'cat-books-stationery', subcategoryId: 'sub-books' };
  }

  if (/\b(diaper|stroller|baby|toddler|toy|lego)\b/.test(text)) {
    return { categoryId: 'cat-baby-kids', subcategoryId: 'sub-toys' };
  }

  if (/\b(backpack|suitcase|luggage|handbag|duffel|school bag)\b/.test(text)) {
    const sub = /\bbackpack\b/.test(text)
      ? 'sub-backpacks'
      : /\bhandbag\b/.test(text)
      ? 'sub-handbags'
      : /\b(luggage|suitcase)\b/.test(text)
      ? 'sub-luggage'
      : 'sub-travel-bags';
    return { categoryId: 'cat-travel-bags', subcategoryId: sub };
  }

  return null;
}

/**
 * Resolves a product's Main Category and Subcategory using:
 * 1. Explicit stored ProductCategoryAssignment
 * 2. Embedded `<!-- DOVI_CATEGORY: ... -->` metadata in product description
 * 3. Direct or legacy category mapping (Section 3)
 * 4. Keyword inference on product name/description
 * If a legacy product cannot be confidently mapped, preserves the product record and flags
 * `needs_category_review: true` for the administrator.
 */
export function resolveProductCategoryAndSubcategory(
  product: Partial<Product & ProductSummary> | Record<string, any> | null | undefined
): ProductCategoryAssignment {
  const now = new Date().toISOString();
  if (!product) {
    const fallbackMain = ensureCategoriesInitialized()[0];
    return {
      product_id: 'unknown',
      category_id: fallbackMain?.id || '',
      category_name: fallbackMain?.name || '',
      category_slug: fallbackMain?.slug || '',
      subcategory_id: null,
      subcategory_name: null,
      subcategory_slug: null,
      needs_category_review: true,
      updated_at: now,
    };
  }

  const productId = String(product.id || 'unknown');

  // 1. Check explicit assignment in store
  const storedMap = readLocal<Record<string, ProductCategoryAssignment>>(
    STORAGE_KEYS.PRODUCT_CATEGORY_ASSIGNMENTS,
    {}
  );
  if (productId !== 'unknown' && storedMap[productId]) {
    const stored = storedMap[productId];
    const mainCat = findMainCategory(stored.category_id || stored.category_slug);
    const subMatch = stored.subcategory_id
      ? findSubcategory(stored.subcategory_id, mainCat?.id)
      : null;
    if (mainCat) {
      return {
        ...stored,
        category_id: mainCat.id,
        category_name: mainCat.name,
        category_slug: mainCat.slug,
        subcategory_id: subMatch ? subMatch.subcategory.id : null,
        subcategory_name: subMatch ? subMatch.subcategory.name : null,
        subcategory_slug: subMatch ? subMatch.subcategory.slug : null,
        needs_category_review: Boolean(stored.needs_category_review),
      };
    }
  }

  // 2. Check embedded description metadata
  const fromDesc = parseCategoryMetadataFromDescription(product.description);
  if (fromDesc && fromDesc.category_id) {
    const mainCat = findMainCategory(fromDesc.category_id || fromDesc.category_slug);
    if (mainCat) {
      const subMatch = fromDesc.subcategory_id
        ? findSubcategory(fromDesc.subcategory_id, mainCat.id)
        : null;
      return {
        product_id: productId,
        category_id: mainCat.id,
        category_name: mainCat.name,
        category_slug: mainCat.slug,
        subcategory_id: subMatch ? subMatch.subcategory.id : null,
        subcategory_name: subMatch ? subMatch.subcategory.name : null,
        subcategory_slug: subMatch ? subMatch.subcategory.slug : null,
        needs_category_review: false,
        updated_at: now,
      };
    }
  }

  // 3. Check product's direct properties (subcategory_id / category_id / category object / category_name)
  const rawCategoryObj = typeof product.category === 'object' && product.category ? product.category : null;
  const rawCategoryKey =
    product.category_id ||
    rawCategoryObj?.slug ||
    rawCategoryObj?.id ||
    rawCategoryObj?.name ||
    (product as any).category_name ||
    (typeof product.category === 'string' ? product.category : '');

  const rawSubKey =
    product.subcategory_id ||
    product.subcategory_slug ||
    product.subcategory_name ||
    (typeof product.subcategory === 'object' && product.subcategory
      ? product.subcategory.id || product.subcategory.slug || product.subcategory.name
      : typeof product.subcategory === 'string'
      ? product.subcategory
      : '');

  // Check if rawCategoryKey is actually a subcategory (in case backend stored subcategory in product.category)
  if (rawCategoryKey) {
    const asSub = findSubcategory(rawCategoryKey);
    if (asSub) {
      return {
        product_id: productId,
        category_id: asSub.parentCategory.id,
        category_name: asSub.parentCategory.name,
        category_slug: asSub.parentCategory.slug,
        subcategory_id: asSub.subcategory.id,
        subcategory_name: asSub.subcategory.name,
        subcategory_slug: asSub.subcategory.slug,
        needs_category_review: false,
        updated_at: now,
      };
    }
  }

  const matchedMain = findMainCategory(rawCategoryKey);
  const inferred = inferCategoryFromKeywords(product.name, product.description);

  if (matchedMain) {
    let resolvedSub: Subcategory | null = null;
    if (rawSubKey) {
      const subHit = findSubcategory(rawSubKey, matchedMain.id);
      if (subHit) resolvedSub = subHit.subcategory;
    }
    if (!resolvedSub) {
      const legacyEntry = LEGACY_CATEGORY_MAP[String(rawCategoryKey).trim().toLowerCase()];
      if (legacyEntry?.subcategoryId) {
        const subHit = findSubcategory(legacyEntry.subcategoryId, matchedMain.id);
        if (subHit) resolvedSub = subHit.subcategory;
      }
    }
    if (!resolvedSub && inferred && inferred.categoryId === matchedMain.id && inferred.subcategoryId) {
      const subHit = findSubcategory(inferred.subcategoryId, matchedMain.id);
      if (subHit) resolvedSub = subHit.subcategory;
    }

    return {
      product_id: productId,
      category_id: matchedMain.id,
      category_name: matchedMain.name,
      category_slug: matchedMain.slug,
      subcategory_id: resolvedSub?.id || null,
      subcategory_name: resolvedSub?.name || null,
      subcategory_slug: resolvedSub?.slug || null,
      needs_category_review: false,
      legacy_category_name:
        rawCategoryObj?.name && rawCategoryObj.name !== matchedMain.name ? rawCategoryObj.name : null,
      updated_at: now,
    };
  }

  // 4. Try keyword inference when rawCategoryKey is 'General', 'cat-real', 'groceries', or unrecognized
  if (inferred) {
    const inferredMain = findMainCategory(inferred.categoryId)!;
    const inferredSub = inferred.subcategoryId
      ? findSubcategory(inferred.subcategoryId, inferredMain.id)?.subcategory || null
      : null;
    return {
      product_id: productId,
      category_id: inferredMain.id,
      category_name: inferredMain.name,
      category_slug: inferredMain.slug,
      subcategory_id: inferredSub?.id || null,
      subcategory_name: inferredSub?.name || null,
      subcategory_slug: inferredSub?.slug || null,
      needs_category_review: false,
      legacy_category_name: String(rawCategoryKey || 'Unclassified'),
      updated_at: now,
    };
  }

  // 5. Unmappable legacy product -> Preserve record intact and flag `needs_category_review: true` (Section 3 & 10)
  const fallbackMain = findMainCategory('phones-electronics') || ensureCategoriesInitialized()[0];
  return {
    product_id: productId,
    category_id: fallbackMain?.id || String(rawCategoryKey || ''),
    category_name: fallbackMain?.name || String(rawCategoryKey || 'Uncategorized'),
    category_slug: fallbackMain?.slug || '',
    subcategory_id: null,
    subcategory_name: null,
    subcategory_slug: null,
    needs_category_review: true,
    legacy_category_name: String(rawCategoryKey || 'Unmapped Legacy Category'),
    updated_at: now,
  };
}

export function enrichProductWithCategory<T extends Record<string, any>>(product: T): T {
  if (!product) return product;
  const resolved = resolveProductCategoryAndSubcategory(product);
  return {
    ...product,
    category: {
      id: resolved.category_id,
      name: resolved.category_name,
      slug: resolved.category_slug,
      icon_url: null,
    },
    category_id: resolved.category_id,
    category_name: resolved.category_name,
    category_slug: resolved.category_slug,
    subcategory: resolved.subcategory_id
      ? {
          id: resolved.subcategory_id,
          name: resolved.subcategory_name || '',
          slug: resolved.subcategory_slug || '',
          icon_url: null,
          parent_id: resolved.category_id,
        }
      : null,
    subcategory_id: resolved.subcategory_id,
    subcategory_name: resolved.subcategory_name,
    subcategory_slug: resolved.subcategory_slug,
    needs_category_review: resolved.needs_category_review,
    legacy_category_name: resolved.legacy_category_name || null,
  };
}

/**
 * Validates and saves a product's main category and subcategory assignment (Sections 6 & 10).
 * Enforces:
 * - Main category is required and exists.
 * - Subcategory (when provided) belongs to the selected main category.
 * - Inactive categories or inactive subcategories cannot be newly assigned to products.
 */
export function validateProductCategorySelection(params: {
  categoryIdOrSlug: string;
  subcategoryIdOrSlug?: string | null;
  isNewProduct?: boolean;
  previousCategoryId?: string | null;
  previousSubcategoryId?: string | null;
}): { mainCategory: Category; subcategory: Subcategory | null } {
  if (!params.categoryIdOrSlug || !String(params.categoryIdOrSlug).trim()) {
    throw new Error('Please select one of the 12 main product categories.');
  }

  const mainCategory = findMainCategory(params.categoryIdOrSlug);
  if (!mainCategory) {
    throw new Error(`Invalid main category "${params.categoryIdOrSlug}". Please select a valid DOVI category.`);
  }

  // Prevent selecting an inactive main category for new products or when changing category
  const isKeepingExistingInactiveCat =
    !params.isNewProduct &&
    params.previousCategoryId &&
    (params.previousCategoryId === mainCategory.id || params.previousCategoryId === mainCategory.slug);

  if (mainCategory.is_active === false && !isKeepingExistingInactiveCat) {
    throw new Error(
      `Category "${mainCategory.name}" is currently deactivated and cannot be selected for new product listings.`
    );
  }

  let subcategory: Subcategory | null = null;
  if (params.subcategoryIdOrSlug && String(params.subcategoryIdOrSlug).trim()) {
    // Look up subcategory globally first to give a specific error if it belongs to a different parent
    const anySubMatch = findSubcategory(params.subcategoryIdOrSlug);
    if (!anySubMatch) {
      throw new Error(`Selected subcategory "${params.subcategoryIdOrSlug}" does not exist.`);
    }

    if (anySubMatch.parentCategory.id !== mainCategory.id) {
      throw new Error(
        `Invalid category-subcategory relationship: Subcategory "${anySubMatch.subcategory.name}" belongs to "${anySubMatch.parentCategory.name}", not "${mainCategory.name}".`
      );
    }

    subcategory = anySubMatch.subcategory;

    const isKeepingExistingInactiveSub =
      !params.isNewProduct &&
      params.previousSubcategoryId &&
      (params.previousSubcategoryId === subcategory.id || params.previousSubcategoryId === subcategory.slug);

    if (subcategory.is_active === false && !isKeepingExistingInactiveSub) {
      throw new Error(
        `Subcategory "${subcategory.name}" is currently deactivated and cannot be selected for new product listings.`
      );
    }
  }

  return { mainCategory, subcategory };
}

export async function saveProductCategoryAssignment(
  productId: string,
  params: {
    categoryIdOrSlug: string;
    subcategoryIdOrSlug?: string | null;
    isNewProduct?: boolean;
    previousCategoryId?: string | null;
    previousSubcategoryId?: string | null;
  },
  actor?: CategoryAdminActor
): Promise<ProductCategoryAssignment> {
  if (actor) {
    assertAuthorizedCategoryAdmin(actor);
  }

  const { mainCategory, subcategory } = validateProductCategorySelection(params);
  const map = readLocal<Record<string, ProductCategoryAssignment>>(
    STORAGE_KEYS.PRODUCT_CATEGORY_ASSIGNMENTS,
    {}
  );

  const record: ProductCategoryAssignment = {
    product_id: String(productId),
    category_id: mainCategory.uuid || mainCategory.id,
    category_name: mainCategory.name,
    category_slug: mainCategory.slug,
    subcategory_id: subcategory?.id || null,
    subcategory_name: subcategory?.name || null,
    subcategory_slug: subcategory?.slug || null,
    needs_category_review: false,
    legacy_category_name: null,
    updated_at: new Date().toISOString(),
  };

  try {
    await apiClient.patch(`/api/v1/products/${encodeURIComponent(String(productId))}/`, {
      category: mainCategory.uuid || mainCategory.id,
      subcategory: subcategory?.id || null,
    });
  } catch (err) {
    throw normalizeApiError(err);
  }

  map[String(productId)] = record;
  writeLocal(STORAGE_KEYS.PRODUCT_CATEGORY_ASSIGNMENTS, map);
  return record;
}

/**
 * Checks whether a product matches a storefront category and/or subcategory filter.
 * Supports both new category/subcategory slugs and legacy category URL aliases.
 */
export function doesProductMatchCategoryFilter(
  product: Partial<Product & ProductSummary> | Record<string, any>,
  categoryFilter?: string | null,
  subcategoryFilter?: string | null
): boolean {
  const resolved = resolveProductCategoryAndSubcategory(product);

  if (subcategoryFilter && subcategoryFilter.trim()) {
    const subTarget = findSubcategory(subcategoryFilter.trim());
    if (subTarget) {
      const matchesSub =
        resolved.subcategory_id === subTarget.subcategory.id ||
        resolved.subcategory_slug === subTarget.subcategory.slug;
      if (!matchesSub) return false;
    } else {
      const normSub = subcategoryFilter.trim().toLowerCase();
      if (
        (resolved.subcategory_slug || '').toLowerCase() !== normSub &&
        (resolved.subcategory_id || '').toLowerCase() !== normSub &&
        (resolved.subcategory_name || '').toLowerCase() !== normSub
      ) {
        return false;
      }
    }
  }

  if (categoryFilter && categoryFilter.trim()) {
    // Also check if the category filter param is actually a subcategory slug
    const asSub = findSubcategory(categoryFilter.trim());
    if (asSub && !subcategoryFilter) {
      return (
        resolved.subcategory_id === asSub.subcategory.id ||
        resolved.subcategory_slug === asSub.subcategory.slug
      );
    }

    const rawProdCat = typeof product.category === 'object' && product.category
      ? (product.category.id || product.category.slug || product.category.name)
      : (product.category || product.category_id || (product as any).category_name || '');
    const normRawProdCat = String(rawProdCat).toLowerCase().trim();

    const mainTarget = findMainCategory(categoryFilter.trim());
    if (mainTarget) {
      if (
        resolved.category_id === mainTarget.id ||
        resolved.category_slug === mainTarget.slug ||
        (mainTarget.uuid && (resolved.category_id === mainTarget.uuid || normRawProdCat === mainTarget.uuid.toLowerCase())) ||
        (mainTarget.database_id && (resolved.category_id === mainTarget.database_id || normRawProdCat === mainTarget.database_id.toLowerCase())) ||
        normRawProdCat === mainTarget.id.toLowerCase() ||
        normRawProdCat === mainTarget.slug.toLowerCase() ||
        normRawProdCat === mainTarget.name.toLowerCase()
      ) {
        return true;
      }
    }

    const normCat = categoryFilter.trim().toLowerCase();
    return (
      resolved.category_slug.toLowerCase() === normCat ||
      resolved.category_id.toLowerCase() === normCat ||
      resolved.category_name.toLowerCase() === normCat ||
      normRawProdCat === normCat
    );
  }

  return true;
}

// ============================================================================
// ADMIN CATEGORY & SUBCATEGORY MANAGEMENT OPERATIONS (BACKEND API)
// ============================================================================

export async function updateMainCategory(
  categoryId: string,
  updates: {
    name?: string;
    slug?: string;
    description?: string | null;
    icon?: string | null;
    icon_url?: string | null;
    display_order?: number;
    is_active?: boolean;
  },
  actor: CategoryAdminActor = { email: 'admin@dovi.com', role: 'ADMIN' }
): Promise<Category> {
  assertAuthorizedCategoryAdmin(actor);
  try {
    const payload: Record<string, any> = {};
    if (updates.name !== undefined) payload.name = updates.name.trim();
    if (updates.slug !== undefined) payload.slug = slugifyCategoryName(updates.slug);
    if (updates.description !== undefined) payload.description = updates.description || '';
    if (updates.icon !== undefined) payload.icon = updates.icon || '';
    if (updates.icon_url !== undefined && updates.icon === undefined) payload.icon = updates.icon_url || '';
    if (updates.display_order !== undefined) payload.display_order = Number(updates.display_order);
    if (updates.is_active !== undefined) payload.is_active = Boolean(updates.is_active);

    await apiClient.patch(`/api/v1/categories/${encodeURIComponent(categoryId)}/`, payload);
    const updatedTree = await syncCategoriesFromServer();
    const matched = updatedTree.find((c) => c.id === categoryId || c.slug === payload.slug);
    if (!matched) throw new Error(`Updated category ${categoryId} could not be reloaded.`);
    return matched;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function moveMainCategoryOrder(
  categoryId: string,
  direction: 'UP' | 'DOWN',
  actor: CategoryAdminActor = { email: 'admin@dovi.com', role: 'ADMIN' }
): Promise<Category[]> {
  assertAuthorizedCategoryAdmin(actor);
  const tree = ensureCategoriesInitialized();
  const idx = tree.findIndex((c) => c.id === categoryId);
  if (idx === -1) return tree;
  const swapIdx = direction === 'UP' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= tree.length) return tree;
  const ids = tree.map((c) => c.id);
  const [moved] = ids.splice(idx, 1);
  ids.splice(swapIdx, 0, moved);
  return reorderMainCategories(ids, actor);
}

export async function createSubcategory(
  input: {
    parent_id?: string;
    parent_category_id?: string;
    name: string;
    slug?: string;
    description?: string | null;
    is_active?: boolean;
    display_order?: number;
  },
  actor: CategoryAdminActor = { email: 'admin@dovi.com', role: 'ADMIN' }
): Promise<Subcategory> {
  assertAuthorizedCategoryAdmin(actor);
  const parentId = (input.parent_id || input.parent_category_id || '').trim();
  if (!parentId) throw new Error('Parent main category is required when creating a subcategory.');
  const trimmedName = (input.name || '').trim();
  if (!trimmedName) throw new Error('Subcategory name is required.');

  try {
    const { data } = await apiClient.post('/api/v1/categories/', {
      name: trimmedName,
      slug: input.slug ? slugifyCategoryName(input.slug) : undefined,
      parent: parentId,
      description: input.description || '',
      is_active: input.is_active !== false,
      display_order: input.display_order !== undefined ? Number(input.display_order) : 1,
    });
    await syncCategoriesFromServer();
    const match = findSubcategory(data.id, parentId);
    return match ? match.subcategory : {
      id: data.id,
      name: data.name,
      slug: data.slug,
      parent_id: parentId,
      parent_name: '',
      parent_slug: '',
      description: data.description || null,
      display_order: data.display_order || 1,
      is_active: data.is_active !== false,
      product_count: 0,
    };
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function updateSubcategory(
  subcategoryId: string,
  updates: {
    name?: string;
    slug?: string;
    parent_id?: string;
    parent_category_id?: string;
    description?: string | null;
    is_active?: boolean;
    display_order?: number;
  },
  actor: CategoryAdminActor = { email: 'admin@dovi.com', role: 'ADMIN' }
): Promise<Subcategory> {
  assertAuthorizedCategoryAdmin(actor);
  try {
    const payload: Record<string, any> = {};
    if (updates.name !== undefined) payload.name = updates.name.trim();
    if (updates.slug !== undefined) payload.slug = slugifyCategoryName(updates.slug);
    const nextParent = updates.parent_id || updates.parent_category_id;
    if (nextParent) payload.parent = nextParent;
    if (updates.description !== undefined) payload.description = updates.description || '';
    if (updates.is_active !== undefined) payload.is_active = Boolean(updates.is_active);
    if (updates.display_order !== undefined) payload.display_order = Number(updates.display_order);

    const { data } = await apiClient.patch(`/api/v1/categories/${encodeURIComponent(subcategoryId)}/`, payload);
    await syncCategoriesFromServer();
    const match = findSubcategory(data.id);
    if (match) return match.subcategory;
    return {
      id: data.id,
      name: data.name,
      slug: data.slug,
      parent_id: data.parent || '',
      parent_name: '',
      parent_slug: '',
      description: data.description || null,
      display_order: data.display_order || 1,
      is_active: data.is_active !== false,
      product_count: data.product_count || 0,
    };
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function moveSubcategoryOrder(
  subcategoryId: string,
  direction: 'UP' | 'DOWN',
  actor: CategoryAdminActor = { email: 'admin@dovi.com', role: 'ADMIN' }
): Promise<Category[]> {
  assertAuthorizedCategoryAdmin(actor);
  const found = findSubcategory(subcategoryId);
  if (!found) return ensureCategoriesInitialized();
  const subs = [...(found.parentCategory.subcategories || [])];
  const sIdx = subs.findIndex((s) => s.id === subcategoryId);
  const swapIdx = direction === 'UP' ? sIdx - 1 : sIdx + 1;
  if (sIdx === -1 || swapIdx < 0 || swapIdx >= subs.length) return ensureCategoriesInitialized();
  const ids = subs.map((s) => s.id);
  const [moved] = ids.splice(sIdx, 1);
  ids.splice(swapIdx, 0, moved);
  return reorderSubcategories(found.parentCategory.id, ids, actor);
}

export async function reorderSubcategories(
  _parentCategoryId: string,
  orderedSubcategoryIds: string[],
  actor: CategoryAdminActor = { email: 'admin@dovi.com', role: 'ADMIN' }
): Promise<Category[]> {
  assertAuthorizedCategoryAdmin(actor);
  try {
    await apiClient.post('/api/v1/categories/reorder/', { ids: orderedSubcategoryIds });
    return await syncCategoriesFromServer();
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function deleteSubcategory(
  subcategoryId: string,
  optionsOrActor?: {
    associatedProductCount?: number;
    reassignToSubcategoryId?: string | null;
    confirmed?: boolean;
    allProducts?: any[];
  } | CategoryAdminActor,
  actorArg?: CategoryAdminActor
): Promise<Category[]> {
  let actor: CategoryAdminActor = { email: 'admin@dovi.com', role: 'ADMIN' };
  let options: { reassignToSubcategoryId?: string | null } | undefined;
  if (optionsOrActor && 'email' in optionsOrActor) actor = optionsOrActor;
  else if (optionsOrActor) {
    options = optionsOrActor;
    if (actorArg) actor = actorArg;
  } else if (actorArg) actor = actorArg;

  assertAuthorizedCategoryAdmin(actor);
  try {
    await apiClient.delete(`/api/v1/categories/${encodeURIComponent(subcategoryId)}/`, {
      data: options?.reassignToSubcategoryId ? { reassign_to: options.reassignToSubcategoryId } : undefined,
    });
    return await syncCategoriesFromServer();
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export const syncCategoriesFromSharedDb = syncCategoriesFromServer;

export async function toggleMainCategoryStatus(
  categoryId: string,
  isActive: boolean,
  actor: CategoryAdminActor = { email: 'admin@dovi.com', role: 'ADMIN' }
): Promise<Category> {
  return updateMainCategory(categoryId, { is_active: isActive }, actor);
}

export async function toggleSubcategoryStatus(
  subcategoryId: string,
  isActive: boolean,
  actor: CategoryAdminActor = { email: 'admin@dovi.com', role: 'ADMIN' }
): Promise<Subcategory> {
  return updateSubcategory(subcategoryId, { is_active: isActive }, actor);
}

export async function reorderMainCategories(
  orderedCategoryIds: string[],
  actor: CategoryAdminActor = { email: 'admin@dovi.com', role: 'ADMIN' }
): Promise<Category[]> {
  assertAuthorizedCategoryAdmin(actor);
  try {
    await apiClient.post('/api/v1/categories/reorder/', { ids: orderedCategoryIds });
    return await syncCategoriesFromServer();
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function deleteMainCategory(
  categoryId: string,
  options?: { reassignToCategoryId?: string | null },
  actor: CategoryAdminActor = { email: 'admin@dovi.com', role: 'ADMIN' }
): Promise<Category[]> {
  assertAuthorizedCategoryAdmin(actor);
  try {
    await apiClient.delete(`/api/v1/categories/${encodeURIComponent(categoryId)}/`, {
      data: options?.reassignToCategoryId ? { reassign_to: options.reassignToCategoryId } : undefined,
    });
    return await syncCategoriesFromServer();
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function resetCategoriesToDefault12(
  _actor: CategoryAdminActor = { email: 'admin@dovi.com', role: 'ADMIN' }
): Promise<Category[]> {
  return await syncCategoriesFromServer();
}
