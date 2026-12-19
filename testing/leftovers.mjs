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
   A process that is started and orphaned within the same second can slip
   past the family tree, though not past the Temp folder test.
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

// One line per process, tab-separated: id, parent id, command line. Written
// as a loop that prints a block every `interval` ms and an END line after
// each, so one PowerShell serves the whole run instead of starting a new one
// every second (each start costs most of a second on Windows).
const PS_LIST = `
  foreach ($p in Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CommandLine) {
    [Console]::Out.WriteLine("$($p.ProcessId)\`t$($p.ParentProcessId)\`t$(($p.CommandLine -replace '[\\r\\n\\t]', ' '))")
  }
  [Console]::Out.WriteLine('END')
  [Console]::Out.Flush()`;
const PS_HEAD = "$ErrorActionPreference = 'SilentlyContinue'\n[Console]::OutputEncoding = [Text.Encoding]::UTF8\n";
const PS_ONCE = PS_HEAD + PS_LIST;
const PS_LOOP = (interval) => `${PS_HEAD}while ($true) {${PS_LIST}\n  Start-Sleep -Milliseconds ${interval}\n}`;

/** Parses one "id<TAB>parent<TAB>command line" line, or null. */
export function parseProcessLine(line) {
  const [pid, ppid, ...rest] = line.split("\t");
  if (!/^\d+$/.test(pid ?? "") || !/^\d+$/.test(ppid ?? "")) return null;
  return { pid: Number(pid), ppid: Number(ppid), cmd: rest.join("\t").trim() };
}

/** Every process on the machine right now: [{ pid, ppid, cmd }]. */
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
    .map(([, pid, ppid, cmd]) => ({ pid: Number(pid), ppid: Number(ppid), cmd }));
}

/**
 * Follows the family tree: every process in `list` descended from one of
 * `roots`, roots included, is added to `known`, a Map of id to command line,
 * which is returned. Windows reuses process ids, so an id already in `known`
 * under a different command line is someone else's process now, and neither
 * it nor its children are followed.
 */
export function descendants(list, roots, known = new Map()) {
  const byPid = new Map(list.map((p) => [p.pid, p]));
  const ours = (pid) => known.has(pid) && (known.get(pid) === null || known.get(pid) === byPid.get(pid)?.cmd);
  for (const r of roots) {
    if (!known.has(r)) known.set(r, null);
    if (known.get(r) === null && byPid.has(r)) known.set(r, byPid.get(r).cmd);
  }
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of list) {
      if (!known.has(p.pid) && ours(p.ppid)) {
        known.set(p.pid, p.cmd);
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
 * any process the watcher saw descend from a test step (`seen`, id to command
 * line; the same id under another command line is a reused id, not ours), and
 * any whose command line names the private Temp folder. Processes in `before` (running before
 * the tests began) are never counted, and nor is `self`.
 */
export function processLeftovers({ after, seen, before, tempDir, self = process.pid }) {
  const was = new Set(before.map((p) => p.pid));
  const needle = tempDir.toLowerCase();
  return after.filter(
    (p) =>
      p.pid !== self &&
      p.ppid !== self && // the runner's own helpers, such as the listing that made `after`
      !was.has(p.pid) &&
      ((seen.has(p.pid) && seen.get(p.pid) === p.cmd) || p.cmd.toLowerCase().includes(needle)),
  );
}

/**
 * Starts watching processes. add(pid) names a test step as soon as it starts;
 * stop() ends the watcher and resolves with every process seen descending
 * from a step, as a Map of id to command line. Off Windows it takes one listing when stop() is called (on
 * Linux and macOS an orphan is handed to process 1, but by then a leftover is
 * usually found through the Temp folder anyway).
 */
export function watchProcesses({ interval = 1000 } = {}) {
  const roots = new Set();
  const seen = new Map();
  let watcher = null;
  if (process.platform === "win32") {
    watcher = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", PS_LOOP(interval)], {
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
    let block = [];
    createInterface({ input: watcher.stdout, crlfDelay: Infinity }).on("line", (line) => {
      if (line !== "END") {
        const p = parseProcessLine(line);
        if (p) block.push(p);
        return;
      }
      descendants(block, roots, seen);
      block = [];
    });
  }
  return {
    add(pid) {
      if (pid) {
        roots.add(pid);
        if (!seen.has(pid)) seen.set(pid, null);
      }
    },
    async stop() {
      descendants(listProcesses(), roots, seen);
      if (watcher) await stopTree(watcher.pid);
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
