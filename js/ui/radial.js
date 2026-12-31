// FitForge — Radial press-and-hold menu widget (extracted from js/app.js).
(function () {
  window.FF.register("radial", (ctx) => {
    window.FF.assertDeps("radial", ctx, ["getPrefs"]);

    const { el } = U;
    const state = {
      get prefs() { return ctx.getPrefs(); }
    };

    const RADIAL_HOLD_MS = 420;   // under ~300 and ordinary taps start firing it
    const HUB_R = 40;             // the centre disc on a ring menu
    const RADIAL_HINT_MS = 130;   // a crisp tap is over before the hint appears
    const RADIAL_SLOP = 10;       // px of movement that means "this was a scroll"
    const RADIAL_DEAD = 42;       // px around the centre that selects nothing
    const RADIAL_SWAP_MS = 170;   // how long the outgoing spokes take to leave

    function attachRadial(trigger, opts) {
      // Items may be a function when the menu has more than one level — the
      // spokes are then resolved at open time rather than frozen at attach time.
      const itemsOf = () => (typeof opts.items === "function" ? opts.items() : (opts.items || [])).filter(Boolean);
      if (!trigger || !itemsOf().length) return null;
      trigger.classList.add("has-radial");
      // A trigger inside a scroller must keep its touch-action, or a drag that
      // happens to start on it silently refuses to scroll the page. The 10px
      // slop and pointercancel do the work instead — slightly later, but a hold
      // that occasionally needs a second try beats a control that eats swipes.
      if (opts.scrollable) trigger.classList.add("radial-scrolls");

      // A deadline rather than a flag. The click that follows a hold is swallowed
      // so the control's own tap action does not also fire — but that click only
      // arrives if the pointerup lands back on the trigger, and once the menu is
      // up the scrim can take it instead. A boolean would then stay armed and eat
      // the next genuine tap, minutes later. A deadline cannot.
      let timer = null, hintTimer = null, open = null, startX = 0, startY = 0, moved = false, suppressUntil = 0;

      const clearTimer = () => {
        if (timer) { clearTimeout(timer); timer = null; }
        if (hintTimer) { clearTimeout(hintTimer); hintTimer = null; }
        hideHint();
      };
      const buzz = (ms) => { try { navigator.vibrate && navigator.vibrate(ms); } catch (_) {} };

      // close() never arms the suppression. Only a pointer sequence that began
      // on the trigger produces a click for us to swallow — a slice tap does
      // not, and arming it there left the next real tap on the control dead.
      function close() {
        if (!open) return;
        const o = open;
        open = null;
        document.removeEventListener("keydown", o.onKey, true);
        document.removeEventListener("pointermove", o.onMove, true);
        o.overlay.remove();
      }

      // The press hint. Nothing on screen says this control can be held, and for
      // the whole 420ms a hold currently gives no feedback at all — so a press
      // that stops just short feels like the app ignored you.
      //
      // A ring fills around the trigger, and past the halfway mark the slices
      // ghost outward from it. Anyone whose thumb lingers discovers the menu by
      // accident and never has to be told; anyone who taps crisply never sees it,
      // because it does not start until 130ms in.
      //
      // A trigger can bring its own progress cue (opts.holdCue): the ignition's
      // week ring sweeps in place, and drawing the generic fill ring on top of
      // it would be two clocks for one hold. The ghosts still come from here —
      // where the slices will land is this module's knowledge, not the
      // trigger's.
      let hint = null;
      function hideHint() {
        if (opts.holdCue) opts.holdCue(false);
        if (!hint) return;
        hint.remove();
        hint = null;
      }
      function showHint() {
        if (hint || open) return;
        const r = trigger.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const RING = 34, SW = 3, box = (RING + SW) * 2;
        const circ = 2 * Math.PI * RING;
        const wrap = el("div", { class: "radial-hint", "data-testid": "radial-hint", "aria-hidden": "true" });

        if (opts.holdCue) {
          opts.holdCue(true);
        } else {
          const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          svg.setAttribute("viewBox", `0 0 ${box} ${box}`);
          svg.setAttribute("class", "radial-hint-ring");
          svg.style.cssText = `left:${cx}px; top:${cy}px; width:${box}px; height:${box}px`;
          for (const [cls, extra] of [["radial-hint-track", ""], ["radial-hint-fill", `stroke-dasharray:${circ}; stroke-dashoffset:${circ}`]]) {
            const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
            c.setAttribute("cx", box / 2); c.setAttribute("cy", box / 2);
            c.setAttribute("r", RING); c.setAttribute("class", cls);
            if (extra) c.style.cssText = extra;
            svg.appendChild(c);
          }
          // The fill is the remaining hold, honestly: it starts when the hint
          // does and completes exactly when the menu opens.
          svg.querySelector(".radial-hint-fill").style.animation =
            `radialHintFill ${RADIAL_HOLD_MS - RADIAL_HINT_MS}ms linear forwards`;
          wrap.appendChild(svg);
        }

        for (const [i, p] of layout(cx, cy, itemsOf()).entries()) {
          const g = el("div", {
            class: "radial-hint-ghost",
            style: `left:${p.x}px; top:${p.y}px; animation-delay:${(RADIAL_HOLD_MS - RADIAL_HINT_MS) * 0.35 + i * 26}ms`
          }, el("span", { class: "radial-slice-ic", html: p.item.icon || "" }));
          wrap.appendChild(g);
        }
        document.body.appendChild(wrap);
        hint = wrap;
      }

      // Where the slices go. Shared by the menu and by the press hint, because a
      // hint whose ghosts point somewhere the real slices do not is worse than
      // no hint — it teaches the wrong gesture.
      //
      // Angles are measured from straight up, because up is the only direction
      // guaranteed to be free: every trigger lives in a fixed dock at the bottom
      // of the screen, so anything placed below one is under the home indicator.
      //
      // A symmetric fan is right for the centre button and wrong for everything
      // else. The dock's outer items sit ~60px from the edge, and a fan wide
      // enough to be comfortable there puts its outermost slice off-screen — so
      // the arc is fitted to the room actually available on each side and slides
      // inward when one side runs out. From the middle you get a fan; from the
      // left-hand tab you get a quarter turn opening up and to the right.
      const SLICE_HALF = 46;   // widest a slice box gets, including its label
      const EDGE = 6;
      // Past ±52° a slice stops clearing the dock — which is a fact about the
      // dock, not about radials. A trigger with room all round can open into a
      // much wider sweep, and needs to: seven 64px slices do not fit inside 104°
      // on a 390px screen at any radius, so the fan silently degraded into a row
      // of overlapping circles.
      const MAX_PHI = Number.isFinite(opts.sweep) ? opts.sweep : 52;

      /** A full ring instead of an arc.
       *
       *  An arc has to fit every slice into the angle the screen leaves above
       *  the trigger, and seven of them do not fit in 390px: the comment on
       *  MAX_PHI is the scar from finding that out. A ring has the whole 360° to
       *  spend, so seven spokes sit 51 degrees apart instead of thirty, and the
       *  radius can come in rather than being pushed out until the labels stop
       *  colliding.
       *
       *  Which leaves the middle empty, so it says what the menu is for.
       *
       *  Centred on the screen, not on the trigger. An arc hangs off whatever
       *  you pressed because it has a direction; a ring does not, and one hung
       *  off a control near the top of the screen sits high with its lower half
       *  over the content it came from. Centred, it reads as a thing in its own
       *  right and every spoke is the same reach from the middle.
       *
       *  Which does mean the centre is nowhere near the thumb, so aiming waits
       *  for real movement — see the guard in aim(). */
      function ringLayout(_cx, _cy, items) {
        const n = items.length;
        const vw = window.innerWidth || 390;
        const vh = window.innerHeight || 844;
        // Full size, whatever the menu asked for. `compact` exists because an
        // arc could not fit seven 64px slices into the angle above the trigger;
        // a ring can — seven of them need a radius of about 90 and there is 135
        // to play with — so the reason for shrinking them does not apply here.
        const ICON = 64;
        const PAD = ICON / 2 + 22;           // half a slice, plus its label
        // Enough circumference for every slice, and never so tight that the
        // centre disc touches the ring.
        const rMin = Math.max(84, (n * (ICON + 16)) / (2 * Math.PI), HUB_R + ICON / 2 + 10);
        const rMax = Math.max(rMin, Math.min(vw / 2 - EDGE - PAD, (vh - 84) / 2 - EDGE - PAD));
        const at = (r, rx, ry) => items.map((it, i) => {
          // First slice at twelve o'clock, then clockwise — the order they were
          // written in reads top-down, the way a list would.
          const phi = -Math.PI / 2 + (2 * Math.PI / n) * i;
          return { item: it, x: rx + Math.cos(phi) * r, y: ry + Math.sin(phi) * r };
        });
        // Middle of the screen, lifted clear of the dock so the lowest spoke's
        // label is not sitting on the tab bar.
        const DOCK = 84;
        const cx = vw / 2;
        const cy = (vh - DOCK) / 2;
        const place = (r) => ({
          rx: Math.max(EDGE + PAD + r, Math.min(vw - EDGE - PAD - r, cx)),
          ry: Math.max(EDGE + PAD + r, Math.min(vh - DOCK - EDGE - PAD - r, cy))
        });
        for (let r = rMin; r <= rMax + 0.01; r += 6) {
          const { rx, ry } = place(r);
          const pts = at(r, rx, ry);
          if (legibleRing(pts, ICON)) return { pts, cx: rx, cy: ry, r };
        }
        const r = rMax;
        const { rx, ry } = place(r);
        return { pts: at(r, rx, ry), cx: rx, cy: ry, r };
      }
      /** Circles apart AND labels clear, the same two failures the arc guards.
       *
       *  Circles alone looked sufficient while the slices were 48px: they touch
       *  before the labels reach anything. At 64px that reverses — "Shoulders"
       *  is wider than the circle it belongs to and lands on its neighbour while
       *  the circles are still comfortably apart. Checked in the same terms the
       *  layout renders: a slice is icon, a 6px gap, then a 16px label, the lot
       *  centred on the placed point. */
      function legibleRing(pts, ICON) {
        // LPAD: a ring label sits on a pill rather than bare text, which makes it
        // wider than the string. Modelled here or the pills touch at the radius
        // this says is fine.
        const LGAP = 6, LH = 20, LPAD = 16, H = ICON + LGAP + LH;
        const box = (p) => {
          const w = Math.max(40, String(p.item.label || "").length * 7) + LPAD;
          return {
            icon: { l: p.x - ICON / 2, r: p.x + ICON / 2, t: p.y - H / 2, b: p.y - H / 2 + ICON },
            label: { l: p.x - w / 2, r: p.x + w / 2, t: p.y + H / 2 - LH, b: p.y + H / 2 }
          };
        };
        const hits = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
        const bs = pts.map(box);
        for (let i = 0; i < pts.length; i++) {
          for (let j = 0; j < pts.length; j++) {
            if (i === j) continue;
            if (hits(bs[i].label, bs[j].icon)) return false;
            if (j > i) {
              if (hits(bs[i].label, bs[j].label)) return false;
              // Circles compared as circles: two slices offset diagonally have
              // bounding boxes that clip corners while the discs are well clear.
              if (Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) < ICON + 14) return false;
            }
          }
        }
        return true;
      }

      function layout(cx, cy, items) {
        const n = items.length;
        const natural = n === 1 ? 0 : Math.min(150, 44 * (n - 1));
        const vw = window.innerWidth || 390;

        const build = (r, vs) => {
          const roomL = Math.max(0, cx - EDGE - SLICE_HALF);
          const roomR = Math.max(0, vw - EDGE - SLICE_HALF - cx);
          const deg = (v) => Math.asin(Math.min(1, v)) * 180 / Math.PI;
          const lo = -Math.min(MAX_PHI, deg(roomL / r));
          const hi = Math.min(MAX_PHI, deg(roomR / r));
          if (hi - lo <= 0) return null;
          const span = Math.min(natural, hi - lo);
          let start = -span / 2;                    // centred on straight up...
          if (start < lo) start = lo;               // ...unless a side is short
          if (start + span > hi) start = hi - span;
          return items.map((it, i) => {
            const phi = (n === 1 ? (lo + hi) / 2 : start + (span / (n - 1)) * i) * Math.PI / 180;
            // 104 put the aimed slice, scaled up, into its neighbour's label.
            return { item: it, x: cx + Math.sin(phi) * r, y: cy + vs * Math.cos(phi) * r };
          });
        };

        // Near an edge the fan gets compressed and the slices bunch up. Angular
        // room cannot grow, but arc length can — separation is r * delta-phi, so
        // pushing the radius out is the only lever left.
        //
        // How far out is decided by the thing that actually breaks, rather than
        // by a guessed minimum gap: a slice's label is wider than its circle, so
        // it goes under the *next slice's circle* long before the circles
        // themselves touch. Boxes are modelled here in the same terms the layout
        // renders them, and the first radius where nothing covers a label wins.
        // As laid out in CSS. A seven-spoke wheel does not fit on a 390px screen
        // at full size — the widest achievable gap between adjacent centres is
        // about 62px against the 66px two 64px circles need — so a menu that big
        // asks for compact slices and gets 48px ones.
        const ICON = opts.compact ? 48 : 64, LGAP = 6, LH = 16;
        const boxes = (p) => {
          const w = Math.max(40, String(p.item.label || "").length * 7);
          return {
            icon: { l: p.x - ICON / 2, r: p.x + ICON / 2, t: p.y - (ICON + LGAP + LH) / 2, b: p.y - (ICON + LGAP + LH) / 2 + ICON },
            label: { l: p.x - w / 2, r: p.x + w / 2, t: p.y + (ICON + LGAP + LH) / 2 - LH, b: p.y + (ICON + LGAP + LH) / 2 }
          };
        };
        const overlaps = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
        const legible = (pts) => {
          const bs = pts.map(boxes);
          for (let i = 0; i < bs.length; i++) {
            for (let j = 0; j < bs.length; j++) {
              if (i === j) continue;
              if (overlaps(bs[i].label, bs[j].icon)) return false;
              if (j > i && overlaps(bs[i].label, bs[j].label)) return false;
              // Icon on icon. This was missing, and stayed invisible for as
              // long as every menu had four slices or fewer: with a short arc
              // the labels — which are wider than the circles — always collided
              // first, so the check appeared to be doing the work. At seven
              // spokes the circles overlap while the labels still clear, and one
              // slice ends up sitting on top of its neighbour, unclickable.
              //
              // Compared as circles, not boxes. Slices on an arc are offset
              // diagonally, so two circles a comfortable 50px apart still have
              // bounding boxes that clip corners — rejecting on that pushes the
              // radius out past anything that fits and lands back in the
              // degraded branch this was written to avoid.
              if (j > i && Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) < ICON + 2) return false;
            }
          }
          return true;
        };
        const vh = window.innerHeight || 844;
        const onScreen = (pts) => pts.every(p => p.y - 48 >= EDGE && p.y + 48 <= vh - EDGE);

        // Up first, always: a menu that covers the control you just pressed is
        // worse than one above it, and every trigger that existed when this was
        // written sat low enough for a fan above it to fit.
        //
        // The downward flip is back, and this time there is something that needs
        // it. The body-part dial lives at the TOP of the picker screen with
        // seven spokes; no upward arc both clears the status bar and keeps the
        // circles off each other, so it used to fall through to the degraded
        // branch and hand back an arc with two slices stacked. Trying down only
        // after up has failed keeps every existing menu exactly where it was.
        const base = opts.radius || 114;
        for (const vs of [-1, 1]) {
          for (let k = 1; k <= 2.4; k += 0.08) {
            const pts = build(base * k, vs);
            if (pts && onScreen(pts) && legible(pts)) return pts;
          }
        }
        // Nothing fully legible fits either way; take the widest arc that is
        // still on screen rather than refusing to open.
        for (const vs of [-1, 1]) {
          for (let k = 2.4; k >= 0.8; k -= 0.1) {
            const pts = build(base * k, vs);
            if (pts && onScreen(pts)) return pts;
          }
        }
        return build(base, -1) || [];
      }

      /** Draw the spokes into an overlay, reusing whatever furniture is there.
       *
       *  Split out of openMenu so that a menu with levels can repaint inside the
       *  surface it is already showing. `prev` is the open menu's own record when
       *  this is a repaint and null when it is a first paint; the ring line and
       *  the hub come from it rather than being rebuilt, because both carry an
       *  entrance animation and re-adding them replays it. */
      function paintMenu(overlay, cx, cy, prev) {
        const items = itemsOf();
        if (!items.length) return null;
        // A ring once there are enough spokes to make an arc cramped, or when a
        // menu asks for one. Three items in a full circle would be three points
        // of a triangle with a hole in the middle — worse than the fan.
        const asRing = opts.ring === true || (opts.ring !== false && items.length >= 6);
        const ring = asRing ? ringLayout(cx, cy, items) : null;
        const pts = ring ? ring.pts : layout(cx, cy, items);
        const ax = ring ? ring.cx : cx, ay = ring ? ring.cy : cy;
        // `radial-compact` depends on whether this is a ring: a ring restores
        // full-size slices even for a menu that asked to be compact, because the
        // constraint that shrank them was the arc.
        overlay.classList.toggle("radial-compact", !!(opts.compact && !ring));
        overlay.classList.toggle("radial-ring", !!ring);
        let ringline = prev ? prev.ringline : null;
        let hub = prev ? prev.hub : null;
        if (ring) {
          // The line the spokes sit on. Without it this is seven circles and a
          // word that happen to be arranged in a circle; with it, it is a dial.
          // Drawn from the same radius the layout settled on, so it cannot drift
          // away from the slices it is threading — and resized rather than
          // replaced between levels, so the dial visibly changes gear instead of
          // blinking out and back.
          if (!ringline) {
            ringline = el("div", { class: "radial-ringline", "aria-hidden": "true" });
            overlay.appendChild(ringline);
          }
          // Sized after it exists, either way. On a first paint the browser has
          // not laid it out yet, so there is nothing for the size transition to
          // run from; on a repaint that transition is the whole point.
          Object.assign(ringline.style, {
            left: `${ax}px`, top: `${ay}px`,
            width: `${ring.r * 2}px`, height: `${ring.r * 2}px`
          });
          // The empty middle, saying what the menu is for. Not a button: the
          // dead zone was always there, and this only makes it visible.
          if (!hub) {
            hub = el("div", {
              class: "radial-hub", "data-testid": "radial-hub", "aria-hidden": "true",
              style: `width:${HUB_R * 2}px; height:${HUB_R * 2}px`
            }, el("span", {}, opts.centre || "Choose"));
            overlay.appendChild(hub);
          }
          hub.style.left = `${ax}px`;
          hub.style.top = `${ay}px`;
        }
        const slices = [];
        pts.forEach(({ item: it, x, y }) => {
          const btn = el("button", {
            class: "radial-slice", type: "button", role: "menuitem",
            "data-testid": `radial-${it.key}`,
            style: `left:${x}px; top:${y}px`,
            on: { click: (e) => { e.preventDefault(); e.stopPropagation(); choose(it); } }
          },
            el("span", { class: "radial-slice-ic", html: it.icon || "", "aria-hidden": "true" }),
            el("span", { class: "radial-slice-label" }, it.label)
          );
          overlay.appendChild(btn);
          slices.push({ btn, x, y, item: it });
        });
        return { slices, ax, ay, ring: !!ring, ringline, hub };
      }

      /** Acting on a slice. A `keepOpen` item changes what the menu is showing
       *  rather than choosing from it, so it must not tear the menu down. */
      function choose(it) {
        if (it.keepOpen) { it.onPick(); relayout(); return; }
        close();
        it.onPick();
      }

      /** Repaint the spokes for a new level, in place.
       *
       *  This used to be close() plus an open() on a zero-delay timer, and it
       *  showed: the overlay came out of the document, so the scrim, the blur,
       *  the ring and every spoke vanished for a frame and the screen behind
       *  flashed through — then the whole entrance replayed from scratch. Nothing
       *  about a level change is a new menu, so nothing about it should look like
       *  one. The surface stays up, the ring resizes, and the old spokes shrink
       *  away while the new ones grow in. */
      function relayout() {
        if (!open) return;
        const o = open;
        const dying = o.slices.map((s) => s.btn);
        for (const b of dying) { b.classList.add("is-leaving"); b.tabIndex = -1; }
        const painted = paintMenu(o.overlay, o.baseX, o.baseY, o);
        // Removed after their exit has run, not before it starts.
        setTimeout(() => { for (const b of dying) b.remove(); }, RADIAL_SWAP_MS);
        if (!painted) { close(); return; }
        o.slices = painted.slices;
        o.cx = painted.ax; o.cy = painted.ay;
        o.ring = painted.ring;
        o.ringline = painted.ringline; o.hub = painted.hub;
        o.active = null;
        // The dead-zone guard measures from where the press began, and that press
        // is long over. Measuring from the new centre is what makes aiming work
        // on the second level at all.
        o.fromX = o.cx; o.fromY = o.cy;
        buzz(8);
      }

      function openMenu(cx, cy) {
        if (open) return;
        hideHint();
        const overlay = el("div", {
          class: "radial-overlay", "data-testid": "radial-overlay",
          role: "menu", "aria-label": opts.label || "Quick actions"
        });
        const scrim = el("div", { class: "radial-scrim" });
        overlay.appendChild(scrim);

        const painted = paintMenu(overlay, cx, cy, null);
        if (!painted) return;
        const { slices, ax, ay, ring } = painted;
        // Whoever gets here has found the gesture, so stop advertising it.
        if (state.prefs && !state.prefs.radialDiscovered) {
          state.prefs.radialDiscovered = true;
          Storage.setPref("radialDiscovered", true);
        }

        const onKey = (e) => {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
        };
        // Tracked on the document, not the trigger. Pointer capture is the tidy
        // way to keep moves coming once the thumb leaves the control, but it is
        // allowed to fail, and if it does the aim goes dead the moment you move
        // — which is the only thing this menu is for.
        const onMove = (e) => aim(e.clientX, e.clientY);
        document.addEventListener("keydown", onKey, true);
        document.addEventListener("pointermove", onMove, true);
        scrim.addEventListener("pointerdown", () => close());

        document.body.appendChild(overlay);
        // Aim from the ring's centre, which clamping may have moved away from
        // the thumb — and record where the press began, so aiming can wait for
        // the thumb to actually go somewhere.
        // baseX/baseY are where the menu was summoned from, kept so a repaint can
        // lay the next level out from the same origin the first one used.
        open = { overlay, slices, cx: ax, cy: ay, onKey, onMove, active: null,
          ring: !!ring, ringline: painted.ringline, hub: painted.hub,
          baseX: cx, baseY: cy, fromX: startX, fromY: startY };
        buzz(12);
      }

      // Which slice is the thumb pointing at? Angle, not proximity — the whole
      // point is that a direction is enough and the distance stops mattering.
      function aim(px, py) {
        if (!open) return;
        // On a ring the centre is wherever the ring fitted, not where the thumb
        // is, so the very first pointermove can already sit at a real angle from
        // it and pre-select a slice nobody aimed at. Aiming only starts once the
        // thumb has left where the press began.
        if (open.ring && Math.hypot(px - open.fromX, py - open.fromY) < RADIAL_DEAD) {
          if (open.active) {
            open.active = null;
            for (const s of open.slices) s.btn.classList.remove("is-aimed");
          }
          return;
        }
        const dx = px - open.cx, dy = py - open.cy;
        let pick = null;
        if (Math.hypot(dx, dy) >= RADIAL_DEAD) {
          const a = Math.atan2(dy, dx);
          let best = Infinity;
          for (const s of open.slices) {
            const sa = Math.atan2(s.y - open.cy, s.x - open.cx);
            let d = Math.abs(a - sa);
            if (d > Math.PI) d = 2 * Math.PI - d;
            if (d < best) { best = d; pick = s; }
          }
          // Beyond ~50 degrees off any slice, the thumb is not pointing at one.
          if (best > 0.9) pick = null;
        }
        if (pick === open.active) return;
        open.active = pick;
        for (const s of open.slices) s.btn.classList.toggle("is-aimed", s === pick);
        if (pick) buzz(6);
      }

      trigger.addEventListener("pointerdown", (e) => {
        if (e.button != null && e.button !== 0) return;
        // Something else can take the overlay out from under us — a re-render
        // that clears body-level layers, or a screen being torn down while the
        // menu is up. Holding a stale reference to a detached node makes the
        // next press "close" a menu that is not there and open nothing.
        if (open && !document.body.contains(open.overlay)) close();
        // Pressing the control again while its menu is up puts it away.
        if (open) { close(); suppressUntil = Date.now() + 500; return; }
        moved = false;
        startX = e.clientX; startY = e.clientY;
        clearTimer();
        // A radial that IS the primary way to choose must not cost a 420ms hold.
        // Hold is the right price for a shortcut nobody has to find; charging it
        // for the main path makes the app feel slow and makes the menu invisible
        // to anyone who was not told. Opened synchronously rather than on a 0ms
        // timer, so a quick tap cannot cancel it before it fires.
        if (opts.press) {
          const r0 = trigger.getBoundingClientRect();
          openMenu(r0.left + r0.width / 2, r0.top + r0.height / 2);
          try { trigger.setPointerCapture(e.pointerId); } catch (_) {}
          return;
        }
        hintTimer = setTimeout(showHint, RADIAL_HINT_MS);
        timer = setTimeout(() => {
          timer = null;
          const r = trigger.getBoundingClientRect();
          openMenu(r.left + r.width / 2, r.top + r.height / 2);
          try { trigger.setPointerCapture(e.pointerId); } catch (_) {}
        }, RADIAL_HOLD_MS);
      });

      // Movement before the menu opens is a scroll starting, not a hold.
      trigger.addEventListener("pointermove", (e) => {
        if (open || moved) return;
        if (Math.hypot(e.clientX - startX, e.clientY - startY) > RADIAL_SLOP) {
          moved = true;
          clearTimer();
        }
      });

      const release = (e) => {
        clearTimer();
        if (!open) return;
        try { trigger.releasePointerCapture(e.pointerId); } catch (_) {}
        // A click always follows this pointerup, whatever we do next, because
        // the press began on the trigger. Swallow it in every branch.
        suppressUntil = Date.now() + 500;
        const picked = open.active;
        if (picked) { choose(picked.item); return; }
        // Released in the dead centre. Having travelled means "I changed my
        // mind"; never having moved means the hold was the whole gesture, so
        // leave the menu up and let it be tapped.
        const travelled = Math.hypot(e.clientX - startX, e.clientY - startY) > RADIAL_DEAD;
        if (travelled) close();
      };
      trigger.addEventListener("pointerup", release);
      trigger.addEventListener("pointercancel", () => { clearTimer(); close(); });

      // A hold must never also fire the control's own tap action.
      trigger.addEventListener("click", (e) => {
        if (Date.now() >= suppressUntil) return;
        suppressUntil = 0;
        e.preventDefault(); e.stopPropagation();
      }, true);
      // Desktop and Android raise their own menu on a long press.
      trigger.addEventListener("contextmenu", (e) => e.preventDefault());

      // A handle, so a menu with a second level can reopen itself on the same
      // trigger instead of needing a second hidden one to hang off.
      return {
        open: () => {
          const r = trigger.getBoundingClientRect();
          if (open) close();
          openMenu(r.left + r.width / 2, r.top + r.height / 2);
        },
        close
      };
    }

    return { attachRadial, RADIAL_HOLD_MS, RADIAL_HINT_MS };
  });
})();
