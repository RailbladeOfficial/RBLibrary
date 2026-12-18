//! Safe file writes, and the rules for reading the files an app keeps.
//!
//! Moved from Swiss RB Knife (plan step 4.7). Nothing here knows about Tauri:
//! every function takes a path, so an app's `#[tauri::command]`s stay thin
//! wrappers around these, and RBLibrary never has to follow the app's Tauri
//! version. See docs/settings.md.
//!
//! THREE RULES LIVE HERE, and each is the reason the others are safe:
//!
//! 1. **A write never leaves a half-written file.** `atomic_write` and
//!    `atomic_copy` stage beside the target, push the bytes to storage, then
//!    rename over it in one step.
//! 2. **A missing file and an unreadable one are different answers.** Only
//!    "not found" reads as empty. A file held open by antivirus for a moment
//!    is an error, not a first run, or the next save writes emptiness over it.
//! 3. **Nothing is written over a file that could not be read.** The JSON merge
//!    refuses a file that will not parse, rather than starting from nothing and
//!    dropping every key it could not see.
//!
//! And one switch over all of them: a data folder written by a NEWER version
//! of the app is frozen, and every write here is refused while it is.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, RwLock};

/* =============================================================================
   THE DATA FOLDER
============================================================================= */

/// Where an app keeps its data, created if it is not there.
///
/// - **Dev builds** (`dev` true): a `data` folder beside `src-tauri`, that is,
///   the parent of the folder the app was started in. `tauri dev` starts it in
///   `src-tauri`, so the files sit in `<repo>/data`, easy to look at and never
///   mixed with an installed copy's.
/// - **Release builds:** whatever `release_dir` returns, which for a Tauri app
///   is `app.path().app_data_dir()` (`%APPDATA%\<bundle id>` on Windows).
///
/// The app passes `cfg!(debug_assertions)` as `dev`. It is the app's build
/// that decides, not RBLibrary's: a dependency can be built in a different
/// profile from the app that uses it.
pub fn data_root(dev: bool, release_dir: impl FnOnce() -> PathBuf) -> PathBuf {
    let path = if dev {
        dev_data_root(&std::env::current_dir().expect("the app has no working folder"))
    } else {
        release_dir()
    };
    let _ = fs::create_dir_all(&path);
    path
}

/// The dev data folder for an app started in `working_dir`: the `data` folder
/// beside it. Separate from `data_root` so it can be tested without changing
/// the test process's own working folder.
pub fn dev_data_root(working_dir: &Path) -> PathBuf {
    let mut path = working_dir.to_path_buf();
    path.pop();
    path.push("data");
    path
}

/// A path inside the data folder, with the folder it lands in created.
///
/// `relative` is a path, not a filename: "app/settings.json". Callers pass a
/// constant or something built from an allowlist, never a name that arrived
/// from the front end unchecked.
pub fn data_path(root: &Path, relative: &str) -> PathBuf {
    let path = root.join(relative);
    // The folder, not the file: a tool's first write is what creates its
    // folder, so nothing has to remember to make them up front.
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    path
}

/* =============================================================================
   THE FREEZE: A FOLDER FROM A NEWER VERSION IS NOT WRITTEN TO
   -----------------------------------------------------------------------------
   The app decides at startup whether its data folder came from a newer version
   of itself (it reads a version stamp), and says so with set_data_frozen. From
   then on atomic_write and atomic_copy refuse, and so does anything that calls
   deny_if_frozen first: a command that deletes rather than writes goes through
   neither helper, so it has to ask by hand.

   A plain global rather than state passed around, because the answer is the
   same for the whole process and the write helpers are ordinary functions
   taking a path.
============================================================================= */

static DATA_FROZEN: AtomicBool = AtomicBool::new(false);
static APP_NAME: RwLock<String> = RwLock::new(String::new());

