/* =============================================================================
   TOASTS
   -----------------------------------------------------------------------------
   src/toast.ts run for real against the stand-in page, with Node's mock
   clock, so a five-second toast takes no time at all.

   The behavior these guard, all of it carried over from Swiss RB Knife:
   - A toast that fires while the app is in the background waits, unstarted,
     until the user is back, then gets at least TOAST_RETURN_MS.
   - Once seen, a toast counts down even if the user leaves again.
   - Hover pauses, click dismisses, and a fifth toast pushes out the oldest.
   ========================================================================== */

import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./_fake-dom.mjs";

const page = installFakeDom();
mock.timers.enable({ apis: ["setTimeout", "Date"] });
const { flash, setupToasts, MAX_TOASTS, TOAST_RETURN_MS, DEFAULT_TOAST_MS } = await import("../src/toast.ts");

const cues = [];
let unseen = 0;
setupToasts({ playCue: (kind) => cues.push(kind), onUnseen: () => unseen++ });

const container = () => page.document.getElementById("toastContainer");
const live = () => (container()?.children ?? []).filter((t) => !t.classList.contains("hide"));
/** Lets every hiding toast finish its exit animation. */
const finishAnimations = () => [...(container()?.children ?? [])].filter((t) => t.classList.contains("hide")).forEach((t) => t.dispatch("animationend"));
const clear = () => {
  live().forEach((t) => t.dispatch("click"));
  finishAnimations();
};
const setVisible = (on) => {
  page.document.focused = on;
  page.fireWindow(on ? "focus" : "blur");
};

test("a toast shows its message and kind, plays its cue, and goes after five seconds", () => {
  flash("Saved");
  assert.equal(live().length, 1);
  assert.equal(live()[0].textContent, "Saved");
  assert.equal(live()[0].className, "toast success");
  assert.deepEqual(cues, ["success"]);
  mock.timers.tick(DEFAULT_TOAST_MS - 1);
  assert.equal(live().length, 1, "gone early");
  mock.timers.tick(1);
  assert.equal(live().length, 0, "still up after its time");
  finishAnimations();
  assert.equal(container().children.length, 0, "the element was never removed");
});

test("the page's own container is used, and one is made when there is none", () => {
  // The first test ran with no container in the page: one was made, once.
  assert.equal(page.document.querySelectorAll("#toastContainer").length, 1);
});

test("an error toast is an error, and a silent toast plays nothing", () => {
  cues.length = 0;
  flash("Couldn't save that file: it is read-only.", "error", 8000);
  flash("Time's up", "success", 5000, true);
  assert.equal(live()[0].className, "toast error");
  assert.deepEqual(cues, ["error"], "the silent toast played its cue");
  clear();
});

test("a fifth toast pushes out the oldest", () => {
  for (let i = 1; i <= MAX_TOASTS + 1; i++) flash(`t${i}`);
  assert.equal(MAX_TOASTS, 4);
  assert.deepEqual(live().map((t) => t.textContent), ["t2", "t3", "t4", "t5"]);
  clear();
});

test("hovering pauses the countdown, and leaving resumes it with what was left", () => {
  flash("Hover me", "success", 5000);
  const t = live()[0];
  mock.timers.tick(2000);
  t.dispatch("mouseenter");
  mock.timers.tick(60000);
  assert.equal(live().length, 1, "it ran out while hovered");
  t.dispatch("mouseleave");
  mock.timers.tick(2999);
  assert.equal(live().length, 1, "leaving restarted it short");
  mock.timers.tick(1);
  assert.equal(live().length, 0, "leaving gave it more than it had left");
  finishAnimations();
});

test("clicking a toast puts it away", () => {
  flash("Click me");
  live()[0].dispatch("click");
  assert.equal(live().length, 0);
  finishAnimations();
});

test("a toast fired in the background waits for the user, then gets at least seven seconds", () => {
  setVisible(false);
  unseen = 0;
  flash("Backup finished", "success", 5000);
  assert.equal(unseen, 1, "the app was not asked to draw the user back");
  mock.timers.tick(60000);
  assert.equal(live().length, 1, "it ran out before anyone saw it");
  setVisible(true);
  mock.timers.tick(TOAST_RETURN_MS - 1);
  assert.equal(live().length, 1, "it went before the return floor");
  mock.timers.tick(1);
  assert.equal(live().length, 0);
  finishAnimations();
});

test("a longer toast keeps its own time on return, and a seen toast runs out in the background", () => {
  setVisible(false);
  flash("Long error", "error", 9000);
  setVisible(true);
  mock.timers.tick(TOAST_RETURN_MS);
  assert.equal(live().length, 1, "the floor cut a longer toast short");
  mock.timers.tick(9000 - TOAST_RETURN_MS);
  assert.equal(live().length, 0);
  finishAnimations();

  flash("Seen", "success", 5000);
  setVisible(false);
  mock.timers.tick(5000);
  assert.equal(live().length, 0, "leaving the app paused a toast that had already been seen");
  setVisible(true);
  finishAnimations();
});

test.after(() => mock.timers.reset());
