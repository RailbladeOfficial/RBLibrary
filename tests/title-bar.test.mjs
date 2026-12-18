/* =============================================================================
   TITLE BAR
   -----------------------------------------------------------------------------
   src/title-bar.ts against the stand-in page, and window/window.css read as
   text. Carried over from Swiss RB Knife's checks on its old markup.

   The bugs these guard:
   - The bar used to be dragged by a CSS drag region, a native caption: a
     right-click on it opened Windows' Restore/Move/Size menu, so the app's own
     menu on the bar only showed over the clock and close button.
   - The clock and close button must not start a drag.
   - Everything outside an open window is made inert (RBLibrary 0.5.1), which
     would leave the close button and the drag dead under any modal.
   - An icon-only close button with no name is read as "button".
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();
const { setupTitleBar } = await import("../src/title-bar.ts");
const CSS = fs.readFileSync(path.resolve(import.meta.dirname, "../window/window.css"), "utf8");

function bar() {
  return page.body.appendChild(el("div"));
}

test("it fills the bar: the name, the app's extras, then the close button", () => {
  const clock = el("div", { id: "clock" });
  const { bar: b, title, controls, closeButton } = setupTitleBar(bar(), { title: "Swiss RB Knife", extras: [clock], onClose: () => {} });
  assert.equal(b.id, "titleBar");
  assert.deepEqual(b.children, [title, controls]);
  assert.equal(title.id, "appTitle");
  assert.ok(title.classList.contains("title"));
  assert.equal(title.textContent, "Swiss RB Knife");
  assert.equal(controls.id, "windowControls");
  assert.deepEqual(controls.children, [clock, closeButton], "the extras are not before the close button");
  assert.equal(closeButton.id, "closeBtn");
  assert.ok(closeButton.classList.contains("titlebar-btn") && closeButton.classList.contains("close-btn"));
});

test("the bar drags without swallowing its right-click, and its controls don't drag", () => {
  const { bar: b, controls } = setupTitleBar(bar(), { title: "App", onClose: () => {} });
  assert.equal(b.getAttribute("data-tauri-drag-region"), "deep");
  assert.equal(controls.getAttribute("data-tauri-drag-region"), "false", "the clock and close button would start a drag");
  assert.doesNotMatch(CSS, /app-region:\s*drag/, "a native caption takes the right-click");
});

test("the bar stays usable while a window is open", () => {
  const { bar: b } = setupTitleBar(bar(), { title: "App", onClose: () => {} });
  assert.ok(b.hasAttribute("data-rb-above-modal"), "the bar goes dead under a modal");
});

test("the close button is a named button that only calls onClose", () => {
  let closes = 0;
  const { closeButton } = setupTitleBar(bar(), { title: "App", onClose: () => closes++ });
  assert.equal(closeButton.tagName, "BUTTON");
  assert.equal(closeButton.getAttribute("type"), "button");
  assert.equal(closeButton.getAttribute("aria-label"), "Close");
  assert.equal(closeButton.getAttribute("title"), "Close");
  assert.match(closeButton.innerHTML, /<svg aria-hidden="true" focusable="false" /, "the icon is read as well as the name");
  closeButton.click();
  assert.equal(closes, 1);
});

test("an app can rename the close button and keep its own bar id", () => {
  const host = bar();
  host.id = "myBar";
  const { closeButton } = setupTitleBar(host, { title: "App", onClose: () => {}, closeLabel: "Close Apollo Switchboard" });
  assert.equal(host.id, "myBar");
  assert.equal(closeButton.getAttribute("aria-label"), "Close Apollo Switchboard");
});

test("filling a bar twice leaves one of everything", () => {
  const host = bar();
  setupTitleBar(host, { title: "One", onClose: () => {} });
  setupTitleBar(host, { title: "Two", onClose: () => {} });
  assert.equal(host.children.length, 2);
  assert.equal(host.children[0].textContent, "Two");
});

test("window.css styles the bar from the theme and sets its height", () => {
  assert.match(CSS, /:root\s*\{\s*--titlebar-height:\s*36px;/);
  for (const sel of ["#titleBar", ".title", "#windowControls", ".titlebar-btn", ".close-btn", ".close-btn:hover"]) {
    assert.ok(CSS.includes(`\n${sel} {`), `window.css has no ${sel} rule`);
  }
  assert.match(CSS, /height: var\(--titlebar-height\)/);
  // Colors only from the theme's variables.
  assert.doesNotMatch(CSS.replace(/\/\*[\s\S]*?\*\//g, ""), /#[0-9a-f]{3,8}\b|rgba?\(/i, "a fixed color ignores the theme");
});
