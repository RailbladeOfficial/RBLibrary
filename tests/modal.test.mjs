/* =============================================================================
   MODAL AND MODAL TABS
   -----------------------------------------------------------------------------
   src/modal.ts run for real against the stand-in page (tests/_fake-dom.mjs),
   plus a few checks read off the source where the point is HOW it does
   something (the order of two steps), which a stand-in page can't show.
   Most of these came across from Swiss RB Knife's checks with the code.

   The bugs these guard:
   - One Escape press both left a field and closed its window, so a Kanban
     card being written vanished on the key meant to step out of one field.
   - Coming back to a window by its back arrow dropped you at the top.
   - A tab held across a handoff outranked the tab a back arrow asked for.
   - Closing a window left its (i) bubble, or an app's suggestion list,
     floating over whatever came next.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();
const { Modal, ModalTabs, addModalCloseHook, setGlobalModalOpenHook } = await import("../src/modal.ts");
const { isTextEntry } = await import("../src/text-entry.ts");

const SRC = fs.readFileSync(path.resolve(import.meta.dirname, "../src/modal.ts"), "utf8").replace(/\r\n/g, "\n");
const FADE_MS = 280;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A backdrop with a panel, header, body and a [data-modal-close] button, on the page. */
function makeModal(id, opts = {}, extraBody = []) {
  const close = el("button", { class: "modal-close-btn", attrs: { "data-modal-close": "" } });
  const body = el("div", { class: "modal-body" }, ...extraBody);
  const backdrop = el("div", { id, class: "modal-backdrop" }, el("div", { class: "modal" }, el("div", { class: "modal-header" }, close), body));
  backdrop.style.display = "none";
  page.body.appendChild(backdrop);
  const modal = new Modal(backdrop, opts);
  return { modal, backdrop, body, close };
}

const escape = (target) => page.fireDocument("keydown", { key: "Escape", target });
const overlay = () => page.document.getElementById("modalOverlay");

test("opening shows the window, dims the app once, and stacks a second one above the first", () => {
  const a = makeModal("a");
  const b = makeModal("b");
  a.modal.open();
  page.flushFrames();
  assert.equal(a.backdrop.style.display, "flex");
  assert.ok(a.backdrop.classList.contains("open"), "never faded in");
  assert.ok(overlay()?.classList.contains("active"), "the shared dim layer is not on");
  assert.ok(page.body.classList.contains("modal-open"), "the page behind still scrolls");
  b.modal.open();
  assert.ok(Number(b.backdrop.style.zIndex) > Number(a.backdrop.style.zIndex), "the second window is under the first");
  assert.equal(page.document.querySelectorAll("#modalOverlay").length, 1, "a second dim layer was made");
  b.modal.close();
  a.modal.close();
  assert.ok(!overlay().classList.contains("active"), "the dim layer stayed on with nothing open");
  assert.ok(!page.body.classList.contains("modal-open"));
});

test("the dim layer in the app's own markup is the one used", async () => {
  // Run in a page that already has it, as Swiss RB Knife's does: checked by
  // the count above staying at one, and here by the id being found, not made.
  assert.equal(overlay().parentElement, page.body);
});

test("Escape closes only the top window", () => {
  const a = makeModal("esc-a");
  const b = makeModal("esc-b");
  a.modal.open();
  b.modal.open();
  escape(page.body);
  assert.ok(!b.modal.isOpen, "the top window stayed open");
  assert.ok(a.modal.isOpen, "Escape closed the window underneath too");
  a.modal.close();
});

test("Escape from a field leaves the field first, and the next press closes the window", () => {
  const field = el("input");
  const { modal } = makeModal("esc-field", {}, [field]);
  modal.open();
  field.focus();
  const first = escape(field);
  assert.ok(modal.isOpen, "one press left the field AND closed the window");
  assert.equal(field.blurred, 1, "the field was not left");
  assert.ok(first.defaultPrevented);
  escape(page.body);
  assert.ok(!modal.isOpen, "the second press did not close it");
});

test("Escape from a field in a window BEHIND the top one closes the top one", () => {
  const field = el("textarea");
  const a = makeModal("behind-a", {}, [field]);
  const b = makeModal("behind-b");
  a.modal.open();
  b.modal.open();
  escape(field);
  assert.ok(!b.modal.isOpen);
  assert.equal(field.blurred ?? 0, 0);
  a.modal.close();
});

