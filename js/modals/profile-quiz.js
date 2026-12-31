// FitForge — Profile Quiz modal module (extracted from js/app.js).
(function () {
  window.FF.register("profileQuiz", (ctx) => {
    window.FF.assertDeps("profileQuiz", ctx, [
      "getPrefs",
      "getBodyweightKg",
      "hasLoggedBodyweight",
      "buildWheel",
      "wheelRange",
      "renderMain",
      "toast"
    ]);

    const { el, clear } = U;
    const { getBodyweightKg, hasLoggedBodyweight, buildWheel, wheelRange, renderMain, toast } = ctx;
    const state = {
      get prefs() { return ctx.getPrefs(); }
    };

    async function openProfileQuiz(opts = {}) {
      const firstRun = !!opts.firstRun;
      const startWeight = await getBodyweightKg();
      const bwLogged = await hasLoggedBodyweight();

      const draft = {
        profileName: state.prefs.profileName || "",
        sex: (state.prefs.sex === "male" || state.prefs.sex === "female") ? state.prefs.sex : null,
        age: (state.prefs.age != null && Number(state.prefs.age) >= 13) ? Number(state.prefs.age) : 25,
        dob: state.prefs.dob || null,
        heightCm: (state.prefs.heightCm != null && Number(state.prefs.heightCm) >= 100) ? Number(state.prefs.heightCm) : 175,
        weightKg: startWeight > 0 ? startWeight : U.DEFAULT_BW_KG,
        activityLevel: U.ACTIVITY_LEVELS[state.prefs.activityLevel] ? state.prefs.activityLevel : "light",
        goalIntent: U.normalizeGoalIntent(state.prefs.goalIntent)
      };

      const STEPS = ["name", "sex", "age", "height", "weight", "activity", "goal", "reveal"];
      const LAST_INPUT = STEPS.indexOf("goal"); // progress bar tops out here; reveal is the payoff
      let idx = 0;

      const overlay = el("div", { class: "pquiz", id: "profile-quiz", "data-testid": "profile-quiz" });

      const bar = el("div", { class: "pquiz-bar-fill" });
      const progress = el("div", { class: "pquiz-bar" }, bar);
      const backBtn = el("button", {
        type: "button", class: "pquiz-back", "data-testid": "pquiz-back",
        html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>'
      });
      const closeBtn = el("button", {
        type: "button", class: "pquiz-close", "data-testid": "pquiz-close",
        html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>'
      });
      const topbar = el("div", { class: "pquiz-topbar" }, backBtn, progress, closeBtn);
      const stage = el("div", { class: "pquiz-stage" });
      overlay.append(topbar, stage);

      function finishAndClose() {
        overlay.classList.add("is-closing");
        setTimeout(() => overlay.remove(), 220);
      }

      async function markSkipped() {
        if (!state.prefs.onboarded) {
          state.prefs.onboarded = true;
          await Storage.setPref("onboarded", true);
        }
      }

      backBtn.addEventListener("click", () => { if (idx > 0) goto(idx - 1, "back"); });
      closeBtn.addEventListener("click", async () => {
        if (firstRun) await markSkipped();
        finishAndClose();
      });

      // ---- small builders ----
      function choiceCard({ label, hint, icon, iconHtml, selected, onPick, testid }) {
        const card = el("button", {
          type: "button",
          class: "pquiz-choice" + (selected ? " is-sel" : ""),
          "data-testid": testid,
          on: { click: onPick }
        });
        if (iconHtml) card.appendChild(el("div", { class: "pquiz-choice-icon", html: iconHtml }));
        else if (icon) card.appendChild(el("div", { class: "pquiz-choice-icon" }, icon));
        card.appendChild(el("div", { class: "pquiz-choice-main" },
          el("div", { class: "pquiz-choice-label" }, label),
          hint ? el("div", { class: "pquiz-choice-hint" }, hint) : null
        ));
        if (selected) card.appendChild(el("div", {
          class: "pquiz-choice-tick",
          html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
        }));
        return card;
      }


      function stepShell({ eyebrow, title, subtitle, content, footer }) {
        return el("div", { class: "pquiz-panel" },
          el("div", { class: "pquiz-head" },
            eyebrow ? el("div", { class: "pquiz-eyebrow" }, eyebrow) : null,
            el("h2", { class: "pquiz-title" }, title),
            subtitle ? el("div", { class: "pquiz-sub" }, subtitle) : null
          ),
          el("div", { class: "pquiz-content" }, content),
          footer ? el("div", { class: "pquiz-foot" }, footer) : null
        );
      }

      function primaryBtn(label, onClick, testid) {
        return el("button", {
          type: "button", class: "btn btn-primary btn-block pquiz-next", "data-testid": testid || "pquiz-next",
          on: { click: onClick }
        }, label);
      }

      // ---- step renderers ----
      function renderName() {
        const input = el("input", {
          class: "input pquiz-text", type: "text", maxlength: "40",
          placeholder: "Your name", value: draft.profileName,
          "data-testid": "pquiz-name"
        });
        input.addEventListener("input", () => { draft.profileName = input.value; });
        const go = () => { draft.profileName = input.value.trim(); goto(idx + 1, "next"); };
        input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
        return stepShell({
          eyebrow: firstRun ? "Welcome to FitForge" : "Profile",
          title: "First — what should we call you?",
          subtitle: "Just for your home greeting. You can skip this.",
          content: el("div", { class: "pquiz-textwrap" }, input),
          footer: el("div", { class: "pquiz-footcol" },
            primaryBtn("Continue", go),
            el("button", { type: "button", class: "pquiz-skip", on: { click: () => goto(idx + 1, "next") } }, "Skip")
          )
        });
      }

      function renderSex() {
        const grid = el("div", { class: "pquiz-grid-2" });
        const opts = [
          { key: "male", label: "Male", icon: "♂" },
          { key: "female", label: "Female", icon: "♀" }
        ];
        for (const o of opts) {
          grid.appendChild(choiceCard({
            label: o.label, icon: o.icon,
            selected: draft.sex === o.key,
            testid: "pquiz-sex-" + o.key,
            onPick: () => { draft.sex = o.key; goto(idx + 1, "next"); }
          }));
        }
        return stepShell({
          eyebrow: "About you",
          title: "What's your biological sex?",
          subtitle: "Used to estimate how many calories your body burns.",
          content: grid
        });
      }

      function cmToFtIn(cm) {
        const totalIn = cm / 2.54;
        const ft = Math.floor(totalIn / 12);
        const inch = Math.round(totalIn - ft * 12);
        return `${ft}′${inch}″`;
      }

      function renderAge() {
        // Date of birth rather than age: it stays correct as time passes, and a
        // birthday is easier to recall accurately than "how old am I now?".
        const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const now = new Date();
        const maxYear = now.getFullYear() - 13;   // matches the old 13+ floor
        const minYear = now.getFullYear() - 100;
        const parsed = (draft.dob || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
        let y = parsed ? +parsed[1] : (now.getFullYear() - 25);
        let mo = parsed ? +parsed[2] : 1;
        let d = parsed ? +parsed[3] : 1;
        const daysIn = (yy, mm) => new Date(yy, mm, 0).getDate();

        const caption = el("div", { class: "quiz-wheel-unit text-faint", "data-testid": "quiz-dob-caption" });
        let dayWheel;
        const sync = () => {
          const max = daysIn(y, mo);
          if (d > max) { d = max; if (dayWheel) dayWheel.setValue(d); }
          draft.dob = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
          const age = U.ageFromDob(draft.dob);
          draft.age = age;   // keep the derived age for anything reading it
          caption.textContent = age != null ? `${age} years old` : "";
        };
        dayWheel = buildWheel({
          items: wheelRange(1, 31, 1), value: d, variant: "wheel-quiz", itemHeight: 54,
          testid: "quiz-wheel-dob-day", onChange: (v) => { d = v; sync(); }
        });
        const monWheel = buildWheel({
          items: MONTHS.map((m, i) => ({ value: i + 1, label: m })), value: mo,
          variant: "wheel-quiz", itemHeight: 54, testid: "quiz-wheel-dob-month",
          onChange: (v) => { mo = v; sync(); }
        });
        const yearWheel = buildWheel({
          items: wheelRange(minYear, maxYear, 1), value: y, variant: "wheel-quiz", itemHeight: 54,
          testid: "quiz-wheel-dob-year", onChange: (v) => { y = v; sync(); }
        });
        sync();
        return stepShell({
          eyebrow: "About you",
          title: "When were you born?",
          content: el("div", { class: "quiz-wheel" },
            el("div", { class: "dob-wheels" },
              el("div", { class: "dob-col" }, dayWheel.el),
              el("div", { class: "dob-col dob-col-month" }, monWheel.el),
              el("div", { class: "dob-col" }, yearWheel.el)
            ),
            caption),
          footer: primaryBtn("Continue", () => { sync(); goto(idx + 1, "next"); })
        });
      }

      function renderHeight() {
        // Imperial spins whole inches and reads out as feet-and-inches; metric
        // spins centimetres and shows the ft/in equivalent underneath. Either
        // way the draft holds centimetres.
        const imp = U.isImperial();
        const label = (cm) => imp ? `${U.formatHeight(cm)} · ${Math.round(cm)} cm` : `${cmToFtIn(cm)} · cm`;
        const cap = el("div", { class: "quiz-wheel-unit text-faint" }, label(draft.heightCm));
        const wheelC = buildWheel({
          items: imp
            ? wheelRange(48, 86, 1, (i) => `${Math.floor(i / 12)}′ ${i % 12}″`)
            : wheelRange(120, 220, 1),
          value: imp ? Math.round(draft.heightCm / 2.54) : Math.round(draft.heightCm),
          variant: "wheel-quiz", itemHeight: 54, testid: "quiz-wheel-height",
          onChange: (v) => {
            draft.heightCm = imp ? U.ftInToCm(Math.floor(v / 12), v % 12) : v;
            cap.textContent = label(draft.heightCm);
          }
        });
        return stepShell({
          eyebrow: "About you",
          title: "How tall are you?",
          content: el("div", { class: "quiz-wheel" }, wheelC.el, cap),
          footer: primaryBtn("Continue", () => {
            const v = wheelC.getValue();
            draft.heightCm = imp ? U.ftInToCm(Math.floor(v / 12), v % 12) : v;
            goto(idx + 1, "next");
          })
        });
      }

      function renderWeight() {
        // The wheel spins in whatever the user weighs themselves in; the draft
        // stays kilograms, because that is what gets stored.
        const imp = U.isImperial();
        const wheelC = buildWheel({
          items: imp ? wheelRange(66, 440, 1, v => String(v)) : wheelRange(30, 200, 0.5, v => String(v)),
          value: imp ? Math.round(U.toDisplayWeight(draft.weightKg)) : Math.round(draft.weightKg * 2) / 2,
          variant: "wheel-quiz", itemHeight: 54, testid: "quiz-wheel-weight",
          onChange: (v) => { draft.weightKg = imp ? U.fromDisplayWeight(v) : v; }
        });
        return stepShell({
          eyebrow: "About you",
          title: "What's your current weight?",
          subtitle: "You can update this any time from Home.",
          content: el("div", { class: "quiz-wheel" }, wheelC.el, el("div", { class: "quiz-wheel-unit text-faint" }, U.weightUnit())),
          footer: primaryBtn("Continue", () => {
            const v = wheelC.getValue();
            draft.weightKg = imp ? U.fromDisplayWeight(v) : v;
            goto(idx + 1, "next");
          })
        });
      }

      function renderActivity() {
        const list = el("div", { class: "pquiz-list" });
        for (const [key, meta] of Object.entries(U.ACTIVITY_LEVELS)) {
          list.appendChild(choiceCard({
            label: meta.label, hint: meta.hint,
            selected: draft.activityLevel === key,
            testid: "pquiz-activity-" + key,
            onPick: () => { draft.activityLevel = key; goto(idx + 1, "next"); }
          }));
        }
        return stepShell({
          eyebrow: "Your week",
          // A normal WEEK, training included. This said "outside the gym — gym
          // sessions are tracked separately" and it was the single most wrong
          // line in the app: the bands below already assume training, so
          // answering it that way put a desk-job lifter six hundred calories a
          // day under their own maintenance.
          title: "How active is a normal week?",
          subtitle: "Count your training — these already include it.",
          content: list
        });
      }

      function renderGoal() {
        const list = el("div", { class: "pquiz-list" });
        const goalIcon = { maintain: "⚖️", cut: "📉", cut_hard: "🔥", bulk: "📈", bulk_hard: "💪" };
        for (const [key, meta] of Object.entries(U.GOAL_INTENTS)) {
          list.appendChild(choiceCard({
            label: meta.label, hint: meta.hint, icon: goalIcon[key] || "🎯",
            selected: draft.goalIntent === key,
            testid: "pquiz-goal-" + key,
            onPick: () => { draft.goalIntent = key; goto(idx + 1, "next"); }
          }));
        }
        return stepShell({
          eyebrow: "Your goal",
          title: "What are you aiming for?",
          content: list
        });
      }

      function computeTargets() {
        const calc = U.computeEnergyBudget({
          sex: draft.sex, age: draft.age, dob: draft.dob, heightCm: draft.heightCm,
          activityLevel: draft.activityLevel, weightKg: draft.weightKg,
          workoutKcal: 0, goalIntent: draft.goalIntent,
          kcalOffset: state.prefs.kcalOffset || 0
        });
        const manualKcal = state.prefs.kcalGoalMode === "manual";
        const budget = manualKcal
          ? (state.prefs.kcalGoal || calc.budget || 2200)
          : (calc.complete ? calc.budget : (state.prefs.kcalGoal || 2200));
        const macros = U.computeMacroGoals({
          weightKg: draft.weightKg,
          kcalBudget: budget,
          // The goal the quiz just asked for, not the one on file — this runs
          // before anything is saved, and the reveal has to show the targets the
          // answers actually produce.
          proteinPerKg: U.resolveProteinPerKg(state.prefs.proteinPerKg, draft.goalIntent).perKg,
          fatPercent: state.prefs.fatPercent || U.DEFAULT_FAT_PERCENT
        });
        return { calc, budget, macros, manualKcal };
      }

      function renderReveal() {
        const { budget, macros } = computeTargets();
        const name = (draft.profileName || "").trim();
        const macroRow = el("div", { class: "pquiz-macros" },
          el("div", { class: "pquiz-macro" },
            el("div", { class: "pquiz-macro-v", "data-testid": "pquiz-protein" }, `${macros.protein}g`),
            el("div", { class: "pquiz-macro-k" }, "Protein")),
          el("div", { class: "pquiz-macro" },
            el("div", { class: "pquiz-macro-v" }, `${macros.carbs}g`),
            el("div", { class: "pquiz-macro-k" }, "Carbs")),
          el("div", { class: "pquiz-macro" },
            el("div", { class: "pquiz-macro-v" }, `${macros.fat}g`),
            el("div", { class: "pquiz-macro-k" }, "Fat"))
        );
        const content = el("div", { class: "pquiz-reveal" },
          el("div", { class: "pquiz-reveal-badge" }, "Your daily target"),
          el("div", { class: "pquiz-reveal-kcal", "data-testid": "pquiz-reveal-kcal" },
            el("span", { class: "pquiz-reveal-num" }, String(budget).replace(/\B(?=(\d{3})+(?!\d))/g, ",")),
            el("span", { class: "pquiz-reveal-unit" }, "kcal")
          ),
          macroRow,
          el("div", { class: "pquiz-reveal-note text-faint" },
            "Suggested from your profile — you can fine-tune everything in Settings.")
        );
        return stepShell({
          eyebrow: name ? `You're all set, ${name}` : "You're all set",
          title: "Here's your starting plan",
          content,
          footer: primaryBtn(firstRun ? "Start training" : "Save my profile", saveQuiz, "pquiz-finish")
        });
      }

      const RENDERERS = {
        name: renderName, sex: renderSex, age: renderAge, height: renderHeight,
        weight: renderWeight, activity: renderActivity, goal: renderGoal, reveal: renderReveal
      };

      async function saveQuiz() {
        const { budget, macros, manualKcal } = computeTargets();
        const manualMacros = state.prefs.macroGoalMode === "manual";

        // Persist profile basics
        state.prefs.profileName = (draft.profileName || "").trim();
        state.prefs.sex = draft.sex;
        // Telling us your sex here is more authoritative than a map toggle you
        // may have flipped earlier, so the body map follows the profile.
        if (draft.sex === "male" || draft.sex === "female") state.prefs.bodyMapSex = draft.sex;
        state.prefs.age = draft.age;
        state.prefs.dob = draft.dob || null;
        state.prefs.heightCm = draft.heightCm;
        state.prefs.activityLevel = draft.activityLevel;
        state.prefs.goalIntent = draft.goalIntent;
        state.prefs.onboarded = true;

        await Storage.setPref("profileName", state.prefs.profileName);
        await Storage.setPref("sex", draft.sex);
        if (draft.sex === "male" || draft.sex === "female") await Storage.setPref("bodyMapSex", draft.sex);
        await Storage.setPref("age", draft.age);
        await Storage.setPref("dob", draft.dob || null);
        await Storage.setPref("heightCm", draft.heightCm);
        await Storage.setPref("activityLevel", draft.activityLevel);
        await Storage.setPref("goalIntent", draft.goalIntent);
        await Storage.setPref("onboarded", true);

        // Log today's bodyweight if new or changed (never clobber an identical entry silently)
        if (!bwLogged || Math.abs(draft.weightKg - startWeight) > 0.01) {
          try {
            await Storage.saveBodyweight({ date: U.todayISO(), kg: draft.weightKg });
          } catch (_) { /* non-fatal */ }
        }

        // Auto modes: let the quiz set sensible calorie + macro targets. Manual
        // overrides set in Settings are left untouched.
        if (!manualKcal) {
          state.prefs.kcalGoalMode = "auto";
          state.prefs.kcalGoal = budget;
          await Storage.setPref("kcalGoalMode", "auto");
          await Storage.setPref("kcalGoal", budget);
        }
        if (!manualMacros) {
          state.prefs.macroGoalMode = "auto";
          state.prefs.proteinGoal = macros.protein;
          state.prefs.carbsGoal = macros.carbs;
          state.prefs.fatGoal = macros.fat;
          await Storage.setPref("macroGoalMode", "auto");
          await Storage.setPref("proteinGoal", macros.protein);
          await Storage.setPref("carbsGoal", macros.carbs);
          await Storage.setPref("fatGoal", macros.fat);
        }

        finishAndClose();
        renderMain();
        toast(`You're set — ${budget} kcal a day`);
      }

      function goto(next, dir) {
        idx = Math.max(0, Math.min(STEPS.length - 1, next));
        const stepId = STEPS[idx];
        const node = RENDERERS[stepId]();
        node.classList.add(dir === "back" ? "slide-in-back" : "slide-in-next");
        clear(stage);
        stage.appendChild(node);

        backBtn.style.visibility = idx > 0 ? "visible" : "hidden";
        const pct = Math.min(100, Math.round((Math.min(idx, LAST_INPUT) / LAST_INPUT) * 100));
        bar.style.width = pct + "%";
      }

      document.body.appendChild(overlay);
      goto(0, "next");
    }

    return { openProfileQuiz };
  });
})();
