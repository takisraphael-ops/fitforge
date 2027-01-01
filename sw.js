// Service Worker — content-hashed persistent asset cache + network-first shell.
// IMPORTANT: bump CACHE version (via `node tools/bump.js`) whenever releasing,
// and run `node tools/bump.js --sync` whenever JS/CSS/data changes so per-file
// SHA-256 hashes stay aligned across index.html, js/lazy.js, and sw.js.
const CACHE = "fitforge-v292";
const ASSET_CACHE = "fitforge-assets";

// Single canonical entry per JS/CSS/data asset (no bare + ?v= doubling).
// Unchanged hashed URLs are preserved in ASSET_CACHE across releases so an
// app-only edit never re-downloads untouched datasets or styles.
// BEGIN_HASHED_ASSETS (managed by tools/bump.js --sync)
const HASHED_ASSETS = [
  "./css/base.css?h=64358b5486",
  "./css/components.css?h=24838f03e2",
  "./css/tokens.css?h=2409307a87",
  "./css/utilities.css?h=a1f21034cf",
  "./css/views/home.css?h=50df86fb6b",
  "./css/views/library-stats.css?h=6bdd6cfaf9",
  "./css/views/nutrition.css?h=d38b046caa",
  "./css/views/workout.css?h=fb9c59ebd9",
  "./data/diet-plans.js?h=60d9efbc23",
  "./data/disciplines.js?h=663d1891d8",
  "./data/exercises.js?h=ed55ade30f",
  "./data/ingredients.js?h=b266b0af47",
  "./data/learn.js?h=7cdb72753a",
  "./data/meals.js?h=d3c4ca5a1a",
  "./data/progressions.js?h=867292e3da",
  "./data/sessions.js?h=041f1e49bd",
  "./js/app.js?h=448fa8e8f8",
  "./js/body-map.js?h=ab9153455b",
  "./js/diet-plan.js?h=4e29bfecb1",
  "./js/exercise-links.js?h=800a1f6bdc",
  "./js/ff.js?h=6d56cfceae",
  "./js/interval-runner.js?h=729039c41b",
  "./js/lazy.js?h=b0789c69af",
  "./js/meal-search.js?h=9f2a10bd2f",
  "./js/modals/profile-quiz.js?h=4cab0a095e",
  "./js/modals/settings.js?h=da4e47810c",
  "./js/progression.js?h=48a6b8c4e2",
  "./js/services/backup.js?h=96c478d01f",
  "./js/splash.js?h=24555cb18b",
  "./js/storage.js?h=7893fabbe3",
  "./js/ui/exercise-picker.js?h=23af0eba8c",
  "./js/ui/radial.js?h=2851e0f2bb",
  "./js/utils.js?h=da7c337bcd",
  "./js/views/home.js?h=110459dadb",
  "./js/views/library.js?h=9fe342df04",
  "./js/views/nutrition.js?h=9eab09c544",
  "./js/views/stats.js?h=d383394d4a",
  "./js/views/workout.js?h=73cc80e6af"
];
// END_HASHED_ASSETS

const SHELL = ["./", "./index.html"];
// Never versioned: the font binaries are content-addressed by name and change
// only if the typeface itself is replaced. styles.css references them without
// a query, so they must be cached without one.
const STATIC = [
  "./manifest.webmanifest", "./icons/icon-192.svg", "./icons/icon-512.svg",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png",
  "./fonts/inter-latin.woff2", "./fonts/inter-latin-ext.woff2"
];
const SHELL_AND_STATIC = [...SHELL, ...STATIC];
const PRECACHE = [...SHELL_AND_STATIC, ...HASHED_ASSETS];
const HASHED_SET = new Set(HASHED_ASSETS.map(u => new URL(u, self.location.href).href));

