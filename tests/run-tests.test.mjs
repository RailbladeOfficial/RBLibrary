/* =============================================================================
   npm test FAILS WHEN THE TESTS LEAVE ANYTHING BEHIND
   -----------------------------------------------------------------------------
   Runs testing/run-tests.mjs, the way an app's `npm test` does, on small
   throwaway projects: one that is clean, one whose test leaves a file in
   Temp, one whose test leaves a process running. Each throwaway project is
   deleted afterwards, and each case checks the runner cleaned up after the
   bad test as well as failing it.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { planSteps } from "../testing/run-tests.mjs";
import {
  PREFIX,
  descendants,
  isBuildHelper,
  isRunning,
  listProcesses,
  parseProcessLine,
  processLeftovers,
  staleRuns,
  tempLeftovers,
  withTemp,
} from "../testing/leftovers.mjs";

const RUNNER = fileURLToPath(new URL("../testing/run-tests.mjs", import.meta.url));

/** Makes a throwaway project, runs `use(dir)`, then deletes it. */
function withProject(files, use) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rblibrary-run-tests-"));
  try {
    for (const [name, body] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), body);
    }
    return use(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    assert.equal(fs.existsSync(dir), false, `${dir} was left behind`);
  }
}

const PKG = JSON.stringify({ name: "sample", type: "module", rblibraryTests: { node: ["tests/*.test.mjs"] } });
const HEAD = `import test from "node:test"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawn } from "node:child_process";\n`;

/** Runs the runner in `dir`. */
function run(dir, ...args) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [RUNNER, ...args], { cwd: dir, encoding: "utf8", env, timeout: 120_000 });
  return { code: r.status, out: r.stdout + r.stderr };
}

test("a clean project passes, and its private Temp folder is gone afterwards", () => {
  withProject({ "package.json": PKG, "tests/a.test.mjs": `${HEAD}test("fine", () => {});` }, (dir) => {
    const before = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith(PREFIX));
    const { code, out } = run(dir);
    assert.equal(code, 0, out);
    assert.doesNotMatch(out, /would not track/, "the job object could not be made");
    const after = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith(PREFIX));
    assert.deepEqual(after, before, "the run left its Temp folder behind");
  });
});

test("a test's own Temp folder is the run's private one", () => {
  const body = `${HEAD}test("temp", () => { if (!path.basename(os.tmpdir()).startsWith("${PREFIX}")) throw new Error("Temp is " + os.tmpdir()); });`;
  withProject({ "package.json": PKG, "tests/a.test.mjs": body }, (dir) => {
    const { code, out } = run(dir);
    assert.equal(code, 0, out);
  });
});

test("Node's compile cache is not counted as something a test left behind", () => {
  const body = `${HEAD}import { enableCompileCache } from "node:module"; test("cached", () => { enableCompileCache(); });`;
  withProject({ "package.json": PKG, "tests/a.test.mjs": body }, (dir) => {
    const { code, out } = run(dir);
    assert.equal(code, 0, out);
  });
});

test("a test that leaves a file in Temp fails the run, which names it and deletes it", () => {
  const body = `${HEAD}test("messy", () => { fs.mkdirSync(path.join(os.tmpdir(), "forgotten-profile")); });`;
  withProject({ "package.json": PKG, "tests/a.test.mjs": body }, (dir) => {
    const { code, out } = run(dir);
    assert.equal(code, 1, out);
    assert.match(out, /LEFT 1 THING IN TEMP/);
    assert.match(out, /forgotten-profile/);
    assert.equal(fs.existsSync(path.join(os.tmpdir(), "forgotten-profile")), false);
  });
});

