/* =============================================================================
   THE DATA TAB: export the whole data folder, or replace it with an export
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife's data-transfer.ts and its markup in index.html in
   RBLibrary 0.13.0. Built here, in code, into the element the app gives it (a
   settings tab), with the ids and classes Swiss RB Knife's markup had. The back
   half is rblibrary::data_archive in Rust.

   Two buttons over the whole data folder. A zip of the folder is the folder:
   every tool, setting, snapshot and attachment, copied byte for byte, and it
   opens in File Explorer, so a backup is something you can check rather than
   trust. The tab says what the folder holds and where, before anything is
   pressed.

   WHY IMPORT RESTARTS THE APP. It replaces files the app holds open, and would
   leave every screen holding state that no longer matches the disk. So it's
   two phases: unpack beside the data folder now, swap it in at the next launch
   before anything opens a file. Every reason to refuse an archive is found
   while unpacking, BEFORE the person is asked anything, and saying no leaves
   an inert copy that the "Waiting to Apply" row shows and can throw away.

   THE FILE DIALOGS BELONG TO THE BACK END. A path chosen here would be one the
   back end had to take on trust, and it may write as Administrator. Each
   command opens its own dialog and returns null if it was closed.

   KEYBOARD AND SCREEN READERS. Every control is a real button with a name;
   the (i) buttons are named for what they explain. A button that's working
   says so (aria-busy, and its label changes), and the outcome of every action
   is a toast, which is read out. When the Waiting to Apply row appears it is
   announced, because it appears away from where the person is.
============================================================================= */

import { announceIn, makeLiveRegion } from "./a11y.ts";
import type { ConfirmFn } from "./data-version.ts";
import { formatDataSize } from "./format.ts";
import { infoBubbleButton } from "./info-tooltip.ts";

/** The live region the tab speaks through. */
export const DATA_TAB_STATUS_ID = "rbDataTabStatus";

/** What the folder holds (rblibrary::data_archive::DataSummary). */
export interface DataSummary {
  fileCount: number;
  totalBytes: number;
  path: string;
}

/** What an import unpacked (rblibrary::data_archive::StagedImport). */
export interface StagedImport {
  fileCount: number;
  totalBytes: number;
  exportedAt: string;
  appVersion: string;
}

/** What happened at launch to an armed import (rblibrary::data_archive::ImportResult). */
export interface ImportResult {
  state: "applied" | "failed";
  replaced: string | null;
  message: string;
}

export type FlashFn = (msg: string, kind?: "success" | "error", ms?: number) => void;

/** The back end's commands, each usually one invoke(). */
export interface DataTabCommands {
  /** invoke("app_data_summary") */
  summary: () => Promise<DataSummary>;
  /** invoke("staged_import_waiting") */
  waiting: () => Promise<boolean>;
  /** invoke("export_app_data"): opens a save dialog; null if it was closed. */
  exportData: () => Promise<string | null>;
  /** invoke("import_app_data"): opens a file dialog, checks and unpacks; null
   *  if it was closed. */
  importData: () => Promise<StagedImport | null>;
  /** invoke("restart_for_import"): arms the import and restarts (or closes). */
  restart: () => Promise<void>;
  /** invoke("cancel_staged_import") */
  discard: () => Promise<void>;
  /** Opens the folder in File Explorer. */
  openFolder: (path: string) => Promise<void>;
}

export interface DataTabOptions {
  /** Where the tab is built. Emptied first. */
  host: HTMLElement;
  commands: DataTabCommands;
  flash: FlashFn;
  confirm: ConfirmFn;
  /** True in a dev build: the app closes instead of restarting, because
   *  `tauri dev` can't follow an app that relaunches itself. */
  applyByClosing?: boolean;
  /** What to run to start the dev build again, for the dev wording. */
  devCommand?: string;
  /** The Export (i) text. A default that names no app's tools if left out. */
  exportInfo?: string;
  /** A last line under the buttons, e.g. where to import someone else's CSV. */
  footnote?: string;
  /** Where to report failures (a dev log). */
  onError?: (context: string, err: unknown) => void;
}

export interface DataTab {
  /** Re-reads the folder and redraws. Call every time the tab is opened: the
   *  counts change as the app is used, and a stale size is worse than none. */
  refresh(): void;
}

const DEFAULT_EXPORT_INFO =
  "Writes the whole data folder to a .zip you name. The files are copied as they are, " +
  "not read, so anything encrypted stays encrypted inside it.";

const IMPORT_INFO =
  "Replaces the whole data folder with the contents of a .zip this app exported. The app " +
  "restarts to apply it, and the folder it replaced is kept beside the new one so the swap " +
  "can be undone by hand.";

/** ", taken on <date>" for a timestamp that parses, nothing for one that
 *  doesn't: the date is how someone tells two backups apart, and "Invalid
 *  Date" helps no one. */
export function describeExportDate(raw: string): string {
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) return "";
  return `, taken on ${at.toLocaleString()}`;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { id?: string; className?: string; text?: string } = {},
  ...children: (HTMLElement | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (props.id) e.id = props.id;
  if (props.className) e.className = props.className;
  if (props.text !== undefined) e.textContent = props.text;
  for (const c of children) e.append(c);
  return e;
}

