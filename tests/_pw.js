// Shared Playwright loader for FitForge's browser test suites.
// Resolves standard `playwright` from node_modules by default, with optional
// env-var overrides:
//   PLAYWRIGHT_MODULE_PATH              override module path passed to require()
//   FITFORGE_CHROMIUM / PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
//                                       override Chromium binary path
const pw = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');

function launchBrowser(extraOptions = {}) {
  const opts = { ...extraOptions };
  const execPath = process.env.FITFORGE_CHROMIUM
    || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (execPath && !opts.executablePath) {
    opts.executablePath = execPath;
  }
  return pw.chromium.launch(opts);
}

module.exports = {
  ...pw,
  chromium: pw.chromium,
  devices: pw.devices,
  launchBrowser
};
