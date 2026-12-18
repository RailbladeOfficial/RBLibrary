/* =============================================================================
   THE GLOBAL ROWS
   -----------------------------------------------------------------------------
   src/global-menu.ts, which is pure: no page needed. The rows here are shaped
   like Swiss RB Knife's, which these rules were moved from.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import {
  GLOBAL_MENU_SORTS,
  createGlobalMenu,
  freshGlobalMenu,
  normalizeGlobalMenu,
  orderGlobalMenu,
} from "../src/global-menu.ts";

const DEFS = [
  { id: "about", label: "About…", defaultShown: true },
  { id: "settings", label: "App Settings…", defaultShown: true },
  { id: "view", label: "Toggle View (F11)", defaultShown: true },
  { id: "tt-end", label: "End Activity", tool: "tt", defaultShown: false, whenNote: "Shows while an activity is running" },
  { id: "kanban-add", label: "Add Task…", tool: "kanban", defaultShown: false },
  { id: "exit", label: "Exit The App…", defaultShown: true, last: true, danger: true },
];

const ids = (items) => items.map((it) => it.id);

test("the pinned row is last in every sort and every stored order", () => {
  const scrambled = [{ id: "exit", shown: true }, { id: "view", shown: true }, { id: "about", shown: true }];
  for (const sort of GLOBAL_MENU_SORTS) {
    const out = orderGlobalMenu(DEFS, normalizeGlobalMenu(DEFS, scrambled), sort);
    assert.equal(out.at(-1).id, "exit", sort);
  }
});

test("A-Z reads the names, not the ellipsis", () => {
  const defs = [
    { id: "b", label: "Ab…", defaultShown: true },
    { id: "a", label: "A…", defaultShown: true },
  ];
  assert.deepEqual(ids(orderGlobalMenu(defs, freshGlobalMenu(defs), "az")), ["a", "b"]);
  assert.deepEqual(ids(orderGlobalMenu(defs, freshGlobalMenu(defs), "za")), ["b", "a"]);
});

test("Classic is the order the app lists its rows in", () => {
  const shuffled = [...freshGlobalMenu(DEFS)].reverse();
  assert.deepEqual(ids(orderGlobalMenu(DEFS, shuffled, "classic")), ids(DEFS));
});

test("Custom keeps the stored order, the pinned row aside", () => {
  const stored = normalizeGlobalMenu(DEFS, [{ id: "exit" }, { id: "kanban-add" }, { id: "view" }, { id: "about" }, { id: "settings" }, { id: "tt-end" }]);
  assert.deepEqual(ids(orderGlobalMenu(DEFS, stored, "custom")), ["kanban-add", "view", "about", "settings", "tt-end", "exit"]);
});

test("a stored list keeps its order and choices, and gains rows it has never seen", () => {
  const stored = [
    { id: "settings", shown: false },
    { id: "about", shown: true },
    { id: "nonsense", shown: true },
    { id: "about", shown: false },
  ];
  const out = normalizeGlobalMenu(DEFS, stored);
  assert.deepEqual(ids(out), ["settings", "view", "tt-end", "kanban-add", "about", "exit"]);
  assert.equal(out.find((it) => it.id === "settings").shown, false, "a choice was lost");
  assert.equal(out.filter((it) => it.id === "about").length, 1, "a duplicate was kept");
  assert.ok(!out.some((it) => it.id === "nonsense"), "an unknown row was kept");
  // A row it had never seen goes after its Classic-order neighbor, at its default.
  assert.equal(ids(out).indexOf("view"), ids(out).indexOf("settings") + 1);
  assert.equal(out.find((it) => it.id === "kanban-add").shown, false);
  assert.equal(out.at(-1).id, "exit");
});

test("anything that isn't a list gives the fresh one", () => {
  for (const raw of [undefined, null, "x", 3, {}]) assert.deepEqual(normalizeGlobalMenu(DEFS, raw), freshGlobalMenu(DEFS));
});

/* ===== The rows in use ==================================================== */

function setup(overrides = {}) {
  let state = { items: freshGlobalMenu(DEFS), sort: "classic", keep: true };
  const ran = [];
  const tools = { tt: true, kanban: true };
  let running = false;
  let immersive = false;
  const menu = createGlobalMenu({
    defs: DEFS,
    actions: Object.fromEntries(DEFS.map((d) => [d.id, () => ran.push(d.id)])),
    load: () => state,
    save: (s) => (state = s),
    when: { "tt-end": () => running },
    toolOn: (t) => tools[t],
    toolLabel: (t) => ({ tt: "Time Tracker", kanban: "Kanban" })[t],
    keep: { id: "view", active: () => immersive, label: "Keep:", info: "i", note: "kept" },
    ...overrides,
  });
  return {
    menu,
    ran,
    tools,
    set: (s) => (state = { ...state, ...s }),
    get state() {
      return state;
    },
    running: (v) => (running = v),
    immersive: (v) => (immersive = v),
  };
}

const labels = (menu) => menu.items().map((i) => i.label);

test("the menu shows the shown rows, in order, the pinned one in danger", () => {
  const { menu } = setup();
  assert.deepEqual(labels(menu), ["About…", "App Settings…", "Toggle View (F11)", "Exit The App…"]);
  assert.equal(menu.items().at(-1).danger, true);
  assert.equal(menu.items()[0].danger, false);
});

test("a row runs its action", () => {
  const { menu, ran } = setup();
  menu.items()[1].onClick();
  assert.deepEqual(ran, ["settings"]);
});

test("a tool's row needs its tool, whatever its own switch says", () => {
  const t = setup();
  t.set({ items: t.state.items.map((it) => ({ ...it, shown: true })) });
  t.running(true);
  assert.ok(labels(t.menu).includes("Add Task…"));
  t.tools.kanban = false;
  assert.ok(!labels(t.menu).includes("Add Task…"));
  assert.equal(t.menu.available("kanban-add"), false);
  assert.equal(t.menu.available("about"), true);
});

test("a row that only makes sense some of the time shows only then", () => {
  const t = setup();
  t.set({ items: t.state.items.map((it) => ({ ...it, shown: true })) });
  assert.ok(!labels(t.menu).includes("End Activity"));
  t.running(true);
  assert.ok(labels(t.menu).includes("End Activity"));
});

test("a hidden kept row stays in the menu while it's needed, if the switch is on", () => {
  const t = setup();
  t.set({ items: t.state.items.map((it) => (it.id === "view" ? { ...it, shown: false } : it)) });
  assert.ok(!labels(t.menu).includes("Toggle View (F11)"));
  t.immersive(true);
  assert.ok(labels(t.menu).includes("Toggle View (F11)"), "nothing on screen leads back out");
  t.set({ keep: false });
  assert.ok(!labels(t.menu).includes("Toggle View (F11)"));
});

test("the count says how many of the rows that can show do", () => {
  const t = setup();
  assert.equal(t.menu.shownText(), "4 of 6 shown");
  t.tools.kanban = false;
  assert.equal(t.menu.shownText(), "4 of 5 shown");
});

test("an app with no pinned row, no tools and no kept row works too", () => {
  const defs = [{ id: "a", label: "A", defaultShown: true }];
  let state = { items: freshGlobalMenu(defs), sort: "classic", keep: false };
  const menu = createGlobalMenu({ defs, actions: {}, load: () => state, save: (s) => (state = s) });
  assert.deepEqual(menu.items().map((i) => i.label), ["A"]);
  // A row with no action does nothing, rather than failing.
  menu.items()[0].onClick();
});
