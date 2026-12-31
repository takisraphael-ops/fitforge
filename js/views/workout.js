// FitForge — Guided workout set-runner view module (extracted from js/app.js).
(function () {
  window.FF.register("workout", (ctx) => {
    window.FF.assertDeps("workout", ctx, [
      "getActiveWorkout",
      "getRestTimer",
      "getRestCancelChime",
      "setRestCancelChime",
      "announce",
      "attachNumPad",
      "attachRadial",
      "cloneSetsForReplay",
      "commitStrengthSet",
      "emptySetForType",
      "getAllExercises",
      "getBodyweightKg",
      "getHistoryFor",
      "render",
      "renderMainKeepScroll",
      "renderRestTimer",
      "REST_RING_C",
      "stopRestTimer",
      "toast",
      "trapFocus",
      "updateRestTimerUI"
    ]);

    const { el, clear } = U;
    const {
      announce, attachNumPad, attachRadial, cloneSetsForReplay, commitStrengthSet,
      emptySetForType, getAllExercises, getBodyweightKg, getHistoryFor, render,
      renderMainKeepScroll, renderRestTimer, REST_RING_C, stopRestTimer, toast,
      trapFocus, updateRestTimerUI
    } = ctx;
    const state = {
      get activeWorkout() { return ctx.getActiveWorkout(); },
      get restTimer() { return ctx.getRestTimer(); },
      get restCancelChime() { return ctx.getRestCancelChime(); },
      set restCancelChime(v) { ctx.setRestCancelChime(v); }
    };

    // ============ Guided set runner ============
    //
    // The default way to log a strength set, and the answer to "inputting a set
    // is clunky". The clunk was never the number of controls — it was that the
    // app showed you last week's 100 × 5 in grey placeholder text and then
    // refused to log it until you typed it back in. Here those numbers are real,
    // already-committed values and the button is one tap. Changing them is the
    // exception, so changing them is what costs a gesture.
    //
    // Deliberately NOT a wizard. A screen per decision optimises the first set
    // and is paid for on the twentieth; this is one screen that morphs, so the
    // numbers never leave your sight and there is nothing to navigate back
    // through. Rest is drawn in place for the same reason.
    //
    // Everything is a presentation of the same set objects, and logging goes
    // through the same commitStrengthSet the classic rows use.

    let runnerState = null;
    // Set when the user leaves the runner, so re-rendering the workout screen
    // does not drag them straight back into it. Cleared when a session begins.
    let guidedDismissed = false;

    const GUIDED_TYPES = new Set(["weighted", "bodyweight", "weighted_bodyweight"]);

    /** Every strength set in the session, flat, in the order you do them.
        Cardio, holds, intervals and custom metrics are absent on purpose: each
        already has a purpose-built runner, and a flow that only understands
        kg × reps would have to guess at them. */
    function guidedSteps(w) {
      const out = [];
      (w?.exercises || []).forEach((ex, ei) => {
        if (!GUIDED_TYPES.has(ex.type || "weighted")) return;
        (ex.sets || []).forEach((s, si) => out.push({ ei, si, ex, s, exType: ex.type || "weighted" }));
      });
      return out;
    }

    /** Is there anything left for the guided runner to do in this session? */
    function guidedHasWork(w) {
      return guidedSteps(w).some(st => !st.s.done);
    }

    function closeSetRunner({ dismiss = true } = {}) {
      if (!runnerState) return;
      const o = runnerState;
      runnerState = null;
      o.ac.abort();
      if (o.releaseFocus) o.releaseFocus();
      o.overlay.remove();
      if (dismiss) guidedDismissed = true;
      // A rest window that was running inside the runner needs its standalone
      // overlay back, or the countdown keeps ticking with nothing on screen.
      renderRestTimer();
    }

    // Opening is asynchronous (exercise defs, bodyweight, per-exercise history),
    // and renderActiveWorkout can fire twice in quick succession. Without an
    // in-flight flag the second call clears the `runnerState` guard before the
    // first has set it, and two runners stack.
    let guidedOpening = false;

    async function openSetRunner(opts = {}) {
      const w = state.activeWorkout;
      if (!w || guidedOpening) return;
      let steps = guidedSteps(w);
      if (!steps.length) { toast("Nothing in this session logs in sets and reps"); return; }
      if (runnerState) closeSetRunner({ dismiss: false });
      guidedOpening = true;
      try {
        await buildSetRunner(w, opts);
      } finally { guidedOpening = false; }
    }

    async function buildSetRunner(w, opts) {
      let steps = guidedSteps(w);
      const defs = await getAllExercises();
      const bwKg = await getBodyweightKg();
      // Last session's sets for every exercise in the plan, fetched once.
      // getHistoryFor walks the whole workout store, and the prefill reads it on
      // every render — doing it per set would re-read the database ~20 times.
      const prevByEx = new Map();
      for (const id of new Set(steps.map(st => st.ex.exerciseId))) {
        const h = await getHistoryFor(id);
        prevByEx.set(id, h.find(x => x.workoutId !== w.id) || null);
      }

      /** The number this set opens on. Anything already entered wins, then the
          set you just did in this session, then the same set index last time,
          then that session's final set. Null only when the movement has never
          been logged at all — which is the one case that needs typing. */
      function prefill(step, field) {
        const { ex, si, s } = step;
        if (s[field] != null && s[field] !== "") return s[field];
        for (let k = si - 1; k >= 0; k--) {
          const p = ex.sets[k];
          if (p && p[field] != null && p[field] !== "") return p[field];
        }
        const psets = prevByEx.get(ex.exerciseId)?.sets || [];
        const at = psets[si] || psets[psets.length - 1];
        return at && at[field] != null && at[field] !== "" ? at[field] : null;
      }

      let cursor = steps.findIndex(st => !st.s.done);
      if (cursor < 0) cursor = 0;
      if (opts.exIdx != null) {
        const i = steps.findIndex(st => st.ei === opts.exIdx && !st.s.done);
        if (i >= 0) cursor = i;
      }

      /** Next unlogged set after `from`, wrapping once so a set skipped earlier
          is still offered rather than stranded. -1 when the plan is complete. */
      function nextCursor(from) {
        for (let i = from + 1; i < steps.length; i++) if (!steps[i].s.done) return i;
        for (let i = 0; i <= from && i < steps.length; i++) if (!steps[i].s.done) return i;
        return -1;
      }

      const overlay = el("div", {
        class: "srun", "data-testid": "set-runner",
        role: "dialog", "aria-modal": "true", "aria-label": "Guided set logging"
      });
      const body = el("div", { class: "srun-body" });
      overlay.appendChild(body);
      // Focus lands on LOG SET, which is the only thing this screen is for.
      let releaseRunnerFocus = null;

      // True only while commitStrengthSet is in flight. Committing starts the
      // rest timer, which calls renderRestTimer, which asks us to repaint — with
      // the cursor still on the set we have only just logged. Advance first,
      // paint once.
      let committing = false;

      const fmtKg = (v) => (v == null ? "—" : String(Math.round(v * 100) / 100));

      function lastLine(step) {
        const prev = prevByEx.get(step.ex.exerciseId);
        if (!prev) return "First time logging this";
        const psets = prev.sets || [];
        const at = psets[step.si] || psets[psets.length - 1];
        if (!at) return "First time logging this";
        const when = U.formatDate ? U.formatDate(prev.date) : prev.date;
        return step.exType === "bodyweight"
          ? `${when} · ${at.reps ?? "—"} reps`
          : `${when} · ${U.formatWeight(at.weight)} × ${at.reps ?? "—"}`;
      }

      function render() {
        clear(body);
        // The way out belongs to both views. Drawing it only on the set view
        // meant a rest window you could not leave without skipping it first.
        body.appendChild(topBar());
        if (state.restTimer) { renderResting(); return; }
        renderSet();
      }

      function leave() { closeSetRunner(); renderMainKeepScroll(); }

      function topBar() {
        const doneCount = steps.filter(x => x.s.done).length;
        return el("div", { class: "srun-top" },
          el("button", {
            class: "srun-exit", type: "button", "data-testid": "srun-exit",
            "aria-label": "Switch to the classic set list",
            on: { click: leave }
          }, el("span", { html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>' }), "Classic"),
          el("div", { class: "srun-count", "data-testid": "srun-count" },
            `${doneCount} of ${steps.length} sets`),
          el("button", {
            class: "srun-finish", type: "button", "data-testid": "srun-finish",
            on: { click: leave }
          }, "Finish")
        );
      }

      // ---- the set view -----------------------------------------------------
      function renderSet() {
        const step = steps[cursor];
        if (!step) { renderAllDone(); return; }
        const { ex, si, exType } = step;
        const def = defs.find(d => d.id === ex.exerciseId) || null;
        const isBw = exType === "bodyweight";
        const setCount = (ex.sets || []).length;
        const exOrder = [...new Set(steps.map(x => x.ei))];

        // Display units for the whole of this screen: the figure, the deltas and
        // the wheel are all things the user reads and spins. commitStrengthSet
        // turns it back into kilograms on the way out.
        let curW = U.toDisplayWeight(prefill(step, "weight"));
        let curR = prefill(step, "reps");

        body.appendChild(el("div", { class: "srun-eyebrow" },
          `EXERCISE ${exOrder.indexOf(step.ei) + 1} OF ${exOrder.length}`));
        body.appendChild(el("h2", { class: "srun-name", "data-testid": "srun-name" }, ex.name));
        body.appendChild(el("div", { class: "srun-setline", "data-testid": "srun-setline" },
          `SET ${si + 1} OF ${setCount}`));

        // ---- the two numbers ------------------------------------------------
        // Tap for the exact value, hold for a nudge. Same bargain the set row's
        // "···" makes: the precise path is the obvious one, the fast path is a
        // gesture for whoever wants it.
        const figures = el("div", { class: "srun-figures" });

        const mkFigure = ({ key, unit, get, set, pad, deltas }) => {
          const valSpan = el("span", { class: "srun-fig-val" }, get() == null ? "—" : String(get()));
          const btn = el("button", {
            type: "button", class: "srun-fig", "data-testid": `srun-${key}`,
            "aria-label": `${key}: ${get() == null ? "not set" : get()} ${unit}. Tap to change.`
          }, valSpan, el("span", { class: "srun-fig-unit" }, unit));

          const paint = () => {
            const v = get();
            const txt = v == null ? "—" : String(v);
            valSpan.textContent = txt;
            // 82.5 has to fit beside a rep count on a 390px screen. Step the size
            // down by digit count rather than letting the row wrap or clip —
            // "1" and "112.5" both have to stay readable at arm's length.
            valSpan.style.fontSize = txt.length >= 5 ? "clamp(34px, 12vw, 54px)"
              : txt.length === 4 ? "clamp(42px, 15vw, 68px)" : "";
            btn.classList.toggle("is-empty", v == null);
            btn.setAttribute("aria-label", `${key}: ${v == null ? "not set" : v} ${unit}. Tap to change.`);
          };
          paint();

          // The pad writes into a real input so openNumPad — wheels, quick-fill
          // chips, the lot — is reused rather than reimplemented.
          const input = el("input", { type: "number", class: "srun-hidden-input", tabindex: "-1", "aria-hidden": "true" });
          input.value = get() == null ? "" : String(get());
          attachNumPad(input, { ...pad, noNext: true });
          input.addEventListener("input", () => {
            set(input.value === "" ? null : Number(input.value));
            paint();
          });
          btn.addEventListener("click", () => { if (!btn.classList.contains("radial-suppressed")) input.click(); });
          body.appendChild(input);

          attachRadial(btn, {
            label: `Adjust ${key}`,
            // The big glyph is where you land, the small label is the step. You
            // aim a radial by direction, so what wants confirming is the result
            // — "+2.5" tells you nothing you did not already intend.
            items: deltas.map(d => ({
              key: `${key}${d > 0 ? "p" : "m"}${String(Math.abs(d)).replace(".", "_")}`,
              icon: `<span class="radial-num">${get() == null ? (d > 0 ? "+" : "−") + Math.abs(d) : fmtKg(Math.max(0, get() + d))}</span>`,
              label: `${d > 0 ? "+" : "−"}${Math.abs(d)}`,
              onPick: () => {
                const base = get() == null ? 0 : get();
                const nv = Math.max(0, Math.round((base + d) * 100) / 100);
                set(nv);
                input.value = String(nv);
                paint();
                try { navigator.vibrate && navigator.vibrate(10); } catch (_) {}
              }
            }))
          });
          return btn;
        };

        if (!isBw) {
          figures.appendChild(mkFigure({
            key: "weight", unit: U.weightUnit(),
            get: () => curW, set: (v) => { curW = v; },
            deltas: U.isImperial() ? [-10, -5, 5, 10] : [-5, -2.5, 2.5, 5],
            pad: {
              label: `${ex.name} · set ${si + 1} · ${exType === "weighted_bodyweight" ? "added weight" : "weight"}`,
              unit: U.weightUnit(), step: U.weightStep(), decimals: exType !== "weighted_bodyweight",
              allowMinus: exType === "weighted_bodyweight",
              wheel: { min: exType === "weighted_bodyweight" ? -100 : 0, max: U.weightWheelMax(), frac: "quarter", tens: exType !== "weighted_bodyweight" },
              hint: lastLine(step)
            }
          }));
          figures.appendChild(el("span", { class: "srun-x", "aria-hidden": "true" }, "×"));
        }
        figures.appendChild(mkFigure({
          key: "reps", unit: "reps",
          get: () => curR, set: (v) => { curR = v; },
          deltas: [-2, -1, 1, 2],
          pad: {
            label: `${ex.name} · set ${si + 1} · reps`,
            unit: "reps", step: 1, wheel: { min: 1, max: 60 }, hint: lastLine(step)
          }
        }));
        // The numbers and what they came from are one object, centred together —
        // otherwise the reference line drifts to the bottom of the screen and
        // reads as a footnote about something else.
        body.appendChild(el("div", { class: "srun-center" }, figures,
          el("div", { class: "srun-last", "data-testid": "srun-last" }, lastLine(step))));

        // ---- the one tap ------------------------------------------------------
        const logBtn = el("button", {
          class: "srun-log", type: "button", "data-testid": "srun-log",
          on: { click: async () => {
            committing = true;
            let ok = false;
            try {
              ok = await commitStrengthSet(ex, step.s, { weight: isBw ? 0 : curW, reps: curR, exType, def, bwKg });
            } finally { committing = false; }
            if (!ok) { render(); return; }
            announce(isBw
              ? `Logged ${curR} reps of ${ex.name}`
              : `Logged ${U.formatWeight(U.fromDisplayWeight(curW))} for ${curR} reps of ${ex.name}`);
            markExerciseFinished(ex);
            steps = guidedSteps(w);
            const nxt = nextCursor(cursor);
            if (nxt < 0) { cursor = Math.max(0, steps.length - 1); renderAllDone(); return; }
            cursor = nxt;
            render();
          } }
        }, "LOG SET");
        // Copying last session's set count, which the classic card has always
        // offered and this screen did not. A new exercise starts with one set,
        // so the runner announced "SET 1 OF 1" and "Last one" to somebody who
        // did four of them last Tuesday — turning the one-tap screen into
        // Log, + Add set, Log, + Add set. Only offered before anything is
        // logged, because it replaces the set list rather than extending it.
        const prevForEx = prevByEx.get(ex.exerciseId);
        const canUseLast = prevForEx
          && !(ex.sets || []).some((x) => x.done)
          && cloneSetsForReplay(prevForEx.sets, exType).length > (ex.sets || []).length;
        const useLastBtn = canUseLast ? el("button", {
          class: "srun-minor-btn", type: "button", "data-testid": "srun-use-last",
          title: `Copy last session — ${U.formatDate(prevForEx.date)}`,
          on: { click: async () => {
            ex.sets = cloneSetsForReplay(prevForEx.sets, exType);
            await Storage.saveWorkout(w);
            steps = guidedSteps(w);
            const i = steps.findIndex((x) => x.ei === step.ei && x.si === 0);
            if (i >= 0) cursor = i;
            render();
          } }
        }, `Use last · ${cloneSetsForReplay(prevForEx.sets, exType).length} sets`) : null;

        const foot = el("div", { class: "srun-foot" }, logBtn,
          el("div", { class: "srun-minor" },
            useLastBtn,
            el("button", {
              class: "srun-minor-btn", type: "button", "data-testid": "srun-skip",
              on: { click: () => { const n = nextCursor(cursor); if (n < 0) { renderAllDone(); return; } cursor = n; render(); } }
            }, "Skip set"),
            el("button", {
              class: "srun-minor-btn", type: "button", "data-testid": "srun-addset",
              on: { click: async () => {
                ex.sets.push(emptySetForType(exType));
                await Storage.saveWorkout(w);
                steps = guidedSteps(w);
                const i = steps.findIndex(x => x.ei === step.ei && x.si === ex.sets.length - 1);
                if (i >= 0) cursor = i;
                render();
              } }
            }, "+ Add set")
          )
        );
        body.appendChild(foot);

        const nxt = steps[nextCursor(cursor)];
        body.appendChild(el("div", { class: "srun-next" },
          nxt && nxt !== step
            ? `Up next · ${nxt.ex.name} · set ${nxt.si + 1}`
            : "Last one"));
      }

      /** Once every set of an exercise is logged, the classic pager should agree
          that it is done — otherwise leaving the runner shows a card that looks
          untouched. */
      function markExerciseFinished(ex) {
        if (!ex.finished && (ex.sets || []).length && ex.sets.every(x => x.done)) {
          ex.finished = true;
          Storage.saveWorkout(w);
        }
      }

      // ---- the rest view ----------------------------------------------------
      // Same screen, same countdown driver. The ids are the ones
      // updateRestTimerUI writes to every 250ms, so nothing about the clock is
      // duplicated here — only how it looks.
      function renderResting() {
        const nxt = steps[nextCursor(cursor - 1)] || steps[cursor];
        const wrap = el("div", { class: "srun-rest", id: "rest-timer", "data-testid": "srun-rest" });
        wrap.appendChild(el("div", { class: "srun-eyebrow" }, "REST"));

        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("class", "rest-ring");
        svg.setAttribute("viewBox", "0 0 220 220");
        for (const [cls, id] of [["rest-ring-track", null], ["rest-ring-fill", "rest-ring-fill"]]) {
          const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
          c.setAttribute("class", cls);
          c.setAttribute("cx", "110"); c.setAttribute("cy", "110"); c.setAttribute("r", "100");
          if (id) {
            c.setAttribute("id", id);
            c.setAttribute("stroke-dasharray", String(REST_RING_C));
            c.setAttribute("stroke-dashoffset", "0");
          }
          svg.appendChild(c);
        }
        wrap.appendChild(el("div", { class: "rest-ring-wrap" }, svg,
          el("div", { class: "rest-ring-center" },
            el("div", { class: "rest-value", id: "rest-value" }, "—"))));

        wrap.appendChild(el("div", { class: "srun-rest-next", "data-testid": "srun-rest-next" },
          nxt
            ? `Up next · ${nxt.ex.name} · set ${nxt.si + 1} of ${(nxt.ex.sets || []).length}`
            : "That was the last set"));

        wrap.appendChild(el("div", { class: "srun-rest-actions" },
          el("button", {
            class: "srun-minor-btn", type: "button", "data-testid": "srun-rest-add15",
            on: { click: () => {
              if (!state.restTimer) return;
              state.restTimer.endsAt += 15000;
              state.restTimer.totalSec = (state.restTimer.totalSec || 90) + 15;
              if (state.restCancelChime) state.restCancelChime();
              try { state.restCancelChime = IntervalRunner.scheduleChime((state.restTimer.endsAt - Date.now()) / 1000); } catch (_) {}
              updateRestTimerUI(Math.max(0, Math.round((state.restTimer.endsAt - Date.now()) / 1000)));
            } }
          }, "+15s"),
          el("button", {
            class: "srun-log srun-log-sm", type: "button", "data-testid": "srun-rest-skip",
            on: { click: () => stopRestTimer() }
          }, "Start next set")
        ));
        body.appendChild(wrap);
        updateRestTimerUI(Math.max(0, Math.round((state.restTimer.endsAt - Date.now()) / 1000)));
      }

      // ---- the end ----------------------------------------------------------
      // The only celebration in the runner. A cheer after every set stops being a
      // reward by the fourth one and becomes something to dismiss; a PR still
      // toasts from commitStrengthSet, which is the thing actually worth saying.
      function renderAllDone() {
        clear(body);
        const done = steps.filter(x => x.s.done);
        const vol = Math.round(done.reduce((a, x) => a + ((x.s.weight || 0) * (x.s.reps || 0)), 0));
        body.appendChild(el("div", { class: "srun-done", "data-testid": "srun-done" },
          el("div", { class: "srun-done-emoji" }, "💪"),
          el("h2", { class: "srun-name" }, "Every set logged"),
          el("div", { class: "srun-done-stats" },
            el("div", { class: "srun-done-stat" },
              el("div", { class: "srun-done-val" }, String(done.length)),
              el("div", { class: "srun-done-lbl" }, "sets")),
            el("div", { class: "srun-done-stat" },
              el("div", { class: "srun-done-val" }, vol > 0 ? vol.toLocaleString("en-GB") : "—"),
              el("div", { class: "srun-done-lbl" }, "kg volume"))
          ),
          el("button", {
            class: "srun-log", type: "button", "data-testid": "srun-done-cta",
            on: { click: () => { closeSetRunner(); renderMainKeepScroll(); } }
          }, "Review & finish")
        ));
      }

      const onKey = (e) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSetRunner(); renderMainKeepScroll(); }
      };
      const ac = new AbortController();
      document.addEventListener("keydown", onKey, { capture: true, signal: ac.signal });
      document.body.appendChild(overlay);
      // paint() is what renderRestTimer calls; it is a no-op mid-commit so the
      // screen never shows the set that is in the middle of being logged.
      runnerState = { overlay, ac, paint: () => { if (!committing) render(); } };
      render();
      // After the first render, so there is a LOG SET button to land on.
      releaseRunnerFocus = trapFocus(overlay, { initial: overlay.querySelector('[data-testid="srun-log"]') });
      runnerState.releaseFocus = () => { if (releaseRunnerFocus) { releaseRunnerFocus(); releaseRunnerFocus = null; } };
    }

    return {
      guidedHasWork,
      closeSetRunner,
      openSetRunner,
      buildSetRunner,
      getRunnerState: () => runnerState,
      isGuidedDismissed: () => guidedDismissed,
      resetGuidedDismissed: () => { guidedDismissed = false; }
    };
  });
})();
