// Phase 3.4 modular CSS & @layer contract suite.
//
//   Static checks:
//     * Every css/**/*.css file on disk is linked in index.html in exact layer
//       order (tokens -> base -> components -> views/* -> utilities) and
//       present in sw.js HASHED_ASSETS.
//     * Zero @import rules across all stylesheets.
//     * First linked stylesheet declares `@layer tokens, base, components, views, utilities;`
//       as its first statement, and every stylesheet wraps rules in @layer with
//       zero unlayered style rules.
//     * Hard !important cap (<= 4), zero !important outside css/utilities.css,
//       and every remaining !important carries a `/* keep !important: ... */` note.
//
//   Runtime checks (Playwright):
//     * Zero CSP violations, zero page errors, zero failed CSS/font responses.
//     * document.styleSheets.length matches linked CSS count and all sheets have cssRules.
//     * Self-hosted Inter font loads and inter-latin.woff2 is fetched at most once
//       (confirming <link rel="preload"> matches @font-face URL).
//     * Portrait (390x844) and landscape (844x390): zero horizontal overflow,
//       reachable dock, sticky .modal-footer, and [hidden] overrides inline display:flex.
//     * prefers-reduced-motion: reduce hides .tabload and disables .splash-word animation.
//
//   node tests/css-contract.js   (needs `python3 -m http.server 8199` at repo root)
const fs = require('fs');
const path = require('path');
const { launchBrowser } = require('./_pw');
const { ROOT, listLinkedCssFiles, listCssFiles, readAllCssSources } = require('./_css-source');

let fails = 0;
const check = (label, ok, detail = '') => {
  if (!ok) fails++;
  console.log(`   ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`);
};

const EXPECTED_LAYERS = ['tokens', 'base', 'components', 'views', 'utilities'];
const IMPORTANT_CAP = 4;

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '');
}

function expectedLayerFor(rel) {
  if (rel === 'css/tokens.css') return 'tokens';
  if (rel === 'css/base.css') return 'base';
  if (rel === 'css/components.css') return 'components';
  if (rel.startsWith('css/views/')) return 'views';
  if (rel === 'css/utilities.css') return 'utilities';
  return null;
}

// Return top-level statements/blocks outside comments and strings.
function parseTopLevel(text) {
  const out = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    if (/\s/.test(text[i])) { i++; continue; }
    if (text[i] === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 2;
      continue;
    }
    const start = i;
    let depth = 0;
    let inStr = null;
    while (i < n) {
      const ch = text[i];
      if (inStr) {
        if (ch === '\\') { i += 2; continue; }
        if (ch === inStr) inStr = null;
        i++; continue;
      }
      if (ch === '/' && text[i + 1] === '*') {
        const end = text.indexOf('*/', i + 2);
        if (end < 0) { i = n; break; }
        i = end + 2; continue;
      }
      if (ch === '"' || ch === "'") { inStr = ch; i++; continue; }
      if (ch === '{') { depth++; i++; continue; }
      if (ch === '}') {
        depth--; i++;
        if (depth === 0) break;
        continue;
      }
      if (depth === 0 && ch === ';') { i++; break; }
      i++;
    }
    out.push(text.slice(start, i).trim());
  }
  return out;
}

