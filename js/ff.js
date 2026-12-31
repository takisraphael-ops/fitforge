// FitForge — internal module registry and dependency contract bridge.
// Allows classic <script defer> modules under js/ui/ and js/modals/ to register
// factories before js/app.js initializes them with explicit ctx accessors.
(function () {
  const factories = Object.create(null);
  const initialized = Object.create(null);

  function register(name, factory) {
    if (typeof name !== "string" || !name.trim()) {
      throw new Error("FF.register: module name must be a non-empty string");
    }
    if (typeof factory !== "function") {
      throw new Error(`FF.register("${name}"): factory must be a function`);
    }
    if (Object.prototype.hasOwnProperty.call(factories, name)) {
      throw new Error(`FF.register("${name}"): module already registered`);
    }
    factories[name] = factory;
  }

  function assertDeps(name, ctx, requiredKeys) {
    if (!ctx || typeof ctx !== "object") {
      throw new Error(`FF.assertDeps("${name}"): ctx must be an object`);
    }
    const missing = [];
    for (const key of (requiredKeys || [])) {
      if (!(key in ctx) || ctx[key] === undefined) {
        missing.push(key);
      }
    }
    if (missing.length) {
      throw new Error(`FF module "${name}" missing required ctx dep(s): ${missing.join(", ")}`);
    }
  }

  function init(name, ctx) {
    if (!Object.prototype.hasOwnProperty.call(factories, name)) {
      throw new Error(`FF.init("${name}"): module is not registered`);
    }
    if (Object.prototype.hasOwnProperty.call(initialized, name)) {
      throw new Error(`FF.init("${name}"): module already initialized`);
    }
    const api = factories[name](ctx);
    initialized[name] = api;
    return api;
  }

  function list() {
    return {
      registered: Object.keys(factories),
      initialized: Object.keys(initialized)
    };
  }

  window.FF = {
    initialized,
    register,
    assertDeps,
    init,
    list
  };
})();
