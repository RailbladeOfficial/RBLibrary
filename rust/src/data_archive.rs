//! Whole-folder export and import: one zip of the app's entire data folder,
//! and one safe way to put it back. Behind the "data-archive" feature.
//!
//! Moved from Swiss RB Knife (plan step 4.12). Nothing here knows about Tauri:
//! the app opens the file dialogs and restarts itself, and hands this the
//! paths. See docs/data.md.
//!
//! A ZIP OF THE FOLDER MAKES NO PROMISE IT CAN'T KEEP. It is the folder: every
//! tool, setting, snapshot and attachment, byte for byte, so an encrypted file
//! stays encrypted inside it. It opens in File Explorer, so a person can check
//! what they have rather than trust it. Plain zip, deflate only, on purpose:
//! a backup that needs this app to read it has lost the point of being a zip.
//!
//! AN IMPORT IS TWO PHASES, with a restart between them, because it replaces
//! files the running app holds open (a database, settings.json) and every
//! screen would be left holding state that no longer matches the disk.
//!
//!   1. `stage_import`, now: check the archive, unpack it into a staging folder
//!      BESIDE the data folder, touch nothing live.
//!   2. `take_pending_import`, first thing on the next launch, before anything
//!      has opened a file: swap the staged folder in.
//!
//! UNPACKING IS NOT AGREEING. The archive is unpacked before the person is
//! asked anything, so a bad one is refused while their folder is untouched.
//! So the swap keys off a marker that only `arm` writes (called from the
//! confirmation's Yes, or Restart Now), not off the staging folder existing.
//! Saying no to "replace all of your data" must not arm a replacement.
//!
//! NOTHING IS DELETED. The swap RENAMES the current folder aside, so an import
//! someone regrets is undone by hand. The three most recent are kept.
//!
//! AN APP CHOOSES ITS OWN NAMES (`ArchiveNames`), and keeps them forever: an
//! archive is checked by its manifest's name and app tag, so changing either
//! makes every earlier export unreadable.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::snapshots::file_timestamp;

/// Refused above this, uncompressed: the cap that stops a hand-made zip
/// claiming to be an export from filling the disk. A data folder that has
/// really grown past it is worth looking at by hand.
pub const MAX_TOTAL_BYTES: u64 = 8 * 1024 * 1024 * 1024;

/// Refused above this, per entry, for the same reason.
pub const MAX_ENTRY_BYTES: u64 = 2 * 1024 * 1024 * 1024;

/// How many folders an import set aside are kept: enough to undo the import
/// just done and the one before, without a folder of attachments piling up.
pub const KEEP_REPLACED: usize = 3;

/// How many times the swap tries a folder rename, 200 ms apart (five seconds).
const RENAME_ATTEMPTS: u32 = 25;

/* -----------------------------------------------------------------------------
   THE APP'S NAMES
----------------------------------------------------------------------------- */

/// Everything an app names in its archives and the folders beside its data.
#[derive(Debug, Clone)]
pub struct ArchiveNames {
    /// Written into every archive and required on the way back in, so another
    /// app's zip (or another of our apps') is refused. "swiss-rb-knife".
    pub app_tag: String,
    /// The app's name in sentences a person reads. "Swiss RB Knife".
    pub app_name: String,
    /// The manifest entry's name. "srbk-export.json".
    pub manifest: String,
    /// Suffix of the staging folder, beside the data folder and named after
    /// it, so in Roaming it's obvious whose it is. ".srbk-incoming".
    pub incoming_suffix: String,
    /// The file inside the staging folder that says the person agreed.
    /// "srbk-apply-me".
    pub ready_marker: String,
    /// Suffix of a folder an import set aside, before its timestamp.
    /// ".srbk-replaced-".
    pub replaced_suffix: String,
    /// Where the Data tab is, for the sentence after a failed swap.
    /// "App Settings > Data".
    pub data_tab_place: String,
}