function button(id: string, className: string, text: string): HTMLButtonElement {
  const b = el("button", { id, className, text });
  b.type = "button";
  return b;
}

/** A settings row: a label column (a label, then any badge) and its controls. */
function settingsRow(label: HTMLElement[], ...controls: HTMLElement[]): HTMLElement {
  return el("div", { className: "settings-row" }, el("div", { className: "settings-label-col" }, ...label), ...controls);
}

/** Shows a button as working: a spinner beside `busyLabel`, and no second
 *  press. Returns the function that puts it back. */
function showWorking(btn: HTMLButtonElement, busyLabel: string): () => void {
  const resting = btn.textContent ?? "";
  const spinner = el("span", { className: "btn-spinner" });
  spinner.setAttribute("aria-hidden", "true");
  btn.disabled = true;
  btn.setAttribute("aria-busy", "true");
  btn.replaceChildren(spinner, busyLabel);
  return () => {
    btn.textContent = resting;
    btn.removeAttribute("aria-busy");
    btn.disabled = false;
  };
}

/**
 * Builds the tab into `opts.host`. Ids, as Swiss RB Knife's markup had them:
 * dataFolderSummary, dataFolderOpenBtn, dataFolderPath, dataExportBtn,
 * dataImportBtn, dataImportPending, dataImportPendingBadge,
 * dataImportDiscardBtn, dataImportRestartBtn.
 */
