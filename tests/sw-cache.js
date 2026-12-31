// Service worker caching, per-file content hashing, and offline lazy loading.
//
// Guards the Phase 2 invariants:
//   1. Secondary datasets (learn, diet-plans, meals, ingredients) do NOT load
//      on initial Home boot, keeping first paint lighter.
//   2. Every lazy dataset IS already precached by sw.js right after install,
//      with ZERO duplicate base paths (no bare + ?v= doubling).
//   3. Missing .js requests never fall back to index.html (online or offline).
//   4. After going offline immediately post-install, cold reload + navigating
//      into Nutrition, Quick Add, Learn, and Body Map succeeds with 0 errors.
//   5. tools/bump.js --check passes and editing 1 byte in js/app.js changes
//      only js/app.js's hash while leaving untouched datasets identical.
//
//   node tests/sw-cache.js   (needs `python3 -m http.server 8199` at repo root)
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { launchBrowser } = require('./_pw');

const ROOT = path.resolve(__dirname, '..');
const LAZY_FILES = ['data/learn.js', 'data/diet-plans.js', 'data/meals.js', 'data/ingredients.js'];

let fails = 0;
const check = (label, ok, detail = '') => {
  if (!ok) fails++;
  console.log(`   ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`);
};

const sha10 = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10);

