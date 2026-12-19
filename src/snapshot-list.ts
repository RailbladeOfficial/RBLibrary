/* =============================================================================
   SNAPSHOT LISTS: browse a tool's snapshots and put one back
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife's tool-backups.ts and db-backups.ts in RBLibrary
   0.13.0. The back halves are rblibrary::snapshots and rblibrary::db_snapshots.

   Two lists, one look:

     renderToolBackups   a tool kept in JSON files, captured on every save
                         into hourly folders. Each row is one of the tool's
                         files; Restore hands its text to the app, which writes
                         it back as an ordinary save.
     renderDbBackups     a tool kept in SQLite, captured on the first change of
                         each hour. Restore replaces that tool's tables.

   A RESTORE IS UNDONE BY RESTORING THE NEWEST. Both kinds capture the state
   being replaced on the way past, so the recovery tool can never become the
   thing you need recovering from.

   Built as elements, never from a template string: the rows carry file names
   and timestamps, and this way neither can be read as markup. They keep Swiss
   RB Knife's classes.

   KEYBOARD AND SCREEN READERS. Each snapshot is a group named for its time
   (and "newest"), and each Restore button is named for what it puts back and
   from when, so a list of ten Restore buttons isn't ten identical names. A
   restore says how it went through a live region, and focus stays in the list
   when the list is redrawn under it.
============================================================================= */

import { announceIn, makeLiveRegion } from "./a11y.ts";
import { formatBytes, formatFileTimestamp } from "./format.ts";

/** The live region the lists speak through. */
export const SNAPSHOT_STATUS_ID = "rbSnapshotStatus";

export interface ToolBackupFile {
  /** The .bak filename inside the snapshot folder. */
  file: string;
  /** Which of the tool's files this is: "data", "settings", and so on. */
  kind: string;
  bytes: number;
}

export interface ToolBackup {
  /** The snapshot folder's name, the house timestamp. */
  name: string;
  files: ToolBackupFile[];
}

export interface DbBackup {
  name: string;
  bytes: number;
}

export interface ToolBackupListOptions {
  /** Fetches the list. Usually invoke("list_tool_backups", { toolId }). */
  list: () => Promise<ToolBackup[]>;
  /** Where the list is drawn. Emptied and rebuilt on every call. */
  host: HTMLElement;
  /** Optional element that gets a short "3 kept" readout. */
  summary?: HTMLElement | null;
  /** What to call each kind on screen, e.g. { data: "Entries" }. A kind with
   *  no label is left out, so a tool shows only what it wants to offer. */
  labels: Record<string, string>;
  /** Reads the captured text and writes it back. The app's, because only it
   *  knows how to parse its file and what to redraw. */
  onRestore: (entry: ToolBackupFile, snapshot: ToolBackup) => void | Promise<void>;
}

export interface DbBackupListOptions {
  /** Fetches the list. Usually invoke("list_db_backups"). */
  list: () => Promise<DbBackup[]>;
  /** Puts one back. Usually invoke("restore_db_backup", { toolId, name }). */
  restore: (name: string) => Promise<void>;
  host: HTMLElement;
  summary?: HTMLElement | null;
  /** What's being restored, e.g. "Games and scores". */
  label: string;
  /** One line above the list, e.g. that these are hourly rather than per save. */
  note?: string;
  /** Runs after a successful restore, for the app to re-read and redraw. */
  onRestored: () => void | Promise<void>;
}

function status(): HTMLElement {
  return makeLiveRegion(SNAPSHOT_STATUS_ID, false);
}

function para(className: string, text: string, role?: string): HTMLElement {
  const p = document.createElement("p");
  p.className = className;
  p.textContent = text;
  if (role) p.setAttribute("role", role);
  return p;
}

/** The heading row of one snapshot, and the group that holds its rows. */
function group(name: string, newest: boolean): HTMLElement {
  const when = formatFileTimestamp(name);
  const g = document.createElement("div");
  g.className = "tool-backup-group";
  g.setAttribute("role", "group");
  g.setAttribute("aria-label", newest ? `${when}, newest` : when);

  const head = document.createElement("div");
  head.className = "tool-backup-head";
  const stamp = document.createElement("span");
  stamp.className = "tool-backup-when";
  stamp.textContent = when;
  head.appendChild(stamp);
  if (newest) {
    const badge = document.createElement("span");
    badge.className = "setup-item-retired-badge";
    badge.textContent = "Newest";
    // Already in the group's name; said twice otherwise.
    badge.setAttribute("aria-hidden", "true");
    head.appendChild(badge);
  }
  g.appendChild(head);
  return g;
}

