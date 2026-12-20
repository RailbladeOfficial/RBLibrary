/* =============================================================================
   OVERLAYS: the stylesheet and each theme's overlay layer
   -----------------------------------------------------------------------------
   overlays/overlays.css and overlays/themes/. The behavior is tested in
   modal.test.mjs, toast.test.mjs and info-tooltip.test.mjs; this file is the
   CSS, which fails silently: a misspelled variable draws nothing, and a layer
   served in the wrong order loses to the rule it was meant to change.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { THEME_VARIABLES } from "../src/themes.ts";
import { CONTROL_THEMES_DIR, LIBRARY_THEMES_DIR, OVERLAY_THEMES_DIR, listThemes, readTheme, rblibraryThemes } from "../vite/themes.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const OVERLAYS = path.join(ROOT, "overlays/overlays.css");
const readText = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const layerIds = () =>
  fs.readdirSync(OVERLAY_THEMES_DIR).filter((f) => f.endsWith(".css")).map((f) => f.slice(0, -4)).sort();
const layerFile = (id) => path.join(OVERLAY_THEMES_DIR, `${id}.css`);

/** Every rule's selectors, walking into @media. */
function selectors(css) {
  const out = [];
  const walk = (text) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf("{", i);
      if (open < 0) break;
      const head = text.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (depth) {
        if (text[j] === "{") depth++;
        else if (text[j] === "}") depth--;
        j++;
      }
      if (head.startsWith("@")) walk(text.slice(open + 1, j - 1));
      else out.push(...head.split(",").map((s) => s.trim()));
      i = j;
    }
  };
  walk(withoutComments(css));
  return out;
}

