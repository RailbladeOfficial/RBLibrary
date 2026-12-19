//! A tool's snapshots: the copies of its files taken before each change, kept
//! in hourly folders, and the way to browse and read them back.
//!
//! Moved from Swiss RB Knife (plan step 4.12). Nothing here knows about Tauri:
//! every function takes the tool's snapshot folder (`<tool>/backups` in the
//! data folder), so the app's commands stay thin wrappers. See docs/data.md.
//!
//! HOURLY FOLDERS, NOT ONE COPY PER SAVE. Every write within the same hour
//! refreshes that hour's folder rather than making a new one, so by the time
//! the hour closes it holds the last state before the gap, not the first. The
//! goal is surviving damage found days or weeks later, not per-edit undo: if
//! you edit for 50 minutes and then don't open the tool for a week, those 50
//! minutes are what needs to be in the backup.
//!
//! FILES THAT BELONG TOGETHER ARE CAPTURED TOGETHER. Some files only mean
//! anything as a matched pair (an encrypted file and the lock file holding its
//! salt), so one call captures a whole group into one folder, and a restore is
//! always "everything from one folder", never a mix.
//!
//! A RESTORE IS AN ORDINARY SAVE. `read_snapshot` only reads. The app writes
//! the bytes back the way it writes anything, which captures the state being
//! replaced on the way past, so restoring the wrong snapshot is undone by
//! restoring the newest one.
//!
//! Folder names are the house timestamp, `YYYY-MM-DD_HH-MM-SS` on the LOCAL
//! clock: they sort correctly as plain strings, and read correctly in File
//! Explorer to the person who made them.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::{Local, NaiveDateTime, TimeZone};
use serde::Serialize;

/// Width of each snapshot folder's window, in seconds: one hour.
pub const BUCKET_SECS: i64 = 3600;

/// How many hourly folders a tool keeps before the oldest is removed. Thirty
/// hours OF THAT TOOL'S OWN EDITS, which for a tool opened monthly is months.
pub const KEEP_COUNT: usize = 30;

/// The format of every snapshot folder's name, and of the house timestamp.
pub const FOLDER_FORMAT: &str = "%Y-%m-%d_%H-%M-%S";

/// The house timestamp for anything named after the moment it was made, in
/// LOCAL time: snapshot folders, exported archives, log files. Local, because
/// a name is read by the person who made it, next to the thing it names.
///
/// For NAMES only. A moment recorded inside a data file stays a UTC instant,
/// because that has to compare correctly against another one.
pub fn file_timestamp() -> String {
    Local::now().format(FOLDER_FORMAT).to_string()
}

/// The name of the folder this hour's snapshots go in.
///
/// Bucketed on the LOCAL clock, so a folder boundary lands on the hour the
/// person sees. Rounding the epoch instead would drift off the local hour in a
/// timezone whose offset is not a whole number of hours.
pub fn current_bucket() -> Option<String> {
    let start = (Local::now().timestamp() / BUCKET_SECS) * BUCKET_SECS;
    Local
        .timestamp_opt(start, 0)
        .single()
        .map(|dt| dt.format(FOLDER_FORMAT).to_string())
}

/// Whether `name` could be one of our snapshot folders: digits, dashes and
/// underscores, and short. Every name that arrives from the front end is
/// checked with this before it is joined onto a path.
pub fn valid_bucket_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 40
        && name.chars().all(|c| c.is_ascii_digit() || c == '-' || c == '_')
}

/// The moment a snapshot folder's name stands for, read back on the local
/// clock (the clock it was written on). `None` for a name that isn't one.
///
/// For an app that keeps something outside the folders (Swiss RB Knife's
/// Kanban attachments) and drops it once the oldest folder is newer than it.
pub fn bucket_time(name: &str) -> Option<SystemTime> {
    let naive = NaiveDateTime::parse_from_str(name, FOLDER_FORMAT).ok()?;
    let local = naive.and_local_timezone(Local).single()?;
    Some(UNIX_EPOCH + Duration::from_secs(local.timestamp().max(0) as u64))
}

/// Deletes all but the newest `keep` snapshot folders in `backups_root` and
/// returns the names that survived, oldest first.
///
/// One answer for every kind of snapshot (a tool's files, a database copy),
/// because "how much history does a tool keep" is one question. Only folders
/// whose names pass `valid_bucket_name` are counted or touched.
pub fn prune_buckets(backups_root: &Path, keep: usize) -> Vec<String> {
    let mut existing: Vec<String> = fs::read_dir(backups_root)
        .into_iter()
        .flatten()
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_dir())
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|name| valid_bucket_name(name))
        .collect();
    existing.sort(); // the format sorts correctly as plain strings
    if existing.len() > keep {
        let cut = existing.len() - keep;
        for old in &existing[..cut] {
            let _ = fs::remove_dir_all(backups_root.join(old));
        }
        existing.drain(..cut);
    }
    existing
}

