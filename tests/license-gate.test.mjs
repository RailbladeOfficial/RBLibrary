/* =============================================================================
   THE LICENSE AGREEMENT
   -----------------------------------------------------------------------------
   src/license-gate.ts against the stand-in page. The bugs these guard:
   - answering before the license has been scrolled to its end, or being
     stuck with no answer when it's short or failed to load;
   - asking again after it was accepted, or not asking when the terms change;
   - getting out of it without an answer (Escape, a click outside);
   - a keyboard user who can't scroll it, or isn't told why the buttons are off.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./_fake-dom.mjs";

const page = installFakeDom();
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
let licenseOk = true;
globalThis.fetch = async () => (licenseOk ? { ok: true, text: async () => "THE LICENSE" } : { ok: false, status: 404, text: async () => "" });

const { setupLicenseGate, DEFAULT_LICENSE_ACCEPTED_KEY } = await import("../src/license-gate.ts");

let quits = 0;
const gate = setupLicenseGate({ licenseVersion: "2", quit: () => quits++, settleMs: 0 });
const $ = (id) => page.document.getElementById(id);
const settle = () => new Promise((r) => setTimeout(r, 0));
const body = $("licenseAgreementBody");
const accept = $("licenseAcceptBtn");
const decline = $("licenseDeclineBtn");

test("it has the old ids, can't be escaped, and says why the buttons are off", async () => {
  assert.ok($("licenseAgreementBackdrop"));
  assert.equal(body.getAttribute("tabindex"), "0", "the keyboard can't scroll the license");
  assert.equal($("licenseAgreementModal").getAttribute("aria-describedby"), "licenseAgreementNote");
  assert.ok(gate.needed());
  const run = gate.run();
  assert.equal(gate.modal.isOpen, true);
  page.fireDocument("keydown", { key: "Escape" });
  assert.equal(gate.modal.isOpen, true, "Escape closed it without an answer");
  await settle();
  assert.equal(body.children[0].textContent, "THE LICENSE");
  // Long: not at the end yet.
  Object.assign(body, { scrollHeight: 1000, clientHeight: 200, scrollTop: 0 });
  page.flushFrames();
  assert.ok(accept.hasAttribute("disabled") && decline.hasAttribute("disabled"), "the buttons are on before the end");
  assert.match($("licenseAgreementNote").textContent, /Scroll to the end/);

  body.scrollTop = 800;
  body.dispatch("scroll");
  assert.ok(!accept.hasAttribute("disabled"), "reaching the end did not turn the buttons on");
  assert.match($("licenseAgreementNote").textContent, /You can now accept or decline/);

  accept.click();
  await run;
  assert.equal(store.get(DEFAULT_LICENSE_ACCEPTED_KEY), "2");
  assert.equal(gate.needed(), false);
  assert.equal(gate.modal.isOpen, false);
});

test("once accepted it doesn't ask; a new license version asks again", async () => {
  await gate.run();
  assert.equal(gate.modal.isOpen, false);
  store.set(DEFAULT_LICENSE_ACCEPTED_KEY, "1");
  assert.equal(gate.needed(), true);
});

test("a short license, or one that failed to load, can be answered at once", async () => {
  store.delete(DEFAULT_LICENSE_ACCEPTED_KEY);
  void gate.run();
  await settle();
  Object.assign(body, { scrollHeight: 100, clientHeight: 200, scrollTop: 0 });
  page.flushFrames();
  assert.ok(!accept.hasAttribute("disabled"), "a license that fits stayed locked");
  accept.click();
  await new Promise((r) => setTimeout(r, 400));

  store.delete(DEFAULT_LICENSE_ACCEPTED_KEY);
  licenseOk = false;
  void gate.run();
  await settle();
  assert.equal(body.children[0].textContent, "Could not load LICENSE file.");
  assert.ok(!accept.hasAttribute("disabled"), "a failed load left no way to answer");
});

test("Decline quits", () => {
  decline.click();
  assert.equal(quits, 1);
});
