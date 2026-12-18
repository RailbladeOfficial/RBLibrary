# Settings and safe file writes

How an app keeps its preferences, and how anything it saves reaches the disk. Moved from Swiss RB Knife in plan step 4.7.

Three rules, and every app follows them:

1. **A write never leaves a half-written file.** Windows installers end the running app without asking, and a power cut can land at any moment. Every save into the data folder goes through `atomic_write` or `atomic_copy`.
2. **A missing file and an unreadable one are different answers.** Only "not found" reads as empty. A file that is there but locked for a moment (antivirus, a backup tool) is an error, or the next save writes emptiness over it.
3. **Nothing is written over a file that could not be read.** A settings file that won't parse is refused, not treated as `{}`. And after a load that failed for any reason, the front end saves nothing for the rest of that session.

## Back end (Rust): `rblibrary::files`

Nothing here knows about Tauri. Each function takes a path, so the app's `#[tauri::command]`s stay one-line wrappers and RBLibrary never has to match the app's Tauri version.

| Function | What it does |
| --- | --- |
| `data_root(dev, release_dir)` | The data folder, created if missing. Dev builds use `<repo>/data` (the folder beside `src-tauri`); release builds use whatever `release_dir` returns. Pass `cfg!(debug_assertions)` as `dev`. |
| `dev_data_root(working_dir)` | Where a dev build started in `working_dir` keeps its data. |
| `data_path(root, relative)` | A path in the data folder, with its folder created. |
| `atomic_write(path, bytes)` | Stage beside the file, push to storage, rename over it. |
| `atomic_copy(source, dest)` | The same, for copying a file into place. |
| `read_if_present(path, label)` | `Some(text)`, `None` if there's no file, or an error naming `label`. |
| `read_or(path, label, absent)` | The text, or `absent` if there's no file. Any other failure is an error. |
| `merge_json_object(path, label, patch)` | Writes a JSON object's top-level keys into the file, keeping the rest. Refuses a file that won't parse. One lock for the whole process. |
| `set_data_frozen(bool)`, `data_is_frozen()` | The freeze: while on, every write above is refused. The app turns it on at startup when its data folder came from a newer version. |
| `deny_if_frozen()` | Put `deny_if_frozen()?` first in anything that changes the data folder without the helpers above, such as a delete. |
| `set_app_name(name)`, `frozen_message()` | The refusal names the app: "This data folder was written by a newer version of Swiss RB Knife, so nothing is being changed in it. Close this and open the newer version instead." |

A typical app:

```rust
use rblibrary::files;

fn data_root(app: &tauri::AppHandle) -> std::path::PathBuf {
    files::data_root(cfg!(debug_assertions), || {
        app.path().app_data_dir().expect("Failed to resolve app data dir")
    })
}

#[tauri::command]
fn load_settings(app: tauri::AppHandle) -> Result<String, String> {
    files::read_or(&files::data_path(&data_root(&app), "app/settings.json"), "app/settings.json", "{}")
}

#[tauri::command]
fn merge_settings(app: tauri::AppHandle, patch: String) -> Result<(), String> {
    files::merge_json_object(&files::data_path(&data_root(&app), "app/settings.json"), "app/settings.json", &patch)
}
```

Call `files::set_app_name("Your App")` once at startup.

## Front end: `createSettingsFile`

The shape of the settings, their defaults and the check on each field stay the app's. RBLibrary does the loading and saving around them.

```ts
import { createSettingsFile } from "rblibrary";

const settingsFile = createSettingsFile({
  name: "app/settings.json",
  read: () => invoke<string>("load_settings"),
  merge: (patch) => invoke("merge_settings", { patch }),
  defaults: () => ({ ...DEFAULT_SETTINGS }),
  normalize: (merged) => ({ /* each field checked, falling back to its default */ }),
  log: (what, err) => console.error(what, err), // optional
});

settings = await settingsFile.load();
// ...later, after a change:
await settingsFile.save(settings);
```

- `load()` merges the stored values over `defaults()` and passes the result to `normalize`. It never throws. If the file can't be read, or `normalize` throws, it returns `defaults()`, shows "app/settings.json could not be read, so this session is running on defaults. Nothing has been written over it." and turns saving off for the session.
- `save(value)` merges `value`'s keys into the file and returns whether it worked. A refused save shows "Failed to save settings: " and the back end's reason. While saving is off it writes nothing and says once: "Changes to settings aren't being saved this session, because app/settings.json could not be read when the app started. Restart the app to try again."
- `canSave` says whether saving is on. A later `load()` that works turns it back on.
- `tell` replaces the toast, if an app wants to say it another way.