// =============== 1. Static CSS contract ===============
console.log('=== 1. static @layer & modularity contract ===');
const linked = listLinkedCssFiles();
const allFiles = listCssFiles();
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const swHashedBlock = (sw.match(/const HASHED_ASSETS = \[([\s\S]*?)\];/) || [])[1] || '';
const swBases = new Set([...swHashedBlock.matchAll(/"\.\/([^"?]+)\?h=[0-9a-f]{10}"/g)].map(m => m[1]));

check('every css/**/*.css file is linked in index.html',
  allFiles.length > 0 && linked.length === allFiles.length &&
    allFiles.every(f => linked.includes(f)),
  `${linked.length} linked / ${allFiles.length} on disk`);

check('every css/**/*.css file is precached in sw.js HASHED_ASSETS',
  allFiles.every(f => swBases.has(f)),
  allFiles.filter(f => !swBases.has(f)).join(', '));

// Layer ordering must be non-decreasing across linked stylesheets.
let maxLayerIdx = -1;
let orderOk = true;
const badOrder = [];
for (const rel of linked) {
  const layer = expectedLayerFor(rel);
  const idx = EXPECTED_LAYERS.indexOf(layer);
  if (idx < 0 || idx < maxLayerIdx) {
    orderOk = false;
    badOrder.push(`${rel} (${layer || 'unknown'})`);
  }
  maxLayerIdx = Math.max(maxLayerIdx, idx);
}
check('index.html links stylesheets in exact @layer cascade order', orderOk, badOrder.join(', ') || linked.join(' -> '));

const allCss = readAllCssSources();
check('zero @import rules across all CSS files',
  !/@import\b/i.test(stripComments(allCss)));

const firstSrc = linked.length ? fs.readFileSync(path.join(ROOT, linked[0]), 'utf8') : '';
const firstStmts = parseTopLevel(firstSrc);
const expectedDecl = `@layer ${EXPECTED_LAYERS.join(', ')};`;
check('first stylesheet declares master @layer order as first statement',
  firstStmts[0] === expectedDecl, firstStmts[0] || '(empty)');

const unlayered = [];
for (const rel of linked) {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const layer = expectedLayerFor(rel);
  const stmts = parseTopLevel(src);
  const bodyStmts = rel === 'css/tokens.css' ? stmts.slice(1) : stmts;
  if (!bodyStmts.length) { unlayered.push(`${rel}: empty`); continue; }
  for (const s of bodyStmts) {
    const m = s.match(/^@layer\s+([a-z-]+)\s*\{/);
    if (!m || m[1] !== layer) {
      unlayered.push(`${rel}: ${s.slice(0, 48).replace(/\s+/g, ' ')}`);
    }
  }
}
check('zero unlayered style rules (every rule wrapped in its designated @layer)',
  unlayered.length === 0, unlayered.slice(0, 3).join('; '));

// !important cap, location, and inline keep annotations.
let totalImp = 0;
const outsideUtils = [];
const unannotated = [];
for (const rel of allFiles) {
  const lines = fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n');
  lines.forEach((line, i) => {
    const codeOnly = line.replace(/\/\*[\s\S]*?\*\//g, '');
    const matches = codeOnly.match(/!important/g);
    if (!matches) return;
    totalImp += matches.length;
    if (rel !== 'css/utilities.css') outsideUtils.push(`${rel}:${i + 1}`);
    if (!/\/\*\s*keep !important:/.test(line)) unannotated.push(`${rel}:${i + 1}`);
  });
}
check(`total !important count <= ${IMPORTANT_CAP} (down from 35 baseline)`,
  totalImp <= IMPORTANT_CAP, `${totalImp} total`);
check('zero !important declarations outside css/utilities.css',
  outsideUtils.length === 0, outsideUtils.join(', '));
check('every remaining !important carries a /* keep !important: ... */ comment',
  unannotated.length === 0, unannotated.join(', '));

// =============== 2. Runtime CSS, font, CSP & responsive checks ===============
(async () => {
  const b = await launchBrowser();

  console.log('\n=== 2. runtime stylesheets, fonts, CSP & responsive layout ===');
  {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', hasTouch: true });
    const p = await c.newPage();
    const errs = [];
    const badRes = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('response', r => {
      const u = r.url();
      if (/\.(css|woff2)(\?|$)/.test(u) && r.status() !== 200) {
        badRes.push(`${r.status()} ${u}`);
      }
    });
    await p.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', e => {
        window.__cspViolations.push({
          effective: e.effectiveDirective,
          blockedURI: e.blockedURI
        });
      });
    });

    await p.goto('http://localhost:8199/index.html', { waitUntil: 'load' });
    await p.waitForFunction(() => window.Storage && window.U);
    await p.evaluate(async () => {
      await Storage.clearAll();
      for (const [k, v] of Object.entries({
        onboarded: true, sex: 'male', dob: '1990-01-01', heightCm: 180, kcalGoal: 2200, weeklyWorkoutGoal: 4
      })) await Storage.setPref(k, v);
      await Storage.saveBodyweight({ date: U.todayISO(), kg: 80 });
    });
    await p.reload({ waitUntil: 'load' });
    await p.waitForTimeout(1100);
    await p.evaluate(() => document.querySelectorAll('.splash, .tabload').forEach(n => n.remove()));

    const runtime = await p.evaluate(async () => {
      await document.fonts.ready;
      const sheets = [...document.styleSheets].map(s => {
        let ruleCount = 0;
        try { ruleCount = s.cssRules.length; } catch (_) { ruleCount = -1; }
        return { href: s.href, ruleCount };
      });
      const interLoaded = [...document.fonts].some(f => f.family.replace(/['"]/g, '') === 'Inter' && f.status === 'loaded');
      const latinFetches = performance.getEntriesByType('resource')
        .filter(e => e.name.includes('inter-latin.woff2')).length;
      const probe = document.createElement('div');
      probe.className = 'row';
      probe.style.display = 'flex';
      probe.hidden = true;
      document.body.appendChild(probe);
      const hiddenDisplay = getComputedStyle(probe).display;
      probe.remove();
      return {
        violations: window.__cspViolations.slice(),
        sheets,
        interLoaded,
        latinFetches,
        hiddenDisplay
      };
    });

    check('zero CSP violations across modular CSS & font loads',
      runtime.violations.length === 0, JSON.stringify(runtime.violations));
    check('zero page errors during boot', errs.length === 0, errs.join('; '));
    check('zero failed CSS or font HTTP responses', badRes.length === 0, badRes.join(', '));
    check('document.styleSheets matches linked CSS count with non-empty cssRules',
      runtime.sheets.length === linked.length && runtime.sheets.every(s => s.ruleCount > 0),
      `${runtime.sheets.length} sheets: ${runtime.sheets.map(s => s.ruleCount).join(',')}`);
    check('self-hosted Inter font loaded', runtime.interLoaded);
    check('inter-latin.woff2 fetched at most once (preload matches @font-face)',
      runtime.latinFetches <= 1, `${runtime.latinFetches} fetch(es)`);
    check('[hidden] computes display: none even with .row + inline display:flex',
      runtime.hiddenDisplay === 'none', runtime.hiddenDisplay);

    for (const vp of [
      { label: 'portrait 390x844', width: 390, height: 844 },
      { label: 'landscape 844x390', width: 844, height: 390 }
    ]) {
      await p.setViewportSize({ width: vp.width, height: vp.height });
      const issues = [];
      for (const tab of ['home', 'nutrition', 'library', 'stats']) {
        await p.click(`[data-testid="dock-${tab}"]`);
        await p.waitForTimeout(350);
        await p.waitForFunction(() => !document.querySelector('#main.tab-anim, .view.tab-pane'), { timeout: 5000 }).catch(() => {});
        await p.evaluate(() => document.querySelectorAll('.tabload').forEach(n => n.remove()));
        const r = await p.evaluate(() => {
          const vw = window.innerWidth, vh = window.innerHeight;
          const overflowX = document.documentElement.scrollWidth - vw;
          const dockBtns = [...document.querySelectorAll('.dock button')].filter(el => el.getBoundingClientRect().width > 0);
          const dockOff = dockBtns.filter(db => {
            const b = db.getBoundingClientRect();
            return b.left < -1 || b.right > vw + 1 || b.top < -1 || b.bottom > vh + 1;
          }).length;
          return { overflowX, dockOff };
        });
        if (r.overflowX > 1) issues.push(`${tab}: overflowX=${r.overflowX}`);
        if (r.dockOff > 0) issues.push(`${tab}: ${r.dockOff} dock btn(s) off-screen`);
      }
      await p.click('[data-testid="you-settings"]');
      await p.waitForSelector('.modal-footer button');
      const stickyOk = await p.evaluate(() => {
        const m = document.querySelector('.modal');
        const f = m && m.querySelector('.modal-footer');
        if (!m || !f) return { ok: false, reason: 'missing modal/footer' };
        const pos = getComputedStyle(f).position;
        const btn = f.querySelector('button');
        const r = btn.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          ok: pos === 'sticky' && r.bottom <= window.innerHeight + 1 && r.top >= -1 && !!hit && (hit === btn || btn.contains(hit)),
          reason: `pos=${pos} top=${Math.round(r.top)} bottom=${Math.round(r.bottom)} vh=${window.innerHeight}`
        };
      });
      if (!stickyOk.ok) issues.push(`settings footer: ${stickyOk.reason}`);
      await p.keyboard.press('Escape');
      await p.waitForFunction(() => !document.getElementById('modal-overlay'));
      check(`${vp.label}: zero overflow, reachable dock & sticky .modal-footer`,
        issues.length === 0, issues.join(' | '));
    }
    await c.close();
  }

  console.log('\n=== 3. prefers-reduced-motion: reduce ===');
  {
    const c = await b.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
      serviceWorkers: 'block'
    });
    const p = await c.newPage();
    await p.goto('http://localhost:8199/index.html', { waitUntil: 'load' });
    await p.waitForFunction(() => window.Storage && window.U);
    const rm = await p.evaluate(() => {
      const tab = document.createElement('div');
      tab.className = 'tabload';
      document.body.appendChild(tab);
      const tabDisplay = getComputedStyle(tab).display;
      tab.remove();
      const swEl = document.createElement('div');
      swEl.className = 'splash-word';
      document.body.appendChild(swEl);
      const swAnim = getComputedStyle(swEl).animationName;
      swEl.remove();
      return { tabDisplay, swAnim };
    });
    check('.tabload computes display: none under reduced motion', rm.tabDisplay === 'none', rm.tabDisplay);
    check('.splash-word computes animationName: none under reduced motion', rm.swAnim === 'none', rm.swAnim);
    await c.close();
  }

  await b.close();
  console.log(`\n${fails} failing check${fails === 1 ? '' : 's'}`);
  process.exit(fails ? 1 : 0);
})();
