/* =============================================================================
   ONE COPY OF THE APP AT A TIME
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife (plan step 4.8), with the two things Apollo
   Switchboard's and the RL Recorder's copies had added made into options.

   Two copies of an app would share one data folder with nothing coordinating
   them: each holds its own picture of the data in memory, and whichever saves
   last silently overwrites the other. So a second launch does not open a
   second window: it brings the one already running to the front and quits.

   A named mutex is the claim. Windows releases it when the process that made it
   ends, however it ends, so a crash can never leave the app refusing to start.

   A DEV BUILD CLAIMS A DIFFERENT NAME. A dev build and an installed one are
   meant to run side by side (separate data folders), so each is limited to one
   copy of itself and neither blocks the other.

   OPTIONS (InstanceConfig), each off unless the app asks:

   - window_title: the running window is found by its process's exe, and, when
     this is set, by its title too. An app whose title changes with its state
     (Apollo Switchboard's "Apollo ON") leaves it unset.
   - restart_env: an app that restarts itself (Swiss RB Knife, to apply a data
     import) starts the new process while the old one still holds the claim.
     The app sets this variable just before it relaunches; a process started
     with it waits for the claim to come free rather than treating the old one
     as a second copy and quitting, which would have left no app at all.
   - test_dir_env: a test launch, marked by this variable naming its own data
     folder, gets a claim of its own derived from that folder. Launches within
     one test still compete with each other, and none of them is stopped by
     the real app running beside them.

   RBLibrary takes no Tauri dependency: the app calls claim() first thing in
   run(), before the builder, and returns if it says no.
   ========================================================================== */

use std::time::Duration;

#[cfg(windows)]
use windows::core::{BOOL, PCWSTR, PWSTR};
#[cfg(windows)]
use windows::Win32::Foundation::{
    CloseHandle, GetLastError, ERROR_ACCESS_DENIED, ERROR_ALREADY_EXISTS, HANDLE, HWND, LPARAM,
};
#[cfg(windows)]
use windows::Win32::System::Threading::{
    CreateMutexW, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible,
    SetForegroundWindow, ShowWindow, SW_RESTORE,
};

/// How long a relaunched process waits for the old one to let go, by default.
pub const DEFAULT_RESTART_WAIT: Duration = Duration::from_secs(15);

/// How one app claims being the only copy. Build it with `InstanceConfig::new`
/// and change only what the app needs:
///
/// ```no_run
/// use rblibrary::single_instance::InstanceConfig;
/// let config = InstanceConfig {
///     window_title: Some("Swiss RB Knife".into()),
///     restart_env: Some("SRBK_RESTARTING_FOR_IMPORT"),
///     ..InstanceConfig::new("swiss-rb-knife")
/// };
/// if !rblibrary::single_instance::claim(&config) { return; }
/// ```
#[derive(Clone, Debug)]
pub struct InstanceConfig {
    /// The app's id, as in its exe name: "swiss-rb-knife". The claim is
    /// `Local\<app_id>.single-instance`.
    pub app_id: String,
    /// A dev build: the claim gets ".dev" on the end, so it runs beside the
    /// installed app. Defaults to whether this is a debug build.
    pub dev: bool,
    /// The running window's exact title, checked as well as its exe. None
    /// finds it by exe alone.
    pub window_title: Option<String>,
    /// Set by the app for a process it relaunches; see the header.
    pub restart_env: Option<&'static str>,
    /// How long a relaunched process waits for the claim.
    pub restart_wait: Duration,
    /// A variable naming a test launch's data folder; see the header.
    pub test_dir_env: Option<&'static str>,
}

impl InstanceConfig {
    pub fn new(app_id: impl Into<String>) -> Self {
        InstanceConfig {
            app_id: app_id.into(),
            dev: cfg!(debug_assertions),
            window_title: None,
            restart_env: None,
            restart_wait: DEFAULT_RESTART_WAIT,
            test_dir_env: None,
        }
    }

    /// The mutex this app claims, given the test folder (if any).
    fn mutex_name_for(&self, test_dir: Option<&str>) -> String {
        let mut name = format!(r"Local\{}.single-instance", self.app_id);
        if self.dev {
            name.push_str(".dev");
        }
        if let Some(dir) = test_dir {
            use std::hash::{Hash, Hasher};
            let mut h = std::collections::hash_map::DefaultHasher::new();
            dir.to_lowercase().hash(&mut h);
            name.push_str(&format!(".test.{:x}", h.finish()));
        }
        name
    }

