/* =============================================================================
   THE SNAPSHOT LISTS
   -----------------------------------------------------------------------------
   src/snapshot-list.ts run for real against the stand-in page: what each list
   shows, what Restore does, how it's named for a screen reader, and where focus
   goes when the list is redrawn under it.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./_fake-dom.mjs";

const page = installFakeDom();
const { renderToolBackups, renderDbBackups, SNAPSHOT_STATUS_ID } = await import("../src/snapshot-list.ts");
const { formatFileTimestamp } = await import("../src/format.ts");
const { ANNOUNCE_DELAY_MS } = await import("../src/a11y.ts");

const said = () => new Promise((r) => setTimeout(() => r(page.document.getElementById(SNAPSHOT_STATUS_ID)?.textContent), ANNOUNCE_DELAY_MS + 20));
const settle = () => new Promise((r) => setTimeout(r, 0));

function host() {
  const h = page.document.createElement("div");
  page.body.replaceChildren(h);
  return h;
}

const NEWER = "2026-09-02_14-00-00";
const OLDER = "2026-09-01_09-00-00";

test("a tool's list is newest first, shows only labeled kinds, and names each Restore", async () => {
  const h = host();
  const summary = page.document.createElement("span");
  const restored = [];
  await renderToolBackups({
    host: h,
    summary,
    list: async () => [
      { name: NEWER, files: [{ file: "data.json.bak", kind: "data", bytes: 2048 }, { file: "draft.json.bak", kind: "draft", bytes: 5 }] },
      { name: OLDER, files: [{ file: "draft.json.bak", kind: "draft", bytes: 5 }] },
    ],
    labels: { data: "Entries" },
    onRestore: (entry, snap) => void restored.push(`${entry.kind}@${snap.name}`),
  });

  assert.equal(summary.textContent, "1 kept", "a snapshot with nothing offered was counted");
  const groups = h.querySelectorAll(".tool-backup-group");
  assert.equal(groups.length, 1);
  assert.equal(groups[0].getAttribute("role"), "group");
  assert.equal(groups[0].getAttribute("aria-label"), `${formatFileTimestamp(NEWER)}, newest`);
  assert.equal(h.querySelector(".setup-item-retired-badge").getAttribute("aria-hidden"), "true");
  assert.equal(h.querySelector(".tool-backup-size").textContent, "2.0 KB");

  const btn = h.querySelector("button");
  assert.equal(btn.getAttribute("aria-label"), `Restore Entries from ${formatFileTimestamp(NEWER)}`);
  btn.click();
  await settle();
  assert.deepEqual(restored, [`data@${NEWER}`]);
});

test("an empty list and an unreadable one each say so", async () => {
  const h = host();
  const summary = page.document.createElement("span");
  await renderToolBackups({ host: h, summary, list: async () => [], labels: { data: "Entries" }, onRestore: () => {} });
  assert.equal(summary.textContent, "none yet");
  assert.match(h.querySelector("p").textContent, /^No snapshots yet/);

  await renderToolBackups({ host: h, summary, list: async () => { throw "denied"; }, labels: {}, onRestore: () => {} });
  assert.equal(summary.textContent, "unavailable");
  assert.equal(h.querySelector("p").textContent, "Couldn't read the snapshot folder: denied");
});

test("a database restore puts it back, redraws, says so, and keeps focus in the list", async () => {
  const h = host();
  const asked = [];
  let redrawn = 0;
  const opts = {
    host: h,
    label: "Games and scores",
    note: "Hourly, not per save.",
    list: async () => [{ name: NEWER, bytes: 10 }, { name: OLDER, bytes: 9 }],
    restore: async (name) => void asked.push(name),
    onRestored: () => void redrawn++,
  };
  await renderDbBackups(opts);
  assert.equal(h.querySelector("p").textContent, "Hourly, not per save.");
  const buttons = h.querySelectorAll("button");
  assert.equal(buttons.length, 2);
  assert.equal(buttons[1].getAttribute("aria-label"), `Restore Games and scores from ${formatFileTimestamp(OLDER)}`);

  buttons[1].click();
  assert.equal(buttons[1].disabled, true, "a second press could restore twice");
  await settle();
  await settle();
  assert.deepEqual(asked, [OLDER]);
  assert.equal(redrawn, 1);
  assert.equal(page.document.activeElement, h.querySelector("button"), "focus fell to the page");
  assert.equal(await said(), `Restored Games and scores from ${formatFileTimestamp(OLDER)}.`);
});

test("a database restore that fails says why, out loud", async () => {
  const h = host();
  await renderDbBackups({
    host: h,
    label: "Games",
    list: async () => [{ name: NEWER, bytes: 1 }],
    restore: async () => { throw "That snapshot was taken by a newer version of the app."; },
    onRestored: () => {},
  });
  const btn = h.querySelector("button");
  btn.click();
  await settle();
  await settle();
  const alert = h.querySelectorAll("p").find((p) => p.getAttribute("role") === "alert");
  assert.equal(alert?.textContent, "Couldn't restore that snapshot: That snapshot was taken by a newer version of the app.");
  assert.equal(btn.disabled, false);
});
