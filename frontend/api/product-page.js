import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SITE_ORIGIN,
  buildProductShareMeta,
  injectProductMetaIntoHtml,
} from './_productMetaHelper.js';
import { SEED_PRODUCTS_META } from './_seedProductsMeta.js';

const BACKEND_API_BASE = (
  process.env.VITE_API_BASE_URL ||
  process.env.DOVI_API_BASE_URL ||
  'https://dovi-2-0-backend.onrender.com'
).replace(/\/+$/, '');

const BACKEND_FETCH_TIMEOUT_MS = 5500;

let cachedIndexHtml = null;

function resolveSiteOrigin(req) {
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();

  if (!host || host === 'dovishop.com' || host === 'www.dovishop.com') {
    return DEFAULT_SITE_ORIGIN;
  }

  const proto = String(req?.headers?.['x-forwarded-proto'] || 'https')
    .split(',')[0]
    .trim()
    .toLowerCase();

  if (host.startsWith('localhost') || host.startsWith('127.0.0.1')) {
    return `${proto === 'http' ? 'http' : 'https'}://${host}`;
  }

  return `https://${host}`;
}

async function loadBaseIndexHtml(reqOrigin) {
  if (cachedIndexHtml) return cachedIndexHtml;

  const candidatePaths = [
    path.join(process.cwd(), 'dist', 'index.html'),
    path.join(process.cwd(), 'index.html'),
    path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'dist', 'index.html'),
  ];

  for (const filePath of candidatePaths) {
    try {
      if (fs.existsSync(filePath)) {
        const html = fs.readFileSync(filePath, 'utf8');
        if (html && html.includes('<head')) {
          cachedIndexHtml = html;
          return html;
        }
      }
    } catch {
      // try next path
    }
  }

  // Fallback: fetch static /index.html directly from the same Vercel deployment
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const response = await fetch(`${reqOrigin}/index.html`, {
      headers: { Accept: 'text/html' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (response.ok) {
      const html = await response.text();
      if (html && html.includes('<head')) {
        cachedIndexHtml = html;
        return html;
      }
    }
  } catch {
    // fallback below
  }

  // Minimal safe HTML shell if dist/index.html could not be loaded
  return `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>Dovi — Shop Smart. Feel Good.</title></head><body><div id="root"></div></body></html>`;
}

function findSeedFallbackProduct(idOrSlug) {
  if (!idOrSlug) return null;
  if (SEED_PRODUCTS_META[idOrSlug]) return SEED_PRODUCTS_META[idOrSlug];
  const lower = String(idOrSlug).toLowerCase();
  for (const key of Object.keys(SEED_PRODUCTS_META)) {
    const item = SEED_PRODUCTS_META[key];
    if (item && item.slug && String(item.slug).toLowerCase() === lower) {
      return item;
    }
  }
  return null;
}

async function fetchLiveProduct(productId, fetchImpl = fetch) {
  if (!productId) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BACKEND_FETCH_TIMEOUT_MS);

  try {
    const url = `${BACKEND_API_BASE}/api/v1/products/${encodeURIComponent(productId)}/`;
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'DOVI-OG-Meta-Renderer/1.0',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    if (!data || typeof data !== 'object' || !data.name) {
      return null;
    }

    const status = String(data.status || 'PUBLISHED').toUpperCase();
    if (status === 'DRAFT' || status === 'ARCHIVED' || status === 'DELETED' || status === 'UNPUBLISHED') {
      return null;
    }

    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function renderProductPageHtml(
  { productId, siteOrigin, baseHtml },
  deps = {}
) {
  const fetchImpl = deps.fetchImpl || fetch;
  const htmlTemplate = baseHtml || (await loadBaseIndexHtml(siteOrigin));

  const cleanId = String(productId || '').trim().replace(/^\/+|\/+$/g, '');
  if (!cleanId || cleanId.includes('/') || /\.[a-z0-9]{2,5}$/i.test(cleanId)) {
    return {
      html: htmlTemplate,
      found: false,
      meta: null,
    };
  }

  let product = await fetchLiveProduct(cleanId, fetchImpl);
  let fromFallback = false;

  if (!product) {
    const seedMatch = findSeedFallbackProduct(cleanId);
    if (seedMatch) {
      product = seedMatch;
      fromFallback = true;
    }
  }

  if (!product) {
    return {
      html: htmlTemplate,
      found: false,
      fromFallback: false,
      meta: null,
    };
  }

  const meta = buildProductShareMeta(product, cleanId, siteOrigin);
  const html = injectProductMetaIntoHtml(htmlTemplate, meta);

  return {
    html,
    found: true,
    fromFallback,
    meta,
  };
}

export default async function handler(req, res) {
  try {
    const rawId = Array.isArray(req?.query?.id) ? req.query.id[0] : req?.query?.id;
    let productId = rawId || '';

    if (!productId && req?.url) {
      const parsed = new URL(req.url, DEFAULT_SITE_ORIGIN);
      const match = parsed.pathname.match(/^\/products\/([^/]+)\/?$/);
      if (match && match[1]) {
        productId = decodeURIComponent(match[1]);
      }
    }

    const siteOrigin = resolveSiteOrigin(req);
    const result = await renderProductPageHtml({ productId, siteOrigin });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('X-Robots-Tag', 'index, follow');

    if (result.found && !result.fromFallback) {
      // Cache authoritative live product HTML at the edge for fast crawler hits (WhatsApp, Facebook, X, Telegram)
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=86400');
    } else if (result.found && result.fromFallback) {
      // Short edge TTL when served from cold-start fallback so live backend refreshes quickly
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    }

    return res.status(200).send(result.html);
  } catch {
    const siteOrigin = resolveSiteOrigin(req);
    const fallbackHtml = await loadBaseIndexHtml(siteOrigin);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    return res.status(200).send(fallbackHtml);
  }
}
