// Shared helper for static and contract tests that inspect FitForge CSS
// across all stylesheets under css/**/*.css in index.html cascade order.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CSS_ROOT = path.join(ROOT, 'css');

function walkCss(absDir, relPrefix) {
  if (!fs.existsSync(absDir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const abs = path.join(absDir, entry.name);
    const rel = path.posix.join(relPrefix, entry.name);
    if (entry.isDirectory()) out.push(...walkCss(abs, rel));
    else if (entry.isFile() && entry.name.endsWith('.css')) out.push(rel);
  }
  return out.sort();
}

function listLinkedCssFiles() {
  const indexPath = path.join(ROOT, 'index.html');
  if (!fs.existsSync(indexPath)) return [];
  const index = fs.readFileSync(indexPath, 'utf8');
  const out = [];
  const seen = new Set();
  for (const m of index.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="\.\/(css\/[^"?]+\.css)(?:\?[^"]*)?"[^>]*>/gi)) {
    const rel = m[1];
    if (!seen.has(rel)) {
      seen.add(rel);
      out.push(rel);
    }
  }
  return out;
}

function listCssFiles() {
  const onDisk = walkCss(CSS_ROOT, 'css');
  const onDiskSet = new Set(onDisk);
  const linked = listLinkedCssFiles().filter(rel => onDiskSet.has(rel));
  const linkedSet = new Set(linked);
  const unlinked = onDisk.filter(rel => !linkedSet.has(rel));
  return [...linked, ...unlinked];
}

function readAllCssSources() {
  return listCssFiles()
    .map(rel => fs.readFileSync(path.join(ROOT, rel), 'utf8'))
    .join('\n');
}

module.exports = {
  ROOT,
  listLinkedCssFiles,
  listCssFiles,
  readAllCssSources
};
