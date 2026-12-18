/* =============================================================================
   MENUS
   -----------------------------------------------------------------------------
   src/menu.ts run for real against the stand-in page (tests/_fake-dom.mjs).
   What a menu draws, what a row does, how it closes, and how a right-click
   reaches it. Keyboard and screen-reader behavior is menu-a11y.test.mjs.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();
const { openMenu, closeMenu, isMenuOpen, attachMenu, attachMenuDelegated, tidySeparators } = await import("../src/menu.ts");

const panel = () => page.body.querySelector(".menu");
const rows = () => (panel()?.children ?? []).filter((c) => c.classList.contains("menu-item"));
const labels = () => rows().map((r) => r.getAttribute("aria-label") || r.textContent || r.children.filter((c) => c.getAttribute("aria-hidden") !== "true").map((c) => c.textContent).join(""));
/** A mouse press just now, so the next menu counts as the mouse's. */
const press = () => page.fireDocument("pointerdown", { target: page.body });

test.afterEach(() => closeMenu());

test("a menu draws its rows as menu items in a role=menu panel", () => {
  press();
  openMenu({ x: 10, y: 10 }, [{ label: "One" }, { label: "Two", danger: true }]);
  assert.ok(isMenuOpen());
  assert.equal(panel().getAttribute("role"), "menu");
  assert.deepEqual(labels(), ["One", "Two"]);
  assert.ok(rows().every((r) => r.getAttribute("role") === "menuitem"));
  assert.ok(rows()[1].classList.contains("menu-item-danger"));
});

test("separators at the ends and in runs are dropped", () => {
  const out = tidySeparators([{ separator: true }, { label: "a" }, { separator: true }, { separator: true }, { label: "b" }, { separator: true }]);
  assert.deepEqual(out.map((i) => (i.separator ? "-" : i.label)), ["a", "-", "b"]);
});

test("a menu of nothing but separators doesn't open", () => {
  openMenu({ x: 0, y: 0 }, [{ separator: true }]);
  assert.equal(isMenuOpen(), false);
  assert.equal(panel(), null);
});

test("a row closes the menu, then runs", () => {
  press();
  let openWhenRun = null;
  openMenu({ x: 0, y: 0 }, [{ label: "Go", onClick: () => (openWhenRun = isMenuOpen()) }]);
  rows()[0].click();
  assert.equal(openWhenRun, false, "the action ran with the menu still up");
  assert.equal(isMenuOpen(), false);
});

test("a grayed-out row is aria-disabled, still in the list, and does nothing", () => {
  press();
  let ran = false;
  openMenu({ x: 0, y: 0 }, [{ label: "Off", disabled: true, onClick: () => (ran = true) }, { label: "On" }]);
  const off = rows()[0];
  assert.equal(off.getAttribute("aria-disabled"), "true");
  assert.equal(off.disabled, false, "a disabled button can't take focus, so a screen reader would skip it");
  off.click();
  assert.equal(ran, false);
  assert.ok(isMenuOpen());
});

test("a keepOpen row rebuilds the menu from the builder and stays open", () => {
  press();
  let count = 0;
  openMenu({ x: 0, y: 0 }, () => [{ label: `Count ${count}`, keepOpen: true, onClick: () => count++ }]);
  rows()[0].click();
  assert.ok(isMenuOpen());
  assert.deepEqual(labels(), ["Count 1"]);
});

test("the builder runs once per opening", () => {
  press();
  let built = 0;
  openMenu({ x: 0, y: 0 }, () => {
    built++;
    return [{ label: "x" }];
  });
  assert.equal(built, 1);
});

test("a submenu drills down in place, with Back", () => {
  press();
  openMenu({ x: 0, y: 0 }, [{ label: "Tags", submenu: [{ label: "Red" }, { label: "Blue" }] }, { label: "Other" }]);
  rows()[0].click();
  assert.deepEqual(labels(), ["Back", "Red", "Blue"]);
  rows()[0].click();
  assert.deepEqual(labels(), ["Tags", "Other"]);
});

test("a keepOpen row inside a submenu keeps the menu on that submenu, by key", () => {
  press();
  let n = 0;
  const build = () => [{ label: `Types (${n})`, key: "types", submenu: [{ label: "Add", keepOpen: true, onClick: () => n++ }] }];
  openMenu({ x: 0, y: 0 }, build);
  rows()[0].click();
  rows()[1].click();
  assert.ok(isMenuOpen(), "the label changed and the menu lost its place");
  assert.deepEqual(labels(), ["Back", "Add"]);
});

test("a trail opens the menu already drilled down, and a dead trail opens at the top", () => {
  press();
  const items = [{ label: "Tags", submenu: [{ label: "Red" }] }];
  openMenu({ x: 0, y: 0 }, items, { trail: ["Tags"] });
  assert.deepEqual(labels(), ["Back", "Red"]);
  openMenu({ x: 0, y: 0 }, items, { trail: ["Gone"] });
  assert.deepEqual(labels(), ["Tags"]);
});

