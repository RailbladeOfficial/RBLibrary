#!/usr/bin/env node
/* =============================================================================
   npm test, THE SAME IN EVERY APP
   -----------------------------------------------------------------------------
   Runs every test the project has, quietly, then fails the run if the tests
   left anything behind. An app's package.json says where its tests are:

     "scripts": { "test": "rblibrary-test" },
     "rblibraryTests": {
       "node": ["scripts/checks/*.test.mjs"],
       "rust": { "dir": "src-tauri", "args": ["--lib"] }
     }

   "node" is a list of `node --test` patterns. "rust" is the folder holding
   Cargo.toml and any extra `cargo test` arguments; leave it out only if the
   project has no Rust (a Cargo.toml it doesn't name fails the run, because
   `npm test` runs every test the project has).

     npm test                  every test
     npm test -- --all         every line, passes included
     npm test -- --only node   one kind (node or rust), while working

   In order:
     1. Earlier runs' private Temp folders that were never cleaned up (the run
        was stopped part way) are named and deleted.
     2. Each step runs with quiet output (quiet-tests.mjs), its Temp pointed at
        this run's private folder, while a watcher notes every process it
        starts (leftovers.mjs).
     3. Anything still running from the tests is named, ended and waited for.
        A build tool's helper (VCTIP.EXE from a Rust build) is ended too, but
        doesn't fail the run: the build started it, not a test.
     4. Anything left in the private Temp folder is named and deleted.
   A failing step, a leftover of either kind, or a run where nothing passed
   fails the whole run. A leftover that can't be removed says so.
   ========================================================================== */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runQuiet } from "./quiet-tests.mjs";
import {
  privateTemp,
  processLeftovers,
  removeTemp,
  staleRuns,
  stopTree,
  tempLeftovers,
  watchProcesses,
  withTemp,
  listProcesses,
  isBuildHelper,
} from "./leftovers.mjs";

/** Folders where a project's Cargo.toml usually is. */
const RUST_HOMES = [".", "src-tauri", "rust"];

/**
 * The steps to run for the project at `root`, from its package.json, or an
 * { error } saying what is wrong with the setup.
 */
export function planSteps(root, only = null) {
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  } catch (e) {
    return { error: `could not read package.json: ${e.message}` };
  }
  const cfg = pkg.rblibraryTests;
  if (!cfg || !Array.isArray(cfg.node) || cfg.node.length === 0) {
    return { error: 'package.json needs "rblibraryTests": { "node": [test file patterns] }' };
  }
  const rustDir = cfg.rust?.dir;
  const unnamed = RUST_HOMES.find(
    (d) => fs.existsSync(path.join(root, d, "Cargo.toml")) && path.normalize(d) !== path.normalize(rustDir ?? "\0"),
  );
  if (unnamed && !rustDir) {
    return {
      error: `${path.join(unnamed, "Cargo.toml")} exists, but "rblibraryTests" has no "rust" step, so its tests would never run`,
    };
  }
  const steps = [];
  if (only !== "rust") steps.push({ name: "node", cwd: root, command: "node", args: ["--test", ...cfg.node] });
  if (rustDir && only !== "node") {
    steps.push({ name: "rust", cwd: path.join(root, rustDir), command: "cargo", args: ["test", ...(cfg.rust.args ?? [])] });
  }
  if (steps.length === 0) return { error: `--only ${only}: this project has no ${only} tests` };
  return { steps };
}

const say = (msg) => process.stderr.write(`${msg}\n`);

/** Runs the project's tests. Resolves with the exit code. */
export async function runTests({ root = process.cwd(), all = false, only = null } = {}) {
  const plan = planSteps(root, only);
  if (plan.error) {
    say(`rblibrary-test: ${plan.error}`);
    return 1;
  }
  let failed = false;

  for (const stale of staleRuns()) {
    const err = removeTemp(stale);
    say(err ? `An earlier test run's Temp folder could not be deleted: ${stale} (${err})` : `Deleted an earlier test run's leftover Temp folder: ${stale}`);
  }

  const before = listProcesses();
  const temp = privateTemp();
  const env = withTemp(process.env, temp);
  delete env.NODE_TEST_CONTEXT; // set when this runs inside another node --test; stops the inner run reporting
  const watcher = watchProcesses({ before });
  let passed = 0;
  try {
    if (!(await watcher.ready)) {
      say("Windows would not track the tests' processes, so one that was orphaned within a second could be left running unnoticed.");
    }
    for (const step of plan.steps) {
      const r = await runQuiet(step.command, step.args, { all, env, cwd: step.cwd, onStart: (c) => watcher.add(c.pid) });
      passed += r.passed;
      if (r.code !== 0) failed = true;
    }
  } finally {
    const seen = await watcher.stop();
    // A moment for anything that was already closing to finish closing.
    await new Promise((r) => setTimeout(r, 300));
    const left = processLeftovers({ after: listProcesses(), seen, before, tempDir: temp });
    for (const p of left.filter(isBuildHelper)) {
      const gone = await stopTree(p.pid);
      say(gone ? `Ended a build tool's helper it leaves running: ${p.cmd.slice(0, 200)}` : `A build tool's helper could not be ended: ${p.pid} ${p.cmd.slice(0, 200)}`);
      if (!gone) failed = true;
    }
    const running = left.filter((p) => !isBuildHelper(p));
    if (running.length) {
      failed = true;
      say(`\nTHE TESTS LEFT ${running.length} PROCESS${running.length === 1 ? "" : "ES"} RUNNING, now ended:`);
      for (const p of running) {
        const gone = await stopTree(p.pid);
        say(`  ${p.pid} ${p.cmd.slice(0, 200)}${gone ? "" : "   <- STILL RUNNING, could not end it"}`);
      }
      say("Find the test that starts it, and have it stop the whole process tree in a finally or after hook.");
    }
    const inTemp = tempLeftovers(temp);
    if (inTemp.length) {
      failed = true;
      say(`\nTHE TESTS LEFT ${inTemp.length} THING${inTemp.length === 1 ? "" : "S"} IN TEMP, now deleted:`);
      for (const n of inTemp) say(`  ${n}`);
      say("Find the test that makes it, and have it delete it in a finally or after hook.");
    }
    const err = removeTemp(temp);
    if (err) {
      failed = true;
      say(`\nThis run's Temp folder could not be deleted: ${temp} (${err})`);
    }
  }
  if (!failed && passed === 0) {
    say("\nTESTS FAILED: no test passed, so nothing was checked");
    failed = true;
  }
  if (failed && plan.steps.length > 1) say("\nTESTS FAILED (see above)");
  return failed ? 1 : 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const argv = process.argv.slice(2);
  const at = argv.indexOf("--only");
  const only = at >= 0 ? argv[at + 1] : null;
  if (only !== null && only !== "node" && only !== "rust") {
    say("rblibrary-test: --only takes node or rust");
    process.exitCode = 1;
  } else {
    runTests({ all: argv.includes("--all"), only }).then((code) => {
      process.exitCode = code;
    });
  }
}
