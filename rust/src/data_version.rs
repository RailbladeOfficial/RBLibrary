//! The data folder's version stamp: one small file recording the shape the app
//! last wrote its data folder in, read once at startup.
//!
//! Moved from Swiss RB Knife (plan step 4.12). Path-based like the rest of the
//! crate; see docs/data.md for how an app wires it into its startup.
//!
//! WHAT IT BUYS. Not migrations: those run already and are keyed on what they
//! find. It buys the ability to say NO. A folder written by a newer version is
//! one this build can't be trusted to write to. Without a stamp there is
//! nothing to notice that with, and what happens instead is a parse that half
//! works, defaults where fields weren't understood, and a save that puts those
//! defaults on disk. With one, the app freezes every write for the session
//! (`files::set_data_frozen`) and says why.
//!
//! ONE NUMBER FOR THE FOLDER, not the app version. The app version changes every
//! release; the schema number changes only when the folder's SHAPE does (a file
//! moves, a field changes meaning or form), so most upgrades have nothing to
//! say. The app version is written beside it for a person reading the file.
//!
//! THE ORDER AT STARTUP MATTERS, and is the app's job:
//!   1. `judge_folder`, before anything touches the folder, migrations included.
//!   2. If the verdict `accepts()`, run the migrations, then `stamp_folder`.
//!      If not, `files::set_data_frozen(true)` and don't stamp: stamping a
//!      newer folder would erase the one piece of evidence saying so.

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::files;

/// Where the stamp lives in the data folder, unless an app chooses otherwise.
pub const STAMP_FILE: &str = "app/data-version.json";

#[derive(Serialize, Deserialize)]
struct Stamp {
    /// The only field that is READ. The others are for a person with the file
    /// open.
    schema: u32,
    app: String,
    written_at: String,
}

/// What the stamp says, as the front end needs to hear it.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct DataFolderStatus {
    /// "fresh" (no stamp yet), "ok", "newer", or "unreadable".
    pub state: String,
    /// The schema number found, when there was one.
    pub found: Option<u32>,
    /// The schema number this build reads and writes.
    pub supported: u32,
}

impl DataFolderStatus {
    /// Whether this build may write to the folder: "fresh" or "ok".
    pub fn accepts(&self) -> bool {
        self.state == "fresh" || self.state == "ok"
    }
}

/// The decision, with the file taken out of it: `None` is a folder with no
/// stamp.
///
///   no stamp          "fresh": a first run, or a folder from before stamps.
///                     Either way one this build wrote or can write.
///   won't parse       "unreadable": the one file whose only job is to be
///                     readable can't be read, which is a reason to stop
///                     rather than assume the best.
///   schema > ours     "newer"
///   schema <= ours    "ok": this build reads every shape up to its own.
pub fn judge_stamp(text: Option<&str>, supported: u32) -> DataFolderStatus {
    let Some(text) = text else {
        return DataFolderStatus { state: "fresh".into(), found: None, supported };
    };
    let Ok(stamp) = serde_json::from_str::<Stamp>(text) else {
        return DataFolderStatus { state: "unreadable".into(), found: None, supported };
    };
    let state = if stamp.schema > supported { "newer" } else { "ok" };
    DataFolderStatus { state: state.into(), found: Some(stamp.schema), supported }
}

/// Reads the stamp at `root/stamp_file` and decides. Reads only: a folder this
/// build must not touch isn't touched by the check that decides so.
pub fn judge_folder(root: &Path, stamp_file: &str, supported: u32) -> DataFolderStatus {
    let text = fs::read_to_string(root.join(stamp_file)).ok();
    judge_stamp(text.as_deref(), supported)
}

/// Records that this build wrote this folder. Call only once the verdict has
/// ACCEPTED the folder, and after the migrations.
///
/// Best effort: an unstamped folder reads as "fresh" next launch, which is
/// today's answer anyway, so a failure costs nothing but next time's warning.
pub fn stamp_folder(root: &Path, stamp_file: &str, schema: u32, app_version: &str, written_at: &str) {
    let stamp = Stamp { schema, app: app_version.to_string(), written_at: written_at.to_string() };
    if let Ok(text) = serde_json::to_string_pretty(&stamp) {
        let _ = files::atomic_write(&files::data_path(root, stamp_file), text.as_bytes());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::ScratchDir;

    #[test]
    fn the_four_answers() {
        assert_eq!(judge_stamp(None, 2).state, "fresh");
        assert_eq!(judge_stamp(Some("not json"), 2).state, "unreadable");
        let ok = judge_stamp(Some(r#"{"schema":1,"app":"1.0.0","written_at":"x"}"#), 2);
        assert_eq!((ok.state.as_str(), ok.found), ("ok", Some(1)));
        let same = judge_stamp(Some(r#"{"schema":2,"app":"1.0.0","written_at":"x"}"#), 2);
        assert_eq!(same.state, "ok");
        let newer = judge_stamp(Some(r#"{"schema":3,"app":"2.0.0","written_at":"x"}"#), 2);
        assert_eq!((newer.state.as_str(), newer.found, newer.supported), ("newer", Some(3), 2));
        assert!(!newer.accepts());
        assert!(ok.accepts() && judge_stamp(None, 2).accepts());
        assert!(!judge_stamp(Some("{}"), 2).accepts(), "a stamp with no schema was accepted");
    }

    #[test]
    fn a_stamped_folder_reads_back_as_ok_and_a_newer_build_s_folder_does_not() {
        let _g = crate::test_support::hold_freeze();
        let dir = ScratchDir::new("stamp");
        assert_eq!(judge_folder(&dir, STAMP_FILE, 2).state, "fresh");
        stamp_folder(&dir, STAMP_FILE, 2, "1.0.0", "2026-12-18T12:00:00-05:00");
        assert!(dir.join(STAMP_FILE).is_file(), "the stamp was not written");
        assert_eq!(judge_folder(&dir, STAMP_FILE, 2).state, "ok");
        assert_eq!(judge_folder(&dir, STAMP_FILE, 1).state, "newer");
    }
}