test("a test that leaves a process running fails the run, which ends it", () => {
  // The test writes its stray process's id where this test can find it, so
  // it can check the process really is gone.
  withProject({ "package.json": PKG }, (dir) => {
    const idFile = path.join(dir, "stray.pid");
    const body = `${HEAD}test("leaky", async () => {
      const c = spawn(process.execPath, ["-e", "setTimeout(() => {}, 120000)"], { detached: true, stdio: "ignore" });
      c.unref();
      fs.writeFileSync(${JSON.stringify(idFile)}, String(c.pid));
      await new Promise((r) => setTimeout(r, 2500)); // long enough for the watcher to see it
    });`;
    fs.mkdirSync(path.join(dir, "tests"));
    fs.writeFileSync(path.join(dir, "tests/a.test.mjs"), body);
    let pid = null;
    try {
      const { code, out } = run(dir);
      pid = Number(fs.readFileSync(idFile, "utf8"));
      assert.equal(code, 1, out);
      assert.match(out, /LEFT 1 PROCESS RUNNING, now ended/);
      assert.match(out, new RegExp(`\\b${pid}\\b`));
      assert.equal(isRunning(pid), false, "the stray process is still running");
    } finally {
      if (pid && isRunning(pid)) process.kill(pid);
    }
  });
});

// On 2026-12-22 a build helper was left running and not noticed: what started
// it had come and gone between two of the watcher's once-a-second listings, so
// nothing in the list tied it to the tests.
test("a process orphaned too quickly for the family tree is still found and ended", { skip: process.platform !== "win32" }, () => {
  withProject({ "package.json": PKG }, (dir) => {
    const idFile = path.join(dir, "stray.pid");
    const launcher = `const c = require("child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { detached: true, stdio: "ignore" }); c.unref(); require("fs").writeFileSync(${JSON.stringify(idFile)}, String(c.pid));`;
    const body = `${HEAD}import { spawnSync } from "node:child_process"; test("leaky", () => { spawnSync(process.execPath, ["-e", ${JSON.stringify(launcher)}]); });`;
    fs.mkdirSync(path.join(dir, "tests"));
    fs.writeFileSync(path.join(dir, "tests/a.test.mjs"), body);
    let pid = null;
    try {
      const { code, out } = run(dir);
      pid = Number(fs.readFileSync(idFile, "utf8"));
      assert.equal(code, 1, out);
      assert.match(out, /LEFT 1 PROCESS RUNNING, now ended/);
      assert.match(out, new RegExp(`\\b${pid}\\b`));
      assert.equal(isRunning(pid), false, "the stray process is still running");
    } finally {
      if (pid && isRunning(pid)) process.kill(pid);
    }
  });
});

test("a failing test fails the run", () => {
  withProject({ "package.json": PKG, "tests/a.test.mjs": `${HEAD}test("bad", () => { throw new Error("nope"); });` }, (dir) => {
    const { code, out } = run(dir);
    assert.equal(code, 1, out);
    assert.match(out, /nope/);
  });
});

test("a project with a Cargo.toml its config doesn't name is refused", () => {
  withProject({ "package.json": PKG, "src-tauri/Cargo.toml": "[package]\n" }, (dir) => {
    assert.match(planSteps(dir).error, /src-tauri.Cargo\.toml exists/);
  });
});

test("the config lists node patterns, then a Rust step where there is one", () => {
  const pkg = JSON.stringify({ rblibraryTests: { node: ["t/*.mjs"], rust: { dir: "src-tauri", args: ["--lib"] } } });
  withProject({ "package.json": pkg, "src-tauri/Cargo.toml": "" }, (dir) => {
    const { steps } = planSteps(dir);
    assert.deepEqual(steps.map((s) => [s.command, ...s.args]), [["node", "--test", "t/*.mjs"], ["cargo", "test", "--lib"]]);
    assert.deepEqual(planSteps(dir, "rust").steps.map((s) => s.name), ["rust"]);
    assert.deepEqual(planSteps(dir, "node").steps.map((s) => s.name), ["node"]);
  });
  withProject({ "package.json": "{}" }, (dir) => assert.match(planSteps(dir).error, /rblibraryTests/));
});

