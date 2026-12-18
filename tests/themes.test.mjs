/* =============================================================================
   THEMES
   -----------------------------------------------------------------------------
   The theme sheets in themes/ and the Vite plugin that serves them. CSS fails
   silently: a variable a theme forgets renders as no color at all, with no
   error anywhere, so these checks are the only place a gap shows up.

   Most of these moved here from Swiss RB Knife's checks with the themes, and
   keep their names, which describe what the user would have seen.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { THEME_VARIABLES, BASE_THEME_ID } from "../src/themes.ts";
import {
  LIBRARY_THEMES_DIR,
  listThemes,
  readTheme,
  themeIdFromUrl,
  rblibraryThemes,
} from "../vite/themes.mjs";

const read = (id) => fs.readFileSync(path.join(LIBRARY_THEMES_DIR, `${id}.css`), "utf8").replace(/\r\n/g, "\n");
const libraryIds = () => listThemes();
const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** The variables a sheet declares, name to value, in order. */
function declared(css) {
  const out = new Map();
  for (const m of withoutComments(css).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out.set(m[1], m[2].trim());
  return out;
}

/* ---------------------------------------------------------------------------
   A temporary app folder for the plugin tests, deleted after each test, pass
   or fail. The last test checks that none are left.
   ------------------------------------------------------------------------ */
const TEMP_PREFIX = "rblibrary-themes-test-";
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

/* ===== The sheets ======================================================== */

test("RBLibrary ships the 27 themes and the base sheet", () => {
  const ids = libraryIds();
  assert.equal(ids.length, 28, `found ${ids.length}: ${ids.join(", ")}`);
  assert.ok(ids.includes(BASE_THEME_ID), "base-theme.css is missing, so Random and Custom themes have nothing under them");
});

test("every theme defines the full palette (a partial one leaves parts of the UI colorless)", () => {
  const problems = [];
  for (const id of libraryIds()) {
    const vars = declared(read(id));
    const missing = THEME_VARIABLES.filter((v) => !vars.has(v));
    if (missing.length) problems.push(`${id}.css is missing ${missing.join(", ")}`);
  }
  assert.deepEqual(problems, []);
});

test("a theme declares only the shared variables (anything else belongs to an app's layer)", () => {
  const shared = new Set(THEME_VARIABLES);
  const problems = [];
  for (const id of libraryIds()) {
    const extra = [...declared(read(id)).keys()].filter((v) => !shared.has(v));
    if (extra.length) problems.push(`${id}.css declares ${extra.join(", ")}`);
  }
  assert.deepEqual(problems, []);
});

test("a theme is colors only: one :root block and no rules for any app's elements", () => {
  /* Styling for buttons, tabs and modals moves in with those controls later.
     Until then a rule here would reach into every app that uses RBLibrary. */
  const problems = [];
  for (const id of libraryIds()) {
    const css = withoutComments(read(id)).trim();
    if (!/^:root\s*\{[^{}]*\}$/.test(css)) problems.push(`${id}.css has something besides one :root block`);
  }
  assert.deepEqual(problems, []);
});

test("THEME_VARIABLES lists each variable once, in the order the base sheet declares them", () => {
  assert.equal(new Set(THEME_VARIABLES).size, THEME_VARIABLES.length, "a variable is listed twice");
  assert.deepEqual([...declared(read(BASE_THEME_ID)).keys()], [...THEME_VARIABLES]);
});

test("the base sheet is written so a custom palette can replace every color", () => {
  /* Random and Custom themes set every variable inline over this sheet, so
     what it declares is only ever seen for a moment. It must still be a whole
     palette, or the first frame of a Custom theme paints with holes. */
  const vars = declared(read(BASE_THEME_ID));
  assert.equal(vars.size, THEME_VARIABLES.length);
});

test("the dark default themes share one semantic palette", () => {
  /* Midnight Blue, Green and Red, and Dark, differ only in their eight
     neutrals and their five-variable accent ramp. Every other variable is one
     shared palette, so a toast, a panel stripe, a changelog heading and a
     chart carry the same meaning and the same color across the family.

     The symptom this guards is drift: a shared slot edited in one sheet and
     not the other three fails nowhere. You only find it by opening the same
     screen on four themes and noticing they disagree.

     Light is deliberately NOT in this list. It holds the same hue and role in
     every shared slot but cannot hold the same values, because these are tuned
     for a dark plate. */
  const FAMILY = ["midnight-blue", "midnight-green", "midnight-red", "dark"];
  const NEUTRALS = ["bg", "panel", "input-bg", "border", "border-dashed", "text", "text-muted", "hover"];
  const RAMP = ["btn", "accent", "btn-hover", "btn-text", "toggle-on"];
  const OWN = new Set([...NEUTRALS, ...RAMP].map((n) => `--color-${n}`));

  const [refId, ...rest] = FAMILY;
  const ref = declared(read(refId));
  const shared = [...ref.keys()].filter((k) => !OWN.has(k));
  assert.ok(shared.length >= 20, `parsed only ${shared.length} shared variables from ${refId}.css`);

  const drift = [];
  for (const id of rest) {
    const v = declared(read(id));
    for (const key of shared) {
      if (v.get(key) !== ref.get(key)) drift.push(`${id}.css ${key}: ${v.get(key) ?? "(missing)"}, ${refId}.css has ${ref.get(key)}`);
    }
  }
  assert.deepEqual(drift, [], "these themes disagree about a color that is supposed to mean one thing");
});

test("theme files are plain UTF-8 with no byte order mark", () => {
  for (const id of libraryIds()) {
    const bytes = fs.readFileSync(path.join(LIBRARY_THEMES_DIR, `${id}.css`));
    assert.ok(!(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf), `${id}.css starts with a BOM`);
  }
});

/* ===== Joining a theme with an app's layer =============================== */

test("with no app layer, a theme is served as RBLibrary's parts alone", () => {
  // Its control and overlay layers are tested in controls.test.mjs and
  // overlays.test.mjs; with both left out, what's left is the colors, as is.
  assert.equal(readTheme("dark", { controls: false, overlays: false }), fs.readFileSync(path.join(LIBRARY_THEMES_DIR, "dark.css"), "utf8"));
});

test("an app's layer comes after RBLibrary's colors, so the app wins", async () => {
  await withAppDir({ "dark.css": ":root { --color-bg: #123456; --app-only: 1px; }\n.app-rule { color: red; }\n" }, (dir) => {
    const css = readTheme("dark", { appThemesDir: dir });
    const lib = css.indexOf("--color-btn:");
    const app = css.indexOf("--color-bg: #123456");
    assert.ok(lib >= 0 && app > lib, "the app's layer must come after the library's sheet");
    assert.ok(css.includes(".app-rule"), "the app's rules are missing");
    // What a browser would end up with: the app's value is declared last.
    assert.equal(declared(css).get("--color-bg"), "#123456");
    assert.equal(declared(css).get("--app-only"), "1px", "an app can add variables of its own");
  });
});

test("an app can add a theme RBLibrary doesn't have", async () => {
  await withAppDir({ "app-special.css": ":root { --color-bg: #000; }\n" }, (dir) => {
    assert.ok(listThemes({ appThemesDir: dir }).includes("app-special"));
    assert.equal(readTheme("app-special", { appThemesDir: dir }), ":root { --color-bg: #000; }\n");
    assert.equal(listThemes({ appThemesDir: dir }).length, 29);
  });
});

test("an id that names no theme, or reaches outside the folder, gets nothing", () => {
  for (const id of ["nope", "../package", "..\\package", "dark/../dark", "Dark", "", "dark.css"]) {
    assert.equal(readTheme(id), null, JSON.stringify(id));
  }
});

test("a missing app folder is the same as no app layers", () => {
  const gone = path.join(os.tmpdir(), `${TEMP_PREFIX}never-made`);
  assert.deepEqual(listThemes({ appThemesDir: gone }), libraryIds());
  assert.equal(readTheme("dark", { appThemesDir: gone }), readTheme("dark"));
});

test("the theme a request asks for ignores the cache-busting query string", () => {
  assert.equal(themeIdFromUrl("/themes/dark.css?v=1734400000000"), "dark");
  assert.equal(themeIdFromUrl("/themes/midnight-blue.css"), "midnight-blue");
  assert.equal(themeIdFromUrl("/themes/dark.css#x"), "dark");
  assert.equal(themeIdFromUrl("/sounds/dark.css"), null);
  assert.equal(themeIdFromUrl("/themes/../index.css"), null);
  assert.equal(themeIdFromUrl("/themes/sub/dark.css"), null);
  assert.equal(themeIdFromUrl("/x/dark.css", "/x/"), "dark");
});

/* ===== The Vite plugin ==================================================== */

/** Runs the dev-server middleware the plugin installs on one request. */
function devRequest(plugin, url) {
  let handler;
  plugin.configureServer({ middlewares: { use: (fn) => { handler = fn; } } });
  return new Promise((resolve) => {
    const headers = {};
    const res = {
      statusCode: 0,
      setHeader: (k, v) => { headers[k.toLowerCase()] = v; },
      end: (body) => resolve({ served: true, status: res.statusCode, headers, body }),
    };
    handler({ url }, res, () => resolve({ served: false }));
  });
}

test("in dev, a theme is served as CSS, joined with the app's layer", async () => {
  await withAppDir({ "dark.css": ".app-rule { color: red; }\n" }, async (dir) => {
    const r = await devRequest(rblibraryThemes({ appThemesDir: dir }), "/themes/dark.css?v=5");
    assert.equal(r.served, true);
    assert.equal(r.status, 200);
    assert.match(r.headers["content-type"], /^text\/css/);
    assert.equal(r.body, readTheme("dark", { appThemesDir: dir }));
    assert.ok(r.body.includes(".app-rule"));
  });
});

test("in dev, anything that isn't a theme is left to Vite", async () => {
  const plugin = rblibraryThemes();
  for (const url of ["/themes/nope.css", "/index.html", "/themes/../package.json", "/src/main.ts"]) {
    assert.equal((await devRequest(plugin, url)).served, false, url);
  }
});

test("a build writes every theme into the output, joined", async () => {
  await withAppDir({ "dark.css": ".app-rule { color: red; }\n", "app-special.css": ":root { --color-bg: #000; }\n" }, (dir) => {
    const emitted = new Map();
    const plugin = rblibraryThemes({ appThemesDir: dir });
    plugin.generateBundle.call({ emitFile: (f) => { assert.equal(f.type, "asset"); emitted.set(f.fileName, f.source); } });
    assert.equal(emitted.size, 29);
    assert.equal(emitted.get("themes/dark.css"), readTheme("dark", { appThemesDir: dir }));
    assert.ok(emitted.has("themes/base-theme.css"));
    assert.ok(emitted.has("themes/app-special.css"));
  });
});

test("the themes' temporary test folders are all deleted", () => {
  const left = fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith(TEMP_PREFIX));
  assert.deepEqual(left, []);
});
