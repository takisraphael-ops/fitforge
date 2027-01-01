// Sync per-file SHA-256 content hashes and/or bump release version across
// index.html, js/lazy.js, js/app.js, and sw.js as one atomic step.
//
// Uses only Node built-ins (fs, path, crypto, child_process) — zero dependencies.
//
//   node tools/bump.js --sync   recompute ?h=<10-hex> hashes without bumping APP_VERSION
//   node tools/bump.js --check  verify disk hashes match index.html, js/lazy.js, and sw.js
//   node tools/bump.js          bump APP_VERSION by 1, sync hashes, run version-check
//   node tools/bump.js 295      set an explicit APP_VERSION, sync hashes, run version-check
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const p = (f) => path.join(ROOT, f);
const read = (f) => fs.readFileSync(p(f), 'utf8');

const HASH_LEN = 10;
const LAZY_FILES = [
  'data/learn.js',
  'data/diet-plans.js',
  'data/meals.js',
  'data/ingredients.js'
];
const BASE_HASHED_FILES = [
  'data/diet-plans.js',
  'data/disciplines.js',
  'data/exercises.js',
  'data/ingredients.js',
  'data/learn.js',
  'data/meals.js',
  'data/progressions.js',
  'data/sessions.js',
  'js/app.js',
  'js/body-map.js',
  'js/diet-plan.js',
  'js/exercise-links.js',
  'js/ff.js',
  'js/interval-runner.js',
  'js/lazy.js',
  'js/meal-search.js',
  'js/progression.js',
  'js/splash.js',
  'js/storage.js',
  'js/utils.js'
];

function walkExt(relDir, ext) {
  const absDir = p(relDir);
  if (!fs.existsSync(absDir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const childRel = path.posix.join(relDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkExt(childRel, ext));
    } else if (entry.isFile() && entry.name.endsWith(ext)) {
      out.push(childRel);
    }
  }
  return out.sort();
}

function getCssFiles() {
  return walkExt('css', '.css');
}

function getModularFiles() {
  const jsRoot = p('js');
  if (!fs.existsSync(jsRoot)) return [];
  const files = new Set();
  for (const entry of fs.readdirSync(jsRoot, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      for (const f of walkExt(path.posix.join('js', entry.name), '.js')) files.add(f);
    }
  }
  return [...files].sort();
}

function getHashedFiles() {
  return [...new Set([...BASE_HASHED_FILES, ...getCssFiles(), ...getModularFiles()])].sort();
}

function hashFile(relPath) {
  const buf = fs.readFileSync(p(relPath));
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, HASH_LEN);
}

function replaceBlock(src, beginMarker, endMarker, body, fileLabel) {
  const bi = src.indexOf(beginMarker);
  const ei = src.indexOf(endMarker);
  if (bi < 0 || ei < 0 || ei < bi) {
    throw new Error(`missing ${beginMarker}..${endMarker} markers in ${fileLabel}`);
  }
  const lineStart = src.indexOf('\n', bi);
  const endLineStart = src.lastIndexOf('\n', ei);
  return src.slice(0, lineStart + 1) + body + src.slice(endLineStart + 1);
}

function parseListBlock(src, varName) {
  const m = src.match(new RegExp(`const ${varName} = \\[([\\s\\S]*?)\\];`));
  if (!m) return null;
  return [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]);
}

function parseLazyAssets(src) {
  const m = src.match(/const ASSETS = \{([\s\S]*?)\};/);
  if (!m) return null;
  const out = {};
  for (const row of m[1].matchAll(/"([^"]+)"\s*:\s*"([^"]+)"/g)) {
    out[row[1]] = row[2];
  }
  return out;
}