test("an earlier run's leftover Temp folder is found once it is an hour old", () => {
  withProject({}, (dir) => {
    const old = path.join(dir, `${PREFIX}old`);
    const fresh = path.join(dir, `${PREFIX}fresh`);
    fs.mkdirSync(old);
    fs.mkdirSync(fresh);
    const hourAgo = (Date.now() - 2 * 60 * 60 * 1000) / 1000;
    fs.utimesSync(old, hourAgo, hourAgo);
    fs.mkdirSync(path.join(dir, "someone-elses"));
    assert.deepEqual(staleRuns(dir), [old]);
  });
});

test("process helpers: lines, family trees and what counts as left over", () => {
  assert.deepEqual(parseProcessLine("12\t4\t1700\tnode.exe x"), { pid: 12, ppid: 4, started: 1700, cmd: "node.exe x" });
  assert.equal(parseProcessLine("12\t4\t\tnode.exe x").started, null, "no start time given");
  assert.equal(parseProcessLine("END"), null);
  const list = [
    { pid: 2, ppid: 1, cmd: "" },
    { pid: 3, ppid: 2, cmd: "" },
    { pid: 4, ppid: 3, cmd: "" },
    { pid: 9, ppid: 8, cmd: "" },
  ];
  assert.deepEqual([...descendants(list, [2]).keys()].sort(), [2, 3, 4]);
  // Process 3 ended and its id went to someone else's program: not followed.
  const known = descendants([{ pid: 2, ppid: 1, cmd: "step" }, { pid: 3, ppid: 2, cmd: "test" }], [2]);
  descendants([{ pid: 3, ppid: 1, cmd: "powershell listing" }, { pid: 4, ppid: 3, cmd: "its child" }], [2], known);
  assert.equal(known.get(3).cmd, "test");
  assert.equal(known.has(4), false, "a reused id's children were followed");
  const after = [
    { pid: 3, ppid: 2, cmd: "child" },
    { pid: 7, ppid: 6, cmd: "chrome --user-data-dir=C:\\Temp\\RBLIBRARY-TEST-x\\p" },
    { pid: 8, ppid: 1, cmd: "unrelated" },
    { pid: 5, ppid: 1, cmd: "was already running" },
  ];
  const seen = new Map([[3, { cmd: "child" }], [5, { cmd: "was already running" }], [9, { cmd: "an old test process" }]]);
  const left = processLeftovers({
    after: [...after, { pid: 9, ppid: 6, cmd: "a new program with a reused id" }, { pid: 10, ppid: 1, cmd: "the runner's own listing" }],
    seen,
    before: [{ pid: 5, cmd: "was already running" }],
    tempDir: "C:\\Temp\\rblibrary-test-x",
    self: 1,
  });
  assert.deepEqual(left.map((p) => p.pid), [3, 7]);
  assert.deepEqual(withTemp({ A: "1" }, "X", "R"), { NODE_COMPILE_CACHE: path.join("R", "node-compile-cache"), A: "1", TEMP: "X", TMP: "X", TMPDIR: "X" });
  assert.equal(withTemp({ NODE_COMPILE_CACHE: "mine" }, "X").NODE_COMPILE_CACHE, "mine", "a cache folder already chosen is kept");
  assert.equal(isBuildHelper({ cmd: '"C:\\Program Files (x86)\\Microsoft Visual Studio\\18\\BuildTools\\VC\\Tools\\MSVC\\14.50\\bin\\HostX64\\x64\\VCTIP.EXE"' }), true);
  assert.equal(isBuildHelper({ cmd: "C:\\x\\mspdbsrv.exe -start -spawn" }), true);
  assert.equal(isBuildHelper({ cmd: "C:\\x\\notvctip.exe" }), false);
  assert.equal(isBuildHelper({ cmd: "node my-vctip.exe-server.js" }), false);
  assert.deepEqual(tempLeftovers(path.join(os.tmpdir(), "does-not-exist-rblibrary")), []);
});