/** What counts as overlay chrome. A theme's overlay layer may style only this. */
const OVERLAY_SELECTOR =
  /^(?:body(?:\.solid-modals|:not\(\.solid-modals\))?\s+)?(?:#modalOverlay|#toastContainer|\.modal(?:-[a-z-]+)?|\.nav-back-btn|\.toast|\.exit-modal-[a-z-]+|\.info-(?:trigger-btn|bubble|modal|body|section|heading|divider))(?![\w-])/;

test("the overlay styles are shipped and an app can import them by name", () => {
  const pkg = JSON.parse(readText(path.join(ROOT, "package.json")));
  assert.equal(pkg.exports["./overlays.css"], "./overlays/overlays.css");
  assert.ok(fs.existsSync(OVERLAYS));
  assert.ok(pkg.files.includes("overlays"), "the overlays folder would not reach an app");
});

test("every color the overlays use is a theme variable (a typo draws nothing)", () => {
  const known = new Set(THEME_VARIABLES);
  const unknown = [];
  for (const file of [OVERLAYS, ...layerIds().map(layerFile)]) {
    for (const m of withoutComments(readText(file)).matchAll(/var\((--color-[a-z0-9-]+)/g)) {
      if (!known.has(m[1])) unknown.push(`${path.basename(file)}: ${m[1]}`);
    }
  }
  assert.deepEqual(unknown, []);
});

test("an overlay layer reads no variable an app would have to supply", () => {
  /* The point of the layer is that a theme looks the same in every app. A
     rule reading an app's own variable (Blades' per-tool --bl-*) would draw
     nothing in an app that doesn't set it, so such rules stay in the app. */
  const strays = [];
  for (const id of layerIds()) {
    for (const m of withoutComments(readText(layerFile(id))).matchAll(/var\((--[a-z0-9-]+)/g)) {
      if (!m[1].startsWith("--color-") && m[1] !== "--hover-transition") strays.push(`${id}: ${m[1]}`);
    }
  }
  assert.deepEqual(strays, []);
});

test("overlays.css styles only overlay chrome, and the body classes the modal sets", () => {
  const strays = selectors(readText(OVERLAYS)).filter(
    (s) => !OVERLAY_SELECTOR.test(s) && s !== "body.modal-open" && s !== ".rb-visually-hidden" && !/^(?:from|to|\d+%)$/.test(s),
  );
  assert.deepEqual(strays, []);
});

test("the shared chrome is all there: frame, header, back and close, tabs, confirms, toasts, info", () => {
  const sels = new Set(selectors(readText(OVERLAYS)));
  for (const s of [
    "#modalOverlay", ".modal-backdrop", ".modal", "body.solid-modals .modal", "body:not(.solid-modals) .modal",
    ".modal-header", ".modal-close-btn", ".nav-back-btn", ".modal-body", ".modal-tabs", ".modal-tab", ".modal-tab.active",
    ".modal-tab-pane", ".exit-modal-actions", ".exit-modal-actions button:focus-visible", ".exit-modal-actions button:disabled",
    "#toastContainer", ".toast", ".toast.success", ".toast.error", ".toast.hide",
    ".info-trigger-btn", ".info-bubble", ".info-bubble.visible", ".info-modal", ".info-section",
  ]) assert.ok(sels.has(s), `${s} is missing`);
});

test("the focused button in a confirmation is visible from the keyboard, and inside the button", () => {
  /* Found testing Swiss RB Knife #310: focus moved between the buttons, but
     nothing showed it. The ring sits inside the button because the modal
     body clips anything drawn outside its edge. */
  const css = readText(OVERLAYS);
  const at = css.indexOf(".exit-modal-actions button:focus-visible {");
  const rule = css.slice(at, css.indexOf("}", at));
  assert.match(rule, /outline:\s*2px solid var\(--color-text\)/);
  assert.match(rule, /outline-offset:\s*-\d+px/);
  assert.match(css, /\.exit-modal-actions \.modal-cancel-btn:focus-visible \{/);
  assert.match(css, /\.exit-modal-actions button:disabled \{[^}]*opacity/, "a locked button looks like any other");
});

test("the toast rules come before the modal rules, as they loaded in Swiss RB Knife", () => {
  const css = withoutComments(readText(OVERLAYS));
  assert.ok(css.indexOf(".toast {") < css.indexOf(".modal {"), "the toast rules must come before the modal rules");
});

test("an info window's body is left-aligned with no gap, whatever the file order (RBLibrary #19)", () => {
  /* .info-body and .modal-body sit on the same element. At the same weight
     the later .modal-body won, so info windows were centered with a 6px gap.
     The info rule must outweigh .modal-body, not rely on coming after it. */
  const css = withoutComments(readText(OVERLAYS));
  const rule = css.match(/\.modal-body\.info-body \{([^}]*)\}/);
  assert.ok(rule, "no .modal-body.info-body rule");
  assert.match(rule[1], /text-align:\s*left;/);
  assert.match(rule[1], /gap:\s*0;/);
  assert.doesNotMatch(css, /(^|\})\s*\.info-body \{/, "a bare .info-body rule would lose to .modal-body again");
});

test("modals carry the modals scrollbar area", () => {
  assert.match(withoutComments(readText(OVERLAYS)), /\.modal-backdrop \{[^}]*--sb: var\(--sb-modals\);/);
});

test("toasts sit above everything, a lock screen included", () => {
  const css = withoutComments(readText(OVERLAYS));
  const z = Number(css.match(/#toastContainer \{[^}]*z-index:\s*(\d+)/)[1]);
  assert.ok(z >= 10000, `toasts at z-index ${z} would hide behind an app's lock screen`);
});

/* ===== The overlay layers ================================================= */

test("every overlay layer belongs to a theme RBLibrary has, and styles only overlay chrome", () => {
  const themes = new Set(listThemes());
  const strays = [];
  for (const id of layerIds()) {
    assert.ok(themes.has(id), `overlays/themes/${id}.css has no theme`);
    for (const s of selectors(readText(layerFile(id)))) if (!OVERLAY_SELECTOR.test(s)) strays.push(`${id}: ${s}`);
  }
  assert.ok(layerIds().length > 0, "no overlay layers found");
  assert.deepEqual(strays, []);
});

test("overlay files are plain UTF-8 with no byte order mark", () => {
  for (const file of [OVERLAYS, ...layerIds().map(layerFile)]) {
    const bytes = fs.readFileSync(file);
    assert.ok(!(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf), `${path.basename(file)} starts with a BOM`);
  }
});

/* ===== Serving: colors, controls, overlays, then the app ================== */

const TEMP_PREFIX = "rblibrary-overlays-test-";
async function withAppDir(files, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), TEMP_PREFIX));
  try {
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    assert.ok(!fs.existsSync(dir), `could not delete ${dir}`);
  }
}

test("a theme's overlay layer is served after its control layer and before the app's", async () => {
  const id = "nostalgia";
  assert.ok(layerIds().includes(id), "this test needs a theme with both layers");
  await withAppDir({ [`${id}.css`]: ".modal { color: red; }\n" }, (dir) => {
    const css = readTheme(id, { appThemesDir: dir });
    const at = (file) => css.indexOf(fs.readFileSync(file, "utf8"));
    const colors = at(path.join(LIBRARY_THEMES_DIR, `${id}.css`));
    const controls = at(path.join(CONTROL_THEMES_DIR, `${id}.css`));
    const overlays = at(layerFile(id));
    const app = css.indexOf(".modal { color: red; }");
    assert.equal(colors, 0);
    assert.ok(controls > colors, "the control layer is missing or out of place");
    assert.ok(overlays > controls, "the overlay layer must come after the controls");
    assert.ok(app > overlays, "the app's layer must come last, so the app wins");
  });
});

test("overlays: false leaves every overlay layer out, and keeps the control layers", () => {
  for (const id of layerIds()) {
    const css = readTheme(id, { overlays: false });
    assert.ok(!css.includes(fs.readFileSync(layerFile(id), "utf8")), id);
    assert.equal(css, readTheme(id, { overlays: false, controls: true }));
  }
  const emitted = new Map();
  rblibraryThemes({ overlays: false }).generateBundle.call({ emitFile: (f) => emitted.set(f.fileName, f.source) });
  assert.ok(!emitted.get("themes/dark.css").includes(fs.readFileSync(layerFile("dark"), "utf8")));
});

test("an app's own theme gets no overlay layer", async () => {
  await withAppDir({ "app-only.css": ":root { --color-bg: #000; }\n" }, (dir) => {
    assert.equal(readTheme("app-only", { appThemesDir: dir }), ":root { --color-bg: #000; }\n");
  });
});

test("a build serves each theme with its overlay layer", () => {
  const emitted = new Map();
  rblibraryThemes().generateBundle.call({ emitFile: (f) => emitted.set(f.fileName, f.source) });
  for (const id of layerIds()) {
    assert.equal(emitted.get(`themes/${id}.css`), readTheme(id), id);
    assert.ok(emitted.get(`themes/${id}.css`).includes(fs.readFileSync(layerFile(id), "utf8")), id);
  }
});

test("the overlay tests leave no temporary folders behind", () => {
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith(TEMP_PREFIX)), []);
});
