/* =============================================================================
   THE APP BEHIND AN OPEN WINDOW
   -----------------------------------------------------------------------------
   src/modal.ts run for real against the stand-in page (tests/_fake-dom.mjs).
   The rules are in docs/accessibility.md and modal.ts's header.

   What these guard (true of RBLibrary 0.5.0, found by the user with NVDA):
   - In browse mode NVDA moves focus itself, with no keydown for the Tab trap
     to catch, so after arrowing in Choose Theme, Tab read the sidebar and the
     screen behind the window. aria-modal alone didn't hide them.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();
const { Modal } = await import("../src/modal.ts");

const inert = (node) => node.hasAttribute("inert");
const focused = () => page.document.activeElement;

/** The app's page: a sidebar and a main screen inside #app, and the app's
 *  windows as siblings of them (as in Swiss RB Knife), plus RBLibrary's
 *  floating pieces on <body>. */
const sidebar = el("nav", { id: "sidebar" }, el("button", { text: "Kanban" }));
const opener = el("button", { text: "Settings" });
const screen = el("main", { id: "screen" }, opener);
const app = page.body.appendChild(el("div", { id: "app" }, sidebar, screen));
const toasts = page.body.appendChild(el("div", { id: "toastContainer" }, el("div", { class: "toast", text: "Saved" })));
const bubble = page.body.appendChild(el("div", { id: "rbInfoBubble", attrs: { role: "status", "aria-live": "polite" } }));
const live = page.body.appendChild(el("div", { id: "rbAnnounceAssertive", attrs: { "aria-live": "assertive" } }));
const footer = page.body.appendChild(el("footer", { id: "footer" }));

function makeModal(id, { body = [], parent = app, opts = {} } = {}) {
  const header = el("div", { class: "modal-header" }, el("span", { text: id }), el("button", { class: "modal-close-btn", attrs: { "data-modal-close": "" } }));
  const panel = el("div", { class: "modal" }, header, el("div", { class: "modal-body" }, ...body));
  const backdrop = parent.appendChild(el("div", { id, class: "modal-backdrop" }, panel));
  backdrop.style.display = "none";
  return { modal: new Modal(backdrop, opts), backdrop, panel };
}

/** Nothing on the page is inert: what a test must leave behind. */
function assertNothingInert(why) {
  const all = [page.body, ...page.body.querySelectorAll("div, nav, main, footer, button")];
  const left = all.filter(inert).map((n) => n.id || n.tagName);
  assert.deepEqual(left, [], why);
}

test("an open window makes the app behind it inert, and closing gives it back", () => {
  const ok = el("button", { text: "OK" });
  const { modal, backdrop } = makeModal("settings", { body: [ok] });
  opener.focus();
  modal.open();
  assert.ok(inert(sidebar), "the sidebar behind the window can still be reached");
  assert.ok(inert(screen), "the screen behind the window can still be reached");
  assert.ok(inert(footer));
  assert.ok(!inert(app), "#app holds the window, so it must stay live");
  assert.ok(!inert(backdrop), "the window itself was made inert");

  modal.close();
  assertNothingInert("closing left part of the app inert");
  assert.equal(focused(), opener, "focus couldn't go back to the opener");
});

test("toasts, the (i) bubble and the live regions stay live over a window", () => {
  const { modal } = makeModal("keeps");
  modal.open();
  assert.ok(!inert(toasts), "toasts can't be read over a window");
  assert.ok(!inert(bubble), "the (i) bubble can't be read over a window");
  assert.ok(!inert(live), "announcements can't be read over a window");
  modal.close();
});

test("something the app marks data-rb-above-modal stays live", () => {
  const list = page.body.appendChild(el("div", { id: "suggest", attrs: { "data-rb-above-modal": "" } }));
  const { modal } = makeModal("marked");
  modal.open();
  assert.ok(!inert(list));
  modal.close();
  list.remove();
});

test("what the app made inert itself stays inert after the window closes", () => {
  const own = page.body.appendChild(el("div", { id: "own", attrs: { inert: "" } }));
  const { modal } = makeModal("own-inert");
  modal.open();
  modal.close();
  assert.ok(inert(own), "the app's own inert was taken off");
  own.remove();
});

test("a window stacked on another makes the one underneath inert, then gives it back", () => {
  const choose = el("button", { text: "Choose" });
  const parent = makeModal("stack-parent", { body: [choose] });
  const child = makeModal("stack-child");
  opener.focus();
  parent.modal.open();
  choose.focus();
  child.modal.open();
  assert.ok(inert(parent.backdrop), "the window underneath can still be reached");
  assert.ok(!inert(child.backdrop));

  child.modal.close();
  assert.ok(!inert(parent.backdrop), "the window underneath stayed inert");
  assert.ok(inert(sidebar), "the app came back while a window is still open");
  assert.equal(focused(), choose);
  parent.modal.close();
  assertNothingInert("the stack left something inert");
});

test("a window nested inside another window's backdrop keeps its holder live", () => {
  const outer = makeModal("outer");
  const inner = makeModal("inner", { parent: outer.backdrop });
  outer.modal.open();
  inner.modal.open();
  assert.ok(!inert(outer.backdrop), "the holder was made inert, and the window in it with it");
  assert.ok(!inert(inner.backdrop));
  assert.ok(inert(outer.panel), "the covered window's panel can still be reached");
  inner.modal.close();
  assert.ok(!inert(outer.panel));
  outer.modal.close();
  assertNothingInert("nesting left something inert");
});

test("a handoff and its Back leave the right things inert", () => {
  const choose = el("button", { text: "Choose Theme" });
  const parent = makeModal("hand-parent", { body: [choose] });
  const child = makeModal("hand-child");
  opener.focus();
  parent.modal.open();
  choose.focus();
  parent.modal.close({ handoff: true });
  child.modal.open();
  assert.ok(inert(sidebar));
  assert.ok(!inert(child.backdrop));

  child.modal.close();
  parent.modal.open();
  assert.ok(inert(sidebar));
  assert.ok(inert(child.backdrop));
  assert.ok(!inert(parent.backdrop));
  assert.equal(focused(), choose);
  parent.modal.close();
  assertNothingInert("the handoff left something inert");
});

test("focus that gets out of the window is pulled back to where it was", () => {
  const a = el("button", { text: "A" });
  const b = el("button", { text: "B" });
  const { modal, panel } = makeModal("guard", { body: [a, b] });
  opener.focus();
  modal.open();
  b.focus();
  page.fireDocument("focusin", { target: b });

  // A screen reader moves focus to the sidebar on its own.
  const outside = sidebar.children[0];
  outside.focus();
  page.fireDocument("focusin", { target: outside });
  assert.equal(focused(), b, "focus was left behind the window");

  // With nothing noted yet, it goes where an open would put it.
  modal.close();
  modal.open();
  outside.focus();
  page.fireDocument("focusin", { target: outside });
  assert.equal(focused(), panel);
  modal.close();
});

test("focus on a toast or the (i) bubble is left alone", () => {
  const { modal } = makeModal("guard-keep", { body: [el("button", { text: "A" })] });
  modal.open();
  const toast = toasts.children[0];
  toast.focus();
  page.fireDocument("focusin", { target: toast });
  assert.equal(focused(), toast, "focus on a toast was pulled away");
  modal.close();
});

test("with no window open, focus goes where it likes", () => {
  const outside = sidebar.children[0];
  outside.focus();
  page.fireDocument("focusin", { target: outside });
  assert.equal(focused(), outside);
  assertNothingInert("something was inert with no window open");
});