test("onEscape can take the press (go back instead of closing), and closeOnEsc: false ignores it", () => {
  let asked = 0;
  const { modal } = makeModal("esc-back", { onEscape: () => (asked++, true) });
  modal.open();
  escape(page.body);
  assert.equal(asked, 1, "onEscape was never asked");
  assert.ok(modal.isOpen, "closed even though onEscape handled the press");
  modal.close();

  const stay = makeModal("esc-off", { closeOnEsc: false });
  stay.modal.open();
  escape(page.body);
  assert.ok(stay.modal.isOpen, "closeOnEsc: false still closed on Escape");
  stay.modal.close();
});

test("a [data-modal-close] control closes its window; the backdrop only does when asked", () => {
  const { modal, close, backdrop } = makeModal("close-btn");
  modal.open();
  backdrop.dispatch("click");
  assert.ok(modal.isOpen, "a click on the dimmed area closed it by default");
  close.dispatch("click");
  assert.ok(!modal.isOpen, "the X did not close it");

  const opt = makeModal("close-backdrop", { closeOnBackdrop: true });
  opt.modal.open();
  opt.backdrop.dispatch("click");
  assert.ok(!opt.modal.isOpen, "closeOnBackdrop: true did not close on a backdrop click");
});

test("every close runs the close hooks, and onOpen / onClosed run at their moments", async () => {
  let hooks = 0;
  let opened = 0;
  let closed = 0;
  let globalOpens = 0;
  addModalCloseHook(() => hooks++);
  setGlobalModalOpenHook(() => globalOpens++);
  const { modal, close } = makeModal("hooks", { onOpen: () => opened++, onClosed: () => closed++ });
  modal.open();
  assert.equal(opened, 1);
  assert.equal(globalOpens, 1, "the global open hook did not run");
  close.dispatch("click");
  assert.equal(hooks, 1, "closing by the X skipped the close hooks");
  assert.equal(closed, 0, "onClosed ran before the fade finished");
  await wait(FADE_MS + 40);
  assert.equal(closed, 1, "onClosed never ran");
  assert.equal(modal.root.style.display, "none");

  modal.open();
  escape(page.body);
  assert.equal(hooks, 2, "closing by Escape skipped the close hooks");
  setGlobalModalOpenHook(() => {});
  await wait(FADE_MS + 40);
});

test("replaceModal hides the parent without running its onClosed", async () => {
  let parentClosed = 0;
  const parent = makeModal("parent", { onClosed: () => parentClosed++ });
  const child = makeModal("child", { replaceModal: parent.modal });
  parent.modal.open();
  child.modal.open();
  assert.ok(!parent.modal.isOpen);
  assert.equal(parent.backdrop.style.display, "none");
  assert.ok(overlay().classList.contains("active"), "the dim layer flickered off between the two");
  child.modal.close();
  await wait(FADE_MS + 40);
  assert.equal(parentClosed, 0, "the parent's onClosed ran on a replace");
});

test("a window you come back to is where you left it; a fresh open starts at the top", async () => {
  const parent = makeModal("scroll-parent");
  const child = makeModal("scroll-child");
  parent.modal.open();
  page.flushFrames();
  parent.body.scrollTop = 300;
  parent.modal.close({ handoff: true });
  child.modal.open();
  // The child's back arrow: close it and reopen the parent.
  child.modal.close();
  parent.modal.open();
  page.flushFrames();
  assert.equal(parent.body.scrollTop, 300, "the back arrow dropped you at the top");
  parent.modal.close();
  await wait(FADE_MS + 40);
  parent.modal.open();
  page.flushFrames();
  assert.equal(parent.body.scrollTop, 0, "a fresh open kept the old position");
  parent.modal.close();
  await wait(FADE_MS + 40);
});

test("a handoff nobody comes back from is forgotten once every window is shut", async () => {
  const parent = makeModal("held-parent");
  const child = makeModal("held-child");
  parent.modal.open();
  page.flushFrames();
  parent.body.scrollTop = 120;
  parent.modal.close({ handoff: true });
  child.modal.open();
  child.modal.close(); // dismissed with its X: nothing hands back
  await wait(FADE_MS + 40);
  parent.modal.open();
  page.flushFrames();
  assert.equal(parent.body.scrollTop, 0, "a later fresh open inherited the abandoned position");
  parent.modal.close();
  await wait(FADE_MS + 40);
});

