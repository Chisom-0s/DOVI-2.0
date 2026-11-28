const fs = require('fs');
const path = require('path');

const DOMAIN = 'https://dovishop.com';
const TODAY = new Date().toISOString().split('T')[0];

async function fetchAllBackendProducts() {
  let url = 'https://dovi-2-0-backend.onrender.com/api/v1/products/';
  const products = [];
  let page = 1;

  while (url) {
    let success = false;
    let attempts = 0;
    while (!success && attempts < 5) {
      attempts++;
      try {
        console.log(`[Backend] Fetching page ${page}: ${url} (Attempt ${attempts})...`);
        const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const results = data.results || [];
        products.push(...results);
        url = data.next;
        page++;
        success = true;
      } catch (err) {
        console.warn(`[Backend] Page ${page} attempt ${attempts} failed: ${err.message}. Retrying in 1.5s...`);
        await new Promise(r => setTimeout(r, 1500));
      }
    }
    if (!success) {
      console.error(`[Backend] Failed to fetch page ${page} after 5 attempts.`);
      break;
    }
  }

  console.log(`[Backend] Successfully retrieved ${products.length} products directly from Render backend.`);
  return products;
}

function getLocalCatalogProducts() {
  const catalogPath = path.resolve(__dirname, '../backend/products_catalog.json');
  if (fs.existsSync(catalogPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
      console.log(`[Local] Found ${data.length} products in local products_catalog.json.`);
      return data;
    } catch (e) {
      console.warn('[Local] Could not parse local catalog:', e.message);
    }
  }
  return [];
}