impl ArchiveNames {
    /// The usual set: `short` becomes the manifest, staging, marker and
    /// set-aside names. `for_app("swiss-rb-knife", "srbk", "Swiss RB Knife")`
    /// gives exactly the names Swiss RB Knife has always used.
    pub fn for_app(app_tag: &str, short: &str, app_name: &str) -> Self {
        ArchiveNames {
            app_tag: app_tag.to_string(),
            app_name: app_name.to_string(),
            manifest: format!("{short}-export.json"),
            incoming_suffix: format!(".{short}-incoming"),
            ready_marker: format!("{short}-apply-me"),
            replaced_suffix: format!(".{short}-replaced-"),
            data_tab_place: "App Settings > Data".to_string(),
        }
    }

    /// The file name an export dialog suggests: "<app_tag>-data-<timestamp>.zip".
    pub fn suggested_file_name(&self) -> String {
        format!("{}-data-{}.zip", self.app_tag, file_timestamp())
    }

    /// `<data folder><incoming_suffix>`, beside the data folder. A SIBLING,
    /// because the swap renames the data folder and a child would go with it.
    pub fn incoming_dir(&self, root: &Path) -> PathBuf {
        sibling(root, &self.incoming_suffix)
    }
}

/* -----------------------------------------------------------------------------
   THE MANIFEST
----------------------------------------------------------------------------- */

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    /// Checked on import. Anything else is not one of ours.
    app: String,
    /// The app version that wrote it, for a person reading the file.
    app_version: String,
    /// The data folder's shape, checked like the folder's own stamp: an
    /// archive from a build that arranges things differently is refused.
    schema: u32,
    exported_at: String,
    /// So the import can say what it's about to put back before it does.
    file_count: u64,
    total_bytes: u64,
}

/* -----------------------------------------------------------------------------
   WHAT THE DATA TAB SHOWS
----------------------------------------------------------------------------- */

/// The folder as it stands, so the screen can say what an export would hold
/// before anyone presses anything.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DataSummary {
    pub file_count: u64,
    pub total_bytes: u64,
    /// Shown so the person can go and look for themselves.
    pub path: String,
}

pub fn summary(root: &Path) -> Result<DataSummary, String> {
    let mut files = Vec::new();
    collect_files(root, root, &mut files)?;
    Ok(DataSummary {
        file_count: files.len() as u64,
        total_bytes: files.iter().map(|(_, size)| size).sum(),
        path: root.to_string_lossy().to_string(),
    })
}

/// Every file under `dir`, as (path relative to `root`, size in bytes).
///
/// Follows no symlinks and descends no reparse point: a junction pointing
/// elsewhere on the disk would otherwise put that elsewhere in the person's
/// backup, and could put it in a loop.
fn collect_files(root: &Path, dir: &Path, out: &mut Vec<(PathBuf, u64)>) -> Result<(), String> {
    // A folder that isn't there yet is a tool that has never been used.
    let Ok(entries) = fs::read_dir(dir) else {
        return Ok(());
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            collect_files(root, &path, out)?;
        } else if meta.is_file() {
            let rel = path
                .strip_prefix(root)
                .map_err(|_| "a file resolved outside the data folder".to_string())?;
            out.push((rel.to_path_buf(), meta.len()));
        }
    }
    Ok(())
}

/* -----------------------------------------------------------------------------
   EXPORT
----------------------------------------------------------------------------- */

/// Zips the whole of `root` into `dest`.
///
/// The app must take `dest` from a save dialog it opened ITSELF, never from
/// the front end: an app that runs elevated and writes wherever it's told is
/// a write-anywhere command. Run this off the main thread (`#[tauri::command
/// (async)]`); a folder with attachments takes a while.
///
/// Written to a temp name beside `dest` and renamed at the end, so an export
/// stopped half way never leaves a file that looks like a complete backup.
pub fn export_to(
    root: &Path,
    dest: &Path,
    names: &ArchiveNames,
    app_version: &str,
    schema: u32,
) -> Result<(), String> {
    let mut files = Vec::new();
    collect_files(root, root, &mut files)?;

    // Per process, so two exports at once can't land on each other's temp file.
    let staging = dest.with_extension(format!("tmp-{}", std::process::id()));
    write_archive(root, &files, &staging, names, app_version, schema).inspect_err(|_| {
        let _ = fs::remove_file(&staging);
    })?;
    if dest.exists() {
        fs::remove_file(dest).map_err(|e| format!("could not replace that file: {e}"))?;
    }
    fs::rename(&staging, dest).map_err(|e| {
        let _ = fs::remove_file(&staging);
        format!("could not finish writing the archive: {e}")
    })
}

