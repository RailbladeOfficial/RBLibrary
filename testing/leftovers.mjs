/* =============================================================================
   WHAT THE TESTS LEFT BEHIND
   -----------------------------------------------------------------------------
   Tests must leave nothing on the machine: no process still running, nothing
   in Temp. A leftover costs nothing the day it happens and a great deal later
   (on 2026-11-22, test browsers that never closed took memory to 89%, and old
   test profiles filled about 75 GB of Temp). run-tests.mjs uses these to make
   a leftover fail the run, the same as a failing test.

   TEMP. Every test step runs with TEMP, TMP and TMPDIR pointing at a private
   folder made for this run (privateTemp()). Node's os.tmpdir(), Rust's
   std::env::temp_dir() and a browser started by a test all honor them, so
   whatever a test makes "in Temp" lands there. After the run the folder must
   be empty. Nothing outside it is ever looked at, so other programs' files in
   Temp can't be mistaken for a test's.

   PROCESSES. A watcher lists the machine's processes every second while the
   tests run, and remembers every process descended from a test step. Polling
   is what makes this work on Windows: a process that outlives its parent keeps
   the dead parent's id, so after the run the family tree can no longer be
   followed. Anything it remembered that is still running afterwards is a
   leftover, and so is any process whose command line names the private Temp
   folder (a browser with its profile there), however it was started.
   A process that is started and orphaned between two listings slips past the
   family tree (on 2026-12-22 a build helper did). So on Windows the watcher
   also puts the runner in a job object before the first test step starts.
   Everything started under it joins the job by itself and stays in it however
   its parent ends, and nothing else can get in. The job is only read, never
   used to end anything. The family tree stays for a process that asks to leave
   the job, and for when Windows refuses to make one (the run says so).

   Windows gives an ended process's id to a new one, and a program keeps its
   launcher's id long after the launcher has ended. So a test process can be
   given the id a user's program names as its parent, and the program then
   looks like the test's child (on 2026-12-22 that ended a browser's
   processes). Two rules keep it out: a process that was running before the
   tests is never followed, and a child counts only if it started after its
   parent. An id alone never says which process it is; the id and the start
   time together do.
   ========================================================================== */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";

/** Name prefix of every run's private Temp folder. */
export const PREFIX = "rblibrary-test-";

/** Makes this run's private Temp folder, in the real Temp. */
export function privateTemp(base = os.tmpdir()) {
  return fs.mkdtempSync(path.join(base, PREFIX));
}

/**
 * `env` with every temp-folder variable pointing at `dir`. Node's compile
 * cache (which a build tool may switch on) is kept in its usual shared folder
 * in the real Temp instead: it's Node's, not a test's, and it's meant to last
 * from one run to the next.
 */
export function withTemp(env, dir, realTemp = os.tmpdir()) {
  return { NODE_COMPILE_CACHE: path.join(realTemp, "node-compile-cache"), ...env, TEMP: dir, TMP: dir, TMPDIR: dir };
}

/**
 * What a run left in its private Temp folder: the names in it, sorted.
 * An empty list means it is clean.
 */
export function tempLeftovers(dir) {
  try {
    return fs.readdirSync(dir).sort();
  } catch {
    return [];
  }
}

/**
 * Deletes a private Temp folder and everything in it. Returns the error
 * message if it could not (a file still open in a process that is still
 * running, usually), so the caller can say so instead of passing silently.
 */
export function removeTemp(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (e) {
    return e.message;
  }
  return fs.existsSync(dir) ? "it is still there" : null;
}

/**
 * Private Temp folders from earlier runs that never got to clean up (the run
 * was stopped part way, or the machine shut down). Older than `minAgeMs`, so
 * a run going on in another terminal at the same time is left alone.
 */
export function staleRuns(base = os.tmpdir(), minAgeMs = 60 * 60 * 1000, now = Date.now()) {
  let names;
  try {
    names = fs.readdirSync(base);
  } catch {
    return [];
  }
  return names
    .filter((n) => n.startsWith(PREFIX))
    .map((n) => path.join(base, n))
    .filter((p) => {
      try {
        return now - fs.statSync(p).mtimeMs > minAgeMs;
      } catch {
        return false;
      }
    });
}