    /// The mutex this process claims.
    pub fn mutex_name(&self) -> String {
        let test_dir = self.test_dir_env.and_then(|v| std::env::var(v).ok());
        self.mutex_name_for(test_dir.as_deref())
    }
}

/// True when this process may run. False means another copy already is: its
/// window has been brought forward and this process should exit without
/// starting anything.
#[cfg(windows)]
pub fn claim(config: &InstanceConfig) -> bool {
    // Read once and cleared, so a later restart of this process is judged on
    // its own reason rather than inheriting this one.
    let restarting = match config.restart_env {
        Some(var) => {
            let set = std::env::var_os(var).is_some();
            std::env::remove_var(var);
            set
        }
        None => false,
    };

    let wait = if restarting { config.restart_wait } else { Duration::ZERO };
    if claim_named(&config.mutex_name(), wait) {
        return true;
    }
    focus_running_copy(config.window_title.as_deref());
    false
}

#[cfg(not(windows))]
pub fn claim(_config: &InstanceConfig) -> bool {
    true
}

/// Takes the named claim, retrying for up to `wait`. The handle is kept open
/// for the life of the process on purpose: closing it is what gives it up.
#[cfg(windows)]
fn claim_named(name: &str, wait: Duration) -> bool {
    let deadline = std::time::Instant::now() + wait;
    loop {
        match try_claim(name) {
            Claim::Taken(_handle) => return true,
            /* Fails open. Something odd about the mutex itself is no reason to
               stop the app starting; the guard exists to stop a second copy,
               not to be a second way for the app to fail to open. */
            Claim::Error => return true,
            Claim::Held if std::time::Instant::now() >= deadline => return false,
            Claim::Held => std::thread::sleep(Duration::from_millis(100)),
        }
    }
}

#[cfg(windows)]
enum Claim {
    Taken(#[allow(dead_code)] HANDLE),
    Held,
    Error,
}

#[cfg(windows)]
fn try_claim(name: &str) -> Claim {
    let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        match CreateMutexW(None, false, PCWSTR(wide.as_ptr())) {
            Ok(handle) => {
                // Opening an existing mutex succeeds too; only the last error
                // says whether this call made it or found it.
                if GetLastError() == ERROR_ALREADY_EXISTS {
                    let _ = CloseHandle(handle);
                    Claim::Held
                } else {
                    Claim::Taken(handle)
                }
            }
            Err(err) if err.code() == ERROR_ACCESS_DENIED.to_hresult() => Claim::Held,
            Err(err) => {
                eprintln!("[single-instance] could not create the instance mutex: {err}");
                Claim::Error
            }
        }
    }
}

/// Restores and raises the running copy's window. Best effort: if it cannot be
/// found, this launch still quits rather than opening a second copy.
#[cfg(windows)]
fn focus_running_copy(title: Option<&str>) {
    let Ok(own_exe) = std::env::current_exe() else { return };
    let mut search = Search { own_exe, own_pid: std::process::id(), title, found: None };
    unsafe {
        // Returns an error when the callback stops it early, which is the
        // success case here.
        let _ = EnumWindows(Some(visit_window), LPARAM(&mut search as *mut Search as isize));
        if let Some(hwnd) = search.found {
            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            }
            let _ = SetForegroundWindow(hwnd);
        }
    }
}

#[cfg(windows)]
struct Search<'a> {
    own_exe: std::path::PathBuf,
    own_pid: u32,
    title: Option<&'a str>,
    found: Option<HWND>,
}

#[cfg(windows)]
unsafe extern "system" fn visit_window(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let search = &mut *(lparam.0 as *mut Search);
    if !IsWindowVisible(hwnd).as_bool() {
        return BOOL(1);
    }
    if let Some(title) = search.title {
        let mut buf = [0u16; 256];
        let len = GetWindowTextW(hwnd, &mut buf);
        if len <= 0 || String::from_utf16_lossy(&buf[..len as usize]) != title {
            return BOOL(1);
        }
    }
    /* The title alone is never enough: a File Explorer window open on a folder
       with the app's name has that title too. The window must belong to
       another process running this same exe. */
    let mut pid = 0u32;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    if pid == 0 || pid == search.own_pid {
        return BOOL(1);
    }
    match process_exe(pid) {
        Some(exe) if same_path(&exe, &search.own_exe) => {
            search.found = Some(hwnd);
            BOOL(0)
        }
        _ => BOOL(1),
    }
}

