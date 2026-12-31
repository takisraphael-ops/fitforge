// Shared helper for static and contract tests that inspect FitForge app source
// across js/app.js, js/ff.js, and every nested modular file under js/*/*.js.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const JS_ROOT = path.join(ROOT, 'js');

function walkJs(absDir, relPrefix) {
  if (!fs.existsSync(absDir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const abs = path.join(absDir, entry.name);
    const rel = path.posix.join(relPrefix, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(abs, rel));
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(rel);
  }
  return out.sort();
}

function listNestedJsFiles() {
  if (!fs.existsSync(JS_ROOT)) return [];
  const out = [];
  for (const entry of fs.readdirSync(JS_ROOT, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      out.push(...walkJs(path.join(JS_ROOT, entry.name), path.posix.join('js', entry.name)));
    }
  }
  return out.sort();
}

function listAppSourceFiles() {
  const files = ['js/ff.js', ...listNestedJsFiles(), 'js/app.js'];
  return [...new Set(files)].filter(rel => fs.existsSync(path.join(ROOT, rel)));
}

function readAllAppSources() {
  return listAppSourceFiles()
    .map(rel => fs.readFileSync(path.join(ROOT, rel), 'utf8'))
    .join('\n;\n');
}

module.exports = {
  ROOT,
  listNestedJsFiles,
  listAppSourceFiles,
  readAllAppSources
};
