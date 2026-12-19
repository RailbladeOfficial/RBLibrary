/* =============================================================================
   QUIET TEST OUTPUT
   -----------------------------------------------------------------------------
   Runs a test command and hides only the lines saying one test passed. All of
   the tests still run, and everything else is printed as it arrives: failures,
   skipped and ignored tests, warnings, crashes and the totals. An unknown line
   is always shown, so a format change makes this noisy, never misleading.

   run-tests.mjs (`npm test` in every app) runs each step through runQuiet().
   It can also be run on its own:

     node node_modules/rblibrary/testing/quiet-tests.mjs node --test "tests/*.test.mjs"
     ... --all        shows every line

   The exit code is the test command's own. A run that "succeeds" without
   passing a single test fails here, because nothing was checked.
   ========================================================================== */

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const PASSED = [
  /^\s*✔ .* \([\d.]+ms\)$/, // node --test
  /^test .* \.\.\. ok$/, // cargo test
  /^\s+(Compiling|Downloading|Downloaded) \S+/, // cargo build progress
];

/** True for a line that only says a test passed or a crate is building. */
export const isNoise = (line) => PASSED.some((re) => re.test(line));

/** Tests passed according to a totals line, or 0 for any other line. */
export function passedIn(line) {
  const m = line.match(/^ℹ pass (\d+)$/) ?? line.match(/^test result: .*?(\d+) passed;/);
  return m ? Number(m[1]) : 0;
}

/**
 * Runs one test command with quiet output. Resolves once it has exited, with
 * its exit code (non-zero also when it could not start, or passed nothing),
 * how many tests passed, and its process id (run-tests.mjs uses the id to find
 * anything the tests left running).
 *
 * `onStart` is called with the child the moment it exists, so a caller can
 * start watching its process tree before the first test runs.
 */
export function runQuiet(command, args, { all = false, env = process.env, cwd = process.cwd(), onStart } = {}) {
  return new Promise((resolve) => {
    let passed = 0;
    let failedToStart = false;
    const child = spawn(command === "node" ? process.execPath : command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env,
      cwd,
    });
    onStart?.(child);
    const show = (stream, out) =>
      createInterface({ input: stream, crlfDelay: Infinity }).on("line", (line) => {
        passed += passedIn(line);
        if (all || !isNoise(line)) out.write(`${line}\n`);
      });
    show(child.stdout, process.stdout);
    show(child.stderr, process.stderr);
    child.on("error", (e) => {
      failedToStart = true;
      console.error(`quiet-tests: could not run ${command}: ${e.message}`);
    });
    child.on("close", (code, signal) => {
      let exit = code ?? 1;
      if (failedToStart) exit = 1;
      else if (code !== 0) {
        console.error(`\nTESTS FAILED (${signal ? `stopped by ${signal}` : `exit code ${code}`})`);
        exit = code || 1;
      } else if (passed === 0) {
        console.error("\nTESTS FAILED: no test passed, so nothing was checked");
        exit = 1;
      }
      resolve({ code: exit, passed, pid: child.pid });
    });
  });
}

async function main(argv) {
  const all = argv.includes("--all");
  const [command, ...args] = argv.filter((a) => a !== "--all");
  if (!command) {
    console.error("quiet-tests: no test command given");
    process.exitCode = 1;
    return;
  }
  const { code } = await runQuiet(command, args, { all });
  process.exitCode = code;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