test("one menu at a time: opening a second closes the first", () => {
  press();
  openMenu({ x: 0, y: 0 }, [{ label: "First" }]);
  openMenu({ x: 0, y: 0 }, [{ label: "Second" }]);
  assert.equal(page.body.querySelectorAll(".menu").length, 1);
  assert.deepEqual(labels(), ["Second"]);
});

test("a press outside closes it, but not the press that opened it", () => {
  press();
  openMenu({ x: 0, y: 0 }, [{ label: "x" }]);
  // Before the next frame, the opening press is still on its way up.
  page.fireDocument("pointerdown", { target: page.body });
  assert.ok(isMenuOpen());
  page.flushFrames();
  page.fireDocument("pointerdown", { target: rows()[0] });
  assert.ok(isMenuOpen(), "a press inside closed it");
  page.fireDocument("pointerdown", { target: page.body });
  assert.equal(isMenuOpen(), false);
});

test("Escape closes the menu and only the menu", () => {
  press();
  openMenu({ x: 0, y: 0 }, [{ label: "x" }]);
  page.flushFrames();
  let modalSawIt = false;
  page.document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") modalSawIt = true;
  });
  page.fireDocument("keydown", { key: "Escape", target: page.body });
  assert.equal(isMenuOpen(), false);
  assert.equal(modalSawIt, false, "a modal under the menu would close too");
});

test("resizing the window closes it", () => {
  press();
  openMenu({ x: 0, y: 0 }, [{ label: "x" }]);
  page.flushFrames();
  page.fireWindow("resize");
  assert.equal(isMenuOpen(), false);
});

test("the menu stays inside the window", () => {
  press();
  openMenu({ x: 5000, y: 5000 }, [{ label: "x" }]);
  const left = parseFloat(panel().style.left);
  const top = parseFloat(panel().style.top);
  assert.ok(left <= page.window.innerWidth && top <= page.window.innerHeight, `placed at ${left}, ${top}`);
  assert.ok(left >= 8 && top >= 8);
});

test("a press inside the menu never moves focus", () => {
  press();
  openMenu({ x: 0, y: 0 }, [{ label: "x" }]);
  const e = panel().dispatch("mousedown");
  assert.ok(e.defaultPrevented);
});

test("the menu stays usable over a modal: the modal's focus guard leaves it alone", () => {
  press();
  openMenu({ x: 0, y: 0 }, [{ label: "x" }]);
  assert.ok(panel().hasAttribute("data-rb-above-modal"));
});

/* ===== Right-click wiring ================================================= */

test("attachMenu opens at the cursor, stops the event, and wins over an outer menu", () => {
  const outer = page.body.appendChild(el("div"));
  const inner = outer.appendChild(el("div"));
  attachMenu(outer, [{ label: "Outer" }]);
  attachMenu(inner, () => [{ label: "Inner" }]);
  press();
  const e = inner.dispatch("contextmenu", { clientX: 30, clientY: 40 });
  assert.ok(e.defaultPrevented);
  assert.ok(e.stopped);
  assert.deepEqual(labels(), ["Inner"]);
  assert.equal(panel().style.left, "30px");
});

test("attachMenu leaves a text field's right-click to the editing menu", () => {
  const box = page.body.appendChild(el("div"));
  const field = box.appendChild(el("input"));
  attachMenu(box, [{ label: "Box" }]);
  const e = field.dispatch("contextmenu", { clientX: 0, clientY: 0 });
  assert.equal(e.defaultPrevented, false);
  assert.equal(isMenuOpen(), false);
});

test("a builder that offers nothing lets the right-click carry on", () => {
  const box = page.body.appendChild(el("div"));
  attachMenu(box, () => null);
  const e = box.dispatch("contextmenu", { clientX: 0, clientY: 0 });
  assert.equal(e.stopped, false);
  assert.equal(isMenuOpen(), false);
});

test("attachMenuDelegated serves every matching row from one listener", () => {
  const list = page.body.appendChild(el("div"));
  const a = list.appendChild(el("div", { class: "row", data: { id: "a" } }));
  const inside = a.appendChild(el("span"));
  attachMenuDelegated(list, ".row", (row) => [{ label: `Row ${row.dataset.id}` }]);
  press();
  inside.dispatch("contextmenu", { clientX: 0, clientY: 0 });
  assert.deepEqual(labels(), ["Row a"]);
  closeMenu();
  list.dispatch("contextmenu", { clientX: 0, clientY: 0 });
  assert.equal(isMenuOpen(), false, "a right-click between rows opened a row's menu");
});

test("closing the menu leaves nothing on the page", () => {
  press();
  openMenu({ x: 0, y: 0 }, [{ label: "x" }]);
  closeMenu();
  assert.equal(page.body.querySelectorAll(".menu").length, 0);
});
