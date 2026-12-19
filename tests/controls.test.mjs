/* =============================================================================
   BASE CONTROLS
   -----------------------------------------------------------------------------
   controls/controls.css, each theme's control layer in controls/themes/, and
   the scrollbar areas in src/scrollbars.ts. Like the themes, CSS fails
   silently: a misspelled variable draws nothing and says nothing, and a layer
   served in the wrong order loses to the rule it was meant to change. These
   checks are where that shows up.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { THEME_VARIABLES } from "../src/themes.ts";
import { SCROLLBAR_AREAS, setScrollbars } from "../src/scrollbars.ts";
import { CONTROL_THEMES_DIR, LIBRARY_THEMES_DIR, listThemes, readTheme, rblibraryThemes } from "../vite/themes.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const CONTROLS = path.join(ROOT, "controls/controls.css");
const readText = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const layerIds = () =>
  fs.readdirSync(CONTROL_THEMES_DIR).filter((f) => f.endsWith(".css")).map((f) => f.slice(0, -4)).sort();
const layer = (id) => readText(path.join(CONTROL_THEMES_DIR, `${id}.css`));

/** Every top-level rule: its selectors and its body. Nested at-rules
 *  (@media) are walked into, so their rules count too. */
function rules(css) {
  const out = [];
  const src = withoutComments(css);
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
      const body = text.slice(open + 1, j - 1);
      if (head.startsWith("@")) walk(body);
      else out.push({ selectors: head.split(",").map((s) => s.trim()), body });
      i = j;
    }
  };
  walk(src);
  return out;
}

/* ===== controls.css ======================================================= */

test("the base controls are shipped and an app can import them by name", () => {
  const pkg = JSON.parse(readText(path.join(ROOT, "package.json")));
  assert.equal(pkg.exports["./controls.css"], "./controls/controls.css");
  assert.ok(fs.existsSync(CONTROLS), "controls/controls.css is missing");
  assert.ok(pkg.files.includes("controls"), "the controls folder would not reach an app");
});

