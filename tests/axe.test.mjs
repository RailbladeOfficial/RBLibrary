/* =============================================================================
   THE SHARED PIECES PASS THE AUTOMATED ACCESSIBILITY CHECK
   -----------------------------------------------------------------------------
   Builds each shared piece for real in a jsdom page and runs axe-core on it
   (checks/a11y.mjs), the same check an app runs on its own screens. A piece
   added to RBLibrary gets a case here. This finds what a machine can find;
   the NVDA pass in STANDARDS.md is still what says a piece is accessible.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";

import { pageFrom, axeCheck, describe, againstKnownRules, revealAll, NEEDS_RENDERING } from "../checks/a11y.mjs";

// One page for the whole file, its globals set up the way a browser has them,
// before any shared piece is imported (several read `document` as they load).
const win = await pageFrom(`<!DOCTYPE html><html lang="en"><head><title>Test</title></head><body><main></main></body></html>`);
for (const name of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "Element", "Node", "Event",
  "KeyboardEvent", "MouseEvent", "FocusEvent", "CustomEvent", "MutationObserver", "getComputedStyle", "requestAnimationFrame",
  "cancelAnimationFrame", "SVGElement", "DocumentFragment", "localStorage", "AbortController", "AbortSignal"]) {
  // Node has its own Event, AbortController and the rest; the page's must win,
  // or the page refuses them (an abort signal from Node isn't one of its own).
  {
    const value = name === "window" ? win : win[name];
    Object.defineProperty(globalThis, name, { value: typeof value === "function" && /^[a-z]/.test(name) ? value.bind(win) : value, configurable: true, writable: true });
  }
}
const doc = win.document;
const main = doc.querySelector("main");

/** Runs axe on the page and fails with every violation, named. "region"
 *  (everything inside a landmark) is a rule about a whole app's page: a menu
 *  or toast opens at the end of the page, outside the app's landmarks, by
 *  design. Each app's own check of its page keeps it. */
async function clean(what) {
  const v = await axeCheck(win, { disable: ["region"] });
  assert.deepEqual(describe(v), [], `${what} has accessibility problems`);
}

test("the check itself finds a nameless button and a field with no label", async () => {
  const w = await pageFrom(`<!DOCTYPE html><html lang="en"><head><title>x</title></head><body><main><button></button><input type="text"></main></body></html>`);
  const ids = (await axeCheck(w)).map((v) => v.id).sort();
  assert.ok(ids.includes("button-name"), ids.join());
  assert.ok(ids.includes("label"), ids.join());
  assert.ok(NEEDS_RENDERING.includes("color-contrast"), "contrast needs a drawn page; jsdom has none");
});

test("revealAll shows what the page starts with hidden, so axe checks it too", async () => {
  const w = await pageFrom(`<!DOCTYPE html><html lang="en"><head><title>x</title></head><body><main>
    <div hidden><button id="a"></button></div><div style="display: none; color: red"><button id="b"></button></div>
    <div aria-hidden="true"><span>decoration</span></div></main></body></html>`);
  assert.deepEqual(await axeCheck(w), [], "hidden buttons aren't checked until shown");
  assert.equal(revealAll(w), 2);
  const v = await axeCheck(w);
  assert.deepEqual(v.find((x) => x.id === "button-name")?.targets.sort(), ["#a", "#b"]);
  assert.equal(w.document.querySelector("[aria-hidden]").getAttribute("aria-hidden"), "true", "aria-hidden is part of what's checked");
  assert.equal(w.document.querySelector("#b").parentElement.style.color, "red", "other inline styles stay");
});

test("known counts: new problems fail, and fixed ones ask for the count to come down", () => {
  const v = [{ id: "label", help: "Form elements must have labels", targets: ["#a", "#b"] }];
  assert.deepEqual(againstKnownRules(v, { label: 2 }), []);
  assert.match(againstKnownRules(v, { label: 1 })[0], /label: 2 found, 1 known/);
  assert.match(againstKnownRules([], { label: 2 })[0], /down to 0 from the 2 known/);
});

test("the sidebar and Home's cards", async () => {
  const { createSidebar } = await import("../src/sidebar.ts");
  const nav = main.appendChild(doc.createElement("nav"));
  nav.id = "sidebar";
  nav.setAttribute("aria-label", "Tools");
  const grid = main.appendChild(doc.createElement("div"));
  let state;
  createSidebar({
    root: nav,
    homeGrid: grid,
    tools: [
      { key: "work/kanban", label: "Kanban", icon: "<svg></svg>", description: "Boards and cards." },
      { key: "money/budget", label: "Budget", icon: "<svg></svg>", description: "Money in and out." },
    ],
    groups: [{ id: "money", label: "Money" }, { id: "work", label: "Work" }],
    load: () => state,
    save: (s) => (state = s),
    onOpen: () => {},
    onHome: () => {},
    onCustomize: () => {},
    onChange: () => {},
  });
  assert.ok(nav.querySelectorAll("button").length >= 2 && grid.querySelectorAll("button").length >= 2, "the sidebar and cards were not drawn");
  await clean("the sidebar");
  nav.remove();
  grid.remove();
});

test("a right-click menu, with a submenu row and a grayed-out row", async () => {
  const { openMenu, closeMenu } = await import("../src/menu.ts");
  const btn = main.appendChild(doc.createElement("button"));
  btn.textContent = "More";
  btn.focus();
  openMenu(btn, [
    { label: "Copy", onClick: () => {} },
    { label: "Paste", onClick: () => {}, disabled: true },
    { separator: true },
    { label: "Sort by", submenu: [{ label: "Name", onClick: () => {} }] },
    { label: "Delete", onClick: () => {}, danger: true },
  ]);
  assert.ok(doc.querySelector(".menu"), "the menu did not open");
  await clean("the menu");
  closeMenu();
  btn.remove();
});

test("a modal window with a title and a close button", async () => {
  const { Modal } = await import("../src/modal.ts");
  const backdrop = doc.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.style.display = "none";
  backdrop.innerHTML = `<div class="modal"><div class="modal-header"><span>Settings</span>
    <button class="modal-close-btn" data-modal-close aria-label="Close"><svg></svg></button></div>
    <div class="modal-body"><label>Name <input type="text"></label></div></div>`;
  doc.body.appendChild(backdrop);
  const opener = main.appendChild(doc.createElement("button"));
  opener.textContent = "Open";
  opener.focus();
  const modal = new Modal(backdrop);
  modal.open();
  assert.equal(backdrop.getAttribute("role") ?? backdrop.querySelector("[role=dialog]")?.getAttribute("role"), "dialog", "the modal did not open as a dialog");
  await clean("the modal");
  modal.close();
  backdrop.remove();
  opener.remove();
});

test("toasts, both kinds", async () => {
  const { flash } = await import("../src/toast.ts");
  flash("Saved");
  flash("Couldn't save that file: the disk is full", "error");
  assert.match(doc.body.textContent, /disk is full/, "the toasts were not shown");
  await clean("the toasts");
});
