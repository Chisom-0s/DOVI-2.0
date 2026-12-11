/**
 * Pure Open Graph / Twitter Card metadata builder & HTML injector for DOVI product pages.
 * Used by Vercel Serverless Function `api/product-page.js` so social crawlers
 * (WhatsApp, Facebook, Telegram, X/Twitter, iMessage, Slack) receive the actual
 * product image, title, description, and canonical URL in the initial HTML response.
 */

export const DEFAULT_SITE_ORIGIN = 'https://dovishop.com';
export const DEFAULT_BRAND_NAME = 'Dovi';
export const DEFAULT_LOGO_PATH = '/logo.jpg';

const R2_PROXY_PREFIX = '/r2-media';
const DEFAULT_R2_HOST = 'pub-bea1ef75b06a40ca80bc2e2ce5c71fef.r2.dev';

export function escapeHtmlAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function cleanProductDescription(rawDescription, productName, formattedPrice) {
  const cleaned = String(rawDescription || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/DOVI_(?:CATEGORY|DELIVERY|HOMEPAGE):\s*\{[\s\S]*?\}/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length > 0) {
    if (cleaned.length <= 180) return cleaned;
    const sliced = cleaned.slice(0, 177);
    const lastSpace = sliced.lastIndexOf(' ');
    return `${(lastSpace > 100 ? sliced.slice(0, lastSpace) : sliced).trim()}...`;
  }

  const safeName = String(productName || 'this item').trim();
  if (formattedPrice) {
    return `Shop ${safeName} for ${formattedPrice} on ${DEFAULT_BRAND_NAME} — nationwide delivery across Nigeria.`;
  }
  return `Shop ${safeName} on ${DEFAULT_BRAND_NAME} — verified quality with nationwide delivery across Nigeria.`;
}

export function formatNairaPrice(rawPrice) {
  const num = Number(String(rawPrice ?? '').replace(/,/g, ''));
  if (!Number.isFinite(num) || num <= 0) return null;
  return `₦${Math.round(num).toLocaleString('en-NG')}`;
}

/**
 * Normalizes any candidate product image value (string or image object) into an
 * absolute publicly accessible HTTPS URL suitable for social media crawlers.
 * Returns null when the input is empty, data:/blob:, or unusable.
 */