fn write_archive(
    root: &Path,
    files: &[(PathBuf, u64)],
    dest: &Path,
    names: &ArchiveNames,
    app_version: &str,
    schema: u32,
) -> Result<(), String> {
    let file = File::create(dest).map_err(|e| format!("could not create the archive: {e}"))?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let manifest = Manifest {
        app: names.app_tag.clone(),
        app_version: app_version.to_string(),
        schema,
        exported_at: chrono::Local::now().to_rfc3339(),
        file_count: files.len() as u64,
        total_bytes: files.iter().map(|(_, size)| size).sum(),
    };
    let manifest_json = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("could not describe the export: {e}"))?;
    zip.start_file(names.manifest.as_str(), options)
        .map_err(|e| format!("could not start the archive: {e}"))?;
    zip.write_all(manifest_json.as_bytes())
        .map_err(|e| format!("could not write the archive: {e}"))?;

    let mut buffer = vec![0u8; 64 * 1024];
    for (rel, _) in files {
        // Zip entries are forward-slashed by spec. A Windows path written as
        // it is makes "folders" that are one long filename everywhere else.
        let name = rel
            .components()
            .filter_map(|c| match c {
                Component::Normal(part) => Some(part.to_string_lossy().to_string()),
                _ => None,
            })
            .collect::<Vec<_>>()
            .join("/");
        if name.is_empty() {
            continue;
        }
        zip.start_file(&name, options)
            .map_err(|e| format!("could not add {name}: {e}"))?;

        // A file gone since the walk is SKIPPED, not fatal. The folder is live
        // while this runs, and losing a backup because a disposable file moved
        // would be the wrong trade.
        let Ok(mut source) = File::open(root.join(rel)) else {
            continue;
        };
        loop {
            let read = source
                .read(&mut buffer)
                .map_err(|e| format!("could not read {name}: {e}"))?;
            if read == 0 {
                break;
            }
            zip.write_all(&buffer[..read])
                .map_err(|e| format!("could not write {name}: {e}"))?;
        }
    }

    zip.finish().map_err(|e| format!("could not finish the archive: {e}"))?;
    Ok(())
}

/* -----------------------------------------------------------------------------
   IMPORT, PHASE ONE: CHECK, UNPACK AND STAGE
----------------------------------------------------------------------------- */

/// What an import has staged, so the front end can say what's about to happen
/// before it asks.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StagedImport {
    pub file_count: u64,
    pub total_bytes: u64,
    pub exported_at: String,
    pub app_version: String,
}

