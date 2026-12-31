(function () {
  var s = document.getElementById("splash");
  if (!s) return;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Dismissed when the app says it's ready, not on a fixed clock. The
  // old 1400ms hold was disconnected from readiness in both directions:
  // a fast boot (~200ms) sat behind a finished animation, and a slow one
  // dropped the user onto a half-rendered page. A short floor keeps the
  // mark from strobing on fast boots; the 4s ceiling is a failsafe so a
  // crashed boot can't strand the splash forever.
  var minHold = reduce ? 250 : 700;
  var started = Date.now();
  var t;
  function done() {
    clearTimeout(t);
    s.classList.add("splash-done");
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 400);
  }
  window.__ffSplashDone = function () {
    var wait = Math.max(0, minHold - (Date.now() - started));
    setTimeout(done, wait);
  };
  t = setTimeout(done, 4000);
  s.addEventListener("click", done);
})();
