/* =============================================================================
   THE NEW-VERSION CHECK
   -----------------------------------------------------------------------------
   src/update-check.ts against the stand-in page and a stand-in About. The
   bugs these guard:
   - "v0.10.0" ranked below "v0.9.0" (a plain string compare);
   - an ignored release showing again, or a newer one staying hidden;
   - a failed check making noise;
   - announcing on top of the license agreement, or twice in one launch;
   - the startup queue never moving on after the Aggressive window closed;
   - the check turned on without the user saying yes.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();
const { setupUpdateCheck, compareVersions } = await import("../src/update-check.ts");
const { Modal } = await import("../src/modal.ts");

const FADE_MS = 320;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => page.document.getElementById(id);

test("versions compare by number", () => {
  assert.ok(compareVersions("v0.10.0", "v0.9.0") > 0);
  assert.ok(compareVersions("0.9.0", "v0.9.1") < 0);
  assert.equal(compareVersions("1.2", "v1.2.0"), 0);
  assert.equal(compareVersions(" V1.0.0 ", "1.0.0"), 0);
  assert.ok(compareVersions("v1.0.0", "") > 0, "anything beats no ignored version");
});

/* A stand-in About: a body to put the notice in, and a modal. */
const aboutBody = el("div", { class: "modal-body" }, el("p", { id: "versionLine" }));
const aboutBackdrop = el("div", { id: "aboutBackdrop", class: "modal-backdrop" }, el("div", { class: "modal" }, el("div", { class: "modal-header" }, el("span", { text: "About" })), aboutBody));
aboutBackdrop.style.display = "none";
page.body.appendChild(aboutBackdrop);
const aboutModal = new Modal(aboutBackdrop);
const about = {
  modal: aboutModal,
  open: () => aboutModal.open(),
  addNotice: (n) => aboutBody.insertBefore(n, aboutBody.children[1] ?? null),
};

let reply = { current: "0.9.0", latest: "v0.10.0", html_url: "https://example.com/r" };
let fails = false;
let aggressive = false;
let ignored = "";
const opened = [];
const nudges = [];
const changes = [];
const check = setupUpdateCheck({
  about,
  check: async () => {
    if (fails) throw new Error("offline");
    return reply;
  },
  openLink: (u) => opened.push(u),
  aggressive: () => aggressive,
  ignored: () => ignored,
  setIgnored: (v) => {
    ignored = v;
  },
  nudge: async (m) => {
    nudges.push(m);
  },
  onChange: (info) => changes.push(info?.available ?? null),
});

/** This check's notice. (The Aggressive test makes a second check, whose
 *  notice goes in the same About.) */
const notice = $("updateNotice");

test("the notice goes under the version line, hidden until there's news", () => {
  assert.equal(aboutBody.children[1].id, "updateNotice");
  assert.equal($("updateNotice").style.display, "none");
});

test("a newer release shows the signs, but waits for startup to announce", async () => {
  await check.run();
  assert.equal(check.info.available, true);
  assert.equal($("updateNotice").style.display, "");
  assert.equal($("updateNoticeLink").textContent, "v0.10.0");
  assert.equal($("updateNoticeLink").getAttribute("href"), "https://example.com/r");
  assert.equal(changes.at(-1), true);
  assert.deepEqual(nudges, [], "announced before startup was done");
  await check.announceWhenReady();
  assert.deepEqual(nudges, ["New version available: v0.10.0"]);
  await check.announceWhenReady();
  assert.equal(nudges.length, 1, "announced twice in one launch");
});

test("a failed check is silent and clears the signs", async () => {
  fails = true;
  await check.run();
  fails = false;
  assert.equal(check.info, null);
  assert.equal($("updateNotice").style.display, "none");
  assert.equal(changes.at(-1), null);
  assert.equal(nudges.length, 1);
});

test("the same version or an older one is not news", async () => {
  reply = { current: "0.10.0", latest: "v0.10.0", html_url: "" };
  await check.run();
  assert.equal(check.info.available, false);
  reply = { current: "0.10.0", latest: "v0.9.0", html_url: "" };
  await check.run();
  assert.equal(check.info.available, false);
});

test("Ignore hides that release, and a newer one shows again", async () => {
  reply = { current: "0.9.0", latest: "v0.10.0", html_url: "https://example.com/r" };
  await check.run(true); // gentle: announced at once
  nudges.length = 0;
  about.open();
  $("ignoreVersionBtn").click();
  assert.equal($("ignoreVersionTag").textContent, "v0.10.0");
  $("ignoreVersionConfirm").click();
  await wait(0);
  assert.equal(ignored, "v0.10.0");
  assert.equal(check.info.available, false);
  assert.equal($("updateNotice").style.display, "none");
  assert.ok(aboutModal.isOpen, "Ignore did not return to About");
  aboutModal.close();
  await wait(FADE_MS);

  await check.run();
  assert.equal(check.info.available, false, "the ignored release came back");
  reply = { current: "0.9.0", latest: "v0.10.1", html_url: "https://example.com/r2" };
  await check.run();
  assert.equal(check.info.available, true, "a release newer than the ignored one stayed hidden");
});

test("Aggressive opens a window; every way out lets the startup queue move on", async () => {
  aggressive = true;
  const fresh = setupUpdateCheck({
    about,
    check: async () => ({ current: "0.9.0", latest: "v2.0.0", html_url: "https://example.com/v2" }),
    openLink: (u) => opened.push(u),
    aggressive: () => aggressive,
    ignored: () => "",
    setIgnored: () => {},
  });
  await fresh.run();
  let done = false;
  const queue = fresh.announceWhenReady().then(() => (done = true));
  const backdrop = page.document.querySelectorAll("#updateNotifyBackdrop").at(-1);
  assert.equal(backdrop.style.display, "flex", "the window did not open");
  assert.equal(backdrop.querySelector("#updateNotifyVersion").textContent, "v2.0.0");
  assert.equal(backdrop.querySelector("#updateNotifyCurrent").textContent, "v0.9.0");
  backdrop.querySelector("#updateNotifyGoBtn").click();
  assert.deepEqual(opened.splice(0), ["https://example.com/v2"]);
  await wait(FADE_MS);
  await queue;
  assert.equal(done, true, "the queue never moved on");
  aggressive = false;
});

test("turning it on asks first, and only Enable says yes", async () => {
  const backdrop = $("updateEnableBackdrop");
  for (const [id, want] of [["updateEnableCancel", false], ["updateEnableBack", false], ["updateEnableClose", false], ["updateEnableConfirm", true]]) {
    const answer = check.confirmEnable();
    assert.equal(backdrop.style.display, "flex");
    page.fireDocument("keydown", { key: "Escape" });
    assert.equal(backdrop.style.display, "flex", "Escape closed it without an answer");
    $(id).click();
    assert.equal(await answer, want, `${id} answered wrong`);
    await wait(FADE_MS);
  }
  assert.match($("updateEnableModal").getAttribute("aria-describedby"), /updateEnableMessage0/, "the explanation isn't read with the window");
});

test("turning it off clears the signs and anything owed", async () => {
  await check.run();
  check.clear();
  assert.equal(check.info, null);
  assert.equal(notice.style.display, "none");
});