export function normalizeAbsoluteShareImageUrl(rawUrl, siteOrigin = DEFAULT_SITE_ORIGIN) {
  if (!rawUrl) return null;
  let value = rawUrl;
  if (typeof value === 'object') {
    value = value.image_url || value.url || value.thumbnail_url || value.file || value.src || value.image || null;
  }
  if (typeof value !== 'string') return null;

  const trimmed = value.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return null;

  // Crawlers cannot render data: or blob: URIs as og:image
  if (/^(data:|blob:)/i.test(trimmed)) return null;

  const origin = String(siteOrigin || DEFAULT_SITE_ORIGIN).replace(/\/+$/, '');
  const isPresigned = /[?&](X-Amz-|AWSAccessKeyId=|Signature=)/i.test(trimmed);
  const stripQuery = (u) => u.split('?')[0];

  // Already proxied relative path: /r2-media/...
  if (trimmed.startsWith(`${R2_PROXY_PREFIX}/`)) {
    const cleanPath = isPresigned ? stripQuery(trimmed) : trimmed;
    return `${origin}${cleanPath}`;
  }

  // Already absolute URL pointing to /r2-media/...
  const r2ProxyAbsMatch = trimmed.match(/^https?:\/\/[^/]+(\/r2-media\/.+)$/i);
  if (r2ProxyAbsMatch && r2ProxyAbsMatch[1]) {
    const cleanPath = isPresigned ? stripQuery(r2ProxyAbsMatch[1]) : r2ProxyAbsMatch[1];
    return `${origin}${cleanPath}`;
  }

  // Private Cloudflare R2 S3 endpoint -> public same-origin HTTPS proxy
  if (trimmed.includes('.r2.cloudflarestorage.com/')) {
    const parts = trimmed.split('.r2.cloudflarestorage.com/');
    if (parts[1]) {
      const cleanKey = stripQuery(parts[1]).replace(/^[^/]+\//, '').replace(/^\/+/, '');
      if (cleanKey) return `${origin}${R2_PROXY_PREFIX}/${cleanKey}`;
    }
  }

  // Legacy AWS S3 product image URL -> public same-origin HTTPS proxy
  if (/s3[.-][a-z0-9-]+\.amazonaws\.com/i.test(trimmed) || /s3\.amazonaws\.com/i.test(trimmed)) {
    const pathMatch = stripQuery(trimmed).match(/(?:dovi-media\/)?(product-images\/.+)$/i);
    if (pathMatch && pathMatch[1]) {
      return `${origin}${R2_PROXY_PREFIX}/${pathMatch[1]}`;
    }
  }

  // Public Cloudflare R2 domain -> public same-origin HTTPS proxy (fast Vercel CDN + reliable HTTPS)
  if (trimmed.includes(DEFAULT_R2_HOST) || /pub-[a-z0-9]+\.r2\.dev/i.test(trimmed)) {
    const hostMatch = stripQuery(trimmed).match(/^https?:\/\/[^/]+\/(.+)$/i);
    if (hostMatch && hostMatch[1]) {
      return `${origin}${R2_PROXY_PREFIX}/${hostMatch[1].replace(/^\/+/, '')}`;
    }
  }

  // Direct storage keys: product-images/... or dovi-media/product-images/...
  if (trimmed.startsWith('product-images/') || trimmed.startsWith('/product-images/')) {
    const cleanKey = stripQuery(trimmed).replace(/^\/+/, '');
    return `${origin}${R2_PROXY_PREFIX}/${cleanKey}`;
  }
  if (trimmed.startsWith('dovi-media/product-images/') || trimmed.startsWith('/dovi-media/product-images/')) {
    const cleanKey = stripQuery(trimmed).replace(/^\/+/, '').replace(/^dovi-media\//, '');
    return `${origin}${R2_PROXY_PREFIX}/${cleanKey}`;
  }

  // Relative static asset on storefront
  if (trimmed.startsWith('/')) {
    return `${origin}${isPresigned ? stripQuery(trimmed) : trimmed}`;
  }

  // Protocol-relative URL
  if (trimmed.startsWith('//')) {
    const abs = `https:${trimmed}`;
    return isPresigned ? stripQuery(abs) : abs;
  }

  // External HTTPS (upgrade plain http only when valid host)
  if (/^https:\/\//i.test(trimmed)) {
    return isPresigned ? stripQuery(trimmed) : trimmed;
  }
  if (/^http:\/\//i.test(trimmed)) {
    const upgraded = trimmed.replace(/^http:\/\//i, 'https://');
    return isPresigned ? stripQuery(upgraded) : upgraded;
  }

  return null;
}

/**
 * Extracts the best publicly accessible primary product image URL for social sharing.
 * Prefers full-resolution primary images before thumbnails, and falls back to the
 * DOVI logo ONLY when the product genuinely has no usable image.
 */
export function resolveProductShareImage(product, siteOrigin = DEFAULT_SITE_ORIGIN) {
  const origin = String(siteOrigin || DEFAULT_SITE_ORIGIN).replace(/\/+$/, '');
  const fallbackLogo = `${origin}${DEFAULT_LOGO_PATH}`;

  if (!product || typeof product !== 'object') {
    return { imageUrl: fallbackLogo, usedFallbackImage: true };
  }

  // 1. Check images array first for full-resolution primary image (crawlers prefer full size over tiny thumbnails)
  const imageList = Array.isArray(product.images)
    ? product.images
    : Array.isArray(product.product_images)
    ? product.product_images
    : Array.isArray(product.photos)
    ? product.photos
    : [];

  if (imageList.length > 0) {
    const primaryObj =
      imageList.find((img) => img && (img.is_primary === true || img.is_primary === 'true')) || imageList[0];
    if (primaryObj) {
      const fullImg =
        typeof primaryObj === 'string'
          ? normalizeAbsoluteShareImageUrl(primaryObj, origin)
          : normalizeAbsoluteShareImageUrl(
              primaryObj.image_url || primaryObj.url || primaryObj.image || primaryObj.original || primaryObj.file || primaryObj.thumbnail_url,
              origin
            );
      if (fullImg) return { imageUrl: fullImg, usedFallbackImage: false };
    }
  }

  // 2. Direct primary_image_url
  const directPrimary = normalizeAbsoluteShareImageUrl(product.primary_image_url, origin);
  if (directPrimary) return { imageUrl: directPrimary, usedFallbackImage: false };

  // 3. Nested primary_image object
  if (product.primary_image && typeof product.primary_image === 'object') {
    const nestedPrimary = normalizeAbsoluteShareImageUrl(
      product.primary_image.image_url ||
        product.primary_image.url ||
        product.primary_image.thumbnail_url ||
        product.primary_image.image ||
        product.primary_image.file,
      origin
    );
    if (nestedPrimary) return { imageUrl: nestedPrimary, usedFallbackImage: false };
  }

  // 4. Flat image properties
  for (const field of ['image_url', 'image', 'cover_image', 'featured_image', 'thumbnail_url', 'thumbnail']) {
    const resolved = normalizeAbsoluteShareImageUrl(product[field], origin);
    if (resolved) return { imageUrl: resolved, usedFallbackImage: false };
  }

  // 5. Variant images
  if (Array.isArray(product.variants)) {
    for (const v of product.variants) {
      if (!v) continue;
      const vImg =
        normalizeAbsoluteShareImageUrl(v.image_url || v.image || v.thumbnail_url, origin) ||
        (Array.isArray(v.images) && v.images.length > 0
          ? normalizeAbsoluteShareImageUrl(v.images[0], origin)
          : null);
      if (vImg) return { imageUrl: vImg, usedFallbackImage: false };
    }
  }

  // 6. Genuine fallback: DOVI logo ONLY when product has no usable image
  return { imageUrl: fallbackLogo, usedFallbackImage: true };
}

export function buildProductShareMeta(product, requestedId, siteOrigin = DEFAULT_SITE_ORIGIN) {
  const origin = String(siteOrigin || DEFAULT_SITE_ORIGIN).replace(/\/+$/, '');
  const productId = String(product?.id || requestedId || '').trim();
  const productName = String(product?.name || '').trim();
  const rawPrice = product?.base_price ?? product?.price ?? null;
  const numericPrice = Number(String(rawPrice ?? '').replace(/,/g, ''));
  const formattedPrice = formatNairaPrice(rawPrice);

  const title = productName ? `${productName} | ${DEFAULT_BRAND_NAME}` : `${DEFAULT_BRAND_NAME} — Shop Smart. Feel Good.`;
  const description = cleanProductDescription(product?.description, productName, formattedPrice);
  const { imageUrl, usedFallbackImage } = resolveProductShareImage(product, origin);
  const canonicalUrl = productId ? `${origin}/products/${encodeURIComponent(productId)}` : `${origin}/products`;

  return {
    id: productId,
    productName: productName || DEFAULT_BRAND_NAME,
    title,
    description,
    imageUrl,
    imageAlt: productName ? `${productName} — ${DEFAULT_BRAND_NAME}` : `${DEFAULT_BRAND_NAME} Marketplace`,
    usedFallbackImage,
    canonicalUrl,
    priceAmount: Number.isFinite(numericPrice) && numericPrice > 0 ? numericPrice.toFixed(2) : null,
    currency: 'NGN',
  };
}

function replaceOrInsertTag(html, regex, replacement) {
  if (regex.test(html)) {
    return html.replace(regex, replacement);
  }
  return html.replace(/<\/head>/i, `    ${replacement}\n  </head>`);
}

/**
 * Injects product-specific SEO, Open Graph, and Twitter Card metadata into the
 * initial SPA HTML document so every crawler gets the exact product preview
 * before any JavaScript executes.
 */
export function injectProductMetaIntoHtml(baseHtml, meta) {
  let html = String(baseHtml || '');
  const titleEsc = escapeHtmlAttr(meta.title);
  const descEsc = escapeHtmlAttr(meta.description);
  const urlEsc = escapeHtmlAttr(meta.canonicalUrl);
  const imgEsc = escapeHtmlAttr(meta.imageUrl);
  const imgAltEsc = escapeHtmlAttr(meta.imageAlt);

  // Title & Standard SEO
  html = replaceOrInsertTag(html, /<title>[\s\S]*?<\/title>/i, `<title>${titleEsc}</title>`);
  html = replaceOrInsertTag(
    html,
    /<link\s+rel=["']canonical["'][^>]*>/i,
    `<link rel="canonical" href="${urlEsc}" />`
  );
  html = replaceOrInsertTag(
    html,
    /<meta\s+name=["']description["'][^>]*>/i,
    `<meta name="description" content="${descEsc}" />`
  );

  // Open Graph (WhatsApp, Facebook, Telegram, LinkedIn, iMessage)
  html = replaceOrInsertTag(
    html,
    /<meta\s+property=["']og:site_name["'][^>]*>/i,
    `<meta property="og:site_name" content="${DEFAULT_BRAND_NAME}" />`
  );
  html = replaceOrInsertTag(
    html,
    /<meta\s+property=["']og:type["'][^>]*>/i,
    `<meta property="og:type" content="product" />`
  );
  html = replaceOrInsertTag(
    html,
    /<meta\s+property=["']og:url["'][^>]*>/i,
    `<meta property="og:url" content="${urlEsc}" />`
  );
  html = replaceOrInsertTag(
    html,
    /<meta\s+property=["']og:title["'][^>]*>/i,
    `<meta property="og:title" content="${titleEsc}" />`
  );
  html = replaceOrInsertTag(
    html,
    /<meta\s+property=["']og:description["'][^>]*>/i,
    `<meta property="og:description" content="${descEsc}" />`
  );
  html = replaceOrInsertTag(
    html,
    /<meta\s+property=["']og:image["'][^>]*>/i,
    `<meta property="og:image" content="${imgEsc}" />`
  );
  html = replaceOrInsertTag(
    html,
    /<meta\s+property=["']og:image:secure_url["'][^>]*>/i,
    `<meta property="og:image:secure_url" content="${imgEsc}" />`
  );
  html = replaceOrInsertTag(
    html,
    /<meta\s+property=["']og:image:alt["'][^>]*>/i,
    `<meta property="og:image:alt" content="${imgAltEsc}" />`
  );

  if (meta.priceAmount) {
    html = replaceOrInsertTag(
      html,
      /<meta\s+property=["']product:price:amount["'][^>]*>/i,
      `<meta property="product:price:amount" content="${escapeHtmlAttr(meta.priceAmount)}" />`
    );
    html = replaceOrInsertTag(
      html,
      /<meta\s+property=["']product:price:currency["'][^>]*>/i,
      `<meta property="product:price:currency" content="${escapeHtmlAttr(meta.currency)}" />`
    );
  }

  // Twitter / X Cards
  html = replaceOrInsertTag(
    html,
    /<meta\s+name=["']twitter:card["'][^>]*>/i,
    `<meta name="twitter:card" content="summary_large_image" />`
  );
  html = replaceOrInsertTag(
    html,
    /<meta\s+name=["']twitter:title["'][^>]*>/i,
    `<meta name="twitter:title" content="${titleEsc}" />`
  );
  html = replaceOrInsertTag(
    html,
    /<meta\s+name=["']twitter:description["'][^>]*>/i,
    `<meta name="twitter:description" content="${descEsc}" />`
  );
  html = replaceOrInsertTag(
    html,
    /<meta\s+name=["']twitter:image["'][^>]*>/i,
    `<meta name="twitter:image" content="${imgEsc}" />`
  );
  html = replaceOrInsertTag(
    html,
    /<meta\s+name=["']twitter:image:alt["'][^>]*>/i,
    `<meta name="twitter:image:alt" content="${imgAltEsc}" />`
  );

  return html;
}