// ---------------------------------------------------------------------------
// Processes
// ---------------------------------------------------------------------------

// One line per process, tab-separated: id, parent id, start time (in
// microseconds since 1970; empty if Windows gives none), command line. Written
// as a loop that prints a block every `interval` ms and an END line after
// each, so one PowerShell serves the whole run instead of starting a new one
// every second (each start costs most of a second on Windows).
const PS_LIST = `
  foreach ($p in Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate,CommandLine) {
    $s = ''
    if ($p.CreationDate) { $s = [long](($p.CreationDate.ToUniversalTime().Ticks - 621355968000000000) / 10) }
    [Console]::Out.WriteLine("$($p.ProcessId)\`t$($p.ParentProcessId)\`t$s\`t$(($p.CommandLine -replace '[\\r\\n\\t]', ' '))")
  }
  [Console]::Out.WriteLine('END')
  [Console]::Out.Flush()`;
const PS_HEAD = "$ErrorActionPreference = 'SilentlyContinue'\n[Console]::OutputEncoding = [Text.Encoding]::UTF8\n";
const PS_ONCE = PS_HEAD + PS_LIST;

// Puts process `pid` in a new job object, and prints JOB and the job's live
// process ids with every listing (JOB with none if there is no job). The
// rights asked for are the two that joining a job needs, and the one limit
// lets a program that asks to start something outside the job do so, as it
// could without one.
const PS_JOB = (pid) => `
$job = $false
try {
Add-Type -ErrorAction Stop -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class RbJob {
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObjectW(IntPtr security, string name);
  [DllImport("kernel32")] static extern bool SetInformationJobObject(IntPtr job, int kind, IntPtr info, int size);
  [DllImport("kernel32")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32")] static extern bool QueryInformationJobObject(IntPtr job, int kind, IntPtr info, int size, IntPtr used);
  [DllImport("kernel32")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);
  static IntPtr job;
  public static bool Start(int pid) {
    job = CreateJobObjectW(IntPtr.Zero, null);
    if (job == IntPtr.Zero) return false;
    int size = IntPtr.Size == 8 ? 144 : 112; // JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    IntPtr info = Marshal.AllocHGlobal(size);
    for (int i = 0; i < size; i++) Marshal.WriteByte(info, i, 0);
    Marshal.WriteInt32(info, 16, 0x800); // LimitFlags = JOB_OBJECT_LIMIT_BREAKAWAY_OK
    bool ok = SetInformationJobObject(job, 9, info, size);
    Marshal.FreeHGlobal(info);
    if (!ok) return false;
    IntPtr process = OpenProcess(0x0101, false, pid); // PROCESS_SET_QUOTA | PROCESS_TERMINATE
    if (process == IntPtr.Zero) return false;
    ok = AssignProcessToJobObject(job, process);
    CloseHandle(process);
    return ok;
  }
  public static string Ids() {
    int max = 8192, size = 8 + max * IntPtr.Size;
    IntPtr info = Marshal.AllocHGlobal(size);
    try {
      if (!QueryInformationJobObject(job, 3, info, size, IntPtr.Zero)) return "";
      int count = Marshal.ReadInt32(info, 4);
      string[] ids = new string[count];
      for (int i = 0; i < count; i++) ids[i] = Marshal.ReadIntPtr(info, 8 + i * IntPtr.Size).ToString();
      return String.Join(" ", ids);
    } finally { Marshal.FreeHGlobal(info); }
  }
}
'@
$job = [RbJob]::Start(${pid})
} catch {}
`;
const PS_LOOP = (interval, pid) => `${PS_HEAD}${PS_JOB(pid)}while ($true) {
  [Console]::Out.WriteLine('BEGIN')
  if ($job) { [Console]::Out.WriteLine("JOB $([RbJob]::Ids())") } else { [Console]::Out.WriteLine('JOB') }${PS_LIST}
  Start-Sleep -Milliseconds ${interval}
}`;

