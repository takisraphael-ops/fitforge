// index.html, js/lazy.js, js/app.js, and sw.js must stay in lockstep:
//   * One release version across sw.js CACHE, app.js SW registration, and APP_VERSION.
//   * Per-file SHA-256 ?h=<10-hex> hashes on every JS/CSS/data asset matching disk.
//   * Zero duplicate base paths in sw.js PRECACHE (no bare + versioned doubling).
//   * Every boot and lazy asset is precached with the exact matching hash.
//   * Zero off-origin requests on the critical path; self-hosted fonts precached.
//
// Static, no browser. Run it before every release, or let run-all do it.
//
//   node tests/version-check.js
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const hashFile = (f) =>
  crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, f))).digest('hex').slice(0, 10);

let fails = 0;
const check = (label, ok, detail = '') => {
  if (!ok) fails++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`);
};

const index = read('index.html');
const sw = read('sw.js');
const app = read('js/app.js');
const lazy = read('js/lazy.js');

const parseList = (src, name) => {
  const m = src.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`));
  return m ? [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]) : null;
};

// --- 1. release version lockstep across sw.js and app.js ---
const cacheName = (sw.match(/fitforge-v(\d+)/) || [])[1];
const appSw = (app.match(/sw\.js\?v=(\d+)/) || [])[1];
const appVer = (app.match(/const APP_VERSION = (\d+);/) || [])[1];

console.log('=== release version ===');
console.log(`  sw.js CACHE       : ${cacheName || '(none)'}`);
console.log(`  app.js SW register: ${appSw || '(none)'}`);
console.log(`  app.js APP_VERSION: ${appVer || '(none)'}`);

check('sw.js CACHE matches app.js SW registration', !!cacheName && cacheName === appSw,
  `${cacheName} vs ${appSw}`);
check('app.js states an APP_VERSION', !!appVer, appVer || 'not found');
check('APP_VERSION matches sw.js CACHE', !!appVer && appVer === cacheName,
  `APP_VERSION ${appVer} vs cache ${cacheName}`);

// --- 2. sw.js single-entry precache with per-file SHA-256 hashes ---
const swHashed = parseList(sw, 'HASHED_ASSETS');
const swStatic = parseList(sw, 'STATIC');
const swShell = parseList(sw, 'SHELL');
check('sw.js defines HASHED_ASSETS, STATIC, and SHELL lists',
  Array.isArray(swHashed) && Array.isArray(swStatic) && Array.isArray(swShell));

