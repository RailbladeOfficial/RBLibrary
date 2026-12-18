/* =============================================================================
   THE RIGHT-CLICK, AND THE TEXT-FIELD MENU
   -----------------------------------------------------------------------------
   src/right-click.ts and src/edit-menu.ts run for real against the stand-in
   page (tests/_fake-dom.mjs).

   What these guard: the webview's own menu never shows; a text field gets
   Cut / Copy / Paste / Select All / Undo / Redo, grayed out where they can't
   apply; anything else gets the app's background menu, or nothing when the
   app says so. And a refused clipboard says so in a toast.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();
const commands = [];
let execResult = true;
page.document.execCommand = (cmd) => {
  commands.push(cmd);
  return execResult;
};
globalThis.window.getSelection = () => ({ toString: () => "" });
let clipboardRead = async () => "pasted";
Object.defineProperty(globalThis, "navigator", {
  value: { clipboard: { readText: () => clipboardRead(), writeText: async () => {} } },
  configurable: true,
});

const { installRightClick } = await import("../src/right-click.ts");
const { closeMenu, isMenuOpen } = await import("../src/menu.ts");
const { setupToasts } = await import("../src/toast.ts");
setupToasts({});

let background = () => [{ label: "About…" }, { label: "Exit…" }];
installRightClick({ background: (e) => background(e) });

const panel = () => page.body.querySelector(".menu");
const rows = () => (panel()?.children ?? []).filter((c) => c.classList.contains("menu-item"));
const row = (label) => rows().find((r) => r.textContent === label);
const grayed = () => rows().filter((r) => r.getAttribute("aria-disabled") === "true").map((r) => r.textContent);
const press = () => page.fireDocument("pointerdown", { target: page.body });

/** A right-click on `target` that nothing else claimed, arriving at the window. */
function rightClick(target, extra = {}) {
  press();
  return target.dispatch("contextmenu", { clientX: 50, clientY: 60, ...extra });
}

function field({ value = "hello", start = 0, end = 0, readOnly = false } = {}) {
  const f = page.body.appendChild(el("input"));
  f.value = value;
  f.selectionStart = start;
  f.selectionEnd = end;
  f.readOnly = readOnly;
  f.setSelectionRange = (a, b) => {
    f.selectionStart = a;
    f.selectionEnd = b;
  };
  f.select = () => f.setSelectionRange(0, f.value.length);
  return f;
}

test.afterEach(() => {
  closeMenu();
  commands.length = 0;
  execResult = true;
});

test("the webview's own menu never shows", () => {
  const e = rightClick(page.body.appendChild(el("div")));
  assert.ok(e.defaultPrevented);
});

test("a right-click on the background opens the app's background menu at the cursor", () => {
  rightClick(page.body.appendChild(el("div")));
  assert.deepEqual(rows().map((r) => r.textContent), ["About…", "Exit…"]);
  assert.equal(panel().style.left, "50px");
});

test("no background menu where the app gives none", () => {
  background = () => null;
  try {
    const e = rightClick(page.body.appendChild(el("div")));
    assert.ok(e.defaultPrevented, "the webview's menu would show instead");
    assert.equal(isMenuOpen(), false);
  } finally {
    background = () => [{ label: "About…" }, { label: "Exit…" }];
  }
});

test("a text field gets the editing menu, not the background one", () => {
  rightClick(field());
  assert.deepEqual(rows().map((r) => r.textContent), ["Cut", "Copy", "Paste", "Select All", "Undo", "Redo"]);
  assert.equal(panel().getAttribute("aria-label"), "Edit");
});

test("with nothing selected, Cut and Copy are grayed out", () => {
  rightClick(field({ start: 2, end: 2 }));
  assert.deepEqual(grayed(), ["Cut", "Copy"]);
});

test("a read-only field still offers Copy and Select All", () => {
  rightClick(field({ start: 0, end: 3, readOnly: true }));
  assert.deepEqual(grayed(), ["Cut", "Paste", "Undo", "Redo"]);
});

test("Copy copies the selection that was there at the right-click", () => {
  const f = field({ start: 1, end: 4 });
  rightClick(f);
  f.setSelectionRange(0, 0); // the click on the menu would have lost it
  row("Copy").click();
  assert.deepEqual(commands, ["copy"]);
  assert.deepEqual([f.selectionStart, f.selectionEnd], [1, 4]);
  assert.equal(page.document.activeElement, f);
});

test("Paste inserts the clipboard as an ordinary, undoable edit", async () => {
  const f = field();
  rightClick(f);
  execResult = false; // the webview refuses execCommand("paste")
  const original = page.document.execCommand;
  page.document.execCommand = (cmd, _ui, value) => {
    commands.push(value === undefined ? cmd : `${cmd}:${value}`);
    return cmd !== "paste";
  };
  try {
    row("Paste").click();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(commands, ["paste", "insertText:pasted"]);
  } finally {
    page.document.execCommand = original;
  }
});

test("a refused clipboard says so in a toast, and how to paste instead", async () => {
  const f = field();
  rightClick(f);
  execResult = false;
  clipboardRead = async () => {
    throw new Error("denied");
  };
  try {
    row("Paste").click();
    await new Promise((r) => setTimeout(r, 0));
    const toasts = page.document.getElementById("toastContainer").children;
    assert.match(toasts.at(-1).textContent, /Press Ctrl\+V to paste/);
  } finally {
    clipboardRead = async () => "pasted";
  }
});

test("the Menu key on a text field opens the editing menu with focus in it, and Escape goes back", () => {
  const f = field({ start: 0, end: 2 });
  f.focus();
  page.fireDocument("keydown", { key: "ContextMenu", target: f });
  f.dispatch("contextmenu", { clientX: 0, clientY: 0 });
  assert.equal(page.document.activeElement.textContent, "Cut");
  page.document.activeElement.dispatch("keydown", { key: "Escape" });
  assert.equal(page.document.activeElement, f);
});
