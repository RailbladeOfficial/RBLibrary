/* =============================================================================
   INFO BUBBLE AND INFO WINDOW: the two shapes of an (i)
   -----------------------------------------------------------------------------
   src/info-tooltip.ts imports nothing and only touches the browser when it
   is installed or a bubble opens, so it is tested for real here against a
   small stand-in for the page: just the handful of DOM calls it makes. Came
   across from Swiss RB Knife's checks with the code. The info window is
   tested in info-modal.test.mjs, against the fuller stand-in page.

   The bugs these guard (Swiss RB Knife card numbers):
   - #350: Escape closed the window an (i) bubble was opened over, and the
     bubble stayed floating over the app.
   - The copies: App Settings kept its own bubble that missed every fix, each
     tool styled its own bubble and button, and each info window was built and
     wired by hand in its tool. All of it is one component each now.
============================================================================= */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/** The listeners the module adds, by target and event, so a test can fire them. */
const listeners = { document: {}, window: {} };
const on = (target) => (type, fn, capture) => {
  (listeners[target][type] ??= []).push({ fn, capture: capture === true });
};
const fire = (target, type, event = {}) => {
  for (const { fn } of listeners[target][type] ?? []) fn({ stopPropagation() { event.stopped = true; }, ...event });
  return event;
};

function fakeElement(tag = "div") {
  const el = {
    tagName: tag.toUpperCase(),
    className: "",
    textContent: "",
    title: "",
    type: "",
    style: {},
    dataset: {},
    attributes: {},
    setAttribute: (name, value) => (el.attributes[name] = String(value)),
    getAttribute: (name) => (name in el.attributes ? el.attributes[name] : null),
    hasAttribute: (name) => name in el.attributes,
    querySelectorAll: () => [],
    offsetWidth: 200,
    offsetHeight: 40,
    getBoundingClientRect: () => ({ left: 100, top: 100, bottom: 120, width: 20 }),
    classList: {
      add: (c) => {
        if (!el.className.split(" ").includes(c)) el.className = `${el.className} ${c}`.trim();
      },
      remove: (c) => {
        el.className = el.className.split(" ").filter((x) => x && x !== c).join(" ");
      },
      contains: (c) => el.className.split(" ").includes(c),
    },
    // Enough of closest() for the one selector the module asks: an (i) with
    // bubble text.
    closest: (sel) =>
      sel === ".info-trigger-btn[data-tooltip]" && el.classList.contains("info-trigger-btn") && "tooltip" in el.dataset
        ? el
        : null,
  };
  return el;
}

const body = { children: [], appendChild: (el) => body.children.push(el), querySelectorAll: () => [] };
globalThis.document = {
  body,
  createElement: (tag) => fakeElement(tag),
  addEventListener: on("document"),
};
globalThis.window = { innerWidth: 1200, innerHeight: 800, addEventListener: on("window"), setTimeout: (...a) => setTimeout(...a) };

const { installInfoBubbles, infoBubbleButton, closeInfoTooltip } = await import("../src/info-tooltip.ts");
installInfoBubbles();
installInfoBubbles(); // twice on purpose: it must not install twice

const bubble = () => body.children.find((el) => el.classList.contains("info-bubble"));
const showing = () => bubble()?.classList.contains("visible") === true;
const click = (target) => fire("document", "click", { target });

test("clicking an (i) opens its bubble, with its text, and the click goes no further", () => {
  const btn = infoBubbleButton("Some help");
  const event = click(btn);
  assert.ok(showing(), "the bubble never opened");
  assert.equal(bubble().textContent, "Some help");
  assert.ok(event.stopped, "the row under the (i) also got the click");
  closeInfoTooltip();
});

test("the click listener runs before the tool's own, so a row cannot swallow it", () => {
  const clicks = listeners.document.click;
  assert.equal(clicks.length, 1, "installed more than once");
  assert.ok(clicks[0].capture, "not in the capture phase");
});

test("clicking the same (i) again closes it, and a click anywhere else does too", () => {
  const btn = infoBubbleButton("Some help");
  click(btn);
  click(btn);
  assert.ok(!showing(), "the second click left it open");
  click(btn);
  click(fakeElement());
  assert.ok(!showing(), "a click elsewhere left it open");
});

test("Escape puts an open bubble away, and other keys do not", () => {
  click(infoBubbleButton("Some help"));
  fire("document", "keydown", { key: "a" });
  assert.ok(showing(), "a key other than Escape closed the bubble");
  fire("document", "keydown", { key: "Escape" });
  assert.ok(!showing(), "the bubble is still up after Escape");
});

test("the same button opens the bubble again after Escape, first click", () => {
  const btn = infoBubbleButton("Some help");
  click(btn);
  fire("document", "keydown", { key: "Escape" });
  click(btn);
  assert.ok(showing(), "the button still thought its bubble was open, so the click closed it instead");
  closeInfoTooltip();
});

test("a button made in code is the same button the page uses", () => {
  const btn = infoBubbleButton("Why", { title: "Why was this refused?", className: "kb-agent-log-info" });
  assert.equal(btn.type, "button");
  assert.equal(btn.className, "info-trigger-btn kb-agent-log-info");
  assert.equal(btn.dataset.tooltip, "Why");
  assert.equal(btn.title, "Why was this refused?");
});

test("there is only ever one bubble", () => {
  click(infoBubbleButton("One"));
  click(infoBubbleButton("Two"));
  assert.equal(body.children.filter((el) => el.classList.contains("info-bubble")).length, 1);
  closeInfoTooltip();
});

/* ---------------------------------------------------------------------------
   Read off the source
--------------------------------------------------------------------------- */

test("closing any window closes its bubble, whichever way it was closed", () => {
  const src = fs.readFileSync(path.resolve(import.meta.dirname, "../src/modal.ts"), "utf8").replace(/\r\n/g, "\n");
  const close = src.split("  close(opts")[1];
  assert.ok(close, "Modal.close was not found");
  const body = close.slice(0, close.indexOf("\n  }\n"));
  assert.match(body, /closeInfoTooltip\(\)/, "Modal.close leaves an (i) bubble on screen");
  assert.match(body, /for \(const hook of closeHooks\) hook\(\);/, "Modal.close skips the app's close hooks");
});

test("info-tooltip.ts imports nothing, so anything can import it without a load-order loop", () => {
  const src = fs.readFileSync(path.resolve(import.meta.dirname, "../src/info-tooltip.ts"), "utf8");
  assert.doesNotMatch(src, /^import /m);
});
