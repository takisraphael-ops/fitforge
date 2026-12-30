// Idempotent, promise-deduplicated lazy loader for secondary datasets.
// Every URL in ASSETS is still precached by sw.js on install so offline
// navigation works with zero network even immediately after install.
window.Lazy = (function () {
  "use strict";

  // BEGIN_LAZY_ASSETS (managed by tools/bump.js --sync)
  const ASSETS = {
    "data/learn.js": "./data/learn.js?h=7cdb72753a",
    "data/diet-plans.js": "./data/diet-plans.js?h=60d9efbc23",
    "data/meals.js": "./data/meals.js?h=d3c4ca5a1a",
    "data/ingredients.js": "./data/ingredients.js?h=b266b0af47"
  };
  // END_LAZY_ASSETS

  // Load order is strict within each group:
  // - data/diet-plans.js appends pattern guides onto window.LEARN_ARTICLES
  // - data/ingredients.js appends raw ingredients onto window.MEALS_DB
  const GROUPS = {
    learn: ["data/learn.js", "data/diet-plans.js"],
    dietPlans: ["data/learn.js", "data/diet-plans.js"],
    meals: ["data/meals.js", "data/ingredients.js"]
  };

  const loaded = new Set();
  const inflight = new Map();
  const groupInflight = new Map();

  function loadScript(key) {
    if (loaded.has(key)) return Promise.resolve();
    if (inflight.has(key)) return inflight.get(key);
    const url = ASSETS[key];
    if (!url) return Promise.reject(new Error(`Unknown lazy asset: ${key}`));

    const promise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = url;
      s.async = true;
      s.setAttribute("data-lazy-key", key);
      s.onload = () => {
        loaded.add(key);
        inflight.delete(key);
        resolve();
      };
      s.onerror = () => {
        inflight.delete(key);
        if (s.parentNode) s.parentNode.removeChild(s);
        reject(new Error(`Failed to load lazy asset: ${key}`));
      };
      document.head.appendChild(s);
    });
    inflight.set(key, promise);
    return promise;
  }

  function load(groupOrKey) {
    const keys = GROUPS[groupOrKey];
    if (!keys) return loadScript(groupOrKey);
    if (keys.every((k) => loaded.has(k))) return Promise.resolve();
    if (groupInflight.has(groupOrKey)) return groupInflight.get(groupOrKey);

    const promise = (async () => {
      try {
        for (const k of keys) await loadScript(k);
      } finally {
        groupInflight.delete(groupOrKey);
      }
    })();
    groupInflight.set(groupOrKey, promise);
    return promise;
  }

  function isLoaded(groupOrKey) {
    const keys = GROUPS[groupOrKey];
    if (keys) return keys.every((k) => loaded.has(k));
    return loaded.has(groupOrKey);
  }

  return { load, loadScript, isLoaded, assets: ASSETS, groups: GROUPS };
})();