/// Copies the current contents of `files` into this hour's folder under
/// `backups_root`, as `<filename>.bak`, then prunes to `KEEP_COUNT` folders.
///
/// Returns the folders that survived the prune, oldest first, or `None` when
/// nothing was captured (no file existed yet, or the folder couldn't be made).
///
/// BEST EFFORT, ALWAYS. A snapshot that can't be taken must never stop the
/// save it rides along with; the alternative is an app that refuses edits
/// because its backup folder is read-only. So nothing here returns an error.
///
/// Each file is stored under its BASENAME, so one folder is flat whatever
/// sub-folder the files live in; `read_snapshot` looks them up the same way.
pub fn snapshot_files(backups_root: &Path, files: &[PathBuf]) -> Option<Vec<String>> {
    // Only files that exist: on the very first write there's nothing to keep.
    let present: Vec<(&PathBuf, Vec<u8>)> = files
        .iter()
        .filter_map(|p| fs::read(p).ok().map(|bytes| (p, bytes)))
        .collect();
    if present.is_empty() {
        return None;
    }

    let dir = backups_root.join(current_bucket()?);
    fs::create_dir_all(&dir).ok()?;
    for (path, bytes) in &present {
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        // Overwrites on purpose: every write in this hour refreshes the folder
        // to the latest state from before that write.
        let _ = fs::write(dir.join(format!("{name}.bak")), bytes);
    }

    // Cheap enough (a listing of about thirty folders) to do on every write
    // rather than tracking whether this one started a new folder.
    Some(prune_buckets(backups_root, KEEP_COUNT))
}

/// One captured file in a snapshot folder.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotFile {
    /// The `.bak` filename inside the folder.
    pub file: String,
    /// Which of the tool's files this is ("data", "settings"), as the app
    /// named it, so the front end can label it and ask for it back.
    pub kind: String,
    pub bytes: u64,
}

/// One snapshot folder and what it holds of this tool's files.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    /// The folder's name, the house timestamp.
    pub name: String,
    pub files: Vec<SnapshotFile>,
}

/// Every snapshot folder holding at least one of `owned`, newest first.
///
/// `owned` is the tool's files as (basename, kind) pairs, taken from the app's
/// own table of tool files, so the list can never offer a file the tool
/// doesn't own. A missing folder is a new install: an empty list, not an error.
pub fn list_snapshots(backups_root: &Path, owned: &[(&str, &str)]) -> Vec<Snapshot> {
    if owned.is_empty() {
        return vec![];
    }
    let Ok(entries) = fs::read_dir(backups_root) else {
        return vec![];
    };
    let mut out: Vec<Snapshot> = entries
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_dir())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            if !valid_bucket_name(&name) {
                return None;
            }
            let files: Vec<SnapshotFile> = owned
                .iter()
                .filter_map(|(base, kind)| {
                    let file = format!("{base}.bak");
                    fs::metadata(e.path().join(&file)).ok().map(|meta| SnapshotFile {
                        file,
                        kind: kind.to_string(),
                        bytes: meta.len(),
                    })
                })
                .collect();
            (!files.is_empty()).then_some(Snapshot { name, files })
        })
        .collect();
    // A reversed string sort is a true newest-first, with no date parsing.
    out.sort_by(|a, b| b.name.cmp(&a.name));
    out
}