/// Freezes (or unfreezes) every write that goes through this module.
pub fn set_data_frozen(frozen: bool) {
    DATA_FROZEN.store(frozen, Ordering::Relaxed);
}

/// Whether the data folder is frozen. For writes that never reach this module,
/// such as a database, which the app has to refuse at its own engine.
pub fn data_is_frozen() -> bool {
    DATA_FROZEN.load(Ordering::Relaxed)
}

/// The app's name, as the refusal names it: "Swiss RB Knife". Set once at
/// startup. Until it is, the refusal says "this app".
pub fn set_app_name(name: &str) {
    if let Ok(mut held) = APP_NAME.write() {
        *held = name.to_string();
    }
}

/// The sentence a refused write comes back with. One wording, so every path
/// says the same thing whether it was stopped by a helper or by a guard.
pub fn frozen_message() -> String {
    let name = APP_NAME.read().map(|n| n.clone()).unwrap_or_default();
    let name = if name.is_empty() { "this app".to_string() } else { name };
    format!(
        "This data folder was written by a newer version of {name}, so nothing \
         is being changed in it. Close this and open the newer version instead."
    )
}

/// `Err(frozen_message())` while the folder is frozen, `Ok(())` otherwise. Put
/// `deny_if_frozen()?` first in anything that changes the data folder without
/// going through `atomic_write` or `atomic_copy`.
pub fn deny_if_frozen() -> Result<(), String> {
    if data_is_frozen() {
        return Err(frozen_message());
    }
    Ok(())
}

/* =============================================================================
   SAFE FILE WRITES
============================================================================= */

/// A staging name beside `target` that no other call is using: the process id
/// and a counter. Two saves of the same file can overlap (Tauri runs sync
/// commands on a thread pool), and with a shared name they would write into one
/// staging file and rename garbage into place. With their own names the worst
/// case is that the last rename wins.
fn staging_path(target: &Path) -> PathBuf {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let n = COUNTER.fetch_add(1, Ordering::Relaxed);
    let mut name = target.as_os_str().to_owned();
    name.push(format!(".tmp-{}-{}", std::process::id(), n));
    PathBuf::from(name)
}

/// Writes `bytes` to `path` without ever leaving a half-written file behind.
///
/// Writes a staging file beside it, pushes it to storage, then renames it over
/// the real path. The rename is one filesystem operation (on Windows,
/// MoveFileExW with MOVEFILE_REPLACE_EXISTING), so the file is either the old
/// one or the new one, never part of either.
///
/// This matters because of how Windows installers upgrade an app: the old
/// process is ended, not asked to close, so the installer can replace the exe.
/// If that lands in the middle of a plain write, the file is left cut short:
/// the old data is gone and the new data never fully arrived. Every save an app
/// makes into its data folder goes through this or `atomic_copy`.
///
/// `sync_all` comes before the rename. Without it, a power cut can leave the
/// rename on disk while the file's contents were still in the OS cache: a
/// whole-looking file, cut short, behind the very mechanism meant to stop that.
///
/// Refused while the folder is frozen, before anything is made, so a refused
/// write leaves nothing behind, not even the staging file. A failure after the
/// staging file exists deletes it.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    deny_if_frozen()?;

    let tmp_path = staging_path(path);
    let result = (|| -> Result<(), String> {
        let mut file = fs::File::create(&tmp_path).map_err(|e| e.to_string())?;
        file.write_all(bytes).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        drop(file); // the handle has to be closed before the rename on Windows
        fs::rename(&tmp_path, path).map_err(|e| e.to_string())
    })();

    if result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    result
}