/// Checks the archive at `source` and unpacks it beside `root`. Nothing in
/// `root` is touched. `source` comes from an open dialog the app opened.
///
/// NOT GUARDED BY THE FREEZE, on purpose. A frozen folder is one written by a
/// newer build, and restoring an older export is exactly how somebody gets out
/// of that; refusing here would make the freeze a trap. The write goes to the
/// sibling staging folder either way.
pub fn stage_import(
    root: &Path,
    source: &Path,
    names: &ArchiveNames,
    supported_schema: u32,
) -> Result<StagedImport, String> {
    let file = File::open(source).map_err(|e| format!("could not open that file: {e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|_| "that file is not a zip archive".to_string())?;

    // The manifest first, before a single byte is unpacked.
    let manifest = read_manifest(&mut archive, names)?;
    if manifest.app != names.app_tag {
        return Err("that archive was not exported by this app".to_string());
    }
    if manifest.schema > supported_schema {
        return Err(format!(
            "that archive came from a newer version of the app (it holds shape {}, this build understands {})",
            manifest.schema, supported_schema
        ));
    }

    let staging = names.incoming_dir(root);
    // A staging folder left by an import never finished is replaced, not
    // merged into: two halves of two backups is not a state worth reaching.
    if staging.exists() {
        fs::remove_dir_all(&staging)
            .map_err(|e| format!("could not clear the previous staged import: {e}"))?;
    }
    fs::create_dir_all(&staging).map_err(|e| format!("could not stage the import: {e}"))?;

    match unpack(&mut archive, &staging, names) {
        Ok((file_count, total_bytes)) => Ok(StagedImport {
            file_count,
            total_bytes,
            exported_at: manifest.exported_at,
            app_version: manifest.app_version,
        }),
        Err(message) => {
            // Nothing half-staged is left for the next launch to find.
            let _ = fs::remove_dir_all(&staging);
            Err(message)
        }
    }
}

fn read_manifest<R: Read + std::io::Seek>(
    archive: &mut ZipArchive<R>,
    names: &ArchiveNames,
) -> Result<Manifest, String> {
    let mut entry = archive
        .by_name(&names.manifest)
        .map_err(|_| "that archive was not exported by this app".to_string())?;
    let mut text = String::new();
    entry
        .read_to_string(&mut text)
        .map_err(|_| "that archive's manifest could not be read".to_string())?;
    serde_json::from_str(&text).map_err(|_| "that archive's manifest is not readable".to_string())
}

/// Unpacks every entry but the manifest into `into`, returning (files, bytes).
fn unpack<R: Read + std::io::Seek>(
    archive: &mut ZipArchive<R>,
    into: &Path,
    names: &ArchiveNames,
) -> Result<(u64, u64), String> {
    let mut files = 0u64;
    let mut bytes = 0u64;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| format!("could not read the archive: {e}"))?;
        if entry.is_dir() {
            continue;
        }

        // ZIP SLIP. An entry name is data, and a hand-made archive can name
        // "../../Windows/System32/...". `enclosed_name` refuses anything that
        // would escape; checked again below against the staging folder,
        // because an elevated app needs more than one guard for that.
        let Some(rel) = entry.enclosed_name() else {
            return Err("that archive contains a file path that points outside it".to_string());
        };
        if rel.to_string_lossy() == names.manifest {
            continue;
        }
        // AN ARCHIVE MAY NOT ARM ITSELF. The marker lives in the staging
        // folder, which is where every entry lands; an archive carrying one
        // would make the swap run without anyone agreeing. Nothing we export
        // can hold it, so one that does was made by hand. Checked by the last
        // path COMPONENT, because zip hands the name back with the platform's
        // separator.
        if rel.file_name().is_some_and(|f| f.to_string_lossy() == names.ready_marker) {
            return Err("that archive contains a file it is not allowed to carry".to_string());
        }

        let size = entry.size();
        if size > MAX_ENTRY_BYTES {
            return Err("that archive contains a file too large to be one of ours".to_string());
        }
        bytes += size;
        if bytes > MAX_TOTAL_BYTES {
            return Err("that archive is too large to unpack safely".to_string());
        }

        let dest = into.join(&rel);
        if !dest.starts_with(into) {
            return Err("that archive contains a file path that points outside it".to_string());
        }
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("could not create {}: {e}", parent.display()))?;
        }
        let mut out = File::create(&dest).map_err(|e| format!("could not write {}: {e}", rel.display()))?;
        std::io::copy(&mut entry, &mut out).map_err(|e| format!("could not write {}: {e}", rel.display()))?;
        files += 1;
    }

    // An empty archive would swap an empty folder in over everything, which is
    // the worst possible success.
    if files == 0 {
        return Err("that archive holds no files".to_string());
    }
    Ok((files, bytes))
}

/// Throws a staged import away, for someone who changed their mind.
pub fn cancel_staged(root: &Path, names: &ArchiveNames) -> Result<(), String> {
    let staging = names.incoming_dir(root);
    if staging.exists() {
        fs::remove_dir_all(&staging).map_err(|e| format!("could not clear the staged import: {e}"))?;
    }
    Ok(())
}

/// Whether an import is unpacked and waiting. Read every time the Data tab
/// opens, so an app closed without restarting still says so.
pub fn staged_waiting(root: &Path, names: &ArchiveNames) -> bool {
    names.incoming_dir(root).is_dir()
}

