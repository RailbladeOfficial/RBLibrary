/* =============================================================================
   EDIT GLOBAL RIGHT CLICK MENU ACTIONS
   -----------------------------------------------------------------------------
   src/global-menu-edit.ts run for real against the stand-in page
   (tests/_fake-dom.mjs): the window it builds, what each control changes,
   and how it works from the keyboard and with a screen reader.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./_fake-dom.mjs";

const page = installFakeDom();
const { createGlobalMenu, freshGlobalMenu } = await import("../src/global-menu.ts");
const { createGlobalMenuEditor, GLOBAL_MENU_EDIT_STATUS_ID } = await import("../src/global-menu-edit.ts");

const DEFS = [
  { id: "about", label: "About…", defaultShown: true },
  { id: "settings", label: "App Settings…", defaultShown: true },
  { id: "view", label: "Toggle View (F11)", defaultShown: true },
  { id: "kanban-add", label: "Add Task…", tool: "kanban", defaultShown: false },
  { id: "exit", label: "Exit The App…", defaultShown: true, last: true, danger: true },
];

let state = { items: freshGlobalMenu(DEFS), sort: "classic", keep: true };
const tools = { kanban: true };
let changes = 0;
let backs = 0;
const menu = createGlobalMenu({
  defs: DEFS,
  actions: {},
  load: () => state,
  save: (s) => (state = s),
  toolOn: (t) => tools[t],
  toolLabel: () => "Kanban",
  keep: { id: "view", active: () => false, label: "Keep Toggle View While the Sidebar Is Hidden:", info: "why", note: "Still shows while the sidebar is hidden" },
});
const editor = createGlobalMenuEditor(menu, {
  onBack: () => backs++,
  backTitle: "Back to Settings",
  onChange: () => changes++,
});

const $ = (id) => page.document.getElementById(id);
const rowsIn = (id) => $(id).children;
const idsIn = (id) => rowsIn(id).map((r) => r.dataset.key);
const part = (row, cls) => row.querySelector(`.${cls}`);
const row = (id) => [...rowsIn("globalMenuEditList"), ...rowsIn("globalMenuEditHiddenList")].find((r) => r.dataset.key === id);
const focused = () => page.document.activeElement;

function reset() {
  state = { items: freshGlobalMenu(DEFS), sort: "classic", keep: true };
  tools.kanban = true;
  editor.close();
  editor.open();
}

test.beforeEach(reset);

/** Waits out the live region's short pause, so the words are in it. */
const spoken = () => new Promise((r) => setTimeout(() => r($(GLOBAL_MENU_EDIT_STATUS_ID).textContent), 150));

test("the window is built on the page with the markup an app's styles expect", () => {
  for (const id of [
    "globalMenuEditBackdrop", "globalMenuEditBack", "globalMenuEditClose", "globalMenuSortSelect",
    "globalMenuKeepViewToggle", "globalMenuKeepViewLabel", "globalMenuEditList", "globalMenuEditHiddenSection",
    "globalMenuUnhideAllBtn", "globalMenuEditHiddenList", "globalMenuResetBtn",
  ]) assert.ok($(id), `#${id} is missing`);
  const backdrop = $("globalMenuEditBackdrop");
  assert.ok(backdrop.classList.contains("modal-backdrop"));
  assert.ok(backdrop.children[0].classList.contains("sidebar-edit-modal"));
  assert.equal(page.body.querySelectorAll(".sidebar-edit-hint")[0].textContent.endsWith("Exit always stays last."), true);
});

test("shown rows on top in menu order, hidden ones in their own group", () => {
  assert.deepEqual(idsIn("globalMenuEditList"), ["about", "settings", "view", "exit"]);
  assert.deepEqual(idsIn("globalMenuEditHiddenList"), ["kanban-add"]);
  assert.equal($("globalMenuEditHiddenSection").style.display, "");
});

test("a tool's row names its tool, and says when the tool is off", () => {
  tools.kanban = false;
  editor.close();
  editor.open();
  const r = row("kanban-add");
  assert.equal(part(r, "global-menu-edit-tool").textContent, "Kanban");
  assert.equal(part(r, "global-menu-edit-note").textContent, "Kanban is turned off");
  assert.equal(part(r, "sidebar-edit-visibility-btn").disabled, true);
});

test("the pinned row has no handle to drag or move", () => {
  const handle = part(row("exit"), "sidebar-edit-drag-handle");
  assert.ok(handle.classList.contains("sidebar-edit-drag-handle-disabled"));
  assert.equal(handle.title, "Exit always stays last");
  assert.equal(handle.getAttribute("aria-hidden"), "true");
  assert.equal(handle.hasAttribute("tabindex"), false);
});

