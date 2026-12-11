import type { Product, ProductSummary } from '@/types';
import { getProductImageUrl, CLEAN_PRODUCT_PLACEHOLDER } from './image';

const DEFAULT_HOME_META = {
  title: 'Dovi — Shop Smart. Feel Good. | Online Marketplace Nigeria',
  description:
    'Dovi (https://dovishop.com) — Shop Smart. Feel Good. Shop verified electronics, smart devices, home appliances, fashion, and everyday essentials with Save2Own zero-interest micro-installments and direct nationwide delivery across Nigeria.',
  ogTitle: 'Dovi — Shop Smart. Feel Good. | Student Marketplace Nigeria',
  ogDescription:
    'Shop smarter with Save2Own zero-interest micro-installments and direct nationwide delivery across Nigeria.',
  ogType: 'website',
  ogUrl: 'https://dovishop.com/',
  ogImage: 'https://dovishop.com/logo.jpg',
  twitterTitle: 'Dovi — Shop Smart. Feel Good.',
  twitterDescription:
    "Nigeria's trusted online marketplace with Save2Own micro-installments and direct nationwide delivery.",
  canonicalUrl: 'https://dovishop.com/',
};

function cleanDescription(raw?: string | null, name?: string): string {
  const cleaned = String(raw || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/DOVI_(?:CATEGORY|DELIVERY|HOMEPAGE):\s*\{[\s\S]*?\}/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned) {
    if (cleaned.length <= 180) return cleaned;
    const sliced = cleaned.slice(0, 177);
    const lastSpace = sliced.lastIndexOf(' ');
    return `${(lastSpace > 100 ? sliced.slice(0, lastSpace) : sliced).trim()}...`;
  }

  return `Shop ${name || 'this item'} on Dovi — verified quality with nationwide delivery across Nigeria.`;
}

function toAbsolutePublicImageUrl(url: string | null | undefined, origin: string): string {
  const fallback = `${origin}/logo.jpg`;
  if (!url || url === CLEAN_PRODUCT_PLACEHOLDER || /^(data:|blob:)/i.test(url)) {
    return fallback;
  }
  if (url.startsWith('/')) {
    return `${origin}${url}`;
  }
  if (/^https?:\/\//i.test(url)) {
    return url.replace(/^http:\/\//i, 'https://');
  }
  return fallback;
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function getCanonicalProductUrl(productId: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin.replace(/\/+$/, '')
      : 'https://dovishop.com';
  return `${origin}/products/${encodeURIComponent(productId)}`;
}

/**
 * Synchronizes browser document title, canonical URL, Open Graph, and Twitter Card
 * metadata for the active product page.
 */
export function applyProductHeadMetadata(product: Product | ProductSummary): void {
  if (typeof document === 'undefined' || !product?.id) return;

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin.replace(/\/+$/, '')
      : 'https://dovishop.com';
  const title = `${product.name} | Dovi`;
  const description = cleanDescription(product.description, product.name);
  const canonicalUrl = getCanonicalProductUrl(product.id);
  const resolvedImg = getProductImageUrl(product, CLEAN_PRODUCT_PLACEHOLDER);
  const shareImageUrl = toAbsolutePublicImageUrl(resolvedImg, origin);

  document.title = title;
  upsertCanonical(canonicalUrl);
  upsertMeta('name', 'description', description);

  upsertMeta('property', 'og:site_name', 'Dovi');
  upsertMeta('property', 'og:type', 'product');
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:title', title);
  upsertMeta('property', 'og:description', description);
  upsertMeta('property', 'og:image', shareImageUrl);
  upsertMeta('property', 'og:image:secure_url', shareImageUrl);
  upsertMeta('property', 'og:image:alt', `${product.name} — Dovi`);

  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:title', title);
  upsertMeta('name', 'twitter:description', description);
  upsertMeta('name', 'twitter:image', shareImageUrl);
  upsertMeta('name', 'twitter:image:alt', `${product.name} — Dovi`);
}

/**
 * Restores default DOVI homepage branding metadata when leaving a product detail page.
 */
export function restoreHomepageHeadMetadata(): void {
  if (typeof document === 'undefined') return;
  document.title = DEFAULT_HOME_META.title;
  upsertCanonical(DEFAULT_HOME_META.canonicalUrl);
  upsertMeta('name', 'description', DEFAULT_HOME_META.description);

  upsertMeta('property', 'og:site_name', 'Dovi');
  upsertMeta('property', 'og:type', DEFAULT_HOME_META.ogType);
  upsertMeta('property', 'og:url', DEFAULT_HOME_META.ogUrl);
  upsertMeta('property', 'og:title', DEFAULT_HOME_META.ogTitle);
  upsertMeta('property', 'og:description', DEFAULT_HOME_META.ogDescription);
  upsertMeta('property', 'og:image', DEFAULT_HOME_META.ogImage);
  upsertMeta('property', 'og:image:secure_url', DEFAULT_HOME_META.ogImage);
  upsertMeta('property', 'og:image:alt', 'Dovi Marketplace');

  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:title', DEFAULT_HOME_META.twitterTitle);
  upsertMeta('name', 'twitter:description', DEFAULT_HOME_META.twitterDescription);
  upsertMeta('name', 'twitter:image', DEFAULT_HOME_META.ogImage);
  upsertMeta('name', 'twitter:image:alt', 'Dovi Marketplace');
}
