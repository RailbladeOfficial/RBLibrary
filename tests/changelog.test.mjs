/* =============================================================================
   WHAT'S NEW
   -----------------------------------------------------------------------------
   src/changelog.ts against the stand-in page. The bugs these guard:
   - counting tools instead of lines (one line over four tools looked bigger
     than ten under one), and a single-string tool counted by its length;
   - a closed release read out by a screen reader, or a toggle that doesn't
     say whether it's open.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();
const { renderChangelog, resetChangelog, countChanges, countRelease } = await import("../src/changelog.ts");

const RELEASES = [
  { version: "0.9.0", date: "2026-12-17", changes: { features: { Kanban: ["a", "b"], Budget: "one line" }, bugfixes: { App: ["c"] } } },
  { version: "0.8.0", date: "2026-11-01", changes: { improvements: { Timer: ["d"] } } },
];

test("changes are counted by line, and a single string is one line", () => {
  assert.equal(countChanges({ A: ["x", "y"], B: "a long single line" }), 3);
  assert.equal(countChanges(undefined), 0);
  assert.equal(countRelease(RELEASES[0]), 4);
});

function draw() {
  const body = el("div", { id: "changelogBody" });
  page.body.appendChild(body);
  renderChangelog(body, RELEASES);
  return body;
}

test("each release is a heading with its version, date and count", () => {
  const body = draw();
  const blocks = body.querySelectorAll(".changelog-version-block");
  assert.equal(blocks.length, 2);
  const head = blocks[0].querySelector(".changelog-version-header");
  assert.equal(head.getAttribute("role"), "heading");
  assert.equal(head.getAttribute("aria-level"), "3");
  assert.equal(blocks[0].querySelector(".changelog-version-number").textContent, "v0.9.0");
  assert.equal(blocks[0].querySelector(".changelog-version-date").textContent, "2026-12-17");
  assert.equal(blocks[0].querySelector(".changelog-version-count").textContent, "(4)");
  assert.equal(blocks[0].querySelector(".changelog-version-count").title, "4 changes in this release");
  assert.equal(blocks[1].querySelector(".changelog-version-count").title, "1 change in this release");
  const groups = blocks[0].querySelectorAll(".changelog-category");
  assert.deepEqual(groups.map((g) => g.className), ["changelog-category features", "changelog-category bugfixes"], "empty groups are left out, the rest in order");
  assert.equal(groups[0].querySelector(".changelog-category-count").textContent, "(3)");
  assert.deepEqual(groups[0].querySelectorAll(".changelog-tool-label").map((l) => l.textContent), ["Kanban", "Budget"]);
  assert.deepEqual(groups[0].querySelectorAll(".changelog-item").map((l) => l.textContent), ["a", "b", "one line"]);
});

test("only the newest starts open; a closed one is inert and says so", () => {
  const body = draw();
  const [first, second] = body.querySelectorAll(".changelog-version-block");
  const toggle = (b) => b.querySelector(".changelog-toggle-btn");
  const content = (b) => b.querySelector(".changelog-version-content");
  assert.equal(toggle(first).getAttribute("aria-expanded"), "true");
  assert.equal(toggle(first).getAttribute("aria-label"), "Changes in v0.9.0");
  assert.equal(toggle(first).getAttribute("aria-controls"), content(first).id);
  assert.equal(toggle(first).getAttribute("type"), "button");
  assert.ok(!content(first).hasAttribute("inert"));
  assert.ok(second.classList.contains("collapsed"));
  assert.ok(toggle(second).classList.contains("rotated"));
  assert.equal(toggle(second).getAttribute("aria-expanded"), "false");
  assert.ok(content(second).hasAttribute("inert"));
});

test("the toggle (or the header) opens and closes a release, and reset puts it back", () => {
  const body = draw();
  const [first, second] = body.querySelectorAll(".changelog-version-block");
  second.querySelector(".changelog-toggle-btn").click(); // bubbles to the header
  assert.ok(!second.classList.contains("collapsed"));
  assert.equal(second.querySelector(".changelog-toggle-btn").getAttribute("aria-expanded"), "true");
  assert.ok(!second.querySelector(".changelog-version-content").hasAttribute("inert"));

  first.querySelector(".changelog-version-header").click();
  page.flushFrames(); // closing waits a frame for its animation's start height
  assert.ok(first.classList.contains("collapsed"));
  assert.ok(first.querySelector(".changelog-version-content").hasAttribute("inert"));

  resetChangelog(body);
  assert.ok(!first.classList.contains("collapsed"));
  assert.ok(second.classList.contains("collapsed"));
  assert.equal(second.querySelector(".changelog-toggle-btn").getAttribute("aria-expanded"), "false");
});

test("drawing again replaces what was there", () => {
  const body = draw();
  renderChangelog(body, RELEASES.slice(1));
  assert.equal(body.querySelectorAll(".changelog-version-block").length, 1);
  // Its one release is the newest now, so it's open.
  assert.equal(body.querySelector(".changelog-toggle-btn").getAttribute("aria-expanded"), "true");
});