function syncHashes() {
  const hashedFiles = getHashedFiles();
  // 1. Hash lazy datasets first and update js/lazy.js so its final bytes are
  //    ready before hashing js/lazy.js itself for index.html and sw.js.
  const lazyMap = {};
  for (const f of LAZY_FILES) {
    lazyMap[f] = `./${f}?h=${hashFile(f)}`;
  }
  const lazyLines = [
    '  const ASSETS = {',
    ...LAZY_FILES.map((f, i) => `    "${f}": "${lazyMap[f]}"${i < LAZY_FILES.length - 1 ? ',' : ''}`),
    '  };'
  ].join('\n') + '\n';
  const lazySrc = read('js/lazy.js');
  const nextLazy = replaceBlock(
    lazySrc,
    '// BEGIN_LAZY_ASSETS',
    '// END_LAZY_ASSETS',
    lazyLines,
    'js/lazy.js'
  );
  if (nextLazy !== lazySrc) fs.writeFileSync(p('js/lazy.js'), nextLazy);

  // 2. Hash all tracked + modular assets (including final js/lazy.js and js/app.js bytes).
  const hashes = {};
  for (const f of hashedFiles) hashes[f] = hashFile(f);

  // 3. Rewrite stylesheet & script asset URLs in index.html to ?h=<hash>.
  let indexSrc = read('index.html');
  indexSrc = indexSrc.replace(
    /((?:src|href)="\.\/)([^"?]+)(?:\?[vh]=[0-9a-f]+)?(")/g,
    (full, pre, relPath, post) => (hashes[relPath] ? `${pre}${relPath}?h=${hashes[relPath]}${post}` : full)
  );
  fs.writeFileSync(p('index.html'), indexSrc);

  // 4. Rewrite HASHED_ASSETS in sw.js.
  const swLines = [
    'const HASHED_ASSETS = [',
    ...hashedFiles.map((f, i) => `  "./${f}?h=${hashes[f]}"${i < hashedFiles.length - 1 ? ',' : ''}`),
    '];'
  ].join('\n') + '\n';
  const swSrc = read('sw.js');
  const nextSw = replaceBlock(
    swSrc,
    '// BEGIN_HASHED_ASSETS',
    '// END_HASHED_ASSETS',
    swLines,
    'sw.js'
  );
  fs.writeFileSync(p('sw.js'), nextSw);

  return hashes;
}