/// Arms the staged import: the person has said yes. The app restarts straight
/// after (in a dev build, closes: `tauri dev` can't follow a relaunch).
///
/// Refuses when nothing is staged, so a stray call can't bounce the app.
pub fn arm(root: &Path, names: &ArchiveNames) -> Result<(), String> {
    let staging = names.incoming_dir(root);
    if !staging.is_dir() {
        return Err("there is no staged import to apply".to_string());
    }
    fs::write(staging.join(&names.ready_marker), b"apply").map_err(|e| format!("could not arm the import: {e}"))
}

/* -----------------------------------------------------------------------------
   IMPORT, PHASE TWO: THE SWAP
----------------------------------------------------------------------------- */

/// What happened to an armed import at launch, for the front end to say once.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    /// "applied" or "failed".
    pub state: &'static str,
    /// Where the replaced folder was put, when there was one to keep.
    pub replaced: Option<String>,
    /// Why it didn't apply, in words, for "failed".
    pub message: String,
}

/// Holds the result from startup until the front end takes it, so it's said
/// once a launch rather than on every reload of the page. Put it in the app's
/// managed state.
#[derive(Default)]
pub struct PendingImportResult(std::sync::Mutex<Option<ImportResult>>);

impl PendingImportResult {
    pub fn new(result: Option<ImportResult>) -> Self {
        PendingImportResult(std::sync::Mutex::new(result))
    }
    pub fn take(&self) -> Option<ImportResult> {
        self.0.lock().ok().and_then(|mut slot| slot.take())
    }
}

/// Applies an armed import, if there is one. Call it FIRST at startup: before
/// the folder is judged, before migrations, before anything opens a file.
///
/// `None` when nothing was armed. An unpacked import that wasn't armed is left
/// exactly where it is: the Data tab shows it and offers both ways out.
///
/// EVERY FAILURE LEAVES THE LIVE FOLDER ALONE. Rename the live folder aside,
/// then rename staging into place; if the second fails, the first is undone.
/// There is no moment in which both are gone. And a failure is SAID, in the
/// result, not logged where no one will see it.
pub fn take_pending_import(root: &Path, names: &ArchiveNames) -> Option<ImportResult> {
    let staging = names.incoming_dir(root);
    if !staging.is_dir() {
        return None;
    }
    let marker = staging.join(&names.ready_marker);
    if !marker.is_file() {
        return None;
    }
    // Removed BEFORE the swap, so it never lands in the live folder, and a
    // failed import is disarmed rather than stalling every launch. Restart Now
    // arms it again.
    let _ = fs::remove_file(&marker);

    let parent = root.parent()?.to_path_buf();
    let replaced = sibling(root, &format!("{}{}", names.replaced_suffix, file_timestamp()));

    // Only a folder with something in it is worth setting aside; otherwise a
    // first run would leave an empty "replaced" folder that looks like a backup.
    let had_data = fs::read_dir(root).map(|mut d| d.next().is_some()).unwrap_or(false);
    if had_data {
        if let Err(err) = rename_patiently(root, &replaced) {
            return Some(swap_failed(&err, names));
        }
    } else {
        let _ = fs::remove_dir_all(root);
    }

    if let Err(err) = rename_patiently(&staging, root) {
        if had_data && rename_patiently(&replaced, root).is_err() {
            return Some(ImportResult {
                state: "failed",
                replaced: Some(replaced.to_string_lossy().to_string()),
                message: format!(
                    "The import could not be moved into place ({err}), and your previous data \
                     folder could not be moved back either. Nothing is lost: it is at {}. Close \
                     {} and rename that folder back to {} by hand.",
                    replaced.display(),
                    names.app_name,
                    root.display()
                ),
            });
        }
        return Some(swap_failed(&err, names));
    }

    prune_replaced(&parent, root, names);
    Some(ImportResult {
        state: "applied",
        replaced: had_data.then(|| replaced.to_string_lossy().to_string()),
        message: String::new(),
    })
}

