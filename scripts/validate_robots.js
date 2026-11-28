const fs = require('fs');
const path = require('path');

console.log('================================================================');
console.log('DOVI — ROBOTS.TXT PROTOCOL & CRAWLER ACCESS VALIDATION');
console.log('================================================================\n');

const robotsPath = path.resolve(__dirname, '../frontend/public/robots.txt');
if (!fs.existsSync(robotsPath)) {
  console.error('[FAIL] robots.txt not found at:', robotsPath);
  process.exit(1);
}

const content = fs.readFileSync(robotsPath, 'utf8');
const lines = content.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));

// Parse directives
const userAgentLines = lines.filter(l => l.toLowerCase().startsWith('user-agent:'));
const allowLines = lines.filter(l => l.toLowerCase().startsWith('allow:')).map(l => l.substring(6).trim());
const disallowLines = lines.filter(l => l.toLowerCase().startsWith('disallow:')).map(l => l.substring(9).trim());
const sitemapLines = lines.filter(l => l.toLowerCase().startsWith('sitemap:')).map(l => l.substring(8).trim());

// 1. Verify User-agent structure (Single Wildcard Group)
console.log(`[Check 1] User-agent directives found: ${userAgentLines.length}`);
if (userAgentLines.length !== 1 || !userAgentLines[0].includes('*')) {
  console.error('[FAIL] Expected exactly one unified "User-agent: *" group to prevent Googlebot override bugs.');
  process.exit(1);
}
console.log('[PASS] Unified single "User-agent: *" group verified. No isolated bot overrides exist.');

// 2. Verify Sitemap reference
console.log(`\n[Check 2] Sitemap directive:`);
if (!sitemapLines.includes('https://dovishop.com/sitemap.xml')) {
  console.error('[FAIL] Missing canonical Sitemap reference: https://dovishop.com/sitemap.xml');
  process.exit(1);
}
console.log('[PASS] Canonical Sitemap reference verified: https://dovishop.com/sitemap.xml');

// 3. Test URL Matching Logic according to RFC 9309 (longest-match or most specific rule wins)
function isPathAllowed(testPath) {
  let matchedRule = null;
  let maxMatchLength = -1;

  // Test Allow rules
  for (const rule of allowLines) {
    if (ruleMatches(rule, testPath)) {
      if (rule.length > maxMatchLength) {
        maxMatchLength = rule.length;
        matchedRule = { type: 'ALLOW', rule };
      }
    }
  }

  // Test Disallow rules
  for (const rule of disallowLines) {
    if (ruleMatches(rule, testPath)) {
      // In RFC 9309, if lengths are equal, Allow takes precedence or longest wins
      if (rule.length >= maxMatchLength) {
        maxMatchLength = rule.length;
        matchedRule = { type: 'DISALLOW', rule };
      }
    }
  }

  // Default if no rule matches is Allow
  return matchedRule ? matchedRule.type === 'ALLOW' : true;
}

function ruleMatches(rule, targetPath) {
  let pattern = rule
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&') // escape special regex chars except * and $
    .replace(/\*/g, '.*');
  
  if (!pattern.endsWith('$')) {
    pattern += '.*';
  }
  const regex = new RegExp(`^${pattern}`);
  return regex.test(targetPath);
}

// 4. Test Public URLs (MUST be ALLOWED for Googlebot / all bots)
const publicTestPaths = [
  '/',
  '/products',
  '/products/350a679b-746a-4102-9710-2599dcd3aeb0',
  '/categories/fashion-clothing',
  '/campaigns/christmas',
  '/deals',
  '/save2own',
  '/about',
  '/faq',
  '/contact',
  '/shipping',
  '/returns',
  '/terms',
  '/privacy',
  '/assets/index.js',
  '/assets/index.css',
  '/assets/vendor.js',
  '/logo.jpg',
  '/favicon.ico',
  '/sitemap.xml',
  '/sitemap.xsl',
];

console.log('\n[Check 3] Testing Public URLs (Crawlability):');
let publicFailures = 0;
publicTestPaths.forEach(p => {
  const allowed = isPathAllowed(p);
  if (!allowed) {
    console.error(`  ❌ BLOCKED: ${p}`);
    publicFailures++;
  } else {
    console.log(`  ✓ ALLOWED: ${p}`);
  }
});
if (publicFailures > 0) {
  console.error(`[FAIL] ${publicFailures} public URLs were incorrectly blocked!`);
  process.exit(1);
}
console.log('[PASS] All public pages, categories, products, assets, and sitemaps are 100% crawlable.');

// 5. Test Private & Sensitive URLs (MUST be DISALLOWED for Googlebot / all bots)
const privateTestPaths = [
  '/admin/',
  '/admin/products',
  '/admin/orders',
  '/vendor/',
  '/vendor/dashboard',
  '/dashboard/',
  '/dashboard/profile',
  '/dashboard/orders',
  '/dashboard/wishlist',
  '/dashboard/settings',
  '/save2own/goals/',
  '/save2own/goals/f7a39281',
  '/cart',
  '/checkout',
  '/checkout/session-abc-123',
  '/order/ref-98765',
  '/orders/ref-98765',
  '/payment/success',
  '/payment/failed',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/search',
  '/search?q=perfume',
  '/api/v1/products',
  '/api/v1/auth/login',
];

console.log('\n[Check 4] Testing Private & Sensitive URLs (Exclusion):');
let privateFailures = 0;
privateTestPaths.forEach(p => {
  const allowed = isPathAllowed(p);
  if (allowed) {
    console.error(`  ❌ EXPOSED / ALLOWED: ${p}`);
    privateFailures++;
  } else {
    console.log(`  ✓ BLOCKED: ${p}`);
  }
});
if (privateFailures > 0) {
  console.error(`[FAIL] ${privateFailures} private URLs are accessible to crawlers!`);
  process.exit(1);
}
console.log('[PASS] All private and sensitive URLs are strictly blocked from crawlers.');

console.log('\n================================================================');
console.log('ROBOTS.TXT RFC 9309 AND GOOGLEBOT VALIDATION PASSED 100%!');
console.log('================================================================\n');