function checkHashes({ quiet = false } = {}) {
  const hashedFiles = getHashedFiles();
  const cssFiles = getCssFiles();
  const modularFiles = getModularFiles();
  const requiredInIndexAndSw = [...cssFiles, 'js/ff.js', ...modularFiles];
  const problems = [];
  const expected = {};
  for (const f of hashedFiles) {
    if (!fs.existsSync(p(f))) {
      problems.push(`missing file on disk: ${f}`);
      continue;
    }
    expected[f] = hashFile(f);
  }

  // Check js/lazy.js manifest
  const lazySrc = read('js/lazy.js');
  const lazyAssets = parseLazyAssets(lazySrc);
  if (!lazyAssets) {
    problems.push('could not parse ASSETS map in js/lazy.js');
  } else {
    for (const f of LAZY_FILES) {
      const want = `./${f}?h=${expected[f]}`;
      if (lazyAssets[f] !== want) {
        problems.push(`js/lazy.js hash mismatch for ${f}: got ${lazyAssets[f] || '(missing)'}, expected ${want}`);
      }
    }
    for (const f of Object.keys(lazyAssets)) {
      if (!LAZY_FILES.includes(f)) {
        problems.push(`js/lazy.js lists unexpected key "${f}" not in LAZY_FILES`);
      }
    }
  }

  // Check sw.js HASHED_ASSETS, STATIC, SHELL
  const swSrc = read('sw.js');
  const swHashed = parseListBlock(swSrc, 'HASHED_ASSETS');
  const swStatic = parseListBlock(swSrc, 'STATIC');
  const swShell = parseListBlock(swSrc, 'SHELL');
  if (!swHashed) problems.push('could not parse HASHED_ASSETS in sw.js');
  if (!swStatic) problems.push('could not parse STATIC in sw.js');
  if (!swShell) problems.push('could not parse SHELL in sw.js');

  const swHashedMap = new Map();
  if (swHashed) {
    for (const entry of swHashed) {
      const m = entry.match(/^\.\/([^"?]+)\?h=([0-9a-f]{10})$/);
      if (!m) {
        problems.push(`sw.js HASHED_ASSETS entry lacks ?h=<10-hex>: ${entry}`);
        continue;
      }
      const [, rel, h] = m;
      if (swHashedMap.has(rel)) problems.push(`duplicate base path in sw.js HASHED_ASSETS: ${rel}`);
      swHashedMap.set(rel, h);
      if (!expected[rel]) {
        problems.push(`sw.js HASHED_ASSETS references unknown or missing file: ${rel}`);
      } else if (expected[rel] !== h) {
        problems.push(`sw.js hash stale for ${rel}: got ${h}, expected ${expected[rel]}`);
      }
    }
    for (const f of hashedFiles) {
      if (!swHashedMap.has(f)) problems.push(`sw.js HASHED_ASSETS is missing ${f}`);
    }
    for (const f of LAZY_FILES) {
      const want = expected[f];
      if (swHashedMap.get(f) !== want) {
        problems.push(`sw.js HASHED_ASSETS missing or stale lazy asset ${f}`);
      }
    }
  }

  // Check zero duplicate base paths across SHELL, STATIC, and HASHED_ASSETS.
  if (swHashed && swStatic && swShell) {
    const seenBase = new Map();
    for (const entry of [...swShell, ...swStatic, ...swHashed]) {
      const base = entry.split('?')[0];
      if (seenBase.has(base)) {
        problems.push(`duplicate base path in sw.js PRECACHE: ${base} (${seenBase.get(base)} and ${entry})`);
      }
      seenBase.set(base, entry);
    }
  }

  // Check index.html references
  const indexSrc = read('index.html');
  const staleV = [...indexSrc.matchAll(/(?:src|href)="\.\/[^"?]+\?v=\d+"/g)].map(m => m[0]);
  if (staleV.length) {
    problems.push(`index.html still uses ?v= instead of ?h=: ${staleV.join(', ')}`);
  }
  const indexRefs = [...indexSrc.matchAll(/(?:src|href)="\.\/([^"?]+)(?:\?h=([0-9a-f]+))?"/g)]
    .filter(([, rel]) => /\.(js|css)$/.test(rel));
  const indexRefSet = new Set();
  for (const [, rel, h] of indexRefs) {
    indexRefSet.add(rel);
    if (!h || h.length !== HASH_LEN) {
      problems.push(`index.html asset lacks ?h=<10-hex>: ${rel}`);
      continue;
    }
    if (!expected[rel]) {
      problems.push(`index.html references missing asset: ${rel}`);
    } else if (expected[rel] !== h) {
      problems.push(`index.html hash stale for ${rel}: got ${h}, expected ${expected[rel]}`);
    }
    if (swHashedMap.get(rel) !== h) {
      problems.push(`index.html asset ${rel}?h=${h} does not match sw.js HASHED_ASSETS`);
    }
  }
  // Ensure js/ff.js and every nested file under js/*/*.js is wired into both index.html and sw.js.
  for (const rel of requiredInIndexAndSw) {
    if (!indexRefSet.has(rel)) {
      problems.push(`modular JS file orphaned off index.html: ${rel}`);
    }
    if (!swHashedMap.has(rel)) {
      problems.push(`modular JS file orphaned off sw.js HASHED_ASSETS: ${rel}`);
    }
  }

  if (!quiet) {
    if (problems.length) {
      console.error('asset hash check failed:');
      for (const msg of problems) console.error(`  FAIL  ${msg}`);
    } else {
      console.log(`PASS  all ${hashedFiles.length} asset hashes match disk across index.html, js/lazy.js, and sw.js (0 duplicates, 0 modular orphans)`);
    }
  }
  return problems;
}

const args = process.argv.slice(2);
if (args.includes('--check')) {
  const problems = checkHashes();
  process.exit(problems.length ? 1 : 0);
}

if (args.includes('--sync')) {
  syncHashes();
  const problems = checkHashes();
  process.exit(problems.length ? 1 : 0);
}

const sw = read('sw.js');
const app = read('js/app.js');
const current = Number((sw.match(/fitforge-v(\d+)/) || [])[1]);
if (!Number.isFinite(current)) {
  console.error('could not read the current version out of sw.js');
  process.exit(1);
}

const arg = args[0];
const next = arg == null ? current + 1 : Number(arg);
if (!Number.isInteger(next) || next < 1) {
  console.error(`not a version: ${arg}`);
  process.exit(1);
}
if (next === current) {
  console.error(`already at v${current}`);
  process.exit(1);
}

// Update APP_VERSION + SW registration in js/app.js and CACHE in sw.js first,
// then compute per-file SHA-256 hashes (so js/app.js's hash reflects the new version).
const nextApp = app
  .replace(/sw\.js\?v=\d+/g, `sw.js?v=${next}`)
  .replace(/const APP_VERSION = \d+;/, `const APP_VERSION = ${next};`);
const nextSw = sw.replace(/fitforge-v\d+/g, `fitforge-v${next}`);
fs.writeFileSync(p('js/app.js'), nextApp);
fs.writeFileSync(p('sw.js'), nextSw);

syncHashes();
console.log(`v${current} -> v${next} (hashes synced)`);
const hashProblems = checkHashes();
if (hashProblems.length) process.exit(1);

console.log('');
const check = spawnSync('node', [p('tests/version-check.js')], { stdio: 'inherit' });
process.exit(check.status || 0);