self.addEventListener("install", (e) => {
  e.waitUntil(
    Promise.all([
      caches.open(CACHE).then(c => c.addAll(SHELL_AND_STATIC)),
      caches.open(ASSET_CACHE).then(async (assets) => {
        // Fetch only newly hashed entries; unchanged files stay in ASSET_CACHE.
        const missing = [];
        for (const u of HASHED_ASSETS) {
          const hit = await assets.match(u);
          if (!hit) missing.push(u);
        }
        if (missing.length) await assets.addAll(missing);
      })
    ]).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    Promise.all([
      caches.keys().then(keys =>
        Promise.all(keys.filter(k => k !== CACHE && k !== ASSET_CACHE).map(k => caches.delete(k)))
      ),
      caches.open(ASSET_CACHE).then(async (assets) => {
        const reqs = await assets.keys();
        await Promise.all(
          reqs.filter(req => !HASHED_SET.has(req.url)).map(req => assets.delete(req))
        );
      })
    ]).then(() => self.clients.claim())
  );
});

self.addEventListener("message", (e) => {
  if (e.data === "SKIP_WAITING") self.skipWaiting();
});

// Content-hashed assets: cache-first from ASSET_CACHE (immutable by URL hash).
// Navigations / unhashed app code: network-first with a 2s timeout race.
// Static images/icons/fonts: cache-first from CACHE.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; // let cross-origin requests pass through

  // Case 1: known content-hashed asset (immutable for a given ?h=).
  if (HASHED_SET.has(url.href)) {
    e.respondWith(
      caches.open(ASSET_CACHE).then(async (assets) => {
        const cached = await assets.match(e.request);
        if (cached) return cached;
        const res = await fetch(e.request);
        if (res && res.status === 200 && res.type === "basic") {
          assets.put(e.request, res.clone());
        }
        return res;
      })
    );
    return;
  }

  const dest = e.request.destination;
  const isAppCode = ["document", "script", "style", "worker", ""].includes(dest) ||
                    url.pathname.endsWith(".html") ||
                    url.pathname.endsWith(".js") ||
                    url.pathname.endsWith(".css") ||
                    url.pathname === "/" || url.pathname === "";

  // Case 2: app shell / navigations / unhashed script or style hits.
  if (isAppCode) {
    // Network-first, but only for as long as the network deserves. Without a
    // timeout the cache was consulted ONLY after fetch rejected — so on wifi
    // you are joined to but that never routes (gyms, hotels, captive portals)
    // launch hung on the splash for the browser's own multi-tens-of-seconds
    // timeout with a complete cache sitting unused.
    const NET_MS = 2000;
    const fromNet = fetch(e.request).then(res => {
      if (res && res.status === 200 && res.type === "basic") {
        // Cache only shell/navigations in CACHE; never pollute ASSET_CACHE
        // with unhashed bare URLs or error responses.
        const isShell = dest === "document" ||
                        url.pathname === "/" ||
                        url.pathname === "" ||
                        url.pathname.endsWith(".html");
        if (isShell) {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone));
        }
      }
      return res;
    });
    e.respondWith(
      caches.match(e.request).then(async (exact) => {
        // Fall back to ignoreSearch only for non-document hits so a bare URL
        // like ./js/app.js can resolve to ./js/app.js?h=<hash> while a missing
        // file like ./js/does-not-exist.js still misses and never gets HTML.
        const cached = exact || (dest !== "document"
          ? await caches.match(e.request, { ignoreSearch: true })
          : undefined);
        if (!cached) {
          // Only a navigation may fall back to the shell. Handing index.html to a
          // <script> tag returns HTML with status 200 and yields
          // "Unexpected token '<'" and a white screen.
          return fromNet.catch(() =>
            dest === "document" ? caches.match("./index.html") : Response.error());
        }
        // We have a copy: race it. Slow network yields to cache, and the fetch
        // still completes in the background to refresh the shell for next time.
        return Promise.race([
          fromNet.catch(() => cached),
          new Promise(resolve => setTimeout(() => resolve(cached), NET_MS))
        ]);
      })
    );
  } else {
    // Case 3: cache-first for images/icons/fonts.
    e.respondWith(
      caches.match(e.request).then(cached =>
        cached || fetch(e.request).then(res => {
          if (res && res.status === 200 && res.type === "basic") {
            const clone = res.clone();
            caches.open(CACHE).then(c => c.put(e.request, clone));
          }
          return res;
        })
      )
    );
  }
});
