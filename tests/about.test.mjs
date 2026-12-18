/* =============================================================================
   ABOUT, WHAT'S NEW AND THE DOC WINDOWS
   -----------------------------------------------------------------------------
   src/about.ts against the stand-in page, with the app's files served by a
   stand-in fetch. The bugs these guard:
   - a link that silently does nothing (SRBK #252): every About link opens
     its window, and GitHub goes to the app's opener;
   - a Back arrow that doesn't return where you came from, and the full
     license's Back forgetting which window led to it;
   - What's New opening on every launch, or never, or the startup queue not
     knowing when it was closed;
   - a doc that failed to load staying "Loading..." for good;
   - a doc body the keyboard can't scroll, or Licensing tabs that don't say
     which one is showing.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

/** The app's files, as the stand-in fetch serves them. Missing is a 404. */
const files = {
  "/CHANGELOG.json": JSON.stringify([{ version: "0.9.0", date: "2026-12-17", changes: { features: { App: ["x"] } } }]),
  "/README.md": "# Readme\n\n[license](LICENSE)",
  "/LICENSE": "GNU AFFERO GENERAL PUBLIC LICENSE",
  "/LICENSING.md": "# Licensing",
  "/ATTRIBUTION.md": "# Attribution",
  "/CONTRIBUTING.md": "# Contributing",
};
const fetched = [];
globalThis.fetch = async (url) => {
  fetched.push(url);
  const text = files[url];
  if (text === undefined) return { ok: false, status: 404, text: async () => "", json: async () => null };
  return { ok: true, status: 200, text: async () => text, json: async () => JSON.parse(text) };
};

const { setupAbout, DEFAULT_WHATS_NEW_SEEN_KEY } = await import("../src/about.ts");

const opened = [];
const logged = [];
const about = setupAbout({
  appName: "Test App",
  copyright: "Copyright ©2026 Railblade",
  repoUrl: "https://github.com/example/test-app",
  openLink: (url) => opened.push(url),
  log: (what) => logged.push(what),
});

const $ = (id) => page.document.getElementById(id);
const isOpen = (name) => $(`${name}Backdrop`).style.display === "flex";
const settle = () => new Promise((r) => setTimeout(r, 0));
const FADE_MS = 320;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Closes everything, so each test starts with nothing open. */
async function closeAll() {
  for (const b of page.body.children) if (b.classList?.contains("modal-backdrop") && b.style.display === "flex") b.querySelector(".modal-header-right")?.click();
  await wait(FADE_MS);
}

