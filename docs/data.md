# The data folder's safety net

How an app protects the data folder it keeps: a version stamp that stops an older version writing over a newer one's data, snapshots taken before every change, and one way to export the whole folder and put it back. Moved from Swiss RB Knife in plan step 4.12.

The data folder's own rules (where it is, and safe file writes) are in [settings.md](settings.md).

## Back end (Rust)

Nothing here knows about Tauri. Each function takes a path, so an app's `#[tauri::command]`s stay thin wrappers, and the app keeps its file dialogs, its restart and its database connection.

| Module | Feature | What it holds |
| --- | --- | --- |
| `rblibrary::data_version` | always | The version stamp. |
| `rblibrary::snapshots` | always | Hourly snapshots of a tool's files, and the house timestamp. |
| `rblibrary::data_archive` | `data-archive` | Whole-folder export and import. |
| `rblibrary::db_snapshots` | `sqlite` | Hourly snapshots of a SQLite database, restored one tool at a time. |

```toml
rblibrary = { git = "https://github.com/RailbladeOfficial/RBLibrary", tag = "v0.13.0", features = ["data-archive", "sqlite"] }
```

### The version stamp: `data_version`

One file (`app/data-version.json` by default) records the shape the app last wrote the folder in. It holds one number, the schema, that changes only when the folder's shape does: a file moves, or a field changes meaning or form. Don't bump it for a field an older build would simply ignore, or every release locks out the one before it.

At startup, in this order:

1. `judge_folder(root, STAMP_FILE, SCHEMA)`, before anything touches the folder (after `data_archive::take_pending_import`, if the app has export and import).
2. If the verdict `accepts()`: run the migrations, then `stamp_folder(root, STAMP_FILE, SCHEMA, app_version, now_rfc3339)`.
3. If not: `files::set_data_frozen(true)`, and don't stamp. Stamping a newer folder would erase the one piece of evidence saying so.

Keep the verdict in managed state and return it from a `data_folder_status` command. The front end's `checkDataFolder` asks for it.

### Tool snapshots: `snapshots`

Before a tool's file is written, `snapshot_files(backups_root, &[paths])` copies the files that belong together into this hour's folder, `<tool>/backups/YYYY-MM-DD_HH-MM-SS/<file>.bak`, and keeps the newest 30 folders (`KEEP_COUNT`). Every write within the hour refreshes the same folder, so it ends up holding the last state before a gap. It never returns an error: a snapshot that can't be taken must never stop the save.

| Function | What it does |
| --- | --- |
| `snapshot_files(backups_root, files)` | Captures, then prunes. Returns the folders kept, oldest first. |
| `list_snapshots(backups_root, owned)` | Every folder holding one of `owned` (basename, kind) pairs, newest first. |
| `read_snapshot(backups_root, name, basename)` | One captured file's text. Reads only: the app writes it back as an ordinary save, which snapshots the state it replaces. |
| `prune_buckets`, `valid_bucket_name`, `bucket_time`, `current_bucket` | The pieces, for an app with snapshots of its own kind. |
| `file_timestamp()` | The house timestamp, `YYYY-MM-DD_HH-MM-SS` on the local clock, for anything named after when it was made. |

`owned` and `basename` come from the app's own table of tool files, never from the front end.

### Export and import: `data_archive`

An export is a plain zip of the whole data folder, with a manifest naming the app. An import is two phases with a restart between them, because it replaces files the app holds open:

1. `stage_import`: check the archive and unpack it beside the data folder. Nothing live is touched, and every reason to refuse (not ours, from a newer build, a path that climbs out, empty, too big) is found here, before the person is asked anything.
2. `arm`, when they say yes, then the app restarts.
3. `take_pending_import`, first thing at the next launch: the live folder is renamed aside (the newest three are kept) and the staged one renamed into place. A failure leaves the live folder alone and says why.

Each app names its archive files once with `ArchiveNames::for_app(app_tag, short, app_name)` and never changes them: an archive is checked by its manifest's name and app tag. Swiss RB Knife uses `for_app("swiss-rb-knife", "srbk", "Swiss RB Knife")`.

| Function | Wrap it as |
| --- | --- |
| `summary(root)` | `app_data_summary` |
| `export_to(root, dest, names, app_version, schema)` | `export_app_data`, after a save dialog the command opens itself, suggesting `names.suggested_file_name()` |
| `stage_import(root, source, names, schema)` | `import_app_data`, after an open dialog the command opens itself |
| `staged_waiting(root, names)` | `staged_import_waiting` |
| `cancel_staged(root, names)` | `cancel_staged_import` |
| `arm(root, names)` | `restart_for_import`, followed by the restart (or, in a dev build, closing) |
| `take_pending_import(root, names)` | Called from `setup()`; keep the result in a `PendingImportResult` and hand it out once from `take_import_result` |