export function createDataTab(opts: DataTabOptions): DataTab {
  const { host, commands, flash, confirm } = opts;
  const byClosing = opts.applyByClosing === true;
  const devCommand = opts.devCommand ?? "npm run tauri dev";
  const report = (context: string, err: unknown) => opts.onError?.(context, err);
  const live = makeLiveRegion(DATA_TAB_STATUS_ID, false);

  /* ---- build ---- */
  const folderSummary = el("span", { id: "dataFolderSummary", className: "settings-status-badge" });
  const openBtn = button("dataFolderOpenBtn", "settings-action-btn", "Open Folder");
  openBtn.setAttribute("aria-label", "Open the data folder");
  const folderPath = el("p", { id: "dataFolderPath", className: "kb-section-hint" });

  const exportBtn = button("dataExportBtn", "settings-action-btn", "Export");
  exportBtn.setAttribute("aria-label", "Export Data");
  const importBtn = button("dataImportBtn", "settings-action-btn", "Import");
  importBtn.setAttribute("aria-label", "Import Data");

  const pendingBadge = el("span", { id: "dataImportPendingBadge", className: "settings-status-badge" });
  const discardBtn = button("dataImportDiscardBtn", "modal-cancel-btn", "Discard");
  discardBtn.setAttribute("aria-label", "Discard the staged import");
  const restartBtn = button("dataImportRestartBtn", "settings-action-btn", byClosing ? "Close to Apply" : "Restart Now");
  if (byClosing) {
    restartBtn.title = `Dev build: the app closes, and the import is applied the next time you run ${devCommand}.`;
  }
  restartBtn.setAttribute("aria-label", byClosing ? "Close the app to apply the staged import" : "Restart now to apply the staged import");
  const pending = settingsRow(
    [el("span", { text: "Waiting to Apply" }), pendingBadge],
    el("div", { className: "kb-default-column-actions" }, discardBtn, restartBtn),
  );
  pending.id = "dataImportPending";
  pending.style.display = "none";

  const labelWithInfo = (text: string, info: string) =>
    el("span", { className: "kb-label-with-info" }, `${text} `, infoBubbleButton(info, { label: `About ${text}` }));

  const list = el(
    "div",
    { className: "setup-preferences-list" },
    el("p", {
      className: "subhint kb-tab-lead",
      text:
        "One zip of everything this app keeps on disk, and one way to put it back. Every tool, " +
        "every setting, every snapshot and every attachment, exactly as they sit in the folder.",
    }),
    settingsRow([el("span", { text: "Data Folder" }), folderSummary], openBtn),
    folderPath,
    el("div", { className: "settings-section-divider" }),
    settingsRow([labelWithInfo("Export Data", opts.exportInfo ?? DEFAULT_EXPORT_INFO)], exportBtn),
    settingsRow([labelWithInfo("Import Data", IMPORT_INFO)], importBtn),
    pending,
  );
  if (opts.footnote) list.append(el("p", { className: "kb-section-hint", text: opts.footnote }));
  host.replaceChildren(list);

  /* ---- drawing ---- */
  async function drawSummary(): Promise<void> {
    try {
      const s = await commands.summary();
      folderSummary.textContent = `${s.fileCount} ${s.fileCount === 1 ? "file" : "files"} · ${formatDataSize(s.totalBytes)}`;
      folderPath.textContent = s.path;
    } catch (err) {
      report("could not measure the data folder", err);
      // Said plainly: an empty badge reads as a count that failed to load.
      folderSummary.textContent = "could not be read";
      folderPath.textContent = "";
    }
  }

  /** The Waiting to Apply row, read on every open: an app closed before
   *  restarting comes back still holding the copy. */
  async function drawPending(announce = false): Promise<void> {
    try {
      const waiting = await commands.waiting();
      const wasHidden = pending.style.display === "none";
      pending.style.display = waiting ? "" : "none";
      // "Not applied", not "restart to apply": an ordinary restart does nothing.
      pendingBadge.textContent = waiting ? "unpacked, not applied" : "";
      if (announce && waiting && wasHidden) {
        announceIn(live, "The import is unpacked and waiting to apply. Restart Now and Discard are at the end of this tab.");
      }
    } catch (err) {
      report("could not check for a staged import", err);
      pending.style.display = "none";
    }
  }

  /* ---- actions ---- */
  async function restart(): Promise<void> {
    try {
      // Never returns on success: the process is replaced, or closed in dev.
      await commands.restart();
    } catch (err) {
      report("could not restart", err);
      flash(`Could not restart: ${String(err)}`, "error", 9000);
      void drawPending();
    }
  }

  openBtn.addEventListener("click", () => {
    void (async () => {
      const path = folderPath.textContent ?? "";
      if (!path) return;
      try {
        await commands.openFolder(path);
      } catch (err) {
        report("could not open the data folder", err);
        flash("Could not open the data folder.", "error");
      }
    })();
  });

  exportBtn.addEventListener("click", () => {
    void (async () => {
      // Disabled as well as spinning: a second press would open a second dialog.
      const done = showWorking(exportBtn, "Exporting…");
      try {
        const written = await commands.exportData();
        if (written !== null) flash(`Exported your data to ${written}`, "success", 9000);
      } catch (err) {
        report("export failed", err);
        flash(`Export failed: ${String(err)}`, "error", 9000);
      } finally {
        done();
      }
    })();
  });

  importBtn.addEventListener("click", () => {
    void (async () => {
      const done = showWorking(importBtn, "Importing…");
      try {
        const staged = await commands.importData();
        if (staged === null) return; // dialog closed
        const files = `${staged.fileCount} ${staged.fileCount === 1 ? "file" : "files"}`;
        confirm(
          {
            title: "Replace all of your data?",
            message:
              `That archive holds ${files} (${formatDataSize(staged.totalBytes)}), exported from ` +
              `version ${staged.appVersion}${describeExportDate(staged.exportedAt)}. Everything this ` +
              `app currently holds is replaced by it: every tool, every setting, every snapshot. ` +
              (byClosing
                ? `This is a dev build, so the app closes, and the import is applied the next time you run ${devCommand}. `
                : `The app restarts to apply it. `) +
              `The folder it replaces is kept beside the new one so you can get back to it.`,
            confirmLabel: byClosing ? "Replace and Close" : "Replace and Restart",
          },
          () => void restart(),
        );
        // Drawn now too: declining leaves the inert copy, and this row is the
        // only thing that says so and the only place to throw it away.
        void drawPending(true);
      } catch (err) {
        report("import failed", err);
        flash(`Import failed: ${String(err)}`, "error", 9000);
      } finally {
        done();
      }
    })();
  });

  restartBtn.addEventListener("click", () => void restart());

  discardBtn.addEventListener("click", () => {
    confirm(
      {
        title: "Discard the staged import?",
        message:
          "The unpacked copy is deleted. Nothing else changes: a staged import does nothing " +
          "until Restart Now is pressed, so your data folder has not been touched.",
        confirmLabel: "Discard",
      },
      () => {
        void (async () => {
          try {
            await commands.discard();
            flash("Staged import discarded.");
            await drawPending();
            // The row (and the button that was pressed) is gone; keep focus here.
            importBtn.focus();
          } catch (err) {
            report("could not discard the staged import", err);
            flash(`Could not discard it: ${String(err)}`, "error", 9000);
          }
        })();
      },
    );
  });

  return {
    refresh() {
      void drawSummary();
      void drawPending();
    },
  };
}

/**
 * Says what happened to an import armed on the last run, once, at startup. The
 * swap runs before the window exists, so this is the only way its outcome
 * reaches a person. A success is a toast; a failure is a window to read, and
 * this resolves once it's been read, so the next startup question waits.
 */
export async function showImportResult(deps: {
  /** invoke("take_import_result") */
  takeResult: () => Promise<ImportResult | null>;
  flash: FlashFn;
  confirm: ConfirmFn;
  onError?: (context: string, err: unknown) => void;
}): Promise<void> {
  let result: ImportResult | null;
  try {
    result = await deps.takeResult();
  } catch (err) {
    deps.onError?.("could not read the import result", err);
    return;
  }
  if (!result) return;

  if (result.state === "applied") {
    deps.flash(
      result.replaced
        ? `Your data was imported. The folder it replaced is kept at ${result.replaced}`
        : "Your data was imported.",
      "success",
      12000,
    );
    return;
  }

  await new Promise<void>((resolve) => {
    deps.confirm(
      { title: "Your import was not applied", message: result.message, confirmLabel: "OK", notice: true, reopen: resolve },
      resolve,
    );
  });
}