/// fs::rename, retried for a few seconds. The new process can reach the swap
/// while the old one is still letting go of its files, and Windows won't
/// rename a folder while anything inside it is open.
fn rename_patiently(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut attempt = 1;
    loop {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(_) if attempt < RENAME_ATTEMPTS => {
                attempt += 1;
                std::thread::sleep(std::time::Duration::from_millis(200));
            }
            Err(err) => return Err(err),
        }
    }
}

fn swap_failed(err: &std::io::Error, names: &ArchiveNames) -> ImportResult {
    ImportResult {
        state: "failed",
        replaced: None,
        message: format!(
            "Your data was not changed. Windows would not let {} move its data folder ({err}), \
             which means something still has a file in it open: most often a File Explorer \
             window showing that folder, or a program that watches it. The import is still \
             unpacked. Close whatever that is, then open {} and press Restart Now to try \
             again, or Discard it.",
            names.app_name, names.data_tab_place
        ),
    }
}

/// A path beside `root`, named after it plus `suffix`. Never a path INSIDE
/// root: the swap renames root, and anything inside would go with it.
fn sibling(root: &Path, suffix: &str) -> PathBuf {
    let parent = root.parent().unwrap_or_else(|| Path::new("."));
    let name = root.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    parent.join(format!("{name}{suffix}"))
}

/// Keeps the newest KEEP_REPLACED set-aside folders OF THIS DATA FOLDER: a dev
/// build's and a release build's can share a parent, and must not prune each
/// other. Sorted by name, which the house timestamp makes chronological.
fn prune_replaced(parent: &Path, root: &Path, names: &ArchiveNames) {
    let prefix = format!(
        "{}{}",
        root.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
        names.replaced_suffix
    );
    let mut existing: Vec<String> = fs::read_dir(parent)
        .into_iter()
        .flatten()
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_dir())
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|name| name.starts_with(&prefix))
        .collect();
    existing.sort();
    if existing.len() > KEEP_REPLACED {
        for old in &existing[..existing.len() - KEEP_REPLACED] {
            let _ = fs::remove_dir_all(parent.join(old));
        }
    }
}