/// Copies `source` onto `dest` without ever leaving a half-copied file behind.
/// The file-to-file twin of `atomic_write`, for the same reason: a copy cut off
/// part way would sit under the name something already points at, looking like
/// the real file.
///
/// Streamed by `fs::copy` rather than read into memory, so the file can be as
/// large as a screen recording.
pub fn atomic_copy(source: &Path, dest: &Path) -> Result<(), String> {
    deny_if_frozen()?;

    let tmp_path = staging_path(dest);
    let result = (|| -> Result<(), String> {
        fs::copy(source, &tmp_path).map_err(|e| e.to_string())?;
        // fs::copy closes its own handles, so the bytes are pushed to storage
        // through a fresh one before the rename can land.
        let file = fs::File::options()
            .write(true)
            .open(&tmp_path)
            .map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        drop(file);
        fs::rename(&tmp_path, dest).map_err(|e| e.to_string())
    })();

    if result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    result
}

/* =============================================================================
   READING: MISSING IS NOT THE SAME AS UNREADABLE
============================================================================= */

/// The file's text, `None` if there is no such file, or an error naming
/// `label` if it is there and could not be read.
///
/// `label` is how a person would find the file: "app/settings.json".
pub fn read_if_present(path: &Path, label: &str) -> Result<Option<String>, String> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Could not read {label}: {e}")),
    }
}

/// The file's text, or `absent` if there is no such file. Any other failure is
/// an error, never `absent`: see rule 2 at the top of this file.
pub fn read_or(path: &Path, label: &str, absent: &str) -> Result<String, String> {
    Ok(read_if_present(path, label)?.unwrap_or_else(|| absent.to_string()))
}

/* =============================================================================
   MERGING INTO A JSON FILE
============================================================================= */

/// Writes the top-level keys of `patch` (a JSON object) into the JSON object
/// in `path`, keeping every other key in the file as it was.
///
/// A merge rather than a whole-file write because a file can have more than one
/// writer, or keys left in it by an older version, and a whole-file write from
/// any one of them drops the rest.
///
/// A FILE THAT WILL NOT PARSE IS REFUSED, not treated as empty. Treating it as
/// `{}` used to mean the next save wrote a file holding only the keys of
/// whichever screen saved first, and everything else in it was gone, from a
/// write nobody asked for. A missing file is `{}`, because for a first run
/// that is true. A file that parses but holds something other than an object
/// is replaced, as it was in Swiss RB Knife.
///
/// The read, merge and write run under one lock for the whole process, so two
/// saves at once can't both read the same starting file and have the second
/// drop the first one's keys.
pub fn merge_json_object(path: &Path, label: &str, patch: &str) -> Result<(), String> {
    static MERGE_LOCK: Mutex<()> = Mutex::new(());
    // A panic in another merge poisons the lock; the file itself is still
    // whole (the write is atomic), so carry on rather than refuse forever.
    let _guard = MERGE_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());

    let mut on_disk: serde_json::Value = match read_if_present(path, label)? {
        Some(text) => serde_json::from_str(&text).map_err(|e| {
            format!(
                "{label} is on disk but could not be read as JSON ({e}), so \
                 nothing was written over it. Repair or move that file."
            )
        })?,
        None => serde_json::json!({}),
    };
    if !on_disk.is_object() {
        on_disk = serde_json::json!({});
    }

    let patch_value: serde_json::Value =
        serde_json::from_str(patch).map_err(|e| format!("Invalid settings patch: {e}"))?;
    let patch_obj = patch_value
        .as_object()
        .ok_or_else(|| "Settings patch must be a JSON object.".to_string())?;

    let target = on_disk.as_object_mut().expect("checked is_object above");
    for (key, value) in patch_obj {
        target.insert(key.clone(), value.clone());
    }

    let serialized = serde_json::to_string(&on_disk).map_err(|e| e.to_string())?;
    atomic_write(path, serialized.as_bytes())
}

