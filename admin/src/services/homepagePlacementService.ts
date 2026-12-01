import apiClient, { normalizeApiError } from '@/api/client';

export interface FlashSaleConfig {
  flash_price: number | null;
  original_price: number | null;
  start_time: string | null;
  end_time: string | null;
  is_active: boolean;
}

export interface DiscountConfig {
  discount_price: number | null;
  original_price: number | null;
  start_time: string | null;
  end_time: string | null;
  is_active: boolean;
}

export interface ProductHomepagePlacement {
  product_id: string;
  is_best_seller: boolean;
  is_trending: boolean;
  is_new_arrival: boolean;
  is_hot_sale: boolean;
  is_flash_deal: boolean;
  is_discount: boolean;
  is_featured: boolean;
  custom_section_ids?: string[];
  section_orders?: Record<string, number>;
  flash_sale?: FlashSaleConfig | null;
  discount_config?: DiscountConfig | null;
  updated_at: string;
}

export interface MerchandisingSection {
  id: string;
  key: string;
  name: string;
  title: string;
  subtitle: string;
  is_active: boolean;
  sort_order: number;
  display_limit: number;
  product_ids: string[];
  is_custom?: boolean;
}

let memoryPlacements: Record<string, ProductHomepagePlacement> = {};
let memorySections: MerchandisingSection[] = [];

function emitMerchandisingUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('dovi-merchandising-updated'));
  }
}

export function isFlashSaleActiveNow(flashSale?: FlashSaleConfig | null, asOfDate: Date = new Date()): boolean {
  if (!flashSale || !flashSale.is_active) return false;
  if (flashSale.start_time) {
    const start = new Date(flashSale.start_time);
    if (!isNaN(start.getTime()) && asOfDate < start) return false;
  }
  if (flashSale.end_time) {
    const end = new Date(flashSale.end_time);
    if (!isNaN(end.getTime()) && asOfDate > end) return false;
  }
  return true;
}

export function isDiscountActiveNow(discount?: DiscountConfig | null, asOfDate: Date = new Date()): boolean {
  if (!discount || !discount.is_active) return false;
  if (discount.start_time) {
    const start = new Date(discount.start_time);
    if (!isNaN(start.getTime()) && asOfDate < start) return false;
  }
  if (discount.end_time) {
    const end = new Date(discount.end_time);
    if (!isNaN(end.getTime()) && asOfDate > end) return false;
  }
  return true;
}

