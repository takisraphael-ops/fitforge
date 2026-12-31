// Phase 4 runtime hardening, CSP, orientation/responsive ergonomics, and locale dates.
//
//   1. Strict CSP: zero securitypolicyviolation events across normal app flows,
//      and injected inline <script> / external fetch() are actively blocked.
//   2. AbortController listener lifecycle: 15 open/close cycles each across
//      Settings, Profile Quiz, and Exercise Picker leave 0 stray overlays, 0
//      page errors, and clean single Escape close behavior.
//   3. Manifest orientation & responsive ergonomics: orientation === "any",
//      and both landscape mobile (844x390) and tablet (768x1024) show zero
//      horizontal overflow, reachable dock buttons, and reachable modal controls.
//   4. Locale-aware date formatting: U.formatDate() respects browser locale in
//      "auto" mode and explicit Settings overrides (en-US / en-GB) while keeping
//      U.todayISO() strictly YYYY-MM-DD.
//
//   node tests/hardening.js   (needs `python3 -m http.server 8199` at repo root)
const { launchBrowser } = require('./_pw');

let fails = 0;
const check = (label, ok, detail = '') => {
  if (!ok) fails++;
  console.log(`   ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`);
};

(async () => {
  const b = await launchBrowser();

  // =============== 1. Strict CSP enforcement ===============
  console.log('=== 1. strict CSP enforcement ===');
  {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const p = await c.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (e) => {
        window.__cspViolations.push({
          effective: e.effectiveDirective,
          violated: e.violatedDirective,
          blockedURI: e.blockedURI
        });
      });
    });

    await p.goto('http://localhost:8199/index.html', { waitUntil: 'load' });
    await p.waitForFunction(() => window.Storage && window.U);
    await p.evaluate(async () => {
      await Storage.clearAll();
      for (const [k, v] of Object.entries({
        onboarded: true, sex: 'male', dob: '1990-01-01', heightCm: 180, kcalGoal: 2200, weeklyWorkoutGoal: 4,
        warmupPrompt: false
      })) await Storage.setPref(k, v);
      await Storage.saveBodyweight({ date: U.todayISO(), kg: 80 });
      await Storage.saveWorkout({
        id: 'hw1', name: 'Push', date: U.todayISO(),
        startedAt: Date.now() - 86400000, completedAt: Date.now() - 82800000, durationSec: 3600,
        exercises: [{
          exerciseId: 'bench-press-barbell', name: 'Barbell Bench Press',
          type: 'weighted', category: 'chest', sets: [{ weight: 80, reps: 8, done: true }]
        }]
      });
    });
    await p.reload({ waitUntil: 'load' });
    await p.waitForTimeout(1200);
    await p.evaluate(() => document.querySelectorAll('.splash, .tabload').forEach(n => n.remove()));

    for (const tab of ['nutrition', 'library', 'stats', 'home']) {
      await p.click(`[data-testid="dock-${tab}"]`);
      await p.waitForTimeout(450);
      await p.evaluate(() => document.querySelectorAll('.tabload').forEach(n => n.remove()));
    }

    // Open & close Settings and Profile Quiz
    await p.click('[data-testid="dock-stats"]');
    await p.waitForTimeout(300);
    await p.click('[data-testid="you-settings"]');
    await p.waitForTimeout(250);
    await p.click('[data-testid="open-guided-setup"]');
    await p.waitForTimeout(250);
    await p.click('.pquiz-close');
    await p.waitForTimeout(150);

    // Start workout & log a set
    await p.click('[data-testid="dock-home"]');
    await p.waitForTimeout(350);
    await p.evaluate(() => { const btn = document.querySelector('[data-testid="hero-start-workout"]'); if (btn) btn.click(); });
    await p.waitForTimeout(400);

    const clean = await p.evaluate(() => ({
      violations: window.__cspViolations.slice(),
      hasMeta: !!document.querySelector('meta[http-equiv="Content-Security-Policy"]')
    }));
    check('CSP meta tag is present', clean.hasMeta);
    check('normal app navigation triggers zero CSP violations',
      clean.violations.length === 0, JSON.stringify(clean.violations));
    check('zero page errors during normal flows under CSP', errs.length === 0, errs.join('; '));

    // Active enforcement proof: inline script & external fetch must be blocked.
    const blocked = await p.evaluate(async () => {
      const before = window.__cspViolations.length;
      const s = document.createElement('script');
      s.textContent = 'window.__cspBypass = true;';
      document.head.appendChild(s);
      s.remove();

      let fetchFailed = false;
      try {
        await fetch('https://example.com/csp-ping');
      } catch (_) {
        fetchFailed = true;
      }
      await new Promise(r => setTimeout(r, 80));
      const added = window.__cspViolations.slice(before);
      return {
        bypassed: window.__cspBypass === true,
        fetchFailed,
        hasScriptViolation: added.some(v => /script-src/.test(v.effective || v.violated)),
        hasConnectViolation: added.some(v => /connect-src/.test(v.effective || v.violated))
      };
    });
    check('injected inline <script> is blocked by CSP', !blocked.bypassed && blocked.hasScriptViolation, JSON.stringify(blocked));
    check('external fetch() is blocked by CSP', blocked.fetchFailed && blocked.hasConnectViolation, JSON.stringify(blocked));
    await c.close();
  }

  // =============== 2. Listener lifecycle stability ===============
  console.log('\n=== 2. repeat open/close listener stability ===');
  {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const p = await c.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.goto('http://localhost:8199/index.html', { waitUntil: 'load' });
    await p.waitForFunction(() => window.Storage && window.U);
    await p.evaluate(async () => {
      await Storage.clearAll();
      for (const [k, v] of Object.entries({
        onboarded: true, sex: 'male', dob: '1990-01-01', heightCm: 180, kcalGoal: 2200, weeklyWorkoutGoal: 4,
        warmupPrompt: false
      })) await Storage.setPref(k, v);
    });
    await p.reload({ waitUntil: 'load' });
    await p.waitForTimeout(1200);
    await p.evaluate(() => document.querySelectorAll('.splash, .tabload').forEach(n => n.remove()));

    await p.click('[data-testid="dock-stats"]');
    await p.waitForTimeout(350);
    await p.evaluate(() => document.querySelectorAll('.tabload').forEach(n => n.remove()));

    // Cycle Settings 15 times (Escape, backdrop, close button alternating).
    for (let i = 0; i < 15; i++) {
      await p.click('[data-testid="you-settings"]');
      await p.waitForSelector('#modal-overlay');
      if (i % 3 === 0) await p.keyboard.press('Escape');
      else if (i % 3 === 1) await p.click('#modal-overlay', { position: { x: 4, y: 4 } });
      else await p.click('#modal-overlay .modal-header button');
      await p.waitForFunction(() => !document.getElementById('modal-overlay'));
    }

    // Cycle Profile Quiz 15 times (closes via .pquiz-close; no Escape handler on pquiz).
    for (let i = 0; i < 15; i++) {
      await p.click('[data-testid="you-settings"]');
      await p.waitForSelector('[data-testid="open-guided-setup"]');
      await p.click('[data-testid="open-guided-setup"]');
      await p.waitForSelector('.pquiz');
      await p.click('.pquiz-close');
      await p.waitForFunction(() => !document.querySelector('.pquiz'));
    }

    // Verify Quick Actions fork sheet opens and closes cleanly 15 times.
    await p.click('[data-testid="dock-home"]');
    await p.waitForTimeout(300);
    await p.click('[data-testid="dock-fab"]');
    await p.waitForTimeout(250);
    await p.keyboard.press('Escape');
    await p.waitForTimeout(150);
    for (let i = 0; i < 15; i++) {
      await p.click('[data-testid="dock-fab"]');
      await p.waitForSelector('.qa-fork-overlay');
      if (i % 2 === 0) await p.keyboard.press('Escape');
      else await p.click('.qa-fork-close');
      await p.waitForFunction(() => !document.querySelector('.qa-fork-overlay'));
    }

    // Start a 1-exercise workout and cycle the in-workout Exercise Picker modal 15 times.
    await p.click('[data-testid="dock-fab"]');
    await p.waitForSelector('[data-testid="quick-start-workout"]');
    await p.click('[data-testid="quick-start-workout"]');
    await p.waitForTimeout(350);
    await p.evaluate(() => document.querySelectorAll('.tabload').forEach(n => n.remove()));
    await p.waitForSelector('[data-testid^="xrow-"]');
    await p.locator('[data-testid^="xrow-"]').first().click();
    await p.waitForSelector('[data-testid="xpick-cta"]:not([disabled])');
    await p.click('[data-testid="xpick-cta"]');
    await p.waitForSelector('.wpanel-finish');
    if (await p.$('.srun')) {
      await p.keyboard.press('Escape');
      await p.waitForFunction(() => !document.querySelector('.srun'));
      await p.waitForSelector('.wpanel-finish');
    }
    await p.evaluate(() => document.querySelector('.wpanel-finish').scrollIntoView({ behavior: 'instant', inline: 'center' }));
    await p.waitForTimeout(150);
    for (let i = 0; i < 15; i++) {
      await p.click('.wpanel-finish button:has-text("Add exercise")');
      await p.waitForSelector('#modal-overlay');
      if (i % 3 === 0) await p.keyboard.press('Escape');
      else if (i % 3 === 1) await p.click('#modal-overlay', { position: { x: 4, y: 4 } });
      else await p.click('#modal-overlay .modal-header button');
      await p.waitForFunction(() => !document.getElementById('modal-overlay'));
    }

    const leftovers = await p.evaluate(() => ({
      modal: !!document.getElementById('modal-overlay'),
      pquiz: !!document.querySelector('.pquiz'),
      fork: !!document.querySelector('.qa-fork-overlay')
    }));
    check('15x Settings, Profile Quiz, fork sheet & Exercise Picker cycles leave zero stray overlays',
      !leftovers.modal && !leftovers.pquiz && !leftovers.fork, JSON.stringify(leftovers));
    check('zero page errors across 60 open/close cycles', errs.length === 0, errs.join('; '));
    await c.close();
  }

  // =============== 3. Manifest & responsive viewports ===============
  console.log('\n=== 3. manifest orientation & landscape/tablet viewports ===');
  {
    const c = await b.newContext({ viewport: { width: 844, height: 390 }, serviceWorkers: 'block', hasTouch: true });
    const p = await c.newPage();
    await p.goto('http://localhost:8199/index.html', { waitUntil: 'load' });
    await p.waitForFunction(() => window.Storage && window.U);
    const manifest = await p.evaluate(async () => (await fetch('./manifest.webmanifest')).json());
    check('manifest orientation is unlocked ("any", not "portrait")',
      manifest.orientation === 'any', String(manifest.orientation));
    await c.close();

    for (const vp of [
      { label: 'landscape 844x390', width: 844, height: 390 },
      { label: 'tablet 768x1024', width: 768, height: 1024 }
    ]) {
      const ctx = await b.newContext({ viewport: { width: vp.width, height: vp.height }, serviceWorkers: 'block', hasTouch: true });
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', e => errs.push(e.message));
      await page.goto('http://localhost:8199/index.html', { waitUntil: 'load' });
      await page.waitForFunction(() => window.Storage && window.U);
      await page.evaluate(async () => {
        await Storage.clearAll();
        for (const [k, v] of Object.entries({ onboarded: true, sex: 'male', dob: '1990-01-01', heightCm: 180, kcalGoal: 2200, weeklyWorkoutGoal: 4 })) {
          await Storage.setPref(k, v);
        }
        await Storage.saveBodyweight({ date: U.todayISO(), kg: 80 });
      });
      await page.reload({ waitUntil: 'load' });
      await page.waitForTimeout(1100);
      await page.evaluate(() => document.querySelectorAll('.splash, .tabload').forEach(n => n.remove()));

      const issues = [];
      const checkView = async (name, modalSel) => {
        const res = await page.evaluate((mSel) => {
          const vw = window.innerWidth, vh = window.innerHeight;
          const overflowX = document.documentElement.scrollWidth - vw;
          const dockBtns = [...document.querySelectorAll('.dock button')].filter(el => el.getBoundingClientRect().width > 0);
          const dockOff = dockBtns.filter(db => {
            const r = db.getBoundingClientRect();
            return r.left < -1 || r.right > vw + 1 || r.top < -1 || r.bottom > vh + 1;
          }).length;
          let modalBad = null;
          if (mSel) {
            const m = document.querySelector(mSel);
            if (!m) modalBad = 'missing modal';
            else {
              const checkBtn = (el) => {
                if (!el) return true;
                const r = el.getBoundingClientRect();
                const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
                const hit = document.elementFromPoint(cx, cy);
                return r.top >= -1 && r.bottom <= vh + 1 && r.left >= -1 && r.right <= vw + 1 && !!hit && (hit === el || el.contains(hit));
              };
              const hdr = m.querySelector('.modal-header button, .pquiz-close');
              const ftrs = [...m.querySelectorAll('.modal-footer button, .pquiz-footer button')];
              if (!checkBtn(hdr)) modalBad = 'close button clipped/unreachable';
              else if (ftrs.some(f => !checkBtn(f))) modalBad = 'footer button clipped/unreachable';
            }
          }
          return { overflowX, dockOff, modalBad };
        }, modalSel || null);
        if (res.overflowX > 1) issues.push(`${name}: overflowX=${res.overflowX}`);
        if (res.dockOff > 0) issues.push(`${name}: ${res.dockOff} dock btn(s) off-screen`);
        if (res.modalBad) issues.push(`${name}: ${res.modalBad}`);
      };

      for (const tab of ['home', 'nutrition', 'library', 'stats']) {
        await page.click(`[data-testid="dock-${tab}"]`);
        await page.waitForTimeout(450);
        await page.evaluate(() => document.querySelectorAll('.tabload').forEach(n => n.remove()));
        await checkView(tab);
      }
      await page.click('[data-testid="you-settings"]');
      await page.waitForSelector('.modal');
      await checkView('settings', '.modal');
      await page.click('[data-testid="open-guided-setup"]');
      await page.waitForSelector('.pquiz');
      await checkView('profile-quiz', '.pquiz');
      await page.click('.pquiz-close');
      await page.waitForTimeout(200);
      await page.click('[data-testid="dock-home"]');
      await page.waitForTimeout(350);
      await page.evaluate(() => { const s = document.querySelector('[data-testid="hero-start-workout"]'); if (s) s.click(); });
      await page.waitForTimeout(350);
      await checkView('workout');

      check(`${vp.label}: zero overflow, reachable dock & sticky modal actions`,
        issues.length === 0 && errs.length === 0, [...issues, ...errs].join(' | '));
      await ctx.close();
    }
  }

  // =============== 4. Locale-aware date formatting ===============
  console.log('\n=== 4. locale-aware date formatting ===');
  {
    const usCtx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', serviceWorkers: 'block' });
    const usPage = await usCtx.newPage();
    await usPage.goto('http://localhost:8199/index.html', { waitUntil: 'load' });
    await usPage.waitForFunction(() => window.Storage && window.U);
    const usAuto = await usPage.evaluate(() => ({
      fmt: U.formatDate('2026-12-31'),
      iso: U.todayISO(),
      loc: U.getDateLocale()
    }));
    check('en-US browser auto-formats 2026-12-31 as month-first (Dec 31)',
      /Dec\s+31/.test(usAuto.fmt), JSON.stringify(usAuto));
    check('U.todayISO() stays strict YYYY-MM-DD in en-US',
      /^\d{4}-\d{2}-\d{2}$/.test(usAuto.iso), usAuto.iso);
    await usCtx.close();

    const gbCtx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB', serviceWorkers: 'block' });
    const gbPage = await gbCtx.newPage();
    await gbPage.goto('http://localhost:8199/index.html', { waitUntil: 'load' });
    await gbPage.waitForFunction(() => window.Storage && window.U);
    await gbPage.evaluate(async () => {
      await Storage.clearAll();
      for (const [k, v] of Object.entries({
        onboarded: true, sex: 'male', dob: '1990-01-01', heightCm: 180, kcalGoal: 2200, weeklyWorkoutGoal: 4
      })) await Storage.setPref(k, v);
      await Storage.saveWorkout({
        id: 'loc1', name: 'Locale Check', date: '2026-12-31',
        startedAt: Date.now() - 3600000, completedAt: Date.now(), durationSec: 1800,
        exercises: [{ exerciseId: 'bench-press-barbell', name: 'Bench', type: 'weighted', category: 'chest', sets: [{ weight: 80, reps: 5, done: true }] }]
      });
    });
    await gbPage.reload({ waitUntil: 'load' });
    await gbPage.waitForTimeout(1000);
    await gbPage.evaluate(() => document.querySelectorAll('.splash, .tabload').forEach(n => n.remove()));
    const gbAuto = await gbPage.evaluate(() => U.formatDate('2026-12-31'));
    check('en-GB browser auto-formats 2026-12-31 as day-first (31 Dec)',
      /31\s+Dec/.test(gbAuto), gbAuto);

    // Drive Settings date-locale buttons and verify History updates immediately.
    await gbPage.click('[data-testid="dock-stats"]');
    await gbPage.waitForTimeout(350);
    await gbPage.evaluate(() => document.querySelectorAll('.tabload').forEach(n => n.remove()));
    await gbPage.click('[data-testid="seg-history"]');
    await gbPage.waitForTimeout(350);

    await gbPage.click('[data-testid="you-settings"]');
    await gbPage.waitForSelector('[data-testid="date-locale-en-US"]');
    await gbPage.click('[data-testid="date-locale-en-US"]');
    await gbPage.waitForTimeout(350);
    const usHist = await gbPage.evaluate(() => ({
      fmt: U.formatDate('2026-12-31'),
      dom: document.body.innerText
    }));
    check('Settings US override switches rendered History date to Dec 31',
      /Dec\s+31/.test(usHist.fmt) && /Dec\s+31/.test(usHist.dom), usHist.fmt);

    await gbPage.click('[data-testid="date-locale-en-GB"]');
    await gbPage.waitForTimeout(350);
    const gbHist = await gbPage.evaluate(() => ({
      fmt: U.formatDate('2026-12-31'),
      dom: document.body.innerText
    }));
    check('Settings UK override switches rendered History date back to 31 Dec',
      /31\s+Dec/.test(gbHist.fmt) && /31\s+Dec/.test(gbHist.dom), gbHist.fmt);

    await gbPage.click('[data-testid="date-locale-auto"]');
    await gbPage.waitForTimeout(250);
    const autoPref = await gbPage.evaluate(() => Storage.getPref('dateLocale', null));
    check('Settings Auto option persists dateLocale="auto"', autoPref === 'auto', String(autoPref));

    await gbCtx.close();
  }

  await b.close();
  console.log(`\n${fails} failing check${fails === 1 ? '' : 's'}`);
  process.exit(fails ? 1 : 0);
})();
