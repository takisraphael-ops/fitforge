// FitForge — Backup, auto-backup, export/import, and storage health service (extracted from js/app.js).
(function () {
  window.FF.register("backup", (ctx) => {
    window.FF.assertDeps("backup", ctx, [
      "BACKUP_REMINDER_EVERY",
      "BACKUP_STALE_DAYS",
      "getPrefs",
      "getPersistGranted",
      "getInstallPrompt",
      "setInstallPrompt",
      "getAutoBackupState",
      "setAutoBackupState",
      "getAutoBackupLastAt",
      "setAutoBackupLastAt",
      "confirmDialog",
      "renderMain",
      "suggestedName",
      "toast"
    ]);

    const { el } = U;
    const {
      BACKUP_REMINDER_EVERY,
      BACKUP_STALE_DAYS,
      confirmDialog,
      renderMain,
      suggestedName,
      toast
    } = ctx;
    const state = {
      get prefs() { return ctx.getPrefs(); },
      get persistGranted() { return ctx.getPersistGranted(); },
      get installPrompt() { return ctx.getInstallPrompt(); },
      set installPrompt(v) { ctx.setInstallPrompt(v); },
      get autoBackupState() { return ctx.getAutoBackupState(); },
      set autoBackupState(v) { ctx.setAutoBackupState(v); },
      get autoBackupLastAt() { return ctx.getAutoBackupLastAt(); },
      set autoBackupLastAt(v) { ctx.setAutoBackupLastAt(v); }
    };

    /** Summarise a backup payload for import preview / status lines. */
    function summarizeBackup(data) {
      if (!data || typeof data !== "object") return null;
      return {
        version: data.version,
        exportedAt: data.exportedAt || null,
        workouts: (data.workouts || []).length,
        completedWorkouts: (data.workouts || []).filter(w => w && w.completedAt).length,
        meals: (data.meals || []).length,
        customExercises: (data.customExercises || []).length,
        bodyweights: (data.bodyweights || []).length,
        templates: (data.templates || []).length,
        mealTemplates: (data.mealTemplates || []).length,
        supplements: (data.supplements || []).length,
        supplementLogs: (data.supplementLogs || []).length,
        prefs: (data.prefs || []).length
      };
    }

    function daysSinceIso(iso) {
      if (!iso) return null;
      const t = Date.parse(iso);
      if (!Number.isFinite(t)) return null;
      return Math.floor((Date.now() - t) / (24 * 60 * 60 * 1000));
    }

    /**
     * Whether Home should surface a backup CTA.
     * Triggers when there is real data and either never exported, export is older
     * than BACKUP_STALE_DAYS, or enough new workouts since last export.
     */
    function getBackupStatus(completedCount) {
      const completed = Number(completedCount) || 0;
      const lastAt = state.prefs.lastBackupAt || null;
      const sinceWorkouts = Math.max(0, completed - (Number(state.prefs.lastBackupWorkoutCount) || 0));
      const days = daysSinceIso(lastAt);
      const hasData = completed > 0;
      const snoozeUntil = state.prefs.backupSnoozedUntil || null;
      const snoozed = snoozeUntil && Date.parse(snoozeUntil) > Date.now();
      let needsBackup = false;
      let reason = "";
      if (hasData && !lastAt) {
        needsBackup = true;
        reason = "No backup file yet";
      } else if (hasData && days != null && days >= BACKUP_STALE_DAYS) {
        needsBackup = true;
        reason = `Last backup ${days} day${days === 1 ? "" : "s"} ago`;
      } else if (hasData && sinceWorkouts >= BACKUP_REMINDER_EVERY) {
        needsBackup = true;
        reason = `${sinceWorkouts} workouts since last backup`;
      }
      if (snoozed) needsBackup = false;
      return { completed, sinceWorkouts, lastAt, daysSince: days, needsBackup, reason, hasData, snoozed };
    }

    /** True when the app is running as an installed PWA rather than a browser tab. */
    function isInstalled() {
      return !!(
        (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
        window.navigator.standalone === true
      );
    }

    /** iOS Safari's own share-sheet is the only install path; there is no
        beforeinstallprompt there, so detect the platform to give real steps. */
    function isIOS() {
      return /iP(hone|ad|od)/.test(navigator.platform || "") ||
        (/Macintosh/.test(navigator.userAgent || "") && "ontouchend" in document);
    }

    /** The storage-durability row in Settings: is data protected, and — if the
        platform can be safer — how to make it so. Honest about the difference
        between an installed app and an evictable tab. */
    function buildStorageHealth() {
      const health = Storage.storageHealth ? Storage.storageHealth() : { engine: "idb", persistGranted: state.persistGranted };
      if (health.engine === "memory" || (health.pendingMemWrites || 0) > 0) {
        return { tone: "bad", title: "Not saving to this device",
          detail: "This browser is blocking storage. Export a backup now — data entered this session will be lost when you close the app." };
      }
      if (isInstalled()) {
        return { tone: "good", title: "Installed — data is protected",
          detail: "Your data is stored on this device. Keep exporting a backup now and then in case the app is uninstalled." };
      }
      if (isIOS()) {
        return { tone: "warn", title: "Add to Home Screen to keep your data",
          detail: "In a Safari tab, iOS can erase everything after 7 days without a visit. Tap Share, then “Add to Home Screen” — the installed app keeps its data. Until then, export backups often." };
      }
      if (state.installPrompt) {
        return { tone: "warn", title: "Install FitForge to protect your data", canInstall: true,
          detail: "Running in a browser tab, your data can be cleared by the browser. Install the app to keep it safe on this device." };
      }
      if (state.persistGranted) {
        return { tone: "good", title: "Storage marked persistent",
          detail: "The browser has agreed not to evict your data under storage pressure. A backup is still worth keeping off-device." };
      }
      return { tone: "warn", title: "Data lives in this browser only",
        detail: "The browser has not guaranteed persistence, so clearing site data or a storage sweep would erase everything. Install the app from your browser menu, and export backups often." };
    }

    function buildStorageHealthRow() {
      const s = buildStorageHealth();
      const row = el("div", { class: `storage-health tone-${s.tone}`, "data-testid": "storage-health" },
        el("div", { class: "storage-health-title" }, s.title),
        el("div", { class: "storage-health-detail" }, s.detail)
      );
      if (s.canInstall) {
        row.appendChild(el("button", {
          class: "btn btn-primary btn-sm mt-8", "data-testid": "install-app",
          on: { click: async () => {
            const p = state.installPrompt;
            if (!p) return;
            state.installPrompt = null;
            try { p.prompt(); await p.userChoice; } catch (_) {}
            renderMain();
          } }
        }, "Install app"));
      }
      return row;
    }

    /** The auto-backup row in Settings. Rendering is synchronous but the
        truth (is a handle stored? does it still have permission?) lives in
        IndexedDB, so the row is a host that fills itself in — same pattern
        as every other async card in the app. Three honest states:
        unsupported, not set up, and set up (with its health spelled out). */
    function buildAutoBackupRow() {
      const host = el("div", { class: "autoback-row", "data-testid": "auto-backup-row" });

      if (!autoBackupSupported()) {
        // Two honest no-API worlds: iOS Safari can still take a file through
        // the share sheet, so exports there are one tap into Files or iCloud;
        // anything older gets the plain reminder line.
        const share = shareBackupSupported();
        const line = el("div", { class: "autoback-line text-xs text-muted" },
          share
            ? "No automatic backups on this browser — exports go through the share sheet instead: one tap sends the file straight to Files or iCloud."
            : "Automatic backups need Chrome or Edge. On this browser the app keeps reminding you to export instead.");
        if (share) line.setAttribute("data-testid", "backup-share-note");
        host.appendChild(line);
        return host;
      }

      // Settings lives in a modal, so renderMain() can't repaint this row —
      // it refills itself after every action instead.
      async function fill() {
        host.textContent = "";
        let handle = null;
        try { handle = await Storage.getBackupHandle(); } catch (_) {}

        if (!handle) {
          host.appendChild(el("div", { class: "autoback-line text-xs text-muted" },
            "Or let the app do it: pick a file once and it gets rewritten after every finished workout."));
          host.appendChild(el("button", {
            class: "btn btn-sm mt-8", "data-testid": "auto-backup-setup",
            on: { click: async () => { await setupAutoBackup(); fill(); } }
          }, "Set up automatic backups"));
          return;
        }

        const perm = await backupHandlePermission(handle);
        const name = handle.name || "backup file";
        const line = el("div", { class: "autoback-line text-xs" });
        const actions = el("div", { class: "row mt-8", style: "gap: 8px; flex-wrap: wrap" });

        if (perm === "granted") {
          const failed = state.autoBackupState === "error";
          line.className += failed ? " autoback-warn" : " autoback-ok";
          line.textContent = failed
            ? `Auto-backup on (${name}), but the last write failed — try “Back up now”.`
            : `Auto-backup on — ${name} is rewritten after every finished workout.`;
          actions.appendChild(el("button", {
            class: "btn btn-sm", "data-testid": "auto-backup-now",
            on: { click: async (e) => {
              e.target.disabled = true;
              const ok = await runAutoBackup("manual");
              toast(ok ? "Backup written" : "Backup failed — check Settings");
              fill();
            } }
          }, "Back up now"));
        } else {
          // 'prompt' or 'denied': the handle survives but the browser wants a
          // fresh yes. Say so — a paused backup that looks on is worse than none.
          line.className += " autoback-warn";
          line.setAttribute("data-testid", "auto-backup-paused");
          line.textContent = `Auto-backup paused — the browser needs permission for ${name} again.`;
          actions.appendChild(el("button", {
            class: "btn btn-primary btn-sm", "data-testid": "auto-backup-reallow",
            on: { click: async () => { await reallowAutoBackup(); fill(); } }
          }, "Re-allow"));
        }

        actions.appendChild(el("button", {
          class: "btn btn-ghost btn-sm", "data-testid": "auto-backup-off",
          on: { click: async () => { await disableAutoBackup(); fill(); } }
        }, "Turn off"));

        host.appendChild(line);
        host.appendChild(actions);
      }
      fill();

      return host;
    }

    function formatBackupWhen(iso) {
      if (!iso) return "Never";
      try {
        const d = new Date(iso);
        if (!Number.isFinite(d.getTime())) return "Unknown";
        // Prefer UK date; include time when useful.
        return d.toLocaleString("en-GB", {
          day: "2-digit", month: "short", year: "numeric",
          hour: "2-digit", minute: "2-digit"
        });
      } catch (_) {
        return String(iso).slice(0, 16);
      }
    }

    function renderHomeBackupCard(status) {
      const detail = status.reason || "Protect offline training data";
      const lastLine = status.lastAt
        ? `Last file: ${formatBackupWhen(status.lastAt)}`
        : (!autoBackupSupported() && shareBackupSupported())
          ? "One tap opens the share sheet — save the file to Files or iCloud."
          : "Export a JSON file you can keep in Files or Drive.";
      return el("div", { class: "card backup-cta-card", "data-testid": "backup-cta" },
        el("div", { class: "row-between", style: "gap: 10px; align-items: flex-start" },
          el("div", { style: "flex: 1; min-width: 0" },
            el("div", { class: "card-title", style: "margin: 0 0 4px 0" }, "Back up your data"),
            el("div", { class: "text-sm" }, detail),
            el("div", { class: "text-xs text-faint mt-8" }, lastLine)
          )
        ),
        el("div", { class: "row mt-16", style: "gap: 8px; flex-wrap: wrap" },
          el("button", {
            class: "btn btn-primary",
            on: { click: async () => {
              await exportData();
              renderMain();
            } }
          }, "Backup now"),
          el("button", {
            class: "btn btn-ghost",
            on: { click: async () => {
              // Snooze Home CTA without downloading (still resets workout baseline).
              await markBackupDone({ exported: false });
              toast("Backup reminder snoozed");
              renderMain();
            } }
          }, "Later")
        )
      );
    }

    // ============ Silent auto-backup ============
    //
    // The whole backup system still had one human failure point: remembering
    // to act on the reminder. Where the File System Access API exists (Chrome
    // and Edge, Android and desktop), the user picks a file once and the app
    // rewrites it after every finished workout and every import. iOS Safari
    // has no such API, so there the reminders remain the mechanism — and
    // Settings says which world you are in rather than pretending.

    function autoBackupSupported() {
      return typeof window.showSaveFilePicker === "function";
    }

    /** iOS Safari's world: no file pickers, but the share sheet takes files —
        one tap lands the backup in Files or iCloud. */
    function shareBackupSupported() {
      try {
        if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
        const probe = new File(["{}"], "fitforge-backup.json", { type: "application/json" });
        return navigator.canShare({ files: [probe] });
      } catch (_) {
        return false;
      }
    }

    /** 'granted' | 'prompt' | 'denied' for a stored handle, defensively. */
    async function backupHandlePermission(handle) {
      try {
        if (!handle) return "denied";
        if (typeof handle.queryPermission !== "function") return "granted";
        return await handle.queryPermission({ mode: "readwrite" });
      } catch (_) {
        return "denied";
      }
    }

    /** One picker, one file, remembered forever. */
    async function setupAutoBackup() {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: "fitforge-backup.json",
          types: [{ description: "FitForge backup", accept: { "application/json": [".json"] } }]
        });
        await Storage.saveBackupHandle(handle);
        const ok = await runAutoBackup("setup");
        toast(ok ? `Auto-backup on — writing to ${handle.name} after every workout`
                 : "Auto-backup set up, but the first write failed — check Settings");
        renderMain();
      } catch (err) {
        if (err && err.name === "AbortError") return; // user closed the picker
        console.error("auto-backup setup failed", err);
        toast("Could not set up auto-backup");
      }
    }

    async function disableAutoBackup() {
      await Storage.deleteBackupHandle();
      toast("Auto-backup off — export reminders take over again");
      renderMain();
    }

    /** Rewrite the backup file if configured. Returns true on a completed
        write. Never throws at the caller: a failed silent backup must never
        break the workout that triggered it — but it does not fail silently
        either. Settings shows the state, and a permission lapse re-arms the
        reminder system by leaving lastBackupAt untouched. */
    async function runAutoBackup(reason) {
      let handle;
      try { handle = await Storage.getBackupHandle(); } catch (_) { return false; }
      if (!handle) return false;
      try {
        const perm = await backupHandlePermission(handle);
        if (perm === "denied") { state.autoBackupState = "denied"; return false; }
        if (perm === "prompt") {
          // requestPermission needs a user gesture; a background write can't
          // ask. Flag it so Settings offers the one-tap re-allow.
          state.autoBackupState = "needs-permission";
          return false;
        }
        const data = await Storage.exportAll();
        const writable = await handle.createWritable();
        await writable.write(JSON.stringify(data, null, 2));
        await writable.close();
        state.autoBackupState = "ok";
        state.autoBackupLastAt = new Date().toISOString();
        // A completed silent backup is a real backup: quiet the reminders.
        await markBackupDone({ exported: true });
        return true;
      } catch (err) {
        console.error(`auto-backup (${reason}) failed`, err);
        state.autoBackupState = "error";
        return false;
      }
    }

    /** The user-gesture path for a handle whose permission lapsed. */
    async function reallowAutoBackup() {
      const handle = await Storage.getBackupHandle();
      if (!handle || typeof handle.requestPermission !== "function") return;
      try {
        const perm = await handle.requestPermission({ mode: "readwrite" });
        if (perm === "granted") {
          await runAutoBackup("reallow");
          toast("Auto-backup re-enabled");
        } else {
          toast("Permission not granted — auto-backup stays paused");
        }
      } catch (_) { toast("Permission not granted — auto-backup stays paused"); }
      renderMain();
    }

    async function exportData() {
      const data = await Storage.exportAll();
      const json = JSON.stringify(data, null, 2);
      const filename = `fitforge-backup-${U.todayISO()}.json`;

      // Where auto-backup is impossible (no File System Access API) but the
      // platform can share files — iOS Safari — the share sheet IS the export:
      // one tap puts the file in Files or iCloud instead of a download the
      // user has to go hunting for. And unlike the blind anchor below, the
      // sheet reports cancellation — so a cancelled share is honestly not a
      // backup, and the reminders stay armed.
      if (!autoBackupSupported() && shareBackupSupported()) {
        try {
          const file = new File([json], filename, { type: "application/json" });
          await navigator.share({ files: [file], title: "FitForge backup" });
          toast("Backup shared — keep it in Files or iCloud");
          await markBackupDone({ exported: true });
          return;
        } catch (err) {
          if (err && err.name === "AbortError") {
            toast("Share cancelled — no backup saved");
            return;
          }
          // Any other share failure falls through to the plain download:
          // the user asked for a backup and gets one.
        }
      }

      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      toast("Backup downloaded");
      // Reset the backup reminder baseline to the current completed-workout count.
      await markBackupDone({ exported: true });
    }

    /**
     * Record that a backup was taken (exported: true) or the reminder was snoozed.
     * Snooze advances the workout baseline and hides the Home CTA for BACKUP_STALE_DAYS;
     * only a real export updates lastBackupAt and clears the snooze.
     */
    async function markBackupDone(opts = {}) {
      const exported = opts.exported !== false;
      try {
        const completed = (await Storage.getWorkouts()).filter(w => w.completedAt).length;
        state.prefs.lastBackupWorkoutCount = completed;
        await Storage.setPref("lastBackupWorkoutCount", completed);
        if (exported) {
          const iso = new Date().toISOString();
          state.prefs.lastBackupAt = iso;
          state.prefs.backupSnoozedUntil = null;
          await Storage.setPref("lastBackupAt", iso);
          await Storage.setPref("backupSnoozedUntil", null);
        } else {
          const until = new Date();
          until.setDate(until.getDate() + BACKUP_STALE_DAYS);
          const snoozeIso = until.toISOString();
          state.prefs.backupSnoozedUntil = snoozeIso;
          await Storage.setPref("backupSnoozedUntil", snoozeIso);
        }
      } catch (err) {
        console.error("markBackupDone failed", err);
      }
    }

    /**
     * After a workout is logged, if the backup reminder is on and enough new
     * workouts have accumulated since the last backup, offer a one-tap export.
     * Fully offline — just triggers the existing JSON download.
     */
    async function maybePromptBackup() {
      if (!state.prefs.backupReminder) return;
      let completed;
      try {
        completed = (await Storage.getWorkouts()).filter(w => w.completedAt).length;
      } catch (_) {
        return;
      }
      const status = getBackupStatus(completed);
      // Dialog path: only when workout-count threshold is hit (avoid double-nag on day-stale alone).
      if (status.sinceWorkouts < BACKUP_REMINDER_EVERY) return;
      const doExport = await confirmDialog(
        `You have logged ${status.sinceWorkouts} workouts since your last backup. Export a backup file now so you do not lose your training data?`,
        { title: "Back up your data?", okLabel: "Export backup", cancelLabel: "Later" }
      );
      if (doExport) {
        await exportData();
      } else {
        // Snooze: reset baseline so we wait another full cycle before asking again.
        await markBackupDone({ exported: false });
      }
    }

    async function exportCSV() {
      const workouts = (await Storage.getWorkouts()).filter(w => w.completedAt);
      const rows = [["Date", "Workout", "Exercise", "Set", "Weight (kg)", "Reps", "e1RM", "PR"]];
      for (const w of workouts) {
        for (const ex of (w.exercises || [])) {
          for (const [i, s] of ex.sets.entries()) {
            rows.push([w.date, w.name || "", ex.name, i + 1, s.weight, s.reps, U.e1rmLabel(s.weight, s.reps) || "", s.isPR ? "Y" : ""]);
          }
        }
      }
      // Add meals sheet? Keep in a separate CSV for simplicity — most users want workouts as CSV
      const csv = rows.map(r => r.map(v => {
        const s = String(v ?? "");
        return /[,"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      }).join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `fitforge-workouts-${U.todayISO()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast("CSV downloaded");
    }

    function chooseImportMode(summary, fileName) {
      return new Promise((resolve) => {
        closeModal();
        let settled = false;
        const done = (v) => { if (settled) return; settled = true; closeModal(); resolve(v); };
        const overlay = el("div", { class: "modal-overlay", id: "modal-overlay",
          on: { click: (e) => { if (e.target === overlay) done(null); } } });
        const modal = el("div", { class: "modal modal-sm" });
        modal.appendChild(el("div", { class: "modal-header" },
          el("div", { class: "modal-title" }, "Import backup"),
          el("button", { class: "icon-btn", on: { click: () => done(null) }, html: icons.x })
        ));

        const body = el("div", { class: "modal-body" });
        if (fileName) {
          body.appendChild(el("div", { class: "text-xs text-faint mb-8" }, fileName));
        }
        if (summary) {
          const when = summary.exportedAt ? formatBackupWhen(summary.exportedAt) : "Unknown date";
          body.appendChild(el("div", { class: "text-sm mb-8" },
            `File from ${when}` + (summary.version != null ? ` · format v${summary.version}` : "")
          ));
          const list = el("ul", { class: "import-preview-list" });
          const rows = [
            [`Workouts`, `${summary.workouts}${summary.completedWorkouts != null ? ` (${summary.completedWorkouts} completed)` : ""}`],
            [`Meals`, String(summary.meals)],
            [`Workout templates`, String(summary.templates)],
            [`Meal templates`, String(summary.mealTemplates)],
            [`Supplements`, String(summary.supplements || 0)],
            [`Supplement logs`, String(summary.supplementLogs || 0)],
            [`Custom exercises`, String(summary.customExercises)],
            [`Bodyweight entries`, String(summary.bodyweights)]
          ];
          for (const [label, value] of rows) {
            list.appendChild(el("li", {},
              el("span", { class: "import-preview-label" }, label),
              el("span", { class: "import-preview-value mono" }, value)
            ));
          }
          body.appendChild(list);
        } else {
          body.appendChild(el("div", { class: "text-sm mb-8" }, "Could not read a summary from this file."));
        }
        body.appendChild(el("div", { class: "text-sm", style: "line-height: 1.5; margin-top: 12px" },
          "Merge keeps existing records and adds or overwrites matching IDs. Replace erases everything first."
        ));
        modal.appendChild(body);

        modal.appendChild(el("div", { class: "modal-footer" },
          el("button", { class: "btn", on: { click: () => done(null) } }, "Cancel"),
          el("button", { class: "btn btn-danger", on: { click: () => done("replace") } }, "Replace"),
          el("button", { class: "btn btn-primary", on: { click: () => done("merge") } }, "Merge")
        ));
        overlay.appendChild(modal);
        document.body.appendChild(overlay);
        const onKey = (e) => {
          if (settled) { document.removeEventListener("keydown", onKey); return; }
          if (e.key === "Escape") { document.removeEventListener("keydown", onKey); done(null); }
        };
        document.addEventListener("keydown", onKey);
      });
    }

    async function importData(e) {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!data || data.version == null) {
          throw new Error("Not a FitForge backup (missing version)");
        }
        const summary = summarizeBackup(data);
        const mode = await chooseImportMode(summary, file.name);
        if (!mode) return; // cancelled
        if (mode === "replace") {
          if (!(await confirmDialog("Replace will erase all existing workouts, meals, and settings. Continue?", { title: "Confirm replace", okLabel: "Replace all", danger: true }))) return;
        }
        await Storage.importAll(data, mode);
        // Reload prefs into live state (import may have replaced prefs store).
        // The return value used to be dropped — loadPrefs is a pure reader, so
        // the restored calorie goal, macros, profile, weekly plan and theme all
        // stayed at their pre-import values until a manual reload, and opening
        // Settings would write the stale ones straight back over the restore.
        state.prefs = await loadPrefs();
        applyTheme(state.prefs.theme);
        applyAccent(state.prefs.accent);
        markDirty("all");
        closeModal();
        renderMain();
        const bits = [];
        if (summary) {
          if (summary.workouts) bits.push(`${summary.workouts} workouts`);
          if (summary.meals) bits.push(`${summary.meals} meals`);
        }
        toast(bits.length ? `Imported ${bits.join(", ")}` : "Backup imported");
        runAutoBackup("import").catch(() => {});
      } catch (err) {
        await alertDialog("Import failed: " + err.message, { title: "Import error" });
      } finally {
        // Reset the input so re-selecting the same file fires change again.
        try { e.target.value = ""; } catch (_) {}
      }
    }

    return {
      getBackupStatus,
      buildStorageHealthRow,
      buildAutoBackupRow,
      formatBackupWhen,
      renderHomeBackupCard,
      runAutoBackup,
      exportData,
      maybePromptBackup,
      exportCSV,
      importData
    };
  });
})();