test("the eye hides a row, says so, keeps focus, and tells the app", async () => {
  const before = changes;
  const eye = part(row("settings"), "sidebar-edit-visibility-btn");
  assert.equal(eye.getAttribute("aria-label"), "Hide App Settings from right-click menus");
  eye.focus();
  eye.click();
  assert.equal(state.items.find((it) => it.id === "settings").shown, false);
  assert.deepEqual(idsIn("globalMenuEditHiddenList"), ["settings", "kanban-add"]);
  assert.equal(focused(), part(row("settings"), "sidebar-edit-visibility-btn"), "focus fell off the list it was redrawn around");
  assert.equal(focused().getAttribute("aria-label"), "Show App Settings in right-click menus");
  assert.equal(changes, before + 1);
  assert.equal(await spoken(), "App Settings hidden");
});

test("a row's handle moves it with the arrow keys, switching to Custom, and says where", async () => {
  const handle = part(row("view"), "sidebar-edit-drag-handle");
  assert.equal(handle.getAttribute("role"), "button");
  assert.equal(handle.getAttribute("tabindex"), "0");
  assert.match(handle.getAttribute("aria-label"), /^Move Toggle View \(F11\)/);
  handle.focus();
  const e = handle.dispatch("keydown", { key: "ArrowUp" });
  assert.ok(e.defaultPrevented);
  assert.deepEqual(idsIn("globalMenuEditList"), ["about", "view", "settings", "exit"]);
  assert.equal(state.sort, "custom");
  assert.equal($("globalMenuSortSelect").value, "custom");
  assert.equal(focused(), part(row("view"), "sidebar-edit-drag-handle"));
  assert.equal(await spoken(), "Toggle View (F11) moved to 2 of 4");
});

test("nothing moves below the pinned row, or past the top", () => {
  part(row("view"), "sidebar-edit-drag-handle").dispatch("keydown", { key: "ArrowDown" });
  assert.deepEqual(idsIn("globalMenuEditList"), ["about", "settings", "view", "exit"]);
  part(row("about"), "sidebar-edit-drag-handle").dispatch("keydown", { key: "ArrowUp" });
  assert.deepEqual(idsIn("globalMenuEditList"), ["about", "settings", "view", "exit"]);
  assert.equal(state.sort, "classic", "a move that went nowhere switched the sort");
});

test("picking a sort orders the list and stores that order", () => {
  const select = $("globalMenuSortSelect");
  select.value = "za";
  select.dispatch("change");
  assert.equal(state.sort, "za");
  assert.deepEqual(idsIn("globalMenuEditList"), ["view", "settings", "about", "exit"]);
  select.value = "custom";
  select.dispatch("change");
  assert.equal(state.sort, "za", "Custom is reached by dragging, never picked");
});

test("the keep switch is locked On while its row is shown, and a real choice once hidden", () => {
  const toggle = $("globalMenuKeepViewToggle");
  assert.equal(toggle.getAttribute("aria-label"), "Keep Toggle View While the Sidebar Is Hidden");
  assert.equal(toggle.disabled, true);
  assert.equal(toggle.checked, true);
  part(row("view"), "sidebar-edit-visibility-btn").click();
  assert.equal(toggle.disabled, false);
  assert.equal(part(row("view"), "global-menu-edit-note").textContent, "Still shows while the sidebar is hidden");
  toggle.checked = false;
  toggle.dispatch("change");
  assert.equal(state.keep, false);
  assert.equal($("globalMenuKeepViewLabel").textContent, "Off");
  assert.equal(part(row("view"), "global-menu-edit-note"), null);
});

test("Unhide All shows every hidden row whose tool is on, and only those", () => {
  state = { ...state, items: state.items.map((it) => ({ ...it, shown: it.id === "exit" })) };
  tools.kanban = false;
  editor.close();
  editor.open();
  $("globalMenuUnhideAllBtn").click();
  assert.deepEqual(state.items.filter((it) => !it.shown).map((it) => it.id), ["kanban-add"]);
});

test("Reset to Default puts the fresh rows, Classic and the keep switch back", () => {
  state = { items: state.items.map((it) => ({ ...it, shown: false })), sort: "za", keep: false };
  $("globalMenuResetBtn").click();
  assert.deepEqual(state, { items: freshGlobalMenu(DEFS), sort: "classic", keep: true });
});

test("Back closes the window and hands back to the app", () => {
  const before = backs;
  $("globalMenuEditBack").click();
  assert.equal(backs, before + 1);
  assert.equal(editor.modal.isOpen, false);
});

test("the lists are named lists for a screen reader", () => {
  assert.equal($("globalMenuEditList").getAttribute("role"), "list");
  assert.equal($("globalMenuEditList").getAttribute("aria-label"), "Shown");
  assert.equal($("globalMenuEditHiddenList").getAttribute("aria-label"), "Hidden");
  assert.ok(rowsIn("globalMenuEditList").every((r) => r.getAttribute("role") === "listitem"));
  assert.equal($("globalMenuSortSelect").getAttribute("aria-label"), "Sort");
});
