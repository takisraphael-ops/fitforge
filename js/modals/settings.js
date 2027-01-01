// FitForge — Settings modal module (extracted from js/app.js).
(function () {
  window.FF.register("settings", (ctx) => {
    window.FF.assertDeps("settings", ctx, [
      "APP_VERSION",
      "ACCENTS",
      "DEFAULT_ACCENT",
      "BACKUP_REMINDER_EVERY",
      "GEAR_META",
      "GEAR_ORDER",
      "icons",
      "getPrefs",
      "setPrefs",
      "getActiveWorkout",
      "setActiveWorkout",
      "applyAccent",
      "syncThemeColorMeta",
      "getBodyweightKg",
      "hasLoggedBodyweight",
      "myKit",
      "backup",
      "openProfileQuiz",
      "openModal",
      "closeModal",
      "confirmDialog",
      "renderMain",
      "toast",
      "wheelField",
      "wheelizeSelect",
      "wheelRange"
    ]);

    const { el, clear } = U;
    const {
      APP_VERSION, ACCENTS, DEFAULT_ACCENT, BACKUP_REMINDER_EVERY,
      GEAR_META, GEAR_ORDER, icons,
      applyAccent, syncThemeColorMeta, getBodyweightKg, hasLoggedBodyweight, myKit,
      openProfileQuiz, openModal, closeModal, confirmDialog,
      renderMain, toast, wheelField, wheelizeSelect, wheelRange
    } = ctx;
    const {
      buildStorageHealthRow, buildAutoBackupRow, formatBackupWhen,
      exportData, exportCSV, importData
    } = ctx.backup;
    const state = {
      get prefs() { return ctx.getPrefs(); },
      set prefs(v) { ctx.setPrefs(v); },
      get activeWorkout() { return ctx.getActiveWorkout(); },
      set activeWorkout(v) { ctx.setActiveWorkout(v); }
    };

    async function openSettings(opts = {}) {
      const weightKg = await getBodyweightKg();
      const restI = el("input", { class: "input input-num", type: "number", value: state.prefs.defaultRestSec });
      const weeklyGoalI = el("input", {
        class: "input input-num", type: "number", inputmode: "numeric",
        min: "1", max: "14", step: "1",
        value: state.prefs.weeklyWorkoutGoal || 4
      });

      // ---- My kit: what equipment the user can actually get to ----
      const kitPicked = new Set(Array.isArray(state.prefs.myKit) ? state.prefs.myKit : []);
      const kitGrid = el("div", { class: "kit-grid", "data-testid": "kit-grid" });
      function syncKit() {
        for (const b of Array.from(kitGrid.children)) {
          const on = kitPicked.has(b.getAttribute("data-gear"));
          b.classList.toggle("active", on);
          b.setAttribute("aria-pressed", on ? "true" : "false");
        }
      }
      function setKit(list) {
        kitPicked.clear();
        list.forEach(g => kitPicked.add(g));
        syncKit();
      }
      for (const g of GEAR_ORDER) {
        kitGrid.appendChild(el("button", {
          class: "kit-chip", type: "button", "data-gear": g, "aria-pressed": "false",
          "data-testid": `kit-${g}`,
          on: { click: () => { if (kitPicked.has(g)) kitPicked.delete(g); else kitPicked.add(g); syncKit(); } }
        }, GEAR_META[g]));
      }
      syncKit();

      // Wrap a hidden input/select with a tap-to-open wheel field. The original
      // control stays in the DOM (hidden) so existing preview/save reads and
      // change listeners keep working unchanged.
      function wheelWrap(inputEl, { title, items, unit, testid }) {
        inputEl.style.display = "none";
        const field = wheelField({
          value: inputEl.value, items, unit, title, testid,
          onPick: (v) => {
            inputEl.value = String(v);
            inputEl.dispatchEvent(new Event("input", { bubbles: true }));
            inputEl.dispatchEvent(new Event("change", { bubbles: true }));
          }
        });
        return el("div", { class: "wheel-field-wrap" }, field, inputEl);
      }

      const nameI = el("input", {
        class: "input", type: "text", maxlength: "40", placeholder: "e.g. Takis",
        value: state.prefs.profileName || "",
        "data-testid": "input-profile-name"
      });

      // ---- Energy profile fields ----
      const sexS = el("select", { class: "select" },
        el("option", { value: "" }, "Select…"),
        el("option", { value: "male" }, "Male"),
        el("option", { value: "female" }, "Female")
      );
      sexS.value = state.prefs.sex || "";

      const ageI = el("input", {
        class: "input input-num", type: "number", inputmode: "numeric",
        min: "13", max: "100", placeholder: "e.g. 28",
        // Shows the age derived from DOB when one is set.
        value: U.effectiveAge(state.prefs) ?? ""
      });
      const heightI = el("input", {
        class: "input input-num", type: "number", inputmode: "decimal",
        min: "100", max: "250", step: "0.1", placeholder: "e.g. 178",
        value: state.prefs.heightCm ?? ""
      });

      const activityS = el("select", { class: "select" });
      for (const [key, meta] of Object.entries(U.ACTIVITY_LEVELS)) {
        activityS.appendChild(el("option", { value: key }, meta.label));
      }
      activityS.value = state.prefs.activityLevel && U.ACTIVITY_LEVELS[state.prefs.activityLevel]
        ? state.prefs.activityLevel : "light";

      const activityHint = el("div", { class: "text-xs text-faint mt-8" },
        U.ACTIVITY_LEVELS[activityS.value]?.hint || "");

      const goalIntentS = el("select", { class: "select" });
      for (const [key, meta] of Object.entries(U.GOAL_INTENTS)) {
        goalIntentS.appendChild(el("option", { value: key }, meta.label));
      }
      goalIntentS.value = U.normalizeGoalIntent(state.prefs.goalIntent);
      const goalIntentHint = el("div", { class: "text-xs text-faint mt-8" },
        U.GOAL_INTENTS[goalIntentS.value]?.hint || "");

      const offsetI = el("input", {
        class: "input input-num", type: "number", inputmode: "numeric",
        min: String(U.KCAL_OFFSET_MIN), max: String(U.KCAL_OFFSET_MAX), step: "10",
        placeholder: "0",
        value: state.prefs.kcalOffset ?? 0
      });
      const offsetHint = el("div", { class: "text-xs text-faint mt-8" },
        "After a few weeks of tracking, nudge this if the scale isn't moving as expected (e.g. −150). Range " +
        `${U.KCAL_OFFSET_MIN} to +${U.KCAL_OFFSET_MAX}.`
      );

      // What the logs say, next to the field it would fill in. The offset has
      // always been the right mechanism for "the equation is wrong about me" —
      // it just never said what to put in it, so it stayed at zero.
      const calibCard = el("div", { class: "card calib-card", "data-testid": "calib-card" });
      async function renderCalibration() {
        clear(calibCard);
        const [bws, meals] = await Promise.all([Storage.getBodyweights(), Storage.getMeals()]);
        const intakeByDate = {};
        for (const m of meals || []) {
          if (!m || !m.date) continue;
          intakeByDate[m.date] = (intakeByDate[m.date] || 0) + (Number(m.kcal) || 0);
        }
        const est = U.estimateMaintenance({ weighIns: bws || [], intakeByDate });
        calibCard.appendChild(el("div", { class: "calib-title" }, "What your logs say"));

        if (!est.ok) {
          calibCard.appendChild(el("div", { class: "text-xs text-faint", "data-testid": "calib-blocked" },
            "Not enough logged yet to measure your maintenance. This needs " +
            est.reasons.map((r) => r.text).join(", and ") + "."));
          // Naming the arithmetic even while it is unavailable, because the
          // requirements read as arbitrary until you know what they are for.
          calibCard.appendChild(el("div", { class: "text-xs text-faint mt-8" },
            "Weight moves on water as much as on fat, so short stretches and patchy food logs " +
            "produce a number that looks exact and is mostly noise."));
          return;
        }

        // Against the rest-day figure: measured maintenance is a long-run
        // average that already includes however much this person trains.
        const restDay = U.computeEnergyBudget({
          sex: sexS.value, age: parseInt(ageI.value, 10), heightCm: parseFloat(heightI.value),
          activityLevel: activityS.value, weightKg, workoutKcal: 0,
          goalIntent: goalIntentS.value, kcalOffset: 0
        });
        const dir = est.deltaKg < 0 ? "lost" : (est.deltaKg > 0 ? "gained" : "held");
        const amount = Math.abs(est.deltaKg) < 0.05
          ? "held steady"
          : `${dir} ${U.trimNum(Math.abs(U.toDisplayWeight(est.deltaKg)))}${U.weightUnit()}`;
        calibCard.appendChild(el("div", { class: "text-sm", "data-testid": "calib-measured" },
          `Over ${est.elapsedDays} days you ${amount} while averaging ${est.avgIntake} kcal a day. ` +
          `That puts your maintenance near ${est.maintenance}.`));
        calibCard.appendChild(el("div", { class: "text-xs text-faint mt-8" },
          `From ${est.weighIns} weigh-ins and ${est.loggedDays} days of food. ` +
          "Rounded — it is not exact to the calorie."));

        if (!restDay.complete) {
          calibCard.appendChild(el("div", { class: "text-xs text-faint mt-8" },
            "Fill in the profile above and this can be compared with the estimate."));
          return;
        }
        const sug = U.offsetFromMeasured(est.maintenance, restDay.tdee);
        if (!sug) return;
        const gap = sug.raw;
        if (Math.abs(gap) < 50) {
          calibCard.appendChild(el("div", { class: "text-sm mt-8", "data-testid": "calib-agrees" },
            `The estimate says ${restDay.tdee}, so it already agrees with you. Nothing to change.`));
          return;
        }
        calibCard.appendChild(el("div", { class: "text-sm mt-8" },
          `The estimate says ${restDay.tdee} — ${Math.abs(gap)} ${gap > 0 ? "below" : "above"} what your logs show.`));
        if (sug.clamped) {
          calibCard.appendChild(el("div", { class: "text-xs text-faint mt-8" },
            `A tweak of ${gap} is outside the ${U.KCAL_OFFSET_MIN} to +${U.KCAL_OFFSET_MAX} range, so this would set ` +
            `${sug.offset}. A gap that large usually means a water swing rather than a real difference — ` +
            "worth another fortnight before trusting it."));
        }
        if (includeTrainingCb.checked) {
          calibCard.appendChild(el("div", { class: "text-xs text-faint mt-8", "data-testid": "calib-training-warning" },
            "Training burn is being added to your food room as well. What the scale measured already " +
            "includes your training, so applying this would count it twice — turn that off first."));
        }
        calibCard.appendChild(el("button", {
          class: "btn btn-sm btn-primary mt-8", type: "button", "data-testid": "calib-apply",
          on: { click: () => { offsetI.value = String(sug.offset); refreshPreview(); toast("Personal tweak set — Save to keep it"); } }
        }, `Set personal tweak to ${sug.offset > 0 ? "+" : ""}${sug.offset}`));
      }

      const includeTrainingCb = el("input", {
        type: "checkbox",
        id: "include-training-food-room"
      });
      includeTrainingCb.checked = !!state.prefs.includeTrainingInFoodRoom;
      // The honest reason to leave this off is not that MET estimates are rough,
      // though they are. It is that the activity band above already contains
      // training, so switching this on counts it a second time.
      const includeTrainingHint = el("div", { class: "text-xs text-faint mt-8" },
        "Off by default, and best left off: the activity level above already includes your training, " +
        "so adding the session estimate on top counts it twice. You still see the estimate on Home."
      );

      const warmupCb = el("input", { type: "checkbox", id: "warmup-toggle" });
      warmupCb.checked = state.prefs.warmupPrompt !== false;
      const warmupHint = el("div", { class: "text-xs text-faint mt-8" },
        "Before a session, suggest dynamic movement prep for the muscles you're about to train, plus ramp sets into your first lift. Always skippable in one tap."
      );

      const guidedSetsCb = el("input", { type: "checkbox", id: "guided-sets-toggle" });
      guidedSetsCb.checked = state.prefs.guidedSets !== false;
      const guidedSetsHint = el("div", { class: "text-xs text-faint mt-8" },
        "On by default. Strength sets open one at a time, full screen, with last session's numbers already filled in — one tap to log. " +
        "Tap a number to change it, or hold it to nudge. The set list is always one tap away and stays the way to edit anything already logged."
      );

      const backupReminderCb = el("input", {
        type: "checkbox",
        id: "backup-reminder-toggle"
      });
      backupReminderCb.checked = state.prefs.backupReminder !== false;
      const backupReminderHint = el("div", { class: "text-xs text-faint mt-8" },
        `On by default. Your data lives only on this device. Every ${BACKUP_REMINDER_EVERY} logged workouts, ` +
        "FitForge offers to save a backup file so nothing is lost."
      );

      // Food room mode + own number
      let goalMode = state.prefs.kcalGoalMode === "manual" ? "manual" : "auto";
      const modeAutoBtn = el("button", { type: "button", class: "btn btn-sm energy-mode-btn" }, "Suggested");
      const modeManualBtn = el("button", { type: "button", class: "btn btn-sm energy-mode-btn" }, "My number");

      const kcalI = el("input", {
        class: "input input-num", type: "number", inputmode: "numeric",
        value: state.prefs.kcalGoal || 2200
      });

      // ---- Macro goals ----
      let macroMode = state.prefs.macroGoalMode === "manual" ? "manual" : "auto";
      const macroAutoBtn = el("button", { type: "button", class: "btn btn-sm energy-mode-btn" }, "Suggested");
      const macroManualBtn = el("button", { type: "button", class: "btn btn-sm energy-mode-btn" }, "My numbers");

      // The empty value is "follow my goal", and it is first because it is the
      // right answer for almost everyone: protein need rises in a deficit and
      // falls in a surplus, and the goal is already on this screen. Picking a
      // number pins it and the goal stops moving it.
      const proteinPerKgS = el("select", { class: "select" });
      proteinPerKgS.appendChild(el("option", { value: "" }, "Follow my goal"));
      for (const opt of U.PROTEIN_PER_KG_OPTIONS) {
        proteinPerKgS.appendChild(el("option", { value: String(opt.value) }, `${opt.label} — ${opt.hint}`));
      }
      const curPpk = Number(state.prefs.proteinPerKg);
      const ppkMatch = curPpk > 0 && U.PROTEIN_PER_KG_OPTIONS.find(o => Math.abs(o.value - curPpk) < 0.05);
      proteinPerKgS.value = ppkMatch ? String(ppkMatch.value) : "";
      /** The g/kg the current selection means, resolving "follow my goal". */
      const ppkNow = () => U.resolveProteinPerKg(
        proteinPerKgS.value === "" ? null : parseFloat(proteinPerKgS.value),
        goalIntentS.value);

      const fatPctI = el("input", {
        class: "input input-num", type: "number", inputmode: "numeric",
        min: "15", max: "45", step: "1",
        value: state.prefs.fatPercent || U.DEFAULT_FAT_PERCENT
      });

      const proteinGoalI = el("input", {
        class: "input input-num", type: "number", inputmode: "decimal",
        min: "0", step: "1", placeholder: "g",
        value: state.prefs.proteinGoal || ""
      });
      const carbsGoalI = el("input", {
        class: "input input-num", type: "number", inputmode: "decimal",
        min: "0", step: "1", placeholder: "g",
        value: state.prefs.carbsGoal || ""
      });
      const fatGoalI = el("input", {
        class: "input input-num", type: "number", inputmode: "decimal",
        min: "0", step: "1", placeholder: "g",
        value: state.prefs.fatGoal || ""
      });

      const macroPreview = el("div", { class: "energy-settings-preview text-sm text-muted" });
      const autoMacroFields = el("div", { class: "macro-goal-auto-fields" });
      const manualMacroFields = el("div", { class: "macro-goal-manual-fields macro-fields" });

      const preview = el("div", { class: "energy-settings-preview text-sm text-muted" });

      // Live hero: big food-room number + checklist (updated as fields change)
      const heroKcal = el("div", {
        class: "settings-hero-kcal",
        "data-testid": "settings-hero-kcal"
      }, "—");
      const heroSub = el("div", { class: "settings-hero-sub text-xs text-faint" }, "");
      const heroMacros = el("div", {
        class: "settings-hero-macros",
        "data-testid": "settings-hero-macros"
      }, "");
      const heroBadge = el("div", {
        class: "settings-hero-badge",
        "data-testid": "settings-hero-badge"
      }, "Estimate");
      const checklistEl = el("div", {
        class: "settings-checklist",
        "data-testid": "settings-checklist"
      });
      const settingsHero = el("div", {
        class: "settings-hero card",
        "data-testid": "settings-food-room-hero"
      },
        el("div", { class: "row-between", style: "align-items:flex-start; gap:8px" },
          el("div", { class: "settings-hero-label" }, "Today's food room"),
          heroBadge
        ),
        heroKcal,
        heroSub,
        heroMacros,
        checklistEl
      );

      const bwLogged = await hasLoggedBodyweight();

      function readProfileDraft() {
        return {
          sex: sexS.value || null,
          age: ageI.value === "" ? null : parseInt(ageI.value, 10),
          heightCm: heightI.value === "" ? null : parseFloat(heightI.value),
          activityLevel: activityS.value,
          weightKg,
          goalIntent: U.normalizeGoalIntent(goalIntentS.value),
          kcalOffset: U.normalizeKcalOffset(offsetI.value === "" ? 0 : offsetI.value)
        };
      }

      function currentKcalBudget(calc) {
        if (goalMode === "auto" && calc.complete) return calc.budget;
        const n = parseInt(kcalI.value, 10);
        return Number.isFinite(n) && n > 0 ? n : (calc.budget || state.prefs.kcalGoal || 2200);
      }

      function refreshMacroPreview(calc) {
        macroAutoBtn.classList.toggle("btn-primary", macroMode === "auto");
        macroManualBtn.classList.toggle("btn-primary", macroMode === "manual");
        autoMacroFields.style.display = macroMode === "auto" ? "" : "none";
        manualMacroFields.style.display = macroMode === "manual" ? "" : "none";

        const budget = currentKcalBudget(calc);
        const resolvedPpk = ppkNow();
        const ppk = resolvedPpk.perKg;
        const fatPct = parseFloat(fatPctI.value) || U.DEFAULT_FAT_PERCENT;
        const auto = U.computeMacroGoals({
          weightKg,
          kcalBudget: budget,
          proteinPerKg: ppk,
          fatPercent: fatPct
        });

        if (macroMode === "auto") {
          proteinGoalI.value = String(auto.protein);
          carbsGoalI.value = String(auto.carbs);
          fatGoalI.value = String(auto.fat);
          // Say where the g/kg came from. "2.2 g/kg" on its own reads as a number
          // the app picked out of the air; naming the goal that chose it makes it
          // checkable, and makes it obvious why it moved when the goal did.
          const why = resolvedPpk.fromGoal
            ? `protein at ${ppk} g/kg (${(U.GOAL_INTENTS[goalIntentS.value]?.label || "your goal").toLowerCase()})`
            : `protein at ${ppk} g/kg`;
          // When the budget could not hold what was asked for, say which way it
          // gave and why. Otherwise the numbers simply come out different from
          // the settings above them and look like a bug.
          let squeeze = "";
          if (auto.belowFatFloor) {
            squeeze = ` That food room is below the ${auto.fatFloorG}g of fat this bodyweight needs, so these add up ` +
              "to more than it. The budget is the thing to change.";
          } else if (auto.squeezed) {
            squeeze = ` Protein and fat did not both fit, so fat held its ${auto.fatFloorG}g floor ` +
              `(${U.MIN_FAT_PER_KG} g/kg) and protein came down to ` +
              `${Math.round((auto.protein / weightKg) * 100) / 100} g/kg.`;
          }
          macroPreview.textContent =
            `From ${weightKg} kg bodyweight, ${why}, fat ${fatPct}% of ${budget} food room, carbs fill the rest: ` +
            `P ${auto.protein}g · C ${auto.carbs}g · F ${auto.fat}g.` + squeeze;
        } else {
          const p = parseFloat(proteinGoalI.value) || 0;
          const c = parseFloat(carbsGoalI.value) || 0;
          const f = parseFloat(fatGoalI.value) || 0;
          const est = U.kcalFromMacros({ protein: p, carbs: c, fat: f });
          macroPreview.textContent = p || c || f
            ? `Your targets: P ${p || 0}g · C ${c || 0}g · F ${f || 0}g (about ${est} from macros).`
            : "Enter protein, carbs and fat targets in grams.";
        }
      }

      function setupSteps(calc) {
        const bodyDone = !!(sexS.value && ageI.value && heightI.value);
        const dayDone = !!(activityS.value && U.ACTIVITY_LEVELS[activityS.value]);
        const goalDone = !!(goalIntentS.value && U.GOAL_INTENTS[goalIntentS.value]);
        // "Follow my goal" is an empty select value and a complete answer, so
        // only the fat field is still required for the auto branch to be done.
        const macrosDone = macroMode === "manual"
          ? !!(parseFloat(proteinGoalI.value) || parseFloat(carbsGoalI.value) || parseFloat(fatGoalI.value))
          : !!fatPctI.value;
        return [
          {
            id: "body",
            label: "Body",
            done: bodyDone,
            hint: bodyDone
              ? (bwLogged ? `${weightKg} kg logged` : "Profile set · log bodyweight on Home")
              : "Sex, age, height"
          },
          {
            id: "day",
            label: "Day",
            done: dayDone,
            hint: dayDone ? (U.ACTIVITY_LEVELS[activityS.value]?.label || "Activity set") : "How active a normal day is"
          },
          {
            id: "goal",
            label: "Goal",
            done: goalDone,
            hint: goalDone ? (U.GOAL_INTENTS[goalIntentS.value]?.label || "Goal set") : "Cut, maintain or bulk"
          },
          {
            id: "macros",
            label: "Macros",
            done: macrosDone,
            hint: macrosDone
              ? (macroMode === "manual" ? "Your gram targets" : `${ppkNow().perKg} g/kg · fat ${fatPctI.value}%`)
              : "Protein and fat targets"
          }
        ];
      }

      function paintChecklist(steps) {
        clear(checklistEl);
        const doneCount = steps.filter(s => s.done).length;
        checklistEl.appendChild(el("div", { class: "settings-checklist-progress text-xs text-faint" },
          `${doneCount} of ${steps.length} setup steps`));
        const row = el("div", { class: "settings-checklist-row" });
        for (const step of steps) {
          row.appendChild(el("div", {
            class: "settings-check-step" + (step.done ? " is-done" : ""),
            title: step.hint,
            "data-testid": `settings-step-${step.id}`
          },
            el("div", { class: "settings-check-step-label" }, step.label),
            el("div", { class: "settings-check-step-hint" }, step.hint)
          ));
        }
        checklistEl.appendChild(row);
      }

      function refreshPreview() {
        activityHint.textContent = U.ACTIVITY_LEVELS[activityS.value]?.hint || "";
        goalIntentHint.textContent = U.GOAL_INTENTS[goalIntentS.value]?.hint || "";
        const draft = readProfileDraft();
        // Settings preview is rest-day style (no session burn). Home may add training if enabled.
        const calc = U.computeEnergyBudget({ ...draft, workoutKcal: 0 });
        modeAutoBtn.classList.toggle("btn-primary", goalMode === "auto");
        modeManualBtn.classList.toggle("btn-primary", goalMode === "manual");
        kcalI.disabled = goalMode === "auto" && calc.complete;

        const budget = currentKcalBudget(calc);
        const steps = setupSteps(calc);
        const profileReady = !!calc.complete;
        const isPersonal = goalMode === "manual" || (profileReady && bwLogged);

        clear(heroKcal);
        if (budget) {
          heroKcal.append(Math.round(budget).toLocaleString(), el("span", { class: "unit" }, "kcal"));
        } else {
          heroKcal.textContent = "—";
        }
        heroKcal.classList.toggle("is-estimate", !isPersonal);
        heroBadge.textContent = isPersonal
          ? (goalMode === "manual" ? "Set by you" : "Suggested")
          : "Estimate";
        heroBadge.className = "settings-hero-badge" + (isPersonal ? " is-personal" : " is-estimate");

        if (calc.complete) {
          if (goalMode === "auto") kcalI.value = String(calc.budget);
          const bits = [];
          if (goalMode === "manual") bits.push("Your number");
          else bits.push("Suggested");
          if (calc.goalLabel) bits.push(calc.goalLabel);
          if (calc.activityLabel) bits.push(calc.activityLabel);
          if (!bwLogged) bits.push("default bodyweight");
          heroSub.textContent = bits.join(" · ");

          const fmtAdj = (n) => (n > 0 ? `+${n}` : String(n));
          const movementExtra = Math.max(0, (calc.tdee || 0) - (calc.bmr || 0));
          const detailBits = [
            `${U.trimNum(U.toDisplayWeight(weightKg))} ${U.weightUnit()}`,
            `body baseline ${calc.bmr}`,
            `activity +${movementExtra}`,
            `hold-weight ${calc.maintenance}`
          ];
          if (calc.goalAdj) detailBits.push(`${calc.goalLabel || "goal"} ${fmtAdj(calc.goalAdj)}`);
          if (calc.kcalOffset) detailBits.push(`personal tweak ${fmtAdj(calc.kcalOffset)}`);
          detailBits.push(`room ${calc.budget}`);
          const trainNote = includeTrainingCb.checked
            ? "Training burn will be added on Home when you log workouts — on top of the activity level, which already counts it."
            : "Training burn is shown on Home; the activity level above already accounts for it.";
          preview.textContent = detailBits.join(" · ") + ". " + trainNote;
        } else {
          heroSub.textContent = "Starter estimate until body details are complete";
          preview.textContent = "Add sex, age, height and how active a normal day is to unlock a suggested food room.";
          if (goalMode === "auto") {
            kcalI.disabled = false;
          }
        }

        // Macro line on hero
        const ppk = ppkNow().perKg;
        const fatPct = parseFloat(fatPctI.value) || U.DEFAULT_FAT_PERCENT;
        let p, c, f;
        if (macroMode === "auto") {
          const auto = U.computeMacroGoals({
            weightKg,
            kcalBudget: budget,
            proteinPerKg: ppk,
            fatPercent: fatPct
          });
          p = auto.protein; c = auto.carbs; f = auto.fat;
        } else {
          p = parseFloat(proteinGoalI.value) || 0;
          c = parseFloat(carbsGoalI.value) || 0;
          f = parseFloat(fatGoalI.value) || 0;
        }
        heroMacros.textContent = (p || c || f)
          ? `P ${p || 0}g · C ${c || 0}g · F ${f || 0}g`
          : "Macros appear once targets are set";

        paintChecklist(steps);
        refreshMacroPreview(calc);
      }

      modeAutoBtn.addEventListener("click", () => { goalMode = "auto"; refreshPreview(); });
      modeManualBtn.addEventListener("click", () => {
        goalMode = "manual";
        kcalI.disabled = false;
        refreshPreview();
        setTimeout(() => kcalI.focus(), 30);
      });
      macroAutoBtn.addEventListener("click", () => { macroMode = "auto"; refreshPreview(); });
      macroManualBtn.addEventListener("click", () => {
        macroMode = "manual";
        refreshPreview();
        setTimeout(() => proteinGoalI.focus(), 30);
      });
      for (const node of [sexS, ageI, heightI, activityS, goalIntentS, offsetI, proteinPerKgS, fatPctI, kcalI, proteinGoalI, carbsGoalI, fatGoalI, includeTrainingCb]) {
        node.addEventListener("input", refreshPreview);
        node.addEventListener("change", refreshPreview);
      }
      refreshPreview();
      // Async because it reads the logs. Re-run when the profile or the training
      // toggle changes, since both change what it has to say — but not on every
      // keystroke in the offset field, which it does not depend on.
      renderCalibration();
      for (const node of [sexS, ageI, heightI, activityS, includeTrainingCb]) {
        node.addEventListener("change", () => { renderCalibration(); });
      }

      autoMacroFields.append(
        el("div", { class: "form-row" },
          el("div", { style: "flex:1" },
            el("label", { class: "label" }, "Protein target"),
            wheelWrap(proteinPerKgS, {
              title: "Protein per kg",
              items: U.PROTEIN_PER_KG_OPTIONS.map(o => ({ value: String(o.value), label: `${o.value} g/kg` })),
              testid: "wheel-proteinperkg"
            })
          ),
          el("div", { style: "flex:1" },
            el("label", { class: "label" }, "Fat (% of kcal)"),
            wheelWrap(fatPctI, {
              title: "Fat % of kcal", items: wheelRange(15, 45, 1), unit: "%", testid: "wheel-fatpct"
            })
          )
        )
      );
      manualMacroFields.append(
        el("div", { class: "form-row" },
          el("div", { style: "flex:1" }, el("label", { class: "label" }, "Protein (g)"), proteinGoalI),
          el("div", { style: "flex:1" }, el("label", { class: "label" }, "Carbs (g)"), carbsGoalI),
          el("div", { style: "flex:1" }, el("label", { class: "label" }, "Fat (g)"), fatGoalI)
        )
      );

      // Appearance / theme — moved here from the (now removed) header toggle.
      const isDarkNow = document.documentElement.classList.contains("dark");
      const themeLight = el("button", { type: "button", class: "seg-btn" + (!isDarkNow ? " active" : ""), "data-testid": "theme-light" }, "Light");
      const themeDark = el("button", { type: "button", class: "seg-btn" + (isDarkNow ? " active" : ""), "data-testid": "theme-dark" }, "Dark");
      const setThemeChoice = async (t) => {
        document.documentElement.classList.toggle("dark", t === "dark");
        syncThemeColorMeta();
        state.prefs.theme = t;
        await Storage.setPref("theme", t);
        themeLight.classList.toggle("active", t !== "dark");
        themeDark.classList.toggle("active", t === "dark");
        syncSwatches();
      };
      themeLight.addEventListener("click", () => setThemeChoice("light"));
      themeDark.addEventListener("click", () => setThemeChoice("dark"));

      // Accent swatches. Each shows its own colour for the mode you're currently
      // in, so what you tap is what you get rather than a fixed sample chip.
      const accentRow = el("div", { class: "accent-row", "data-testid": "accent-row", role: "radiogroup", "aria-label": "Theme colour" });
      const currentAccent = () => document.documentElement.getAttribute("data-accent") || DEFAULT_ACCENT;
      // The swatch fills come from CSS (`.accent-swatch[data-accent=…]`), which
      // carries a light and a dark pair just like the tokens do — so a swatch
      // always shows the tone you'd actually get in the mode you're in.
      function syncSwatches() {
        const cur = currentAccent();
        for (const b of Array.from(accentRow.children)) {
          const on = b.getAttribute("data-accent") === cur;
          b.classList.toggle("active", on);
          b.setAttribute("aria-checked", on ? "true" : "false");
        }
      }
      const setAccentChoice = async (id) => {
        applyAccent(id);
        state.prefs.accent = id;
        await Storage.setPref("accent", id);
        syncSwatches();
      };
      for (const a of ACCENTS) {
        accentRow.appendChild(el("button", {
          class: "accent-swatch", type: "button", role: "radio", "aria-checked": "false",
          "data-accent": a.id, "data-testid": `accent-${a.id}`,
          title: a.label, "aria-label": a.label,
          on: { click: () => setAccentChoice(a.id) }
        },
          el("span", { class: "accent-swatch-chip" }, el("span", { class: "accent-swatch-tick", html: icons.check })),
          el("span", { class: "accent-swatch-label" }, a.label)
        ));
      }
      syncSwatches();

      // Units. Stored data never changes — only what the app draws and what a
      // typed number is taken to mean — so switching is free and reversible.
      const unitBtn = (system, label, sub) => el("button", {
        class: "seg-btn" + (state.prefs.units === system ? " active" : ""),
        type: "button", "data-testid": `units-${system}`,
        on: { click: async () => {
          if (state.prefs.units === system) return;
          state.prefs.units = system;
          U.setUnits(system);
          await Storage.setPref("units", system);
          closeModal();
          renderMain();
          toast(system === "imperial" ? "Showing pounds and miles" : "Showing kilograms and kilometres");
          openSettings();
        } }
      }, el("span", {}, label), el("span", { class: "seg-btn-sub" }, sub));

      const unitsSection = el("div", {},
        el("div", { class: "settings-section-title mt-16" }, "Units"),
        el("div", { class: "seg-control seg-control-block" },
          unitBtn("metric", "Metric", "kg · km · cm"),
          unitBtn("imperial", "Imperial", "lb · mi · ft")),
        el("div", { class: "text-xs text-faint", style: "margin-top: 6px" },
          "Changes how weights and distances are shown and entered. Everything already logged is converted on screen, not rewritten — food macros stay in grams either way.")
      );

      const dateLocaleBtn = (loc, label, sub) => el("button", {
        class: "seg-btn" + ((state.prefs.dateLocale || "auto") === loc ? " active" : ""),
        type: "button", "data-testid": `date-locale-${loc}`,
        on: { click: async () => {
          if ((state.prefs.dateLocale || "auto") === loc) return;
          state.prefs.dateLocale = loc;
          U.setDateLocale(loc);
          await Storage.setPref("dateLocale", loc);
          closeModal();
          renderMain();
          toast(loc === "auto" ? "Using browser date format" : `Date format set to ${label}`);
          openSettings();
        } }
      }, el("span", {}, label), el("span", { class: "seg-btn-sub" }, sub));

      const dateFormatSection = el("div", {},
        el("div", { class: "settings-section-title mt-16" }, "Date format"),
        el("div", { class: "seg-control seg-control-block" },
          dateLocaleBtn("auto", "Auto", "Browser"),
          dateLocaleBtn("en-GB", "UK", "31 Dec"),
          dateLocaleBtn("en-US", "US", "Dec 31")),
        el("div", { class: "text-xs text-faint", style: "margin-top: 6px" },
          "Controls how dates are displayed on screen. Stored logs and backup exports always use ISO YYYY-MM-DD.")
      );

      const appearanceSection = el("div", {},
        el("div", { class: "settings-section-title mt-16" }, "Appearance"),
        el("div", { class: "seg-control seg-control-block" }, themeLight, themeDark),
        accentRow
      );

      const body = el("div", { class: "settings-body" },
        // Hero — always first so setup feels outcome-led
        settingsHero,

        // Friendly path: relaunch the guided quiz instead of editing the dense form.
        el("button", {
          class: "btn pquiz-launch", type: "button",
          "data-testid": "open-guided-setup",
          on: { click: () => { closeModal(); openProfileQuiz({ firstRun: false }); } }
        },
          el("span", { class: "pquiz-launch-emoji" }, "✨"),
          el("span", {},
            el("span", { class: "pquiz-launch-title" }, "Guided setup"),
            el("span", { class: "pquiz-launch-sub" }, "Redo your profile as a quick quiz")
          )
        ),

        appearanceSection,
        unitsSection,
        dateFormatSection,

        el("div", { class: "settings-section-title mt-16", "data-step": "1" }, "1 · Body"),
        el("div", { class: "text-xs text-faint", style: "margin: -4px 0 10px" },
          "Sex, age and height unlock a suggested food room. Weight uses your latest bodyweight entry on Home."),
        el("div", { class: "form-row" },
          el("div", { style: "flex:1" }, el("label", { class: "label" }, "Name (for the home greeting)"), nameI)
        ),
        el("div", { class: "form-row" },
          el("div", { style: "flex:1" }, el("label", { class: "label" }, "Sex"), wheelizeSelect(sexS, { title: "Sex" })),
          el("div", { style: "flex:1" }, el("label", { class: "label" }, "Age"), ageI)
        ),
        el("div", { class: "form-row" },
          el("div", { style: "flex:1" }, el("label", { class: "label" }, "Height (cm)"), heightI),
          el("div", { style: "flex:1" },
            el("label", { class: "label" }, "Bodyweight"),
            el("div", {
              class: "settings-bw-readout" + (bwLogged ? "" : " is-missing"),
              "data-testid": "settings-bw-readout"
            }, bwLogged ? `${U.trimNum(U.toDisplayWeight(weightKg))} ${U.weightUnit()} (from Home)` : "Not logged yet — use Home → Bodyweight")
          )
        ),

        el("div", { class: "settings-section-title mt-16", "data-step": "2" }, "2 · Your normal day"),
        el("div", { class: "text-xs text-faint", style: "margin: -4px 0 10px" },
          "How active you are outside the gym (desk day vs on your feet). Gym sessions are tracked separately."),
        el("div", { class: "form-row" },
          el("div", { style: "flex:1" },
            el("label", { class: "label" }, "How active is a normal day?"),
            wheelizeSelect(activityS, { title: "Daily activity" }), activityHint)
        ),

        el("div", { class: "settings-section-title mt-16", "data-step": "3" }, "3 · Goal"),
        el("div", { class: "form-row" },
          el("div", { style: "flex:1" },
            el("label", { class: "label" }, "What are you aiming for?"),
            wheelizeSelect(goalIntentS, { title: "Goal" }), goalIntentHint),
          el("div", { style: "flex:1" },
            el("label", { class: "label" }, "Personal tweak"),
            offsetI, offsetHint)
        ),
        calibCard,
        el("div", { class: "settings-check-row mt-8" },
          el("label", { class: "settings-check-label", for: "include-training-food-room" },
            includeTrainingCb,
            el("span", {}, "Include training burn in today's food room")
          ),
          includeTrainingHint
        ),
        preview,

        el("div", { class: "settings-section-title mt-16", "data-step": "4" }, "4 · Food room & macros"),
        el("div", { class: "text-xs text-faint", style: "margin: -4px 0 10px" },
          "Suggested updates with your profile. My number locks a fixed daily total."),
        el("div", { class: "row", style: "gap: 8px; margin-bottom: 10px" }, modeAutoBtn, modeManualBtn),
        el("div", { class: "form-row" },
          el("div", { style: "flex:1" },
            el("label", { class: "label" }, "Room for today"),
            kcalI
          )
        ),
        el("div", { class: "text-xs text-faint", style: "margin: 4px 0 10px" },
          "Macros: protein from bodyweight, fat as a share of food room, carbs fill the rest — or set exact grams."),
        el("div", { class: "row", style: "gap: 8px; margin-bottom: 10px" }, macroAutoBtn, macroManualBtn),
        autoMacroFields,
        manualMacroFields,
        macroPreview,

        el("div", { class: "settings-section-title mt-16" }, "Training"),
        el("div", { class: "settings-check-row" },
          el("label", { class: "settings-check-label", for: "warmup-toggle" },
            warmupCb,
            el("span", {}, "Offer a warm-up before each session")
          ),
          warmupHint
        ),
        el("div", { class: "settings-check-row mt-8" },
          el("label", { class: "settings-check-label", for: "guided-sets-toggle" },
            guidedSetsCb,
            el("span", {}, "Guided set logging")
          ),
          guidedSetsHint
        ),
        el("div", { class: "form-row mt-8" },
          el("div", { style: "flex:1" }, el("label", { class: "label" }, "Default rest timer"),
            wheelWrap(restI, { title: "Default rest", items: wheelRange(15, 300, 15, s => U.formatTime(s)), testid: "wheel-rest" })),
          el("div", { style: "flex:1" }, el("label", { class: "label" }, "Weekly workout goal"),
            wheelWrap(weeklyGoalI, { title: "Weekly goal", items: wheelRange(1, 14, 1), unit: "workouts", testid: "wheel-weeklygoal" }))
        ),

        el("div", { class: "settings-section-title mt-16" }, "My kit"),
        el("div", { class: "text-xs text-muted mb-8" },
          "Tick what you can get to. The Sessions library then leads with what you can actually do — you can always show the rest. Bodyweight sessions are never hidden."),
        kitGrid,
        el("div", { class: "row mt-8", style: "gap: 8px; flex-wrap: wrap" },
          el("button", { class: "btn btn-sm", type: "button", "data-testid": "kit-full-gym",
            on: { click: () => setKit(GEAR_ORDER) } }, "Full gym"),
          el("button", { class: "btn btn-sm", type: "button", "data-testid": "kit-home",
            on: { click: () => setKit(["band", "dumbbell", "pullup-bar"]) } }, "Home basics"),
          el("button", { class: "btn btn-sm", type: "button", "data-testid": "kit-none",
            on: { click: () => setKit([]) } }, "Nothing")
        ),

        el("div", { class: "form-row mt-16" }, el("div", { style: "flex:1" },
          el("label", { class: "label" }, "Backup & restore"),
          buildStorageHealthRow(),
          buildAutoBackupRow(),
          el("div", { class: "text-xs text-muted mb-8" },
            `Last backup: ${formatBackupWhen(state.prefs.lastBackupAt)}` +
            (state.prefs.lastBackupAt
              ? ""
              : " — export a file before you clear the browser or update iOS.")
          ),
          el("div", { class: "row", style: "gap: 8px; flex-wrap: wrap" },
            el("button", { class: "btn", on: { click: async () => { await exportData(); renderMain(); } } }, "Export all data (JSON)"),
            el("button", { class: "btn", on: { click: exportCSV } }, "Export workouts (CSV)"),
            el("button", { class: "btn", on: { click: () => document.getElementById("import-file").click() } }, "Import backup")
          ),
          el("input", { type: "file", accept: ".json,application/json", id: "import-file", style: "display:none", on: { change: importData } }),
          el("div", { class: "settings-check-row mt-16" },
            el("label", { class: "settings-check-label", for: "backup-reminder-toggle" },
              backupReminderCb,
              el("span", {}, `Remind me to back up every ${BACKUP_REMINDER_EVERY} workouts`)
            ),
            backupReminderHint
          ),
          el("div", { class: "text-xs text-faint mt-8 backup-safety-tip" },
            "Data lives only on this device. Export a backup before clearing browser data, reinstalling the PWA, or major iOS/browser updates. Keep the JSON file in Files or Drive."
          )
        )),
        el("div", { class: "form-row mt-16" }, el("div", { style: "flex:1" },
          el("button", { class: "btn btn-danger", on: { click: async () => {
            if (!(await confirmDialog("This will permanently delete ALL workouts, meals, and settings. Are you sure?", { title: "Clear all data?", okLabel: "Continue", danger: true }))) return;
            if (!(await confirmDialog("Really delete everything? This cannot be undone.", { title: "Final confirmation", okLabel: "Delete everything", danger: true }))) return;
            await Storage.clearAll();
            state.prefs = {
              kcalGoal: 2200,
              kcalGoalMode: "auto",
              sex: null,
              age: null,
              heightCm: null,
              activityLevel: "light",
              goalIntent: U.DEFAULT_GOAL_INTENT,
              kcalOffset: U.DEFAULT_KCAL_OFFSET,
              includeTrainingInFoodRoom: false,
              macroGoalMode: "auto",
              proteinPerKg: null,
              fatPercent: U.DEFAULT_FAT_PERCENT,
              proteinGoal: 0,
              carbsGoal: 0,
              fatGoal: 0,
              weeklyWorkoutGoal: 4,
              defaultRestSec: 90,
              myKit: [],
              guidedSets: true,
              backupReminder: true,
              lastBackupWorkoutCount: 0,
              lastBackupAt: null,
              backupSnoozedUntil: null,
              theme: null,
              accent: null,
              dateLocale: "auto"
            };
            U.setDateLocale("auto");
            state.activeWorkout = null;
            closeModal();
            renderMain();
            toast("All data cleared");
          } } }, "Clear all data")
        ))
      );

      const footer = el("div", {},
        el("button", { class: "btn", on: { click: closeModal } }, "Cancel"),
        el("button", { class: "btn btn-primary", on: { click: async () => {
          const age = ageI.value === "" ? null : parseInt(ageI.value, 10);
          const heightCm = heightI.value === "" ? null : parseFloat(heightI.value);
          if (age != null && (isNaN(age) || age < 13 || age > 100)) return toast("Enter a valid age (13–100)");
          if (heightCm != null && (isNaN(heightCm) || heightCm < 100 || heightCm > 250)) return toast("Enter height in cm (100–250)");

          const sex = sexS.value || null;
          const activityLevel = activityS.value || "light";
          const goalIntent = U.normalizeGoalIntent(goalIntentS.value);
          const kcalOffset = U.normalizeKcalOffset(offsetI.value === "" ? 0 : offsetI.value);
          let kcalGoal = parseInt(kcalI.value, 10);
          if (isNaN(kcalGoal) || kcalGoal < 0) return toast("Enter a valid food room number");

          const includeTrainingInFoodRoom = !!includeTrainingCb.checked;
          const backupReminder = !!backupReminderCb.checked;

          // If auto + complete profile, store rest-day room (training only added live if toggle on).
          if (goalMode === "auto") {
            const calc = U.computeEnergyBudget({
              sex, age, heightCm, activityLevel, weightKg,
              workoutKcal: 0, goalIntent, kcalOffset
            });
            if (calc.complete) kcalGoal = calc.budget;
          }

          // null is stored deliberately: it is what "follow my goal" means, and
          // what keeps the goal in charge on every later change.
          const proteinPerKgChoice = proteinPerKgS.value === ""
            ? null
            : (parseFloat(proteinPerKgS.value) || null);
          const proteinPerKg = U.resolveProteinPerKg(proteinPerKgChoice, goalIntent).perKg;
          let fatPercent = parseFloat(fatPctI.value);
          if (!Number.isFinite(fatPercent) || fatPercent < 15 || fatPercent > 45) {
            return toast("Fat % must be between 15 and 45");
          }
          let proteinGoal = 0;
          let carbsGoal = 0;
          let fatGoal = 0;
          if (macroMode === "auto") {
            const autoM = U.computeMacroGoals({
              weightKg,
              kcalBudget: kcalGoal,
              proteinPerKg,
              fatPercent
            });
            proteinGoal = autoM.protein;
            carbsGoal = autoM.carbs;
            fatGoal = autoM.fat;
          } else {
            const parseG = (v) => {
              if (v === "" || v == null) return 0;
              const n = parseFloat(v);
              return Number.isFinite(n) ? n : NaN;
            };
            proteinGoal = parseG(proteinGoalI.value);
            carbsGoal = parseG(carbsGoalI.value);
            fatGoal = parseG(fatGoalI.value);
            if ([proteinGoal, carbsGoal, fatGoal].some(v => Number.isNaN(v) || v < 0)) {
              return toast("Enter valid macro targets (0 or more)");
            }
            proteinGoal = Math.max(0, Math.round(proteinGoal));
            carbsGoal = Math.max(0, Math.round(carbsGoal));
            fatGoal = Math.max(0, Math.round(fatGoal));
            if (!proteinGoal && !carbsGoal && !fatGoal) {
              return toast("Enter at least one macro target, or switch to Auto");
            }
          }

          if ((sex === "male" || sex === "female") && sex !== state.prefs.sex) {
            state.prefs.bodyMapSex = sex;
            await Storage.setPref("bodyMapSex", sex);
          }
          state.prefs.sex = sex;
          state.prefs.age = age;
          // Typing an age here overrides a stored birth date — otherwise the DOB
          // would silently win and the edit would look ignored.
          if (state.prefs.dob && U.ageFromDob(state.prefs.dob) !== age) {
            state.prefs.dob = null;
            await Storage.setPref("dob", null);
          }
          state.prefs.heightCm = heightCm;
          state.prefs.activityLevel = activityLevel;
          state.prefs.goalIntent = goalIntent;
          state.prefs.kcalOffset = kcalOffset;
          state.prefs.kcalGoalMode = goalMode;
          state.prefs.kcalGoal = kcalGoal;
          state.prefs.macroGoalMode = macroMode;
          state.prefs.proteinPerKg = proteinPerKgChoice;
          state.prefs.fatPercent = fatPercent;
          state.prefs.proteinGoal = proteinGoal;
          state.prefs.carbsGoal = carbsGoal;
          state.prefs.fatGoal = fatGoal;
          let weeklyWorkoutGoal = parseInt(weeklyGoalI.value, 10);
          if (isNaN(weeklyWorkoutGoal) || weeklyWorkoutGoal < 1 || weeklyWorkoutGoal > 14) {
            return toast("Weekly goal must be 1–14 workouts");
          }
          state.prefs.profileName = nameI.value.trim();
          state.prefs.defaultRestSec = parseInt(restI.value, 10) || 90;
          state.prefs.weeklyWorkoutGoal = weeklyWorkoutGoal;
          state.prefs.backupReminder = backupReminder;

          await Storage.setPref("profileName", state.prefs.profileName);
          await Storage.setPref("sex", sex);
          await Storage.setPref("age", age);
          await Storage.setPref("heightCm", heightCm);
          await Storage.setPref("activityLevel", activityLevel);
          await Storage.setPref("goalIntent", goalIntent);
          await Storage.setPref("kcalOffset", kcalOffset);
          await Storage.setPref("includeTrainingInFoodRoom", includeTrainingInFoodRoom);
          await Storage.setPref("kcalGoalMode", goalMode);
          await Storage.setPref("kcalGoal", kcalGoal);
          await Storage.setPref("macroGoalMode", macroMode);
          await Storage.setPref("proteinPerKg", proteinPerKgChoice);
          await Storage.setPref("fatPercent", fatPercent);
          await Storage.setPref("proteinGoal", proteinGoal);
          await Storage.setPref("carbsGoal", carbsGoal);
          await Storage.setPref("fatGoal", fatGoal);
          await Storage.setPref("defaultRestSec", state.prefs.defaultRestSec);
          state.prefs.myKit = GEAR_ORDER.filter(g => kitPicked.has(g));
          await Storage.setPref("myKit", state.prefs.myKit);
          state.prefs.warmupPrompt = warmupCb.checked;
          await Storage.setPref("warmupPrompt", warmupCb.checked);
          state.prefs.guidedSets = !!guidedSetsCb.checked;
          await Storage.setPref("guidedSets", state.prefs.guidedSets);
          await Storage.setPref("weeklyWorkoutGoal", weeklyWorkoutGoal);
          await Storage.setPref("backupReminder", backupReminder);

          closeModal();
          renderMain();
          const modeLabel = goalMode === "manual" ? "your number" : "your profile";
          const macroBit = (proteinGoal || carbsGoal || fatGoal)
            ? ` · P ${proteinGoal}g / C ${carbsGoal}g / F ${fatGoal}g`
            : "";
          toast(`Today's food room is now ${kcalGoal} kcal based on ${modeLabel}${macroBit}`);
        } } }, "Save")
      );
      body.appendChild(el("div", {
        class: "settings-version", "data-testid": "settings-version"
      }, `FitForge v${APP_VERSION}`));
      openModal("Settings", body, footer);
      if (opts.focusBudget) setTimeout(() => {
        goalMode = "manual";
        refreshPreview();
        kcalI.focus();
        kcalI.select?.();
      }, 50);
    }

    return { openSettings };
  });
})();
