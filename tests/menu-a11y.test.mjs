/* =============================================================================
   MENUS FOR SCREEN READERS AND THE KEYBOARD
   -----------------------------------------------------------------------------
   src/menu.ts run for real against the stand-in page (tests/_fake-dom.mjs).
   The rules are in docs/accessibility.md and docs/menus.md.

   What these guard (all true of Swiss RB Knife's menus before RBLibrary
   0.6.0): a menu never took focus and nothing in it answered a key, so a
   menu opened from the keyboard or by a screen reader could be heard opening
   and never reached. A grayed-out row was a disabled button, which a screen
   reader skips, and a submenu row said nothing about opening one.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();
const { openMenu, closeMenu, isMenuOpen, attachMenu, openedByPointer, watchInputForMenus } = await import("../src/menu.ts");

watchInputForMenus();
const panel = () => page.body.querySelector(".menu");
const rows = () => (panel()?.children ?? []).filter((c) => c.classList.contains("menu-item"));
const focused = () => page.document.activeElement;
const name = (r) => r.getAttribute("aria-label") || r.textContent || r.children.filter((c) => c.getAttribute("aria-hidden") !== "true").map((c) => c.textContent).join("");
/** A key pressed on whatever has focus. */
const key = (k, extra = {}) => focused().dispatch("keydown", { key: k, ...extra });
/** A key, then a moment later than any mouse press, so it is the keyboard's. */
const keyboardOpen = (fn) => {
  page.fireDocument("keydown", { key: "Enter", target: page.body });
  fn();
};

/** A button on the page that opens a menu, focused, as the keyboard leaves it. */
function opener() {
  const btn = page.body.appendChild(el("button", { text: "More" }));
  btn.focus();
  return btn;
}

const ITEMS = () => [
  { label: "Copy" },
  { label: "Paste", disabled: true },
  { label: "Tags", submenu: [{ label: "Red" }, { label: "Blue" }] },
  { label: "Delete", danger: true },
];

test.afterEach(() => closeMenu());

test("a menu opened from the keyboard puts focus on its first row", () => {
  const btn = opener();
  keyboardOpen(() => openMenu(btn, ITEMS()));
  assert.equal(openedByPointer(), false);
  assert.equal(focused(), rows()[0]);
});

test("a menu opened by the mouse leaves focus where it was, for a text field's selection", () => {
  const field = page.body.appendChild(el("input"));
  field.focus();
  page.fireDocument("pointerdown", { target: field });
  openMenu({ x: 0, y: 0 }, ITEMS());
  assert.equal(focused(), field);
});

test("an arrow key moves focus into a menu the mouse opened", () => {
  const field = page.body.appendChild(el("input"));
  field.focus();
  page.fireDocument("pointerdown", { target: field });
  openMenu({ x: 0, y: 0 }, ITEMS());
  page.flushFrames();
  const e = page.fireDocument("keydown", { key: "ArrowDown", target: field });
  assert.ok(e.defaultPrevented, "the field would move its caret too");
  assert.equal(focused(), rows()[0]);
});

test("rows are reached by the arrow keys, not Tab", () => {
  const btn = opener();
  keyboardOpen(() => openMenu(btn, ITEMS()));
  assert.ok(rows().every((r) => r.getAttribute("tabindex") === "-1"));
});

test("Up and Down go round the rows, grayed-out ones included", () => {
  const btn = opener();
  keyboardOpen(() => openMenu(btn, ITEMS()));
  key("ArrowDown");
  assert.equal(name(focused()), "Paste", "a screen reader user never hears the grayed-out row");
  key("ArrowDown");
  key("ArrowDown");
  assert.equal(name(focused()), "Delete");
  key("ArrowDown");
  assert.equal(name(focused()), "Copy", "Down from the last row goes round to the first");
  key("ArrowUp");
  assert.equal(name(focused()), "Delete");
});

test("Home and End go to the first and last rows", () => {
  const btn = opener();
  keyboardOpen(() => openMenu(btn, ITEMS()));
  key("End");
  assert.equal(name(focused()), "Delete");
  key("Home");
  assert.equal(name(focused()), "Copy");
});

test("a letter goes to the next row starting with it", () => {
  const btn = opener();
  keyboardOpen(() => openMenu(btn, ITEMS()));
  key("d");
  assert.equal(name(focused()), "Delete");
  key("t");
  assert.equal(name(focused()), "Tags");
});