/** One row: what it is, its size, and a Restore button named for both. */
function row(label: string, bytes: number, when: string, onClick: (btn: HTMLButtonElement) => void): HTMLElement {
  const r = document.createElement("div");
  r.className = "setup-item tool-backup-row";

  const what = document.createElement("span");
  what.className = "setup-item-name";
  what.textContent = label;
  r.appendChild(what);

  const size = document.createElement("span");
  size.className = "tool-backup-size";
  size.textContent = formatBytes(bytes);
  r.appendChild(size);

  const restore = document.createElement("button");
  restore.type = "button";
  restore.className = "settings-action-btn";
  restore.textContent = "Restore";
  restore.setAttribute("aria-label", `Restore ${label} from ${when}`);
  restore.addEventListener("click", () => onClick(restore));
  r.appendChild(restore);
  return r;
}

/** After a redraw took the pressed button away, focus goes to the list's
 *  first Restore button rather than falling to the page. */
function keepFocusIn(host: HTMLElement, pressed: HTMLElement): void {
  if (pressed.isConnected) return;
  host.querySelector<HTMLElement>("button")?.focus();
}

function failed(host: HTMLElement, summary: HTMLElement | null | undefined, err: unknown): void {
  if (summary) summary.textContent = "unavailable";
  host.appendChild(para("placeholder-text", `Couldn't read the snapshot folder: ${String(err)}`));
}

/** Draws a JSON tool's snapshots, newest first, and wires each Restore. */
export async function renderToolBackups(opts: ToolBackupListOptions): Promise<void> {
  const { host, summary, labels } = opts;
  host.replaceChildren();

  let items: ToolBackup[];
  try {
    items = await opts.list();
  } catch (err) {
    failed(host, summary, err);
    return;
  }

  const shown = items
    .map((item) => ({ ...item, files: item.files.filter((f) => labels[f.kind]) }))
    .filter((item) => item.files.length > 0);

  if (summary) summary.textContent = shown.length === 0 ? "none yet" : `${shown.length} kept`;
  if (shown.length === 0) {
    host.appendChild(
      para(
        "placeholder-text",
        "No snapshots yet. The first one is taken the next time you change something, " +
          "capturing the state from before that change.",
      ),
    );
    return;
  }

  shown.forEach((item, index) => {
    const g = group(item.name, index === 0);
    const when = formatFileTimestamp(item.name);
    for (const entry of item.files) {
      const label = labels[entry.kind] ?? entry.kind;
      g.appendChild(
        row(label, entry.bytes, when, (btn) => {
          void (async () => {
            await opts.onRestore(entry, item);
            keepFocusIn(host, btn);
          })();
        }),
      );
    }
    host.appendChild(g);
  });
}

/** Draws a database tool's snapshots, newest first, and wires each Restore. */
export async function renderDbBackups(opts: DbBackupListOptions): Promise<void> {
  const { host, summary } = opts;
  host.replaceChildren();
  if (opts.note) host.appendChild(para("kb-section-hint", opts.note));

  let items: DbBackup[];
  try {
    items = await opts.list();
  } catch (err) {
    failed(host, summary, err);
    return;
  }

  if (summary) summary.textContent = items.length === 0 ? "none yet" : `${items.length} kept`;
  if (items.length === 0) {
    host.appendChild(
      para(
        "placeholder-text",
        "No snapshots yet. One is taken the first time you change something in an hour, " +
          "capturing the state from before that change.",
      ),
    );
    return;
  }

  items.forEach((item, index) => {
    const g = group(item.name, index === 0);
    const when = formatFileTimestamp(item.name);
    g.appendChild(
      row(opts.label, item.bytes, when, (btn) => {
        void (async () => {
          btn.disabled = true;
          btn.setAttribute("aria-busy", "true");
          try {
            await opts.restore(item.name);
            await opts.onRestored();
            await renderDbBackups(opts);
            announceIn(status(), `Restored ${opts.label} from ${when}.`);
            keepFocusIn(host, btn);
          } catch (err) {
            // Said out loud, not swallowed: a restore that fails silently
            // leaves the data looking restored.
            host.appendChild(para("placeholder-text", `Couldn't restore that snapshot: ${String(err)}`, "alert"));
          } finally {
            btn.disabled = false;
            btn.removeAttribute("aria-busy");
          }
        })();
      }),
    );
    host.appendChild(g);
  });
}