#[cfg(windows)]
fn process_exe(pid: u32) -> Option<std::path::PathBuf> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let result = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len);
        let _ = CloseHandle(process);
        result.ok()?;
        Some(String::from_utf16_lossy(&buf[..len as usize]).into())
    }
}

/// Windows paths compare without regard to case.
fn same_path(a: &std::path::Path, b: &std::path::Path) -> bool {
    a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(dev: bool) -> InstanceConfig {
        InstanceConfig { dev, ..InstanceConfig::new("swiss-rb-knife") }
    }

    #[test]
    fn the_claim_is_named_after_the_app() {
        assert_eq!(config(false).mutex_name_for(None), r"Local\swiss-rb-knife.single-instance");
    }

    #[test]
    fn dev_and_installed_builds_claim_different_names() {
        // They are meant to run side by side; see the header.
        assert_eq!(config(true).mutex_name_for(None), r"Local\swiss-rb-knife.single-instance.dev");
    }

    #[test]
    fn the_defaults_change_nothing_an_app_did_not_ask_for() {
        let c = InstanceConfig::new("app");
        assert_eq!(c.dev, cfg!(debug_assertions));
        assert!(c.window_title.is_none() && c.restart_env.is_none() && c.test_dir_env.is_none());
        assert_eq!(c.restart_wait, DEFAULT_RESTART_WAIT);
    }

    #[test]
    fn a_test_launch_gets_a_claim_of_its_own_per_folder() {
        let c = config(true);
        let a = c.mutex_name_for(Some(r"C:\Temp\run-a"));
        assert!(a.starts_with(r"Local\swiss-rb-knife.single-instance.dev.test."), "{a}");
        // The same folder, however it is cased, is the same claim, so launches
        // within one test still compete; another folder is another claim.
        assert_eq!(a, c.mutex_name_for(Some(r"c:\temp\RUN-A")));
        assert_ne!(a, c.mutex_name_for(Some(r"C:\Temp\run-b")));
    }

    #[test]
    fn without_its_variable_set_a_test_folder_option_changes_nothing() {
        let c = InstanceConfig { test_dir_env: Some("RBLIBRARY_TEST_UNSET_VARIABLE_XYZ"), ..config(false) };
        assert_eq!(c.mutex_name(), r"Local\swiss-rb-knife.single-instance");
    }

    #[test]
    fn exe_paths_match_regardless_of_case() {
        assert!(same_path(
            std::path::Path::new(r"C:\Program Files\Swiss RB Knife\swiss-rb-knife.exe"),
            std::path::Path::new(r"c:\program files\swiss rb knife\SWISS-RB-KNIFE.EXE"),
        ));
    }

    /// A name no running app uses, so the tests never touch a real claim.
    #[cfg(windows)]
    fn test_name(tag: &str) -> String {
        format!(r"Local\rblibrary.single-instance.test.{}.{tag}", std::process::id())
    }

    #[cfg(windows)]
    #[test]
    fn a_second_claim_is_refused_while_the_first_is_held() {
        let name = test_name("held");
        let Claim::Taken(first) = try_claim(&name) else { panic!("the first claim should be taken") };
        assert!(matches!(try_claim(&name), Claim::Held), "a second copy got its own claim");
        assert!(!claim_named(&name, Duration::ZERO), "a second copy was allowed to run");
        unsafe { let _ = CloseHandle(first); }
    }

    #[cfg(windows)]
    #[test]
    fn the_claim_comes_free_when_the_holder_lets_go() {
        let name = test_name("freed");
        let Claim::Taken(first) = try_claim(&name) else { panic!("the first claim should be taken") };
        unsafe { let _ = CloseHandle(first); }
        let Claim::Taken(again) = try_claim(&name) else { panic!("a claim nobody holds should be taken") };
        unsafe { let _ = CloseHandle(again); }
    }

    #[cfg(windows)]
    #[test]
    fn a_restarting_copy_waits_for_the_old_one_to_exit() {
        // The import restart: the new process starts while the old still holds it.
        let name = test_name("restart");
        let Claim::Taken(old) = try_claim(&name) else { panic!("the first claim should be taken") };
        let old_raw = old.0 as isize;
        let releaser = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(400));
            unsafe { let _ = CloseHandle(HANDLE(old_raw as *mut _)); }
        });
        assert!(claim_named(&name, Duration::from_secs(5)), "the relaunched copy gave up");
        releaser.join().unwrap();
    }
}
