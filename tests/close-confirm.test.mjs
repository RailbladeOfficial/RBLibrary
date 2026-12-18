/* =============================================================================
   CLOSE CONFIRMATION
   -----------------------------------------------------------------------------
   src/close-confirm.ts run for real against the stand-in page, with a stand-in
   window that records what is asked of it. Carried over from Swiss RB Knife's
   checks, which could only read its source as text; these press the keys.

   The bugs these guard:
   - Alt+F4 answered with the mouse only: focus has to land on the quit button
     (SRBK card #310), Tab has to stay between the two buttons, and backing out
     has to give focus back.
   - Tab from the quit button went nowhere: the modal's own Tab trap, on the
     document, undid the move the confirmation had just made.
   - Quitting inside a tool's save delay lost the edit; a flush that failed or
     hung trapped someone in the app.
   - A confirmed quit was caught by the close listener and asked again.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();
const { setupCloseConfirm, DEFAULT_CLOSE_CONFIRM_LABEL, DEFAULT_CLOSE_CANCEL_LABEL, DEFAULT_QUIT_FLUSH_DEADLINE_MS } =
  await import("../src/close-confirm.ts");

const FADE_MS = 280;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A window that records close requests and closes. */
function fakeWindow() {
  const win = { handler: null, closes: 0, unlistened: 0, order: [] };
  win.onCloseRequested = (fn) => {
    win.handler = fn;
    return Promise.resolve(() => {
      win.unlistened++;
      win.order.push("unlisten");
      win.handler = null;
    });
  };
  win.close = async () => {
    win.closes++;
    win.order.push("close");
  };
  /** What the OS does on Alt+F4: asks, and closes unless prevented. */
  win.request = () => {
    let prevented = false;
    win.handler?.({ preventDefault: () => (prevented = true) });
    return prevented;
  };
  return win;
}

/** One confirmation on a fresh page section. Each test makes its own; the
 *  ids repeat, so tests look things up through the returned handles. */
async function make(opts = {}) {
  const win = fakeWindow();
  const logged = [];
  const confirm = setupCloseConfirm({ window: win, appName: "Test App", log: (what) => logged.push(what), ...opts });
  await Promise.resolve(); // the close listener's handle arrives
  const backdrop = page.body.children[page.body.children.length - 1];
  const [confirmBtn, cancelBtn] = backdrop.querySelectorAll("button");
  return { win, confirm, backdrop, confirmBtn, cancelBtn, logged };
}

const focused = () => page.document.activeElement;

test("it is a named dialog with the house wording, and the app can change it", async () => {
  const plain = await make();
  const panel = plain.backdrop.querySelector(".modal");
  assert.equal(plain.backdrop.id, "exitBackdrop");
  assert.equal(panel.id, "exitModal");
  assert.equal(panel.getAttribute("role"), "dialog");
  assert.ok(panel.getAttribute("aria-labelledby"), "the dialog has no name");
  assert.equal(panel.getAttribute("aria-describedby"), "exitMessage", "the question is not read with the dialog");
  assert.equal(panel.querySelector(".modal-header").children[0].textContent, "Close App");
  assert.equal(panel.querySelector("#exitMessage").textContent, "Close Test App?");
  assert.equal(plain.confirmBtn.id, "exitConfirmBtn");
  assert.equal(plain.confirmBtn.textContent, DEFAULT_CLOSE_CONFIRM_LABEL);
  assert.equal(plain.cancelBtn.id, "exitCancelBtn");
  assert.equal(plain.cancelBtn.textContent, DEFAULT_CLOSE_CANCEL_LABEL);
  assert.ok(plain.cancelBtn.classList.contains("modal-cancel-btn"));
  assert.equal(plain.confirmBtn.getAttribute("type"), "button");

  const worded = await make({ message: "Put it back in the drawer?", title: "Leaving?", confirmLabel: "Yes", cancelLabel: "No" });
  assert.equal(worded.backdrop.querySelector("#exitMessage").textContent, "Put it back in the drawer?");
  assert.equal(worded.backdrop.querySelector(".modal-header").children[0].textContent, "Leaving?");
  assert.equal(worded.confirmBtn.textContent, "Yes");
  assert.equal(worded.cancelBtn.textContent, "No");
});