test("tabs: a fresh open starts on the first tab, select() names the next, and every close forgets", () => {
  const btnA = el("button", { class: "modal-tab", data: { demoTab: "a" } });
  const btnB = el("button", { class: "modal-tab", data: { demoTab: "b" } });
  const paneA = el("div", { id: "paneA", class: "modal-tab-pane" });
  const paneB = el("div", { id: "paneB", class: "modal-tab-pane" });
  const panel = el("div", { id: "tabbed", class: "modal" }, el("div", { class: "modal-header" }), el("div", { class: "modal-body" }, btnA, btnB, paneA, paneB));
  const backdrop = el("div", { class: "modal-backdrop" }, panel);
  page.body.appendChild(backdrop);
  const shown = [];
  const tabs = new ModalTabs({ scope: "#tabbed", key: "demoTab", panes: { a: "paneA", b: "paneB" }, onActivate: (t) => shown.push(t) });
  const modal = new Modal(backdrop, { tabs });

  modal.open();
  assert.equal(tabs.active, "a");
  assert.equal(paneB.style.display, "none");
  assert.ok(btnA.classList.contains("active"));
  btnB.dispatch("click");
  assert.equal(tabs.active, "b");
  assert.equal(paneA.style.display, "none");
  assert.equal(paneB.style.display, "");

  modal.close({ handoff: true });
  modal.open();
  assert.equal(tabs.active, "a", "a handoff kept the tab; every close must forget it");
  modal.close();

  tabs.select("b");
  modal.open();
  assert.equal(tabs.active, "b", "select() before open was ignored");
  assert.deepEqual(shown.slice(-1), ["b"]);
  modal.close();
});

test("isTextEntry: typing fields count, other controls do not", () => {
  const input = (type) => Object.assign(el("input"), { type });
  for (const t of ["text", "search", "url", "tel", "email", "password", "number", ""]) assert.ok(isTextEntry(input(t)), t || "(no type)");
  for (const t of ["checkbox", "radio", "range", "color", "file", "button"]) assert.ok(!isTextEntry(input(t)), t);
  assert.ok(isTextEntry(el("textarea")));
  assert.ok(isTextEntry(Object.assign(el("div"), { isContentEditable: true })));
  assert.ok(!isTextEntry(el("div")));
  assert.ok(!isTextEntry(null));
});

/* ---------------------------------------------------------------------------
   Read off the source: the order of steps, which the stand-in page can't show
--------------------------------------------------------------------------- */

test("Escape reads the field off the event, and leaves it before anything closes", () => {
  // A field with its own Escape handler has usually blurred itself by the
  // time this runs, so document.activeElement would read as the body and the
  // press that left the field would close the window too.
  assert.match(SRC, /const from = e\.target;/, "the field must come off the event, not off document.activeElement");
  assert.match(SRC, /import \{ isTextEntry \} from "\.\/text-entry\.ts"/, "modal.ts must use the one isTextEntry");
  const handler = SRC.slice(SRC.indexOf('if (e.key !== "Escape") return;'));
  const blur = handler.search(/isTextEntry\(from\)[\s\S]{0,200}from\.blur\(\);\s*return;/);
  const close = handler.indexOf("top.close();");
  assert.ok(blur !== -1 && close !== -1 && blur < close, "the blur has to come first, and return");
  assert.match(SRC, /if \(top\.handleEscape\(\)\) return;\s*top\.close\(\);/, "onEscape is not asked before closing");
});

test("there is exactly one place a modal forgets its tab, and it runs before the handoff branch", () => {
  assert.doesNotMatch(SRC, /deferredTabResets/);
  assert.match(SRC, /tabs\?\.reset\(\);[\s\S]{0,60}if \(opts\.handoff\)/);
  assert.equal((SRC.match(/tabs\?\.reset\(\)/g) ?? []).length, 1);
});

test("the scroll position is restored a frame after open, so onOpen cannot render over it", () => {
  assert.match(SRC, /requestAnimationFrame\(\(\) => \{[\s\S]{0,300}this\.restoreScroll\(\)/);
  assert.match(SRC, /scrollRegions\(\)[\s\S]{0,200}\.modal-body, \.modal-tab-pane/, "the body AND the tab panes both scroll");
});

test("the close-fade timer is at least as long as the close transition in overlays.css", () => {
  const css = fs.readFileSync(path.resolve(import.meta.dirname, "../overlays/overlays.css"), "utf8");
  const longest = Math.max(...[...css.matchAll(/\.modal \{[\s\S]*?\}/g)].flatMap((m) => [...m[0].matchAll(/([\d.]+)s\b/g)].map((x) => Number(x[1]) * 1000)));
  const fade = Number(SRC.match(/const MODAL_FADE_MS = (\d+);/)[1]);
  assert.ok(fade >= longest, `MODAL_FADE_MS ${fade} is shorter than the ${longest}ms transition`);
});