/** Parses one "id<TAB>parent<TAB>start time<TAB>command line" line, or null. */
export function parseProcessLine(line) {
  const [pid, ppid, started, ...rest] = line.split("\t");
  if (!/^\d+$/.test(pid ?? "") || !/^\d+$/.test(ppid ?? "")) return null;
  return { pid: Number(pid), ppid: Number(ppid), started: started ? Number(started) : null, cmd: rest.join("\t").trim() };
}

/**
 * Every process on the machine right now: [{ pid, ppid, started, cmd }].
 * `started` is null off Windows, where an orphan is handed to process 1 and
 * so never names a dead parent's id.
 */
export function listProcesses() {
  if (process.platform === "win32") {
    const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", PS_ONCE], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    return r.stdout.split(/\r?\n/).map(parseProcessLine).filter(Boolean);
  }
  const r = spawnSync("ps", ["-A", "-o", "pid=,ppid=,args="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return r.stdout
    .split("\n")
    .map((l) => l.trim().match(/^(\d+)\s+(\d+)\s*(.*)$/))
    .filter(Boolean)
    .map(([, pid, ppid, cmd]) => ({ pid: Number(pid), ppid: Number(ppid), started: null, cmd }));
}

/**
 * True when two records with the same id are the same process, not two that
 * had the id in turn: they started at the same moment. Without start times,
 * the command lines are compared.
 */
function sameProcess(a, b) {
  return a.started != null && b.started != null ? a.started === b.started : a.cmd === b.cmd;
}

/** True unless `child` is known to have started before `parent` did. */
const startedAfter = (child, parent) => child.started == null || parent.started == null || child.started >= parent.started;

/**
 * Follows the family tree: every process in `list` descended from one of
 * `roots`, roots included, is added to `known`, a Map of id to process (null
 * for a root not listed yet), which is returned. Windows reuses process ids,
 * so an id in `known` that now belongs to another process isn't followed, and
 * neither is a "child" older than its parent, nor any process in `before`
 * (running before the tests began).
 */
export function descendants(list, roots, known = new Map(), before = []) {
  const byPid = new Map(list.map((p) => [p.pid, p]));
  const was = new Map(before.map((p) => [p.pid, p]));
  const wasRunning = (p) => was.has(p.pid) && sameProcess(was.get(p.pid), p);
  const isKnown = (p) => known.has(p.pid) && (known.get(p.pid) === null || sameProcess(known.get(p.pid), p));
  const childOfOurs = (p) => {
    if (!known.has(p.ppid)) return false;
    const parent = byPid.get(p.ppid);
    return parent ? isKnown(parent) && startedAfter(p, parent) : known.get(p.ppid) === null;
  };
  for (const r of roots) {
    if (!known.has(r)) known.set(r, null);
    if (known.get(r) === null && byPid.has(r)) known.set(r, byPid.get(r));
  }
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of list) {
      if (!isKnown(p) && !wasRunning(p) && childOfOurs(p)) {
        known.set(p.pid, p);
        grew = true;
      }
    }
  }
  return known;
}

/**
 * Helpers a build tool starts and leaves running by design, not anything a
 * test started: Microsoft's linker starts VCTIP.EXE (its usage reporting) when
 * a Rust build links, and the PDB server can outlive a build too. They're
 * still ended, so nothing lingers, but they don't fail the run.
 */
export const BUILD_HELPERS = [/[\\/]vctip\.exe"?(\s|$)/i, /[\\/]mspdbsrv\.exe"?(\s|$)/i];

/** True for a process a build tool left running (BUILD_HELPERS). */
export const isBuildHelper = (p) => BUILD_HELPERS.some((re) => re.test(p.cmd));

/**
 * The leftovers in `after` (a process list taken once the tests are done):
 * any process the watcher saw descend from a test step (`seen`, id to process;
 * another process that has since been given the id is not ours), and any whose
 * command line names the private Temp folder. Processes in `before` (running
 * before the tests began) are never counted, and nor is `self`.
 */