test("every color the controls use is a theme variable (a typo draws nothing)", () => {
  const files = [CONTROLS, ...layerIds().map((id) => path.join(CONTROL_THEMES_DIR, `${id}.css`))];
  const known = new Set(THEME_VARIABLES);
  const unknown = [];
  for (const file of files) {
    for (const m of withoutComments(readText(file)).matchAll(/var\((--color-[a-z0-9-]+)/g)) {
      if (!known.has(m[1])) unknown.push(`${path.basename(file)}: ${m[1]}`);
    }
  }
  assert.deepEqual(unknown, []);
});

test("the controls have a hover timing even when no theme sets one", () => {
  assert.match(withoutComments(readText(CONTROLS)), /:root\s*\{[^}]*--hover-transition:\s*0\.5s ease;/);
});

test("controls.css and setScrollbars() know the same scrollbar areas", () => {
  /* setScrollbars() adds scrollbars-<area> to body; controls.css must turn
     that class into --sb-<area>: auto, or the switch does nothing. */
  const css = withoutComments(readText(CONTROLS));
  const defaults = [...css.matchAll(/--sb-([a-z]+):\s*none;/g)].map((m) => m[1]);
  const switches = [...css.matchAll(/body\.scrollbars-([a-z]+)\s*\{\s*--sb-\1:\s*auto;\s*\}/g)].map((m) => m[1]);
  assert.deepEqual(defaults, [...SCROLLBAR_AREAS], "each area needs a hidden-by-default variable");
  assert.deepEqual(switches, [...SCROLLBAR_AREAS], "each area needs a body class that shows it");
  assert.match(css, /\*\s*\{\s*scrollbar-width:\s*var\(--sb, none\);/, "nothing reads --sb");
});

/* ===== The control layers ================================================= */

test("every control layer belongs to a theme RBLibrary has", () => {
  const themes = new Set(listThemes());
  for (const id of layerIds()) assert.ok(themes.has(id), `controls/themes/${id}.css has no theme`);
  assert.ok(layerIds().length > 0, "no control layers found");
});

test("a control layer styles only the shared controls (anything else belongs to an app)", () => {
  /* The point of the split: a theme's look for buttons and fields travels to
     every app, and an app's own elements stay in the app's layer. */
  const BASE =
    /^(?:(?:button|input|select|textarea|\.danger-btn|\.toggle-btn|\.toggle-switch|\.toggle-slider|\.toggle-with-label)(?![\w-])|::-webkit-scrollbar)/;
  const strays = [];
  for (const id of layerIds()) {
    for (const r of rules(layer(id))) {
      for (const sel of r.selectors) {
        if (sel === ":root") {
          // Only the controls' own timing may be set on :root here.
          const vars = [...r.body.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]);
          if (vars.some((v) => v !== "--hover-transition")) strays.push(`${id}: :root { ${vars.join(", ")} }`);
        } else if (!BASE.test(sel)) strays.push(`${id}: ${sel}`);
      }
    }
  }
  assert.deepEqual(strays, []);
});

test("control files are plain UTF-8 with no byte order mark", () => {
  for (const file of [CONTROLS, ...layerIds().map((id) => path.join(CONTROL_THEMES_DIR, `${id}.css`))]) {
    const bytes = fs.readFileSync(file);
    assert.ok(!(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf), `${path.basename(file)} starts with a BOM`);
  }
});

/* ===== Serving: colors, then controls, then the app ======================= */

const TEMP_PREFIX = "rblibrary-controls-test-";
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

test("a theme's control layer is served between its colors and the app's layer", async () => {
  await withAppDir({ "nostalgia.css": "button { color: red; }\n" }, (dir) => {
    const css = readTheme("nostalgia", { appThemesDir: dir });
    const colors = css.indexOf(fs.readFileSync(path.join(LIBRARY_THEMES_DIR, "nostalgia.css"), "utf8"));
    const controls = css.indexOf(fs.readFileSync(path.join(CONTROL_THEMES_DIR, "nostalgia.css"), "utf8"));
    const app = css.indexOf("button { color: red; }");
    assert.ok(colors === 0, "the colors must come first");
    assert.ok(controls > colors, "the control layer is missing or before the colors");
    assert.ok(app > controls, "the app's layer must come last, so the app wins");
  });
});

test("a theme with no control layer is served as before", () => {
  assert.ok(!layerIds().includes("dark"), "this test needs a theme with no control layer");
  // Overlay layers are left out here; they have their own tests.
  assert.equal(readTheme("dark", { overlays: false }), fs.readFileSync(path.join(LIBRARY_THEMES_DIR, "dark.css"), "utf8"));
});

test("controls: false leaves every control layer out", async () => {
  for (const id of layerIds()) {
    assert.equal(readTheme(id, { controls: false, overlays: false, menus: false, sound: false, sidebar: false }), fs.readFileSync(path.join(LIBRARY_THEMES_DIR, `${id}.css`), "utf8"), id);
  }
  const emitted = new Map();
  rblibraryThemes({ controls: false }).generateBundle.call({ emitFile: (f) => emitted.set(f.fileName, f.source) });
  assert.ok(!emitted.get("themes/nostalgia.css").includes("BASE CONTROLS"));
});

test("an app's own theme gets no control layer, even with a matching name", async () => {
  // Only RBLibrary's themes have control layers; an app's own theme is
  // entirely the app's.
  await withAppDir({ "app-special.css": ":root { --color-bg: #000; }\n" }, (dir) => {
    assert.equal(readTheme("app-special", { appThemesDir: dir }), ":root { --color-bg: #000; }\n");
  });
});

test("a build serves each theme with its control layer", () => {
  const emitted = new Map();
  rblibraryThemes().generateBundle.call({ emitFile: (f) => emitted.set(f.fileName, f.source) });
  for (const id of layerIds()) assert.equal(emitted.get(`themes/${id}.css`), readTheme(id), id);
  assert.ok(emitted.get("themes/nostalgia.css").includes("::-webkit-scrollbar-button"));
});

test("the control tests leave no temporary folders behind", () => {
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith(TEMP_PREFIX)), []);
});

/* ===== setScrollbars() ==================================================== */

/** A stand-in for document.body: just a classList. */
function fakeBody(initial = []) {
  const set = new Set(initial);
  return {
    set,
    classList: {
      toggle: (token, force) => {
        const on = force ?? !set.has(token);
        if (on) set.add(token);
        else set.delete(token);
        return on;
      },
    },
  };
}

test("setScrollbars shows the areas named and hides the rest", () => {
  const body = fakeBody(["scrollbars-menus", "other"]);
  setScrollbars(["app", "text"], SCROLLBAR_AREAS, body);
  assert.deepEqual([...body.set].sort(), ["other", "scrollbars-app", "scrollbars-text"]);
  setScrollbars([], SCROLLBAR_AREAS, body);
  assert.deepEqual([...body.set], ["other"], "turning every area off must leave the app's own classes alone");
});

test("setScrollbars takes an app's own areas and ignores names it wasn't given", () => {
  const body = fakeBody();
  setScrollbars(["columns", "app", "gone"], [...SCROLLBAR_AREAS, "columns"], body);
  assert.deepEqual([...body.set].sort(), ["scrollbars-app", "scrollbars-columns"]);
});
