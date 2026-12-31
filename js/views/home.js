// FitForge — Home view module (extracted from js/app.js).
(function () {
  window.FF.register("home", (ctx) => {
    window.FF.assertDeps("home", ctx, [
      "getPrefs",
      "getActiveWorkout",
      "getTab",
      "setTab",
      "setPendingPickerCat",
      "attachRadial",
      "buildMuscleBalanceBlock",
      "fmtBankedTime",
      "focusFromValue",
      "getAllExercises",
      "getAllTemplates",
      "getBackupStatus",
      "getLastCompletedWorkout",
      "getWeeklyPlan",
      "goTab",
      "greeting",
      "homeSection",
      "icons",
      "LOGO_MARK",
      "macrosArePersonal",
      "openSessionsSheet",
      "openWeeklyPlanQuiz",
      "planHasAny",
      "QA_ART",
      "RADIAL_HINT_MS",
      "RADIAL_HOLD_MS",
      "renderBodyweightCard",
      "renderEnergyBudgetCard",
      "renderHeatmap",
      "renderHomeBackupCard",
      "renderMain",
      "renderMainKeepScroll",
      "renderNutritionTrendCard",
      "resolveEnergyBudget",
      "resolveMacroGoals",
      "scrollToTestId",
      "sparkline",
      "STARTER_SPLITS",
      "startFromLastWorkout",
      "startNewWorkout",
      "targetsArePersonal",
      "templateFocus",
      "templateLengthLabel",
      "toast",
      "weekBanked",
      "weekDatesFor",
      "WEEKDAY_KEYS",
      "WEEKDAY_LABELS",
      "WEEKDAY_LETTERS",
      "weekdayKeyFor"
    ]);

    const { el } = U;
    const {
      attachRadial, buildMuscleBalanceBlock, fmtBankedTime, focusFromValue,
      getAllExercises, getAllTemplates, getBackupStatus, getLastCompletedWorkout,
      getWeeklyPlan, goTab, greeting, homeSection, icons, LOGO_MARK, macrosArePersonal,
      openSessionsSheet, openWeeklyPlanQuiz, planHasAny, QA_ART, RADIAL_HINT_MS,
      RADIAL_HOLD_MS, renderBodyweightCard, renderEnergyBudgetCard, renderHeatmap,
      renderHomeBackupCard, renderMain, renderMainKeepScroll, renderNutritionTrendCard,
      resolveEnergyBudget, resolveMacroGoals, scrollToTestId, sparkline, STARTER_SPLITS,
      startFromLastWorkout, startNewWorkout, targetsArePersonal, templateFocus,
      templateLengthLabel, toast, weekBanked, weekDatesFor, WEEKDAY_KEYS,
      WEEKDAY_LABELS, WEEKDAY_LETTERS, weekdayKeyFor
    } = ctx;
    const state = {
      get prefs() { return ctx.getPrefs(); },
      get activeWorkout() { return ctx.getActiveWorkout(); },
      get tab() { return ctx.getTab(); },
      set tab(v) { ctx.setTab(v); }
    };

    // ============ The ignition cluster ============
    //
    // Starting a workout is the biggest commitment the app asks for, and it was
    // a rounded rectangle identical to every other primary button. This is the
    // one control on the landing screen that should not look like a button.
    //
    // Borrowed from an engine-start button: a round cap sunk in a bezel, an
    // engraved label, a ring around it, and a satellite control beside it.
    // Deliberately NOT borrowed: the red (red means over-budget here, and the
    // accent already means "you can touch this"), the flip cover (deliberate
    // friction is right for 1,000hp and wrong for something you do four times a
    // week — never add a step), and photoreal carbon and chrome, which read as
    // 2010 on a flat interface. The language transfers; the materials do not.
    //
    // The ring is the week. It pulsed as ambience for two releases; permanent
    // state is decoration, and decoration this close to the app's biggest
    // commitment should be earning its place. Now it is a tachometer of arc
    // segments — one per session of the weekly goal, lit as they are banked —
    // sharing the rolling seven-day tally with the ledger's Week cell below,
    // so the two can never disagree.
    function weekRingSVG({ done, goal }) {
      const NS = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(NS, "svg");
      svg.setAttribute("viewBox", "0 0 140 140");
      svg.setAttribute("class", "ignition-ring");
      svg.setAttribute("aria-hidden", "true");
      svg.dataset.done = String(Math.min(done, goal));
      svg.dataset.goal = String(goal);
      const C = 70, R = 66;
      const lit = "var(--accent)";
      const unlit = "color-mix(in srgb, var(--text) 24%, transparent)";
      if (goal === 1) {
        // One segment is a full circle; an arc from a point to itself draws nothing.
        const ring = document.createElementNS(NS, "circle");
        ring.setAttribute("cx", C); ring.setAttribute("cy", C); ring.setAttribute("r", R);
        ring.setAttribute("fill", "none");
        ring.setAttribute("stroke-width", "3");
        ring.style.stroke = done >= 1 ? lit : unlit;
        ring.style.opacity = done >= 1 ? "0.95" : "0.45";
        svg.appendChild(ring);
        return svg;
      }
      const slot = 360 / goal;
      const trim = Math.min(7, slot * 0.18); // breathing room; stays visible at goal 14
      const rad = (d) => (d * Math.PI) / 180;
      for (let i = 0; i < goal; i++) {
        const a0 = -90 + i * slot + trim, a1 = -90 + (i + 1) * slot - trim;
        const p = document.createElementNS(NS, "path");
        p.setAttribute("d",
          `M ${C + R * Math.cos(rad(a0))} ${C + R * Math.sin(rad(a0))} ` +
          `A ${R} ${R} 0 0 1 ${C + R * Math.cos(rad(a1))} ${C + R * Math.sin(rad(a1))}`);
        p.setAttribute("fill", "none");
        p.setAttribute("stroke-width", "3");
        p.setAttribute("stroke-linecap", "round");
        p.style.stroke = i < done ? lit : unlit;
        p.style.opacity = i < done ? "0.95" : "0.45";
        svg.appendChild(p);
      }
      return svg;
    }

    // The status line beside the cap. "READY" was true but constant — the one
    // line this close to the app's biggest commitment should carry what a
    // lifter wants before committing. On a planned day that is when *this*
    // session last happened (by templateId, with the name as fallback so a
    // repeat-from-last still counts); a planned session never done before says
    // so; open and focus days get the last time anything was trained. "Ready"
    // survives only where it is the whole truth: no training history at all.
    function lastTrainedLabel(completed, tpl) {
      const all = (completed || []).filter(w => w.date);
      if (!all.length) return "Ready";
      const latest = (list) => list.reduce((a, b) => (a.date > b.date ? a : b));
      const fmt = (iso) => {
        const d = Math.round((Date.parse(U.todayISO()) - Date.parse(iso)) / 86400000);
        if (d <= 0) return "today";
        if (d === 1) return "yesterday";
        if (d < 28) return `${d} days ago`;
        if (d < 365) return `${Math.round(d / 7)} wks ago`;
        return "over a year ago";
      };
      if (tpl) {
        const mine = all.filter(w => w.templateId === tpl.id || w.name === tpl.name);
        if (mine.length) return `Last time · ${fmt(latest(mine).date)}`;
        return "First time";
      }
      return `Last trained · ${fmt(latest(all).date)}`;
    }

    function ignitionCluster({ testId, onStart, onSwap, swapLabel, week, status }) {
      const btn = el("button", {
        class: "ignition-btn", type: "button", "data-testid": testId,
        "aria-label": week
          ? `Start workout. ${Math.min(week.done, week.goal)} of ${week.goal} sessions this week`
          : "Start workout",
        on: { click: onStart }
      },
        week ? weekRingSVG(week) : null,
        el("span", { class: "ignition-face" },
          el("span", { class: "ignition-label" }, "START"),
          el("span", { class: "ignition-sub" }, "WORKOUT")
        )
      );

      // The hold cue rides the week ring. Holding sweeps a bright arc around
      // the ring's own track — it starts when the radial's generic hint would,
      // so a crisp tap never sees it, and its duration is set here from the
      // radial's constants so it completes exactly as the menu opens: the same
      // honest contract the small centred fill ring kept, drawn where this
      // control's attention already lives instead of on top of the cap.
      const holdNS = "http://www.w3.org/2000/svg";
      const holdSvg = document.createElementNS(holdNS, "svg");
      holdSvg.setAttribute("viewBox", "0 0 140 140");
      holdSvg.setAttribute("class", "ignition-hold-arc");
      holdSvg.setAttribute("aria-hidden", "true");
      const holdArc = document.createElementNS(holdNS, "circle");
      holdArc.setAttribute("cx", "70"); holdArc.setAttribute("cy", "70");
      holdArc.setAttribute("r", "66");
      holdArc.setAttribute("fill", "none");
      holdArc.setAttribute("stroke-width", "3");
      holdArc.setAttribute("pathLength", "100");
      holdArc.style.animationDuration = (RADIAL_HOLD_MS - RADIAL_HINT_MS) + "ms";
      holdSvg.appendChild(holdArc);
      btn.appendChild(holdSvg);

      // Hold for the other ways in. The set is the same three whatever the day
      // holds — "Repeat" stays put on a fresh install and says so rather than
      // going missing. On planned and focus days none of these duplicates the
      // swap beside it; on an open day the swap and "Sessions" deliberately
      // meet, because the library is that day's main alternative and must be
      // reachable without knowing the hold exists.
      attachRadial(btn, {
        label: "Other ways to start",
        holdCue: (active) => btn.classList.toggle("is-holding", active),
        // 116px of the page scroller: without this a drag that starts on the cap
        // refuses to move the page, which is a lot of dead zone for a control
        // sitting in the middle of the landing screen.
        scrollable: true,
        items: [
          { key: "empty", label: "Empty", icon: icons.plus, onPick: () => startNewWorkout(null) },
          { key: "sessions", label: "Sessions", icon: QA_ART.sessions, onPick: () => openSessionsSheet() },
          { key: "repeat", label: "Repeat", icon: icons.repeat,
            onPick: async () => startFromLastWorkout(await getLastCompletedWorkout()) }
        ]
      });

      return el("div", { class: "ignition" },
        btn,
        el("div", { class: "ignition-side" },
          el("div", { class: "ignition-status", "data-testid": "ignition-status" },
            el("i", { class: "ignition-dot", "aria-hidden": "true" }), status || "Ready"),
          el("button", {
            class: "ignition-swap", type: "button", "data-testid": "hero-swap",
            title: "Start a different workout", on: { click: onSwap }
          },
            el("span", { class: "ignition-swap-ic", "aria-hidden": "true", html: '<svg viewBox="0 0 24 24" width="17" height="17"><path d="M4 7h11M4 7l3-3M4 7l3 3M20 17H9m11 0l-3-3m3 3l-3 3" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>' }),
            swapLabel || "Swap session"
          ),
          // The hint retires itself: attachRadial marks radialDiscovered the
          // first time the hold menu opens anywhere, and after that this line
          // is advice already taken — the same rule the quick sheet's tip has
          // always followed, on the same pref.
          (state.prefs && !state.prefs.radialDiscovered)
            ? el("div", { class: "ignition-hint" }, "Hold Start for more")
            : null
        )
      );
    }

    // The same rolling seven-day window the ledger's Week cell counts. The
    // ignition ring and that cell render inches apart in one card; they must
    // come from one tally or they will eventually disagree.
    function rollingWeekTally(completed) {
      const weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 7);
      return {
        done: (completed || []).filter(w => new Date(w.date) >= weekAgo).length,
        goal: Math.max(1, Number(state.prefs.weeklyWorkoutGoal) || 4)
      };
    }

    function buildTodayWorkoutHero(opts) {
      const { plan, tplById, exById } = opts;
      const hasPlan = planHasAny(plan);
      const weekTally = rollingWeekTally(opts.completed);
      const todayKey = weekdayKeyFor();
      const assign = plan[todayKey];
      const editLink = () => el("button", {
        class: "today-hero-edit", type: "button", "data-testid": "hero-edit-week",
        on: { click: openWeeklyPlanQuiz }
      }, "Edit week");

      // No plan configured at all. Rather than handing over a 7-screen quiz,
      // show the week you'd get and let one tap fill it from the preset library.
      if (!hasPlan) {
        const card = el("div", { class: "card today-hero today-hero-plan", "data-testid": "today-hero" });
        const strip = el("div", { class: "plan-preview", "data-testid": "plan-preview" });
        const dayCells = {};
        for (const k of WEEKDAY_KEYS) {
          const cell = el("div", { class: "plan-preview-day", "data-day": k },
            el("span", { class: "plan-preview-letter" }, WEEKDAY_LETTERS[k]),
            el("span", { class: "plan-preview-fill" })
          );
          dayCells[k] = cell;
          strip.appendChild(cell);
        }
        const previewLabel = el("div", { class: "plan-preview-label" }, "Seven days, yours to fill");

        // Preview a split on the strip without committing to it.
        const paintPreview = (split) => {
          for (const k of WEEKDAY_KEYS) {
            const on = split ? !!split.days[k] : false;
            dayCells[k].classList.toggle("is-on", on);
            dayCells[k].classList.toggle("is-rest", !!split && !on);
          }
          previewLabel.textContent = split
            ? `${Object.keys(split.days).length} training days · ${split.label}`
            : "Seven days, yours to fill";
        };

        const splitRow = el("div", { class: "split-row", "data-testid": "starter-splits" });
        for (const split of STARTER_SPLITS) {
          const btn = el("button", {
            class: "split-card", type: "button", "data-testid": `split-${split.key}`,
            on: {
              click: async () => {
                const plan2 = {};
                for (const k of WEEKDAY_KEYS) plan2[k] = split.days[k] || "rest";
                state.prefs.weeklyPlan = plan2;
                await Storage.setPref("weeklyPlan", plan2);
                paintPreview(split);
                toast(`${split.label} set — ${Object.keys(split.days).length} training days`);
                setTimeout(renderMainKeepScroll, 420);
              },
              pointerenter: () => paintPreview(split),
              pointerleave: () => paintPreview(null)
            }
          },
            el("span", { class: "split-card-days" }, String(Object.keys(split.days).length)),
            el("span", { class: "split-card-main" },
              el("span", { class: "split-card-name" }, split.label),
              el("span", { class: "split-card-hint" }, split.hint))
          );
          splitRow.appendChild(btn);
        }

        card.append(
          el("div", { class: "today-hero-eyebrow" }, "Your week"),
          el("div", { class: "today-hero-title" }, "Build your week in one tap"),
          el("div", { class: "today-hero-sub" },
            "Pick a split and FitForge fills the week from its session library. Change any day later."),
          strip,
          previewLabel,
          splitRow,
          el("div", { class: "today-hero-quiet" },
            el("button", { class: "hero-quiet-link", type: "button", "data-testid": "hero-plan-week",
              on: { click: openWeeklyPlanQuiz } }, "Plan day by day"),
            el("span", { class: "hero-quiet-sep" }, "·"),
            el("button", { class: "hero-quiet-link", type: "button", "data-testid": "hero-pick-session-noplan",
              on: { click: () => { goTab("workout"); setTimeout(openSessionsSheet, 260); } } }, "Pick a session"),
            el("span", { class: "hero-quiet-sep" }, "·"),
            el("button", { class: "hero-quiet-link", type: "button", "data-testid": "hero-just-start",
              on: { click: () => goTab("workout") } }, "Just start")
          )
        );
        return card;
      }

      // Rest day.
      if (assign === "rest") {
        // Edit week rides the eyebrow's row, the way it does on a training day.
        // Left where it was — after the copy — the pill wrapped underneath and
        // sat directly above "Train anyway", reading as two equal buttons when
        // one is a quiet aside.
        // A rest day was a title, one line, two small links and then ~250px of
        // nothing — the one state where the landing screen looked unfinished
        // rather than calm. It shows what the rest is *for*: the week already
        // banked. Only when there is something banked; a grid of zeroes would
        // be a worse void than an empty one.
        const banked = weekBanked(opts.completed);
        const bankedTime = fmtBankedTime(banked.secs);
        const bankedCells = banked.sessions > 0 ? [
          { value: String(banked.sessions), unit: banked.sessions === 1 ? "session" : "sessions" },
          banked.volume > 0
            ? { value: banked.volume >= 1000 ? `${(banked.volume / 1000).toFixed(1)}k` : String(banked.volume), unit: "kg moved" }
            : null,
          bankedTime
        ].filter(Boolean) : [];

        return el("div", { class: "card today-hero today-hero-rest", "data-testid": "today-hero" },
          el("div", { class: "row-between", style: "align-items:center;gap:10px" },
            el("div", { class: "today-hero-eyebrow" }, "Today · Rest"),
            editLink()
          ),
          el("div", { class: "today-hero-title" }, "Rest day"),
          el("div", { class: "today-hero-sub" }, "Recovery is where the work pays off. Enjoy it."),
          bankedCells.length
            ? el("div", { class: "rest-banked", "data-testid": "rest-banked" },
                el("div", { class: "rest-banked-row" },
                  ...bankedCells.map(c => el("div", { class: "rest-banked-cell" },
                    el("div", { class: "rest-banked-value" }, c.value),
                    el("div", { class: "rest-banked-unit" }, c.unit)
                  ))
                ),
                el("div", { class: "rest-banked-cap" },
                  "Banked this week. Today is when it turns into progress.")
              )
            : null,
          el("button", {
            class: "btn btn-sm today-hero-rest-cta mt-8",
            on: { click: () => goTab("workout") }
          }, "Train anyway")
        );
      }

      // Focus day (Push / Pull / Legs / Cardio / …) — no template, just a target.
      const focusDay = focusFromValue(assign);
      if (focusDay) {
        return el("div", { class: "card today-hero today-hero-train", "data-testid": "today-hero" },
          el("div", { class: "today-hero-glow" }),
          el("div", { class: "today-hero-body" },
            el("div", { class: "row-between", style: "align-items:flex-start;gap:10px" },
              el("div", { class: "today-hero-eyebrow" }, `Today · ${WEEKDAY_LABELS[todayKey]}`),
              editLink()
            ),
            el("div", { class: "row-between", style: "align-items:center;gap:12px;margin-top:4px" },
              el("div", { class: "today-hero-title today-hero-focus-title" },
                el("span", { class: "today-hero-ficon", html: focusDay.icon }),
                focusDay.label
              ),
              el("div", { class: "today-hero-focus" }, "Focus")
            ),
            el("div", { class: "today-hero-sub" }, focusDay.desc),
            ignitionCluster({
              testId: "hero-start-focus",
              onStart: () => { ctx.setPendingPickerCat(focusDay.cat); goTab("workout"); },
              onSwap: () => { ctx.setPendingPickerCat(null); goTab("workout"); },
              swapLabel: "Something else",
              week: weekTally,
              status: lastTrainedLabel(opts.completed, null)
            })
          )
        );
      }

      const tpl = (assign && assign !== "rest") ? tplById.get(assign) : null;

      // Planned training day with a valid template.
      if (tpl) {
        const focus = templateFocus(tpl, exById);
        const exCount = (tpl.exercises || []).length;
        const meta = `${exCount} exercise${exCount === 1 ? "" : "s"} · ${templateLengthLabel(tpl)}`;
        const names = (tpl.exercises || []).map(e => e.name);
        const chipRow = el("div", { class: "today-hero-chips" });
        names.slice(0, 3).forEach(n => chipRow.appendChild(el("span", { class: "today-hero-chip" }, n)));
        if (names.length > 3) chipRow.appendChild(el("span", { class: "today-hero-chip is-more" }, `+${names.length - 3}`));

        return el("div", { class: "card today-hero today-hero-train", "data-testid": "today-hero" },
          el("div", { class: "today-hero-glow" }),
          el("div", { class: "today-hero-body" },
            el("div", { class: "row-between", style: "align-items:flex-start;gap:10px" },
              el("div", { class: "today-hero-eyebrow" }, `Today · ${WEEKDAY_LABELS[todayKey]}`),
              editLink()
            ),
            // The focus used to be right-aligned on the title's baseline, where
            // it read as orphaned — too far from the title to belong to it, too
            // small to be its own thing. It is the title's subtitle.
            el("div", { class: "today-hero-title" }, tpl.name),
            el("div", { class: "today-hero-meta" },
              focus ? el("span", { class: "today-hero-focus" }, focus) : null,
              focus ? el("span", { class: "today-hero-metasep" }, "·") : null,
              el("span", {}, meta)
            ),
            chipRow,
            ignitionCluster({
              testId: "hero-start-workout",
              onStart: () => startNewWorkout(tpl),
              onSwap: () => goTab("workout"),
              week: weekTally,
              status: lastTrainedLabel(opts.completed, tpl)
            })
          )
        );
      }

      // Plan exists but today is open (or its template was deleted). This was
      // the one state that fell back to a plain rectangle — precisely the
      // control the ignition exists to not be, and the day when the other ways
      // in matter most. Same cluster as a planned day; the satellite carries
      // the sessions library, because an open day's real question is "what
      // should I do?".
      return el("div", { class: "card today-hero today-hero-open", "data-testid": "today-hero" },
        el("div", { class: "row-between", style: "align-items:flex-start;gap:10px" },
          el("div", {},
            el("div", { class: "today-hero-eyebrow" }, `Today · ${WEEKDAY_LABELS[todayKey]}`),
            el("div", { class: "today-hero-title" }, "Nothing planned today"),
            el("div", { class: "today-hero-sub" }, "Open day — start whatever you feel like.")
          ),
          editLink()
        ),
        ignitionCluster({
          testId: "hero-start-open",
          onStart: () => goTab("workout"),
          onSwap: () => { goTab("workout"); setTimeout(openSessionsSheet, 260); },
          swapLabel: "Pick a session",
          week: weekTally,
          status: lastTrainedLabel(opts.completed, null)
        })
      );
    }

    // Monday-first 7-day cadence strip: done / today / rest / open.
    function buildWeekStrip(completed, plan) {
      const doneDates = new Set(completed.map(w => w.date));
      const today = U.todayISO();
      const week = weekDatesFor();
      const goal = state.prefs.weeklyWorkoutGoal || 4;
      let doneCount = 0;

      const row = el("div", { class: "week-strip-row" });
      for (const { key, iso } of week) {
        const isDone = doneDates.has(iso);
        const isToday = iso === today;
        const isRest = plan[key] === "rest";
        if (isDone) doneCount++;
        let state2 = "open";
        if (isDone) state2 = "done";
        else if (isToday) state2 = "today";
        else if (isRest) state2 = "rest";
        const tile = el("div", { class: `week-tile is-${state2}` });
        if (isDone) {
          tile.appendChild(el("span", { class: "week-tile-check",
            html: '<svg viewBox="0 0 16 16" width="15" height="15"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>' }));
        } else if (isRest) {
          tile.appendChild(el("span", { class: "week-tile-dot" }));
        }
        row.appendChild(el("div", { class: "week-strip-day" + (isToday ? " is-today" : "") },
          el("span", { class: "week-strip-letter" }, WEEKDAY_LETTERS[key]),
          tile
        ));
      }

      return el("div", { class: "card week-strip-card", "data-testid": "home-week-strip" },
        el("div", { class: "row-between" },
          el("div", { class: "week-strip-heading" }, "Cadence"),
          el("div", { class: "week-strip-count" },
            el("span", { class: "week-strip-count-num" }, String(doneCount)),
            ` / ${goal} workouts`)
        ),
        row
      );
    }

    /** Trends starts folded; anything that points a user at it opens it first,
        then scrolls — a jump that lands on a closed drawer helps nobody. */
    async function openTrendsAndScroll() {
      if (!state.prefs.homeTrendsOpen) {
        state.prefs.homeTrendsOpen = true;
        await Storage.setPref("homeTrendsOpen", true);
        renderMainKeepScroll();
      }
      setTimeout(() => scrollToTestId("home-section-trends"), 80);
    }

    /** The day ledger: the three numbers that change decisions mid-day, riding
        at the base of whichever tier-1 block leads the page. Fuel is what's
        left to eat, Body is this morning against last week, Week is sessions
        against the goal. Each cell is also a door to its own section — the
        ledger doubles as the page's table of contents. Estimates keep their ≈,
        per the house rule: never show a number the app can't stand behind. */
    function buildLedgerStrip({ energy, todaysKcal, macroGoals, todayMacros, personal, bwEntries, weekCount }) {
      const est = personal ? "" : "≈ ";
      const goal = Math.round(energy.goal || 0);
      const left = goal - Math.round(todaysKcal || 0);
      const pGoal = Math.round(macroGoals?.goals?.protein || 0);
      const pLeft = Math.max(0, pGoal - Math.round(todayMacros?.protein || 0));
      // No protein goal resolved → say nothing about protein, per the house
      // rule — "P 0 g" would be a number the app can't stand behind.
      const proteinBit = pGoal > 0 ? ` · P ${pLeft}g` : "";

      // Bodyweight: latest entry, and the change against the closest entry at
      // least five days older — a week-ish trend, from whatever was logged.
      const sorted = (bwEntries || []).filter(b => b.kg > 0).sort((a, b) => (a.date < b.date ? -1 : 1));
      const latest = sorted[sorted.length - 1] || null;
      let delta = null;
      if (latest) {
        const cutoff = new Date(latest.date); cutoff.setDate(cutoff.getDate() - 5);
        const cutIso = U.todayISO(cutoff);
        const older = [...sorted].reverse().find(b => b.date <= cutIso);
        if (older) delta = latest.kg - older.kg;
      }

      const weekGoal = Math.max(1, Number(state.prefs.weeklyWorkoutGoal) || 4);

      const cell = (label, value, sub, testid, onTap) => el("button", {
        class: "ledger-cell", type: "button", "data-testid": testid,
        "aria-label": `${label}: ${value}, ${sub}. Jump to section`,
        on: { click: onTap }
      },
        el("span", { class: "ledger-label" }, label),
        el("span", { class: "ledger-value" }, value),
        el("span", { class: "ledger-sub" }, sub)
      );

      return el("div", { class: "day-ledger", "data-testid": "day-ledger" },
        cell("Fuel",
          left >= 0 ? `${est}${left.toLocaleString("en-GB")}` : `${est}${Math.abs(left).toLocaleString("en-GB")}`,
          (left >= 0 ? "kcal left" : "kcal over") + proteinBit,
          "ledger-fuel",
          () => scrollToTestId("home-section-today")),
        cell("Body",
          latest ? `${U.trimNum(U.toDisplayWeight(latest.kg))} ${U.weightUnit()}` : "—",
          latest
            ? (delta == null ? "log daily for a trend"
              : `${delta > 0 ? "▲" : delta < 0 ? "▼" : "="} ${(Math.round(Math.abs(U.toDisplayWeight(delta)) * 10) / 10) || "0"} ${U.weightUnit()} this wk`)
            : "no weigh-in yet",
          "ledger-body",
          () => openTrendsAndScroll()),
        cell("Week",
          `${weekCount} of ${weekGoal}`,
          weekCount >= weekGoal ? "sessions — done" : `sessions · ${weekGoal - weekCount} to go`,
          "ledger-week",
          () => scrollToTestId("home-section-week"))
      );
    }

    /** The planner pitch, once it has been ignored. A user three workouts in
        who never picked a split has voted with their feet: they get one quiet
        row, not a full-screen sales pitch every launch. */
    function buildCompactPlanRow() {
      return el("div", { class: "card plan-compact-row", "data-testid": "today-hero-compact" },
        el("div", { class: "row-between", style: "gap: 10px; align-items: center" },
          el("div", { style: "flex:1; min-width: 0" },
            el("div", { class: "card-title", style: "margin: 0 0 2px" }, "No plan set"),
            el("div", { class: "text-xs text-faint" }, "Training freestyle works — a weekly split fills Home with your next session.")
          ),
          el("button", {
            class: "btn btn-sm", "data-testid": "compact-build-week",
            on: { click: openWeeklyPlanQuiz }
          }, "Build week"),
          el("button", {
            class: "btn btn-primary btn-sm", "data-testid": "compact-pick-session",
            on: { click: () => goTab("workout") }
          }, "Train now")
        )
      );
    }

    async function renderHome(view) {
      const [workouts, meals] = await Promise.all([Storage.getWorkouts(), Storage.getMeals()]);
      const completed = workouts.filter(w => w.completedAt);
      const today = U.todayISO();
      const todaysMeals = meals.filter(m => m.date === today);
      const todaysKcal = todaysMeals.reduce((s, m) => s + (m.kcal || 0), 0);
      const energy = await resolveEnergyBudget(today);
      const goal = energy.goal;
      const macroGoals = await resolveMacroGoals(today, energy);
      const todayMacros = U.sumMacros(todaysMeals);
      const personal = targetsArePersonal(energy);

      // Streak + this week volume
      const streak = computeStreak(completed);
      const weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 7);
      const weekWorkouts = completed.filter(w => new Date(w.date) >= weekAgo);
      const weekVolume = weekWorkouts.reduce((s, w) => {
        return s + (w.exercises || []).reduce((s2, ex) => s2 + U.volume(ex.sets), 0);
      }, 0);

      // 1) Greeting — date eyebrow, greeting, streak flame pill
      const profileName = (state.prefs?.profileName || "").trim();
      const dateStr = new Date().toLocaleDateString(U.getDateLocale(),
        { weekday: "short", day: "numeric", month: "short" }).toUpperCase();
      // One line, not three. This block used to be a 62px logo bar plus a 58px
      // greeting in 26px type — 173px, a fifth of the first screen, before the
      // thing the screen is about even started. And the greeting set at 26px sat
      // directly above the session title at 34px, so two display lines competed
      // and the ambient one won on position. The mark comes inline, the date and
      // the greeting share a row at eyebrow size, and the hero gets the voice.
      const topbar = el("div", { class: "home-topbar" },
        el("div", { class: "home-topbar-main" },
          el("div", { class: "home-idrow" },
            el("span", { class: "home-mark", "aria-hidden": "true", html: LOGO_MARK }),
            el("h1", { class: "home-greeting" },
              el("span", { class: "home-date" }, dateStr),
              el("span", { class: "greet-sep" }, "·"),
              el("span", { class: "greet-part" }, profileName ? `Good ${greeting()}, ` : `Good ${greeting()}`),
              profileName ? el("span", { class: "greet-name" }, profileName) : null
            )
          )
        )
      );
      if (streak >= 1) {
        topbar.appendChild(el("div", { class: "streak-pill", title: `${streak}-day streak`, "data-testid": "home-streak-pill" },
          el("span", { class: "streak-flame", html: '<svg viewBox="0 0 15 17" width="15" height="17"><path d="M7.5 1C8 4 11 5 11 8.5A3.5 3.5 0 0 1 4 8.5c0-1 .4-1.6.9-2.2C5.6 7 6.5 7 6.5 5.4 6.5 3.6 6 2.3 7.5 1Z" fill="#f0883e"/><path d="M7.5 16a4 4 0 0 1-4-4c0-2.2 1.7-3.2 2.4-4.6.3 1.4 1.3 1.6 1.3 2.8 0 .9-.5 1.2-.5 1.9A1.8 1.8 0 0 0 10 12c0-1.6-.8-2.3-.8-2.3S11.5 10.5 11.5 12a4 4 0 0 1-4 4Z" fill="#ffb454"/></svg>' }),
          el("span", { class: "streak-num" }, String(streak))
        ));
      }
      view.appendChild(topbar);

      // Weekly-plan data for the today hero + week strip
      const [allEx, templates] = await Promise.all([getAllExercises(), getAllTemplates()]);
      const exById = new Map(allEx.map(e => [e.id, e]));
      const tplById = new Map(templates.map(t => [t.id, t]));
      const plan = getWeeklyPlan();

      // Active workout stays above everything — interrupt context
      if (state.activeWorkout) {
        const active = state.activeWorkout;
        const doneSets = (active.exercises || []).reduce((s, e) => s + U.workingSets(e.sets).length, 0);
        view.appendChild(el("div", {
          class: "card home-active-workout",
          style: "border-left: 3px solid var(--accent);",
          "data-testid": "home-active-workout"
        },
          el("div", { class: "row-between" },
            el("div", {},
              el("div", { class: "card-title", style: "margin: 0 0 4px 0;" }, "Active workout"),
              el("div", { style: "font-weight: 600; font-size: 16px;" }, active.name || "Workout"),
              el("div", { class: "text-xs text-faint mt-8" },
                `${active.exercises.length} ${active.exercises.length === 1 ? "exercise" : "exercises"} · ${doneSets} ${doneSets === 1 ? "set" : "sets"} logged`)
            ),
            el("button", {
              class: "btn btn-primary",
              "data-testid": "button-resume-workout",
              on: { click: () => { state.tab = "workout"; renderMain(); } }
            }, "Resume")
          )
        ));
      }

      // 2) Today's training — plan-driven hero (hidden while a workout is active).
      // Tier 1: the one block on Home that breaks the page inset. The day
      // ledger rides at its base so the first screen answers train, fuel,
      // body and week in one glance.
      const ledger = buildLedgerStrip({
        energy, todaysKcal, macroGoals, todayMacros, personal,
        bwEntries: await Storage.getBodyweights(),
        weekCount: weekWorkouts.length
      });
      if (state.activeWorkout) {
        // The active card leads; the ledger follows as its own quiet card.
        view.appendChild(el("div", { class: "card day-ledger-card" }, ledger));
      } else if (!planHasAny(plan) && completed.length >= 3) {
        // The planner pitch has been ignored three workouts running — demote
        // it to one row and let the ledger lead.
        view.appendChild(el("div", { class: "card day-ledger-card" }, ledger));
        view.appendChild(buildCompactPlanRow());
      } else {
        const hero = buildTodayWorkoutHero({ plan, tplById, exById, completed });
        hero.classList.add("home-bleed");
        hero.appendChild(ledger);
        view.appendChild(hero);
      }

      // 2b) Back up your data — surfaced only when actually due (never exported,
      // a week stale, or 10 workouts on). The always-visible half of the
      // reminder; the every-10-workouts dialog on finish is the other half.
      const backupStatus = getBackupStatus(completed.length);
      if (backupStatus.needsBackup) {
        view.appendChild(renderHomeBackupCard(backupStatus));
      }

      // 3) Today — food room hero + stacked macro balance bar
      const todayBlock = homeSection(
        "Today",
        "home-section-today",
        renderEnergyBudgetCard(energy, todaysKcal, { meals, todaysMeals }),
        renderMacroStackBar(todayMacros, macroGoals, energy)
      );
      view.appendChild(todayBlock);

      // 4) This week — training cadence only (kcal lives under Today)
      const weekStats = el("div", { class: "card", "data-testid": "home-week-stats" },
        el("div", { class: "stat-row home-week-stat-row" },
          el("div", { class: "stat" },
            el("div", { class: "stat-label" }, "Streak"),
            el("div", { class: "stat-value" }, streak.toString()),
            el("div", { class: "stat-sub" }, streak === 1 ? "day" : "days")
          ),
          el("div", { class: "stat" },
            el("div", { class: "stat-label" }, "Sessions"),
            el("div", { class: "stat-value" }, weekWorkouts.length.toString()),
            el("div", { class: "stat-sub" }, "last 7 days")
          ),
          el("div", { class: "stat" },
            el("div", { class: "stat-label" }, "Volume"),
            el("div", {
              class: "stat-value"
            }, weekVolume >= 1000 ? (weekVolume / 1000).toFixed(1) + "k" : weekVolume.toString()),
            el("div", { class: "stat-sub" }, "kg lifted")
          )
        )
      );
      // Per-day volume, last 7 days
      const dayVols = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(); d.setDate(d.getDate() - i);
        const iso = U.todayISO(d);
        dayVols.push(completed.filter(w => w.date === iso).reduce((sv, w) =>
          sv + (w.exercises || []).reduce((s2, ex) => s2 + U.volume(ex.sets), 0), 0));
      }
      const bwEntries = (await Storage.getBodyweights()).filter(b => b.kg > 0)
        .sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-30);
      const bwVals = bwEntries.map(b => b.kg);
      const weekDuo = el("div", { class: "week-duo" },
        el("div", { class: "card week-mini-card", "data-testid": "home-week-volume" },
          el("div", { class: "week-mini-title" }, "Training volume"),
          miniBars(dayVols, { height: 58 }),
          // Both charts shipped with no axis, no dates and no numbers, so the
          // shape was the entire message and the scale was a guess.
          el("div", { class: "week-mini-foot" },
            el("span", {}, "Last 7 days"),
            el("span", { class: "week-mini-peak" }, (() => {
              const peak = Math.max(0, ...dayVols);
              // No k-suffix here: "1.7k" + "kg" reads as "1.7kkg".
              return peak ? `peak ${U.formatVolume(peak).replace(" ", "")}` : "nothing logged";
            })())
          )
        ),
        el("div", { class: "card week-mini-card", "data-testid": "home-week-bodyweight" },
          el("div", { class: "week-mini-title" }, "Bodyweight trend"),
          bwVals.length >= 2
            ? sparkline(bwVals, { height: 58 })
            : el("div", { class: "sparkline-empty", style: "height:58px" }, "No data yet"),
          el("div", { class: "week-mini-foot" },
            el("span", {}, "Last 30 days"),
            // Net change only. The full range wrapped to two lines in a card
            // this narrow, which looked like a rendering fault.
            el("span", { class: "week-mini-peak" }, (() => {
              if (bwVals.length < 2) return "log to start";
              const d = bwVals[bwVals.length - 1] - bwVals[0];
              return `${d > 0 ? "+" : ""}${U.trimNum(U.toDisplayWeight(d))}${U.weightUnit()}`;
            })())
          )
        )
      );
      const weekStrip = buildWeekStrip(completed, plan);
      view.appendChild(homeSection("This week", "home-section-week", weekStrip, weekStats, weekDuo));

      // 5) Trends — longer-range signals, secondary to action + today.
      // Reference material on a monthly clock, so it starts folded: the
      // content still renders (the ledger's Body cell and the nav jump both
      // land here), it just stops costing two screens of daily scroll.
      const trendsOpen = !!state.prefs.homeTrendsOpen;
      const trends = el("section", {
        class: "home-section home-chapter-quiet" + (trendsOpen ? "" : " is-collapsed"),
        "data-testid": "home-section-trends"
      });
      trends.appendChild(el("button", {
        class: "home-section-label home-trends-toggle", type: "button",
        "aria-expanded": trendsOpen ? "true" : "false",
        "data-testid": "home-trends-toggle",
        on: { click: async () => {
          state.prefs.homeTrendsOpen = !trendsOpen;
          await Storage.setPref("homeTrendsOpen", !trendsOpen);
          renderMainKeepScroll();
        } }
      },
        el("span", {}, "Trends"),
        el("span", { class: "trends-toggle-hint" },
          trendsOpen ? "Hide" : "Nutrition · body · muscles · frequency"),
        el("span", { class: "trends-toggle-chevron" + (trendsOpen ? " open" : ""), "aria-hidden": "true", html:
          '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>' })
      ));
      trends.appendChild(el("div", { class: "home-section-body" },
        renderNutritionTrendCard(meals, goal, macroGoals, todayMacros, {
          estimate: !macrosArePersonal(macroGoals, energy),
          hideMacros: true,
          title: "Nutrition",
          titleMeta: "Last 14 days"
        }),
        await renderBodyweightCard(),
        await buildMuscleBalanceBlock(completed, exById),
        renderHeatmap(completed)
      ));
      view.appendChild(trends);

      // Quiet personalisation cue if still on estimates (setup CTA also lives on food room)
      if (!personal) {
        view.appendChild(el("div", {
          class: "home-estimate-foot text-xs text-faint",
          "data-testid": "home-estimate-foot"
        }, "Food room and macros above are starter estimates until you set your profile and bodyweight."));
      }
    }

    function renderMacroTiles(totals, macroGoals, energy) {
      const t = totals || { protein: 0, carbs: 0, fat: 0 };
      const goals = macroGoals?.hasGoals ? macroGoals.goals : null;
      const estimate = !macrosArePersonal(macroGoals, energy);
      const defs = [
        { key: "protein", label: "Protein", cls: "is-protein" },
        { key: "carbs", label: "Carbs", cls: "is-carbs" },
        { key: "fat", label: "Fat", cls: "is-fat" }
      ];
      const row = el("div", { class: "macro-tiles", "data-testid": "home-today-macros" });
      for (const d of defs) {
        const val = Math.round(t[d.key] || 0);
        const goal = goals ? Math.round(goals[d.key] || 0) : 0;
        const pct = goal > 0 ? Math.min(100, (val / goal) * 100) : (val > 0 ? 100 : 0);
        const tile = el("div", { class: "macro-tile " + d.cls, "data-testid": "macro-tile-" + d.key },
          el("div", { class: "macro-tile-label" }, d.label),
          el("div", { class: "macro-tile-value" }, `${val}g`),
          el("div", { class: "macro-tile-bar" },
            el("div", { class: "macro-tile-fill", style: `width:${pct}%` })
          ),
          goal > 0 ? el("div", { class: "macro-tile-goal" }, `of ${goal}g${estimate ? " est." : ""}`) : null
        );
        row.appendChild(tile);
      }
      return row;
    }

    // Single stacked bar showing macro *balance* (share of eaten calories) plus a
    // compact grams-vs-goal legend. Replaces the 3 flat tiles on Home.
    function renderMacroStackBar(totals, macroGoals, energy) {
      const t = totals || { protein: 0, carbs: 0, fat: 0 };
      const goals = macroGoals?.hasGoals ? macroGoals.goals : null;
      const estimate = !macrosArePersonal(macroGoals, energy);
      const defs = [
        { key: "protein", label: "Protein", cls: "is-protein", perG: 4 },
        { key: "carbs", label: "Carbs", cls: "is-carbs", perG: 4 },
        { key: "fat", label: "Fat", cls: "is-fat", perG: 9 }
      ];
      const kcals = defs.map(d => Math.max(0, (t[d.key] || 0)) * d.perG);
      const totalKcal = kcals.reduce((a, b) => a + b, 0);

      const card = el("div", { class: "card macro-stack-card", "data-testid": "home-today-macros" });
      card.appendChild(el("div", { class: "row-between", style: "align-items:baseline" },
        el("div", { class: "macro-stack-title" }, "Macros"),
        el("div", { class: "text-xs text-faint" }, totalKcal > 0 ? "share of calories eaten" : (estimate ? "targets are estimates" : ""))
      ));

      const bar = el("div", { class: "macro-stack-bar" });
      if (totalKcal > 0) {
        defs.forEach((d, i) => {
          const w = (kcals[i] / totalKcal) * 100;
          if (w > 0) bar.appendChild(el("div", { class: "macro-stack-seg " + d.cls, style: `width:${w}%`, title: d.label }));
        });
      } else {
        bar.appendChild(el("div", { class: "macro-stack-empty" }));
      }
      card.appendChild(bar);

      const legend = el("div", { class: "macro-stack-legend" });
      for (const d of defs) {
        const val = Math.round(t[d.key] || 0);
        const goal = goals ? Math.round(goals[d.key] || 0) : 0;
        legend.appendChild(el("div", { class: "macro-stack-item", "data-testid": "macro-tile-" + d.key },
          el("span", { class: "macro-stack-dot " + d.cls }),
          el("span", { class: "macro-stack-name" }, d.label),
          el("span", { class: "macro-stack-val" }, `${val}g`),
          goal > 0 ? el("span", { class: "macro-stack-goal" }, `/ ${goal}${estimate ? " est" : ""}`) : null
        ));
      }
      card.appendChild(legend);
      return card;
    }

    function miniBars(values, opts = {}) {
      const w = opts.width || 160;
      const h = opts.height || 56;
      const gap = 6;
      const nums = values.map(v => (typeof v === "number" && !isNaN(v)) ? v : 0);
      const max = Math.max(...nums, 1);
      const any = nums.some(v => v > 0);
      if (!any) {
        const empty = document.createElement("div");
        empty.className = "sparkline-empty";
        empty.style.height = h + "px";
        empty.textContent = "No sessions yet";
        return empty;
      }
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("width", "100%");
      svg.setAttribute("height", h);
      svg.style.height = h + "px";
      svg.setAttribute("class", "mini-bars");
      const bw = (w - gap * (nums.length - 1)) / nums.length;
      nums.forEach((v, i) => {
        const bh = v > 0 ? Math.max(6, (v / max) * (h - 4)) : 4;
        const r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        r.setAttribute("x", String(i * (bw + gap)));
        r.setAttribute("y", String(h - bh));
        r.setAttribute("width", String(bw));
        r.setAttribute("height", String(bh));
        r.setAttribute("rx", "3");
        r.setAttribute("fill", v > 0 ? "var(--accent)" : "var(--border)");
        svg.appendChild(r);
      });
      return svg;
    }

    function computeStreak(completed) {
      if (!completed.length) return 0;
      const dates = new Set(completed.map(w => w.date));
      let streak = 0;
      const d = new Date();
      // If not worked out today, check whether yesterday counts
      if (!dates.has(U.todayISO(d))) d.setDate(d.getDate() - 1);
      while (dates.has(U.todayISO(d))) { streak++; d.setDate(d.getDate() - 1); }
      return streak;
    }

    return { renderHome, openTrendsAndScroll };
  });
})();
