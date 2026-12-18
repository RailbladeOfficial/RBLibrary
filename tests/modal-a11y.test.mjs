/* =============================================================================
   MODALS FOR SCREEN READERS AND THE KEYBOARD
   -----------------------------------------------------------------------------
   src/modal.ts run for real against the stand-in page (tests/_fake-dom.mjs).
   The rules are in docs/accessibility.md.

   What these guard (all true of every modal before RBLibrary 0.5.0):
   - A modal was a plain <div>: a screen reader never said a window had
     opened, nor what it was called.
   - Focus stayed on the button that opened it, behind the window, and Tab
     walked on through the app the window covers.
   - Closing a window left focus on a control that had just vanished, so the
     next Tab started from the top of the page.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();
const { Modal } = await import("../src/modal.ts");

const svg = () => el("svg");

/** A modal shaped like Swiss RB Knife's: header of [back?] <span>title</span>
 *  [close], then a body with the given controls. */
function makeModal(id, { title = "Window", back = false, opts = {}, body = [] } = {}) {
  const close = el("button", { class: "modal-close-btn modal-header-right", attrs: { "data-modal-close": "" } }, svg());
  const header = el("div", { class: "modal-header" });
  const backBtn = back ? el("button", { class: "nav-back-btn modal-header-left" }, svg()) : null;
  if (backBtn) header.appendChild(backBtn);
  const titleEl = header.appendChild(el("span", { text: title }));
  header.appendChild(close);
  const panel = el("div", { class: "modal" }, header, el("div", { class: "modal-body" }, ...body));
  const backdrop = el("div", { id, class: "modal-backdrop" }, panel);
  backdrop.style.display = "none";
  page.body.appendChild(backdrop);
  const modal = new Modal(backdrop, opts);
  return { modal, backdrop, panel, close, backBtn, titleEl };
}

/** A button on the app's page, behind every modal. */
function appButton(text = "Open") {
  return page.body.appendChild(el("button", { text }));
}

const tab = (shiftKey = false) => page.fireDocument("keydown", { key: "Tab", shiftKey, target: page.document.activeElement });
const focused = () => page.document.activeElement;

test("a modal is a dialog, named by its title", () => {
  const { panel, titleEl } = makeModal("named", { title: "App Settings" });
  assert.equal(panel.getAttribute("role"), "dialog");
  assert.equal(panel.getAttribute("aria-modal"), "true");
  assert.ok(titleEl.id, "the title was given no id to point at");
  assert.equal(panel.getAttribute("aria-labelledby"), titleEl.id);
});

test("a header's .modal-title is the title, even after a button", () => {
  const header = el("div", { class: "modal-header" }, el("button", { text: "Reset" }), el("span", { text: "not it" }), el("h2", { class: "modal-title", id: "t", text: "Theme" }));
  const panel = el("div", { class: "modal" }, header);
  const backdrop = page.body.appendChild(el("div", { class: "modal-backdrop" }, panel));
  new Modal(backdrop);
  assert.equal(panel.getAttribute("aria-labelledby"), "t");
});

test("what the app's markup says about the dialog is kept", () => {
  const panel = el("div", { class: "modal", attrs: { role: "alertdialog", "aria-label": "Delete board?" } }, el("div", { class: "modal-header" }, el("span", { text: "x" })));
  const backdrop = page.body.appendChild(el("div", { class: "modal-backdrop" }, panel));
  new Modal(backdrop);
  assert.equal(panel.getAttribute("role"), "alertdialog");
  assert.equal(panel.getAttribute("aria-label"), "Delete board?");
  assert.equal(panel.getAttribute("aria-labelledby"), null);
});

test("icon-only close and back buttons get a name, from their title where they have one", () => {
  const { close, backBtn } = makeModal("chrome", { back: true });
  assert.equal(close.getAttribute("aria-label"), "Close");
  assert.equal(backBtn.getAttribute("aria-label"), "Back");
  assert.equal(close.children[0].getAttribute("aria-hidden"), "true", "the X icon is read as well as the name");

  const titled = el("button", { class: "nav-back-btn" }, svg());
  titled.title = "Back to Settings";
  const named = el("button", { class: "modal-close-btn", attrs: { "aria-label": "Done" } });
  const backdrop = page.body.appendChild(el("div", { class: "modal-backdrop" }, el("div", { class: "modal" }, el("div", { class: "modal-header" }, titled, named))));
  new Modal(backdrop);
  assert.equal(titled.getAttribute("aria-label"), "Back to Settings");
  assert.equal(named.getAttribute("aria-label"), "Done", "an app's own name was replaced");
});

test("opening moves focus to the window, or to its [autofocus] control", () => {
  const opener = appButton();
  opener.focus();
  const plain = makeModal("plain");
  plain.modal.open();
  assert.equal(focused(), plain.panel, "focus stayed behind the window");
  assert.equal(plain.panel.getAttribute("tabindex"), "-1", "the panel can't take focus, or joined the Tab order");
  plain.modal.close();

  const field = el("input", { attrs: { autofocus: "" } });
  const form = makeModal("form", { body: [el("button", { text: "First" }), field] });
  opener.focus();
  form.modal.open();
  assert.equal(focused(), field);
  form.modal.close();
});

test("closing puts focus back on what opened it", () => {
  const opener = appButton();
  const { modal, close } = makeModal("return", { body: [el("button", { text: "OK" })] });
  opener.focus();
  modal.open();
  close.focus();
  close.dispatch("click");
  assert.equal(focused(), opener);
});

