//! Database snapshots: an hourly copy of an app's SQLite database, and a way to
//! put ONE tool's tables back from one without touching the rest. Behind the
//! "sqlite" feature.
//!
//! Moved from Swiss RB Knife (plan step 4.12), where Game Stats keeps its
//! records in SQLite. Takes a connection and paths, never an app handle; the
//! app keeps its own connection, schema and migrations. See docs/data.md.
//!
//! HOURLY, NOT PER SAVE. A snapshot copies the whole database, so one per save
//! would cost the entire dataset per keystroke. One is taken on the FIRST write
//! of each hour, on the way in, so what's kept is the state from before the
//! change. That can lose up to an hour if the live file were destroyed; WAL
//! makes that far less likely than for a rewritten JSON file, because a crash
//! rolls back to the last commit instead of leaving half a file.
//!
//! The copies sit in the tool's own snapshot folder, in the same hourly
//! folders as its JSON snapshots (`snapshots.rs`), so one tool has one history.
//!
//! A RESTORE NAMES ITS TOOL. The snapshot is ATTACHED as a second database and
//! only that tool's tables are copied across, in one transaction, so a second
//! tool in the same database never makes this the thing that has to change.

use std::path::Path;

use rusqlite::Connection;
use serde::Serialize;

use crate::files;
use crate::snapshots::{current_bucket, prune_buckets, valid_bucket_name, KEEP_COUNT};

/// Writes a consistent copy of the database into `dest`.
///
/// `VACUUM INTO` rather than copying the file: with WAL on, the .db on disk is
/// only half the story until a checkpoint runs, so a file copy can catch it
/// mid-transaction and make a snapshot that won't open.
pub fn vacuum_into(conn: &Connection, dest: &Path) -> Result<(), String> {
    // VACUUM INTO refuses to overwrite, so a stale one goes first.
    if dest.exists() {
        std::fs::remove_file(dest).map_err(|e| format!("Could not replace the snapshot: {e}"))?;
    }
    conn.execute("VACUUM INTO ?1", [dest.to_string_lossy().to_string()])
        .map(|_| ())
        .map_err(|e| format!("Could not copy the database: {e}"))
}

/// Takes this hour's snapshot, `<backups_root>/<this hour>/<bak_name>`, unless
/// it's taken already, then prunes to `KEEP_COUNT` folders (a whole database
/// per folder makes the cap matter more here, not less).
///
/// `take` writes the copy to the path it's given, usually by running
/// `vacuum_into` on the app's open connection. It isn't called before the
/// database exists (`db_exists`), or when this hour is already captured.
///
/// Best effort: a snapshot that can't be taken must never fail the save it
/// rides along with.
pub fn snapshot_if_due(
    backups_root: &Path,
    bak_name: &str,
    db_exists: bool,
    take: impl FnOnce(&Path) -> Result<(), String>,
) {
    if !db_exists {
        return;
    }
    let Some(bucket) = current_bucket() else {
        return;
    };
    let dir = backups_root.join(bucket);
    let dest = dir.join(bak_name);
    if dest.exists() || std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    let _ = take(&dest);
    prune_buckets(backups_root, KEEP_COUNT);
}

/// One database snapshot, as the list shows it.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DbSnapshot {
    /// The hourly folder's name.
    pub name: String,
    pub bytes: u64,
}

/// Every database snapshot under `backups_root`, newest first. A missing
/// folder is a new install, not an error.
pub fn list_db_snapshots(backups_root: &Path, bak_name: &str) -> Vec<DbSnapshot> {
    let Ok(entries) = std::fs::read_dir(backups_root) else {
        return vec![];
    };
    let mut out: Vec<DbSnapshot> = entries
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_dir())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            if !valid_bucket_name(&name) {
                return None;
            }
            let meta = std::fs::metadata(e.path().join(bak_name)).ok()?;
            Some(DbSnapshot { name, bytes: meta.len() })
        })
        .collect();
    out.sort_by(|a, b| b.name.cmp(&a.name));
    out
}

