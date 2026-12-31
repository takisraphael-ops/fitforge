// Module contract check for Phase 3 window.FF architecture.
//
// Guards:
//   1. Static wiring: js/ff.js and every .js file under any js/<subdir>/ is
//      loaded with <script defer> in index.html (ff.js first, modules before
//      js/app.js), listed in sw.js HASHED_ASSETS with matching SHA-256 hash,
//      registers at least one FF module, and passes `node --check`.
//   2. Runtime wiring: booting the app produces zero page errors, and
//      window.FF.list() shows every registered module initialized 1:1 with
//      a truthy API on window.FF.initialized[name].
//   3. Guard behavior: FF.assertDeps throws on missing/undefined deps,
//      FF.init throws on unregistered or double-initialized modules, and
//      FF.register throws on duplicate registration.
//
//   node tests/modules-contract.js   (needs `python3 -m http.server 8199` at repo root)
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { launchBrowser } = require('./_pw');
const { ROOT, listNestedJsFiles } = require('./_app-source');

const BASELINE_MODULES = ['profileQuiz', 'radial', 'exercisePicker', 'settings'];

let fails = 0;
const check = (label, ok, detail = '') => {
  if (!ok) fails++;
  console.log(`   ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`);
};

const sha10 = (rel) =>
  crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex').slice(0, 10);

(async () => {
  // ================= 1. static wiring =================
  console.log('=== 1. static module wiring ===');
  const nestedFiles = listNestedJsFiles();
  const discovered = ['js/ff.js', ...nestedFiles];
  const expectedModules = new Set(BASELINE_MODULES);
  const unregisteredFiles = [];

  for (const rel of nestedFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const regs = [...src.matchAll(/FF\.register\(\s*["']([^"']+)["']/g)].map(m => m[1]);
    if (!regs.length) unregisteredFiles.push(rel);
    for (const name of regs) expectedModules.add(name);
  }

  check('js/ff.js and nested js/*/*.js modules discovered dynamically',
    nestedFiles.length >= 4 && fs.existsSync(path.join(ROOT, 'js/ff.js')),
    `${discovered.length} files (${nestedFiles.length} nested)`);
  check('every nested js/*/*.js file calls FF.register(...)',
    unregisteredFiles.length === 0, unregisteredFiles.join(', '));

  const indexSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const swMatch = swSrc.match(/const HASHED_ASSETS = \[([\s\S]*?)\];/);
  const swMap = new Map();
  if (swMatch) {
    for (const m of swMatch[1].matchAll(/"\.\/([^"?]+)\?h=([0-9a-f]{10})"/g)) {
      swMap.set(m[1], m[2]);
    }
  }

  const ffPos = indexSrc.indexOf('src="./js/ff.js?h=');
  const appPos = indexSrc.indexOf('src="./js/app.js?h=');
  check('js/ff.js loads before js/app.js in index.html',
    ffPos >= 0 && appPos > ffPos, `ff@${ffPos} app@${appPos}`);

  const badIndex = [];
  const badOrder = [];
  const badSw = [];
  const badSyntax = [];

  for (const rel of discovered) {
    const want = sha10(rel);
    const esc = rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<script\\s+defer\\s+src="\\.\\/${esc}\\?h=([0-9a-f]{10})"\\s*><\\/script>`);
    const m = indexSrc.match(re);
    if (!m) badIndex.push(`${rel}: missing <script defer>`);
    else if (m[1] !== want) badIndex.push(`${rel}: stale hash ${m[1]} != ${want}`);
    else if (rel !== 'js/ff.js') {
      const pos = indexSrc.indexOf(`src="./${rel}?h=`);
      if (pos < ffPos || pos > appPos) badOrder.push(`${rel} (pos ${pos})`);
    }
    if (swMap.get(rel) !== want) badSw.push(`${rel}: got ${swMap.get(rel) || '(missing)'}, want ${want}`);

    const syn = spawnSync(process.execPath, ['--check', path.join(ROOT, rel)], { encoding: 'utf8' });
    if (syn.status !== 0) badSyntax.push(`${rel}: ${(syn.stderr || '').trim().split('\n')[0]}`);
  }

  check('every modular JS file is loaded with defer and matching ?h= in index.html',
    badIndex.length === 0, badIndex.join('; '));
  check('every js/*/*.js script loads after js/ff.js and before js/app.js',
    badOrder.length === 0, badOrder.join(', '));
  check('every modular JS file is in sw.js HASHED_ASSETS with matching SHA-256',
    badSw.length === 0, badSw.join('; '));
  check('every modular JS file passes node --check',
    badSyntax.length === 0, badSyntax.join('; '));

  // ================= 2. runtime registry & guards =================
  console.log('\n=== 2. runtime window.FF contract ===');
  const b = await launchBrowser();
  try {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const p = await c.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.goto('http://localhost:8199/index.html', { waitUntil: 'load' });
    await p.waitForFunction(() => window.FF && window.Storage && window.U);
    await p.waitForTimeout(400);

    const runtime = await p.evaluate(() => {
      const list = window.FF.list();
      const apiOk = list.initialized.every(name => {
        const api = window.FF.initialized[name];
        return api && typeof api === 'object';
      });
      const captureThrow = (fn) => {
        try { fn(); return null; } catch (e) { return String(e && e.message || e); }
      };
      return {
        list,
        apiOk,
        missingDepErr: captureThrow(() => window.FF.assertDeps('__contract_test__', { ok: 1 }, ['ok', 'missingDep'])),
        undefDepErr: captureThrow(() => window.FF.assertDeps('__contract_test__', { ok: undefined }, ['ok'])),
        nonexistentInitErr: captureThrow(() => window.FF.init('__nonexistent__', {})),
        doubleInitErr: captureThrow(() => window.FF.init('radial', {})),
        dupRegisterErr: captureThrow(() => window.FF.register('radial', () => ({})))
      };
    });

    const regSorted = [...runtime.list.registered].sort();
    const initSorted = [...runtime.list.initialized].sort();
    const expectedSorted = [...expectedModules].sort();
    const missingExpectedMods = expectedSorted.filter(m => !regSorted.includes(m));

    check('window.FF registers all discovered modules',
      missingExpectedMods.length === 0, regSorted.join(', '));
    check('every registered module is initialized 1:1 (no dangling modules)',
      JSON.stringify(regSorted) === JSON.stringify(initSorted),
      `registered=[${regSorted.join(',')}] initialized=[${initSorted.join(',')}]`);
    check('every initialized module exposes a truthy API object', runtime.apiOk);
    check('FF.assertDeps throws naming module and missing dep',
      !!runtime.missingDepErr && runtime.missingDepErr.includes('__contract_test__') && runtime.missingDepErr.includes('missingDep'),
      runtime.missingDepErr || '(did not throw)');
    check('FF.assertDeps throws on undefined dep value',
      !!runtime.undefDepErr && runtime.undefDepErr.includes('ok'),
      runtime.undefDepErr || '(did not throw)');
    check('FF.init throws on unregistered module',
      !!runtime.nonexistentInitErr, runtime.nonexistentInitErr || '(did not throw)');
    check('FF.init throws on double initialization',
      !!runtime.doubleInitErr, runtime.doubleInitErr || '(did not throw)');
    check('FF.register throws on duplicate registration',
      !!runtime.dupRegisterErr, runtime.dupRegisterErr || '(did not throw)');
    check('no page errors during clean boot', errs.length === 0, errs.join('; '));

    await c.close();
  } finally {
    await b.close();
  }

  console.log(`\n${fails} failing check${fails === 1 ? '' : 's'}`);
  process.exit(fails ? 1 : 0);
})();
