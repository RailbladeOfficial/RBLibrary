/* =============================================================================
   THE DATA TAB
   -----------------------------------------------------------------------------
   src/data-tab.ts run for real against the stand-in page, the way a person
   uses it: open the tab, export, import and say yes or no, discard, and the
   message at the next launch. The back end is a set of fakes that record what
   was asked of them.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./_fake-dom.mjs";

const page = installFakeDom();
const { createDataTab, showImportResult, describeExportDate, DATA_TAB_STATUS_ID } = await import("../src/data-tab.ts");
const { ANNOUNCE_DELAY_MS } = await import("../src/a11y.ts");

const $ = (id) => page.document.getElementById(id);
const settle = () => new Promise((r) => setTimeout(r, 0));
const said = () => new Promise((r) => setTimeout(() => r($(DATA_TAB_STATUS_ID).textContent), ANNOUNCE_DELAY_MS + 20));

function setup({ byClosing = false, ...over } = {}) {
  const host = page.document.createElement("div");
  host.id = "settingsTabData";
  page.body.replaceChildren(host);
  const calls = [];
  const flashes = [];
  const confirms = [];
  const state = { waiting: false, staged: { fileCount: 3, totalBytes: 2048, exportedAt: "2026-12-01T10:00:00Z", appVersion: "1.0.0" } };
  const commands = {
    summary: async () => ({ fileCount: 1, totalBytes: 1024, path: "C:\\data" }),
    waiting: async () => state.waiting,
    exportData: async () => (calls.push("export"), "D:\\out.zip"),
    importData: async () => (calls.push("import"), (state.waiting = true), state.staged),
    restart: async () => void calls.push("restart"),
    discard: async () => (calls.push("discard"), (state.waiting = false)),
    openFolder: async (p) => void calls.push(`open ${p}`),
    ...over,
  };
  const tab = createDataTab({
    host,
    commands,
    flash: (msg, kind) => flashes.push({ msg, kind }),
    confirm: (opts, yes) => confirms.push({ opts, yes }),
    applyByClosing: byClosing,
    exportInfo: "Custom export words.",
    footnote: "CSV importers live in their tools.",
  });
  return { host, tab, calls, flashes, confirms, state };
}

test("the tab is built with the ids the app's markup had, and every control is a named button", async () => {
  const { host } = setup();
  for (const id of ["dataFolderSummary", "dataFolderOpenBtn", "dataFolderPath", "dataExportBtn", "dataImportBtn", "dataImportPending", "dataImportPendingBadge", "dataImportDiscardBtn", "dataImportRestartBtn"]) {
    assert.ok($(id), `${id} is missing`);
  }
  for (const btn of host.querySelectorAll("button")) {
    assert.equal(btn.type, "button", "a button would submit a form");
    assert.ok(btn.getAttribute("aria-label") || btn.textContent, "a button has no name");
  }
  const infos = host.querySelectorAll(".info-trigger-btn");
  assert.deepEqual(infos.map((b) => b.getAttribute("aria-label")), ["About Export Data", "About Import Data"]);
  assert.equal(infos[0].dataset.tooltip, "Custom export words.");
  assert.equal($("dataImportPending").style.display, "none", "the pending row shows with nothing staged");
  assert.ok(host.querySelectorAll("p").some((p) => p.textContent === "CSV importers live in their tools."));
});

test("opening the tab says what the folder holds and where, and opens it", async () => {
  const { tab, calls } = setup();
  tab.refresh();
  await settle();
  assert.equal($("dataFolderSummary").textContent, "1 file · 1.00 KB");
  assert.equal($("dataFolderPath").textContent, "C:\\data");
  $("dataFolderOpenBtn").click();
  await settle();
  assert.deepEqual(calls, ["open C:\\data"]);
});

test("a folder that can't be measured says so rather than showing nothing", async () => {
  const { tab } = setup({ summary: async () => { throw new Error("locked"); } });
  tab.refresh();
  await settle();
  assert.equal($("dataFolderSummary").textContent, "could not be read");
});

test("export says where it went, and a closed dialog says nothing", async () => {
  const { flashes } = setup();
  $("dataExportBtn").click();
  assert.equal($("dataExportBtn").disabled, true, "a second press could open a second dialog");
  assert.equal($("dataExportBtn").getAttribute("aria-busy"), "true");
  await settle();
  assert.deepEqual(flashes, [{ msg: "Exported your data to D:\\out.zip", kind: "success" }]);
  assert.equal($("dataExportBtn").disabled, false);
  assert.equal($("dataExportBtn").textContent, "Export");

  const quiet = setup({ exportData: async () => null });
  $("dataExportBtn").click();
  await settle();
  assert.equal(quiet.flashes.length, 0);
});

test("import asks first, and yes restarts to apply it", async () => {
  const { confirms, calls } = setup();
  $("dataImportBtn").click();
  await settle();
  assert.equal(confirms.length, 1);
  const { opts, yes } = confirms[0];
  assert.equal(opts.title, "Replace all of your data?");
  assert.match(opts.message, /3 files \(2\.00 KB\), exported from version 1\.0\.0, taken on /);
  assert.match(opts.message, /The app restarts to apply it\./);
  assert.equal(opts.confirmLabel, "Replace and Restart");
  assert.deepEqual(calls, ["import"], "anything but unpacking happened before the answer");
  yes();
  await settle();
  assert.deepEqual(calls, ["import", "restart"]);
});

test("saying no leaves the staged copy shown, announced, and discardable", async () => {
  const { calls, confirms, flashes } = setup();
  $("dataImportBtn").click();
  await settle();
  await settle();
  assert.equal($("dataImportPending").style.display, "");
  assert.equal($("dataImportPendingBadge").textContent, "unpacked, not applied");
  assert.match(await said(), /waiting to apply/);

  $("dataImportDiscardBtn").click();
  assert.equal(confirms[1].opts.title, "Discard the staged import?");
  confirms[1].yes();
  await settle();
  await settle();
  assert.deepEqual(calls, ["import", "discard"]);
  assert.equal($("dataImportPending").style.display, "none");
  assert.equal(page.document.activeElement, $("dataImportBtn"), "focus fell to the page with the row");
  assert.equal(flashes.at(-1).msg, "Staged import discarded.");
});

test("an archive refused while unpacking is said, and nothing is asked", async () => {
  const { confirms, flashes } = setup({ importData: async () => { throw "that archive was not exported by this app"; } });
  $("dataImportBtn").click();
  await settle();
  assert.equal(confirms.length, 0);
  assert.deepEqual(flashes, [{ msg: "Import failed: that archive was not exported by this app", kind: "error" }]);
  assert.equal($("dataImportBtn").disabled, false);
});

test("a dev build closes to apply, and says so", async () => {
  const { confirms } = setup({ byClosing: true });
  assert.equal($("dataImportRestartBtn").textContent, "Close to Apply");
  $("dataImportBtn").click();
  await settle();
  assert.equal(confirms[0].opts.confirmLabel, "Replace and Close");
  assert.match(confirms[0].opts.message, /npm run tauri dev/);
});

test("a restart that fails is said", async () => {
  const { flashes } = setup({ restart: async () => { throw "no staged import"; } });
  $("dataImportRestartBtn").click();
  await settle();
  assert.deepEqual(flashes, [{ msg: "Could not restart: no staged import", kind: "error" }]);
});

test("at the next launch, a success is a toast and a failure is a window to read", async () => {
  const flashes = [];
  const confirms = [];
  const deps = (result) => ({ takeResult: async () => result, flash: (m, k) => flashes.push({ m, k }), confirm: (o, yes) => confirms.push({ o, yes }) });

  await showImportResult(deps(null));
  await showImportResult(deps({ state: "applied", replaced: "C:\\old", message: "" }));
  assert.deepEqual(flashes, [{ m: "Your data was imported. The folder it replaced is kept at C:\\old", k: "success" }]);

  let done = false;
  const waiting = showImportResult(deps({ state: "failed", replaced: null, message: "Windows said no." })).then(() => (done = true));
  await settle();
  assert.equal(confirms[0].o.message, "Windows said no.");
  assert.equal(confirms[0].o.notice, true);
  assert.equal(done, false, "the next startup question would open on top of this one");
  confirms[0].yes();
  await waiting;
});

test("an export date that doesn't parse is left out", () => {
  assert.equal(describeExportDate("nonsense"), "");
  assert.match(describeExportDate("2026-12-01T10:00:00Z"), /^, taken on /);
});