/// The column names of one table in `schema` ("main" or an attached name). An
/// empty list means the table isn't there, which for an older snapshot is a
/// fact, not a fault.
fn columns_of(conn: &Connection, schema: &str, table: &str) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare(&format!("PRAGMA {schema}.table_info({table})"))?;
    let names = stmt.query_map([], |row| row.get::<_, String>(1))?;
    names.collect()
}

/// Where a snapshot is, checked: `<backups_root>/<name>/<bak_name>`, or a
/// sentence saying why not.
pub fn snapshot_path(backups_root: &Path, name: &str, bak_name: &str) -> Result<std::path::PathBuf, String> {
    if !valid_bucket_name(name) {
        return Err("That snapshot name is not one of ours.".to_string());
    }
    let src = backups_root.join(name).join(bak_name);
    if !src.is_file() {
        return Err("That snapshot does not hold a database.".to_string());
    }
    Ok(src)
}

/// Puts `tables` back from the snapshot at `snapshot`, and touches no other.
///
/// `tables` is PARENTS FIRST: they're emptied in reverse and filled in order,
/// so the foreign keys hold throughout. It comes from the app's own table of
/// which tool owns what, never from the front end.
///
/// COLUMNS ARE NAMED, NOT COUNTED. Only the columns the two schemas share are
/// copied, so an older snapshot restores what it holds and anything added
/// since takes its default. A snapshot whose `user_version` is above
/// `max_schema` is refused: it knows something this build doesn't.
///
/// Refused while the data folder is frozen. The app should take a snapshot of
/// the current state first (`snapshot_if_due`), so a wrong restore is undone by
/// restoring the newest.
pub fn restore_tables(conn: &Connection, snapshot: &Path, tables: &[&str], max_schema: i32) -> Result<(), String> {
    files::deny_if_frozen()?;

    let snap_version: i32 = Connection::open_with_flags(snapshot, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
        .and_then(|c| c.pragma_query_value(None, "user_version", |r| r.get(0)))
        .map_err(|e| format!("Could not read that snapshot: {e}"))?;
    if snap_version > max_schema {
        return Err("That snapshot was taken by a newer version of the app.".to_string());
    }

    conn.execute("ATTACH DATABASE ?1 AS snap", [snapshot.to_string_lossy().to_string()])
        .map_err(|e| format!("Could not open that snapshot: {e}"))?;
    /* The inner Result is a refusal worth showing; the outer one is whatever
       SQLite said. Returning the refusal as a value leaves the transaction
       uncommitted, which rolls it back. */
    let result = (|| -> rusqlite::Result<Result<(), String>> {
        let tx = conn.unchecked_transaction()?;
        for table in tables.iter().rev() {
            tx.execute(&format!("DELETE FROM main.{table}"), [])?;
        }
        for table in tables {
            let snap_cols = columns_of(&tx, "snap", table)?;
            if snap_cols.is_empty() {
                continue; // held nothing when this was taken, and nothing it is
            }
            let shared: Vec<String> =
                columns_of(&tx, "main", table)?.into_iter().filter(|c| snap_cols.contains(c)).collect();
            if shared.is_empty() {
                return Ok(Err(format!(
                    "That snapshot's '{table}' shares no column with this version's, so there is no \
                     safe way to put it back."
                )));
            }
            let cols = shared.join(", ");
            tx.execute(&format!("INSERT INTO main.{table} ({cols}) SELECT {cols} FROM snap.{table}"), [])?;
        }
        tx.commit()?;
        Ok(Ok(()))
    })();
    // Detached whether or not it worked, or the next restore finds the name taken.
    let _ = conn.execute("DETACH DATABASE snap", []);
    result.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::ScratchDir;

    fn sample(path: &Path) -> Connection {
        let conn = Connection::open(path).unwrap();
        conn.execute_batch(
            "PRAGMA foreign_keys = ON;
             PRAGMA user_version = 2;
             CREATE TABLE parent (id TEXT PRIMARY KEY, name TEXT);
             CREATE TABLE child (id TEXT PRIMARY KEY, parent_id TEXT REFERENCES parent(id), note TEXT DEFAULT 'new');
             CREATE TABLE other (id TEXT PRIMARY KEY);
             INSERT INTO parent VALUES ('p1', 'Ana');
             INSERT INTO child (id, parent_id) VALUES ('c1', 'p1');
             INSERT INTO other VALUES ('o1');",
        )
        .unwrap();
        conn
    }

    #[test]
    fn a_restore_is_refused_while_the_folder_is_frozen() {
        let _g = crate::test_support::hold_freeze();
        let dir = ScratchDir::new("db-frozen");
        let conn = sample(&dir.join("live.db"));
        drop(sample(&dir.join("snap.db")));
        conn.execute("DELETE FROM other", []).unwrap();
        files::set_data_frozen(true);
        let result = restore_tables(&conn, &dir.join("snap.db"), &["other"], 2);
        files::set_data_frozen(false);
        assert!(result.is_err(), "a restore went through a frozen folder");
        assert_eq!(count(&conn, "other"), 0);
    }

    fn count(conn: &Connection, table: &str) -> i64 {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn one_snapshot_an_hour_listed_and_restored_for_one_tool_only() {
        let _g = crate::test_support::hold_freeze();
        let dir = ScratchDir::new("db-snap");
        let conn = sample(&dir.join("live.db"));
        let backups = dir.join("backups");

        snapshot_if_due(&backups, "live.db.bak", true, |dest| vacuum_into(&conn, dest));
        let list = list_db_snapshots(&backups, "live.db.bak");
        assert_eq!(list.len(), 1);
        assert!(list[0].bytes > 0);

        // A second call this hour takes nothing.
        let mut called = false;
        snapshot_if_due(&backups, "live.db.bak", true, |_| {
            called = true;
            Ok(())
        });
        assert!(!called, "a second snapshot was taken in the same hour");

        // Break both tools, then restore one.
        conn.execute_batch("DELETE FROM child; DELETE FROM parent; DELETE FROM other;").unwrap();
        let path = snapshot_path(&backups, &list[0].name, "live.db.bak").unwrap();
        restore_tables(&conn, &path, &["parent", "child"], 2).unwrap();
        assert_eq!((count(&conn, "parent"), count(&conn, "child")), (1, 1));
        assert_eq!(count(&conn, "other"), 0, "a restore touched another tool's table");
    }

    #[test]
    fn a_column_added_since_takes_its_default_and_a_newer_snapshot_is_refused() {
        let _g = crate::test_support::hold_freeze();
        let dir = ScratchDir::new("db-cols");
        // The snapshot is from before child.note existed.
        let old = Connection::open(dir.join("old.db")).unwrap();
        old.execute_batch(
            "PRAGMA user_version = 1;
             CREATE TABLE parent (id TEXT PRIMARY KEY, name TEXT);
             CREATE TABLE child (id TEXT PRIMARY KEY, parent_id TEXT);
             INSERT INTO parent VALUES ('p9', 'Old');
             INSERT INTO child VALUES ('c9', 'p9');",
        )
        .unwrap();
        drop(old);

        let conn = sample(&dir.join("live.db"));
        restore_tables(&conn, &dir.join("old.db"), &["parent", "child"], 2).unwrap();
        let note: String = conn.query_row("SELECT note FROM child WHERE id = 'c9'", [], |r| r.get(0)).unwrap();
        assert_eq!(note, "new");

        let err = restore_tables(&conn, &dir.join("live.db"), &["parent"], 1).unwrap_err();
        assert!(err.contains("newer"), "{err}");
    }

    #[test]
    fn nothing_is_taken_before_the_database_exists_and_bad_names_are_refused() {
        let dir = ScratchDir::new("db-none");
        let backups = dir.join("backups");
        snapshot_if_due(&backups, "x.db.bak", false, |_| panic!("took a snapshot of nothing"));
        assert!(!backups.exists());
        assert!(list_db_snapshots(&backups, "x.db.bak").is_empty());
        assert!(snapshot_path(&backups, "../..", "x.db.bak").is_err());
        assert!(snapshot_path(&backups, "2026-09-01_10-00-00", "x.db.bak").is_err());
    }
}
