/* =============================================================================
   TOASTS FOR SCREEN READERS
   -----------------------------------------------------------------------------
   src/toast.ts against the stand-in page, with Node's mock clock. Before
   RBLibrary 0.5.0 a toast was only ever seen: a screen reader user never
   heard that a save worked, or that it failed.
   ========================================================================== */

import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./_fake-dom.mjs";

const page = installFakeDom();
mock.timers.enable({ apis: ["setTimeout", "Date"] });
const { flash, setupToasts } = await import("../src/toast.ts");
const { ANNOUNCE_DELAY_MS, VISUALLY_HIDDEN } = await import("../src/a11y.ts");

setupToasts();

const polite = () => page.document.getElementById("toastAnnouncePolite");
const assertive = () => page.document.getElementById("toastAnnounceAssertive");
const setVisible = (on) => {
  page.document.focused = on;
  page.fireWindow(on ? "focus" : "blur");
};

test("setupToasts puts both live regions on the page before any toast", () => {
  assert.ok(polite() && assertive(), "a region only speaks for changes made after it's on the page");
  assert.equal(polite().getAttribute("role"), "status");
  assert.equal(polite().getAttribute("aria-live"), "polite");
  assert.equal(assertive().getAttribute("role"), "alert");
  assert.equal(assertive().getAttribute("aria-live"), "assertive");
  assert.ok(polite().classList.contains(VISUALLY_HIDDEN), "the region shows on screen as well as the toast");
  assert.equal(polite().getAttribute("aria-atomic"), "true");
});

test("a success is read politely, an error assertively", () => {
  flash("Saved");
  mock.timers.tick(ANNOUNCE_DELAY_MS);
  assert.equal(polite().textContent, "Saved");
  flash("Couldn't save that file: the disk is full", "error");
  mock.timers.tick(ANNOUNCE_DELAY_MS);
  assert.equal(assertive().textContent, "Couldn't save that file: the disk is full");
  assert.equal(polite().textContent, "Saved", "the error went in the polite region too");
});

test("the same message twice is read twice", () => {
  flash("Copied");
  mock.timers.tick(ANNOUNCE_DELAY_MS);
  flash("Copied");
  assert.equal(polite().textContent, "", "the region wasn't emptied first, so nothing changed to read");
  mock.timers.tick(ANNOUNCE_DELAY_MS);
  assert.equal(polite().textContent, "Copied");
});

test("a toast fired while the app is out of sight is read when the user comes back", () => {
  flash("Before");
  mock.timers.tick(ANNOUNCE_DELAY_MS);
  setVisible(false);
  flash("Backup finished");
  mock.timers.tick(ANNOUNCE_DELAY_MS * 5);
  assert.equal(polite().textContent, "Before", "read while nobody could hear it");
  setVisible(true);
  mock.timers.tick(ANNOUNCE_DELAY_MS);
  assert.equal(polite().textContent, "Backup finished");
});