export function parseHomepageMetadataFromDescription(description?: string | null): Partial<ProductHomepagePlacement> | null {
  if (!description || typeof description !== 'string') return null;
  const match = description.match(/<!-- DOVI_HOMEPAGE: ([\s\S]*?) -->/);
  if (!match || !match[1]) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

export function injectHomepageMetadataIntoDescription(
  description: string,
  placement: Partial<ProductHomepagePlacement>
): string {
  const clean = (description || '').replace(/<!-- DOVI_HOMEPAGE: [\s\S]*? -->/g, '').trim();
  const payload = {
    is_best_seller: Boolean(placement.is_best_seller),
    is_trending: Boolean(placement.is_trending),
    is_new_arrival: Boolean(placement.is_new_arrival),
    is_hot_sale: Boolean(placement.is_hot_sale),
    is_flash_deal: Boolean(placement.is_flash_deal),
    is_discount: Boolean(placement.is_discount),
    is_featured: Boolean(placement.is_featured),
    flash_sale: placement.flash_sale || null,
    discount_config: placement.discount_config || null,
  };
  return `${clean}\n<!-- DOVI_HOMEPAGE: ${JSON.stringify(payload)} -->`.trim();
}

export const serializeProductDescriptionWithHomepage = injectHomepageMetadataIntoDescription;

export function getProductHomepagePlacement(productOrId: { id?: string; description?: string } | string): ProductHomepagePlacement | null {
  const id = typeof productOrId === 'string' ? productOrId : productOrId?.id;
  if (id && memoryPlacements[id]) {
    return memoryPlacements[id];
  }
  if (typeof productOrId === 'object' && productOrId?.description) {
    const parsed = parseHomepageMetadataFromDescription(productOrId.description);
    if (parsed) {
      return {
        product_id: id || '',
        is_best_seller: Boolean(parsed.is_best_seller),
        is_trending: Boolean(parsed.is_trending),
        is_new_arrival: Boolean(parsed.is_new_arrival),
        is_hot_sale: Boolean(parsed.is_hot_sale),
        is_flash_deal: Boolean(parsed.is_flash_deal),
        is_discount: Boolean(parsed.is_discount),
        is_featured: Boolean(parsed.is_featured),
        custom_section_ids: parsed.custom_section_ids || [],
        section_orders: parsed.section_orders || {},
        flash_sale: parsed.flash_sale || null,
        discount_config: parsed.discount_config || null,
        updated_at: new Date().toISOString(),
      };
    }
  }
  return null;
}

function normalizeSection(raw: any): MerchandisingSection {
  const manualIds =
    Array.isArray(raw?.product_ids) && raw.product_ids.length > 0
      ? raw.product_ids
      : Array.isArray(raw?.configuration?.manual_product_ids)
      ? raw.configuration.manual_product_ids
      : [];
  return {
    id: String(raw.id),
    key: String(raw.key || ''),
    name: String(raw.name || raw.title || ''),
    title: String(raw.title || raw.name || ''),
    subtitle: String(raw.subtitle || ''),
    is_active: Boolean(raw.is_active ?? raw.visible ?? true),
    sort_order: Number(raw.sort_order ?? raw.display_order ?? 1),
    display_limit: Number(raw.display_limit ?? 24),
    product_ids: manualIds.map(String),
    is_custom: Boolean(raw.is_custom),
  };
}

export async function syncHomepagePlacementsFromServer(): Promise<Record<string, ProductHomepagePlacement>> {
  try {
    const { data } = await apiClient.get('/api/v1/admin/homepage/placements/');
    if (data?.placements && typeof data.placements === 'object') {
      memoryPlacements = data.placements;
    }
    if (Array.isArray(data?.sections)) {
      memorySections = data.sections.map(normalizeSection).sort((a: MerchandisingSection, b: MerchandisingSection) => a.sort_order - b.sort_order);
    }
    emitMerchandisingUpdated();
    return memoryPlacements;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export function listMerchandisingSections(): MerchandisingSection[] {
  return [...memorySections].sort((a, b) => a.sort_order - b.sort_order);
}

export async function saveProductHomepagePlacement(
  productId: string,
  placement: Omit<ProductHomepagePlacement, 'product_id' | 'updated_at'>
): Promise<ProductHomepagePlacement> {
  try {
    const { data } = await apiClient.patch<ProductHomepagePlacement>(
      `/api/v1/admin/homepage/placements/${encodeURIComponent(String(productId).trim())}/`,
      placement
    );
    await syncHomepagePlacementsFromServer();
    return data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function saveMerchandisingSection(section: MerchandisingSection): Promise<MerchandisingSection> {
  try {
    const { data } = await apiClient.patch(`/api/v1/admin/homepage/sections/${encodeURIComponent(section.id)}/`, {
      name: section.name,
      title: section.title,
      subtitle: section.subtitle,
      is_active: section.is_active,
      sort_order: section.sort_order,
      display_limit: section.display_limit,
      product_ids: section.product_ids,
    });
    const normalized = normalizeSection(data);
    await syncHomepagePlacementsFromServer();
    return normalized;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function createCustomSection(data: {
  name: string;
  title: string;
  subtitle?: string;
  display_limit?: number;
  sort_order?: number;
  is_active?: boolean;
}): Promise<MerchandisingSection> {
  try {
    const slug = data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const { data: created } = await apiClient.post('/api/v1/admin/homepage/sections/', {
      name: data.name,
      key: `CUSTOM_${slug.toUpperCase()}`,
      title: data.title || data.name,
      subtitle: data.subtitle || '',
      is_active: data.is_active !== false,
      sort_order: data.sort_order,
      display_limit: data.display_limit ?? 8,
      is_custom: true,
      configuration: { layout: 'HORIZONTAL_CAROUSEL', source: 'MANUAL', manual_product_ids: [] },
    });
    await syncHomepagePlacementsFromServer();
    return normalizeSection(created);
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function deleteCustomSection(sectionIdOrKey: string): Promise<boolean> {
  try {
    const target = memorySections.find((s) => s.id === sectionIdOrKey || s.key === sectionIdOrKey);
    const id = target?.id || sectionIdOrKey;
    await apiClient.delete(`/api/v1/admin/homepage/sections/${encodeURIComponent(id)}/`);
    await syncHomepagePlacementsFromServer();
    return true;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function assignProductToSection(sectionIdOrKey: string, productId: string, position?: number): Promise<void> {
  const s = memorySections.find((x) => x.id === sectionIdOrKey || x.key === sectionIdOrKey);
  if (!s) return;
  const pid = String(productId).trim();
  const nextIds = s.product_ids.filter((id) => id !== pid);
  if (position !== undefined && position >= 0 && position < nextIds.length) {
    nextIds.splice(position, 0, pid);
  } else {
    nextIds.push(pid);
  }
  await apiClient.patch(`/api/v1/admin/homepage/sections/${encodeURIComponent(s.id)}/`, {
    product_ids: nextIds,
  });
  await syncHomepagePlacementsFromServer();
}

export async function removeProductFromSection(sectionIdOrKey: string, productId: string): Promise<void> {
  const s = memorySections.find((x) => x.id === sectionIdOrKey || x.key === sectionIdOrKey);
  if (!s) return;
  const pid = String(productId).trim();
  const nextIds = s.product_ids.filter((id) => id !== pid);
  await apiClient.patch(`/api/v1/admin/homepage/sections/${encodeURIComponent(s.id)}/`, {
    product_ids: nextIds,
  });
  await syncHomepagePlacementsFromServer();
}

export async function reorderProductsInSection(sectionIdOrKey: string, productIds: string[]): Promise<void> {
  const s = memorySections.find((x) => x.id === sectionIdOrKey || x.key === sectionIdOrKey);
  if (!s) return;
  await apiClient.patch(`/api/v1/admin/homepage/sections/${encodeURIComponent(s.id)}/`, {
    product_ids: productIds,
  });
  await syncHomepagePlacementsFromServer();
}

export async function updateSectionLimit(sectionIdOrKey: string, limit: number): Promise<void> {
  const s = memorySections.find((x) => x.id === sectionIdOrKey || x.key === sectionIdOrKey);
  if (!s) return;
  await apiClient.patch(`/api/v1/admin/homepage/sections/${encodeURIComponent(s.id)}/`, {
    display_limit: Math.max(1, limit),
  });
  await syncHomepagePlacementsFromServer();
}

export async function toggleSectionActive(sectionIdOrKey: string, isActive: boolean): Promise<void> {
  const s = memorySections.find((x) => x.id === sectionIdOrKey || x.key === sectionIdOrKey);
  if (!s) return;
  await apiClient.patch(`/api/v1/admin/homepage/sections/${encodeURIComponent(s.id)}/`, {
    is_active: isActive,
  });
  await syncHomepagePlacementsFromServer();
}

export async function reorderSections(orderedSectionIds: string[]): Promise<void> {
  await apiClient.post('/api/v1/admin/homepage/sections/reorder/', { ids: orderedSectionIds });
  await syncHomepagePlacementsFromServer();
}
