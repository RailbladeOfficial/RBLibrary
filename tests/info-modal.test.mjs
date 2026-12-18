/* =============================================================================
   INFO WINDOW
   -----------------------------------------------------------------------------
   src/info-modal.ts against the stand-in page: one shared window, filled from
   a <template>, opened by any (i) that names one. Swiss RB Knife puts the
   frame in its markup; an app that doesn't gets the same frame built for it,
   which is what this page tests (it has no frame of its own).
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();
const { installInfoModals, openInfoModal } = await import("../src/info-modal.ts");
const { INFO_BUTTON_CLASS } = await import("../src/info-tooltip.ts");

const template = el("template", { id: "info-speed", data: { title: "Copy Speed" } });
page.body.appendChild(template);
installInfoModals();
installInfoModals(); // twice on purpose: it must not install twice

const backdrop = () => page.document.getElementById("infoModalBackdrop");

test("an (i) naming a template opens the one window, with that title", () => {
  const btn = el("button", { class: INFO_BUTTON_CLASS, data: { infoModal: "info-speed" } });
  page.body.appendChild(btn);
  btn.dispatch("click");
  assert.ok(backdrop(), "no window was made");
  assert.equal(backdrop().style.display, "flex", "the window did not open");
  assert.equal(page.document.getElementById("infoModalTitle").textContent, "Copy Speed");
  assert.equal(page.document.getElementById("infoModalBody").children.length, 1, "the template's content is not in the window");
  assert.equal(page.document.listeners.click.length, 1, "installed more than once");
});

test("the frame it builds is the shared one: a modal with a header close and an info body", () => {
  const frame = backdrop();
  assert.ok(frame.classList.contains("modal-backdrop"));
  assert.ok(frame.querySelector(".modal.info-modal"));
  assert.ok(frame.querySelector(".modal-body.info-body"));
  assert.ok(frame.querySelector("[data-modal-close]"), "the window has no way to close it");
  assert.equal(page.document.querySelectorAll("#infoModalBackdrop").length, 1);
});

test("a second (i) refills the same window rather than making another", () => {
  page.body.appendChild(el("template", { id: "info-other", data: { title: "Other" } }));
  assert.equal(openInfoModal("info-other"), true);
  assert.equal(page.document.getElementById("infoModalTitle").textContent, "Other");
  assert.equal(page.document.querySelectorAll("#infoModalBackdrop").length, 1);
});

test("a template that isn't there opens nothing and says so", () => {
  assert.equal(openInfoModal("no-such-template"), false);
});