test("Right opens a submenu on its first row, and the level is named after it", () => {
  const btn = opener();
  keyboardOpen(() => openMenu(btn, ITEMS()));
  key("t");
  assert.equal(focused().getAttribute("aria-haspopup"), "menu", "a submenu row doesn't say it opens one");
  key("ArrowRight");
  assert.deepEqual(rows().map(name), ["Back", "Red", "Blue"]);
  assert.equal(name(focused()), "Red");
  assert.equal(panel().getAttribute("aria-label"), "Tags");
});

test("Left goes back out, onto the row that opened the submenu", () => {
  const btn = opener();
  keyboardOpen(() => openMenu(btn, ITEMS()));
  key("t");
  key("ArrowRight");
  key("ArrowLeft");
  assert.equal(name(focused()), "Tags");
  assert.equal(panel().hasAttribute("aria-label"), false);
});

test("Escape closes the menu and puts focus back on what opened it", () => {
  const btn = opener();
  keyboardOpen(() => openMenu(btn, ITEMS()));
  const e = key("Escape");
  assert.equal(isMenuOpen(), false);
  assert.equal(focused(), btn);
  assert.ok(e.stopped, "a modal under the menu would take the same Escape");
});

test("Tab closes the menu and puts focus back", () => {
  const btn = opener();
  keyboardOpen(() => openMenu(btn, ITEMS()));
  key("Tab");
  assert.equal(isMenuOpen(), false);
  assert.equal(focused(), btn);
});

test("a row puts focus back before it runs, so a window it opens returns there", () => {
  const btn = opener();
  let focusWhenRun = null;
  keyboardOpen(() => openMenu(btn, [{ label: "Open", onClick: () => (focusWhenRun = focused()) }]));
  focused().click();
  assert.equal(focusWhenRun, btn);
});

test("a keepOpen row keeps focus on itself through the rebuild", () => {
  const btn = opener();
  let on = false;
  keyboardOpen(() =>
    openMenu(btn, () => [{ label: "First" }, { label: on ? "Tick (on)" : "Tick", key: "tick", keepOpen: true, onClick: () => (on = !on) }]),
  );
  key("ArrowDown");
  focused().click();
  assert.ok(isMenuOpen());
  assert.equal(name(focused()), "Tick (on)");
});

test("a grayed-out row says so to a screen reader", () => {
  const btn = opener();
  keyboardOpen(() => openMenu(btn, ITEMS()));
  assert.equal(rows()[1].getAttribute("aria-disabled"), "true");
  assert.equal(rows()[0].hasAttribute("aria-disabled"), false);
});

test("decorations are hidden from screen readers: the chevron, the swatch, the rule", () => {
  const btn = opener();
  keyboardOpen(() => openMenu(btn, [{ label: "A", swatch: "#ff0000" }, { separator: true }, { label: "B", submenu: [{ label: "c" }] }]));
  const all = [];
  const walk = (n) => n.children.forEach((c) => (all.push(c), walk(c)));
  walk(panel());
  for (const cls of ["menu-item-swatch", "menu-sep", "menu-item-chevron"]) {
    const found = all.find((c) => c.classList.contains(cls));
    assert.equal(found?.getAttribute("aria-hidden"), "true", cls);
  }
});

test("a menu can be given a name", () => {
  const btn = opener();
  keyboardOpen(() => openMenu(btn, ITEMS(), { label: "Card actions" }));
  assert.equal(panel().getAttribute("aria-label"), "Card actions");
});

test("the Menu key opens a right-click menu under the focused element, with focus in it", () => {
  const card = page.body.appendChild(el("div", { attrs: { tabindex: "0" } }));
  card.focus();
  attachMenu(card, [{ label: "Edit" }]);
  page.fireDocument("keydown", { key: "ContextMenu", target: card });
  card.dispatch("contextmenu", { clientX: 0, clientY: 0 });
  assert.equal(name(focused()), "Edit");
  // Hung under the element (its fake box is at 100,120), not at 0,0.
  assert.equal(panel().style.top, "124px");
});

test("closing a focused menu from outside still puts focus back", () => {
  const btn = opener();
  keyboardOpen(() => openMenu(btn, ITEMS()));
  closeMenu();
  assert.equal(focused(), btn);
});

test("focus isn't put back on something that has gone, or gone inert", () => {
  const btn = opener();
  keyboardOpen(() => openMenu(btn, ITEMS()));
  btn.setAttribute("inert", "");
  const row = focused();
  closeMenu();
  assert.notEqual(focused(), btn);
  assert.equal(focused(), row, "focus moved anyway");
});