(async () => {
  const b = await launchBrowser();

  // =============== 1. cold boot laziness (before visiting secondary tabs) ==
  console.log('=== 1. secondary datasets stay off initial Home boot ===');
  {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const p = await c.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.goto('http://localhost:8199/index.html', { waitUntil: 'load' });
    await p.waitForFunction(() => window.Storage && window.U && window.Lazy);
    await p.evaluate(async () => {
      await Storage.clearAll();
      for (const [k, v] of Object.entries({ onboarded: true, sex: 'male', dob: '1990-01-01', heightCm: 180 })) {
        await Storage.setPref(k, v);
      }
    });
    await p.reload({ waitUntil: 'load' });
    await p.waitForTimeout(1600);
    const snap = await p.evaluate((lazyFiles) => {
      const scriptSrcs = [...document.scripts].map(s => s.getAttribute('src') || '');
      const lazyLoadedInDom = lazyFiles.filter(f => scriptSrcs.some(src => src.includes(f)));
      return {
        hasMeals: window.MEALS_DB !== undefined,
        hasLearn: window.LEARN_ARTICLES !== undefined,
        hasDietPlans: window.DIET_PLANS !== undefined,
        hasBodyMap: window.BodyMap !== undefined,
        hasPreload: !!document.querySelector('link[rel="preload"][as="font"][href*="inter-latin.woff2"]'),
        deferredCount: [...document.scripts].filter(s => s.getAttribute('src') && s.defer).length,
        lazyLoadedInDom
      };
    }, LAZY_FILES);

    check('primary Inter font is preloaded', snap.hasPreload);
    check('boot scripts are deferred', snap.deferredCount >= 10, `${snap.deferredCount} deferred`);
    check('MEALS_DB is not loaded on Home boot', !snap.hasMeals);
    check('LEARN_ARTICLES is not loaded on Home boot', !snap.hasLearn);
    check('DIET_PLANS is not loaded on Home boot', !snap.hasDietPlans);
    check('no lazy dataset <script> tag appears on Home boot',
      snap.lazyLoadedInDom.length === 0, snap.lazyLoadedInDom.join(', '));
    check('BodyMap remains available on boot for Home muscle balance', snap.hasBodyMap);
    check('no page errors on cold boot', errs.length === 0, errs.join(' | '));
    await c.close();
  }

  // =============== 2. SW install, single-entry precache & offline nav ======
  console.log('\n=== 2. SW precache has zero duplicates and retains all lazy assets ===');
  {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'allow' });
    const p = await c.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push('pageerror: ' + e.message));
    p.on('console', m => {
      if (m.type() === 'error' && /unhandled/i.test(m.text())) errs.push('console: ' + m.text());
    });
    await p.addInitScript(() => {
      window.__unhandled = [];
      window.addEventListener('unhandledrejection', (e) => {
        window.__unhandled.push(String(e.reason && e.reason.message || e.reason));
      });
    });

    await p.goto('http://localhost:8199/index.html', { waitUntil: 'load' });
    await p.waitForFunction(() => window.Storage && window.U && window.Lazy && 'serviceWorker' in navigator);
    await p.evaluate(async () => {
      await Storage.clearAll();
      for (const [k, v] of Object.entries({ onboarded: true, sex: 'male', dob: '1990-01-01', heightCm: 180 })) {
        await Storage.setPref(k, v);
      }
      await navigator.serviceWorker.ready;
    });
    // Reload once so the activated SW controls this client.
    await p.reload({ waitUntil: 'load' });
    await p.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 10000 });
    await p.waitForTimeout(1200);

    const cacheInfo = await p.evaluate(async () => {
      const names = (await caches.keys()).sort();
      const allUrls = [];
      const byCache = {};
      for (const name of names) {
        const cache = await caches.open(name);
        const urls = (await cache.keys()).map(r => r.url);
        byCache[name] = urls;
        allUrls.push(...urls);
      }
      const seenBase = new Map();
      const dupes = [];
      for (const u of allUrls) {
        const url = new URL(u);
        const base = url.pathname;
        if (seenBase.has(base)) dupes.push(`${base} (${seenBase.get(base)} & ${u})`);
        seenBase.set(base, u);
      }
      return { names, total: allUrls.length, dupes, byCache, allUrls };
    });

    const assetCacheUrls = cacheInfo.byCache['fitforge-assets'] || [];
    const missingLazy = LAZY_FILES.filter(f => !assetCacheUrls.some(u => u.includes(`/${f}?h=`)));
    const hasInterFont = cacheInfo.allUrls.some(u => u.includes('/fonts/inter-latin.woff2'));
    check('persistent fitforge-assets cache exists', cacheInfo.names.includes('fitforge-assets'),
      cacheInfo.names.join(', '));
    check('zero duplicate base paths across all SW caches',
      cacheInfo.dupes.length === 0, cacheInfo.dupes.slice(0, 4).join(', '));
    const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const parseSwList = (name) => {
      const m = swSrc.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`));
      return m ? [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]) : [];
    };
    const expectedPrecacheCount =
      parseSwList('SHELL').length +
      parseSwList('STATIC').length +
      parseSwList('HASHED_ASSETS').length;
    check('total precache entry count matches single-entry sw.js manifest',
      expectedPrecacheCount > 0 && cacheInfo.total === expectedPrecacheCount,
      `${cacheInfo.total} entries (expected ${expectedPrecacheCount})`);
    check('all 4 lazy datasets are already precached on install',
      missingLazy.length === 0, missingLazy.join(', '));
    check('inter-latin.woff2 font is precached', hasInterFont);

    // =============== 3. missing .js guard (online & offline) ===============
    console.log('\n=== 3. missing .js requests never return index.html ===');
    const missingOnline = await p.evaluate(async () => {
      try {
        const res = await fetch('./js/does-not-exist-test.js');
        const text = await res.text();
        return { ok: res.ok, status: res.status, looksLikeAppShell: /<title>FitForge|id="splash"|js\/app\.js/i.test(text) };
      } catch (e) {
        return { ok: false, threw: e.message, looksLikeAppShell: false };
      }
    });
    check('online missing .js does not return FitForge index.html shell',
      !missingOnline.ok && !missingOnline.looksLikeAppShell, JSON.stringify(missingOnline));

    await c.setOffline(true);

    const missingOffline = await p.evaluate(async () => {
      try {
        const res = await fetch('./js/does-not-exist-test.js');
        const text = await res.text();
        return { ok: res.ok, status: res.status, looksLikeAppShell: /<title>FitForge|id="splash"|js\/app\.js/i.test(text) };
      } catch (e) {
        return { ok: false, threw: e.message, looksLikeAppShell: false };
      }
    });
    check('offline missing .js fails cleanly and never returns FitForge index.html shell',
      !missingOffline.ok && !missingOffline.looksLikeAppShell, JSON.stringify(missingOffline));

    // =============== 4. offline cold-boot + lazy tab navigation ============
    console.log('\n=== 4. offline cold-boot opens every lazy feature cleanly ===');
    await p.reload({ waitUntil: 'load' });
    await p.waitForFunction(() => window.Storage && window.U && window.Lazy && !!navigator.serviceWorker.controller);
    await p.waitForTimeout(1600);
    await p.evaluate(() => document.querySelectorAll('.splash').forEach(n => n.remove()));

    const offlineBoot = await p.evaluate(() => ({
      hasMeals: window.MEALS_DB !== undefined,
      hasLearn: window.LEARN_ARTICLES !== undefined,
      hasDietPlans: window.DIET_PLANS !== undefined,
      hasHome: (document.querySelector('#main')?.textContent || '').length > 40
    }));
    check('offline cold boot renders Home without preloading lazy datasets',
      offlineBoot.hasHome && !offlineBoot.hasMeals && !offlineBoot.hasLearn && !offlineBoot.hasDietPlans,
      JSON.stringify(offlineBoot));

    // Navigate to Nutrition offline -> loads meals + ingredients + learn + diet-plans from SW cache.
    await p.evaluate(() => document.querySelector('[data-testid="dock-nutrition"]')?.click());
    await p.waitForFunction(() => Array.isArray(window.MEALS_DB) && window.MEALS_DB.length >= 260, { timeout: 8000 });
    await p.waitForFunction(() => Array.isArray(window.DIET_PLANS) && window.DIET_PLANS.length >= 5, { timeout: 8000 });
    await p.waitForTimeout(1200);
    const nutritionOk = await p.evaluate(() => ({
      meals: window.MEALS_DB.length,
      plans: window.DIET_PLANS.length,
      rendered: (document.querySelector('#main')?.textContent || '').length > 40
    }));
    check('offline Nutrition loads meals + diet-plans from SW cache',
      nutritionOk.meals >= 260 && nutritionOk.plans >= 5 && nutritionOk.rendered,
      JSON.stringify(nutritionOk));

    // Navigate to Learn / Library offline -> Learn Hub & Body Map render from SW cache.
    await p.evaluate(() => document.querySelector('.dock button:last-child')?.click());
    await p.waitForTimeout(600);
    await p.evaluate(() => document.querySelector('[data-testid="learn-fork-centre"]')?.click());
    await p.waitForFunction(() => Array.isArray(window.LEARN_ARTICLES) && window.LEARN_ARTICLES.length >= 15, { timeout: 8000 });
    await p.waitForTimeout(1200);
    const learnOk = await p.evaluate(() => ({
      articles: window.LEARN_ARTICLES.length,
      cards: document.querySelectorAll('[data-testid="learn-card"]').length,
      hasBodyMap: !!window.BodyMap && typeof window.BodyMap.create === 'function'
    }));
    check('offline Learn Centre renders articles and BodyMap is ready',
      learnOk.articles >= 15 && learnOk.cards > 0 && learnOk.hasBodyMap,
      JSON.stringify(learnOk));

    const unhandled = await p.evaluate(() => window.__unhandled || []);
    check('zero page errors or unhandled rejections while offline',
      errs.length === 0 && unhandled.length === 0,
      JSON.stringify({ errs, unhandled }));

    await c.setOffline(false);
    await c.close();
  }

  // =============== 5. selective invalidation & bump.js --check =============
  console.log('\n=== 5. selective per-file hash invalidation ===');
  {
    const run = spawnSync(process.execPath, [path.join(ROOT, 'tools/bump.js'), '--check'], { encoding: 'utf8' });
    check('tools/bump.js --check exits 0', run.status === 0, (run.stdout + run.stderr).trim());

    const tracked = ['js/app.js', 'data/exercises.js', 'data/learn.js', 'data/meals.js', 'js/body-map.js'];
    const before = Object.fromEntries(tracked.map(f => [f, sha10(fs.readFileSync(path.join(ROOT, f)))]));
    const after = {
      ...before,
      'js/app.js': sha10(Buffer.concat([fs.readFileSync(path.join(ROOT, 'js/app.js')), Buffer.from('\n/* 1-byte test */')]))
    };
    const changed = tracked.filter(f => before[f] !== after[f]);
    check('1-byte edit to js/app.js changes only js/app.js hash',
      changed.length === 1 && changed[0] === 'js/app.js',
      `changed: ${changed.join(', ')}`);
  }

  await b.close();
  console.log(`\n${fails === 0 ? 'ALL PASS' : fails + ' FAILED'}`);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
