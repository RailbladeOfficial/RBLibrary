/* =============================================================================
   GETTING AROUND AND THE VIEW MODES
   -----------------------------------------------------------------------------
   src/navigation.ts against the stand-in page: opening views, the hooks on
   the way in and out, back and forward (with a tool's own sub-pages first),
   scroll places, where the app starts, and F11.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();
window.dispatchEvent = () => true;
globalThis.CustomEvent = class {
  constructor(type) {
    this.type = type;
  }
};
const { createSidebar } = await import("../src/sidebar.ts");
const { createNavigator, setupViewModes, startupToolChoices } = await import("../src/navigation.ts");
const { freshSidebarItems } = await import("../src/tool-list.ts");

const TOOLS = [
  { key: "work/kanban", label: "Kanban", icon: "" },
  { key: "money/budget", label: "Budget", icon: "" },
];
let state = { items: freshSidebarItems(TOOLS), sort: "classic", grouped: false };
const nav = el("nav", { id: "sidebar" });
const scroller = el("main", { id: "mainContent" });
page.body.append(nav, scroller);

const log = [];
let saved = null;
let navigator;
const sidebar = createSidebar({
  root: nav,
  tools: TOOLS,
  load: () => state,
  save: (s) => (state = s),
  onOpen: (key) => navigator.openTool(key),
  onHome: () => navigator.openSection("home"),
});
navigator = createNavigator({
  sidebar,
  show: (v) => log.push(`show ${v}`),
  onLeave: (from, to) => log.push(`leave ${from} for ${to}`),
  onEnter: (key) => log.push(`enter ${key}`),
  onClicked: (key) => log.push(`clicked ${key}`),
  saveState: (s) => (saved = s),
  scroller: () => scroller,
});
sidebar.apply();

const mouse = (button) => page.fireWindow("mousedown", { button });

test.beforeEach(() => {
  log.length = 0;
});

test("opening a tool shows it, runs its hooks, marks the sidebar and saves where you are", () => {
  navigator.openTool("money/budget");
  assert.deepEqual(log, ["show money/budget", "enter money/budget", "clicked money/budget"]);
  assert.equal(navigator.activeViewKey, "money/budget");
  assert.ok(sidebar.rowFor("money/budget").classList.contains("active"));
  assert.deepEqual(saved, { activeSection: "money", activeTool: "budget", lastTool: "budget", lastToolSection: "money", lastCategory: "money" });
  assert.equal(state.items.find((it) => it.key === "money/budget").useCount, 1);
});

test("leaving a tool tells it where you're going", () => {
  navigator.openTool("money/budget");
  log.length = 0;
  navigator.openSection("home");
  assert.deepEqual(log, ["leave money/budget for home/", "show home"]);
  assert.equal(saved.activeSection, "home");
  assert.equal(saved.lastTool, "budget", "the last tool is kept");
});

test("a sidebar row and the Home row go through the navigator", () => {
  sidebar.rowFor("work/kanban").querySelector(".nav-item-btn").click();
  assert.equal(navigator.activeViewKey, "work/kanban");
  nav.querySelector("#navList").children[1].querySelector(".nav-item-btn").click();
  assert.equal(navigator.activeViewKey, "home/");
});

test("the mouse's back and forward buttons walk the history, without the clicked hook", () => {
  navigator.openSection("home");
  navigator.openTool("work/kanban");
  navigator.openTool("money/budget");
  log.length = 0;
  const e = mouse(3);
  assert.ok(e.defaultPrevented);
  assert.equal(navigator.activeViewKey, "work/kanban");
  assert.ok(!log.some((l) => l.startsWith("clicked")));
  mouse(4);
  assert.equal(navigator.activeViewKey, "money/budget");
  mouse(4);
  assert.equal(navigator.activeViewKey, "money/budget", "nothing further forward");
});

test("a tool's own sub-pages are asked first, and every registered one is asked", () => {
  const calls = [];
  const a = { back: () => (calls.push("a"), false), forward: () => false };
  const b = { back: () => (calls.push("b"), true), forward: () => false };
  navigator.setSubNavHandler(a);
  navigator.setSubNavHandler(b);
  navigator.openTool("work/kanban");
  navigator.openTool("money/budget");
  mouse(3);
  assert.deepEqual(calls, ["a", "b"]);
  assert.equal(navigator.activeViewKey, "money/budget", "b handled it");
  navigator.setSubNavHandler(null);
  mouse(3);
  assert.equal(navigator.activeViewKey, "work/kanban");
});

test("a click starts a view at the top; coming back lands where you left off", () => {
  navigator.openTool("work/kanban");
  scroller.scrollTop = 250;
  navigator.openTool("money/budget");
  assert.equal(scroller.scrollTop, 0);
  mouse(3);
  assert.equal(scroller.scrollTop, 250);
  navigator.openTool("money/budget");
  navigator.openTool("work/kanban");
  assert.equal(scroller.scrollTop, 0, "a click is somewhere new, even if you've been there");
});

test("a section with no page of its own goes Home", () => {
  navigator.openSection("nowhere");
  assert.equal(navigator.activeViewKey, "home/");
});

test("startup: each target opens what it names, and a hidden tool means Home", () => {
  const saved = { activeSection: "money", activeTool: "budget", lastTool: "kanban", lastToolSection: "work", lastCategory: "work" };
  navigator.restore("lastView", saved);
  assert.equal(navigator.activeViewKey, "money/budget");
  navigator.restore("lastTool", saved);
  assert.equal(navigator.activeViewKey, "work/kanban");
  navigator.restore("home", saved);
  assert.equal(navigator.activeViewKey, "home/");
  navigator.restore("money:budget", saved);
  assert.equal(navigator.activeViewKey, "money/budget");
  navigator.restore("lastView", null);
  assert.equal(navigator.activeViewKey, "home/");
  sidebar.setShown("work/kanban", false);
  navigator.restore("work:kanban", saved);
  assert.equal(navigator.activeViewKey, "home/");
  assert.deepEqual(startupToolChoices(sidebar), [
    { value: "work:kanban", label: "Kanban", shown: false },
    { value: "money:budget", label: "Budget", shown: true },
  ]);
  sidebar.setShown("work/kanban", true);
});

test("F11 steps through the three view modes and back, with full screen on the way in and out", async () => {
  const full = [];
  const modes = [];
  const vm = setupViewModes({ setFullscreen: (on) => full.push(on), onChange: (m) => modes.push(m) });
  const press = () => page.fireWindow("keydown", { key: "F11" });
  press();
  await Promise.resolve();
  assert.ok(page.body.classList.contains("immersive"));
  assert.ok(!page.body.classList.contains("immersive-headers"));
  press();
  await Promise.resolve();
  assert.ok(page.body.classList.contains("immersive-headers"));
  press();
  await Promise.resolve();
  assert.ok(!page.body.classList.contains("immersive"));
  assert.deepEqual(modes, [1, 2, 0]);
  assert.deepEqual(full, [true, false], "full screen changes only between 0 and 1");
  assert.equal(vm.isImmersive(), false);
});

test("a refused full screen still hides the frame", async () => {
  const vm = setupViewModes({ f11: false, setFullscreen: () => Promise.reject(new Error("no")) });
  await vm.set(1);
  assert.equal(vm.get(), 1);
  assert.ok(page.body.classList.contains("immersive"));
  await vm.set(0);
});
