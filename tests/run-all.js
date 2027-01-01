// Run every committed check in one go.
//
// This exists because the recurring failure here was never a missing test — it
// was that nothing ran the tests. Five suites sat broken for months, driving
// UI that had been redesigned away, and the only reason anyone found out was
// a bug report about something else.
//
//   node tests/run-all.js               run static + parallel browser + serial timing suites
//   node tests/run-all.js --jobs=2      override parallel worker count (or FITFORGE_TEST_JOBS=2)
//   node tests/run-all.js --check-only  verify suite registry has no orphaned/missing files
//
// Starts a static server on 8199 (or FITFORGE_PORT) if one is not already up,
// runs static suites first, runs browser suites across a bounded worker pool,
// runs CPU/timing-sensitive suites serially, and exits non-zero if anything fails.
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.FITFORGE_PORT || 8199);

// Static checks require no browser or HTTP server.
const STATIC_SUITES = [
  { name: 'version-check', file: 'version-check.js' },
  { name: 'existence-sweep', file: 'existence-sweep.js', args: [__dirname] },
  { name: 'body-symmetry', file: 'body-symmetry.js' },
  { name: 'taxonomy', file: 'taxonomy.js' }
];

// Independent browser suites safe to run concurrently against the shared
// read-only static server (each suite uses its own Chromium process/context).
const PARALLEL_SUITES = [
  { name: 'reach-audit', file: 'reach-audit.js' },
  { name: 'quiz', file: 'quiz.js' },
  { name: 'numpad', file: 'numpad.js' },
  { name: 'set-logging', file: 'set-logging.js' },
  { name: 'round-timer', file: 'round-timer.js' },
  { name: 'muscle-map', file: 'muscle-map.js' },
  { name: 'radial', file: 'radial.js' },
  { name: 'landing', file: 'landing.js' },
  { name: 'guided', file: 'guided.js' },
  { name: 'learn', file: 'learn.js' },
  { name: 'diet-plan', file: 'diet-plan.js' },
  { name: 'macro-targets', file: 'macro-targets.js' },
  { name: 'tdee', file: 'tdee.js' },
  { name: 'units', file: 'units.js' },
  { name: 'a11y', file: 'a11y.js' },
  { name: 'progression', file: 'progression.js' },
  { name: 'strength-standards', file: 'strength-standards.js' },
  { name: 'exercise-links', file: 'exercise-links.js' },
  { name: 'disciplines', file: 'disciplines.js' },
  { name: 'browse', file: 'browse.js' },
  { name: 'scored-formats', file: 'scored-formats.js' },
  { name: 'benchmarks', file: 'benchmarks.js' },
  { name: 'complexes', file: 'complexes.js' },
  { name: 'swipe-to-log', file: 'swipe-to-log.js' },
  { name: 'dial', file: 'dial.js' },
  { name: 'robustness', file: 'robustness.js' },
  { name: 'import', file: 'import.js' },
  { name: 'finish-workout', file: 'finish-workout.js' },
  { name: 'pager', file: 'pager.js' },
  { name: 'body-figure', file: 'body-figure.js' },
  { name: 'warmup-sets', file: 'warmup-sets.js' },
  { name: 'durability', file: 'durability.js' },
  { name: 'grams', file: 'grams.js' },
  { name: 'training-quality', file: 'training-quality.js' },
  { name: 'integrity', file: 'integrity.js' },
  { name: 'home-ledger', file: 'home-ledger.js' },
  { name: 'learn-hub', file: 'learn-hub.js' },
  { name: 'records-ledger', file: 'records-ledger.js' },
  { name: 'nutrition-polish', file: 'nutrition-polish.js' },
  { name: 'past-session', file: 'past-session.js' },
  { name: 'auto-backup', file: 'auto-backup.js' },
  { name: 'backup-share', file: 'backup-share.js' },
  { name: 'sw-cache', file: 'sw-cache.js' },
  { name: 'tab-cache', file: 'tab-cache.js' },
  { name: 'modules-contract', file: 'modules-contract.js' },
  { name: 'hardening', file: 'hardening.js' },
  { name: 'css-contract', file: 'css-contract.js' }
];

