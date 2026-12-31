// FitForge — Stats, Trends, You header, and History view module (extracted from js/app.js).
(function () {
  window.FF.register("stats", (ctx) => {
    window.FF.assertDeps("stats", ctx, [
      "getPrefs",
      "getActiveWorkout",
      "getTab",
      "setTab",
      "getFinishFlourish",
      "setFinishFlourish",
      "allowedTypesFor",
      "attachNumPad",
      "buildExercisePickerUI",
      "buildSessionPickerUI",
      "cardioTracksDistance",
      "closeModal",
      "computeExerciseRecords",
      "confirmDialog",
      "daysAgoLabel",
      "dockIcons",
      "emptyState",
      "exerciseKcalTotal",
      "expandTemplateExercises",
      "getAllExercises",
      "goTab",
      "icons",
      "normalizeMetric",
      "normalizeWorkoutExercise",
      "openDateSheet",
      "openExerciseDetail",
      "openModal",
      "openProfileQuiz",
      "openSettings",
      "presetSessions",
      "renderMain",
      "resolveEnergyBudget",
      "resolveMacroGoals",
      "sparkline",
      "toast",
      "workoutKcalTotal"
    ]);

    const { el, clear } = U;
    const {
      allowedTypesFor, attachNumPad, buildExercisePickerUI, buildSessionPickerUI,
      cardioTracksDistance, closeModal, computeExerciseRecords, confirmDialog,
      daysAgoLabel, dockIcons, emptyState, exerciseKcalTotal, expandTemplateExercises,
      getAllExercises, goTab, icons, normalizeMetric, normalizeWorkoutExercise,
      openDateSheet, openExerciseDetail, openModal, openProfileQuiz, openSettings,
      presetSessions, renderMain, resolveEnergyBudget, resolveMacroGoals, sparkline,
      toast, workoutKcalTotal
    } = ctx;
    const state = {
      get prefs() { return ctx.getPrefs(); },
      get activeWorkout() { return ctx.getActiveWorkout(); },
      get tab() { return ctx.getTab(); },
      set tab(v) { ctx.setTab(v); }
    };

    // ============ Stats shell (Trends | History) ============
    async function renderStatsShell(view) {
      // "You" tab: profile header (targets + setup/settings) then your stats.
      const headerHost = el("div", { "data-testid": "you-header" });
      view.appendChild(headerHost);
      const headerPromise = buildYouHeader().then(node => { if (node) headerHost.appendChild(node); });

      const seg = el("div", { class: "seg-control", "data-testid": "stats-seg" },
        el("button", {
          class: "seg-btn" + (state.tab === "stats" ? " active" : ""),
          "data-testid": "seg-trends",
          on: { click: () => { state.tab = "stats"; renderMain(); } }
        }, "Trends"),
        el("button", {
          class: "seg-btn" + (state.tab === "history" ? " active" : ""),
          "data-testid": "seg-history",
          on: { click: () => { state.tab = "history"; renderMain(); } }
        }, "History")
      );
      view.appendChild(el("div", { class: "you-stats-label" }, "Your stats"));
      view.appendChild(seg);
      const inner = el("div");
      view.appendChild(inner);
      const contentPromise = state.tab === "history" ? renderHistory(inner) : renderStats(inner);
      await Promise.all([headerPromise, contentPromise]);
    }

    // Profile header for the You tab — targets + setup/edit/settings entry points.
    async function buildYouHeader() {
      const today = U.todayISO();
      const energy = await resolveEnergyBudget(today);
      const macroGoals = await resolveMacroGoals(today, energy);
      const complete = U.profileComplete(state.prefs);
      const name = (state.prefs.profileName || "").trim();

      // Incomplete → hero that launches the guided setup quiz.
      if (!complete) {
        return el("div", { class: "card you-profile you-profile-setup", "data-testid": "you-profile" },
          el("div", { class: "you-avatar you-avatar-empty", html: dockIcons.person }),
          el("div", { class: "you-profile-title" }, "Set up your profile"),
          el("div", { class: "you-profile-sub" }, "Answer a few quick questions to unlock your daily targets."),
          el("button", {
            class: "btn btn-primary btn-block mt-8", "data-testid": "you-setup",
            on: { click: () => openProfileQuiz({ firstRun: false }) }
          }, "Set up profile")
        );
      }

      const goals = macroGoals?.hasGoals ? macroGoals.goals : null;
      const macroLine = goals
        ? `${Math.round(goals.protein)}P · ${Math.round(goals.carbs)}C · ${Math.round(goals.fat)}F`
        : "";
      const badge = energy.source === "manual" ? "Your number" : "Suggested";
      const initial = (name || "Y").charAt(0).toUpperCase();

      return el("div", { class: "card you-profile", "data-testid": "you-profile" },
        el("div", { class: "you-profile-top" },
          el("div", { class: "you-avatar" }, initial),
          el("div", { class: "you-profile-id" },
            el("div", { class: "you-profile-name" }, name || "Your profile"),
            el("div", { class: "you-profile-target" },
              el("strong", {}, `${(energy.goal || 0).toLocaleString("en-GB")} kcal`),
              macroLine ? el("span", { class: "you-profile-macros" }, ` · ${macroLine}` ) : null
            )
          ),
          el("div", { class: "you-profile-badge" + (badge === "Your number" ? " is-manual" : "") }, badge)
        ),
        el("div", { class: "you-profile-actions" },
          el("button", { class: "btn btn-sm you-act", "data-testid": "you-edit",
            on: { click: () => openProfileQuiz({ firstRun: false }) } },
            el("span", { html: icons.edit }), "Edit profile"),
          el("button", { class: "btn btn-sm you-act", "data-testid": "you-mynumber",
            on: { click: () => openSettings({ focusBudget: true }) } }, "My number"),
          el("button", { class: "btn btn-sm you-act you-act-gear", title: "Settings", "data-testid": "you-settings",
            on: { click: () => openSettings() }, html: icons.settings })
        )
      );
    }

    // ============ HISTORY ============
    async function renderStats(view) {
      const records = await computeExerciseRecords();
      const strengthRecords = records.filter(r => !r.isCardio && (r.maxWeight > 0 || r.maxE1RM > 0 || r.maxReps > 0));
      const cardioRecords = records.filter(r => r.isCardio && (r.maxDuration > 0 || r.maxDistance > 0));

      // Active session progress
      let sessionSetsDone = 0, sessionSetsTotal = 0, sessionRepsDone = 0, sessionRepsTarget = 0;
      if (state.activeWorkout) {
        for (const ex of (state.activeWorkout.exercises || [])) {
          for (const s of (ex.sets || [])) {
            sessionSetsTotal += 1;
            if (s.done) sessionSetsDone += 1;
            if (ex.type !== "cardio" && ex.type !== "custom" && s.durationMin == null && s.value == null) {
              const target = Number(s.reps) || 0;
              // Target from planned reps field; done sets count actual reps
              sessionRepsTarget += target || 0;
              if (s.done) sessionRepsDone += target || 0;
            }
          }
        }
      }

      // ---- Header ----
      view.appendChild(el("div", { class: "stats-header" },
        el("h1", { class: "stats-title" }, "Workout stats"),
        el("div", { class: "text-sm text-muted" }, "Personal records and weekly training pace")
      ));

      // The hero tiles and the weekly-goal ring used to live here. The tiles
      // repeated the top of the records list sixty pixels above it; the ring
      // repeated Home's Week ledger cell. One number, one place.

      // ---- Current session (if active) ----
      if (state.activeWorkout && sessionSetsTotal > 0) {
        const setsPct = Math.min(100, Math.round((sessionSetsDone / sessionSetsTotal) * 100));
        const repsPct = sessionRepsTarget > 0
          ? Math.min(100, Math.round((sessionRepsDone / sessionRepsTarget) * 100))
          : 0;
        const sess = el("div", { class: "card" },
          el("div", { class: "card-title" }, "Current session"),
          el("div", { class: "text-sm text-muted mb-8" }, state.activeWorkout.name || "Workout"),
          el("div", { class: "stats-session-grid" },
            el("div", { class: "stats-session-metric" },
              el("div", { class: "stat-label" }, "Sets"),
              el("div", { class: "stats-session-value" }, `${sessionSetsDone}/${sessionSetsTotal}`),
              el("div", { class: "kcal-progress" },
                el("div", { class: "kcal-progress-fill", style: `width:${setsPct}%` })
              )
            ),
            el("div", { class: "stats-session-metric" },
              el("div", { class: "stat-label" }, "Reps logged"),
              el("div", { class: "stats-session-value" },
                sessionRepsTarget ? `${sessionRepsDone}/${sessionRepsTarget}` : String(sessionSetsDone)
              ),
              el("div", { class: "kcal-progress" },
                el("div", { class: "kcal-progress-fill", style: `width:${sessionRepsTarget ? repsPct : setsPct}%` })
              )
            )
          ),
          el("button", {
            class: "btn btn-primary btn-block mt-16",
            on: { click: () => { state.tab = "workout"; renderMain(); } }
          }, "Resume workout")
        );
        view.appendChild(sess);
      }

      // ---- Filter chips for full board ----
      let filter = "all"; // all | strength | cardio
      const boardHost = el("div", { class: "stats-board-host" });

      function shortLabel(name) {
        return (name || "Exercise").length > 28 ? (name.slice(0, 26) + "…") : name;
      }

      function renderBoard() {
        clear(boardHost);
        const list =
          filter === "strength" ? strengthRecords :
          filter === "cardio" ? cardioRecords :
          records.filter(r =>
            r.isCustom
              ? (r.maxValue > 0)
              : r.isCardio
                ? (r.maxDuration > 0 || r.maxDistance > 0)
                : (r.maxWeight > 0 || r.maxE1RM > 0 || r.maxReps > 0)
          );

        const card = el("div", { class: "card" });
        card.appendChild(el("div", { class: "row-between", style: "margin-bottom: 10px; gap: 8px" },
          el("div", { class: "card-title", style: "margin:0" }, "Records"),
          el("div", { class: "text-xs text-faint" }, `${list.length} exercise${list.length === 1 ? "" : "s"} · best, trend, last trained`)
        ));

        const chips = el("div", { class: "stats-filter-row" });
        for (const [key, label] of [["all", "All"], ["strength", "Strength"], ["cardio", "Cardio"]]) {
          chips.appendChild(el("button", {
            type: "button",
            class: "chip stats-filter-chip" + (filter === key ? " active" : ""),
            on: { click: () => { filter = key; renderBoard(); } }
          }, label));
        }
        card.appendChild(chips);

        if (!list.length) {
          card.appendChild(emptyState({
            compact: true,
            body: "No records in this filter yet. Complete a workout to start building your board.",
            primaryLabel: state.activeWorkout ? "Continue workout" : "Start workout",
            onPrimary: () => goTab("workout"),
            primaryTestId: "empty-stats-start-workout"
          }));
          boardHost.appendChild(card);
          return;
        }

        for (const rec of list) {
          if (rec.isCustom) {
            const m = normalizeMetric(rec.metric);
            const best = m.higherIsBetter ? rec.maxValue : (rec.minValue || rec.maxValue);
            card.appendChild(el("button", {
              type: "button",
              class: "stats-record-row",
              on: { click: () => openExerciseDetail(rec.exerciseId, rec) }
            },
              el("div", { class: "stats-record-main" },
                el("div", { class: "stats-record-name" }, shortLabel(rec.name)),
                el("div", { class: "stats-record-meta" },
                  [
                    m.label + (m.higherIsBetter ? " · best" : " · fastest"),
                    rec.sessionCount ? `${rec.sessionCount} session${rec.sessionCount === 1 ? "" : "s"}` : null
                  ].filter(Boolean).join(" · ")
                )
              ),
              el("div", { class: "stats-record-value" },
                best != null ? String(best) : "—",
                m.unit ? el("span", { class: "stats-record-unit" }, m.unit) : null
              )
            ));
          } else if (rec.isCardio) {
            card.appendChild(el("button", {
              type: "button",
              class: "stats-record-row",
              on: { click: () => openExerciseDetail(rec.exerciseId, rec) }
            },
              el("div", { class: "stats-record-main" },
                el("div", { class: "stats-record-name" }, shortLabel(rec.name)),
                el("div", { class: "stats-record-meta" },
                  [
                    rec.maxDuration ? `${rec.maxDuration} min` : null,
                    rec.maxDistance ? U.formatDistance(rec.maxDistance) : null,
                    rec.sessionCount ? `${rec.sessionCount} session${rec.sessionCount === 1 ? "" : "s"}` : null
                  ].filter(Boolean).join(" · ")
                )
              ),
              el("div", { class: "stats-record-value" },
                rec.maxDuration ? `${rec.maxDuration}` : (rec.maxDistance || "—"),
                el("span", { class: "stats-record-unit" }, rec.maxDuration ? "min" : (rec.maxDistance ? "km" : ""))
              )
            ));
          } else {
            // Best on the right, the story on the left: when it was last
            // trained and how often, with the e1RM trend drawn — not implied.
            // e1RM is an estimate by definition, so it says ≈ and rounds to a
            // whole unit; "e1RM 103.74kg" was false precision.
            const sub = [
              rec.lastTrained ? daysAgoLabel(rec.lastTrained) : null,
              rec.sessionCount ? `${rec.sessionCount} session${rec.sessionCount === 1 ? "" : "s"}` : null,
              rec.maxE1RM ? `e1RM ≈${Math.round(U.toDisplayWeight(rec.maxE1RM))}${U.weightUnit()}` : null
            ].filter(Boolean).join(" · ");
            const series = rec.e1rmSeries || [];
            const spark = series.length >= 2
              ? el("div", { class: "stats-record-spark", "data-testid": "records-spark", "aria-hidden": "true" },
                  sparkline(series.slice(-12), { width: 64, height: 24 }))
              : null;
            card.appendChild(el("button", {
              type: "button",
              class: "stats-record-row",
              "data-testid": `records-row-${rec.exerciseId}`,
              on: { click: () => openExerciseDetail(rec.exerciseId, rec) }
            },
              el("div", { class: "stats-record-main" },
                el("div", { class: "stats-record-name" }, shortLabel(rec.name)),
                el("div", { class: "stats-record-meta" }, sub || "Strength")
              ),
              spark,
              el("div", { class: "stats-record-value" },
                rec.maxWeight > 0 ? String(U.trimNum(U.toDisplayWeight(rec.maxWeight))) : (rec.maxReps ? String(rec.maxReps) : "—"),
                el("span", { class: "stats-record-unit" }, rec.maxWeight > 0 ? U.weightUnit() : (rec.maxReps ? "reps" : ""))
              )
            ));
          }
        }
        boardHost.appendChild(card);
      }
      renderBoard();
      view.appendChild(boardHost);

      // ---- View full history CTA ----
      view.appendChild(el("button", {
        class: "btn btn-primary btn-block stats-history-cta",
        on: { click: () => { state.tab = "history"; renderMain(); } }
      }, "View full history"));
    }

    async function renderHistory(view) {
      const [workouts, meals] = await Promise.all([Storage.getWorkouts(), Storage.getMeals()]);
      const completed = workouts.filter(w => w.completedAt).sort((a, b) => b.startedAt - a.startedAt);

      // Row zero of the log: the way in for a session that happened but was
      // never recorded. Sits with the history rather than the workout tab
      // because it is an act of book-keeping, not of training.
      const backlogRow = () => el("button", {
        class: "history-add", type: "button", "data-testid": "log-past-session",
        on: { click: logPastSession }
      },
        el("span", { class: "history-add-icon", html: icons.plus }),
        el("span", {},
          el("span", { class: "history-add-title" }, "Log a past session"),
          el("span", { class: "history-add-sub" }, "Trained but forgot to record it")
        )
      );

      if (completed.length === 0) {
        view.appendChild(emptyState({
          title: "No workouts logged yet",
          body: "Finish a session and it will show up here with volume, sets and PRs.",
          primaryLabel: state.activeWorkout ? "Continue workout" : "Start workout",
          onPrimary: () => goTab("workout"),
          primaryTestId: "empty-history-start-workout"
        }));
        view.appendChild(el("div", { class: "card" }, backlogRow()));
        return;
      }

      // PR summary — build in one pass from completed workouts (fast).
      const allExercises = await getAllExercises();
      const exerciseById = new Map(allExercises.map(e => [e.id, e]));
      const prMap = new Map(); // exerciseId -> { maxWeight, maxReps, maxE1RM, bestWeight, bestReps }
      for (const w of completed) {
        for (const ex of (w.exercises || [])) {
          let p = prMap.get(ex.exerciseId);
          if (!p) { p = { maxWeight: 0, maxReps: 0, maxE1RM: 0, bestWeight: 0, bestReps: 0 }; prMap.set(ex.exerciseId, p); }
          for (const s of (ex.sets || [])) {
            if (!s.done || !s.weight || !s.reps) continue;
            if (s.weight > p.maxWeight) p.maxWeight = s.weight;
            if (s.reps > p.maxReps) p.maxReps = s.reps;
            const e = U.epley(s.weight, s.reps);
            if (e > p.maxE1RM) { p.maxE1RM = e; p.bestWeight = s.weight; p.bestReps = s.reps; }
          }
        }
      }
      const prsList = [];
      for (const [exerciseId, p] of prMap) {
        const ex = exerciseById.get(exerciseId);
        if (!ex || p.maxE1RM <= 0) continue;
        prsList.push({ ex, ...p });
      }
      prsList.sort((a, b) => b.maxE1RM - a.maxE1RM);

      if (prsList.length) {
        view.appendChild(el("div", { class: "card" },
          el("div", { class: "card-title" }, "Personal records"),
          ...prsList.slice(0, 10).map(p =>
            el("div", {
              class: "pr-item", style: "cursor:pointer",
              role: "button", tabindex: "0", "aria-label": `${p.ex.name} — personal records`,
              on: {
                click: () => openExerciseDetail(p.ex.id),
                keydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openExerciseDetail(p.ex.id); } }
              }
            },
              el("div", {},
                el("div", { class: "pr-name" }, p.ex.name),
                el("div", { class: "pr-date" }, `Best set: ${U.formatWeight(p.bestWeight, { space: false })} × ${p.bestReps} · top weight ${U.formatWeight(p.maxWeight, { space: false })} · best reps ${p.maxReps}`)
              ),
              el("div", { class: "pr-value" }, U.formatWeight(p.maxE1RM, { space: false }), el("span", { class: "text-xs text-faint" }, " e1RM"))
            )
          )
        ));
      }

      // Workout log
      const card = el("div", { class: "card" });
      card.appendChild(el("div", { class: "card-title" }, `Workout log (${completed.length})`));
      card.appendChild(backlogRow());
      let firstItem = true;
      for (const w of completed) {
        const totalVol = (w.exercises || []).reduce((s, e) => s + U.volume(e.sets), 0);
        const totalSets = (w.exercises || []).reduce((s, e) => s + (e.sets || []).length, 0);
        const burned = w.kcalBurned != null ? w.kcalBurned : workoutKcalTotal(w);
        const hasStrength = (w.exercises || []).some(e => e.type !== "cardio");
        const volBit = hasStrength && totalVol > 0 ? ` · ${U.formatVolume(totalVol)} volume` : "";
        const burnBit = burned > 0 ? ` · ≈ ${burned} kcal` : "";
        // The freshly-finished session (top of the list) gets a one-off flourish.
        const flourish = firstItem && ctx.getFinishFlourish() ? " finish-flourish" : "";
        firstItem = false;
        card.appendChild(el("div", { class: "history-row" },
          el("div", {
            class: "history-item" + flourish,
            role: "button", tabindex: "0",
            "data-testid": "history-item",
            "aria-label": `${w.name || "Workout"}, ${U.formatDate(w.date, { year: "numeric" })}`,
            on: {
              click: () => openWorkoutDetail(w),
              keydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openWorkoutDetail(w); } }
            }
          },
            el("div", { class: "history-item-date" }, U.formatDate(w.date, { year: "numeric" })),
            el("div", { class: "history-item-name" }, w.name || "Workout"),
            el("div", { class: "history-item-summary" },
              // Guarded like every other read of this list in the function: one
              // stored workout without an exercises array used to blank the whole
              // History tab, not just its own row.
              // A scored session leads with its score. Counting sets and volume
              // for an AMRAP describes the prescription, not the result — the
              // row would read "5 exercises · 5 sets" for a twenty-minute effort
              // whose entire point was the number of rounds.
              (w.score
                ? `${scoreLine(w.score)} · ${(w.exercises || []).length} ${(w.exercises || []).length === 1 ? "exercise" : "exercises"}${burnBit} · ${U.formatDuration(w.durationSec)}`
                : `${(w.exercises || []).length} ${(w.exercises || []).length === 1 ? "exercise" : "exercises"} · ${totalSets} ${totalSets === 1 ? "set" : "sets"}${volBit}${burnBit} · ${U.formatDuration(w.durationSec)}`))
          ),
          el("button", {
            class: "icon-btn history-repeat", type: "button",
            "data-testid": "history-repeat",
            title: `Log ${w.name || "this session"} on another day`,
            "aria-label": `Log ${w.name || "this session"} on another day`,
            html: icons.repeat,
            on: { click: (e) => { e.stopPropagation(); repeatWorkoutOnDay(w); } }
          })
        ));
      }
      ctx.setFinishFlourish(false);
      view.appendChild(card);
    }

    /** The other half of back-logging: a session you trained but never started
        in the app, and have no earlier copy of to repeat. This is the one path
        that has to ask what the session actually was, so it costs one extra
        screen — day, then session, then the numbers. */
    function logPastSession() {
      openDateSheet({
        title: "Log a session on",
        confirmLabel: "Next",
        // "I forgot to log it" nearly always means yesterday.
        date: (() => { const d = new Date(); d.setDate(d.getDate() - 1); return U.todayISO(d); })(),
        testid: "past-day",
        onPick: (day) => choosePastSession(day)
      });
    }

    async function choosePastSession(day) {
      const mine = (await Storage.getTemplates()).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      const picker = buildSessionPickerUI(mine, presetSessions(), {
        onPicked: closeModal,
        actionLabel: "Log it",
        onChoose: (t) => createPastWorkout(day, t)
      });
      const footer = el("div", {},
        el("button", { class: "btn", on: { click: closeModal } }, "Cancel"),
        // The session cards cover "I did one of my usual days". This covers
        // "I did bench and rows": straight into the exercise picker, search
        // first. It used to say "Blank session" and drop into an empty editor
        // — a label that never admitted it led to exercises, which is exactly
        // where a user reported getting lost.
        el("button", {
          class: "btn", "data-testid": "past-blank",
          on: { click: () => { closeModal(); pickExercisesForPastDay(day); } }
        }, "Pick exercises")
      );
      openModal(`What did you do on ${U.formatDate(day)}?`, picker.body, footer);
      picker.refresh();
    }

    /** The exercise-first way to reconstruct a day: search or browse the full
        library, tick what you did, and land in the editor with every pick
        already in place. The empty-session escape lives here too, for the day
        that fits nothing in the library. */
    async function pickExercisesForPastDay(day) {
      const all = await getAllExercises();
      const picker = buildExercisePickerUI(all, {
        confirmLabel: (n) => `Log ${n} on ${U.formatDate(day)}`,
        customImmediate: true,
        onConfirm: async (items) => {
          closeModal();
          const byId = new Map(all.map(e => [e.id, e]));
          const exercises = items.map((it) => {
            const def = byId.get(it.id) || {};
            const ex = { exerciseId: it.id, name: it.name, category: def.category || "", muscles: def.muscles || [], sets: [] };
            normalizeWorkoutExercise(ex, def);
            ex.sets = [ex.type === "cardio" ? { durationMin: null, done: true }
              : ex.type === "hold" ? { seconds: null, done: true }
              : ex.type === "custom" ? { value: null, done: true }
              : { weight: null, reps: null, done: true }];
            return ex;
          });
          await createPastWorkout(day, null, exercises);
        }
      });
      const footer = el("div", {},
        el("button", { class: "btn", on: { click: closeModal } }, "Cancel"),
        el("button", {
          class: "btn", "data-testid": "past-empty",
          on: { click: () => { closeModal(); createPastWorkout(day, null); } }
        }, "Empty session")
      );
      openModal(`What did you train on ${U.formatDate(day)}?`, picker.body, footer);
      picker.refresh();
      setTimeout(picker.focus, 50);
    }

    async function createPastWorkout(day, template, presetExercises = null) {
      const at = new Date(day + "T12:00:00");
      const when = Number.isFinite(at.getTime()) ? at.getTime() : Date.now();
      const exercises = presetExercises || await expandTemplateExercises(template);
      // Every set arrives ticked: you are recording what happened, not working
      // through a plan, so the only job left is correcting the numbers.
      for (const ex of exercises) for (const s of (ex.sets || [])) s.done = true;
      const w = {
        id: U.uid(),
        name: (template && template.name) || "Workout",
        date: day,
        startedAt: when,
        completedAt: when,
        // Unknown rather than zero — the log renders this as "—" instead of
        // claiming a session that took no time.
        durationSec: null,
        exercises,
        notes: "",
        templateId: (template && template.id) || null,
        source: "backlog"
      };
      await Storage.saveWorkout(w);
      renderMain();
      toast(`Logged to ${U.formatDate(day)} — fill in what you did`);
      setTimeout(() => openWorkoutDetail(w), 420);
    }

    /** Clone a finished session onto another day, keeping what you actually
        lifted. Most forgotten sessions are ones you have done before, so the
        fastest honest way to reconstruct one is to copy the last time you did
        it and correct whatever differed — rather than rebuild it from nothing. */
    async function repeatWorkoutOnDay(src) {
      return openDateSheet({
        title: `Repeat ${src.name || "this session"} on`,
        confirmLabel: "Log it",
        date: (() => {
          // Default to yesterday, which is what "I forgot to log it" nearly
          // always means.
          const d = new Date();
          d.setDate(d.getDate() - 1);
          return U.todayISO(d);
        })(),
        testid: "repeat-day",
        onPick: async (day) => {
          const at = new Date(day + "T12:00:00");
          const when = Number.isFinite(at.getTime()) ? at.getTime() : Date.now();
          const copy = JSON.parse(JSON.stringify(src));
          copy.id = U.uid();
          copy.date = day;
          copy.completedAt = when;
          copy.startedAt = when - (src.durationSec || 0) * 1000;
          copy.notes = "";
          // Every set carries its previous numbers and arrives ticked — the
          // point is that you only touch what was different.
          for (const ex of (copy.exercises || [])) {
            for (const set of (ex.sets || [])) {
              set.done = true;
              delete set.isPR;      // a copy is not evidence of a new record
              delete set.autoLogged;
              delete set.adjusted;
              delete set.prescribed;
            }
          }
          copy.kcalBurned = workoutKcalTotal(copy);
          await Storage.saveWorkout(copy);
          renderMain();
          toast(`Logged to ${U.formatDate(day)} — tap it to adjust`);
          // Straight into the editor, since the numbers are a starting point.
          setTimeout(() => openWorkoutDetail(copy), 420);
        }
      });
    }

    // Past-session detail. Everything here is editable: a session you logged
    // last week is as correctable as one you logged five minutes ago, so this is
    // the same view whether you are reviewing or fixing.
    /** A scored result in one phrase, for a list row. */
    function scoreLine(score) {
      if (score.mode === "amrap") {
        return `${score.rounds} round${score.rounds === 1 ? "" : "s"} in ${U.formatTime(score.capSec)}`;
      }
      return U.formatTime(score.elapsedSec) + (score.capped ? " (capped)" : "");
    }

    /** A finished scored session, in the terms it was scored in. */
    function scoreCard(score) {
      const amrap = score.mode === "amrap";
      return el("div", { class: "score-card", "data-testid": "score-card", "data-mode": score.mode },
        el("div", { class: "score-label" }, amrap ? "ROUNDS COMPLETED" : "TIME"),
        el("div", { class: "score-value", "data-testid": "score-value" },
          amrap ? String(score.rounds) : U.formatTime(score.elapsedSec)),
        el("div", { class: "score-sub" },
          amrap
            ? `in ${U.formatTime(score.capSec)}`
            // Reaching the cap is not the same result as finishing, and a bare
            // time that happens to equal the cap hides which one happened.
            : (score.capped ? `capped at ${U.formatTime(score.capSec)}` : `under the ${U.formatTime(score.capSec)} cap`))
      );
    }

    function openWorkoutDetail(w) {
      // Work on a copy; nothing is written until a change is actually made.
      const draft = JSON.parse(JSON.stringify(w));

      async function persist(rerender) {
        draft.kcalBurned = workoutKcalTotal(draft);
        await Storage.saveWorkout(draft);
        Object.assign(w, JSON.parse(JSON.stringify(draft)));
        renderMain();
        if (rerender !== false) rebuild();
      }

      // A numeric cell that opens the app's numpad and writes straight back.
      function numCell(obj, key, opts) {
        const inp = el("input", {
          class: "input input-num set-edit-cell",
          type: "text", inputmode: "decimal",
          value: obj[key] == null ? "" : String(obj[key]),
          "data-testid": opts.testid || null
        });
        attachNumPad(inp, opts.pad || {});
        const commit = async () => {
          const raw = inp.value.trim();
          const n = raw === "" ? null : Number(raw);
          if (raw !== "" && !Number.isFinite(n)) { inp.value = obj[key] == null ? "" : String(obj[key]); return; }
          if (obj[key] === n) return;
          obj[key] = n;
          await persist(false);
          if (opts.onCommit) opts.onCommit();
        };
        inp.addEventListener("change", commit);
        inp.addEventListener("blur", commit);
        return inp;
      }

      function setRow(ex, s, i) {
        const del = el("button", {
          class: "icon-btn set-edit-del", title: "Delete set", "aria-label": `Delete set ${i + 1}`,
          html: icons.trash,
          on: { click: async () => {
            ex.sets.splice(i, 1);
            if (!ex.sets.length) {
              const keep = await confirmDialog(`Remove ${ex.name} from this session?`,
                { title: "No sets left", okLabel: "Remove exercise" });
              if (keep) draft.exercises = draft.exercises.filter(x => x !== ex);
              else ex.sets.push({});
            }
            await persist();
          } }
        });

        if (ex.type === "custom" || s.value != null) {
          const m = normalizeMetric(ex.metric);
          return el("div", { class: "set-row type-custom set-row-edit", style: "grid-template-columns: 34px 1fr 60px 36px" },
            el("div", { class: "set-index" }, String(i + 1)),
            numCell(s, "value", { testid: "wd-value" }),
            el("div", { class: "text-xs text-faint", style: "text-align:center" }, m.unit || ""),
            del
          );
        }
        if (ex.type === "cardio" || s.durationMin != null) {
          const showDist = cardioTracksDistance(ex);
          return el("div", { class: "set-row type-cardio set-row-edit", style: `grid-template-columns: 34px 1fr ${showDist ? "1fr " : ""}36px` },
            el("div", { class: "set-index" }, String(i + 1)),
            numCell(s, "durationMin", { testid: "wd-min", pad: { unit: "min" } }),
            showDist ? numCell(s, "distanceKm", { testid: "wd-km", pad: { decimals: true, unit: "km" } }) : null,
            del
          );
        }
        if (ex.type === "hold" || s.seconds != null) {
          return el("div", { class: "set-row set-row-edit", style: "grid-template-columns: 34px 1fr 60px 36px" },
            el("div", { class: "set-index" }, String(i + 1)),
            numCell(s, "seconds", { testid: "wd-sec", pad: { unit: "s" } }),
            el("div", { class: "text-xs text-faint", style: "text-align:center" }, ex.perSide ? "s/side" : "sec"),
            del
          );
        }
        // A push-up is reps, full stop. This editor was the one surface still
        // handing every strength-shaped set a kg box regardless of type —
        // exactly where a user reported "kg on a bodyweight exercise".
        if (ex.type === "bodyweight") {
          return el("div", { class: "set-row set-row-edit" + (s.drop ? " is-drop" : ""), style: "grid-template-columns: 34px 1fr 60px 36px" },
            el("div", { class: "set-index" }, String(i + 1) + (s.drop ? " •" : "")),
            numCell(s, "reps", {
              testid: "wd-reps",
              pad: { unit: "reps", step: 1, wheel: { min: 1, max: 60 } }
            }),
            el("div", { class: "text-xs text-faint", style: "text-align:center" }, "reps"),
            del
          );
        }
        const e1Text = () => {
          const l = U.e1rmLabel(s.weight, s.reps);
          return l ? `e1RM ${l}` : "—";
        };
        const e1 = el("div", { class: "mono text-muted set-edit-e1rm", style: "text-align:center" }, e1Text());
        const refreshE1 = () => { e1.textContent = e1Text(); };
        return el("div", { class: "set-row set-row-edit" + (s.drop ? " is-drop" : ""), style: "grid-template-columns: 34px 1fr 1fr 1fr 36px" },
          el("div", { class: "set-index" }, String(i + 1) + (s.drop ? " •" : "")),
          // wheel takes a range config, not a name. Passing the strings
          // "weight"/"reps" left min and max undefined, so the wheel's clamp
          // produced NaN and the cell filled with it — every weight and rep box
          // in this editor was unusable.
          numCell(s, "weight", {
            testid: "wd-weight", onCommit: refreshE1,
            pad: {
              decimals: true, unit: U.weightUnit(),
              wheel: { min: ex.type === "weighted_bodyweight" ? -100 : 0, max: 400,
                frac: "quarter", tens: ex.type !== "weighted_bodyweight" }
            }
          }),
          numCell(s, "reps", {
            testid: "wd-reps", onCommit: refreshE1,
            pad: { unit: "reps", step: 1, wheel: { min: 1, max: 60 } }
          }),
          e1,
          del
        );
      }

      function build() {
        const burned = draft.kcalBurned != null ? draft.kcalBurned : workoutKcalTotal(draft);
        const body = el("div", { class: "workout-edit" });

        // —— when + how long ——
        body.appendChild(el("div", { class: "wd-meta" },
          el("button", {
            class: "wd-meta-chip", type: "button", "data-testid": "wd-date",
            title: "Change the day this session was logged on",
            on: { click: () => openDateSheet({
              title: "Move this session", confirmLabel: "Move", date: draft.date,
              onPick: async (d) => {
                if (d === draft.date) return;
                draft.date = d;
                // completedAt drives the 14-day heat window, so it has to follow.
                const at = new Date(d + "T12:00:00");
                if (Number.isFinite(at.getTime())) draft.completedAt = at.getTime();
                await persist();
                toast(`Moved to ${U.formatDate(d)}`);
              }
            }) }
          }, U.formatDate(draft.date, { year: "numeric", weekday: "long" })),
          el("span", { class: "text-sm text-muted" },
            U.formatDuration(draft.durationSec) + (burned > 0 ? ` · ≈ ${burned} kcal` : ""))
        ));

        // —— the score, where the session had one ——
        // A scored session's result is the whole point of it and does not live
        // in the set rows, so it gets its own line rather than being inferable
        // from a duration that happens to equal the cap.
        if (draft.score) body.appendChild(scoreCard(draft.score));

        // —— name ——
        const nameI = el("input", {
          class: "input", type: "text", maxlength: "60", value: draft.name || "",
          placeholder: "Session name", "data-testid": "wd-name"
        });
        const commitName = async () => {
          const v = nameI.value.trim();
          if (v === (draft.name || "")) return;
          draft.name = v;
          await persist(false);
          // Keep the modal heading in step without rebuilding the whole form,
          // which would blur the field the user is still typing in.
          const t = document.querySelector(".modal-overlay .modal-title");
          if (t) t.textContent = v || "Workout";
        };
        nameI.addEventListener("change", commitName);
        nameI.addEventListener("blur", commitName);
        body.appendChild(el("label", { class: "field" },
          el("span", { class: "label" }, "Session name"), nameI));

        // —— exercises ——
        for (const ex of (draft.exercises || [])) {
          const block = el("div", { class: "exercise-block", style: "margin-bottom: 12px" });
          // Calisthenics can carry a vest or a belt: the same BW / BW +kg
          // choice the live session offers, one tap here too. Anything else
          // keeps its type; this is a switch, not a menu.
          const canLoadBw = allowedTypesFor(null, ex).includes("weighted_bodyweight") &&
            (ex.type === "bodyweight" || ex.type === "weighted_bodyweight");
          const bwToggle = canLoadBw ? el("button", {
            class: "chip chip-sm wd-bw-toggle" + (ex.type === "weighted_bodyweight" ? " active" : ""),
            type: "button", "data-testid": "wd-bw-toggle",
            title: ex.type === "weighted_bodyweight" ? "Logging added weight — tap for bodyweight only" : "Bodyweight — tap to log added weight",
            on: { click: async () => {
              ex.type = ex.type === "weighted_bodyweight" ? "bodyweight" : "weighted_bodyweight";
              if (ex.type === "bodyweight") for (const st of (ex.sets || [])) st.weight = 0;
              await persist();
            } }
          }, ex.type === "weighted_bodyweight" ? "BW +" + U.weightUnit() : "BW") : null;
          block.appendChild(el("div", { class: "exercise-block-header" },
            el("div", { class: "exercise-block-title" },
              ex.name,
              bwToggle,
              exerciseKcalTotal(ex) > 0
                ? el("span", { class: "chip chip-sm", style: "margin-left:8px" }, `≈ ${exerciseKcalTotal(ex)} kcal`) : null),
            el("button", {
              class: "icon-btn", title: `Remove ${ex.name}`, "aria-label": `Remove ${ex.name}`,
              html: icons.trash, "data-testid": "wd-del-exercise",
              on: { click: async () => {
                if (!(await confirmDialog(`Remove ${ex.name} from this session?`,
                  { title: "Remove exercise?", okLabel: "Remove", danger: true }))) return;
                draft.exercises = draft.exercises.filter(x => x !== ex);
                await persist();
              } }
            })
          ));
          const bodyEl = el("div", { class: "exercise-block-body" });
          (ex.sets || []).forEach((s, i) => bodyEl.appendChild(setRow(ex, s, i)));
          bodyEl.appendChild(el("button", {
            class: "btn btn-ghost btn-sm wd-add-set", type: "button", "data-testid": "wd-add-set",
            on: { click: async () => {
              const last = (ex.sets || [])[ex.sets.length - 1] || {};
              const blank = ex.type === "cardio" ? { durationMin: last.durationMin ?? null, distanceKm: last.distanceKm ?? null }
                : ex.type === "hold" ? { seconds: last.seconds ?? null }
                : ex.type === "custom" ? { value: last.value ?? null }
                : { weight: last.weight ?? null, reps: last.reps ?? null };
              blank.done = true;
              ex.sets = (ex.sets || []).concat(blank);
              await persist();
            } }
          }, "+ Add set"));
          block.appendChild(bodyEl);
          body.appendChild(block);
        }

        body.appendChild(el("button", {
          class: "btn btn-block wd-add-ex", type: "button", "data-testid": "wd-add-exercise",
          on: { click: async () => {
            const all = await getAllExercises();
            const picker = buildExercisePickerUI(all, {
              confirmLabel: (n) => `Add ${n} to this session`,
              existingIds: new Set((draft.exercises || []).map(e => e.exerciseId)),
              customImmediate: true,
              onConfirm: async (items) => {
                closeModal();
                const byId = new Map(all.map(e => [e.id, e]));
                for (const it of items) {
                  const def = byId.get(it.id) || {};
                  const ex = { exerciseId: it.id, name: it.name, category: def.category || "", muscles: def.muscles || [], sets: [] };
                  normalizeWorkoutExercise(ex, def);
                  ex.sets = [ex.type === "cardio" ? { durationMin: null, done: true }
                    : ex.type === "hold" ? { seconds: null, done: true }
                    : ex.type === "custom" ? { value: null, done: true }
                    : { weight: null, reps: null, done: true }];
                  draft.exercises = (draft.exercises || []).concat(ex);
                }
                await persist(false);
                rebuild();
              }
            });
            // .body, not .el — the picker has never exposed an `el`, so this
            // opened an empty sheet. refresh() then settles the pager on the
            // starting category, which it cannot do until it is in the document.
            openModal("Add exercise", picker.body, null);
            picker.refresh();
            setTimeout(picker.focus, 50);
          } }
        }, "+ Add exercise"));

        // —— notes ——
        const notesI = el("textarea", {
          class: "input", rows: "2", placeholder: "Session notes (optional)",
          "data-testid": "wd-notes"
        });
        notesI.value = draft.notes || "";
        const commitNotes = async () => {
          const v = notesI.value.trim();
          if (v === (draft.notes || "")) return;
          draft.notes = v;
          await persist(false);
        };
        notesI.addEventListener("change", commitNotes);
        notesI.addEventListener("blur", commitNotes);
        body.appendChild(el("label", { class: "field" },
          el("span", { class: "label" }, "Session notes"), notesI));

        const footer = el("div", {},
          el("button", { class: "btn btn-danger", "data-testid": "wd-delete", on: { click: async () => {
            if (!(await confirmDialog("Delete this workout permanently?", { title: "Delete workout?", okLabel: "Delete", danger: true }))) return;
            await Storage.deleteWorkout(draft.id);
            closeModal();
            renderMain();
          } } }, "Delete"),
          el("button", { class: "btn btn-primary", on: { click: closeModal } }, "Done")
        );
        return { body, footer };
      }

      function rebuild() {
        const { body, footer } = build();
        openModal(draft.name || "Workout", body, footer);
      }
      rebuild();
    }

    return { renderStatsShell, scoreCard };
  });
})();