export function processLeftovers({ after, seen, before, tempDir, self = process.pid }) {
  const was = new Map(before.map((p) => [p.pid, p]));
  const same = (map, p) => Boolean(map.get(p.pid)) && sameProcess(map.get(p.pid), p);
  const needle = tempDir.toLowerCase();
  return after.filter(
    (p) =>
      p.pid !== self &&
      p.ppid !== self && // the runner's own helpers, such as the listing that made `after`
      !same(was, p) &&
      (same(seen, p) || p.cmd.toLowerCase().includes(needle)),
  );
}

/**
 * Starts watching processes. `ready` resolves once it is watching, and nothing
 * should be started before then: true if everything started from here on is
 * tracked, false if only the family tree can be followed. add(pid) names a test step as soon as it starts;
 * stop() ends the watcher and resolves with every process seen descending
 * from a step, as a Map of id to process. `before` is the list of processes
 * running before the tests began, which are never followed. Off Windows it
 * is ready at once and takes one listing when stop() is called (on Linux and macOS an orphan is
 * handed to process 1, but by then a leftover is usually found through the
 * Temp folder anyway).
 */
export function watchProcesses({ interval = 1000, before = [] } = {}) {
  const roots = new Set();
  const seen = new Map();
  let watcher = null;
  let ended = false;
  let tracked = false;
  let wanted = []; // [{ begun, done }], waiting for a listing that begins from now on
  const nextListing = () => new Promise((done) => (ended ? done(false) : wanted.push({ begun: false, done })));
  const within = (promise, ms) => {
    let timer;
    return Promise.race([promise, new Promise((r) => (timer = setTimeout(r, ms, false)))]).finally(() => clearTimeout(timer));
  };
  if (process.platform === "win32") {
    watcher = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", PS_LOOP(interval, process.pid)], {
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
    const over = () => {
      ended = true;
      for (const w of wanted) w.done(false);
      wanted = [];
    };
    watcher.on("error", over).on("exit", over);
    let block = [];
    let inJob = new Set();
    createInterface({ input: watcher.stdout, crlfDelay: Infinity }).on("line", (line) => {
      if (line === "BEGIN") {
        for (const w of wanted) w.begun = true;
      } else if (line.startsWith("JOB")) {
        inJob = new Set(line.split(" ").slice(1).map(Number));
        tracked = inJob.has(process.pid);
      } else if (line !== "END") {
        const p = parseProcessLine(line);
        if (p) block.push(p);
      } else {
        for (const p of block) if (inJob.has(p.pid) && p.pid !== process.pid) seen.set(p.pid, p);
        descendants(block, roots, seen, before);
        block = [];
        for (const w of wanted) if (w.begun) w.done(true);
        wanted = wanted.filter((w) => !w.begun);
      }
    });
  }
  return {
    ready: watcher ? within(nextListing(), 20_000).then(() => tracked) : Promise.resolve(true),
    add(pid) {
      if (pid) {
        roots.add(pid);
        if (!seen.has(pid)) seen.set(pid, null);
      }
    },
    async stop() {
      const listed = watcher && (await within(nextListing(), 10_000));
      if (!listed) descendants(listProcesses(), roots, seen, before);
      if (watcher?.pid) await stopTree(watcher.pid);
      return seen;
    },
  };
}

/** True while a process with this id is running. */
export function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

/**
 * Ends a process and every process under it, then waits (up to `waitMs`)
 * until it has gone. Resolves true once it has, false if it is still there.
 * taskkill's /T checks start times itself, so it doesn't follow a reused id to
 * someone else's program (checked on Windows 11, 2026-12-22).
 */
export async function stopTree(pid, waitMs = 10_000) {
  if (process.platform === "win32") {
    spawnSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } else {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
  const until = Date.now() + waitMs;
  while (isRunning(pid) && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
  return !isRunning(pid);
}