const swPins = [...new Set([...sw.matchAll(/["'`]\.\/[^"'`]*\?v=(\d+)/g)].map(m => m[1]))];
check('sw.js hard-codes no ?v= asset versions of its own',
  swPins.length === 0, swPins.length ? `still pins ?v=${swPins.join(', ')}` : '');

const swHashedMap = new Map();
const swHashBad = [];
for (const entry of (swHashed || [])) {
  const m = entry.match(/^\.\/([^"?]+)\?h=([0-9a-f]{10})$/);
  if (!m) { swHashBad.push(`malformed: ${entry}`); continue; }
  const [, rel, h] = m;
  swHashedMap.set(rel, h);
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) { swHashBad.push(`missing: ${rel}`); continue; }
  const want = hashFile(rel);
  if (h !== want) swHashBad.push(`${rel}: ${h} != ${want}`);
}
check('every sw.js HASHED_ASSETS entry exists and matches disk SHA-256',
  swHashBad.length === 0, swHashBad.slice(0, 4).join('; '));

const seenBase = new Map();
const dupes = [];
for (const entry of [...(swShell || []), ...(swStatic || []), ...(swHashed || [])]) {
  const base = entry.split('?')[0];
  if (seenBase.has(base)) dupes.push(`${base} (${seenBase.get(base)} & ${entry})`);
  seenBase.set(base, entry);
}
check('sw.js PRECACHE has zero duplicate base paths',
  dupes.length === 0, dupes.join(', '));

// --- 3. index.html assets use exact ?h= hashes matching disk & sw.js ---
const staleV = [...index.matchAll(/(?:src|href)="\.\/[^"?]+\?v=\d+"/g)].map(m => m[0]);
check('index.html uses per-file ?h= instead of stale ?v=',
  staleV.length === 0, staleV.join(', '));

const indexAssets = [...index.matchAll(/(?:src|href)="\.\/([^"?]+)(?:\?h=([0-9a-f]+))?"/g)]
  .filter(([, rel]) => /\.(js|css)$/.test(rel));
const indexBad = [];
for (const [, rel, h] of indexAssets) {
  const full = path.join(ROOT, rel);
  if (!h || h.length !== 10) { indexBad.push(`no ?h= on ${rel}`); continue; }
  if (!fs.existsSync(full)) { indexBad.push(`missing ${rel}`); continue; }
  const want = hashFile(rel);
  if (h !== want) indexBad.push(`stale hash ${rel}: ${h} != ${want}`);
  if (swHashedMap.get(rel) !== h) indexBad.push(`not in sw.js HASHED_ASSETS with matching hash: ${rel}`);
}
check('every JS/CSS asset in index.html matches disk hash and sw.js PRECACHE',
  indexAssets.length > 0 && indexBad.length === 0, indexBad.slice(0, 4).join('; '));

// --- 4. js/lazy.js assets match disk SHA-256 & are precached in sw.js ---
const lazyBlock = (lazy.match(/const ASSETS = \{([\s\S]*?)\};/) || [])[1] || '';
const lazyEntries = [...lazyBlock.matchAll(/"([^"]+)"\s*:\s*"([^"]+)"/g)].map(m => [m[1], m[2]]);
const lazyBad = [];
for (const [rel, url] of lazyEntries) {
  const m = url.match(/^\.\/([^"?]+)\?h=([0-9a-f]{10})$/);
  if (!m || m[1] !== rel) { lazyBad.push(`malformed: ${rel} -> ${url}`); continue; }
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) { lazyBad.push(`missing: ${rel}`); continue; }
  const want = hashFile(rel);
  if (m[2] !== want) lazyBad.push(`stale hash ${rel}: ${m[2]} != ${want}`);
  if (swHashedMap.get(rel) !== want) lazyBad.push(`missing or mismatched in sw.js PRECACHE: ${rel}`);
}
check('every lazy asset in js/lazy.js matches disk hash and sw.js PRECACHE',
  lazyEntries.length > 0 && lazyBad.length === 0, lazyBad.slice(0, 4).join('; '));

// --- 4b. js/ff.js and all nested modular js/*/*.js files are wired into index.html + sw.js ---
const walkJs = (relDir) => {
  const absDir = path.join(ROOT, relDir);
  if (!fs.existsSync(absDir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const childRel = path.posix.join(relDir, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(childRel));
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(childRel);
  }
  return out.sort();
};
const walkNestedJs = () => {
  const jsRoot = path.join(ROOT, 'js');
  if (!fs.existsSync(jsRoot)) return [];
  const out = [];
  for (const entry of fs.readdirSync(jsRoot, { withFileTypes: true })) {
    if (entry.isDirectory()) out.push(...walkJs(path.posix.join('js', entry.name)));
  }
  return out.sort();
};
const modularFiles = ['js/ff.js', ...walkNestedJs()];
const modBad = [];
for (const rel of modularFiles) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) { modBad.push(`missing on disk: ${rel}`); continue; }
  const want = hashFile(rel);
  const esc = rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const scriptRe = new RegExp(`<script\\s+defer\\s+src="\\.\\/${esc}\\?h=([0-9a-f]{10})"\\s*><\\/script>`);
  const sm = index.match(scriptRe);
  if (!sm) modBad.push(`missing <script defer> in index.html: ${rel}`);
  else if (sm[1] !== want) modBad.push(`stale index.html hash for ${rel}: ${sm[1]} != ${want}`);
  if (swHashedMap.get(rel) !== want) modBad.push(`missing or mismatched in sw.js HASHED_ASSETS: ${rel}`);
}
check('every modular JS file (js/ff.js, js/*/*.js) is deferred in index.html and precached in sw.js',
  modularFiles.length > 0 && modBad.length === 0, modBad.slice(0, 4).join('; ') || `${modularFiles.length} file(s)`);

// --- 5. nothing may reach off-origin on the critical path ---
const offOrigin = [...index.matchAll(/(?:src|href)="(https?:\/\/[^"]+)"/g)].map(m => m[1]);
check('index.html requests nothing from another origin',
  offOrigin.length === 0, offOrigin.join(', '));

// --- 5b. strict CSP and zero inline scripts ---
const cspMatch = index.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"\s*\/?>/i);
const csp = cspMatch ? cspMatch[1] : '';
const scriptSrc = (csp.match(/(?:^|;)\s*script-src\s+([^;]+)/i) || [])[1] || '';
const inlineScripts = [...index.matchAll(/<script\b([^>]*)>/gi)].filter(([, attrs]) => !/\bsrc\s*=/i.test(attrs));
check('index.html defines a strict Content-Security-Policy meta tag',
  !!csp && !/frame-ancestors/i.test(csp), csp ? 'present, no frame-ancestors' : 'missing');
const scriptTokens = scriptSrc.trim().split(/\s+/).filter(Boolean);
check('CSP script-src blocks inline and eval execution',
  scriptTokens.includes("'self'") && !scriptTokens.includes("'unsafe-inline'") && !scriptTokens.includes("'unsafe-eval'"),
  scriptSrc.trim() || 'missing');
check('index.html contains zero inline <script> blocks',
  inlineScripts.length === 0, `${inlineScripts.length} inline`);

// --- 5c. every css/**/*.css file is linked in index.html & precached in sw.js ---
const { listCssFiles, readAllCssSources } = require('./_css-source');
const cssFiles = listCssFiles();
const cssBad = [];
for (const rel of cssFiles) {
  const want = hashFile(rel);
  const esc = rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const linkRe = new RegExp(`<link\\b[^>]*\\brel="stylesheet"[^>]*\\bhref="\\.\\/${esc}\\?h=([0-9a-f]{10})"[^>]*>`, 'i');
  const lm = index.match(linkRe);
  if (!lm) cssBad.push(`missing <link rel="stylesheet"> in index.html: ${rel}`);
  else if (lm[1] !== want) cssBad.push(`stale index.html hash for ${rel}: ${lm[1]} != ${want}`);
  if (swHashedMap.get(rel) !== want) cssBad.push(`missing or mismatched in sw.js HASHED_ASSETS: ${rel}`);
}
check('every CSS file under css/ is linked in index.html and precached in sw.js',
  cssFiles.length > 0 && cssBad.length === 0, cssBad.slice(0, 4).join('; ') || `${cssFiles.length} file(s)`);

const css = readAllCssSources();
const cssUrls = [...css.matchAll(/url\(\s*["']?(https?:\/\/[^)"']+)/g)].map(m => m[1]);
check('CSS files load no remote fonts or images',
  cssUrls.length === 0, cssUrls.join(', '));

// Self-hosted fonts must exist and be precached.
const fontRefs = [...css.matchAll(/url\(\s*["']?\.\.\/(fonts\/[^)"']+)/g)].map(m => m[1]);
check('the self-hosted fonts are referenced', fontRefs.length > 0, `${fontRefs.length} face(s)`);
const missingFonts = fontRefs.filter(f => !fs.existsSync(path.join(ROOT, f)));
check('every font file exists on disk', missingFonts.length === 0, missingFonts.join(', '));
const unprecached = fontRefs.filter(f => !sw.includes(f));
check('every font file is in the precache list', unprecached.length === 0, unprecached.join(', '));

// --- 6. the default accent is stated in two files and must match ---
const defAccent = (app.match(/const DEFAULT_ACCENT = "([a-z]+)"/) || [])[1];
check('app.js names a default accent', !!defAccent, defAccent || 'not found');

if (defAccent) {
  const tokens = (block) => {
    const out = {};
    for (const m of block.matchAll(/(--(?:accent|accent-hover|accent-soft|on-accent))\s*:\s*([^;]+);/g)) {
      out[m[1]] = m[2].trim();
    }
    return out;
  };
  const named = (sel) => {
    const re = new RegExp(`${sel}\\[data-accent="${defAccent}"\\]\\s*\\{([^}]*)\\}`);
    const m = css.match(re);
    return m ? tokens(m[1]) : null;
  };
  const bare = css.slice(0, css.indexOf('[data-accent='));
  const lightBare = tokens(bare.slice(0, bare.indexOf('.dark')));
  const darkBare = tokens(bare.slice(bare.indexOf('.dark')));

  for (const [mode, want, got] of [
    ['light', named(':root'), lightBare],
    ['dark', named('.dark'), darkBare]
  ]) {
    if (!want) { check(`the ${defAccent} ${mode} block exists`, false); continue; }
    const differs = Object.keys(want).filter(k => got[k] && got[k] !== want[k]);
    check(`the pre-JS ${mode} accent is ${defAccent}`, differs.length === 0,
      differs.map(k => `${k}: ${got[k]} vs ${want[k]}`).join(', ') || defAccent);
  }
}

console.log(`\n${fails} failing check${fails === 1 ? '' : 's'}`);
process.exit(fails ? 1 : 0);
