/* =============================================================================
   THE DATA FOLDER CHECK, AND THE SIZE AND TIMESTAMP HELPERS
   -----------------------------------------------------------------------------
   src/data-version.ts: what freezes and what doesn't, the startup question it
   asks, and that it waits for an answer. Plus src/format.ts.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";

const { checkDataFolder, showDataFolderGate, resetDataFolderCheck } = await import("../src/data-version.ts");
const { formatBytes, formatDataSize, formatFileTimestamp } = await import("../src/format.ts");

async function check(status) {
  resetDataFolderCheck();
  const frozen = [];
  const errors = [];
  const result = await checkDataFolder({
    appName: "Test App",
    status: typeof status === "function" ? status : async () => status,
    freeze: (m) => frozen.push(m),
    onError: (e) => errors.push(e),
  });
  return { result, frozen, errors };
}

test("a fresh or older folder is left writable and asks nothing", async () => {
  for (const state of ["fresh", "ok"]) {
    const { frozen } = await check({ state, found: 1, supported: 2 });
    assert.deepEqual(frozen, []);
    let asked = false;
    await showDataFolderGate({ confirm: () => (asked = true), quit: () => {} });
    assert.equal(asked, false, `${state} asked a question`);
  }
});

test("a newer folder is frozen, named, and the question waits for an answer", async () => {
  const { frozen } = await check({ state: "newer", found: 3, supported: 2 });
  assert.equal(frozen.length, 1);
  assert.match(frozen[0], /newer version of Test App \(format 3, this build understands 2\)/);

  let quit = false;
  let asked;
  let done = false;
  const gate = showDataFolderGate({ confirm: (o, yes) => (asked = { o, yes }), quit: () => (quit = true) }).then(() => (done = true));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(asked.o.confirmLabel, "Close Test App");
  assert.match(asked.o.message, /in format 3, and this build reads format 2/);
  assert.equal(done, false);
  asked.yes();
  await gate;
  assert.equal(quit, true);
});

test("dismissing the question leaves the app open, read-only", async () => {
  await check({ state: "unreadable", found: null, supported: 2 });
  let quit = false;
  await showDataFolderGate({ confirm: (o) => o.reopen(), quit: () => (quit = true) });
  assert.equal(quit, false);
});

test("an unreadable stamp freezes too, naming the file", async () => {
  const { frozen } = await check({ state: "unreadable", found: null, supported: 2 });
  assert.match(frozen[0], /app\/data-version\.json/);
});

test("a check that can't run carries on, and is reported", async () => {
  const { result, frozen, errors } = await check(async () => { throw new Error("no back end"); });
  assert.equal(result, null);
  assert.deepEqual(frozen, []);
  assert.equal(errors.length, 1);
});

test("sizes and timestamps read the way they always have", () => {
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(2048), "2.0 KB");
  assert.equal(formatBytes(3 * 1024 * 1024), "3.00 MB");
  assert.equal(formatDataSize(0), "0 B");
  assert.equal(formatDataSize(1536), "1.50 KB");
  assert.equal(formatDataSize(5 * 1024 ** 3), "5.00 GB");
  assert.equal(formatFileTimestamp("not a stamp"), "not a stamp");
  assert.equal(formatFileTimestamp("2026-09-01_14-05-00"), new Date(2026, 8, 1, 14, 5, 0).toLocaleString());
});