The dialogs belong to the back end: a path the front end chose would be one the back end had to take on trust, and an app that runs elevated would then write wherever it was told. Run the export and import commands with `#[tauri::command(async)]`, off the main thread.

### Database snapshots: `db_snapshots`

For an app that keeps records in SQLite. A copy of the whole database is taken on the first write of each hour, into the same hourly folders as the tool's other snapshots.

| Function | What it does |
| --- | --- |
| `snapshot_if_due(backups_root, bak_name, db_exists, take)` | Takes this hour's copy unless it's taken already. `take` is usually `\|dest\| vacuum_into(&conn, dest)`. Call it on the way into a write. |
| `vacuum_into(conn, dest)` | A consistent copy (`VACUUM INTO`), safe with WAL on. |
| `list_db_snapshots(backups_root, bak_name)` | Newest first. |
| `snapshot_path(backups_root, name, bak_name)` | The checked path of one. |
| `restore_tables(conn, snapshot, tables, max_schema)` | Puts one tool's tables back (parents first) from an attached snapshot, copying only the columns both schemas share. Refuses a newer snapshot, and refuses while frozen. Take a snapshot of the current state first. |

## Front end

The app hands each piece its commands (usually one `invoke()` each), its toast and its confirmation window. RBLibrary never calls Tauri itself.

### `checkDataFolder` and `showDataFolderGate`

```ts
import { checkDataFolder, showDataFolderGate } from "rblibrary";

// Before any tool loads:
await checkDataFolder({
  appName: "Your App",
  status: () => invoke("data_folder_status"),
  freeze: (message) => freezeAllWrites(message),
});

// Once the window is up, as the first startup question:
await showDataFolderGate({ confirm: showConfirm, quit: () => getCurrentWindow().close() });
```

A newer or unreadable folder freezes every save for the session and explains why; closing the question leaves the app open and read-only.

### `renderToolBackups` and `renderDbBackups`

The browse-and-restore lists for a tool's Setup. Each snapshot is a group named for its time, and each Restore button is named for what it puts back and from when.

```ts
renderToolBackups({
  host, summary,
  list: () => invoke("list_tool_backups", { toolId: "time-tracker" }),
  labels: { data: "Entries", settings: "Settings" },
  onRestore: async (entry, snapshot) => {
    const text = await invoke<string>("read_tool_backup", { toolId: "time-tracker", name: snapshot.name, kind: entry.kind });
    // Parse it and save it the ordinary way, then redraw.
  },
});

renderDbBackups({
  host, summary, label: "Games and scores",
  note: "Taken once an hour, on the first change.",
  list: () => invoke("list_db_backups"),
  restore: (name) => invoke("restore_db_backup", { toolId: "game-stats", name }),
  onRestored: () => reloadEverything(),
});
```

### `createDataTab` and `showImportResult`

`createDataTab` builds the Data tab into an element the app gives it (a settings tab pane), with Swiss RB Knife's ids and classes. Call `refresh()` every time the tab is opened.

```ts
const dataTab = createDataTab({
  host: document.getElementById("settingsTabData")!,
  flash, confirm: showConfirm,
  applyByClosing: import.meta.env.DEV,
  exportInfo: "What your app's export holds, in a sentence.", // optional
  footnote: "Where to import someone else's file.",          // optional
  commands: {
    summary: () => invoke("app_data_summary"),
    waiting: () => invoke("staged_import_waiting"),
    exportData: () => invoke("export_app_data"),
    importData: () => invoke("import_app_data"),
    restart: () => invoke("restart_for_import"),
    discard: () => invoke("cancel_staged_import"),
    openFolder: (path) => invoke("show_in_explorer", { path }),
  },
});
```

`showImportResult({ takeResult: () => invoke("take_import_result"), flash, confirm })` belongs in the app's startup questions: a success is a toast, and a failure is a window that waits to be read.

`formatBytes`, `formatDataSize` and `formatFileTimestamp` are exported too, and also from `rblibrary/format`, which loads nothing else: for an app's own leaf modules that must not pull in the rest of RBLibrary.

## Tests

`npm test` covers all of it: `tests/data-tab.test.mjs`, `tests/snapshot-list.test.mjs` and `tests/data-version.test.mjs`, and the Rust tests in each module, including an export written by an old zip library that must still import, and the hostile archives (a path that climbs out, one that arms itself, an empty one).