// CPU- and wall-clock-sensitive suites run serially after the parallel pool
// drains so background worker contention cannot distort timings or throttling.
const SERIAL_SUITES = [
  { name: 'tab-loader', file: 'tab-loader.js' },   // wall-clock 60% hold & dismiss timings
  { name: 'nav-motion', file: 'nav-motion.js' },   // 6x CPU throttle & rAF frame ink checks
  { name: 'perf-budget', file: 'perf-budget.js' }  // 4x CPU throttle boot/tab-switch budgets
];

// Non-suite JS files intentionally allowed in tests/.
const IGNORED_FILES = new Set([
  'run-all.js',      // this test runner
  '_pw.js',          // shared Playwright loader & browser launcher helper
  '_app-source.js',  // shared app source concatenation helper for static checks
  '_css-source.js',  // shared CSS source discovery & concatenation helper
  'ink.js',          // shared coverage helper imported by nav-motion.js and pager.js
  'tap.js'           // documented reusable safeTap helper (see tests/README.md)
]);

const ALL_SUITES = [...STATIC_SUITES, ...PARALLEL_SUITES, ...SERIAL_SUITES];

function parseArgs(argv) {
  let checkOnly = false;
  let jobsRaw = process.env.FITFORGE_TEST_JOBS;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check-only') {
      checkOnly = true;
    } else if (arg.startsWith('--jobs=')) {
      jobsRaw = arg.slice('--jobs='.length);
    } else if (arg === '--jobs') {
      if (i + 1 >= argv.length) {
        console.error('error: --jobs requires a positive integer');
        process.exit(1);
      }
      jobsRaw = argv[++i];
    } else {
      console.error(`error: unknown argument "${arg}"`);
      process.exit(1);
    }
  }
  const defaultJobs = Math.min(4, Math.max(1, os.cpus().length || 1));
  const jobs = jobsRaw === undefined || jobsRaw === '' ? defaultJobs : Number(jobsRaw);
  if (!Number.isInteger(jobs) || jobs < 1) {
    console.error(`error: invalid jobs count "${jobsRaw}" (must be a positive integer)`);
    process.exit(1);
  }
  return { checkOnly, jobs };
}

function checkSuiteRegistry() {
  const onDisk = fs.readdirSync(__dirname)
    .filter(f => f.endsWith('.js'))
    .sort();
  const onDiskSet = new Set(onDisk);

  const problems = [];
  const seenFiles = new Map();
  const seenNames = new Map();
  for (const s of ALL_SUITES) {
    if (seenFiles.has(s.file)) problems.push(`duplicate suite file "${s.file}"`);
    seenFiles.set(s.file, s.name);
    if (seenNames.has(s.name)) problems.push(`duplicate suite name "${s.name}"`);
    seenNames.set(s.name, s.file);
    if (!onDiskSet.has(s.file)) problems.push(`registered suite file missing on disk: "${s.file}"`);
    if (IGNORED_FILES.has(s.file)) problems.push(`file "${s.file}" is both registered and in IGNORED_FILES`);
  }

  const orphans = onDisk.filter(f => !seenFiles.has(f) && !IGNORED_FILES.has(f));
  if (orphans.length) {
    problems.push(
      `unregistered test file(s) in tests/: ${orphans.join(', ')} ` +
      `(add to STATIC_SUITES/PARALLEL_SUITES/SERIAL_SUITES or IGNORED_FILES in tests/run-all.js)`
    );
  }

  return { problems, orphans };
}

function up() {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/index.html', timeout: 1500 },
      (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

function runSuite(suite) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const chunks = [];
    const child = spawn(
      process.execPath,
      [path.join(__dirname, suite.file), ...(suite.args || [])],
      { cwd: ROOT, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.on('data', (d) => chunks.push(d));
    child.on('error', (err) => {
      chunks.push(Buffer.from(`\nspawn error: ${err.message}\n`));
      resolve({ name: suite.name, code: 1, secs: Math.round((Date.now() - t0) / 1000), output: Buffer.concat(chunks).toString('utf8') });
    });
    child.on('close', (code) => {
      resolve({
        name: suite.name,
        code: code === null ? 1 : code,
        secs: Math.round((Date.now() - t0) / 1000),
        output: Buffer.concat(chunks).toString('utf8')
      });
    });
  });
}

function printResult(r) {
  const tag = r.code === 0 ? 'ok  ' : 'FAIL';
  console.log(`  ${tag}  ${r.name.padEnd(20)} ${String(r.secs).padStart(3)}s`);
  if (r.code !== 0) {
    console.log(`\n${'-'.repeat(60)}\n${r.name} output (exit ${r.code})\n${'-'.repeat(60)}`);
    process.stdout.write(r.output);
    if (r.output && !r.output.endsWith('\n')) process.stdout.write('\n');
    console.log(`${'-'.repeat(60)}\n`);
  }
}

async function runPool(suites, jobs, resultsByName) {
  let nextIdx = 0;
  const workerCount = Math.min(jobs, suites.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= suites.length) return;
      const res = await runSuite(suites[idx]);
      resultsByName.set(res.name, res);
      printResult(res);
    }
  });
  await Promise.all(workers);
}

