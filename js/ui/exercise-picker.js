// FitForge — Exercise Picker UI widget (extracted from js/app.js).
(function () {
  window.FF.register("exercisePicker", (ctx) => {
    window.FF.assertDeps("exercisePicker", ctx, [
      "attachRadial",
      "exerciseFigureIcon",
      "exerciseFigureSvg",
      "GEAR_META",
      "GEAR_ORDER",
      "icons",
      "openCustomExerciseForm"
    ]);

    const { el, clear } = U;
    const {
      attachRadial,
      exerciseFigureIcon,
      exerciseFigureSvg,
      GEAR_META,
      GEAR_ORDER,
      icons,
      openCustomExerciseForm
    } = ctx;

    const DIAL_PRIMARY = ["chest", "back", "shoulders", "arms", "legs", "core"];

    // Multi-select exercise picker: chip filters + a grouped, scrollable list of
    // exercise cards. Tap cards to add/remove; a sticky CTA confirms the batch.
    // Reused by the start-a-workout screen, the in-workout "Add exercise" modal,
    // and the template builder.
    //   opts.onConfirm(items)   items: [{id, name}] — the batch the user chose
    //   opts.confirmLabel(n)    CTA label for n selected
    //   opts.header             { eyebrow, title, subtitle } optional big header
    //   opts.allowCustom        show the "Add custom exercise" affordance (default true)
    //   opts.customImmediate    if true, creating a custom exercise confirms it at
    //                           once (modal contexts); otherwise it joins selection
    //   opts.existingIds        Set of ids already in the workout/template (shown "Added")
    function buildExercisePickerUI(all, opts = {}) {
      const {
        onConfirm = () => {},
        confirmLabel = (n) => `Add ${n}`,
        header = null,
        allowCustom = true,
        customImmediate = false,
        wheel: isWheel = false,
        dial: useDial = false
      } = opts;
      const existing = opts.existingIds instanceof Set ? opts.existingIds : new Set(opts.existingIds || []);
      const selected = new Map(); // id -> { id, name }

      const searchI = el("input", { class: "input", placeholder: "Search exercises…",
        type: "search", "aria-label": "Search exercises to add" });
      // Body-map figure that lights up the active category's muscle group.
      const catFigure = el("div", { class: "xpick-figure", "data-testid": "xpick-figure" });
      function updateFigure() {
        clear(catFigure);
        if (activeCat) catFigure.appendChild(exerciseFigureIcon(activeCat));
      }
      const chipRow = el("div", { class: "xpick-chips", "data-testid": "xpick-chips" });
      const dotsRow = el("div", { class: "xpick-dots", "data-testid": "xpick-dots" });
      const content = el("div", { class: "xpick-content" });
      const cta = el("button", { class: "btn btn-primary btn-block xpick-cta-btn", type: "button", "data-testid": "xpick-cta" });
      const footer = el("div", { class: "xpick-cta", style: "display:none" }, cta);

      const catLabel = (c) => EXERCISE_CATEGORIES[c] || c;
      const countFor = (c) => all.filter(e => e.category === c).length;
      // One card per category that actually has exercises (custom ones included).
      const known = Object.keys(EXERCISE_CATEGORIES).filter(c => countFor(c) > 0);
      const extra = [...new Set(all.map(e => e.category).filter(c => c && !EXERCISE_CATEGORIES[c]))]
        .filter(c => countFor(c) > 0);
      const cats = [...known, ...extra];
      let activeCat = cats[0] || null;
      let pager = null; // the horizontal scroll-snap container (null while searching)
      let gearFilter = null; // null = show everything
      let tuckEl = null;     // the collapsible navigation block (dial pickers only)

      // ---- the body-part dial ----------------------------------------------
      // Choosing what to train is a two-level tree — body part, then movement —
      // and the first level is the one people already hold in their heads
      // spatially. A dial makes it a direction instead of a target in a list.
      //
      // Only the first level. `legs` alone has 19 exercises and a radial tops
      // out around eight before the labels start covering each other, so the
      // second level stays the wheel it already was.
      const dialBtn = useDial ? el("button", {
        class: "xdial", type: "button", "data-testid": "xpick-dial",
        "aria-label": "Choose a body part"
      }) : null;

      let dialLevel = 0; // 0 = body parts, 1 = everything that is not one
      function dialItems() {
        const spoke = (c) => ({
          key: `cat-${c}`, label: catLabel(c), icon: exerciseFigureSvg(c),
          onPick: () => { dialLevel = 0; scrollToCat(c); }
        });
        const primary = DIAL_PRIMARY.filter(c => cats.includes(c));
        const rest = cats.filter(c => !DIAL_PRIMARY.includes(c));
        if (dialLevel === 1) {
          return [...rest.map(spoke), {
            key: "cat-back", label: "Back", icon: icons.chevronLeft || icons.close || "←",
            keepOpen: true, onPick: () => { dialLevel = 0; }
          }];
        }
        if (!rest.length) return primary.map(spoke);
        return [...primary.map(spoke), {
          key: "cat-more", label: "More", icon: icons.dots || icons.plus,
          // A second dial rather than nine crowded spokes on the first. keepOpen
          // makes it a change of level inside the menu that is already up, not a
          // close and a reopen — see relayout().
          keepOpen: true, onPick: () => { dialLevel = 1; }
        }];
      }

      function renderDial() {
        if (!dialBtn) return;
        clear(dialBtn);
        const c = activeCat;
        const n = all.filter(e => e.category === c && matchesGear(e)).length;
        dialBtn.appendChild(el("span", { class: "xdial-fig", html: exerciseFigureSvg(c) }));
        dialBtn.appendChild(el("span", { class: "xdial-text" },
          el("span", { class: "xdial-label", "data-testid": "xdial-label" }, catLabel(c) || "Choose"),
          el("span", { class: "xdial-sub" }, `${n} exercise${n === 1 ? "" : "s"} · press to change`)
        ));
        dialBtn.appendChild(el("span", { class: "xdial-caret" }, "▾"));
      }
      const dialCtl = dialBtn ? attachRadial(dialBtn, {
        // The menu that made the ring worth building: seven spokes, and its own
        // label already says what belongs in the middle.
        press: true, label: "Choose a body part", ring: true, centre: "Choose",
        sweep: 78, compact: true,
        items: () => dialItems()
      }) : null;

      // "Create your own" lived in the chip row, which phones no longer show.
      // Beside the dial it costs no height at all.
      const customBtn = (useDial && allowCustom) ? el("button", {
        class: "xdial-custom", type: "button", "data-testid": "xchip-custom",
        title: "Create a custom exercise", "aria-label": "Create a custom exercise",
        html: icons.plus,
        on: { click: () => openCustomExerciseForm(onCustomCreated) }
      }) : null;
      const dialRow = dialBtn ? el("div", { class: "xdial-row" }, dialBtn, customBtn) : null;

      // ---- tucking ----------------------------------------------------------
      // Scrolling the list collapses the navigation above it; scrolling back up
      // brings it straight back.
      let tucked = false, tuckLock = 0;
      function setTuck(on) {
        if (!tuckEl || on === tucked || Date.now() < tuckLock) return;
        tucked = on;
        tuckEl.classList.toggle("is-tucked", on);
        // Collapsing changes the list's height, which fires another scroll event
        // — with the opposite sign, because the browser clamps scrollTop. Without
        // a settling window the row oscillates under your thumb.
        tuckLock = Date.now() + 320;
      }
      function watchTuck(list) {
        if (!useDial) return;
        let lastTop = 0;
        list.addEventListener("scroll", () => {
          const t = list.scrollTop;
          // Back at the top there is nothing to make room for.
          if (t <= 4) { lastTop = t; setTuck(false); return; }
          const d = t - lastTop;
          if (Math.abs(d) < 8) return;   // jitter, not a decision
          lastTop = t;
          if (d > 0 && t > 56) setTuck(true);
          else if (d < 0) setTuck(false);
        }, { passive: true });
      }

      // ---- kit filter -------------------------------------------------------
      // Derived from the whole library rather than the open category, so the row
      // does not reshuffle under your thumb every time you swipe a card.
      const gearsPresent = GEAR_ORDER.filter(g => all.some(e => (e.gear || []).includes(g)));
      const hasBodyweight = all.some(e => !(e.gear || []).length);
      function matchesGear(e) {
        if (!gearFilter) return true;
        if (gearFilter === "bodyweight") return !(e.gear || []).length;
        return (e.gear || []).includes(gearFilter);
      }
      const gearRow = useDial ? el("div", { class: "xpick-gear", "data-testid": "xpick-gear" }) : null;
      function renderGear() {
        if (!gearRow) return;
        clear(gearRow);
        const chip = (val, label) => el("button", {
          class: "xgear-chip" + (gearFilter === val ? " active" : ""),
          type: "button", "data-testid": `xgear-${val || "all"}`,
          on: { click: () => { gearFilter = gearFilter === val ? null : val; renderGear(); renderContent(); renderDial(); } }
        }, label);
        gearRow.appendChild(chip(null, "Any kit"));
        if (hasBodyweight) gearRow.appendChild(chip("bodyweight", "Bodyweight"));
        for (const g of gearsPresent) gearRow.appendChild(chip(g, GEAR_META[g] || g));
      }

      function onCustomCreated(ex) {
        if (customImmediate) { onConfirm([{ id: ex.id, name: ex.name }]); return; }
        all.push({ ...ex, isCustom: true });
        if (!cats.includes(ex.category) && countFor(ex.category) > 0) cats.push(ex.category);
        selected.set(ex.id, { id: ex.id, name: ex.name });
        searchI.value = "";
        renderChips();
        renderDots();
        renderContent();
        scrollToCat(ex.category);
        updateCta();
      }

      function renderChips() {
        clear(chipRow);
        if (allowCustom && !useDial) {
          chipRow.appendChild(el("button", {
            class: "xpick-chip xpick-chip-custom",
            type: "button",
            "data-testid": "xchip-custom",
            on: { click: () => openCustomExerciseForm(onCustomCreated) }
          }, el("span", { class: "xpick-chip-plus", html: icons.plus }), "Custom"));
        }
        for (const c of cats) {
          chipRow.appendChild(el("button", {
            class: "xpick-chip" + (activeCat === c ? " active" : ""),
            type: "button",
            "data-cat": c,
            "data-testid": `xchip-${c}`,
            on: { click: () => scrollToCat(c) }
          }, catLabel(c)));
        }
      }

      function renderDots() {
        clear(dotsRow);
        for (const c of cats) {
          dotsRow.appendChild(el("button", {
            class: "xpick-dot" + (activeCat === c ? " active" : ""),
            type: "button",
            "data-cat": c,
            "aria-label": catLabel(c),
            on: { click: () => scrollToCat(c) }
          }));
        }
      }

      // Glide the chip row (horizontal only) so the active chip stays centred —
      // avoids the sudden jump scrollIntoView() causes mid-swipe.
      function centerChip(chip) {
        const target = chip.offsetLeft - (chipRow.clientWidth - chip.clientWidth) / 2;
        const max = chipRow.scrollWidth - chipRow.clientWidth;
        chipRow.scrollTo({ left: Math.max(0, Math.min(max, target)), behavior: "smooth" });
      }

      function syncActive() {
        for (const chip of Array.from(chipRow.children)) {
          const on = chip.getAttribute("data-cat") === activeCat;
          chip.classList.toggle("active", on);
          if (on) centerChip(chip);
        }
        for (const dot of Array.from(dotsRow.children)) {
          dot.classList.toggle("active", dot.getAttribute("data-cat") === activeCat);
        }
        updateFigure();
        renderDial();
      }

      function panelForCat(c) {
        if (!pager) return null;
        const key = (window.CSS && CSS.escape) ? CSS.escape(c) : c;
        return pager.querySelector('.xpick-panel[data-cat="' + key + '"]');
      }

      // Index of the panel nearest the pager's viewport centre — robust to
      // panel padding/margins (don't assume panel width === pager width).
      function nearestPanelIndex() {
        if (!pager || !pager.children.length) return Math.max(0, cats.indexOf(activeCat));
        const center = pager.scrollLeft + pager.clientWidth / 2;
        let best = 0, bestDist = Infinity;
        const panels = pager.children;
        for (let i = 0; i < panels.length; i++) {
          const c = panels[i].offsetLeft + panels[i].offsetWidth / 2;
          const d = Math.abs(c - center);
          if (d < bestDist) { bestDist = d; best = i; }
        }
        return best;
      }

      function scrollToCat(c) {
        if (!cats.includes(c)) return;
        activeCat = c;
        syncActive();
        const panel = panelForCat(c);
        if (pager && panel) pager.scrollTo({ left: panel.offsetLeft, behavior: "smooth" });
        if (isWheel) setTimeout(magnifyActive, 60);
      }

      // Magnify wheel for the exercise list (start-workout only): the row nearest
      // the list's centre grows and brightens; the + on each row still selects.
      function magnifyList(listEl) {
        if (!listEl) return;
        const rect = listEl.getBoundingClientRect();
        if (!rect.height) return;
        const mid = rect.top + rect.height / 2, half = rect.height / 2;
        let closest = null, cd = Infinity;
        const rows = listEl.querySelectorAll(".xrow");
        rows.forEach(r => {
          const b = r.getBoundingClientRect();
          const d = Math.abs((b.top + b.height / 2) - mid);
          const t = Math.min(1, d / half);
          r.style.transform = `scale(${(1 - t * 0.13).toFixed(3)})`;
          r.style.opacity = (1 - t * 0.5).toFixed(2);
          if (d < cd) { cd = d; closest = r; }
        });
        rows.forEach(r => r.classList.toggle("is-center", r === closest));
      }
      function magnifyActive() {
        const panel = panelForCat(activeCat);
        if (panel) magnifyList(panel.querySelector(".xpick-panel-list"));
      }

      function rowFor(ex) {
        const isSel = selected.has(ex.id);
        const isExisting = existing.has(ex.id);
        const metaBits = [];
        if (ex.equipment) metaBits.push(el("span", { class: "xrow-equip" }, ex.equipment));
        const muscles = (ex.muscles || []).slice(0, 2).join(", ");
        if (muscles) {
          if (metaBits.length) metaBits.push(el("span", { class: "xrow-sep" }, " · "));
          metaBits.push(el("span", { class: "xrow-muscles" }, muscles));
        }
        const addBtn = el("button", {
          class: "xrow-add" + (isSel ? " added" : ""),
          type: "button",
          tabindex: "-1",
          "aria-hidden": "true",
          html: isSel ? icons.check : icons.plus
        });
        const row = el("div", {
          class: "xrow" + (isSel ? " is-selected" : "") + (isExisting ? " is-existing" : ""),
          "data-testid": `xrow-${ex.id}`
        },
          exerciseFigureIcon(ex.category),
          el("div", { class: "xrow-main" },
            el("div", { class: "xrow-name" }, ex.name,
              ex.isCustom ? el("span", { class: "chip chip-accent xrow-custom" }, "Custom") : null),
            el("div", { class: "xrow-meta" }, ...metaBits)
          ),
          isExisting ? el("span", { class: "xrow-added-label" }, "Added") : addBtn
        );
        if (!isExisting) {
          row.addEventListener("click", () => {
            if (selected.has(ex.id)) selected.delete(ex.id);
            else selected.set(ex.id, { id: ex.id, name: ex.name });
            const nowSel = selected.has(ex.id);
            row.classList.toggle("is-selected", nowSel);
            addBtn.classList.toggle("added", nowSel);
            addBtn.innerHTML = nowSel ? icons.check : icons.plus;
            updateCta();
          });
        }
        return row;
      }

      // Flat, grouped results while searching (spans every category).
      function renderSearch(q) {
        const results = el("div", { class: "xpick-results" });
        const matches = all.filter(ex => matchesGear(ex) && (
          ex.name.toLowerCase().includes(q) ||
          (ex.muscles || []).some(m => m.toLowerCase().includes(q)) ||
          (ex.equipment || "").toLowerCase().includes(q)));
        if (!matches.length) {
          results.appendChild(el("div", { class: "text-sm text-faint", style: "padding: 16px 4px" }, "No exercises found."));
          return results;
        }
        const groups = new Map();
        for (const ex of matches) {
          const c = ex.category || "other";
          if (!groups.has(c)) groups.set(c, []);
          groups.get(c).push(ex);
        }
        const ordered = [...cats.filter(c => groups.has(c)), ...[...groups.keys()].filter(c => !cats.includes(c))];
        for (const c of ordered) {
          const sec = el("div", { class: "xpick-section" });
          sec.appendChild(el("div", { class: "xpick-section-head" },
            el("span", {}, catLabel(c).toUpperCase()),
            el("span", { class: "xpick-section-count" }, String(groups.get(c).length))
          ));
          for (const ex of groups.get(c)) sec.appendChild(rowFor(ex));
          results.appendChild(sec);
        }
        return results;
      }

      // One swipeable card per category, laid out in a horizontal snap pager.
      function buildPager() {
        const p = el("div", { class: "xpick-pager", "data-testid": "xpick-pager" });
        for (const c of cats) {
          const items = all.filter(e => e.category === c && matchesGear(e));
          const list = el("div", { class: "xpick-panel-list" + (isWheel ? " is-wheel" : "") },
            items.length ? null : el("div", { class: "text-sm text-faint", style: "padding:24px 8px;text-align:center" },
              "Nothing here needs only that kit."),
            ...items.map(rowFor));
          if (isWheel) {
            let lraf = null;
            list.addEventListener("scroll", () => { if (lraf) return; lraf = requestAnimationFrame(() => { lraf = null; magnifyList(list); }); }, { passive: true });
          }
          watchTuck(list);
          const panel = el("div", { class: "xpick-panel", "data-cat": c },
            el("div", { class: "xpick-card" },
              el("div", { class: "xpick-panel-head" },
                el("span", { class: "xpick-panel-title" }, catLabel(c)),
                el("span", { class: "xpick-panel-count" }, `${items.length}`)
              ),
              list
            )
          );
          p.appendChild(panel);
        }
        // Track the swipe in real time (rAF-throttled, not debounced) so the
        // category highlight follows the finger and flips smoothly at the
        // midpoint instead of snapping after the scroll settles. Uses actual
        // panel geometry (nearest to viewport centre) rather than assuming each
        // panel is exactly the pager width.
        let scrollRAF = null;
        p.addEventListener("scroll", () => {
          if (scrollRAF) return;
          scrollRAF = requestAnimationFrame(() => {
            scrollRAF = null;
            const c = cats[nearestPanelIndex()];
            if (c && c !== activeCat) { activeCat = c; syncActive(); if (isWheel) magnifyActive(); }
          });
        }, { passive: true });
        return p;
      }

      function renderContent() {
        clear(content);
        const q = searchI.value.trim().toLowerCase();
        if (q) {
          chipRow.style.display = "none";
          catFigure.style.display = "none";
          dotsRow.style.display = "none";
          // Searching means you are reaching for the field that is inside the
          // tuck; keeping it collapsed would hide what you are typing into.
          setTuck(false);
          // Search spans every category, so the dial has nothing to say about
          // what you are looking at.
          if (dialBtn) dialBtn.style.display = "none";
          pager = null;
          content.appendChild(renderSearch(q));
          return;
        }
        chipRow.style.display = "";
        catFigure.style.display = "";
        if (dialBtn) dialBtn.style.display = "";
        if (!cats.length) {
          dotsRow.style.display = "none";
          pager = null;
          content.appendChild(el("div", { class: "text-sm text-faint", style: "padding: 16px 4px" }, "No exercises found."));
          return;
        }
        dotsRow.style.display = cats.length > 1 ? "" : "none";
        pager = buildPager();
        content.appendChild(pager);
        if (!activeCat || !cats.includes(activeCat)) activeCat = cats[0];
        syncActive();
        // Jump (no animation) to the active card once laid out.
        requestAnimationFrame(() => {
          const panel = panelForCat(activeCat);
          if (pager && panel) pager.scrollLeft = panel.offsetLeft;
          if (isWheel) {
            // Centre the first row of each list, then apply the magnify pass.
            pager.querySelectorAll(".xpick-panel-list.is-wheel").forEach(list => {
              const first = list.querySelector(".xrow");
              if (first) list.scrollTop = Math.max(0, first.offsetTop - list.clientHeight / 2 + first.offsetHeight / 2);
              magnifyList(list);
            });
          }
        });
      }

      function updateCta() {
        const n = selected.size;
        footer.style.display = n > 0 ? "" : "none";
        if (n > 0) cta.textContent = confirmLabel(n);
      }

      cta.addEventListener("click", async () => {
        if (!selected.size) return;
        await onConfirm([...selected.values()]);
      });
      searchI.addEventListener("input", U.debounce(renderContent, 120));

      const headerEl = header ? el("div", { class: "xpick-header" },
        header.eyebrow ? el("div", { class: "xpick-eyebrow" }, header.eyebrow) : null,
        header.title ? el("h2", { class: "xpick-title" }, header.title) : null,
        header.subtitle ? el("div", { class: "xpick-subtitle" }, header.subtitle) : null
      ) : null;

      // The dial is the front door. The chip row stays in the markup — it is
      // still the fastest way across on a screen with room for it — and CSS
      // drops it below 560px, where the dial and the pager already cover it.
      // The figure is redundant once the dial carries one.
      tuckEl = useDial ? el("div", { class: "xpick-tuck", "data-testid": "xpick-tuck" },
        searchI, dialRow, gearRow) : null;
      const body = el("div", { class: "xpick xpick-multi" + (useDial ? " has-dial" : "") },
        headerEl, tuckEl || searchI,
        useDial ? null : catFigure, chipRow, content, dotsRow, footer
      );

      let didInitialScroll = false;
      function refresh() {
        renderGear(); renderChips(); renderDots(); renderContent(); updateCta(); renderDial();
        // Optionally open on a specific category (e.g. a focus day's "Start").
        if (!didInitialScroll && opts.initialCat && cats.includes(opts.initialCat)) {
          didInitialScroll = true;
          requestAnimationFrame(() => requestAnimationFrame(() => scrollToCat(opts.initialCat)));
        }
      }
      return { body, refresh, focus: () => searchI.focus() };
    }

    return { buildExercisePickerUI };
  });
})();