async function generateSitemap() {
  console.log('=== DOVI OFFICIAL XML SITEMAP GENERATION ===');

  // 1. Gather all products from both Backend API and Local Catalogue
  const backendProducts = await fetchAllBackendProducts();
  const localProducts = getLocalCatalogProducts();

  // Merge unique published products
  const productMap = new Map();

  // Add backend products first
  backendProducts.forEach(p => {
    if (p.is_published !== false && p.status !== 'ARCHIVED' && p.status !== 'DRAFT') {
      const lastmod = p.updated_at ? p.updated_at.split('T')[0] : (p.created_at ? p.created_at.split('T')[0] : TODAY);
      productMap.set(p.id, {
        id: p.id,
        name: p.name || p.title,
        lastmod: lastmod,
      });
    }
  });

  // Add any local products that might not be in the current backend query
  localProducts.forEach(p => {
    if (p.is_published !== false && p.status !== 'ARCHIVED' && p.status !== 'DRAFT') {
      if (!productMap.has(p.id)) {
        const lastmod = p.updated_at ? p.updated_at.split('T')[0] : (p.created_at ? p.created_at.split('T')[0] : TODAY);
        productMap.set(p.id, {
          id: p.id,
          name: p.name || p.title,
          lastmod: lastmod,
        });
      }
    }
  });

  const finalProducts = Array.from(productMap.values());
  console.log(`Total authoritative published products to index: ${finalProducts.length}`);

  // 2. Define Core Public Pages
  const corePages = [
    { loc: `${DOMAIN}/`, changefreq: 'daily', priority: '1.0', lastmod: TODAY, comment: 'Home Page' },
    { loc: `${DOMAIN}/products`, changefreq: 'daily', priority: '0.9', lastmod: TODAY, comment: 'Marketplace All Products' },
    { loc: `${DOMAIN}/deals`, changefreq: 'daily', priority: '0.85', lastmod: TODAY, comment: 'Deals & Discounts' },
    { loc: `${DOMAIN}/save2own`, changefreq: 'weekly', priority: '0.85', lastmod: TODAY, comment: 'Save2Own Program' },
  ];

  // 3. Define Promotional Campaign Pages
  const campaignPages = [
    { loc: `${DOMAIN}/campaigns/christmas`, changefreq: 'daily', priority: '0.85', lastmod: TODAY, comment: 'Christmas Deals Campaign' },
    { loc: `${DOMAIN}/campaigns/limited-deals`, changefreq: 'daily', priority: '0.85', lastmod: TODAY, comment: 'Limited-Time Deals Campaign' },
    { loc: `${DOMAIN}/campaigns/rewards`, changefreq: 'daily', priority: '0.85', lastmod: TODAY, comment: 'Free Gifts & Rewards Campaign' },
    { loc: `${DOMAIN}/campaigns/black-friday`, changefreq: 'daily', priority: '0.85', lastmod: TODAY, comment: 'Black Friday Mega Deals Campaign' },
    { loc: `${DOMAIN}/campaigns/launch`, changefreq: 'daily', priority: '0.85', lastmod: TODAY, comment: 'Launch Campaign' },
  ];

  // 4. Define Category Pages (canonical slugs)
  const categorySlugs = [
    'fashion-clothing',
    'shoes-footwear',
    'beauty-personal-care',
    'phones-electronics',
    'home-kitchen',
    'furniture-home-decor',
    'watches-accessories',
    'sports-fitness',
    'automotive-motor-accessories',
    'books-stationery',
    'baby-kids',
    'travel-bags',
  ];
  const categoryPages = categorySlugs.map(slug => ({
    loc: `${DOMAIN}/categories/${slug}`,
    changefreq: 'daily',
    priority: '0.8',
    lastmod: TODAY,
  }));

  // 5. Define Policy & Information Pages
  const infoPages = [
    { loc: `${DOMAIN}/about`, changefreq: 'monthly', priority: '0.7', lastmod: TODAY },
    { loc: `${DOMAIN}/faq`, changefreq: 'weekly', priority: '0.8', lastmod: TODAY },
    { loc: `${DOMAIN}/contact`, changefreq: 'monthly', priority: '0.7', lastmod: TODAY },
    { loc: `${DOMAIN}/shipping`, changefreq: 'monthly', priority: '0.7', lastmod: TODAY },
    { loc: `${DOMAIN}/returns`, changefreq: 'monthly', priority: '0.7', lastmod: TODAY },
    { loc: `${DOMAIN}/terms`, changefreq: 'monthly', priority: '0.6', lastmod: TODAY },
    { loc: `${DOMAIN}/privacy`, changefreq: 'monthly', priority: '0.6', lastmod: TODAY },
  ];

  // 6. Build Individual Product Pages
  const productPages = finalProducts.map(p => ({
    loc: `${DOMAIN}/products/${p.id}`,
    changefreq: 'weekly',
    priority: '0.8',
    lastmod: p.lastmod || TODAY,
  }));

  // 7. Compose XML Output
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<?xml-stylesheet type="text/xsl" href="/sitemap.xsl"?>\n';
  xml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';

  xml += '  <!-- Core Marketplace Pages -->\n';
  corePages.forEach(p => {
    xml += '  <url>\n';
    xml += `    <loc>${p.loc}</loc>\n`;
    xml += `    <lastmod>${p.lastmod}</lastmod>\n`;
    xml += `    <changefreq>${p.changefreq}</changefreq>\n`;
    xml += `    <priority>${p.priority}</priority>\n`;
    xml += '  </url>\n';
  });

  xml += '\n  <!-- Promotional Campaign Collections -->\n';
  campaignPages.forEach(p => {
    xml += '  <url>\n';
    xml += `    <loc>${p.loc}</loc>\n`;
    xml += `    <lastmod>${p.lastmod}</lastmod>\n`;
    xml += `    <changefreq>${p.changefreq}</changefreq>\n`;
    xml += `    <priority>${p.priority}</priority>\n`;
    xml += '  </url>\n';
  });

  xml += '\n  <!-- Storefront Category Pages -->\n';
  categoryPages.forEach(p => {
    xml += '  <url>\n';
    xml += `    <loc>${p.loc}</loc>\n`;
    xml += `    <lastmod>${p.lastmod}</lastmod>\n`;
    xml += `    <changefreq>${p.changefreq}</changefreq>\n`;
    xml += `    <priority>${p.priority}</priority>\n`;
    xml += '  </url>\n';
  });

  xml += '\n  <!-- Public Policy & Information Pages -->\n';
  infoPages.forEach(p => {
    xml += '  <url>\n';
    xml += `    <loc>${p.loc}</loc>\n`;
    xml += `    <lastmod>${p.lastmod}</lastmod>\n`;
    xml += `    <changefreq>${p.changefreq}</changefreq>\n`;
    xml += `    <priority>${p.priority}</priority>\n`;
    xml += '  </url>\n';
  });

  xml += `\n  <!-- Individual Verified Product Pages (${productPages.length} items) -->\n`;
  productPages.forEach(p => {
    xml += '  <url>\n';
    xml += `    <loc>${p.loc}</loc>\n`;
    xml += `    <lastmod>${p.lastmod}</lastmod>\n`;
    xml += `    <changefreq>${p.changefreq}</changefreq>\n`;
    xml += `    <priority>${p.priority}</priority>\n`;
    xml += '  </url>\n';
  });

  xml += '</urlset>\n';

  const totalUrls = corePages.length + campaignPages.length + categoryPages.length + infoPages.length + productPages.length;
  console.log(`Generated Sitemap with ${totalUrls} total URLs.`);

  // Write to frontend/public/sitemap.xml and frontend/dist/sitemap.xml
  const publicPath = path.resolve(__dirname, '../frontend/public/sitemap.xml');
  const distPath = path.resolve(__dirname, '../frontend/dist/sitemap.xml');

  fs.writeFileSync(publicPath, xml, 'utf8');
  console.log(`[Success] Written to ${publicPath}`);

  if (fs.existsSync(path.dirname(distPath))) {
    fs.writeFileSync(distPath, xml, 'utf8');
    console.log(`[Success] Written to ${distPath}`);
  }

  return { totalUrls, productCount: productPages.length };
}

generateSitemap().catch(err => {
  console.error('Fatal error during sitemap generation:', err);
  process.exit(1);
});