(async () => {
  const { checkOnly, jobs } = parseArgs(process.argv.slice(2));
  const { problems } = checkSuiteRegistry();
  if (problems.length) {
    console.error('suite registry check failed:');
    for (const p of problems) console.error(`  FAIL  ${p}`);
    process.exit(1);
  }
  console.log(
    `ok: ${ALL_SUITES.length} suites registered ` +
    `(${STATIC_SUITES.length} static, ${PARALLEL_SUITES.length} parallel, ${SERIAL_SUITES.length} serial), ` +
    `0 orphans (${IGNORED_FILES.size} helpers ignored)`
  );
  if (checkOnly) process.exit(0);

  const wallStart = Date.now();
  const resultsByName = new Map();

  // 1. Static checks (no server/browser needed).
  console.log(`\n=== static (${STATIC_SUITES.length}) ===`);
  for (const s of STATIC_SUITES) {
    const res = await runSuite(s);
    resultsByName.set(res.name, res);
    printResult(res);
  }

  // 2. Ensure static HTTP server is available for browser suites.
  let server = null;
  const stopServer = () => {
    if (!server) return;
    const pid = server.pid;
    server = null;
    try { process.kill(-pid); } catch (_) {}
  };
  process.on('exit', stopServer);
  process.on('SIGINT', () => { stopServer(); process.exit(130); });
  process.on('SIGTERM', () => { stopServer(); process.exit(143); });

  if (!(await up())) {
    console.log(`\nstarting a static server on :${PORT}`);
    server = spawn('python3', ['-m', 'http.server', String(PORT)],
      { cwd: ROOT, stdio: 'ignore', detached: true });
    for (let i = 0; i < 20 && !(await up()); i++) await new Promise(r => setTimeout(r, 300));
    if (!(await up())) {
      console.error(`could not serve ${ROOT} on :${PORT}`);
      stopServer();
      process.exit(1);
    }
  } else {
    console.log(`\nusing the server already on :${PORT}`);
  }

  try {
    // 3. Parallel browser suites.
    console.log(`\n=== parallel browser (${PARALLEL_SUITES.length}, jobs=${jobs}) ===`);
    await runPool(PARALLEL_SUITES, jobs, resultsByName);

    // 4. Serial timing- and CPU-sensitive suites.
    console.log(`\n=== serial timing (${SERIAL_SUITES.length}) ===`);
    for (const s of SERIAL_SUITES) {
      const res = await runSuite(s);
      resultsByName.set(res.name, res);
      printResult(res);
    }
  } finally {
    stopServer();
  }

  // 5. Deterministic summary table.
  const wallSecs = Math.round((Date.now() - wallStart) / 1000);
  console.log(`\n${'='.repeat(60)}\nsummary (jobs=${jobs}, wall ${wallSecs}s)\n${'='.repeat(60)}`);
  let bad = 0;
  for (const s of ALL_SUITES) {
    const r = resultsByName.get(s.name);
    if (!r || r.code !== 0) bad++;
    const tag = r && r.code === 0 ? 'ok  ' : 'FAIL';
    const secs = r ? String(r.secs).padStart(3) : '  ?';
    console.log(`  ${tag}  ${s.name.padEnd(20)} ${secs}s`);
  }
  console.log(bad
    ? `\n${bad} of ${ALL_SUITES.length} failed (wall ${wallSecs}s)`
    : `\nall ${ALL_SUITES.length} passed (wall ${wallSecs}s)`);
  process.exit(bad ? 1 : 0);
})();
