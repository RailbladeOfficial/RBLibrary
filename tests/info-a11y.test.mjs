/* =============================================================================
   THE (i) FOR SCREEN READERS
   -----------------------------------------------------------------------------
   src/info-tooltip.ts and src/info-modal.ts against the stand-in page. Before
   RBLibrary 0.5.0 an (i) was read as "information source, button", never said
   whether its bubble was open, and the bubble's text was never read at all.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();

// Buttons already in the app's markup when it starts.
const inMarkup = page.body.appendChild(el("button", { class: "info-trigger-btn", data: { tooltip: "Copies files one at a time." }, text: "ℹ" }));
const titled = el("button", { class: "info-trigger-btn", data: { tooltip: "x" }, text: "ℹ" });
titled.title = "About Copy Speed";
page.body.appendChild(titled);
const windowBtn = page.body.appendChild(el("button", { class: "info-trigger-btn", data: { infoModal: "info-speed" }, text: "ℹ" }));

const { installInfoBubbles, infoBubbleButton, closeInfoTooltip, INFO_BUTTON_NAME } = await import("../src/info-tooltip.ts");
const { installInfoModals } = await import("../src/info-modal.ts");
installInfoBubbles();
installInfoModals();

const bubble = () => page.document.getElementById("rbInfoBubble");
const click = (target) => page.fireDocument("click", { target });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("every (i) in the markup is named, from its title where it has one", () => {
  assert.equal(inMarkup.getAttribute("aria-label"), INFO_BUTTON_NAME);
  assert.equal(INFO_BUTTON_NAME, "More info");
  assert.equal(titled.getAttribute("aria-label"), "About Copy Speed");
});

test("a bubble (i) says whether its bubble is open, and which element it is", () => {
  assert.equal(inMarkup.getAttribute("aria-expanded"), "false");
  assert.equal(inMarkup.getAttribute("aria-controls"), "rbInfoBubble");
  click(inMarkup);
  assert.equal(inMarkup.getAttribute("aria-expanded"), "true");
  click(inMarkup);
  assert.equal(inMarkup.getAttribute("aria-expanded"), "false");
});

test("opening another (i) marks the first one closed", () => {
  click(inMarkup);
  click(titled);
  assert.equal(inMarkup.getAttribute("aria-expanded"), "false");
  assert.equal(titled.getAttribute("aria-expanded"), "true");
  closeInfoTooltip();
  assert.equal(titled.getAttribute("aria-expanded"), "false");
});

test("a window (i) says it opens a dialog", () => {
  assert.equal(windowBtn.getAttribute("aria-haspopup"), "dialog");
  assert.equal(windowBtn.getAttribute("aria-expanded"), null);
});

test("the bubble is a live region on the page before it first opens, so its text is read", async () => {
  assert.ok(bubble(), "made only when first opened, so the first text isn't read");
  assert.equal(bubble().getAttribute("role"), "status");
  assert.equal(bubble().getAttribute("aria-live"), "polite");
  click(inMarkup);
  assert.equal(bubble().textContent, "Copies files one at a time.");
  click(inMarkup);
  await wait(200);
  assert.equal(bubble().textContent, "", "a closed bubble's text is still there for a screen reader to find");
});

test("reopening during the fade-out keeps the text", async () => {
  click(inMarkup);
  click(inMarkup);
  click(inMarkup);
  await wait(200);
  assert.equal(bubble().textContent, "Copies files one at a time.");
  closeInfoTooltip();
});

test("an (i) added later is named as it arrives", () => {
  const later = el("div", {}, el("button", { class: "info-trigger-btn", data: { tooltip: "Later" }, text: "ℹ" }));
  page.body.appendChild(later);
  page.mutate(later);
  assert.equal(later.children[0].getAttribute("aria-label"), INFO_BUTTON_NAME);
  assert.equal(later.children[0].getAttribute("aria-expanded"), "false");
});

test("infoBubbleButton takes a name, and is named without one", () => {
  assert.equal(infoBubbleButton("x", { label: "About Retention" }).getAttribute("aria-label"), "About Retention");
  assert.equal(infoBubbleButton("x").getAttribute("aria-label"), INFO_BUTTON_NAME);
  assert.equal(infoBubbleButton("x", { title: "Retention" }).getAttribute("aria-label"), "Retention");
});

test("the info window is a dialog named by its title, with a named close", () => {
  const template = page.body.appendChild(el("template", { id: "info-speed" }));
  template.dataset.title = "Copy Speed";
  click(windowBtn);
  const backdrop = page.document.getElementById("infoModalBackdrop");
  const panel = backdrop.children[0];
  assert.equal(panel.getAttribute("role"), "dialog");
  assert.equal(panel.getAttribute("aria-labelledby"), "infoModalTitle");
  assert.equal(backdrop.querySelector(".modal-close-btn").getAttribute("aria-label"), "Close");
  page.fireDocument("keydown", { key: "Escape", target: page.document.activeElement });
});