// Card #28: on 2026-12-22 the runner ended the user's browser processes. The
// browser's launcher had long since ended, Windows gave its id to a test
// process, and the browser looked like that test's child.
test("a program open before the tests is never followed, though its dead launcher's id is now a test's", () => {
  const browser = { pid: 50, ppid: 10, started: 100, cmd: "browser" };
  const before = [browser];
  const step = { pid: 2, ppid: 1, started: 1000, cmd: "step" };
  const reused = { pid: 10, ppid: 2, started: 1100, cmd: "reg.exe" };
  const page = { pid: 60, ppid: 50, started: 1200, cmd: "browser --type=renderer" };
  const real = { pid: 70, ppid: 10, started: 1150, cmd: "the test's own child" };
  const list = [step, reused, browser, page, real];
  const seen = descendants(list, [2], new Map(), before);
  assert.deepEqual([...seen.keys()].sort((a, b) => a - b), [2, 10, 70]);
  const left = processLeftovers({ after: [browser, page, real], seen, before, tempDir: "C:\\Temp\\x", self: 1 });
  assert.deepEqual(left.map((p) => p.pid), [70], "only the test's own process is a leftover");
});

test("a child counts only if it started after its parent, and an id is matched with its start time", () => {
  // Opened after the `before` list was made, so only the start times tell.
  const step = { pid: 2, ppid: 1, started: 1000, cmd: "step" };
  const reused = { pid: 10, ppid: 2, started: 1100, cmd: "reg.exe" };
  const opened = { pid: 50, ppid: 10, started: 900, cmd: "opened by the user" };
  assert.equal(descendants([step, reused, opened], [2]).has(50), false);

  // The same command line on a reused id is still another process.
  const known = descendants([step, reused], [2]);
  const again = { pid: 10, ppid: 1, started: 2000, cmd: "reg.exe" };
  descendants([step, again, { pid: 11, ppid: 10, started: 2100, cmd: "its child" }], [2], known);
  assert.equal(known.has(11), false);
  const leftovers = (after, before = []) => processLeftovers({ after, seen: known, before, tempDir: "C:\\Temp\\x", self: 1 }).map((p) => p.pid);
  assert.deepEqual(leftovers([{ ...again, ppid: 99 }]), []);

  // The tests' own processes are still caught when their id was used before,
  // by an earlier test process or by a program that has since closed.
  const second = { pid: 10, ppid: 2, started: 3000, cmd: "server" };
  descendants([step, second], [2], known);
  assert.deepEqual(leftovers([second], [{ pid: 10, ppid: 1, started: 50, cmd: "closed since" }]), [10]);
});

test("the machine's process list gives each process's start time", { skip: process.platform !== "win32" }, () => {
  const me = listProcesses().find((p) => p.pid === process.pid);
  const expected = (Date.now() - process.uptime() * 1000) * 1000;
  assert.ok(Math.abs(me.started - expected) < 5_000_000, `started ${me.started}, expected about ${expected}`);
});

test("a commit is blocked when the tests fail: the hook runs npm test, and git is pointed at it", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const hook = fs.readFileSync(path.join(root, ".githooks/pre-commit"), "utf8");
  assert.match(hook, /^#!\/bin\/sh\n/, "the hook must start #!/bin/sh with an LF line ending");
  assert.match(hook, /^npm test$/m);
  assert.doesNotMatch(hook, /\r/, "sh reads a carriage return as part of the command");
  assert.match(fs.readFileSync(path.join(root, ".gitattributes"), "utf8"), /^\.githooks\/\* text eol=lf$/m);
  const { scripts } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(scripts.hooks, "git config core.hooksPath .githooks");
  if (fs.existsSync(path.join(root, ".git"))) {
    const r = spawnSync("git", ["config", "core.hooksPath"], { cwd: root, encoding: "utf8" });
    assert.equal(r.stdout.trim(), ".githooks", "this copy has no commit check yet: run npm run hooks");
  }
});
