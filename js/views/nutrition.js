// FitForge — Nutrition view module (extracted from js/app.js).
(function () {
  window.FF.register("nutrition", (ctx) => {
    window.FF.assertDeps("nutrition", ctx, [
      "getPrefs",
      "getNutritionScrollKey",
      "setNutritionScrollKey",
      "getNutritionScrollTop",
      "setNutritionScrollTop",
      "getPendingNutritionPanel",
      "setPendingNutritionPanel",
      "getPulseSavedHero",
      "setPulseSavedHero",
      "activePlan",
      "activePlanConfig",
      "afterNutritionChange",
      "applyCountUps",
      "bellIcon",
      "buildDietPlanCard",
      "buildEnergyHub",
      "confirmDialog",
      "editMealWhen",
      "ensureLazy",
      "formatSupplementDose",
      "goTab",
      "icons",
      "mealColor",
      "openDayPicker",
      "openMealFork",
      "openMealForm",
      "openNutritionDayDetail",
      "openReminderSettings",
      "openRemoveMealSheet",
      "openSavedMealsSheet",
      "openSettings",
      "openSupplementForm",
      "reminderStatus",
      "renderMain",
      "resolveEnergyBudget",
      "resolveMacroGoals",
      "scrollToBodyweightCard",
      "sparkline",
      "targetsArePersonal",
      "toast"
    ]);

    const { el, clear } = U;
    const {
      activePlan, activePlanConfig, afterNutritionChange, applyCountUps, bellIcon,
      buildDietPlanCard, buildEnergyHub, confirmDialog, editMealWhen, ensureLazy,
      formatSupplementDose, goTab, icons, mealColor, openDayPicker, openMealFork,
      openMealForm, openNutritionDayDetail, openReminderSettings, openRemoveMealSheet,
      openSavedMealsSheet, openSettings, openSupplementForm, reminderStatus, renderMain,
      resolveEnergyBudget, resolveMacroGoals, scrollToBodyweightCard, sparkline,
      targetsArePersonal, toast
    } = ctx;
    const state = {
      get prefs() { return ctx.getPrefs(); }
    };

    function usualByNow(meals, todayIso, now = new Date()) {
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const cutoff = new Date(now); cutoff.setDate(cutoff.getDate() - 28);
      const cutoffIso = U.todayISO(cutoff);
      const byNow = new Map();
      const anyLog = new Set();
      for (const m of meals) {
        if (!m.date || m.date === todayIso || m.date < cutoffIso) continue;
        anyLog.add(m.date);
        if (m.time && m.time <= hhmm) byNow.set(m.date, (byNow.get(m.date) || 0) + (m.kcal || 0));
      }
      if (anyLog.size < 7) return null;
      // Days that logged food but nothing by this hour count as zero — leaving
      // them out would inflate "usual" for every late eater.
      const vals = [...anyLog].map(d => byNow.get(d) || 0).sort((a, b) => a - b);
      const mid = Math.floor(vals.length / 2);
      const median = vals.length % 2 ? vals[mid] : Math.round((vals[mid - 1] + vals[mid]) / 2);
      if (median < 100) return null;
      const todayByNow = meals
        .filter(m => m.date === todayIso && m.time && m.time <= hhmm)
        .reduce((s, m) => s + (m.kcal || 0), 0);
      return { median: Math.round(median / 10) * 10, todayByNow, days: anyLog.size, hhmm };
    }

    async function renderNutrition(view) {
      const NCHEV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';
      const NUP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>';
      const S = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
      const NICONS = {
        overview: `<svg ${S}><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>`,
        breakfast: `<svg ${S}><path d="M17 18a5 5 0 0 0-10 0"/><line x1="12" y1="2" x2="12" y2="9"/><line x1="4.22" y1="10.22" x2="5.64" y2="11.64"/><line x1="1" y1="18" x2="3" y2="18"/><line x1="21" y1="18" x2="23" y2="18"/><line x1="18.36" y1="11.64" x2="19.78" y2="10.22"/><line x1="23" y1="22" x2="1" y2="22"/><polyline points="8 6 12 2 16 6"/></svg>`,
        lunch: `<svg ${S}><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
        dinner: `<svg ${S}><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
        snack: `<svg ${S}><path d="M12 8c-1.6-2.6-4.6-3-6.6-1S3.4 12 5 15c1.2 2.4 2.7 4 4 4 1 0 1.5-.6 3-.6s2 .6 3 .6c1.3 0 2.8-1.6 4-4 .8-1.6 1.1-3.3.5-4.9"/><path d="M12 8c.3-2.3 1.9-3.9 3.9-3.9"/></svg>`,
        pre_workout: `<svg ${S}><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
        post_workout: `<svg ${S}><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
        other: `<svg ${S}><path d="M3 2v7a2 2 0 0 0 2 2 2 2 0 0 0 2-2V2"/><path d="M6 2v20"/><path d="M17 2c-1.7 0-3 2-3 5 0 2.5 1 4 2 4v11"/></svg>`,
        supplements: `<svg ${S}><path d="M10.5 20.5 3.5 13.5a5 5 0 0 1 7-7l7 7a5 5 0 0 1-7 7z"/><line x1="8.5" y1="8.5" x2="15.5" y2="15.5"/></svg>`,
        trends: `<svg ${S}><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>`
      };
      const panelIcon = (key) => el("span", { class: "npanel-icon", html: NICONS[key] || NICONS.other });

      const [meals, supplements, suppLogs, savedMeals] = await Promise.all([
        Storage.getMeals(), Storage.getSupplements(), Storage.getSupplementLogs(), Storage.getMealTemplates(),
        ensureLazy("meals"), ensureLazy("learn")
      ]);
      const savedCount = (savedMeals || []).length;
      const today = U.todayISO();
      const todays = meals.filter(m => m.date === today);
      const energy = await resolveEnergyBudget(today);
      const macroGoals = await resolveMacroGoals(today, energy);
      const goal = energy.goal || 2200;
      const eaten = todays.reduce((s, m) => s + (m.kcal || 0), 0);
      const remaining = goal - eaten;
      const over = eaten > goal;
      const pct = goal > 0 ? Math.min(100, (eaten / goal) * 100) : 0;
      const dayMacros = U.sumMacros(todays);
      const groups = U.groupMealsBySection(todays);
      const isPersonal = targetsArePersonal(energy);
      const dateEyebrow = U.formatDate(today, { weekday: "short" }).toUpperCase();

      // Supplements are a separate daily "taken" checklist (not calorie foods).
      const todaySuppLogs = suppLogs.filter(l => l.date === today);
      const takenSuppIds = new Set(todaySuppLogs.map(l => l.supplementId));
      const suppSorted = supplements.slice().sort((a, b) =>
        String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" }));

      // Cards: core meals always, extras only when used, then Supplements, then Trends.
      const CORE = ["breakfast", "lunch", "dinner", "snack"];
      const EXTRAS = ["pre_workout", "post_workout", "other"];
      const mealSections = [
        ...CORE,
        ...EXTRAS.filter(k => (groups[k] || []).length)
      ];
      // Next meal to nudge: first with nothing logged, else the first card.
      const nextSection = mealSections.find(k => !(groups[k] || []).length) || mealSections[0];

      // ---- Supplement "taken" state, updated in place (no full re-render) ----
      const suppTotal = suppSorted.length;
      // Elements that display the taken count in various formats; refreshed on toggle.
      const suppCountEls = []; // { el, fmt(taken, total) }
      function bindSuppCount(node, fmt) { suppCountEls.push({ el: node, fmt }); node.textContent = fmt(takenSuppIds.size, suppTotal); return node; }
      function refreshSuppCounts() { for (const r of suppCountEls) r.el.textContent = r.fmt(takenSuppIds.size, suppTotal); }
      const suppPainters = {}; // supplementId -> repaint its row in place
      async function toggleSuppInPlace(s) {
        const t = U.todayISO();
        const existing = todaySuppLogs.find(l => l.supplementId === s.id && l.date === t);
        if (existing) {
          await Storage.deleteSupplementLog(existing.id);
          const i = todaySuppLogs.indexOf(existing); if (i >= 0) todaySuppLogs.splice(i, 1);
          takenSuppIds.delete(s.id);
          toast(`${s.name} unmarked`);
        } else {
          const logObj = { id: U.uid(), date: t, supplementId: s.id, name: s.name, dose: s.defaultDose ?? null, unit: s.unit || "serving", time: U.nowMealTime(), taken: true, savedAt: Date.now() };
          await Storage.saveSupplementLog(logObj);
          todaySuppLogs.push(logObj);
          takenSuppIds.add(s.id);
          toast(`${s.name} logged`);
        }
        suppPainters[s.id] && suppPainters[s.id]();
        refreshSuppCounts();
        refreshRemindersCard();
      }
      const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

      // Everything still "to do" today whose reminder time has arrived.
      function collectDueReminders() {
        const items = [];
        for (const s of suppSorted) {
          if (takenSuppIds.has(s.id)) continue;
          const st = reminderStatus(s.reminderTime);
          if (st && st.due) items.push({ kind: "supp", id: s.id, name: s.name, time: st.time, overdue: st.overdue, s });
        }
        const mr = state.prefs.mealReminders || {};
        for (const key of CORE) {
          const st = reminderStatus(mr[key]);
          if (!st || !st.due) continue;
          if ((groups[key] || []).length) continue;
          items.push({ kind: "meal", key, name: U.MEAL_SECTIONS[key].label, time: st.time, overdue: st.overdue });
        }
        items.sort((a, b) => (Number(b.overdue) - Number(a.overdue)) || a.time.localeCompare(b.time));
        return items;
      }

      // One supplement row on the Supplements panel — repaints itself in place on toggle.
      function suppRow(s) {
        const nameEl = el("div", { class: "nfood-name" }, s.name);
        const metaEl = el("div", { class: "nfood-meta" });
        const mainBtn = el("button", { class: "nfood-main", type: "button", title: "Edit", on: { click: () => openSupplementForm(s) } }, nameEl, metaEl);
        const chipEl = s.reminderTime ? el("span", { class: "supp-remind-chip" }) : null;
        const takeBtn = el("button", { class: "supp-take", type: "button", "data-testid": "supp-take-" + s.id });
        takeBtn.addEventListener("click", () => toggleSuppInPlace(s));
        const delBtn = el("button", {
          class: "nfood-del", type: "button", "aria-label": `Remove ${s.name}`, html: icons.x,
          on: { click: async () => {
            if (!(await confirmDialog(`Remove “${s.name}” from your list?`, { title: "Remove supplement?", okLabel: "Remove", danger: true }))) return;
            for (const l of todaySuppLogs.filter(x => x.supplementId === s.id)) await Storage.deleteSupplementLog(l.id);
            await Storage.deleteSupplement(s.id);
            toast("Supplement removed"); renderMain();
          } }
        });
        const row = el("div", { class: "nfood supp-row" }, mainBtn, chipEl, takeBtn, delBtn);
        function paint() {
          const taken = takenSuppIds.has(s.id);
          const log = todaySuppLogs.find(l => l.supplementId === s.id);
          metaEl.textContent = formatSupplementDose(s) + (taken && log?.time ? ` · ${log.time}` : "") + (s.notes ? ` · ${s.notes}` : "");
          row.classList.toggle("is-taken", taken);
          takeBtn.className = "supp-take" + (taken ? " is-on" : "");
          clear(takeBtn);
          if (taken) takeBtn.appendChild(el("span", { class: "supp-take-ic", html: CHECK }));
          takeBtn.appendChild(el("span", {}, taken ? "Taken" : "Take"));
          if (chipEl) {
            const st = reminderStatus(s.reminderTime);
            chipEl.style.display = taken ? "none" : "";
            chipEl.className = "supp-remind-chip" + (st && st.overdue ? " is-overdue" : (st && st.due ? " is-due" : ""));
            clear(chipEl);
            chipEl.appendChild(el("span", { class: "supp-remind-ic", html: bellIcon }));
            chipEl.appendChild(el("span", {}, st ? ((st.due ? (st.overdue ? "Overdue " : "Due ") : "") + st.time) : ""));
          }
        }
        suppPainters[s.id] = paint;
        paint();
        return row;
      }

      const screen = el("div", { class: "npager-screen" });
      // Every screen needs one top-level heading. This tab had none: the dock
      // tells a sighted user where they are, and told a reader nothing. Hidden
      // because the layout already says it — the panels carry their own h2s.
      screen.appendChild(el("h1", { class: "sr-only" }, "Nutrition"));
      const pager = el("div", { class: "npager", "data-testid": "npager" });
      const dots = el("div", { class: "npager-dots" });
      screen.appendChild(pager);
      screen.appendChild(dots);

      const panelKeys = ["overview", ...mealSections, "supplements", "trends"];
      let activeIdx = 0;

      function goToPanel(i) {
        const p = pager.children[i];
        if (p) { ctx.setNutritionScrollKey(panelKeys[i]); pager.scrollTo({ top: p.offsetTop, behavior: "smooth" }); }
      }

      // Wrap the pager at both ends: pulling down on Overview lands on Trends
      // (where the past-day list lives), pulling up past Trends returns to
      // Overview. Without this the history sits six panels away from the screen
      // you always start on. Only fires when the pager was already pinned to an
      // edge when the drag started, so mid-panel scrolling never triggers it.
      function initPagerWrap() {
        const EDGE = 3;       // px tolerance for "at the end"
        const PULL = 72;      // px of overscroll drag before we wrap
        let sy = 0, atTop = false, atBottom = false, armed = false;
        const maxTop = () => pager.scrollHeight - pager.clientHeight;
        pager.addEventListener("touchstart", (e) => {
          if (e.touches.length !== 1) { armed = false; return; }
          // Sheets and overlays own the gesture while open.
          if (document.querySelector(".modal-overlay, .wsheet-overlay, .qa-overlay, .qa-fork-overlay")) { armed = false; return; }
          sy = e.touches[0].clientY;
          atTop = pager.scrollTop <= EDGE;
          atBottom = pager.scrollTop >= maxTop() - EDGE;
          armed = atTop || atBottom;
        }, { passive: true });
        pager.addEventListener("touchend", (e) => {
          if (!armed) return;
          armed = false;
          const dy = e.changedTouches[0].clientY - sy;
          // Still pinned at the edge? A real scroll would have moved us off it.
          if (atTop && dy > PULL && pager.scrollTop <= EDGE) goToPanel(panelKeys.length - 1);
          else if (atBottom && dy < -PULL && pager.scrollTop >= maxTop() - EDGE) goToPanel(0);
        }, { passive: true });
      }

      const idxOf = (key) => panelKeys.indexOf(key);
      function panelIndexForSection(key) { return idxOf(key); }
      function nextLabelFor(nk) {
        if (nk === "trends") return "See trends";
        if (nk === "supplements") return "Supplements";
        return `Log ${U.MEAL_SECTIONS[nk].label}`;
      }

      const panelLabel = (k) => k === "overview" ? "Overview"
        : k === "supplements" ? "Supplements"
        : k === "trends" ? "Trends & past days"
        : (U.MEAL_SECTIONS[k] ? U.MEAL_SECTIONS[k].label : k);

      function renderDots() {
        clear(dots);
        panelKeys.forEach((k, i) => {
          // The dot is 7px, which is far below a usable tap target, so the
          // button is padded out to ~44px and only its ::before is the dot.
          dots.appendChild(el("button", {
            class: "npager-dot" + (i === activeIdx ? " active" : ""),
            type: "button", "data-idx": String(i),
            "aria-label": panelLabel(k),
            "aria-current": i === activeIdx ? "true" : null,
            title: panelLabel(k),
            on: { click: () => goToPanel(i) }
          }));
        });
      }
      function syncDots() {
        for (const d of Array.from(dots.children)) {
          d.classList.toggle("active", Number(d.getAttribute("data-idx")) === activeIdx);
        }
      }

      // ---- reusable bits ----
      const macroTxt = (p, c, f) => `${Math.round(p || 0)}P · ${Math.round(c || 0)}C · ${Math.round(f || 0)}F`;

      function macroCard(label, val, goalVal, cls) {
        const p = goalVal > 0 ? Math.min(100, (val / goalVal) * 100) : 0;
        return el("div", { class: "nmacro-card" },
          el("div", { class: "nmacro-label" }, label),
          el("div", { class: "nmacro-val" }, `${Math.round(val || 0)}`,
            el("span", { class: "nmacro-goal" }, goalVal > 0 ? `/${Math.round(goalVal)}g` : "g")),
          el("div", { class: "nmacro-bar" }, el("div", { class: "nmacro-fill " + cls, style: `width:${p}%` }))
        );
      }

      // One node on the meals timeline rail.
      function timelineNode({ badge, color, name, sub, kcal, logged, onClick }) {
        return el("button", { class: "ntl-item", type: "button", on: { click: onClick } },
          el("div", { class: "ntl-rail" },
            el("div", { class: "ntl-node" + (logged ? " is-logged" : ""), style: "--meal-color:" + color }, badge)
          ),
          el("div", { class: "ntl-content" },
            el("div", { class: "ntl-main" },
              el("div", { class: "ntl-name" }, name),
              el("div", { class: "ntl-sub" }, sub)
            ),
            kcal != null ? el("div", { class: "ntl-kcal" + (logged ? "" : " is-zero") }, String(kcal), el("span", { class: "unit" }, "kcal")) : null,
            el("span", { class: "ntl-chev", html: NCHEV })
          )
        );
      }
      function mealTimelineItem(key) {
        const items = groups[key] || [];
        const kcal = items.reduce((s, m) => s + (m.kcal || 0), 0);
        const meta = U.MEAL_SECTIONS[key];
        // If a reminder is set for this section and nothing's logged past its time, flag it.
        let sub = items.length ? `${items.length} item${items.length === 1 ? "" : "s"}` : "Not logged";
        if (!items.length) {
          const st = reminderStatus((state.prefs.mealReminders || {})[key]);
          if (st && st.due) sub = (st.overdue ? "Overdue · " : "Due · ") + st.time;
        }
        return timelineNode({
          badge: meta.short, color: mealColor(key), name: meta.label,
          sub, kcal, logged: kcal > 0,
          onClick: () => goToPanel(panelIndexForSection(key))
        });
      }

      function mealPanel(key) {
        const items = groups[key] || [];
        const meta = U.MEAL_SECTIONS[key];
        const kcal = items.reduce((s, m) => s + (m.kcal || 0), 0);
        const mac = U.sumMacros(items);
        const panel = el("div", { class: "npanel", "data-key": key });
        panel.appendChild(el("div", { class: "npanel-head" },
          panelIcon(key),
          el("div", { class: "npanel-head-text" },
            el("div", { class: "npanel-eyebrow" }, dateEyebrow),
            el("h2", { class: "npanel-title" }, meta.label)
          ),
          el("div", { class: "npanel-head-right" },
            el("div", { class: "npanel-head-kcal" }, String(kcal)),
            el("div", { class: "npanel-head-sub" }, `${items.length} item${items.length === 1 ? "" : "s"}`)
          )
        ));
        const card = el("div", { class: "ncard" });
        card.appendChild(el("div", { class: "ncard-head" },
          el("span", { class: "ncard-badge" }, meta.short),
          el("div", { class: "ncard-head-main" },
            el("div", { class: "ncard-head-name" }, meta.label),
            el("div", { class: "ncard-head-macros" }, mac.hasMacros ? macroTxt(mac.protein, mac.carbs, mac.fat) : "No macros yet")
          ),
          el("div", { class: "ncard-head-kcal" }, String(kcal), el("span", { class: "ncard-head-kcal-unit" }, "KCAL"))
        ));
        const list = el("div", { class: "ncard-list" });
        if (!items.length) {
          list.appendChild(el("div", { class: "ncard-empty" },
            el("div", { class: "ncard-empty-title" }, "Nothing logged yet"),
            el("div", { class: "ncard-empty-sub" }, `Add your first item for ${meta.label.toLowerCase()}.`)
          ));
        } else {
          for (const m of items) {
            const hasMac = (m.protein || m.carbs || m.fat);
            const mtime = U.normalizeMealTime(m.time);
            // Only the window pattern says anything about a single item, and
            // only when that item fell outside it. Everything already inside the
            // window gets no mark — a row of green ticks is a score.
            const planHit = window.DietPlan ? DietPlan.checkMeal(activePlan(), activePlanConfig(), m) : null;
            const outside = planHit && planHit.state === "outside" ? planHit : null;
            list.appendChild(el("div", { class: "nfood" },
              el("button", { class: "nfood-main", type: "button", title: "Edit", on: { click: () => openMealForm(m) } },
                el("div", { class: "nfood-name" }, m.name),
                hasMac ? el("div", { class: "nfood-meta" }, `${Math.round(m.protein || 0)}P ${Math.round(m.carbs || 0)}C ${Math.round(m.fat || 0)}F`) : null,
                outside ? el("div", { class: "nfood-plan", "data-testid": "meal-plan-chip", title: outside.detail }, outside.label) : null
              ),
              // Sibling of nfood-main, not a child — a button can't nest in a button.
              mtime ? el("button", {
                class: "meal-time-chip nfood-time", type: "button",
                "data-testid": "meal-time-chip", title: "Change when this was eaten",
                "aria-label": `Eaten at ${mtime} — change`,
                on: { click: (e) => { e.stopPropagation(); editMealWhen(m, async () => afterNutritionChange()); } }
              }, mtime) : null,
              el("div", { class: "nfood-kcal" }, String(m.kcal || 0)),
              el("button", {
                class: "nfood-del", type: "button", "aria-label": `Remove ${m.name}`, html: icons.x,
                on: { click: async () => { await Storage.deleteMeal(m.id); toast(`Removed ${m.name}`); afterNutritionChange(); } }
              })
            ));
          }
        }
        card.appendChild(list);
        panel.appendChild(card);

        const foot = el("div", { class: "npanel-foot" });
        foot.appendChild(el("div", { class: "npanel-foot-row" },
          el("button", { class: "btn btn-primary btn-block nadd-btn", on: { click: () => openMealFork(key) } },
            el("span", { html: icons.plus }), "Add food"),
          el("button", { class: "btn nsaved-btn", title: "Log a saved meal", on: { click: () => openSavedMealsSheet(key) } },
            el("span", { html: icons.bookmark }), "Saved")
        ));
        const ni = panelIndexForSection(key) + 1;
        if (ni < panelKeys.length) {
          foot.appendChild(el("button", { class: "btn btn-ghost btn-sm nnext-btn", on: { click: () => goToPanel(ni) } },
            el("span", { html: NUP }), nextLabelFor(panelKeys[ni])));
        }
        panel.appendChild(foot);
        return panel;
      }

      // Supplements card — the original daily "taken" checklist (no calories).
      function supplementsPanel() {
        const panel = el("div", { class: "npanel", "data-key": "supplements" });
        const takenCount = takenSuppIds.size;
        panel.appendChild(el("div", { class: "npanel-head" },
          panelIcon("supplements"),
          el("div", { class: "npanel-head-text" },
            el("div", { class: "npanel-eyebrow" }, dateEyebrow),
            el("h2", { class: "npanel-title" }, "Supplements")
          ),
          el("div", { class: "npanel-head-right" },
            bindSuppCount(el("div", { class: "npanel-head-kcal" }), (t, n) => n ? `${t}/${n}` : "0"),
            el("div", { class: "npanel-head-sub" }, "taken")
          )
        ));
        const card = el("div", { class: "ncard" });
        card.appendChild(el("div", { class: "ncard-head" },
          el("span", { class: "ncard-badge" }, "Su"),
          el("div", { class: "ncard-head-main" },
            el("div", { class: "ncard-head-name" }, "Supplements"),
            bindSuppCount(el("div", { class: "ncard-head-macros" }), (t, n) => n ? `${t} of ${n} taken today` : "Daily checklist · no calories")
          )
        ));
        const list = el("div", { class: "ncard-list" });
        if (!suppSorted.length) {
          list.appendChild(el("div", { class: "ncard-empty" },
            el("div", { class: "ncard-empty-title" }, "No supplements yet"),
            el("div", { class: "ncard-empty-sub" }, "Add creatine, vitamin D, protein powder — anything you take by hand.")));
        } else {
          for (const s of suppSorted) list.appendChild(suppRow(s));
        }
        card.appendChild(list);
        panel.appendChild(card);
        const foot = el("div", { class: "npanel-foot" });
        foot.appendChild(el("button", { class: "btn btn-primary btn-block nadd-btn", on: { click: () => openSupplementForm(null) } },
          el("span", { html: icons.plus }), "Add supplement"));
        const ni = idxOf("supplements") + 1;
        if (ni < panelKeys.length) {
          foot.appendChild(el("button", { class: "btn btn-ghost btn-sm nnext-btn", on: { click: () => goToPanel(ni) } },
            el("span", { html: NUP }), nextLabelFor(panelKeys[ni])));
        }
        panel.appendChild(foot);
        return panel;
      }

      // ---- Overview panel ----
      const ov = el("div", { class: "npanel npanel-overview" });
      ov.appendChild(el("div", { class: "npanel-head" },
        panelIcon("overview"),
        el("div", { class: "npanel-head-text" },
          el("div", { class: "npanel-eyebrow" }, dateEyebrow),
          el("h2", { class: "npanel-title" }, "Overview")
        ),
        // No kcal figure up here: the ring sixty pixels below is the single
        // source for "left". The same number twice on one screen was the
        // duplication this app keeps removing everywhere else.
        null
      ));

      // Saved meals — quick re-log, given the prominent top spot. Logging itself
      // now lives on the donut's + control below.
      const savedHeroIc = el("span", { class: "nsaved-hero-ic" + (ctx.getPulseSavedHero() ? " save-pulse" : ""), html: icons.bookmark });
      ctx.setPulseSavedHero(false);
      ov.appendChild(el("div", { class: "nsaved-row" },
        el("button", {
          class: "nsaved-hero", type: "button", "data-testid": "saved-hero",
          title: "Log a saved meal", on: { click: () => openSavedMealsSheet() }
        },
          el("span", { class: "nsaved-hero-shine" }),
          savedHeroIc,
          el("span", { class: "nsaved-hero-text" },
            el("span", { class: "nsaved-hero-title" }, "Saved meals"),
            el("span", { class: "nsaved-hero-sub" }, savedCount ? `${savedCount} saved · tap to re-log` : "Bookmark a meal to re-log it fast")
          ),
          savedCount ? el("span", { class: "nsaved-hero-count" }, String(savedCount)) : el("span", { class: "nsaved-hero-chev", html: NCHEV })
        ),
        // Compact secondary control — set meal reminder times (low-frequency config).
        el("button", {
          class: "nsaved-remind", type: "button", title: "Meal reminder times",
          "aria-label": "Meal reminder times", "data-testid": "reminder-times-btn",
          on: { click: () => openReminderSettings() }
        }, el("span", { class: "nsaved-remind-ic", html: bellIcon }))
      ));

      // Reminders nudge — what's still to do today whose time has arrived. Rebuilt in place.
      const remindersCard = el("div", { class: "nremind-card", "data-testid": "reminders-card" });
      function refreshRemindersCard() {
        const due = collectDueReminders();
        clear(remindersCard);
        if (!due.length) { remindersCard.style.display = "none"; return; }
        remindersCard.style.display = "";
        const overdueN = due.filter(d => d.overdue).length;
        remindersCard.appendChild(el("div", { class: "nremind-head" },
          el("span", { class: "nremind-ic", html: bellIcon }),
          el("div", { class: "nremind-title" }, "Reminders"),
          el("div", { class: "nremind-count" + (overdueN ? " is-overdue" : "") }, String(due.length)),
          el("button", { class: "nremind-edit", type: "button", title: "Reminder times", on: { click: () => openReminderSettings() } }, "Edit")
        ));
        for (const item of due) {
          const when = (item.overdue ? "Overdue" : "Due") + " · " + item.time;
          remindersCard.appendChild(el("div", { class: "nremind-item" + (item.overdue ? " is-overdue" : "") },
            el("div", { class: "nremind-item-main" },
              el("div", { class: "nremind-item-name" }, item.kind === "supp" ? item.name : `Log ${item.name}`),
              el("div", { class: "nremind-item-when" }, when)
            ),
            item.kind === "supp"
              ? el("button", { class: "nremind-act", type: "button", on: { click: () => toggleSuppInPlace(item.s) } }, "Take")
              : el("button", { class: "nremind-act", type: "button", on: { click: () => openMealFork(item.key) } }, "Log")
          ));
        }
      }
      refreshRemindersCard();
      ov.appendChild(remindersCard);

      // Meals hub — the donut flanked by log (+) / remove (−), lifted above the
      // ring so logging is reachable in the first screenful. Captions + a pulse
      // on + make the actions legible; − is disabled until there's a meal to remove.
      const donutEntries = mealSections.map(key => ({
        key, label: U.MEAL_SECTIONS[key].label,
        kcal: (groups[key] || []).reduce((s, m) => s + (m.kcal || 0), 0),
        color: mealColor(key)
      }));
      const anyLogged = donutEntries.some(e => e.kcal > 0);
      const MINUS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><line x1="6" y1="12" x2="18" y2="12"/></svg>';
      const PLUS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><line x1="12" y1="6" x2="12" y2="18"/><line x1="6" y1="12" x2="18" y2="12"/></svg>';
      const fab = (side, label, svg, testid, opts) => el("div", { class: "ndonut-fab-wrap" },
        el("button", Object.assign({ class: "ndonut-fab ndonut-" + side, type: "button", "aria-label": label, title: label, "data-testid": testid }, opts),
          el("span", { class: "ndonut-fab-ic", html: svg })),
        el("span", { class: "ndonut-fab-cap" }, label.split(" ")[0])
      );
      const minusBtn = fab("minus", "Remove a meal", MINUS_SVG, "donut-remove",
        anyLogged ? { on: { click: () => openRemoveMealSheet() } } : { disabled: "", "aria-disabled": "true" });
      const plusBtn = fab("plus" + (anyLogged ? "" : " is-pulsing"), "Log a meal", PLUS_SVG, "donut-add",
        { on: { click: () => openMealFork(nextSection) } });
      ov.appendChild(el("div", { class: "ndonut-row nmeals-hub" },
        minusBtn,
        buildEnergyHub({ entries: donutEntries, eaten, goal, pct, over, remaining }),
        plusBtn));

      // Legend for the inner ring — without the old separate donut caption the
      // slice colours would be unlabelled.
      if (anyLogged) {
        const legend = el("div", { class: "nhub-legend", "data-testid": "hub-legend" });
        for (const e of donutEntries.filter(x => x.kcal > 0)) {
          legend.appendChild(el("span", { class: "nhub-legend-item" },
            el("span", { class: "nhub-legend-dot", style: `background:${e.color}` }),
            el("span", { class: "nhub-legend-label" }, e.label)));
        }
        ov.appendChild(legend);
      }

      // The one genuinely new number this screen lacked: how today compares
      // to your own typical day at this hour. Absent until the logs can
      // carry it — same refusal manner as the TDEE calibrator.
      {
        const usual = usualByNow(meals, today);
        if (usual) {
          ov.appendChild(el("div", { class: "nusual-line", "data-testid": "usual-line" },
            `Most days by now you're at ≈${usual.median.toLocaleString("en-GB")} kcal — today ${usual.todayByNow.toLocaleString("en-GB")}`));
        }
      }

      const g = macroGoals.goals || {};
      ov.appendChild(el("div", { class: "nmacro-row" },
        macroCard("Protein", dayMacros.protein, g.protein, "is-protein"),
        macroCard("Carbs", dayMacros.carbs, g.carbs, "is-carbs"),
        macroCard("Fat", dayMacros.fat, g.fat, "is-fat")
      ));
      if (!isPersonal) {
        const needsProfile = !energy.profileReady;
        ov.appendChild(el("div", { class: "energy-setup-banner nsetup" },
          el("div", { class: "text-sm text-muted" },
            needsProfile
              ? "These numbers are a starter estimate. Set up your profile to personalise them."
              : "Log your bodyweight so room and macros use your numbers."),
          el("button", {
            class: "btn btn-primary btn-sm mt-8",
            on: { click: () => { if (needsProfile) openSettings(); else { goTab("home"); setTimeout(scrollToBodyweightCard, 60); } } }
          }, needsProfile ? "Set up" : "Log bodyweight")
        ));
      }
      // Today against the eating pattern chosen as a guideline, if there is one.
      // Below the macro tiles because the app's own targets come first — this
      // reports a rule the user set, it does not replace anything.
      {
        const planCard = buildDietPlanCard(meals, today);
        if (planCard) ov.appendChild(planCard);
      }

      const mealsWrap = el("div", { class: "nmeals-today" });
      mealsWrap.appendChild(el("div", { class: "nmeals-head" },
        el("div", { class: "nsection-label" }, "MEALS TODAY")
      ));
      // Vertical timeline rail — meals flow down the day, colour-keyed to the donut hub above.
      const timeline = el("div", { class: "nmeal-timeline" });
      for (const key of mealSections) timeline.appendChild(mealTimelineItem(key));
      timeline.appendChild(timelineNode({
        badge: "Su", color: mealColor("supplements"), name: "Supplements",
        sub: suppTotal ? bindSuppCount(el("div"), (t, n) => `${t} of ${n} taken`) : "None added",
        kcal: null, logged: suppTotal > 0 && takenSuppIds.size > 0,
        onClick: () => goToPanel(idxOf("supplements"))
      }));
      mealsWrap.appendChild(timeline);
      ov.appendChild(mealsWrap);

      // Past days — a short strip on the landing screen. The full list lives in
      // Trends, but nothing here hinted that earlier days can be opened and
      // edited at all, so the recent few get a one-tap route from the top.
      {
        const byDate = {};
        for (const m of meals) {
          if (m.date === today) continue;
          const b = byDate[m.date] || (byDate[m.date] = { kcal: 0, count: 0 });
          b.kcal += (m.kcal || 0);
          b.count++;
        }
        const recent = Object.entries(byDate).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 3);
        // Show the strip as soon as anything has ever been logged: a day you
        // forgot entirely has no meals, so it never appears in any history list
        // — the "another day" card is the only way to reach it.
        if (recent.length || meals.length) {
          const past = el("div", { class: "npast", "data-testid": "overview-past-days" });
          past.appendChild(el("div", { class: "nmeals-head" },
            el("div", { class: "nsection-label" }, "PAST DAYS"),
            recent.length ? el("button", {
              class: "npast-all", type: "button", "data-testid": "past-days-all",
              on: { click: () => goToPanel(idxOf("trends")) }
            }, "See all") : null
          ));
          const row = el("div", { class: "npast-row" });
          for (const [d, b] of recent) {
            const pctDay = goal ? Math.round(b.kcal / goal * 100) : 0;
            row.appendChild(el("button", {
              class: "npast-card", type: "button",
              "data-date": d, "data-testid": "past-day-card",
              title: `Open ${U.formatDate(d)}`,
              on: { click: () => openNutritionDayDetail(d) }
            },
              el("div", { class: "npast-day" }, U.formatDate(d).replace(/,.*/, "")),
              el("div", { class: "npast-date" }, U.formatDate(d).replace(/^[^,]*,\s*/, "")),
              el("div", { class: "npast-kcal" }, String(b.kcal)),
              el("div", { class: "npast-pct" + (b.kcal > goal ? " is-over" : "") }, goal ? `${pctDay}%` : `${b.count}`)
            ));
          }
          // Any date, not just ones with meals already on them.
          row.appendChild(el("button", {
            class: "npast-card npast-more", type: "button", "data-testid": "past-day-pick",
            title: "Open another day",
            on: { click: () => openDayPicker() }
          },
            el("div", { class: "npast-more-ic", html: icons.plus }),
            el("div", { class: "npast-more-label" }, "Another day")
          ));
          past.appendChild(row);
          past.appendChild(el("div", { class: "npast-hint text-xs text-faint" },
            recent.length
              ? "Tap a day to add, retime or remove meals."
              : "Forgot to log a day? Open it here and fill it in."));
          ov.appendChild(past);
        }
      }

      const ovFoot = el("div", { class: "npanel-foot" });
      ovFoot.appendChild(el("button", { class: "btn btn-primary btn-block", on: { click: () => goToPanel(panelIndexForSection(nextSection)) } },
        el("span", { html: NUP }), `Log ${U.MEAL_SECTIONS[nextSection].label}`));
      ov.appendChild(ovFoot);
      pager.appendChild(ov);

      // ---- Meal panels ----
      for (const key of mealSections) pager.appendChild(mealPanel(key));

      // ---- Supplements panel (daily "taken" checklist) ----
      pager.appendChild(supplementsPanel());

      // ---- Trends panel ----
      const trends = el("div", { class: "npanel npanel-trends" });
      trends.appendChild(el("div", { class: "npanel-head" },
        panelIcon("trends"),
        el("div", { class: "npanel-head-text" },
          el("div", { class: "npanel-eyebrow" }, "LAST 14 DAYS"),
          el("h2", { class: "npanel-title" }, "Trends")
        )
      ));
      const byDate = {};
      for (const m of meals) { byDate[m.date] = (byDate[m.date] || 0) + (m.kcal || 0); }
      const tVals = [];
      for (let i = 13; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); tVals.push(byDate[U.todayISO(d)] ?? null); }
      const logged = tVals.filter(v => v != null && v > 0);
      const tcard = el("div", { class: "ncard", style: "padding:16px" });
      if (logged.length) {
        const avg = Math.round(logged.reduce((s, v) => s + v, 0) / logged.length);
        tcard.appendChild(el("div", { class: "row-between", style: "margin-bottom:8px" },
          el("div", { class: "ncard-head-name" }, "Calorie trend"),
          el("div", { class: "text-sm text-muted" }, `Avg ${avg} kcal`)));
        tcard.appendChild(sparkline(tVals, { width: 320, height: 60, goal }));
        tcard.appendChild(el("div", { class: "text-xs text-faint", style: "margin-top:6px" },
          `Dashed line = goal (${goal} kcal). Only logged days count toward the average.`));
      } else {
        tcard.appendChild(el("div", { class: "ncard-empty" },
          el("div", { class: "ncard-empty-title" }, "No history yet"),
          el("div", { class: "ncard-empty-sub" }, "Log meals across a few days to see your calorie trend.")));
      }
      trends.appendChild(tcard);
      // Recent days
      const past = meals.filter(m => m.date !== today);
      if (past.length) {
        const pastBy = {};
        for (const m of past) { pastBy[m.date] = (pastBy[m.date] || 0) + (m.kcal || 0); }
        const rows = Object.entries(pastBy).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 14);
        const rcard = el("div", { class: "ncard", style: "padding:8px 4px; margin-top:12px" });
        rcard.appendChild(el("div", { class: "nsection-label", style: "padding:8px 12px 4px" }, "RECENT DAYS"));
        for (const [date, kc] of rows) {
          rcard.appendChild(el("button", { class: "nfood", type: "button", style: "width:100%; text-align:left", on: { click: () => openNutritionDayDetail(date) } },
            el("div", { class: "nfood-main" }, el("div", { class: "nfood-name" }, U.formatDate(date, { weekday: "short" }))),
            el("div", { class: "nfood-kcal" }, `${kc}`),
            el("span", { class: "nmeal-row-chev", html: NCHEV })
          ));
        }
        trends.appendChild(rcard);
      }
      pager.appendChild(trends);

      // ---- Dots + scroll sync ----
      renderDots();
      initPagerWrap();
      let sRAF = null;
      pager.addEventListener("scroll", () => {
        ctx.setNutritionScrollTop(pager.scrollTop); // exact position for in-place refresh
        if (sRAF) return;
        sRAF = requestAnimationFrame(() => {
          sRAF = null;
          const center = pager.scrollTop + pager.clientHeight / 2;
          let best = 0, bd = Infinity;
          for (let i = 0; i < pager.children.length; i++) {
            const cc = pager.children[i].offsetTop + pager.children[i].offsetHeight / 2;
            const d = Math.abs(cc - center);
            if (d < bd) { bd = d; best = i; }
          }
          if (best !== activeIdx) { activeIdx = best; ctx.setNutritionScrollKey(panelKeys[best]); syncDots(); }
        });
      }, { passive: true });

      view.appendChild(screen);
      // Restore exact scroll (set synchronously to avoid a painted frame at 0),
      // falling back to the remembered panel the first time we land here.
      // Consumed by this render, and read by both restoreScroll passes — the
      // first runs before layout has settled, so the rAF one is the one that
      // usually lands.
      const wantPanel = ctx.getPendingNutritionPanel();
      ctx.setPendingNutritionPanel(null);
      const restoreScroll = () => {
        const ri = wantPanel && panelKeys.includes(wantPanel) ? idxOf(wantPanel) : -1;
        if (ri >= 0 && pager.children[ri]) {
          // Asked for, so it outranks both the remembered offset and the
          // remembered panel, and it updates them so the next in-place refresh
          // does not undo it.
          pager.scrollTop = pager.children[ri].offsetTop;
          ctx.setNutritionScrollTop(pager.scrollTop);
          ctx.setNutritionScrollKey(wantPanel);
        } else if (ctx.getNutritionScrollTop() > 0) { pager.scrollTop = ctx.getNutritionScrollTop(); }
        else if (ctx.getNutritionScrollKey() && panelKeys.includes(ctx.getNutritionScrollKey())) {
          const k = idxOf(ctx.getNutritionScrollKey());
          if (pager.children[k]) pager.scrollTop = pager.children[k].offsetTop;
        }
        // keep dots in sync with wherever we landed
        const center = pager.scrollTop + pager.clientHeight / 2;
        let best = 0, bd = Infinity;
        for (let i = 0; i < pager.children.length; i++) {
          const cc = pager.children[i].offsetTop + pager.children[i].offsetHeight / 2;
          const d = Math.abs(cc - center);
          if (d < bd) { bd = d; best = i; }
        }
        activeIdx = best; syncDots();
      };
      restoreScroll();
      requestAnimationFrame(restoreScroll);
      // Count-ups must run after this async render has attached its numbers.
      requestAnimationFrame(() => { if (document.contains(view)) applyCountUps(view); });
      return;
    }

    return { renderNutrition };
  });
})();
