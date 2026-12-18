/* =============================================================================
   MENUS: the stylesheet and each theme's menu layer
   -----------------------------------------------------------------------------
   menus/menus.css and menus/themes/. The behavior is tested in menu.test.mjs
   and global-menu-edit.test.mjs; this file is the CSS, which fails silently:
   a misspelled variable draws nothing, and a layer served in the wrong order
   loses to the rule it was meant to change.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { THEME_VARIABLES } from "../src/themes.ts";
import { MENU_THEMES_DIR, OVERLAY_THEMES_DIR, listThemes, readTheme, rblibraryThemes } from "../vite/themes.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const MENUS = path.join(ROOT, "menus/menus.css");
const readText = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const layerIds = () =>
  fs.readdirSync(MENU_THEMES_DIR).filter((f) => f.endsWith(".css")).map((f) => f.slice(0, -4)).sort();
const layerFile = (id) => path.join(MENU_THEMES_DIR, `${id}.css`);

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

/** The body of the rule with exactly this selector list. */
function rule(css, selector) {
  const text = withoutComments(css);
  const at = text.indexOf(`${selector} {`);
  return at < 0 ? null : text.slice(at, text.indexOf("}", at));
}

/** What counts as menu or edit-list chrome. A theme's menu layer may style only this. */
const MENU_SELECTOR = /^(?:\.menu(?:-[a-z-]+)?|\.sidebar-edit-[a-z-]+|\.sidebar-unhide-all-btn|\.global-menu-edit-[a-z-]+)(?![\w-])/;

test("the menu styles are shipped and an app can import them by name", () => {
  const pkg = JSON.parse(readText(path.join(ROOT, "package.json")));
  assert.equal(pkg.exports["./menus.css"], "./menus/menus.css");
  assert.ok(fs.existsSync(MENUS));
  assert.ok(pkg.files.includes("menus"), "the menus folder would not reach an app");
});

