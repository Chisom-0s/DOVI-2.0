const fs = require('fs');
const path = require('path');

console.log('================================================================');
console.log('DOVI — OFFICIAL XML SITEMAP PROTOCOL & SEO VALIDATION');
console.log('================================================================\n');

const sitemapPath = path.resolve(__dirname, '../frontend/public/sitemap.xml');
const xslPath = path.resolve(__dirname, '../frontend/public/sitemap.xsl');
const robotsPath = path.resolve(__dirname, '../frontend/public/robots.txt');

// 1. Check file existence
if (!fs.existsSync(sitemapPath)) {
  console.error('[FAIL] sitemap.xml does not exist at:', sitemapPath);
  process.exit(1);
}
console.log('[PASS] sitemap.xml exists at frontend/public/sitemap.xml');

if (!fs.existsSync(xslPath)) {
  console.error('[FAIL] sitemap.xsl does not exist at:', xslPath);
  process.exit(1);
}
console.log('[PASS] sitemap.xsl exists at frontend/public/sitemap.xsl');

// 2. Validate XML parsing
const xmlContent = fs.readFileSync(sitemapPath, 'utf8');

// Basic XML structure checks
if (!xmlContent.startsWith('<?xml version="1.0" encoding="UTF-8"?>')) {
  console.error('[FAIL] Missing or invalid XML declaration at start of sitemap.xml');
  process.exit(1);
}
console.log('[PASS] XML declaration <?xml version="1.0" encoding="UTF-8"?> verified.');

if (!xmlContent.includes('<?xml-stylesheet type="text/xsl" href="/sitemap.xsl"?>')) {
  console.error('[FAIL] Missing XML stylesheet declaration');
  process.exit(1);
}
console.log('[PASS] XML stylesheet <?xml-stylesheet type="text/xsl" href="/sitemap.xsl"?> verified.');

if (!xmlContent.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')) {
  console.error('[FAIL] Missing standard sitemaps.org xmlns namespace');
  process.exit(1);
}
console.log('[PASS] Official Sitemaps XML 0.9 namespace verified.');

// 3. Extract and validate all URLs
const urlBlockRegex = /<url>([\s\S]*?)<\/url>/g;
const urls = [];
let match;
while ((match = urlBlockRegex.exec(xmlContent)) !== null) {
  const block = match[1];
  const locMatch = /<loc>(.*?)<\/loc>/.exec(block);
  const lastmodMatch = /<lastmod>(.*?)<\/lastmod>/.exec(block);
  const changefreqMatch = /<changefreq>(.*?)<\/changefreq>/.exec(block);
  const priorityMatch = /<priority>(.*?)<\/priority>/.exec(block);

  urls.push({
    loc: locMatch ? locMatch[1].trim() : null,
    lastmod: lastmodMatch ? lastmodMatch[1].trim() : null,
    changefreq: changefreqMatch ? changefreqMatch[1].trim() : null,
    priority: priorityMatch ? priorityMatch[1].trim() : null,
  });
}

console.log(`\nFound ${urls.length} <url> records in sitemap.`);
if (urls.length < 50) {
  console.error(`[FAIL] Expected at least 50 URLs in sitemap, found only ${urls.length}`);
  process.exit(1);
}
console.log(`[PASS] URL volume check passed (${urls.length} URLs).`);

// 4. Validate canonical domain and protocol
const invalidLocs = urls.filter(u => !u.loc || !u.loc.startsWith('https://dovishop.com/'));
if (invalidLocs.length > 0) {
  console.error('[FAIL] Found non-canonical URLs in sitemap:', invalidLocs);
  process.exit(1);
}
console.log('[PASS] All URLs strictly use the canonical HTTPS domain: https://dovishop.com');

// 5. Check for duplicates
const locSet = new Set();
const duplicateLocs = [];
urls.forEach(u => {
  if (locSet.has(u.loc)) duplicateLocs.push(u.loc);
  locSet.add(u.loc);
});
if (duplicateLocs.length > 0) {
  console.error('[FAIL] Found duplicate URLs:', duplicateLocs);
  process.exit(1);
}
console.log('[PASS] ZERO duplicate URLs found across the entire sitemap.');

// 6. Check priority and changefreq values
const validFreqs = new Set(['always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never']);
urls.forEach(u => {
  if (!validFreqs.has(u.changefreq)) {
    console.error(`[FAIL] Invalid changefreq "${u.changefreq}" on ${u.loc}`);
    process.exit(1);
  }
  const prioNum = parseFloat(u.priority);
  if (isNaN(prioNum) || prioNum < 0.0 || prioNum > 1.0) {
    console.error(`[FAIL] Invalid priority "${u.priority}" on ${u.loc}`);
    process.exit(1);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(u.lastmod)) {
    console.error(`[FAIL] Invalid lastmod format "${u.lastmod}" on ${u.loc}`);
    process.exit(1);
  }
});
console.log('[PASS] All priority, changefreq, and lastmod values strictly conform to W3C / Sitemaps XML specs.');

// 7. Verify exclusion of private, checkout, and admin routes
const forbiddenPatterns = [
  /\/admin/i,
  /\/api/i,
  /\/login/i,
  /\/register/i,
  /\/forgot-password/i,
  /\/reset-password/i,
  /\/verify-email/i,
  /\/cart/i,
  /\/checkout/i,
  /\/orders/i,
  /\/payment/i,
  /\/dashboard/i,
  /\/vendor/i,
  /\/search/i,
  /\/save2own\/goals/i,
];

let forbiddenFound = 0;
urls.forEach(u => {
  forbiddenPatterns.forEach(pattern => {
    if (pattern.test(u.loc)) {
      console.error(`[FAIL] Prohibited private/checkout URL found in sitemap: ${u.loc}`);
      forbiddenFound++;
    }
  });
});
if (forbiddenFound > 0) {
  process.exit(1);
}
console.log('[PASS] Private pages, admin dashboards, login pages, and checkout routes are completely excluded.');

// 8. Breakdown by page classification
const productUrls = urls.filter(u => u.loc.startsWith('https://dovishop.com/products/'));
const categoryUrls = urls.filter(u => u.loc.startsWith('https://dovishop.com/categories/'));
const campaignUrls = urls.filter(u => u.loc.startsWith('https://dovishop.com/campaigns/'));
const coreUrls = urls.filter(u => !u.loc.startsWith('https://dovishop.com/products/') && !u.loc.startsWith('https://dovishop.com/categories/') && !u.loc.startsWith('https://dovishop.com/campaigns/'));

console.log('\nSitemap Classification Breakdown:');
console.log(`  - Core Marketplace & Information URLs: ${coreUrls.length}`);
console.log(`  - Category URLs: ${categoryUrls.length}`);
console.log(`  - Promotional Campaign URLs: ${campaignUrls.length}`);
console.log(`  - Individual Product URLs: ${productUrls.length}`);
console.log(`  - TOTAL URLs: ${urls.length}`);

// 9. Check robots.txt sitemap reference
const robotsContent = fs.readFileSync(robotsPath, 'utf8');
if (!robotsContent.includes('Sitemap: https://dovishop.com/sitemap.xml')) {
  console.error('[FAIL] robots.txt does not reference Sitemap: https://dovishop.com/sitemap.xml');
  process.exit(1);
}
console.log('\n[PASS] robots.txt contains canonical Sitemap directive: Sitemap: https://dovishop.com/sitemap.xml');

console.log('\n================================================================');
console.log('ALL XML SITEMAP PROTOCOL AND SEO VALIDATIONS PASSED 100%!');
console.log('================================================================\n');

