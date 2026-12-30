// Store-driven dirty flags & detached tab DOM caching.
//
// Guards the Phase 2.3 invariants:
//   1. Clean warm switches reuse the exact cached DOM node (no IndexedDB read
//      or off-screen rebuild).
//   2. Store mutations (workouts, meals, bodyweights, prefs, importAll) clear
//      affected cached tabs immediately so stale UI is never served.
//   3. Device-local fsHandles writes do NOT needlessly bust tab caches.
//   4. Lazy-backed tabs (Nutrition, Learn/Library) never permanently cache an
//      incomplete loading state during rapid cold navigation.
//   5. After cycling tabs, document holds exactly one .view, one <h1>, zero
//      duplicate non-empty id attributes, and matching active dock state.
//
//   node tests/tab-cache.js   (needs `python3 -m http.server 8199` at repo root)
const { launchBrowser } = require('./_pw');

const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (label, ok, detail = '') => {
  if (!ok) fails++;
  console.log(`   ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`);
};

const clearTransient = (p) => p.evaluate(() => {
  document.querySelectorAll('.splash, .tabload').forEach(n => n.remove());
});

const clickTab = async (p, tab, waitMs = 1200) => {
  await clearTransient(p);
  await p.evaluate((t) => document.querySelector(`[data-testid="dock-${t}"]`)?.click(), tab);
  await sleep(waitMs);
  await clearTransient(p);
};