test("Escape puts focus back the same way", () => {
  const opener = appButton();
  const { modal } = makeModal("esc-return");
  opener.focus();
  modal.open();
  page.fireDocument("keydown", { key: "Escape", target: focused() });
  assert.ok(!modal.isOpen);
  assert.equal(focused(), opener);
});

test("a window stacked on another hands focus back to the control in it that opened it", () => {
  const opener = appButton();
  const inner = el("button", { text: "Choose" });
  const parent = makeModal("stack-parent", { body: [el("button", { text: "A" }), inner] });
  const child = makeModal("stack-child");
  opener.focus();
  parent.modal.open();
  inner.focus();
  child.modal.open();
  assert.equal(focused(), child.panel);
  child.modal.close();
  assert.equal(focused(), inner, "focus did not come back to the button that opened the child");
  parent.modal.close();
  assert.equal(focused(), opener);
});

test("Back to a parent gives back the control that was focused in it", () => {
  // The App Settings > Choose Theme > Back flow: close with handoff, open the
  // child, then the child's Back closes it and reopens the parent.
  const opener = appButton("Settings");
  const choose = el("button", { text: "Choose Theme" });
  const parent = makeModal("hand-parent", { body: [el("button", { text: "Other" }), choose] });
  const child = makeModal("hand-child", { back: true });
  opener.focus();
  parent.modal.open();
  choose.focus();
  parent.modal.close({ handoff: true });
  child.modal.open();
  assert.equal(focused(), child.panel);

  child.backBtn.focus();
  child.modal.close();
  parent.modal.open();
  assert.equal(focused(), choose, "the return started the parent over instead of where it was left");

  parent.modal.close();
  assert.equal(focused(), opener, "the parent no longer remembers what opened it");
});

test("the same holds when Back opens the parent before closing the child", () => {
  const opener = appButton("Settings");
  const choose = el("button", { text: "Choose Theme" });
  const parent = makeModal("order-parent", { body: [choose] });
  const child = makeModal("order-child", { back: true });
  opener.focus();
  parent.modal.open();
  choose.focus();
  parent.modal.close({ handoff: true });
  child.modal.open();
  child.backBtn.focus();
  parent.modal.open();
  child.modal.close();
  assert.equal(focused(), choose, "closing the child pulled focus out of the parent");
  parent.modal.close();
  assert.equal(focused(), opener);
});

test("a child dismissed with its X goes back past its hidden parent to what opened that", () => {
  const opener = appButton("Settings");
  const choose = el("button", { text: "Choose Theme" });
  const parent = makeModal("x-parent", { body: [choose] });
  const child = makeModal("x-child", { back: true });
  opener.focus();
  parent.modal.open();
  choose.focus();
  parent.modal.close({ handoff: true });
  child.modal.open();
  child.close.focus();
  child.close.dispatch("click");
  assert.equal(focused(), opener, "focus was left on a button in a window that's closed");
});

test("replaceModal returns the same way as a handoff", () => {
  const opener = appButton();
  const edit = el("button", { text: "Edit bill" });
  const parent = makeModal("rep-parent", { body: [edit] });
  const child = makeModal("rep-child", { opts: { replaceModal: parent.modal } });
  opener.focus();
  parent.modal.open();
  edit.focus();
  child.modal.open();
  assert.ok(!parent.modal.isOpen);
  child.modal.close();
  parent.modal.open();
  assert.equal(focused(), edit);
  parent.modal.close();
  assert.equal(focused(), opener);
});

test("a close while the user is elsewhere doesn't pull focus back", () => {
  const opener = appButton();
  const elsewhere = appButton("Elsewhere");
  const { modal } = makeModal("elsewhere");
  opener.focus();
  modal.open();
  elsewhere.focus();
  modal.close();
  assert.equal(focused(), elsewhere);
});

test("Tab and Shift+Tab go round the top window and never leave it", () => {
  const first = el("button", { text: "First" });
  const hidden = el("button", { text: "Hidden" });
  hidden.style.display = "none";
  const disabled = el("button", { text: "Off" });
  disabled.disabled = true;
  const skipped = el("button", { text: "Skipped", attrs: { tabindex: "-1" } });
  const last = el("input");
  const { modal, close } = makeModal("trap", { body: [first, hidden, disabled, skipped, last] });
  appButton().focus();
  modal.open();

  // From the panel itself (where open put focus), Tab goes to the first stop:
  // the close button in the header.
  let e = tab();
  assert.ok(e.defaultPrevented);
  assert.equal(focused(), close);

  last.focus();
  e = tab();
  assert.ok(e.defaultPrevented, "Tab from the last control left the window");
  assert.equal(focused(), close);

  e = tab(true);
  assert.ok(e.defaultPrevented, "Shift+Tab from the first control left the window");
  assert.equal(focused(), last);

  first.focus();
  e = tab();
  assert.ok(!e.defaultPrevented, "Tab between two controls inside the window was stopped");
  modal.close();
});

test("Tab in a window with nothing to stop on stays on the window", () => {
  const backdrop = page.body.appendChild(el("div", { class: "modal-backdrop" }, el("div", { class: "modal" }, el("div", { class: "modal-body" }))));
  const modal = new Modal(backdrop);
  modal.open();
  const e = tab();
  assert.ok(e.defaultPrevented);
  assert.equal(focused(), backdrop.children[0]);
  modal.close();
});

test("with no window open, Tab is left alone", () => {
  appButton().focus();
  assert.ok(!tab().defaultPrevented);
});
