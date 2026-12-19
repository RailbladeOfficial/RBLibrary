//! Helpers for the Rust tests. Compiled only for `cargo test`.
//!
//! Taken from Swiss RB Knife, where tests that made their own Temp folders and
//! deleted them on their last line left about 340 behind by 2026-12-07: that
//! line never ran when an assertion failed. A ScratchDir deletes its folder
//! when it is dropped, which happens whether the test passes or panics, and a
//! delete that fails is a test failure rather than a silence.

use std::path::{Path, PathBuf};

/// The freeze (`files::set_data_frozen`) is one switch for the whole process,
/// and cargo runs tests on several threads. Every test that writes through
/// `files`, or turns the freeze on, holds this, so one test's freeze can't
/// refuse another's write.
pub fn hold_freeze() -> std::sync::MutexGuard<'static, ()> {
    static FREEZE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    FREEZE_LOCK.lock().unwrap_or_else(|p| p.into_inner())
}

/// Every folder a ScratchDir makes starts with this, so a leftover is easy to
/// spot (and count) in Temp.
pub const PREFIX: &str = "rblibrary-test-";

/// A folder of the test's own under the system Temp folder, deleted with
/// everything in it when the value is dropped. Keep it in a named binding for
/// as long as the folder is used.
pub struct ScratchDir(PathBuf);

impl ScratchDir {
    /// A new, empty folder. The process id and a nanosecond stamp make the name
    /// unique, so tests running at the same time never share one.
    pub fn new(tag: &str) -> Self {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("{PREFIX}{tag}-{}-{nanos}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        ScratchDir(dir)
    }
}

impl std::ops::Deref for ScratchDir {
    type Target = Path;
    fn deref(&self) -> &Path {
        &self.0
    }
}

impl AsRef<Path> for ScratchDir {
    fn as_ref(&self) -> &Path {
        &self.0
    }
}

impl Drop for ScratchDir {
    fn drop(&mut self) {
        // Windows can hold a file for a moment after its last handle closes
        // (antivirus, the search indexer), so a few short retries first.
        let mut last = None;
        for _ in 0..20 {
            match std::fs::remove_dir_all(&self.0) {
                Ok(()) => return,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return,
                Err(e) => last = Some(e),
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        let message = format!("could not delete test folder {}: {:?}", self.0.display(), last);
        // Panicking while already unwinding aborts the whole run, so a failing
        // test only reports it; a passing one fails on it.
        if std::thread::panicking() {
            eprintln!("{message}");
        } else {
            panic!("{message}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_scratch_dir_is_deleted_with_its_contents_when_dropped() {
        let path;
        {
            let dir = ScratchDir::new("self-check");
            path = dir.to_path_buf();
            std::fs::create_dir_all(dir.join("inner")).unwrap();
            std::fs::write(dir.join("inner").join("f.txt"), "x").unwrap();
            assert!(path.is_dir());
        }
        assert!(!path.exists(), "{} was left behind", path.display());
    }

    #[test]
    fn a_scratch_dir_is_deleted_even_when_the_test_panics() {
        let path = std::sync::Arc::new(std::sync::Mutex::new(PathBuf::new()));
        let seen = path.clone();
        let result = std::panic::catch_unwind(move || {
            let dir = ScratchDir::new("panics");
            *seen.lock().unwrap() = dir.to_path_buf();
            panic!("on purpose");
        });
        assert!(result.is_err());
        let path = path.lock().unwrap().clone();
        assert!(!path.as_os_str().is_empty());
        assert!(!path.exists(), "{} was left behind after a panic", path.display());
    }
}