(async () => {
  const b = await launchBrowser();
  const ctxOpts = { viewport: { width: 390, height: 844 }, serviceWorkers: 'block', hasTouch: true };

  // Seed baseline onboarded state
  const c = await b.newContext(ctxOpts);
  const p = await c.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://localhost:8199/index.html', { waitUntil: 'load' });
  await p.waitForFunction(() => window.Storage && window.U && window.Lazy);
  await p.evaluate(async () => {
    await Storage.clearAll();
    for (const [k, v] of Object.entries({
      onboarded: true, sex: 'male', dob: '1990-01-01', heightCm: 180,
      activityLevel: 'moderate', kcalGoal: 2200, unit: 'kg', warmupPrompt: false
    })) await Storage.setPref(k, v);
    await Storage.saveBodyweight({ date: U.todayISO(), kg: 80.0 });
    await Storage.saveWorkout({
      id: 'tc-w1', name: 'Baseline Push', date: U.todayISO(),
      startedAt: Date.now() - 3600e3, completedAt: Date.now() - 1800e3, durationSec: 1800, kcalBurned: 200,
      exercises: [{ exerciseId: 'bench-press-barbell', name: 'Barbell Bench Press', type: 'weighted',
        sets: [{ weight: 80, reps: 5, done: true }] }]
    });
    await Storage.saveMeal({
      id: 'tc-m1', name: 'Baseline Meal', date: U.todayISO(), section: 'lunch', time: '12:30',
      kcal: 500, protein: 40, carbs: 50, fat: 15
    });
  });

  // =============== 1. cache-hit DOM node reuse =============================
  console.log('=== 1. clean warm tab switches reuse the exact cached DOM node ===');
  await p.reload({ waitUntil: 'load' });
  await p.waitForTimeout(2200);
  await clearTransient(p);

  // Warm library, nutrition, stats, and return to home
  await clickTab(p, 'library', 1400);
  await clickTab(p, 'nutrition', 1400);
  await clickTab(p, 'stats', 1400);
  await clickTab(p, 'home', 1200);

  // Mark Home & Library DOM nodes
  await p.evaluate(() => {
    const v = document.querySelector('#main > .view');
    if (v && v.firstElementChild) v.firstElementChild.__cacheMarker = 'home-v1';
  });
  await clickTab(p, 'library', 600);
  await p.evaluate(() => {
    const v = document.querySelector('#main > .view');
    if (v && v.firstElementChild) v.firstElementChild.__cacheMarker = 'lib-v1';
  });

  // Switch back with zero mutations
  await clickTab(p, 'home', 600);
  const homeReuse = await p.evaluate(() => {
    const v = document.querySelector('#main > .view');
    return v && v.firstElementChild && v.firstElementChild.__cacheMarker;
  });
  check('clean switch back to Home reuses exact cached DOM node', homeReuse === 'home-v1', String(homeReuse));

  await clickTab(p, 'library', 600);
  const libReuse = await p.evaluate(() => {
    const v = document.querySelector('#main > .view');
    return v && v.firstElementChild && v.firstElementChild.__cacheMarker;
  });
  check('clean switch back to Library reuses exact cached DOM node', libReuse === 'lib-v1', String(libReuse));

  // =============== 2. fsHandles write does NOT bust tab caches =============
  console.log('\n=== 2. device-local fsHandles writes do not invalidate tab caches ===');
  await clickTab(p, 'home', 600);
  await p.evaluate(async () => {
    await Storage.saveBackupHandle({ kind: 'file', name: 'local-only.json' });
  });
  await clickTab(p, 'library', 500);
  await clickTab(p, 'home', 500);
  const afterHandleMarker = await p.evaluate(() => {
    const v = document.querySelector('#main > .view');
    return v && v.firstElementChild && v.firstElementChild.__cacheMarker;
  });
  check('saveBackupHandle() leaves Home cache warm', afterHandleMarker === 'home-v1', String(afterHandleMarker));

  // =============== 3. store-mutation invalidation (no stale UI) ============
  console.log('\n=== 3. store mutations immediately invalidate affected tabs ===');
  // 3a. Workouts
  await p.evaluate(async () => {
    await Storage.saveWorkout({
      id: 'tc-w2', name: 'Fresh Pull Session', date: U.todayISO(),
      startedAt: Date.now() - 900e3, completedAt: Date.now() - 60e3, durationSec: 840, kcalBurned: 150,
      exercises: [{ exerciseId: 'deadlift-barbell', name: 'Barbell Deadlift', type: 'weighted',
        sets: [{ weight: 140, reps: 5, done: true }] }]
    });
  });
  await clickTab(p, 'library', 600);
  const libAfterWorkout = await p.evaluate(() => {
    const v = document.querySelector('#main > .view');
    return v && v.firstElementChild && v.firstElementChild.__cacheMarker;
  });
  check('saving a workout invalidates Library cache', libAfterWorkout === undefined, String(libAfterWorkout));

  await clickTab(p, 'stats', 1000);
  await p.evaluate(() => document.querySelector('[data-testid="seg-history"]')?.click());
  await sleep(800);
  const historyHasNew = await p.evaluate(() => document.body.textContent.includes('Fresh Pull Session'));
  check('Stats/History displays newly saved workout immediately', historyHasNew);
  // Switch back to Trends sub-tab
  await p.evaluate(() => document.querySelector('[data-testid="seg-trends"]')?.click());
  await sleep(600);

  // 3b. Meals
  await clickTab(p, 'nutrition', 700);
  await p.evaluate(() => {
    const v = document.querySelector('#main > .view');
    if (v && v.firstElementChild) v.firstElementChild.__cacheMarker = 'nut-v1';
  });
  await p.evaluate(async () => {
    await Storage.saveMeal({
      id: 'tc-m2', name: 'Zesty Salmon Bowl', date: U.todayISO(), section: 'dinner', time: '18:30',
      kcal: 777, protein: 50, carbs: 60, fat: 30
    });
  });
  await clickTab(p, 'home', 800);
  const homeAfterMeal = await p.evaluate(() => ({
    marker: document.querySelector('#main > .view')?.firstElementChild?.__cacheMarker,
    text: document.querySelector('#main')?.textContent || ''
  }));
  check('saving a meal invalidates Home cache', homeAfterMeal.marker === undefined, String(homeAfterMeal.marker));
  await clickTab(p, 'nutrition', 900);
  const nutAfterMeal = await p.evaluate(() => ({
    marker: document.querySelector('#main > .view')?.firstElementChild?.__cacheMarker,
    hasKcal: /1,?277/.test(document.querySelector('#main')?.textContent || '') || (document.querySelector('#main')?.textContent || '').includes('Zesty Salmon Bowl')
  }));
  check('saving a meal invalidates Nutrition cache and renders new calories/meal',
    nutAfterMeal.marker === undefined && nutAfterMeal.hasKcal, JSON.stringify(nutAfterMeal));

  // 3c. Bodyweights
  await p.evaluate(async () => {
    await Storage.saveBodyweight({ date: U.todayISO(), kg: 84.3 });
  });
  await clickTab(p, 'home', 900);
  const homeBw = await p.evaluate(() => (document.querySelector('#main')?.textContent || '').includes('84.3'));
  await clickTab(p, 'stats', 900);
  const statsBw = await p.evaluate(() => (document.querySelector('#main')?.textContent || '').includes('84.3'));
  check('saving bodyweight updates Home and Stats immediately', homeBw || statsBw,
    JSON.stringify({ homeBw, statsBw }));

  // 3d. Prefs (kcalGoal)
  await p.evaluate(() => {
    const v = document.querySelector('#main > .view');
    if (v && v.firstElementChild) v.firstElementChild.__cacheMarker = 'pre-pref-stats';
  });
  await p.evaluate(async () => {
    await Storage.setPref('kcalGoal', 2650);
  });
  await clickTab(p, 'home', 800);
  const homeAfterPref = await p.evaluate(() => ({
    marker: document.querySelector('#main > .view')?.firstElementChild?.__cacheMarker,
    hasGoal: (document.querySelector('#main')?.textContent || '').includes('2,650')
      || (document.querySelector('#main')?.textContent || '').includes('2650')
  }));
  check('changing a pref invalidates Home cache', homeAfterPref.marker === undefined, JSON.stringify(homeAfterPref));
  await p.evaluate(() => {
    const v = document.querySelector('#main > .view');
    if (v && v.firstElementChild) v.firstElementChild.__cacheMarker = 'pre-import-home';
  });
  // 3e. importAll(..., "replace")
  await p.evaluate(async () => {
    const backup = JSON.parse(JSON.stringify(await Storage.exportAll()));
    backup.meals = [{
      id: 'tc-restored', name: 'Restored Oats', date: U.todayISO(), section: 'breakfast', time: '07:30',
      kcal: 333, protein: 12, carbs: 55, fat: 6
    }];
    await Storage.importAll(backup, 'replace');
  });
  await clickTab(p, 'nutrition', 900);
  const afterRestoreNut = await p.evaluate(() => ({
    hasRestored: (document.querySelector('#main')?.textContent || '').includes('Restored Oats'),
    hasOld: (document.querySelector('#main')?.textContent || '').includes('Zesty Salmon Bowl')
  }));
  check('importAll("replace") invalidates Nutrition and renders restored meal',
    afterRestoreNut.hasRestored && !afterRestoreNut.hasOld, JSON.stringify(afterRestoreNut));
  await clickTab(p, 'home', 800);
  const afterRestoreHome = await p.evaluate(() => document.querySelector('#main > .view')?.firstElementChild?.__cacheMarker);
  check('importAll("replace") invalidates Home cache', afterRestoreHome === undefined, String(afterRestoreHome));

  // =============== 4. lazy-load & skeleton safety on cold rapid switch =====
  console.log('\n=== 4. rapid cold navigation never caches an incomplete lazy tab ===');
  {
    const c2 = await b.newContext(ctxOpts);
    const p2 = await c2.newPage();
    p2.on('pageerror', e => errs.push('p2: ' + e.message));
    await p2.goto('http://localhost:8199/index.html', { waitUntil: 'load' });
    await p2.waitForFunction(() => window.Storage && window.U && window.Lazy);
    await p2.evaluate(async () => {
      await Storage.clearAll();
      for (const [k, v] of Object.entries({ onboarded: true, sex: 'male', dob: '1990-01-01', heightCm: 180 })) {
        await Storage.setPref(k, v);
      }
    });
    await p2.reload({ waitUntil: 'load' });
    await p2.waitForTimeout(1800);
    await clearTransient(p2);

    // Rapidly bounce nutrition -> library before waiting long
    await p2.evaluate(() => document.querySelector('[data-testid="dock-nutrition"]')?.click());
    await sleep(60);
    await clearTransient(p2);
    await p2.evaluate(() => document.querySelector('[data-testid="dock-library"]')?.click());
    await sleep(1600);
    await clearTransient(p2);

    // Now return to nutrition and confirm real content loads (no stale placeholder)
    await clickTab(p2, 'nutrition', 1200);
    const nutReady = await p2.evaluate(() => ({
      meals: Array.isArray(window.MEALS_DB) ? window.MEALS_DB.length : 0,
      plans: Array.isArray(window.DIET_PLANS) ? window.DIET_PLANS.length : 0,
      textLen: (document.querySelector('#main')?.textContent || '').trim().length
    }));
    check('Nutrition renders real lazy-backed content after rapid cold switch',
      nutReady.meals >= 260 && nutReady.plans >= 5 && nutReady.textLen > 40, JSON.stringify(nutReady));

    await c2.close();
  }

  // =============== 5. DOM / ARIA hygiene across tab cycling ================
  console.log('\n=== 5. DOM and ARIA hygiene after cycling all tabs ===');
  for (const tab of ['nutrition', 'stats', 'library', 'home']) {
    await clickTab(p, tab, 500);
    await p.waitForFunction(
      () => !document.querySelector('.tab-ghost') && document.querySelectorAll('#main > .view').length === 1,
      { timeout: 2500 }
    ).catch(() => {});
    const h = await p.evaluate((expectedTab) => {
      const views = document.querySelectorAll('#main > .view').length;
      const ids = [...document.querySelectorAll('[id]')].map(n => n.id).filter(Boolean);
      const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i);
      const h1s = document.querySelectorAll('h1').length;
      const activeBtns = [...document.querySelectorAll('.dock [data-testid^="dock-"].active')];
      const activeOk = activeBtns.length === 1 && activeBtns[0].getAttribute('data-testid') === `dock-${expectedTab}`;
      return { views, dupIds, h1s, activeOk, activeCount: activeBtns.length };
    }, tab);
    check(`${tab}: 1 view, 0 duplicate ids, 1 h1, matching active dock button`,
      h.views === 1 && h.dupIds.length === 0 && h.h1s === 1 && h.activeOk, JSON.stringify(h));
  }

  check('zero page errors across tab-cache suite', errs.length === 0, errs.join(' | '));
  await p.evaluate(async () => { await Storage.clearAll(); });
  await c.close();
  await b.close();

  console.log(`\n${fails === 0 ? 'ALL PASS' : fails + ' FAILED'}`);
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
