/* =============================================================================
   THE SIDEBAR, HOME'S CARDS AND CUSTOMIZE HOME/SIDEBAR
   -----------------------------------------------------------------------------
   src/sidebar.ts and src/sidebar-edit.ts run for real against the stand-in
   page (tests/_fake-dom.mjs): what they draw, how the list changes, and how
   both work from the keyboard and with a screen reader.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();
const events = [];
window.dispatchEvent = (e) => events.push(e.type);
globalThis.CustomEvent = class {
  constructor(type) {
    this.type = type;
  }
};
const { createSidebar } = await import("../src/sidebar.ts");
const { createSidebarEditor, SIDEBAR_EDIT_STATUS_ID } = await import("../src/sidebar-edit.ts");
const { freshSidebarItems } = await import("../src/tool-list.ts");
const { ANNOUNCE_DELAY_MS } = await import("../src/a11y.ts");

const TOOLS = [
  { key: "work/kanban", label: "Kanban", icon: "<svg></svg>", description: "Boards and cards." },
  { key: "money/budget", label: "Budget", icon: "<svg></svg>", description: "Money in and out." },
  { key: "work/timer", label: "Countdown", icon: "<svg></svg>", title: "Countdown Timer" },
];
const GROUPS = [
  { id: "money", label: "Money" },
  { id: "work", label: "Work" },
];

const nav = el("nav", { id: "sidebar" });
const grid = el("div", { class: "tool-card-grid" });
const view = el("div", { id: "work-tool-kanban" });
page.body.append(nav, grid, view);

let state;
const opened = [];
let homes = 0;
let customizes = 0;
let changes = 0;
let hiddenWhileOpen = [];
let abouts = 0;
const sidebar = createSidebar({
  root: nav,
  homeGrid: grid,
  tools: TOOLS,
  groups: GROUPS,
  load: () => state,
  save: (s) => (state = s),
  onOpen: (key) => opened.push(key),
  onHome: () => homes++,
  onCustomize: () => customizes++,
  // As Swiss RB Knife does: every change draws the open editor again.
  onChange: () => {
    changes++;
    editorRef?.refresh();
  },
  onHiddenWhileOpen: (key) => hiddenWhileOpen.push(key),
  bottom: [{ id: "aboutBtn", label: "About", icon: "<svg></svg>", onClick: () => abouts++ }],
});
let backs = 0;
let editorRef = null;
const editor = createSidebarEditor(sidebar, { onBack: () => backs++, backTitle: "Back to Settings" });
editorRef = editor;

const $ = (id) => page.document.getElementById(id);
const rowKeys = () =>
  $("navList")
    .children.filter((li) => li.dataset.tool && li.style.display !== "none")
    .map((li) => `${li.dataset.section}/${li.dataset.tool}`);
const cardKeys = () => grid.children.filter((c) => c.classList.contains("tool-card") && c.style.display !== "none").map((c) => `${c.dataset.section}/${c.dataset.tool}`);
const btnOf = (li) => li.querySelector(".nav-item-btn");
const wait = () => new Promise((r) => setTimeout(r, ANNOUNCE_DELAY_MS + 20));

function reset() {
  state = { items: freshSidebarItems(TOOLS), sort: "classic", grouped: false };
  opened.length = 0;
  hiddenWhileOpen = [];
  sidebar.setActive(null);
  sidebar.apply();
  editor.close();
}
test.beforeEach(reset);

test("draws the toggle, Home, a row per tool and the bottom rows, with Swiss RB Knife's ids", () => {
  assert.equal(nav.getAttribute("aria-label"), "Sidebar");
  const list = $("navList").children;
  assert.equal(list[0].id, "sidebarToggle");
  assert.equal(list[1].dataset.section, "home");
  assert.deepEqual(rowKeys(), ["work/kanban", "money/budget", "work/timer"]);
  assert.equal($("navBottom").children[0].id, "aboutBtn");
  // The tooltip says more than the name where the tool asks.
  assert.equal(sidebar.rowFor("work/timer").getAttribute("title"), "Countdown Timer");
  assert.equal(sidebar.rowFor("work/kanban").getAttribute("title"), "Kanban");
});

test("every row and card is a named button, with the words under it hidden from screen readers", () => {
  for (const li of [...$("navList").children, ...$("navBottom").children]) {
    const btn = btnOf(li);
    assert.ok(btn, `row ${li.id || li.dataset.tool} has a button`);
    assert.equal(btn.tagName, "BUTTON");
    assert.ok(btn.getAttribute("aria-label"), "named");
    for (const c of li.children) if (c !== btn) assert.equal(c.getAttribute("aria-hidden"), "true");
  }
  assert.equal(btnOf(sidebar.rowFor("money/budget")).getAttribute("aria-label"), "Budget");
  const card = sidebar.cardFor("work/kanban");
  const cardBtn = card.querySelector(".tool-card-btn");
  assert.equal(cardBtn.getAttribute("aria-label"), "Kanban");
  // The description is read as the card's description, once.
  assert.equal($(cardBtn.getAttribute("aria-describedby")).textContent, "Boards and cards.");
  assert.equal(sidebar.cardFor("work/timer").querySelector(".tool-card-btn").getAttribute("aria-describedby"), null, "no description, no link");
});

test("clicking a row or card opens its tool; Home and the bottom rows run theirs", () => {
  btnOf(sidebar.rowFor("money/budget")).click();
  sidebar.cardFor("work/kanban").querySelector(".tool-card-btn").click();
  assert.deepEqual(opened, ["money/budget", "work/kanban"]);
  btnOf($("navList").children[1]).click();
  assert.equal(homes, 1);
  btnOf($("aboutBtn")).click();
  assert.equal(abouts, 1);
});

test("the toggle shows and hides the names, and says which", () => {
  const toggle = btnOf($("sidebarToggle"));
  assert.equal(toggle.getAttribute("aria-pressed"), "false");
  toggle.click();
  assert.ok(nav.classList.contains("expanded"));
  assert.equal(toggle.getAttribute("aria-pressed"), "true");
  toggle.click();
  assert.ok(!nav.classList.contains("expanded"));
});

test("Up and Down move between the rows, skipping hidden ones", () => {
  sidebar.setShown("money/budget", false);
  const kanban = btnOf(sidebar.rowFor("work/kanban"));
  kanban.focus();
  const down = kanban.dispatch("keydown", { key: "ArrowDown" });
  assert.equal(page.document.activeElement, btnOf(sidebar.rowFor("work/timer")));
  assert.ok(down.defaultPrevented);
  btnOf(sidebar.rowFor("work/timer")).dispatch("keydown", { key: "ArrowDown" });
  assert.equal(page.document.activeElement, btnOf($("aboutBtn")), "on into the bottom rows");
  btnOf($("sidebarToggle")).focus();
  btnOf($("sidebarToggle")).dispatch("keydown", { key: "ArrowUp" });
  assert.equal(page.document.activeElement, btnOf($("sidebarToggle")), "no wrap at the top");
});

test("the open tool is marked active and current, and named on <body> with its Blades color", () => {
  sidebar.setActive("money/budget");
  const row = sidebar.rowFor("money/budget");
  assert.ok(row.classList.contains("active"));
  assert.equal(btnOf(row).getAttribute("aria-current"), "page");
  assert.equal(page.body.dataset.activeTool, "money/budget");
  assert.equal(page.body.dataset.activeBlade, "2");
  sidebar.setActive("home");
  assert.equal(btnOf(row).getAttribute("aria-current"), null);
  assert.ok($("navList").children[1].classList.contains("active"));
  assert.equal(page.body.dataset.activeTool, undefined);
});

test("hiding a tool hides its row and card; hiding the open one says so", () => {
  sidebar.setActive("work/kanban");
  sidebar.setShown("work/kanban", false);
  assert.deepEqual(rowKeys(), ["money/budget", "work/timer"]);
  assert.deepEqual(cardKeys(), ["money/budget", "work/timer"]);
  assert.deepEqual(hiddenWhileOpen, ["work/kanban"]);
  assert.equal(sidebar.isShown("work/kanban"), false);
  assert.ok(events.includes("sidebarchange"));
});

test("a tool's own class on its row survives a re-sort and a hide", () => {
  sidebar.rowFor("work/timer").classList.add("cd-running");
  sidebar.sort("za");
  sidebar.setShown("work/timer", false);
  sidebar.setShown("work/timer", true);
  assert.ok(sidebar.rowFor("work/timer").classList.contains("cd-running"));
});

test("sorting reorders rows and cards; grouping adds headings, and Home's are headings to a screen reader", () => {
  sidebar.sort("az");
  assert.deepEqual(rowKeys(), ["money/budget", "work/timer", "work/kanban"]);
  assert.deepEqual(cardKeys(), rowKeys());
  sidebar.setGrouped(true);
  const heads = $("navList").children.filter((c) => c.classList.contains("nav-group-label"));
  assert.deepEqual(heads.map((h) => h.textContent || h.children[1].textContent), ["Money", "Work"]);
  assert.ok(heads[0].classList.contains("is-first"));
  const cardHead = grid.children.find((c) => c.classList.contains("tool-card-group-head"));
  assert.equal(cardHead.getAttribute("role"), "heading");
  sidebar.setGrouped(false);
  assert.equal($("navList").children.filter((c) => c.classList.contains("nav-group-label")).length, 0);
});

test("Blades colors are stamped on rows, cards and the tool's view", () => {
  assert.equal(sidebar.rowFor("work/kanban").dataset.blade, "1");
  assert.equal(sidebar.cardFor("money/budget").dataset.blade, "2");
  assert.equal(view.dataset.blade, "1");
  sidebar.sort("az");
  assert.equal(view.dataset.blade, "3", "follows the drawn order");
});

test("Most Used re-ranks live as tools are opened", () => {
  sidebar.sort("used");
  sidebar.recordUse("work/timer");
  assert.equal(rowKeys()[0], "work/timer");
  assert.equal(state.items.find((it) => it.key === "work/timer").useCount, 1);
});

test("the attention pulse lights the row and every card for the tool, and clears", () => {
  sidebar.setAttention("money/budget", true);
  assert.ok(sidebar.rowFor("money/budget").classList.contains("attention-pulse"));
  assert.ok(sidebar.cardFor("money/budget").classList.contains("attention-pulse"));
  sidebar.setAttention("money/budget", false);
  assert.ok(!sidebar.rowFor("money/budget").classList.contains("attention-pulse"));
});

test("a row and a card have their own right-click menu", () => {
  for (const target of [sidebar.rowFor("work/kanban"), sidebar.cardFor("work/kanban"), $("sidebarToggle")]) {
    const e = target.dispatch("contextmenu", { clientX: 5, clientY: 5 });
    assert.ok(e.defaultPrevented, "the row's own menu, not the page's");
  }
});

test("the editor is built with Swiss RB Knife's ids and opens on the stored list", () => {
  editor.open();
  for (const id of ["sidebarEditBackdrop", "sidebarEditBack", "sidebarEditClose", "sidebarSortSelect", "toolCategoriesToggle", "sidebarEditShownList", "sidebarEditHiddenList", "sidebarUnhideAllBtn"]) {
    assert.ok($(id), id);
  }
  assert.deepEqual($("sidebarEditShownList").children.map((r) => r.dataset.key), ["work/kanban", "money/budget", "work/timer"]);
  assert.equal($("sidebarEditHiddenSection").style.display, "none");
});

test("the editor's eye hides a tool, says so, and keeps focus on that tool's eye", async () => {
  editor.open();
  const row = $("sidebarEditShownList").children.find((r) => r.dataset.key === "money/budget");
  const eye = row.querySelector(".sidebar-edit-visibility-btn");
  assert.equal(eye.getAttribute("aria-label"), "Hide Budget from the sidebar and Home");
  eye.click();
  assert.equal(sidebar.isShown("money/budget"), false);
  const hiddenRow = $("sidebarEditHiddenList").children[0];
  assert.equal(hiddenRow.dataset.key, "money/budget");
  assert.equal(page.document.activeElement, hiddenRow.querySelector(".sidebar-edit-visibility-btn"));
  await wait();
  assert.equal($(SIDEBAR_EDIT_STATUS_ID).textContent, "Budget hidden");
});

test("the editor's handle moves a tool with the arrow keys, says where, and switches to Custom", async () => {
  editor.open();
  const handle = $("sidebarEditShownList").children[2].querySelector(".sidebar-edit-drag-handle");
  assert.equal(handle.getAttribute("role"), "button");
  handle.dispatch("keydown", { key: "ArrowUp" });
  assert.deepEqual(rowKeys(), ["work/kanban", "work/timer", "money/budget"]);
  assert.equal(state.sort, "custom");
  assert.equal($("sidebarSortSelect").value, "custom");
  assert.equal(page.document.activeElement.closest(".sidebar-edit-item").dataset.key, "work/timer");
  await wait();
  assert.equal($(SIDEBAR_EDIT_STATUS_ID).textContent, "Countdown moved to 2 of 3");
});

test("with categories on, the editor splits the list and a tool can't leave its group", () => {
  sidebar.setGrouped(true);
  editor.open();
  const list = $("sidebarEditShownList").children;
  assert.ok(list[0].classList.contains("sidebar-edit-group-label"));
  const timer = list.find((r) => r.dataset.key === "work/timer");
  // Work is kanban then timer; Up swaps them, a second Up does nothing.
  timer.querySelector(".sidebar-edit-drag-handle").dispatch("keydown", { key: "ArrowUp" });
  const after = state.items.filter((it) => it.key.startsWith("work/")).map((it) => it.key);
  assert.deepEqual(after, ["work/timer", "work/kanban"]);
  assert.equal(sidebar.move("work/timer", -1), false);
  assert.equal($("toolCategoriesToggle").checked, true);
});

test("the editor's Sort select and Unhide All", () => {
  sidebar.setShown("work/kanban", false);
  editor.open();
  const select = $("sidebarSortSelect");
  select.value = "za";
  select.dispatch("change");
  assert.equal(state.sort, "za");
  $("sidebarUnhideAllBtn").click();
  assert.ok(state.items.every((it) => it.pinned));
  assert.equal($("sidebarEditHiddenSection").style.display, "none");
});

test("the editor's Back closes it and goes back", () => {
  editor.open();
  $("sidebarEditBack").click();
  assert.equal(backs, 1);
  assert.equal(editor.modal.isOpen, false);
});