/// One captured file's text, WITHOUT writing anything (see the module notes on
/// why a restore is an ordinary save). `basename` comes from the app's table,
/// never from the front end; `name` is checked here.
pub fn read_snapshot(backups_root: &Path, name: &str, basename: &str) -> Result<String, String> {
    if !valid_bucket_name(name) {
        return Err("That snapshot name is not one of ours.".to_string());
    }
    if basename.is_empty() || basename.contains(['/', '\\']) || basename.contains("..") {
        return Err("That file is not one a snapshot holds.".to_string());
    }
    let path = backups_root.join(name).join(format!("{basename}.bak"));
    fs::read_to_string(&path).map_err(|e| format!("Could not read that snapshot: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::ScratchDir;

    #[test]
    fn a_snapshot_captures_the_files_that_exist_into_this_hours_folder() {
        let dir = ScratchDir::new("snap-capture");
        let data = dir.join("tool/data.json");
        fs::create_dir_all(data.parent().unwrap()).unwrap();
        fs::write(&data, b"old").unwrap();
        let missing = dir.join("tool/settings.json");
        let backups = dir.join("tool/backups");

        let kept = snapshot_files(&backups, &[data.clone(), missing]).expect("nothing captured");
        let bucket = current_bucket().unwrap();
        assert_eq!(kept, vec![bucket.clone()]);
        assert_eq!(fs::read(backups.join(&bucket).join("data.json.bak")).unwrap(), b"old");
        assert!(!backups.join(&bucket).join("settings.json.bak").exists(), "a missing file was captured");

        // A second write in the same hour refreshes the same folder.
        fs::write(&data, b"newer").unwrap();
        snapshot_files(&backups, &[data]).unwrap();
        assert_eq!(fs::read(backups.join(&bucket).join("data.json.bak")).unwrap(), b"newer");
        assert_eq!(fs::read_dir(&backups).unwrap().count(), 1, "a second folder was made in one hour");
    }

    #[test]
    fn nothing_is_captured_before_the_first_file_exists() {
        let dir = ScratchDir::new("snap-none");
        let backups = dir.join("backups");
        assert!(snapshot_files(&backups, &[dir.join("absent.json")]).is_none());
        assert!(!backups.exists(), "an empty snapshot folder was left behind");
    }

    #[test]
    fn pruning_keeps_the_newest_and_ignores_folders_that_are_not_ours() {
        let dir = ScratchDir::new("snap-prune");
        for name in ["2026-09-01_10-00-00", "2026-09-03_10-00-00", "2026-09-02_10-00-00", "not a bucket"] {
            fs::create_dir_all(dir.join(name)).unwrap();
        }
        let kept = prune_buckets(&dir, 2);
        assert_eq!(kept, vec!["2026-09-02_10-00-00", "2026-09-03_10-00-00"]);
        assert!(!dir.join("2026-09-01_10-00-00").exists());
        assert!(dir.join("not a bucket").exists(), "pruning touched a folder that isn't a snapshot");
    }

    #[test]
    fn the_list_is_newest_first_and_holds_only_the_tools_own_files() {
        let dir = ScratchDir::new("snap-list");
        let older = dir.join("2026-09-01_10-00-00");
        let newer = dir.join("2026-09-02_10-00-00");
        let other = dir.join("2026-09-03_10-00-00");
        for d in [&older, &newer, &other] {
            fs::create_dir_all(d).unwrap();
        }
        fs::write(older.join("data.json.bak"), b"12345").unwrap();
        fs::write(newer.join("data.json.bak"), b"1").unwrap();
        fs::write(newer.join("settings.json.bak"), b"12").unwrap();
        fs::write(other.join("someone-elses.json.bak"), b"x").unwrap();

        let list = list_snapshots(&dir, &[("data.json", "data"), ("settings.json", "settings")]);
        let names: Vec<&str> = list.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(names, vec!["2026-09-02_10-00-00", "2026-09-01_10-00-00"]);
        assert_eq!(list[0].files.len(), 2);
        assert_eq!(list[1].files, vec![SnapshotFile { file: "data.json.bak".into(), kind: "data".into(), bytes: 5 }]);

        assert!(list_snapshots(&dir.join("absent"), &[("data.json", "data")]).is_empty());
    }

    #[test]
    fn reading_back_refuses_names_that_could_leave_the_folder() {
        let dir = ScratchDir::new("snap-read");
        fs::create_dir_all(dir.join("2026-09-01_10-00-00")).unwrap();
        fs::write(dir.join("2026-09-01_10-00-00/data.json.bak"), b"{\"a\":1}").unwrap();

        assert_eq!(read_snapshot(&dir, "2026-09-01_10-00-00", "data.json").unwrap(), "{\"a\":1}");
        assert!(read_snapshot(&dir, "../..", "data.json").is_err());
        assert!(read_snapshot(&dir, "2026-09-01_10-00-00", "../data.json").is_err());
        assert!(read_snapshot(&dir, "2026-09-01_10-00-00", "sub\\data.json").is_err());
    }

    #[test]
    fn a_folder_name_reads_back_as_the_moment_it_names() {
        let at = bucket_time("2026-09-01_14-00-00").unwrap();
        let back: chrono::DateTime<Local> = at.into();
        assert_eq!(back.format(FOLDER_FORMAT).to_string(), "2026-09-01_14-00-00");
        assert!(bucket_time("not a time").is_none());
    }
}