/* =============================================================================
   TESTS
============================================================================= */

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::ScratchDir;
    use std::io::Cursor;

    fn srbk() -> ArchiveNames {
        ArchiveNames::for_app("swiss-rb-knife", "srbk", "Swiss RB Knife")
    }

    fn zip_of(entries: &[(&str, &[u8])]) -> Cursor<Vec<u8>> {
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut zip = ZipWriter::new(&mut buffer);
            let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
            for (name, bytes) in entries {
                zip.start_file(*name, options).unwrap();
                zip.write_all(bytes).unwrap();
            }
            zip.finish().unwrap();
        }
        buffer.set_position(0);
        buffer
    }

    #[test]
    fn swiss_rb_knifes_names_are_the_ones_it_has_always_used() {
        // Every export it has ever made is checked against these. Changing one
        // makes all of them unreadable.
        let n = srbk();
        assert_eq!(n.manifest, "srbk-export.json");
        assert_eq!(n.incoming_suffix, ".srbk-incoming");
        assert_eq!(n.ready_marker, "srbk-apply-me");
        assert_eq!(n.replaced_suffix, ".srbk-replaced-");
        assert!(n.suggested_file_name().starts_with("swiss-rb-knife-data-"));
    }

    /* AN EXPORT MADE BEFORE A ZIP LIBRARY UPGRADE HAS TO IMPORT AFTER IT. The
       fixture was written by Swiss RB Knife on zip 2, the version every export
       up to its 0.9.0 came from. Never regenerate it. */
    #[test]
    fn an_export_written_by_zip_2_still_imports() {
        let bytes = include_bytes!("../test-fixtures/export-made-by-zip-2.zip");
        let mut archive = ZipArchive::new(Cursor::new(&bytes[..])).unwrap();
        let manifest = read_manifest(&mut archive, &srbk()).unwrap();
        assert_eq!(manifest.app, "swiss-rb-knife");
        assert_eq!(manifest.file_count, 3);

        let dest = ScratchDir::new("zip2-dest");
        let (count, _) = unpack(&mut archive, &dest, &srbk()).unwrap();
        assert_eq!(count, 3);
        assert_eq!(fs::read(dest.join("settings.json")).unwrap(), br#"{"a":1}"#);
        let every_byte: Vec<u8> = (0..=255u8).collect();
        assert_eq!(fs::read(dest.join("budget/budget-data.enc")).unwrap(), every_byte);
        let big = fs::read(dest.join("kanban/backups/2026-09-06_10-00-00/board.json.bak")).unwrap();
        assert_eq!(big.len(), 120_000, "a large compressed file came back the wrong size");
        assert!(!dest.join("srbk-export.json").exists());
    }

    /// A real data folder beside its parent, exported, staged, armed and
    /// swapped in, the way a person does it.
    #[test]
    fn a_whole_export_and_import_round_trip() {
        let scratch = ScratchDir::new("round");
        let names = srbk();
        let root = scratch.join("swiss-rb-knife");
        fs::create_dir_all(root.join("budget")).unwrap();
        fs::create_dir_all(root.join("kanban/backups/2026-09-06_10-00-00")).unwrap();
        fs::write(root.join("settings.json"), b"{\"a\":1}").unwrap();
        fs::write(root.join("budget/budget-data.enc"), b"ciphertext").unwrap();
        fs::write(root.join("kanban/backups/2026-09-06_10-00-00/board.json.bak"), b"old").unwrap();

        let s = summary(&root).unwrap();
        assert_eq!(s.file_count, 3);

        let archive = scratch.join("out.zip");
        export_to(&root, &archive, &names, "1.0.0", 2).unwrap();
        assert!(archive.is_file());
        assert!(
            fs::read_dir(&*scratch).unwrap().all(|e| !e.unwrap().file_name().to_string_lossy().contains("tmp-")),
            "the export's temp file was left behind"
        );

        // Change the live folder, then bring the export back.
        fs::write(root.join("settings.json"), b"{\"a\":2}").unwrap();
        let staged = stage_import(&root, &archive, &names, 2).unwrap();
        assert_eq!((staged.file_count, staged.app_version.as_str()), (3, "1.0.0"));
        assert!(staged_waiting(&root, &names));
        assert_eq!(fs::read(root.join("settings.json")).unwrap(), b"{\"a\":2}", "staging touched the live folder");

        // Unpacked but not agreed: a launch changes nothing.
        assert_eq!(take_pending_import(&root, &names), None);
        assert_eq!(fs::read(root.join("settings.json")).unwrap(), b"{\"a\":2}");

        arm(&root, &names).unwrap();
        let result = take_pending_import(&root, &names).unwrap();
        assert_eq!(result.state, "applied", "{}", result.message);
        assert_eq!(fs::read(root.join("settings.json")).unwrap(), b"{\"a\":1}");
        assert_eq!(fs::read(root.join("budget/budget-data.enc")).unwrap(), b"ciphertext");
        assert!(!root.join("srbk-export.json").exists(), "the manifest landed in the data folder");
        assert!(!root.join("srbk-apply-me").exists(), "the marker landed in the data folder");
        assert!(!staged_waiting(&root, &names));

        // The replaced folder is kept, holding the state from before.
        let replaced = PathBuf::from(result.replaced.expect("nothing was kept"));
        assert_eq!(fs::read(replaced.join("settings.json")).unwrap(), b"{\"a\":2}");
    }

    #[test]
    fn a_staged_import_can_be_thrown_away() {
        let scratch = ScratchDir::new("cancel");
        let names = srbk();
        let root = scratch.join("data");
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("x.json"), b"1").unwrap();
        let archive = scratch.join("a.zip");
        export_to(&root, &archive, &names, "1.0.0", 1).unwrap();
        stage_import(&root, &archive, &names, 1).unwrap();
        cancel_staged(&root, &names).unwrap();
        assert!(!staged_waiting(&root, &names));
        assert!(arm(&root, &names).is_err(), "arming with nothing staged was accepted");
    }

    #[test]
    fn another_apps_archive_and_a_newer_builds_are_refused_before_unpacking() {
        let scratch = ScratchDir::new("refuse");
        let root = scratch.join("data");
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("x.json"), b"1").unwrap();

        let theirs = scratch.join("theirs.zip");
        export_to(&root, &theirs, &ArchiveNames::for_app("game-stats", "srbk", "Game Stats"), "1.0.0", 1).unwrap();
        assert!(stage_import(&root, &theirs, &srbk(), 1).is_err(), "another app's archive was accepted");

        let newer = scratch.join("newer.zip");
        export_to(&root, &newer, &srbk(), "9.0.0", 5).unwrap();
        let err = stage_import(&root, &newer, &srbk(), 2).unwrap_err();
        assert!(err.contains("newer"), "{err}");
        assert!(!staged_waiting(&root, &srbk()), "a refused archive left a staging folder");

        let mut not_ours = ZipArchive::new(zip_of(&[("some-other-app.txt", b"x")])).unwrap();
        assert!(read_manifest(&mut not_ours, &srbk()).is_err());
    }

    #[test]
    fn an_entry_that_climbs_out_of_the_folder_is_refused() {
        // Written with the raw name, as a hand-made hostile archive would be.
        let dest = ScratchDir::new("slip");
        let mut archive =
            ZipArchive::new(zip_of(&[("srbk-export.json", b"{}"), ("../../escaped.txt", b"owned")])).unwrap();
        assert!(unpack(&mut archive, &dest, &srbk()).is_err(), "an escaping entry was unpacked");
        assert!(!dest.parent().unwrap().parent().unwrap().join("escaped.txt").exists());
    }

    #[test]
    fn an_archive_cannot_arm_itself_even_from_a_sub_folder() {
        for marker in ["srbk-apply-me", "app/srbk-apply-me"] {
            let dest = ScratchDir::new("self-arm");
            let mut archive = ZipArchive::new(zip_of(&[
                ("srbk-export.json", b"{}"),
                ("settings.json", b"{}"),
                (marker, b"apply"),
            ]))
            .unwrap();
            assert!(unpack(&mut archive, &dest, &srbk()).is_err(), "{marker} armed the archive");
        }
    }

    #[test]
    fn an_archive_holding_nothing_is_refused() {
        let dest = ScratchDir::new("empty");
        let mut archive = ZipArchive::new(zip_of(&[("srbk-export.json", b"{}")])).unwrap();
        assert!(unpack(&mut archive, &dest, &srbk()).is_err());
    }

    #[test]
    fn the_newest_replaced_folders_are_kept_and_another_folders_are_left_alone() {
        let parent = ScratchDir::new("prune");
        let names = srbk();
        let root = parent.join("data");
        fs::create_dir_all(&root).unwrap();
        let prefix = "data.srbk-replaced-";
        for stamp in ["2026-09-01_10-00-00", "2026-09-06_10-00-00", "2026-09-03_10-00-00", "2026-09-05_10-00-00", "2026-09-02_10-00-00"] {
            fs::create_dir_all(parent.join(format!("{prefix}{stamp}"))).unwrap();
        }
        for stamp in ["2026-09-01_10-00-00", "2026-09-02_10-00-00", "2026-09-03_10-00-00", "2026-09-04_10-00-00"] {
            fs::create_dir_all(parent.join(format!("other.srbk-replaced-{stamp}"))).unwrap();
        }

        prune_replaced(&parent, &root, &names);

        let mut left: Vec<String> = fs::read_dir(&*parent)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .filter(|n| n.starts_with(prefix))
            .collect();
        left.sort();
        assert_eq!(
            left,
            ["2026-09-03_10-00-00", "2026-09-05_10-00-00", "2026-09-06_10-00-00"].map(|s| format!("{prefix}{s}"))
        );
        assert!(root.exists());
        let others = fs::read_dir(&*parent)
            .unwrap()
            .filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().starts_with("other"))
            .count();
        assert_eq!(others, 4, "pruning reached into another data folder's set-asides");
    }

    #[test]
    fn the_held_result_is_said_once() {
        let held = PendingImportResult::new(Some(ImportResult { state: "applied", replaced: None, message: String::new() }));
        assert!(held.take().is_some());
        assert!(held.take().is_none());
    }
}
