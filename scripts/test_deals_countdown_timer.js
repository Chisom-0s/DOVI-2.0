/**
 * DOVI 2.0 — Deals & Discounts 4-Unit Real-Time Countdown Timer Verification
 *
 * Verifies:
 *  1. "Ends in" text is completely removed from countdown display.
 *  2. Countdown displays all four compact units: DAYS, HRS, MINS, SECS
 *     (e.g. "05 DAYS : 12 HRS : 34 MINS : 56 SECS").
 *  3. Seconds visibly decrease every second in real time without page refresh.
 *  4. Refreshing / re-computing against stored expiration timestamp never resets the timer.
 *  5. Reaching zero automatically marks the deal expired, removes it from active discounts,
 *     and never displays negative numbers.
 *  6. Single horizontal line compact layout renders cleanly on desktop & mobile without crowding cards.
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ts = require('../frontend/node_modules/typescript');

const ROOT = path.resolve(__dirname, '..');

function loadTsModule(relPath, mockOverrides = {}) {
  const absPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(absPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: absPath,
  }).outputText;

  const moduleObj = { exports: {} };
  const customRequire = (spec) => {
    if (Object.prototype.hasOwnProperty.call(mockOverrides, spec)) {
      return mockOverrides[spec];
    }
    return require(spec);
  };
  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled);
  fn(moduleObj.exports, customRequire, moduleObj, absPath, path.dirname(absPath));
  return moduleObj.exports;
}

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL: ${name}`);
    console.error(`        ${err.message}`);
  }
}

async function run() {
  console.log('\n=== DOVI 2.0 — Deals & Discounts Countdown Timer Verification ===');

  const countdownMod = loadTsModule('frontend/src/utils/dealsCountdown.ts');
  const { getDealsCountdownState, DEALS_CAMPAIGN_END_ISO } = countdownMod;

  await test('1. Formats all 4 compact units (DAYS : HRS : MINS : SECS) with NO "Ends in" text', () => {
    const endIso = '2027-01-01T23:59:59+01:00';
    // Exactly 5 days, 12 hours, 34 minutes, 56 seconds before endIso
    const endMs = new Date(endIso).getTime();
    const offsetMs = (((5 * 24 + 12) * 60 + 34) * 60 + 56) * 1000;
    const state = getDealsCountdownState(endIso, new Date(endMs - offsetMs));

    assert.strictEqual(state.formatted, '05 DAYS : 12 HRS : 34 MINS : 56 SECS');
    assert.strictEqual(state.badgeText, '05 DAYS : 12 HRS : 34 MINS : 56 SECS');
    assert(!state.formatted.toLowerCase().includes('ends in'), 'Must NOT contain "Ends in"');
    assert(!state.badgeText.toLowerCase().includes('ends in'), 'badgeText must NOT contain "Ends in"');
    assert.deepStrictEqual(state.units, [
      { value: '05', label: 'DAYS' },
      { value: '12', label: 'HRS' },
      { value: '34', label: 'MINS' },
      { value: '56', label: 'SECS' },
    ]);
  });

  await test('2. Seconds visibly decrease every 1 second in real time and roll over MINS/HRS/DAYS accurately', () => {
    const endIso = '2026-12-20T00:00:00+01:00';
    const t0 = new Date('2026-12-19T23:59:02+01:00'); // 00d 00h 00m 58s
    const t1 = new Date(t0.getTime() + 1000);         // 00d 00h 00m 57s
    const t2 = new Date(t0.getTime() + 2000);         // 00d 00h 00m 56s

    const s0 = getDealsCountdownState(endIso, t0);
    const s1 = getDealsCountdownState(endIso, t1);
    const s2 = getDealsCountdownState(endIso, t2);

    assert.strictEqual(s0.formatted, '00 DAYS : 00 HRS : 00 MINS : 58 SECS');
    assert.strictEqual(s1.formatted, '00 DAYS : 00 HRS : 00 MINS : 57 SECS');
    assert.strictEqual(s2.formatted, '00 DAYS : 00 HRS : 00 MINS : 56 SECS');
    assert.strictEqual(s0.seconds - s1.seconds, 1);
    assert.strictEqual(s1.seconds - s2.seconds, 1);
  });

  await test('3. Real-time wall-clock tick advances over 1.2s without resetting on reload/re-evaluation', async () => {
    const futureEnd = new Date(Date.now() + 3 * 86400000 + 5000).toISOString();
    const first = getDealsCountdownState(futureEnd, new Date());
    await new Promise((r) => setTimeout(r, 1150));
    const second = getDealsCountdownState(futureEnd, new Date());
    assert(second.remainingMs < first.remainingMs, 'Remaining time must strictly decrease across wall-clock seconds');
    assert(second.paddedSeconds !== first.paddedSeconds, 'Displayed SECS must visibly change after 1 second');
  });

  await test('4. Reaching zero marks deal expired, prevents negative values, and deactivates discount', () => {
    const endIso = DEALS_CAMPAIGN_END_ISO;
    const endMs = new Date(endIso).getTime();

    const oneSecLeft = getDealsCountdownState(endIso, new Date(endMs - 1000));
    assert.strictEqual(oneSecLeft.isExpired, false);
    assert.strictEqual(oneSecLeft.formatted, '00 DAYS : 00 HRS : 00 MINS : 01 SECS');

    const atZero = getDealsCountdownState(endIso, new Date(endMs));
    const afterExpiry = getDealsCountdownState(endIso, new Date(endMs + 3600 * 1000));

    for (const exp of [atZero, afterExpiry]) {
      assert.strictEqual(exp.isExpired, true);
      assert.strictEqual(exp.remainingMs, 0);
      assert.strictEqual(exp.days, 0);
      assert.strictEqual(exp.hours, 0);
      assert.strictEqual(exp.minutes, 0);
      assert.strictEqual(exp.seconds, 0);
      assert.strictEqual(exp.formatted, 'Offer Ended');
      assert(!exp.formatted.includes('-'), 'Countdown must never show negative numbers');
    }

    // Verify homepagePlacementService.isDiscountActiveNow deactivates deal at/after expiration
    const placementMod = loadTsModule('frontend/src/services/homepagePlacementService.ts', {
      '@/api/client': { __esModule: true, default: { get: async () => ({ data: {} }) } },
      '@/utils/dealsCountdown': countdownMod,
    });
    const discountCfg = {
      discount_price: 15000,
      original_price: 20000,
      start_time: '2026-01-01T00:00:00Z',
      end_time: endIso,
      is_active: true,
    };
    assert.strictEqual(placementMod.isDiscountActiveNow(discountCfg, new Date(endMs - 1000)), true);
    assert.strictEqual(placementMod.isDiscountActiveNow(discountCfg, new Date(endMs + 1000)), false);
  });

  await test('5. ProductCard, DealsAndDiscountsSection, and shared 1-second clock adhere to compact 1-line 4-unit design without "Ends in"', () => {
    const cardSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/components/product/ProductCard.tsx'), 'utf8');
    const secSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/components/home/DealsAndDiscountsSection.tsx'), 'utf8');
    const clockSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/utils/clock.ts'), 'utf8');

    assert(!cardSrc.includes('Ends in'), 'ProductCard must not display "Ends in"');
    assert(!secSrc.includes('Ends in'), 'DealsAndDiscountsSection must not display "Ends in"');
    assert(cardSrc.includes('countdownState.units.map'), 'ProductCard renders all 4 compact units');
    assert(cardSrc.includes("flexWrap: 'nowrap'"), 'ProductCard keeps all 4 units on one horizontal line');
    assert(cardSrc.includes("fontVariantNumeric: 'tabular-nums'"), 'ProductCard prevents digit jitter on 1-second ticks');
    assert(secSrc.includes('campaignCountdown.formatted'), 'Section header renders 4-unit formatted countdown');
    assert(secSrc.includes('isDiscountActiveNow(discountConfig, now)'), 'Section filters out expired deals dynamically');
    assert(clockSrc.includes('setInterval(tick, 1000)'), 'Shared clock ticks every 1000ms');
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