test("Alt+F4 is stopped and asks, with focus on the quit button", async () => {
  const { win, confirm, confirmBtn } = await make();
  assert.equal(win.request(), true, "the window closed without asking");
  assert.ok(confirm.isOpen);
  assert.equal(focused(), confirmBtn, "Enter would not quit");
  // A second Alt+F4 while it is open lands on the quit button again.
  confirmBtn.blur();
  assert.equal(win.request(), true);
  assert.equal(focused(), confirmBtn);
  confirm.cancel();
  await wait(FADE_MS + 20);
});

test("Tab and Shift+Tab move between the two buttons and nowhere else", async () => {
  const { confirm, confirmBtn, cancelBtn } = await make();
  confirm.open();
  page.flushFrames();
  // Dispatched from the focused button, so it passes through the
  // confirmation AND the modal's document-level trap, as a real key does.
  const tab = (shiftKey = false) => focused().dispatch("keydown", { key: "Tab", shiftKey });
  assert.equal(focused(), confirmBtn);
  assert.ok(tab().defaultPrevented, "Tab would walk into the page behind");
  assert.equal(focused(), cancelBtn, "Tab from the quit button went nowhere");
  tab();
  assert.equal(focused(), confirmBtn);
  tab(true);
  assert.equal(focused(), cancelBtn);
  tab(true);
  assert.equal(focused(), confirmBtn);
  confirm.cancel();
  await wait(FADE_MS + 20);
});

test("backing out gives focus back to where it was", async () => {
  const field = page.body.appendChild(el("input"));
  const { confirm, cancelBtn } = await make();
  field.focus();
  confirm.open();
  cancelBtn.click();
  await wait(FADE_MS + 20);
  assert.ok(!confirm.isOpen);
  assert.equal(focused(), field, "a half-typed field lost its place");
  field.remove();
});

test("quitting writes out every queued save together, then closes", async () => {
  const { win, confirm, confirmBtn } = await make();
  const done = [];
  let running = 0;
  let together = 0;
  for (const name of ["a", "b"]) {
    confirm.flushOnQuit(name, async () => {
      running++;
      together = Math.max(together, running);
      await wait(30);
      running--;
      done.push(name);
      win.order.push(`flush ${name}`);
    });
  }
  confirm.open();
  confirmBtn.click();
  await wait(100);
  assert.deepEqual(done.sort(), ["a", "b"]);
  assert.equal(together, 2, "the flushes ran one after another");
  assert.equal(win.closes, 1);
  assert.ok(win.order.indexOf("close") > win.order.indexOf("flush a"), "the window closed before the saves");
  assert.ok(win.order.indexOf("unlisten") < win.order.indexOf("close"), "the close would be caught and asked again");
  // The close it asked for goes through.
  assert.equal(win.request(), false);
});

test("a flush that fails is logged and one that hangs is left behind", async () => {
  const { win, confirm, logged } = await make({ flushDeadlineMs: 50 });
  confirm.flushOnQuit("broken", () => {
    throw new Error("disk full");
  });
  confirm.flushOnQuit("stuck", () => new Promise(() => {}));
  const started = Date.now();
  await confirm.quit();
  assert.equal(win.closes, 1, "a bad flush trapped someone in the app");
  assert.ok(Date.now() - started < 1000, "the quit waited past its deadline");
  assert.equal(logged.length, 1);
  assert.match(logged[0], /broken/, "the log does not say whose save failed");
  assert.equal(DEFAULT_QUIT_FLUSH_DEADLINE_MS, 2000);
});

test("closeWithoutAsking closes straight away when there is nothing to lose", async () => {
  let locked = true;
  const { win, confirm } = await make({ closeWithoutAsking: () => locked });
  assert.equal(win.request(), false, "the lock screen asked before closing");
  await wait(10);
  assert.ok(!confirm.isOpen);
  assert.equal(win.closes, 1);
});

test("asking is checked again on every close request", async () => {
  let locked = true;
  const { win, confirm } = await make({ closeWithoutAsking: () => locked });
  locked = false;
  assert.equal(win.request(), true, "it stopped asking once it had skipped once");
  confirm.cancel();
  await wait(FADE_MS + 20);
});

test("a page reload drops the close listener, so the new page's works", async () => {
  const { win } = await make();
  page.fireWindow("beforeunload");
  assert.ok(win.unlistened >= 1, "the old page's listener outlives the reload");
});