test("About shows the name, version, copyright and its links, with the old ids", () => {
  about.setVersion("0.9.0");
  assert.equal($("appVersion").textContent, "v0.9.0");
  const body = $("aboutModal").querySelector(".modal-body");
  assert.match(body.innerText, /Test App v0\.9\.0 \(What's New\)/);
  assert.match(body.innerText, /Copyright ©2026 Railblade/);
  for (const id of ["changelogLink", "readmeLink", "licensingLink", "securityLink", "contributingLink"]) assert.ok($(id), `${id} is missing`);
  for (const id of ["aboutBackdrop", "changelogBackdrop", "licensingBackdrop", "fullLicenseBackdrop", "readmeBackdrop", "securityBackdrop", "contributingBackdrop", "imageLightboxBackdrop"]) {
    assert.ok($(id), `${id} is missing`);
  }
  assert.deepEqual(about.docFiles, ["LICENSING.md", "LICENSE", "ATTRIBUTION.md", "THIRD_PARTY_LICENSES.md", "README.md", "SECURITY.md", "CONTRIBUTING.md"]);
});

test("each About link replaces About with its window, and Back brings About back", async () => {
  for (const [linkId, name] of [["changelogLink", "changelog"], ["readmeLink", "readme"], ["licensingLink", "licensing"], ["securityLink", "security"], ["contributingLink", "contributing"]]) {
    about.open();
    const click = $(linkId).click();
    assert.ok(click.defaultPrevented, `${linkId} would also follow its href`);
    assert.ok(isOpen(name), `${linkId} did not open ${name}`);
    await wait(FADE_MS);
    assert.ok(!isOpen("about"), `About stayed open under ${name}`);
    $(`${name}Back`).click();
    assert.ok(isOpen("about"), `${name}'s Back did not bring About back`);
    await closeAll();
  }
  assert.deepEqual(opened, [], "an About link went to the browser");
});

test("GitHub, and any other link in About, goes to the app's opener", async () => {
  about.open();
  const github = $("aboutModal").querySelectorAll("a").find((a) => a.textContent === "GitHub");
  github.click();
  assert.deepEqual(opened.splice(0), ["https://github.com/example/test-app"]);
  await closeAll();
});

test("every header button has a name, and doc bodies can be scrolled from the keyboard", () => {
  for (const name of ["changelog", "licensing", "fullLicense", "readme", "security", "contributing"]) {
    assert.equal($(`${name}Close`).getAttribute("aria-label"), "Close");
    assert.match($(`${name}Back`).getAttribute("aria-label"), /^Back to /);
    const body = $(`${name}Body`);
    assert.equal(body.getAttribute("tabindex"), "0", `${name}'s body can't take focus`);
    assert.equal(body.getAttribute("role"), "region");
    assert.ok(body.getAttribute("aria-label"));
  }
  assert.equal($("aboutClose").getAttribute("aria-label"), "Close");
});

test("What's New draws the changelog once, and opens by itself once per version", async () => {
  store.delete(DEFAULT_WHATS_NEW_SEEN_KEY);
  let closed = false;
  const first = about.whatsNewIfNew("0.9.0").then((shown) => (closed = shown));
  assert.ok(isOpen("changelog"), "a new version did not open What's New");
  await settle();
  assert.equal($("changelogBody").querySelectorAll(".changelog-version-block").length, 1);
  assert.equal(closed, false, "resolved before What's New was closed");
  $("changelogClose").click();
  await wait(FADE_MS);
  await first;
  assert.equal(closed, true, "never said What's New had closed");
  assert.equal(store.get(DEFAULT_WHATS_NEW_SEEN_KEY), "0.9.0");

  assert.equal(await about.whatsNewIfNew("0.9.0"), false, "the same version opened it again");
  assert.ok(!isOpen("changelog"));
  const before = fetched.filter((u) => u === "/CHANGELOG.json").length;
  about.openWhatsNew();
  await settle();
  assert.equal(fetched.filter((u) => u === "/CHANGELOG.json").length, before, "the changelog was fetched twice");
  await closeAll();
});

test("Licensing loads each tab, says which is showing, and adds the full-license button", async () => {
  about.openDoc("LICENSING.md");
  await settle();
  assert.ok(isOpen("licensing"));
  assert.match($("licensingBody").innerHTML, /md-h1/);
  assert.ok($("licensingBody").querySelector(".full-license-btn"), "no button to the full license");
  const tabs = $("licensingBackdrop").querySelectorAll(".modal-tab");
  assert.deepEqual(tabs.map((t) => t.getAttribute("aria-pressed")), ["true", "false", "false"]);
  tabs[1].click();
  await settle();
  assert.match($("licensingBody").innerHTML, /Attribution/);
  assert.deepEqual(tabs.map((t) => t.getAttribute("aria-pressed")), ["false", "true", "false"]);
  tabs[2].click(); // THIRD_PARTY_LICENSES.md isn't served here
  await settle();
  assert.equal($("licensingBody").children[0]?.textContent, "Could not load file.");
  await closeAll();
});

test("the full license's Back returns to the window that led to it, and X forgets it", async () => {
  about.openDoc("LICENSING.md");
  await settle();
  $("licensingBody").querySelector(".full-license-btn").click();
  assert.ok(isOpen("fullLicense"));
  await settle();
  assert.equal($("fullLicenseBody").children[0].textContent, "GNU AFFERO GENERAL PUBLIC LICENSE");
  $("fullLicenseBack").click();
  assert.ok(isOpen("licensing"), "Back did not return to Licensing");
  await closeAll();

  // From README, by a [license](LICENSE) link in it.
  about.openDoc("README.md");
  await settle();
  const link = el("a", { class: "md-internal-link", attrs: { href: "#", "data-doc": "LICENSE" } });
  $("readmeBody").appendChild(link);
  assert.ok(link.click().defaultPrevented);
  assert.ok(isOpen("fullLicense"));
  $("fullLicenseBack").click();
  assert.ok(isOpen("readme"), "Back did not return to README");
  await closeAll();

  about.openDoc("LICENSE");
  $("fullLicenseClose").click();
  await wait(FADE_MS);
  assert.ok(!isOpen("fullLicense"));
  assert.ok(!isOpen("readme") && !isOpen("licensing"), "X reopened something");
});

test("a doc that can't be fetched says so, and tries again next time", async () => {
  about.openDoc("SECURITY.md");
  await settle();
  assert.equal($("securityBody").children[0].textContent, "Could not load SECURITY.md.");
  await closeAll();
  files["/SECURITY.md"] = "# Security";
  about.openDoc("SECURITY.md");
  await settle();
  assert.match($("securityBody").innerHTML, /Security/);
  await closeAll();
});

test("openDoc opens only the app's docs", async () => {
  assert.equal(about.openDoc("NOT-A-DOC.md"), false);
  assert.equal(about.openDoc("CONTRIBUTING.md"), true);
  assert.ok(isOpen("contributing"));
  await closeAll();
  assert.deepEqual(logged, [], "something was logged as failing");
});

test("README screenshots open full size, step round, and Back returns to README", async () => {
  about.openDoc("README.md");
  await settle();
  // As on a page, the picture's src is its attribute.
  Object.defineProperty($("imageLightboxImg"), "src", {
    get() {
      return this.getAttribute("src") ?? "";
    },
    set(v) {
      this.setAttribute("src", v);
    },
  });
  const shots = ["one", "two"].map((n) => {
    const img = el("img", { class: "md-img", attrs: { alt: `Shot ${n}` } });
    img.src = `${n}.png`;
    img.alt = `Shot ${n}`;
    $("readmeBody").appendChild(img);
    return img;
  });
  shots[0].click();
  assert.ok(isOpen("imageLightbox"), "the viewer did not open");
  assert.equal($("imageLightboxTitle").textContent, "Shot one");
  assert.equal($("imageLightboxImg").alt, "Shot one", "the picture has no description");
  assert.equal($("imageLightboxPrev").disabled, false);
  page.fireDocument("keydown", { key: "ArrowRight" });
  assert.equal($("imageLightboxTitle").textContent, "Shot two");
  $("imageLightboxNext").click();
  assert.equal($("imageLightboxTitle").textContent, "Shot one", "next did not go round to the first");
  assert.equal($("imageLightboxImg").getAttribute("src"), "one.png");
  $("imageLightboxBack").click();
  assert.ok(isOpen("readme"), "Back did not return to README");
  await closeAll();
  assert.equal($("imageLightboxImg").getAttribute("src"), null, "the picture was kept after closing");
});
