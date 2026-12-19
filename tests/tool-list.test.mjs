/* =============================================================================
   THE TOOL LIST
   -----------------------------------------------------------------------------
   src/tool-list.ts: sorting, showing and hiding, grouping, the Blades order,
   moving a tool, and bringing a stored list up to date. Behavior matches
   Swiss RB Knife's shell.ts and sidebar-edit.ts, where these came from.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import {
  BLADE_COUNT,
  bladeFor,
  bladeOrderedKeys,
  freshSidebarItems,
  normalizeSidebarItems,
  normalizeSidebarSort,
  placeOf,
  shownGroups,
  sortSidebarItems,
  withAllShown,
  withMove,
  withShown,
  withUsage,
} from "../src/tool-list.ts";

const TOOLS = [
  { key: "work/kanban", label: "Kanban", icon: "" },
  { key: "money/budget", label: "Budget", icon: "" },
  { key: "work/timer", label: "Countdown", icon: "" },
  { key: "money/alpha", label: "Alpha", icon: "" },
  { key: "calc/rng", label: "RNG", icon: "" },
];
const GROUPS = [
  { id: "money", label: "Money" },
  { id: "work", label: "Work" },
  { id: "calc", label: "Calculators" },
];
const keys = (items) => items.map((it) => it.key);

test("a fresh list shows every tool in Classic order, and is a new array each time", () => {
  const a = freshSidebarItems(TOOLS);
  assert.deepEqual(keys(a), TOOLS.map((t) => t.key));
  assert.ok(a.every((it) => it.pinned));
  a[0].pinned = false;
  assert.equal(freshSidebarItems(TOOLS)[0].pinned, true);
});

test("each sort orders shown and hidden tools separately, shown first", () => {
  let items = withShown(freshSidebarItems(TOOLS), "money/alpha", false);
  assert.deepEqual(keys(sortSidebarItems(TOOLS, items, "az")), ["money/budget", "work/timer", "work/kanban", "calc/rng", "money/alpha"]);
  assert.deepEqual(keys(sortSidebarItems(TOOLS, items, "za")).slice(0, 4), ["calc/rng", "work/kanban", "work/timer", "money/budget"]);
  items = sortSidebarItems(TOOLS, items, "za");
  assert.deepEqual(keys(sortSidebarItems(TOOLS, items, "classic")), ["work/kanban", "money/budget", "work/timer", "calc/rng", "money/alpha"]);
  assert.equal(sortSidebarItems(TOOLS, items, "custom"), items);
});

test("Most Recent and Most Used rank by use, and tools never opened fall back to A-Z", () => {
  let items = freshSidebarItems(TOOLS);
  items = withUsage(items, "calc/rng", 100);
  items = withUsage(items, "work/kanban", 200);
  items = withUsage(items, "calc/rng", 300);
  assert.deepEqual(keys(sortSidebarItems(TOOLS, items, "recent")).slice(0, 3), ["calc/rng", "work/kanban", "money/alpha"]);
  assert.deepEqual(keys(sortSidebarItems(TOOLS, items, "used")).slice(0, 3), ["calc/rng", "work/kanban", "money/alpha"]);
  assert.equal(items.find((it) => it.key === "calc/rng").useCount, 2);
});

test("hiding moves a tool to the end of the hidden run, showing to the end of the shown run", () => {
  let items = freshSidebarItems(TOOLS);
  items = withShown(items, "work/kanban", false);
  items = withShown(items, "money/budget", false);
  assert.deepEqual(keys(items), ["work/timer", "money/alpha", "calc/rng", "work/kanban", "money/budget"]);
  items = withShown(items, "money/budget", true);
  assert.deepEqual(keys(items), ["work/timer", "money/alpha", "calc/rng", "money/budget", "work/kanban"]);
  assert.equal(withShown(items, "money/budget", true), items, "no change gives the same list back");
  assert.equal(withShown(items, "nope/nope", false), items);
});

test("Unhide All shows the hidden tools after the shown ones, in their order", () => {
  let items = withShown(withShown(freshSidebarItems(TOOLS), "money/budget", false), "work/kanban", false);
  items = withAllShown(items);
  assert.ok(items.every((it) => it.pinned));
  assert.deepEqual(keys(items).slice(-2), ["money/budget", "work/kanban"]);
});

test("grouping partitions the shown order without changing it, and an empty group gets no heading", () => {
  let items = withShown(freshSidebarItems(TOOLS), "calc/rng", false);
  assert.deepEqual(shownGroups(GROUPS, items, false), [{ label: null, id: null, keys: ["work/kanban", "money/budget", "work/timer", "money/alpha"] }]);
  assert.deepEqual(shownGroups(GROUPS, items, true), [
    { label: "Money", id: "money", keys: ["money/budget", "money/alpha"] },
    { label: "Work", id: "work", keys: ["work/kanban", "work/timer"] },
  ]);
});

test("Blades colors follow the order drawn, hidden tools after, and wrap every five", () => {
  const tools = [...TOOLS, { key: "calc/six", label: "Six", icon: "" }];
  let items = withShown(freshSidebarItems(tools), "money/budget", false);
  const flat = bladeOrderedKeys(tools, GROUPS, items, false);
  assert.deepEqual(flat, ["work/kanban", "work/timer", "money/alpha", "calc/rng", "calc/six", "money/budget"]);
  assert.equal(bladeFor("work/kanban", flat), 1);
  assert.equal(bladeFor("calc/six", flat), BLADE_COUNT);
  assert.equal(bladeFor("money/budget", flat), 1, "the sixth wraps round to the first color");
  // Grouped, the colors follow the grouped order, which is the bug SRBK fixed.
  const grouped = bladeOrderedKeys(tools, GROUPS, items, true);
  assert.deepEqual(grouped.slice(0, 3), ["money/alpha", "work/kanban", "work/timer"]);
  // A tool the stored list lacks still gets a color.
  assert.ok(bladeOrderedKeys(tools, GROUPS, items.slice(1), false).includes("work/kanban"));
});

test("a stored list is cleaned, renamed and brought up to date", () => {
  const raw = [
    { key: "old/budget", pinned: true, useCount: 4 },
    { key: "work/kanban", pinned: false },
    { key: "work/kanban", pinned: true },
    { key: "gone/tool", pinned: true },
    { key: 5, pinned: true },
    null,
    { key: "calc/rng", pinned: "yes" },
  ];
  const items = normalizeSidebarItems(TOOLS, raw, (k) => (k === "old/budget" ? "money/budget" : k));
  // Renamed and kept its count; the first of a repeat wins; junk dropped.
  assert.equal(items.find((it) => it.key === "money/budget").useCount, 4);
  assert.equal(items.find((it) => it.key === "work/kanban").pinned, false);
  assert.equal(items.length, TOOLS.length);
  assert.ok(!items.some((it) => it.key === "gone/tool"));
  assert.deepEqual(normalizeSidebarItems(TOOLS, "junk").map((it) => it.key), TOOLS.map((t) => t.key));
});

test("a tool added since the list was saved lands beside its Classic neighbor, not at the end", () => {
  const saved = [
    { key: "calc/rng", pinned: true },
    { key: "work/kanban", pinned: true },
    { key: "money/alpha", pinned: true },
    { key: "money/budget", pinned: false },
  ];
  // work/timer comes after money/budget in Classic order, but budget is
  // hidden, so it lands after the nearest shown one before it: kanban.
  assert.deepEqual(keys(normalizeSidebarItems(TOOLS, saved)), ["calc/rng", "work/kanban", "work/timer", "money/alpha", "money/budget"]);
  // The first tool of all, missing, goes to the very top.
  assert.equal(normalizeSidebarItems(TOOLS, saved.slice(0, 1).concat(saved.slice(2)))[0].key, "work/kanban");
});

test("a stored sort mode is checked", () => {
  assert.equal(normalizeSidebarSort("used"), "used");
  assert.equal(normalizeSidebarSort("custom"), "custom");
  assert.equal(normalizeSidebarSort("sideways"), "classic");
  assert.equal(normalizeSidebarSort(undefined), "classic");
});

test("moving a tool shifts it among the shown tools, and never past either end", () => {
  const items = withShown(freshSidebarItems(TOOLS), "calc/rng", false);
  assert.deepEqual(keys(withMove(items, "work/timer", -1, false)), ["work/kanban", "work/timer", "money/budget", "money/alpha", "calc/rng"]);
  assert.equal(withMove(items, "work/kanban", -1, false), items);
  assert.equal(withMove(items, "money/alpha", 1, false), items, "the hidden run is not somewhere to move to");
  assert.equal(withMove(items, "calc/rng", -1, false), items, "a hidden tool doesn't move");
  assert.deepEqual(placeOf(items, "work/timer", false), { at: 3, of: 4 });
});

test("with grouping on, a tool moves within its group and stops at its edge", () => {
  const items = freshSidebarItems(TOOLS);
  // Work: kanban, timer. Budget sits between them in the flat list.
  const moved = withMove(items, "work/timer", -1, true);
  assert.deepEqual(keys(moved).filter((k) => k.startsWith("work/")), ["work/timer", "work/kanban"]);
  assert.equal(withMove(moved, "work/timer", -1, true), moved, "already first in its group");
  assert.deepEqual(placeOf(moved, "work/timer", true), { at: 1, of: 2 });
  assert.equal(withMove(items, "calc/rng", -1, true), items, "alone in its group");
});