/* =============================================================================
   TESTS
============================================================================= */

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::ScratchDir;

    /// The freeze is one switch for the whole process, and cargo runs tests on
    /// several threads. Every test that writes holds this, so one test's freeze
    /// can't refuse another's write.
    static FREEZE_LOCK: Mutex<()> = Mutex::new(());
    fn hold() -> std::sync::MutexGuard<'static, ()> {
        FREEZE_LOCK.lock().unwrap_or_else(|p| p.into_inner())
    }

    fn leftovers(dir: &Path) -> Vec<String> {
        fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|n| n.contains(".tmp-"))
            .collect()
    }

    #[test]
    fn atomic_write_replaces_the_file_and_leaves_no_staging_file() {
        let _g = hold();
        let dir = ScratchDir::new("write");
        let path = dir.join("a.json");
        fs::write(&path, "old").unwrap();
        atomic_write(&path, b"new").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "new");
        assert!(leftovers(&dir).is_empty(), "staging files left: {:?}", leftovers(&dir));
    }

    #[test]
    fn a_failed_write_deletes_its_staging_file_and_keeps_the_old_one() {
        let _g = hold();
        let dir = ScratchDir::new("write-fail");
        // A folder where the file should be: the rename onto it fails.
        let path = dir.join("taken");
        fs::create_dir(&path).unwrap();
        assert!(atomic_write(&path, b"new").is_err());
        assert!(path.is_dir(), "the thing in the way was replaced");
        assert!(leftovers(&dir).is_empty(), "staging files left: {:?}", leftovers(&dir));
    }

    #[test]
    fn atomic_copy_copies_and_leaves_no_staging_file() {
        let _g = hold();
        let dir = ScratchDir::new("copy");
        let src = dir.join("src.bin");
        let dest = dir.join("dest.bin");
        fs::write(&src, [1u8, 2, 3]).unwrap();
        fs::write(&dest, "old").unwrap();
        atomic_copy(&src, &dest).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), vec![1u8, 2, 3]);
        assert!(leftovers(&dir).is_empty());
    }

    #[test]
    fn a_frozen_folder_refuses_every_write_and_leaves_nothing() {
        let _g = hold();
        let dir = ScratchDir::new("frozen");
        let path = dir.join("a.json");
        fs::write(&path, r#"{"keep":1}"#).unwrap();
        let src = dir.join("src.bin");
        fs::write(&src, "x").unwrap();

        set_app_name("Test App");
        set_data_frozen(true);
        let write = atomic_write(&path, b"new");
        let copy = atomic_copy(&src, &path);
        let merge = merge_json_object(&path, "a.json", r#"{"b":2}"#);
        let guard = deny_if_frozen();
        set_data_frozen(false);

        for (what, result) in [("write", write), ("copy", copy), ("merge", merge), ("guard", guard)] {
            let err = result.expect_err(&format!("{what} went through a frozen folder"));
            assert!(err.contains("newer version of Test App"), "{what}: {err}");
        }
        assert_eq!(fs::read_to_string(&path).unwrap(), r#"{"keep":1}"#);
        assert!(leftovers(&dir).is_empty());
        assert!(deny_if_frozen().is_ok(), "unfreezing did not take");
    }

    #[test]
    fn the_refusal_reads_as_one_sentence() {
        // The old wording had a run of spaces where a line break was lost.
        let message = frozen_message();
        assert!(!message.contains("  "), "double space in: {message}");
        assert!(message.ends_with("open the newer version instead."));
    }

    #[test]
    fn missing_reads_as_absent_and_unreadable_is_an_error() {
        let dir = ScratchDir::new("read");
        let missing = dir.join("nope.json");
        assert_eq!(read_if_present(&missing, "nope.json").unwrap(), None);
        assert_eq!(read_or(&missing, "nope.json", "{}").unwrap(), "{}");

        let present = dir.join("yes.json");
        fs::write(&present, "[1]").unwrap();
        assert_eq!(read_or(&present, "yes.json", "{}").unwrap(), "[1]");

        // A folder by the file's name can't be read as text, and must not
        // read as an empty file.
        let blocked = dir.join("blocked.json");
        fs::create_dir(&blocked).unwrap();
        let err = read_or(&blocked, "app/blocked.json", "{}").expect_err("an unreadable file read as empty");
        assert!(err.starts_with("Could not read app/blocked.json"), "{err}");
    }

    #[test]
    fn merge_keeps_keys_it_was_not_given() {
        let _g = hold();
        let dir = ScratchDir::new("merge");
        let path = dir.join("settings.json");
        fs::write(&path, r#"{"theme":"dark","legacy":true}"#).unwrap();
        merge_json_object(&path, "settings.json", r#"{"theme":"light","fontScale":2}"#).unwrap();
        let after: serde_json::Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(after, serde_json::json!({"theme":"light","legacy":true,"fontScale":2}));
    }

    #[test]
    fn merge_into_a_missing_file_makes_one() {
        let _g = hold();
        let dir = ScratchDir::new("merge-new");
        let path = dir.join("settings.json");
        merge_json_object(&path, "settings.json", r#"{"a":1}"#).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), r#"{"a":1}"#);
    }

    #[test]
    fn merge_refuses_to_write_over_a_file_that_will_not_parse() {
        let _g = hold();
        let dir = ScratchDir::new("merge-bad");
        let path = dir.join("settings.json");
        fs::write(&path, r#"{"theme":"dark", oops"#).unwrap();
        let err = merge_json_object(&path, "app/settings.json", r#"{"a":1}"#).expect_err("merged over a broken file");
        assert!(err.starts_with("app/settings.json is on disk but could not be read as JSON"), "{err}");
        assert!(err.ends_with("so nothing was written over it. Repair or move that file."), "{err}");
        assert!(!err.contains("  "), "double space in: {err}");
        assert_eq!(fs::read_to_string(&path).unwrap(), r#"{"theme":"dark", oops"#);
        assert!(leftovers(&dir).is_empty());
    }

    #[test]
    fn merge_refuses_a_patch_that_is_not_an_object() {
        let _g = hold();
        let dir = ScratchDir::new("merge-patch");
        let path = dir.join("settings.json");
        fs::write(&path, r#"{"a":1}"#).unwrap();
        assert!(merge_json_object(&path, "settings.json", "[1]").is_err());
        assert!(merge_json_object(&path, "settings.json", "not json").is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), r#"{"a":1}"#);
    }

    #[test]
    fn merges_at_the_same_time_keep_each_others_keys() {
        let _g = hold();
        let dir = ScratchDir::new("merge-race");
        let path = dir.join("settings.json");
        let threads: Vec<_> = (0..16)
            .map(|i| {
                let path = path.clone();
                std::thread::spawn(move || {
                    merge_json_object(&path, "settings.json", &format!(r#"{{"k{i}":{i}}}"#)).unwrap()
                })
            })
            .collect();
        for t in threads {
            t.join().unwrap();
        }
        let after: serde_json::Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(after.as_object().unwrap().len(), 16, "a merge dropped another's key: {after}");
        assert!(leftovers(&dir).is_empty());
    }

    #[test]
    fn the_dev_data_folder_sits_beside_src_tauri() {
        let root = Path::new("D:/repo/src-tauri");
        assert_eq!(dev_data_root(root), PathBuf::from("D:/repo/data"));
    }

    #[test]
    fn a_release_build_uses_the_folder_it_is_given_and_makes_it() {
        let dir = ScratchDir::new("root");
        let wanted = dir.join("AppData").join("my-app");
        let got = data_root(false, || wanted.clone());
        assert_eq!(got, wanted);
        assert!(wanted.is_dir());
    }

    #[test]
    fn data_path_makes_the_folder_but_not_the_file() {
        let dir = ScratchDir::new("path");
        let path = data_path(&dir, "app/settings.json");
        assert_eq!(path, dir.join("app/settings.json"));
        assert!(dir.join("app").is_dir());
        assert!(!path.exists());
    }
}
