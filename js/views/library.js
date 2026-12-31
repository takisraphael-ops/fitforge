// FitForge — Library & Learn hub view module (extracted from js/app.js).
(function () {
  window.FF.register("library", (ctx) => {
    window.FF.assertDeps("library", ctx, [
      "getPrefs",
      "getLibraryScrollController",
      "setLibraryScrollController",
      "closeModal",
      "daysAgoLabel",
      "emptyState",
      "ensureLazy",
      "exerciseFigureIcon",
      "GEAR_META",
      "GEAR_ORDER",
      "getAllExercises",
      "getBodyweightKg",
      "icons",
      "isMobilityEx",
      "openArticle",
      "openCustomExerciseForm",
      "openExerciseDetail",
      "openModal",
      "QA_ART",
      "renderLearnSection",
      "scrollToTestId",
      "sparkline",
      "strengthLevel"
    ]);

    const { el, clear } = U;
    const {
      closeModal, daysAgoLabel, emptyState, ensureLazy, exerciseFigureIcon,
      GEAR_META, GEAR_ORDER, getAllExercises, getBodyweightKg, icons, isMobilityEx,
      openArticle, openCustomExerciseForm, openExerciseDetail, openModal,
      QA_ART, renderLearnSection, scrollToTestId, sparkline, strengthLevel
    } = ctx;
    const state = {
      get prefs() { return ctx.getPrefs(); }
    };

    const REFINE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg>';
    const BROWSE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h6M4 12h10M4 18h7"/><path d="M17 9l3 3-3 3"/></svg>';

    /** The three pillars, in the order they are offered.
     *
     *  `mobility` here and `recovery` on a session template are deliberately
     *  different words: an exercise is a stretch, a session made of stretches is
     *  a recovery day. They describe different things and are not interchangeable
     *  — see tests/taxonomy.js, which fails if anyone aligns them. */
    const PILLAR_META = {
      strength: { label: "Strength", blurb: "Lifting, by body part — plus the Olympic lifts and the complexes." },
      conditioning: { label: "Conditioning", blurb: "Cardio, metcon, boxing, and the loaded work Hyrox is made of." },
      mobility: { label: "Mobility", blurb: "Stretches to hold afterwards, and drills to move through before." }
    };
    const PILLAR_ORDER = ["strength", "conditioning", "mobility"];

    /** Split a group into its leaves only when that buys something: it has to be
     *  big enough to be worth wading through AND actually divide into more than
     *  one kind. Ten stretches that are all static stretches is not four taps
     *  better for being split; ten leg exercises spanning squat, hinge and calf
     *  is. Depth follows the content rather than the diagram. */
    const SPLIT_AT = 8;
    function browseLeaves(rows) {
      const subs = [...new Set(rows.map((e) => (e.taxon || {}).sub))];
      return (rows.length > SPLIT_AT && subs.length > 1) ? subs : null;
    }

    /** Pillar → group → leaf, one level at a time, with counts at every step and
     *  a way back. Ends by setting the library's filter and closing. */
    function openBrowseSheet(all, current, onPick) {
      const body = el("div", { "data-testid": "browse-sheet" });
      const tax = (e) => e.taxon || {};

      const row = ({ label, blurb, n, testid, onClick, here }) => el("button", {
        class: "browse-row" + (here ? " is-here" : ""), type: "button", "data-testid": testid,
        on: { click: onClick }
      },
        el("span", { class: "browse-row-main" },
          el("span", { class: "browse-row-label" }, label),
          blurb ? el("span", { class: "browse-row-blurb" }, blurb) : null),
        el("span", { class: "browse-row-n" }, String(n)),
        el("span", { class: "browse-row-chev", "aria-hidden": "true" }, "›")
      );

      const commit = (p) => { closeModal(); onPick(p); };

      function level(path) {
        clear(body);
        // Where you are, and every step of it tappable so you can go back to any
        // of them rather than only one at a time.
        const crumbs = el("div", { class: "browse-crumbs", "data-testid": "browse-crumbs" });
        const steps = [{ label: "All exercises", to: null }];
        if (path) {
          steps.push({ label: PILLAR_META[path.pillar].label, to: { pillar: path.pillar } });
          if (path.group) steps.push({ label: path.group, to: { pillar: path.pillar, group: path.group } });
        }
        steps.forEach((s, i) => {
          if (i) crumbs.appendChild(el("span", { class: "browse-sep", "aria-hidden": "true" }, "›"));
          const last = i === steps.length - 1;
          crumbs.appendChild(last
            ? el("span", { class: "browse-crumb-now" }, s.label)
            : el("button", { class: "browse-crumb-back", type: "button", on: { click: () => level(s.to) } }, s.label));
        });
        body.appendChild(crumbs);

        if (!path) {
          for (const p of PILLAR_ORDER) {
            const rows = all.filter((e) => tax(e).pillar === p);
            body.appendChild(row({
              label: PILLAR_META[p].label, blurb: PILLAR_META[p].blurb, n: rows.length,
              testid: "browse-pillar-" + p, onClick: () => level({ pillar: p })
            }));
          }
          // The escape hatch, and the honest one: browsing is a convenience, not
          // a gate, and search still ignores all of this.
          body.appendChild(el("button", {
            class: "browse-all", type: "button", "data-testid": "browse-show-all",
            on: { click: () => commit(null) }
          }, "Show the whole library"));
          return;
        }

        const inPillar = all.filter((e) => tax(e).pillar === path.pillar);
        if (!path.group) {
          const groups = [...new Set(inPillar.map((e) => tax(e).group))];
          for (const g of groups) {
            const rows = inPillar.filter((e) => tax(e).group === g);
            const leaves = browseLeaves(rows);
            body.appendChild(row({
              label: g, n: rows.length, testid: "browse-group",
              // A group that does not split has nothing to drill into, so it
              // filters immediately rather than opening a list of one thing.
              onClick: () => (leaves ? level({ pillar: path.pillar, group: g })
                : commit({ pillar: path.pillar, group: g }))
            }));
          }
          body.appendChild(el("button", {
            class: "browse-all", type: "button", "data-testid": "browse-whole-pillar",
            on: { click: () => commit({ pillar: path.pillar }) }
          }, `All ${PILLAR_META[path.pillar].label.toLowerCase()} (${inPillar.length})`));
          return;
        }

        const inGroup = inPillar.filter((e) => tax(e).group === path.group);
        for (const s of [...new Set(inGroup.map((e) => tax(e).sub))]) {
          const n = inGroup.filter((e) => tax(e).sub === s).length;
          body.appendChild(row({
            label: s, n, testid: "browse-sub",
            onClick: () => commit({ pillar: path.pillar, group: path.group, sub: s })
          }));
        }
        body.appendChild(el("button", {
          class: "browse-all", type: "button", "data-testid": "browse-whole-group",
          on: { click: () => commit({ pillar: path.pillar, group: path.group }) }
        }, `All ${path.group.toLowerCase()} (${inGroup.length})`));
      }

      // Reopening from a crumb starts where you already are, not at the top.
      level(current ? { pillar: current.pillar, group: current.sub ? current.group : null } : null);
      openModal("Browse", body, el("div", {},
        el("button", { class: "btn", on: { click: closeModal } }, "Close")));
    }

    /** One search across everything the app knows — 165+ exercises and every
        article — with the fork's two destinations as jump tiles beneath it.
        Ranking is deliberately simple: exact prefix beats word-prefix beats
        substring, and exercises outrank articles at equal score because a gym
        search is usually for a movement. */
    function buildLearnHub(allExercises) {
      const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
      const items = [];
      for (const ex of (allExercises || [])) {
        items.push({ kind: "exercise", key: ex.id, name: ex.name,
          sub: (ex.category || "").replace(/_/g, " "), n: norm(ex.name) });
      }
      for (const a of (window.LEARN_ARTICLES || [])) {
        items.push({ kind: "article", key: a.slug, name: a.title, sub: a.oneLiner || "", n: norm(a.title) });
      }
      const scoreOf = (item, q) => {
        if (item.n === q) return 5;
        if (item.n.startsWith(q)) return 4;
        if (item.n.split(" ").some(w => w.startsWith(q))) return 3;
        if (item.n.includes(q)) return 2;
        // Every query word must land somewhere for a multi-word match.
        const words = q.split(" ");
        if (words.length > 1 && words.every(w => item.n.includes(w))) return 1;
        return 0;
      };

      const input = el("input", {
        class: "input hub-search", type: "search",
        placeholder: "Search exercises and articles…",
        "data-testid": "hub-search",
        "aria-label": "Search exercises and articles"
      });
      const results = el("div", { class: "hub-results", "data-testid": "hub-results" });
      const artIcon = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 6c-2-1.6-4.5-2-8-2v14c3.5 0 6 .4 8 2 2-1.6 4.5-2 8-2V4c-3.5 0-6 .4-8 2z"/><path d="M12 6v14"/></svg>';
      const exIcon = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="9" y1="12" x2="15" y2="12"/><line x1="6.5" y1="9" x2="6.5" y2="15"/><line x1="17.5" y1="9" x2="17.5" y2="15"/></svg>';
      const renderResults = () => {
        results.innerHTML = "";
        const q = norm(input.value);
        results.classList.toggle("has-results", !!q);
        if (!q) return;
        const hits = items
          .map(it => ({ it, s: scoreOf(it, q) }))
          .filter(x => x.s > 0)
          .sort((a, b) => b.s - a.s
            || (a.it.kind === b.it.kind ? 0 : a.it.kind === "exercise" ? -1 : 1)
            || a.it.name.localeCompare(b.it.name))
          .slice(0, 8);
        if (!hits.length) {
          results.appendChild(el("div", { class: "hub-result-empty", "data-testid": "hub-no-results" },
            `Nothing matches “${input.value.trim()}” — try a muscle or a movement name`));
          return;
        }
        for (const { it } of hits) {
          results.appendChild(el("button", {
            class: "hub-result", type: "button",
            "data-testid": `hub-result-${it.kind}-${it.key}`,
            on: { click: () => {
              if (it.kind === "exercise") openExerciseDetail(it.key);
              else openArticle(it.key);
            } }
          },
            el("span", { class: `hub-result-icon is-${it.kind}`, "aria-hidden": "true", html: it.kind === "article" ? artIcon : exIcon }),
            el("span", { class: "hub-result-main" },
              el("span", { class: "hub-result-name" }, it.name),
              el("span", { class: "hub-result-sub" }, it.sub)),
            el("span", { class: "hub-result-kind" }, it.kind === "article" ? "article" : "exercise")
          ));
        }
      };
      input.addEventListener("input", renderResults);

      const tile = (testid, art, label, sub, onPick) => el("button", {
        class: "hub-tile", type: "button", "data-testid": testid,
        on: { click: onPick }
      },
        el("span", { class: "hub-tile-art", "aria-hidden": "true", html: art }),
        el("span", { class: "hub-tile-main" },
          el("span", { class: "hub-tile-label" }, label),
          el("span", { class: "hub-tile-sub" }, sub))
      );

      return el("div", { class: "learn-hub", "data-testid": "learn-hub" },
        input,
        results,
        el("div", { class: "hub-tiles" },
          tile("learn-fork-centre", QA_ART.learn, "Learning Centre",
            "Why the training works", () => scrollToTestId("learn-section")),
          tile("learn-fork-bodymap", QA_ART.bodymap, "Body map",
            "Tap a muscle for its exercises", () => scrollToTestId("body-map"))
        )
      );
    }

    async function renderLibrary(view) {
      const [all] = await Promise.all([getAllExercises(), ensureLazy("learn")]);
      const bwKg = await getBodyweightKg();
      const workouts = await Storage.getWorkouts();

      // Per-exercise personal stats from completed sessions: how often, how
      // recently, your best, and an estimated-1RM trend for the mini sparkline.
      const exStats = {};
      const doneWorkouts = workouts.filter(w => w.completedAt).sort((a, b) => a.startedAt - b.startedAt);
      for (const w of doneWorkouts) {
        const seen = new Set();
        for (const entry of (w.exercises || [])) {
          const id = entry.exerciseId;
          if (!id) continue;
          let s = exStats[id];
          if (!s) s = exStats[id] = { sessions: 0, lastDate: null, bestWeight: 0, bestE1RM: 0, maxDuration: 0, maxDistance: 0, maxSeconds: 0, series: [] };
          if (!seen.has(id)) { s.sessions++; seen.add(id); }
          s.lastDate = w.date; // chronological → last assignment is the most recent
          let sessionBestE1RM = 0;
          for (const set of (entry.sets || [])) {
            if (!set.done || U.isWarmup(set)) continue;
            if (set.weight != null && set.reps) {
              const e = U.epley(set.weight, set.reps);
              if (e > sessionBestE1RM) sessionBestE1RM = e;
              if (e > s.bestE1RM) s.bestE1RM = e;
              if (set.weight > s.bestWeight) s.bestWeight = set.weight;
            }
            if (set.durationMin > s.maxDuration) s.maxDuration = set.durationMin;
            if (set.distanceKm > s.maxDistance) s.maxDistance = set.distanceKm;
            if (set.seconds > s.maxSeconds) s.maxSeconds = set.seconds;
          }
          if (sessionBestE1RM > 0) s.series.push(Math.round(sessionBestE1RM));
        }
      }
      const prLabelFor = (s) => {
        if (!s) return null;
        if (s.bestWeight > 0) return U.formatWeight(s.bestWeight, { space: false, round: true });
        if (s.maxDistance > 0) return U.formatDistance(s.maxDistance).replace(" ", "");
        if (s.maxDuration > 0) return `${Math.round(s.maxDuration)}m`;
        return null;
      };
      let sortMode = "az"; // az | recent | most | untried
      const prTrophy = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 3h12v2h3v3a4 4 0 0 1-4 4h-.4A6 6 0 0 1 13 15.9V18h3v2H8v-2h3v-2.1A6 6 0 0 1 7.4 12H7a4 4 0 0 1-4-4V5h3V3zm0 4H5v1a2 2 0 0 0 1 1.7V7zm12 0v2.7A2 2 0 0 0 19 8V7h-1z"/></svg>';

      // Zone counts + recent-training heat (last 14 days of completed sets)
      const zoneCounts = (window.BodyMap && BodyMap.countByZone)
        ? BodyMap.countByZone(all)
        : {};
      // Also keep category counts for chip badges / fallback
      for (const ex of all) {
        const c = ex.category || "full_body";
        zoneCounts[c] = (zoneCounts[c] || 0); // ensure keys exist; fine counts already set
      }
      // Ensure coarse category counts equal library category sizes
      const catCounts = {};
      for (const ex of all) {
        const c = ex.category || "full_body";
        catCounts[c] = (catCounts[c] || 0) + 1;
      }
      // Overlay coarse counts onto zoneCounts for chip-driven zones
      for (const [c, n] of Object.entries(catCounts)) zoneCounts[c] = n;

      const byId = new Map(all.map(e => [e.id, e]));
      // Two heat models, kept separate on purpose: mixing stretch reps into
      // training heat would make a well-stretched muscle read as "trained hard".
      const hasBodyMap = !!(window.BodyMap && BodyMap.heatFromWorkouts);
      const heat = hasBodyMap
        ? BodyMap.heatFromWorkouts(workouts, byId, 14, { include: (e) => !isMobilityEx(e) })
        : {};
      const stretchHeat = hasBodyMap
        ? BodyMap.heatFromWorkouts(workouts, byId, 14, { include: isMobilityEx })
        : {};
      // "Needs attention" = trained hard but barely stretched. Zones you've
      // hammered and neglected score highest; untrained zones stay cool.
      const attentionHeat = (() => {
        const out = {};
        const zoneIds = Object.keys((window.BodyMap && BodyMap.ZONES) || {});
        for (const id of zoneIds) {
          const trained = heat[id] || 0;              // 0–1, normalised training volume
          const stretched = stretchHeat[id] || 0;     // 0–1, normalised mobility volume
          const score = Math.max(0, trained * (1 - stretched));
          out[id] = score;
          out[id + "_sets"] = stretchHeat[id + "_sets"] || 0;
        }
        return out;
      })();
      let mapMode = "training"; // "training" | "mobility"

      // activeZone: "all" | zone id (chest, quads, lats, …) | coarse category id
      let activeZone = "all";
      let bodyMapApi = null;

      function syncChips() {
        // Chip highlights the parent category when a fine zone is active
        let chipId = "all";
        if (activeZone !== "all") {
          const z = window.BodyMap && BodyMap.ZONES && BodyMap.ZONES[activeZone];
          chipId = z ? z.category : activeZone;
        }
        filterRow.querySelectorAll(".filter-chip").forEach(chip => {
          const id = chip.getAttribute("data-cat");
          chip.classList.toggle("active", id === chipId);
        });
      }

      function setFromMap(sel) {
        if (sel && sel.heatOnly) return; // heat toggle only — no filter change
        activeZone = (sel && sel.zoneId) || "all";
        // Same rule as the retired chips: the figure and the browse tree are one
        // axis, so choosing on the figure clears the tree.
        if (activeZone !== "all" && browsePath) { browsePath = null; renderBrowseBar(); }
        syncChips();
        refresh(true);
      }

      function setFromChip(cat, keepBrowse) {
        activeZone = cat || "all";
        // The other half of the rule in setBrowsePath: these are two views of
        // one axis, so choosing on either clears the other. `keepBrowse` is how
        // setBrowsePath resets the chips without bouncing straight back.
        if (!keepBrowse && cat && cat !== "all" && browsePath) { browsePath = null; renderBrowseBar(); }
        syncChips();
        if (bodyMapApi) bodyMapApi.setActive(activeZone);
        refresh(true);
      }

      // The hub. Learn used to open with a full-screen two-button fork — a
      // question where a library should be. Now the tab lands here: one search
      // across everything the app knows, two jump tiles that keep the fork's
      // destinations (and its testids — they are the same two doors), then the
      // reading and the exercise library exactly where they always were.
      view.appendChild(el("h1", { class: "sr-only" }, "Learn"));
      view.appendChild(buildLearnHub(all));
      view.appendChild(renderLearnSection());
      view.appendChild(el("div", { class: "learn-divider" },
        el("span", {}, "Exercise library")));

      // Interactive body map (front / back SVG, fine zones + heat)
      if (window.BodyMap && typeof window.BodyMap.create === "function") {
        bodyMapApi = window.BodyMap.create({
          activeZone,
          counts: zoneCounts,
          heat,
          heatEnabled: true,
          onSelect: setFromMap,
          // Default the figure to the profile's sex; an explicit choice wins.
          sex: state.prefs.bodyMapSex || (state.prefs.sex === "female" ? "female" : "male"),
          onSexChange: async (v) => {
            state.prefs.bodyMapSex = v;
            await Storage.setPref("bodyMapSex", v);
          }
        });
        view.appendChild(bodyMapApi.el);

        // Training / Mobility switch — same map, two readings of it.
        const modeCaption = el("div", { class: "map-mode-caption", "data-testid": "map-mode-caption" });
        // Mobility heat is trained × (1 − stretched). With nothing stretched
        // that is trained × 1 — the training map, to the pixel. The switch then
        // does nothing whatsoever while the caption goes on claiming a second
        // reading, and since most people log no stretching at all that is the
        // usual state of this control rather than an edge case. Say it.
        const stretchedZones = Object.keys(stretchHeat)
          .filter(k => !k.endsWith("_sets") && stretchHeat[k] > 0).length;
        const setMapMode = (m) => {
          mapMode = m;
          modeRow.querySelectorAll(".map-mode-btn").forEach(b =>
            b.classList.toggle("active", b.getAttribute("data-mode") === m));
          bodyMapApi.setHeat(m === "mobility" ? attentionHeat : heat);
          const flat = m === "mobility" && !stretchedZones;
          modeCaption.textContent = m !== "mobility"
            ? "Warm = trained most in the last 14 days."
            : (flat
              ? "No mobility work logged in the last 14 days, so nothing is discounted here and this is the same map as Training. Log some stretching and the zones you cover will cool down."
              : "Warm = trained hard but barely stretched — mobility work needed here.");
          modeCaption.classList.toggle("is-flat", flat);
          modeCaption.setAttribute("data-flat", flat ? "1" : "0");
        };
        const modeRow = el("div", { class: "map-mode", "data-testid": "map-mode" },
          el("button", { class: "map-mode-btn active", type: "button", "data-mode": "training", "data-testid": "map-mode-training", on: { click: () => setMapMode("training") } }, "Training"),
          el("button", { class: "map-mode-btn", type: "button", "data-mode": "mobility", "data-testid": "map-mode-mobility", on: { click: () => setMapMode("mobility") } }, "Mobility")
        );
        view.appendChild(modeRow);
        view.appendChild(modeCaption);
        setMapMode("training");
      }

      // Muscle-balance nudge — a neglected major group over the last 14 days.
      (function balanceNudge() {
        const MAJORS = { chest: "Chest", back: "Back", shoulders: "Shoulders", arms: "Arms", legs: "Legs", core: "Core" };
        const cut = new Date(); cut.setDate(cut.getDate() - 14);
        const cutIso = cut.toISOString().slice(0, 10);
        const cnt = {}; for (const k in MAJORS) cnt[k] = 0;
        let total = 0;
        for (const w of doneWorkouts) {
          if (w.date < cutIso) continue;
          for (const entry of (w.exercises || [])) {
            const ex = byId.get(entry.exerciseId); if (!ex || !(ex.category in cnt)) continue;
            const done = U.workingSets(entry.sets).length;
            cnt[ex.category] += done; total += done;
          }
        }
        if (total < 8) return; // not enough recent training to judge fairly
        const ordered = Object.keys(MAJORS).map(k => ({ k, n: cnt[k] })).sort((a, b) => b.n - a.n);
        const top = ordered[0], low = ordered[ordered.length - 1];
        if (!top.n) return;
        if (low.n > 0 && low.n >= top.n * 0.5) return; // reasonably balanced — don't nag
        view.appendChild(el("button", { class: "balance-nudge", type: "button", "data-testid": "balance-nudge", on: { click: () => setFromChip(low.k) } },
          el("span", { class: "balance-ic", html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3-9 4 18 3-9h4"/></svg>' }),
          el("span", { class: "balance-main" },
            el("span", { class: "balance-title" }, `${MAJORS[low.k]} is quiet this week`),
            el("span", { class: "balance-sub" }, `${MAJORS[top.k]} leads with ${top.n} set${top.n === 1 ? "" : "s"} · ${MAJORS[low.k]} ${low.n === 0 ? "none yet" : low.n + " set" + (low.n === 1 ? "" : "s")}`)),
          el("span", { class: "balance-cta" }, `Show ${MAJORS[low.k]}`)
        ));
      })();

      const controls = el("div", { class: "library-controls" });
      const searchInput = el("input", { class: "input", placeholder: "Search exercises…", id: "lib-search",
        type: "search", "aria-label": "Search the exercise library" });
      controls.appendChild(searchInput);
      view.appendChild(controls);

      // ---- browse by pillar ------------------------------------------------
      // The chips below ask "which body part". This asks "what kind of training",
      // which is the question the chips cannot ask at all: a hamstring stretch is
      // filed under mobility and so never appears under legs, and vice versa.
      //
      // It is a drill-down rather than a fourth row of chips because the page
      // already has three, and the complaint that started this was that there is
      // too much to wade through — adding another row would have been answering
      // it with more of the cause.
      let browsePath = null;   // { pillar, group?, sub? }
      const browseBar = el("div", { class: "browse-bar", "data-testid": "browse-bar" });

      const taxOf = (ex) => ex.taxon || {};
      const inPath = (ex) => {
        if (!browsePath) return true;
        const t = taxOf(ex);
        if (t.pillar !== browsePath.pillar) return false;
        if (browsePath.group && t.group !== browsePath.group) return false;
        if (browsePath.sub && t.sub !== browsePath.sub) return false;
        return true;
      };
      const pathLabel = (p) => [PILLAR_META[p.pillar].label, p.group, p.sub].filter(Boolean).join(" › ");

      function setBrowsePath(p) {
        browsePath = p;
        // Body part and browse group are two views of one axis, so only one can
        // be on. Left composing, "chest" plus "Legs › Squat" is an empty grid
        // and no way to see why.
        if (p && activeZone !== "all") setFromChip("all", true);
        renderBrowseBar();
        refresh(true);
      }

      function renderBrowseBar() {
        clear(browseBar);
        if (!browsePath) {
          browseBar.appendChild(el("button", {
            class: "browse-open", type: "button", "data-testid": "browse-open",
            on: { click: () => openBrowseSheet(all, browsePath, setBrowsePath) }
          },
            el("span", { class: "browse-open-ic", html: BROWSE_ICON }),
            el("span", {}, "Browse by type"),
            el("span", { class: "browse-open-hint" }, "strength · conditioning · mobility")));
          return;
        }
        browseBar.appendChild(el("button", {
          class: "browse-crumb", type: "button", "data-testid": "browse-crumb",
          title: "Change what you are browsing",
          on: { click: () => openBrowseSheet(all, browsePath, setBrowsePath) }
        },
          el("span", { class: "browse-crumb-ic", html: BROWSE_ICON }),
          el("span", { class: "browse-crumb-text" }, pathLabel(browsePath)),
          el("span", { class: "browse-crumb-n" }, String(all.filter(inPath).length))));
        browseBar.appendChild(el("button", {
          class: "browse-clear", type: "button", "data-testid": "browse-clear",
          "aria-label": "Show the whole library again", title: "Show the whole library again",
          html: icons.x, on: { click: () => setBrowsePath(null) }
        }));
      }
      // Browse and Refine are a pair — one narrows by what a thing is, the other
      // by what it needs and how it is trained — so they are one panel with a
      // divider rather than two dashed rows that happen to be stacked. Two
      // identical dashed outlines read as two leftovers.
      const filterPanel = el("div", { class: "libfilters", "data-testid": "library-filters" });
      renderBrowseBar();
      filterPanel.appendChild(browseBar);

      // Body-part chips — the fallback, not a fixture.
      //
      // Retired from the normal page. The figure above does the same job better:
      // both set `activeZone`, and the map can say "lats" where a chip could only
      // say "back". Keeping both meant two controls for one filter and a fourth
      // row to scroll past, which is the thing this rework set out to remove.
      // Cardio and boxing moved to Browse › Conditioning, which covers them
      // exactly; full_body is gone on purpose, since a bucket for everything the
      // body-part axis could not describe is what started all this.
      //
      // But the map is not guaranteed: body-map.js can fail to load, and then
      // the library would have no body-part filter at all. So the row still
      // renders in that case, and only in that case.
      const filterRow = el("div", { class: "filter-row", "data-testid": "cat-chip-row" });
      const canDrawMap = !!(window.BodyMap && typeof window.BodyMap.create === "function");
      if (!canDrawMap) {
        const cats = ["all", ...Object.keys(EXERCISE_CATEGORIES)];
        for (const c of cats) {
          const chip = el("button", {
            class: "filter-chip" + (c === "all" ? " active" : ""),
            "data-cat": c,
            on: { click: () => setFromChip(c) }
          }, c === "all" ? "All" : EXERCISE_CATEGORIES[c]);
          filterRow.appendChild(chip);
        }
        view.appendChild(filterRow);
      }

      // ---- refine: gear and discipline -------------------------------------
      // Both cut across the browse tree rather than sitting inside it, which is
      // the point. A back squat lives at Strength › Legs › Squat and is also
      // half of CrossFit; 26 exercises are used by conditioning workouts while
      // being strength movements. The tree can only give each of them one home,
      // so these two make them findable from the other direction.
      //
      // Behind one line rather than two rows of chips, for the same reason the
      // browse is: the page had four rows and the complaint was that there is
      // too much to wade through.
      let activeDiscipline = null;
      let activeGear = null;
      const refineBar = el("div", { class: "refine-bar", "data-testid": "refine-bar" });
      const discNote = el("div", { class: "disc-note text-xs text-faint", "data-testid": "discipline-note" });
      discNote.style.display = "none";

      const disciplineIds = (id) => {
        const d = (window.DISCIPLINES || []).find((x) => x.id === id);
        return d ? new Set(d.exercises) : null;
      };
      // Only offer kit the library actually has more than a token amount of.
      // A chip that narrows 165 exercises to one is a chip that wastes a tap.
      const gearCounts = {};
      for (const ex of all) for (const g of (ex.gear || [])) {
        if (g !== "none") gearCounts[g] = (gearCounts[g] || 0) + 1;
      }
      const gearOptions = GEAR_ORDER.filter((g) => (gearCounts[g] || 0) >= 3);

      const refineCount = () => (activeDiscipline ? 1 : 0) + (activeGear ? 1 : 0);

      function renderRefineBar() {
        clear(refineBar);
        const n = refineCount();
        refineBar.appendChild(el("button", {
          class: "refine-open" + (n ? " is-on" : ""), type: "button", "data-testid": "refine-open",
          on: { click: openRefineSheet }
        },
          el("span", { class: "refine-ic", html: REFINE_ICON }),
          el("span", {}, "Equipment & discipline"),
          n ? el("span", { class: "refine-n", "data-testid": "refine-count" }, String(n))
            : el("span", { class: "refine-hint" }, `${gearOptions.length} kinds of kit`)));
        if (n) {
          refineBar.appendChild(el("button", {
            class: "browse-clear", type: "button", "data-testid": "refine-clear",
            "aria-label": "Clear equipment and discipline", title: "Clear equipment and discipline",
            html: icons.x,
            on: { click: () => { activeDiscipline = null; activeGear = null; syncDiscNote(); renderRefineBar(); refresh(true); } }
          }));
        }
      }

      function syncDiscNote() {
        const sel = (window.DISCIPLINES || []).find((x) => x.id === activeDiscipline);
        clear(discNote);
        if (sel) {
          discNote.appendChild(el("span", {}, sel.blurb));
          // The honest bit: say what the library does not cover, rather than
          // letting fifteen Hyrox exercises imply Hyrox is fifteen exercises.
          if (sel.missing) discNote.appendChild(el("span", { class: "disc-missing" }, " " + sel.missing));
        }
        discNote.style.display = sel ? "" : "none";
      }

      function openRefineSheet() {
        const body = el("div", { "data-testid": "refine-sheet" });
        const section = (label, hint) => {
          body.appendChild(el("div", { class: "refine-head" },
            el("span", {}, label), hint ? el("span", { class: "refine-head-hint" }, hint) : null));
          const row = el("div", { class: "filter-row refine-row" });
          body.appendChild(row);
          return row;
        };

        const gearRow = section("Equipment", "what you have to hand");
        const paintGear = () => gearRow.querySelectorAll(".filter-chip").forEach((c) => {
          const on = c.getAttribute("data-gear") === (activeGear || "");
          c.classList.toggle("active", on);
          c.setAttribute("aria-pressed", on ? "true" : "false");
        });
        for (const g of gearOptions) {
          gearRow.appendChild(el("button", {
            class: "filter-chip", type: "button", "data-gear": g, "data-testid": "refine-gear-" + g,
            "aria-pressed": "false",
            on: { click: () => {
              activeGear = activeGear === g ? null : g;
              paintGear(); renderRefineBar(); refresh(true);
            } }
          }, `${GEAR_META[g] || g} · ${gearCounts[g]}`));
        }
        paintGear();

        if ((window.DISCIPLINES || []).length) {
          const discRow = section("Discipline", "how it is trained");
          const paintDisc = () => discRow.querySelectorAll(".filter-chip").forEach((c) => {
            const on = c.getAttribute("data-disc") === (activeDiscipline || "");
            c.classList.toggle("active", on);
            c.setAttribute("aria-pressed", on ? "true" : "false");
          });
          for (const d of window.DISCIPLINES) {
            discRow.appendChild(el("button", {
              class: "filter-chip disc-chip", type: "button",
              "data-disc": d.id, "data-testid": "disc-" + d.id, title: d.blurb,
              "aria-pressed": "false",
              on: { click: () => {
                activeDiscipline = activeDiscipline === d.id ? null : d.id;
                paintDisc(); syncDiscNote(); renderRefineBar(); refresh(true);
              } }
            }, `${d.label} · ${d.exercises.length}`));
          }
          paintDisc();
        }

        openModal("Refine", body, el("div", {},
          el("button", {
            class: "btn", "data-testid": "refine-sheet-clear",
            on: { click: () => { activeDiscipline = null; activeGear = null; syncDiscNote(); renderRefineBar(); refresh(true); closeModal(); } }
          }, "Clear"),
          el("button", { class: "btn btn-primary", on: { click: closeModal } }, "Done")), { raised: true });
      }

      renderRefineBar();
      filterPanel.appendChild(refineBar);
      view.appendChild(filterPanel);
      view.appendChild(discNote);

      // Sort control — order the library by your training relationship.
      const SORTS = [
        { id: "az", label: "A–Z" },
        { id: "recent", label: "Recent" },
        { id: "most", label: "Most trained" },
        { id: "untried", label: "Untried" }
      ];
      const sortRow = el("div", { class: "library-sort" });
      for (const s of SORTS) {
        sortRow.appendChild(el("button", {
          class: "sort-chip" + (s.id === sortMode ? " active" : ""), "data-sort": s.id,
          on: { click: () => {
            sortMode = s.id;
            sortRow.querySelectorAll(".sort-chip").forEach(c => c.classList.toggle("active", c.getAttribute("data-sort") === sortMode));
            refresh(true);
          } }
        }, s.label));
      }
      view.appendChild(sortRow);

      // Custom exercise button
      view.appendChild(el("button", { class: "btn btn-block mb-8", on: { click: openCustomExerciseForm } },
        el("span", { html: icons.plus }), "Add custom exercise"
      ));

      const grid = el("div", { class: "exercise-wheel", "data-testid": "exercise-wheel" });
      view.appendChild(grid);

      // Magnify wheel: the card nearest the wheel's centre grows and brightens,
      // neighbours shrink and fade. Runs on scroll (of the wheel and the page).
      function applyMagnify() {
        if (!grid.isConnected) { scrollAc.abort(); return; }
        const rect = grid.getBoundingClientRect();
        if (!rect.height) return;
        const mid = rect.top + rect.height / 2;
        const half = rect.height / 2;
        const cards = grid.querySelectorAll(".exercise-card");
        let closest = null, closestD = Infinity;
        cards.forEach(card => {
          const r = card.getBoundingClientRect();
          const d = Math.abs((r.top + r.height / 2) - mid);
          const t = Math.min(1, d / half);
          card.style.transform = `scale(${(1 - t * 0.17).toFixed(3)})`;
          card.style.opacity = (1 - t * 0.58).toFixed(2);
          if (d < closestD) { closestD = d; closest = card; }
        });
        cards.forEach(c => c.classList.toggle("is-center", c === closest));
        // Spin the wheel and the figure lights up with whatever the centred
        // lift works — primary movers solid, assistance faint.
        if (bodyMapApi && typeof bodyMapApi.setPreview === "function") {
          const id = closest && closest.getAttribute("data-ex-id");
          bodyMapApi.setPreview(id ? (byId.get(id) || null) : null);
        }
      }
      let magRAF = null;
      const scheduleMagnify = () => {
        if (!view.isConnected || magRAF) return;
        magRAF = requestAnimationFrame(() => {
          magRAF = null;
          if (view.isConnected) applyMagnify();
        });
      };
      grid.addEventListener("scroll", scheduleMagnify, { passive: true });
      const scrollAc = new AbortController();
      const prevScrollController = ctx.getLibraryScrollController();
      if (prevScrollController) prevScrollController.abort();
      ctx.setLibraryScrollController(scrollAc);
      window.addEventListener("scroll", scheduleMagnify, { passive: true, signal: scrollAc.signal });

      function matchesActiveZone(ex) {
        if (!activeZone || activeZone === "all") return true;
        if (window.BodyMap && typeof BodyMap.exerciseMatchesZone === "function") {
          // Known zone (fine or coarse)
          if (BodyMap.ZONES && BodyMap.ZONES[activeZone]) {
            return BodyMap.exerciseMatchesZone(ex, activeZone);
          }
        }
        // Fallback: plain category chip (cardio / full_body)
        return ex.category === activeZone;
      }

      function refresh(stagger = false) {
        const q = searchInput.value.trim().toLowerCase();
        clear(grid);
        const discSet = activeDiscipline ? disciplineIds(activeDiscipline) : null;
        const filtered = all.filter(ex => {
          if (!inPath(ex)) return false;
          if (!matchesActiveZone(ex)) return false;
          if (discSet && !discSet.has(ex.id)) return false;
          if (activeGear && !(ex.gear || []).includes(activeGear)) return false;
          if (!q) return true;
          return ex.name.toLowerCase().includes(q) ||
                 (ex.muscles || []).some(m => m.toLowerCase().includes(q)) ||
                 (ex.equipment || "").toLowerCase().includes(q);
        });
        // Sort by the user's training relationship.
        filtered.sort((a, b) => {
          const sa = exStats[a.id], sb = exStats[b.id];
          const na = a.name.localeCompare(b.name);
          if (sortMode === "most") return ((sb?.sessions || 0) - (sa?.sessions || 0)) || na;
          if (sortMode === "recent") return String(sb?.lastDate || "").localeCompare(String(sa?.lastDate || "")) || na;
          if (sortMode === "untried") return (((sa?.sessions || 0) > 0 ? 1 : 0) - ((sb?.sessions || 0) > 0 ? 1 : 0)) || na;
          return na;
        });
        if (filtered.length === 0) {
          grid.appendChild(emptyState({
            title: "No exercises found",
            body: "Try a different search or clear the body zone filter.",
            primaryLabel: "Clear filters",
            onPrimary: () => {
              if (bodyMapApi) bodyMapApi.clear();
              searchInput.value = "";
              // Browsing can empty the grid too — "Squat" plus a search for
              // "curl" is nothing — so clearing has to clear that as well or
              // the button does not do what it says.
              browsePath = null;
              renderBrowseBar();
              refresh(true);
            },
            primaryTestId: "empty-exercises-clear",
            secondaryLabel: "Add custom",
            onSecondary: () => openCustomExerciseForm()
          }));
          return;
        }
        for (const ex of filtered) {
          const st = exStats[ex.id];
          const trained = st && st.sessions > 0;
          // Mobility is timed holds — PRs, strength tiers and e1RM trends are
          // meaningless here, so show best hold and recency instead.
          const isMob = ex.category === "mobility";
          const pr = trained ? (isMob ? (st.maxSeconds ? `${st.maxSeconds}s` : null) : prLabelFor(st)) : null;
          // The name owns the first line and the PR is pinned to its right, out
          // of the name's own wrap. Inside it, at 390px, "Barbell Bench Press"
          // plus a gold chip did not fit, so the chip dropped to a line of its
          // own directly under the name — where it read as a second heading and
          // was the loudest thing on the card.
          const topRow = el("div", { class: "exercise-card-top" },
            el("div", { class: "exercise-card-name" },
              ex.name,
              ex.isCustom ? el("span", { class: "chip chip-accent" }, "Custom") : null
            ),
            pr ? el("span", { class: "ex-pr-chip" + (isMob ? " is-hold" : "") },
                  isMob ? null : el("span", { class: "ex-pr-ic", html: prTrophy }), pr) : null
          );
          // What it is, in one truncating line. The body part used to lead this
          // line and the muscle list sat on the line below it, which meant
          // "Chest" and "Lower Pectorals" were the same fact twice. kcal/min came
          // off with it: the detail sheet gives it at three intensities, so the
          // card was carrying a worse copy of a number one tap away, at the same
          // weight as the equipment you actually filter by.
          const meta = [ex.equipment, ...(ex.muscles || [])].filter(Boolean).join(" · ")
            || EXERCISE_CATEGORIES[ex.category];
          // Only for holds. Ten rep-based movements carry perSide too — a pistol
          // squat is unilateral — but nothing else in the app honours it there:
          // logging a pistol set never asks per side. Saying it on the card
          // would be promising a distinction the set logger does not make.
          const perSide = isMob && ex.perSide;
          const lvl = (!isMob && trained && st.bestE1RM) ? strengthLevel(ex, st.bestE1RM, bwKg, state.prefs.sex, U.effectiveAge(state.prefs)) : null;
          // Trained cards add a third line rather than swapping the second one
          // out, so a card gains detail as you train it instead of changing
          // shape — the muscle list used to vanish the moment you logged a set.
          const statRow = trained
            ? el("div", { class: "exercise-card-stat" },
                lvl ? el("span", { class: "ex-tier-dot", style: `--tier:${lvl.color}` }) : null,
                // The band travels with the tier. "Advanced" and "Advanced 60+"
                // are different claims and only one of them is true here.
                lvl ? el("span", { class: "ex-tier-name", style: `color:${lvl.color}` },
                  lvl.ageBand ? `${lvl.tier} ${lvl.ageBand}` : lvl.tier) : null,
                // Non-breaking: a plain leading space at the start of an inline
                // element is collapsed away, and "Intermediate· Today" is what
                // that looks like.
                el("span", { class: "ex-stat-when" },
                  `${lvl ? " · " : ""}${daysAgoLabel(st.lastDate)} · ${st.sessions} session${st.sessions === 1 ? "" : "s"}`),
                (!isMob && st.series.length >= 2)
                  ? el("span", { class: "exercise-card-spark" }, sparkline(st.series, { width: 40, height: 15 }))
                  : null)
            : null;
          grid.appendChild(el("div", {
            class: "exercise-card" + (trained ? " is-trained" : ""),
            "data-ex-id": ex.id,
            // A div with a click handler is invisible to keyboards and screen
            // readers; the whole library was mouse/touch-only without this.
            role: "button",
            tabindex: "0",
            "aria-label": ex.name,
            on: {
              click: () => openExerciseDetail(ex.id),
              keydown: (e) => {
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openExerciseDetail(ex.id); }
              }
            }
          },
            exerciseFigureIcon(ex.category),
            el("div", { class: "exercise-card-main" },
              topRow,
              // "per side" describes the movement, so it belongs on the line
              // that describes the movement. Next to the name it pushed itself
              // onto a second line on most stretches, since "Cross-Body Shoulder
              // Stretch" plus a chip does not fit 390px.
              el("div", { class: "exercise-card-meta", title: (perSide ? "per side · " : "") + meta },
                perSide ? el("span", { class: "ex-side-chip" }, "per side") : null,
                meta),
              statRow
            )
          ));
        }
        // Centre the first card in the wheel, then apply the magnify pass.
        requestAnimationFrame(() => {
          const first = grid.querySelector(".exercise-card");
          if (first) grid.scrollTop = Math.max(0, first.offsetTop - grid.clientHeight / 2 + first.offsetHeight / 2);
          applyMagnify();
        });
      }
      searchInput.addEventListener("input", U.debounce(() => refresh(false), 150));
      refresh(true);
    }

    return { renderLibrary };
  });
})();