test("every color the menus use is a theme variable (a typo draws nothing)", () => {
  const known = new Set(THEME_VARIABLES);
  const unknown = [];
  for (const file of [MENUS, ...layerIds().map(layerFile)]) {
    for (const m of withoutComments(readText(file)).matchAll(/var\((--color-[a-z0-9-]+)/g)) {
      if (!known.has(m[1])) unknown.push(`${path.basename(file)}: ${m[1]}`);
    }
  }
  assert.deepEqual(unknown, []);
});

test("menus.css styles only menus and the edit list", () => {
  assert.deepEqual(selectors(readText(MENUS)).filter((s) => !MENU_SELECTOR.test(s)), []);
});

test("the pieces are all there: the panel, its rows, and the edit list", () => {
  const sels = new Set(selectors(readText(MENUS)));
  for (const s of [
    ".menu", ".menu-item", ".menu-item:hover", ".menu-item:disabled", ".menu-item-danger", ".menu-item-parent",
    ".menu-item-chevron", ".menu-item-back", ".menu-item-swatch", ".menu-sep",
    ".sidebar-edit-list", ".sidebar-edit-item", ".sidebar-edit-drag-handle", ".sidebar-edit-visibility-btn",
    ".sidebar-edit-section-divider", ".sidebar-unhide-all-btn", ".global-menu-edit-note", ".global-menu-edit-tool",
  ]) assert.ok(sels.has(s), `${s} is missing`);
});

test("a grayed-out row looks the same whether it is aria-disabled or disabled", () => {
  const css = readText(MENUS);
  assert.ok(rule(css, '.menu-item:disabled,\n.menu-item[aria-disabled="true"]'), "the two must share one rule");
});

test("the row the keyboard is on is visible, and so is a focused drag handle", () => {
  const css = readText(MENUS);
  assert.match(rule(css, ".menu-item:focus-visible") ?? "", /outline:\s*2px solid var\(--color-text\)/);
  assert.match(rule(css, ".sidebar-edit-drag-handle:focus-visible") ?? "", /outline:\s*2px solid/);
});

test("menus sit above modals, since one can open from inside a window", () => {
  const z = Number(withoutComments(readText(MENUS)).match(/\.menu \{[^}]*z-index:\s*(\d+)/)[1]);
  assert.ok(z > 1000, `a menu at z-index ${z} would open under the window it came from`);
});

test("menus carry the menus scrollbar area", () => {
  assert.match(withoutComments(readText(MENUS)), /\.menu \{[^}]*--sb: var\(--sb-menus\);/);
});

test("the edit list leaves the window's width to the app", () => {
  /* In Swiss RB Knife .sidebar-edit-modal was meant to widen the window and
     lost to .modal's width, which loaded after it. Moved here, after the
     overlays, it would have won and changed how wide both editors open. */
  assert.ok(!selectors(readText(MENUS)).some((s) => s.startsWith(".sidebar-edit-modal")));
});

/* ===== The menu layers ==================================================== */

test("every menu layer belongs to a theme RBLibrary has, and styles only menu chrome", () => {
  const themes = new Set(listThemes());
  const strays = [];
  for (const id of layerIds()) {
    assert.ok(themes.has(id), `menus/themes/${id}.css has no theme`);
    for (const s of selectors(readText(layerFile(id)))) if (!MENU_SELECTOR.test(s)) strays.push(`${id}: ${s}`);
  }
  assert.ok(layerIds().length > 0, "no menu layers found");
  assert.deepEqual(strays, []);
});

test("a menu layer reads no variable an app would have to supply", () => {
  const strays = [];
  for (const id of layerIds()) {
    for (const m of withoutComments(readText(layerFile(id))).matchAll(/var\((--[a-z0-9-]+)/g)) {
      if (!m[1].startsWith("--color-") && m[1] !== "--hover-transition") strays.push(`${id}: ${m[1]}`);
    }
  }
  assert.deepEqual(strays, []);
});

test("menu files are plain UTF-8 with no byte order mark", () => {
  for (const file of [MENUS, ...layerIds().map(layerFile)]) {
    const bytes = fs.readFileSync(file);
    assert.ok(!(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf), `${path.basename(file)} starts with a BOM`);
  }
});

/* ===== Serving: colors, controls, overlays, menus, then the app =========== */

const TEMP_PREFIX = "rblibrary-menus-test-";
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

test("a theme's menu layer is served after its overlay layer and before the app's", async () => {
  const id = "nostalgia";
  assert.ok(layerIds().includes(id), "this test needs a theme with both layers");
  await withAppDir({ [`${id}.css`]: ".menu { color: red; }\n" }, (dir) => {
    const css = readTheme(id, { appThemesDir: dir });
    const overlays = css.indexOf(fs.readFileSync(path.join(OVERLAY_THEMES_DIR, `${id}.css`), "utf8"));
    const menus = css.indexOf(fs.readFileSync(layerFile(id), "utf8"));
    const app = css.indexOf(".menu { color: red; }");
    assert.ok(overlays > 0, "the overlay layer is missing");
    assert.ok(menus > overlays, "the menu layer must come after the overlays");
    assert.ok(app > menus, "the app's layer must come last, so the app wins");
  });
});

test("menus: false leaves every menu layer out, and keeps the rest", () => {
  for (const id of layerIds()) {
    const css = readTheme(id, { menus: false });
    assert.ok(!css.includes(fs.readFileSync(layerFile(id), "utf8")), id);
    assert.ok(css.includes(fs.readFileSync(path.join(OVERLAY_THEMES_DIR, `${id}.css`), "utf8")), `${id} lost its overlay layer`);
  }
  const emitted = new Map();
  rblibraryThemes({ menus: false }).generateBundle.call({ emitFile: (f) => emitted.set(f.fileName, f.source) });
  assert.ok(!emitted.get("themes/nostalgia.css").includes(fs.readFileSync(layerFile("nostalgia"), "utf8")));
});

test("an app's own theme gets no menu layer", async () => {
  await withAppDir({ "app-only.css": ":root { --color-bg: #000; }\n" }, (dir) => {
    assert.equal(readTheme("app-only", { appThemesDir: dir }), ":root { --color-bg: #000; }\n");
  });
});

test("a build serves each theme with its menu layer", () => {
  const emitted = new Map();
  rblibraryThemes().generateBundle.call({ emitFile: (f) => emitted.set(f.fileName, f.source) });
  for (const id of layerIds()) assert.ok(emitted.get(`themes/${id}.css`).includes(fs.readFileSync(layerFile(id), "utf8")), id);
});

test("the menu tests leave no temporary folders behind", () => {
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith(TEMP_PREFIX)), []);
});
