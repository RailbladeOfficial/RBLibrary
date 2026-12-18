/* =============================================================================
   SOUND: the files, their credits, the manifest, the styles, and serving
   -----------------------------------------------------------------------------
   Everything about sound that fails silently: a pack pointing at a file that
   isn't there plays nothing, a file added without a credit breaks its
   license, a stale manifest hides a sound, a misspelled variable draws
   nothing, and a file the plugin doesn't serve is a 404 nobody hears.
   The behavior is tested in sound.test.mjs and sound-pickers.test.mjs.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { THEME_VARIABLES } from "../src/themes.ts";
import { BUTTON_SOUNDS, MODAL_SOUNDS, SOUND_PACKS, RENAMED_SOUND_PACKS } from "../src/sound.ts";
import { MENU_THEMES_DIR, SOUND_THEMES_DIR, listThemes, readTheme, rblibraryThemes } from "../vite/themes.mjs";
import {
  LIBRARY_SOUNDS_DIR,
  LIBRARY_SOUND_FOLDERS,
  librarySoundFile,
  listLibrarySounds,
  prettifySoundName,
  rblibrarySounds,
  scanSounds,
  soundUrl,
} from "../vite/sounds.mjs";
import * as viteIndex from "../vite/index.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const SOUND_CSS = path.join(ROOT, "sound/sound.css");
const readText = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const onDisk = (url) => path.join(LIBRARY_SOUNDS_DIR, ...decodeURIComponent(url).replace(/^\/sounds\//, "").split("/"));
const layerIds = () => fs.readdirSync(SOUND_THEMES_DIR).filter((f) => f.endsWith(".css")).map((f) => f.slice(0, -4)).sort();
const layerFile = (id) => path.join(SOUND_THEMES_DIR, `${id}.css`);

/* ===== The files ========================================================== */

test("every pack's sounds are on disk, and every pack has both", () => {
  assert.ok(SOUND_PACKS.length > 0);
  for (const p of SOUND_PACKS) {
    assert.ok(p.success && p.error, `${p.id} is missing a sound`);
    for (const url of [p.success, p.error]) assert.ok(fs.existsSync(onDisk(url)), `${p.id}: ${url} is not on disk`);
  }
});

test("every pack folder on disk is a pack, so no file ships unplayed", () => {
  const folders = fs.readdirSync(path.join(LIBRARY_SOUNDS_DIR, "notification-sound-packs")).sort();
  assert.deepEqual(folders, SOUND_PACKS.map((p) => p.id).sort());
});

test("pack ids are unique, and no rename points away from a live pack", () => {
  const ids = SOUND_PACKS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const [from, to] of Object.entries(RENAMED_SOUND_PACKS)) {
    assert.ok(ids.includes(to), `${from} is renamed to ${to}, which is not a pack`);
    assert.ok(!ids.includes(from), `${from} is a live pack and a rename source`);
  }
});

test("the manifest is in step with the button and modal folders", () => {
  // The fix, when this fails, is `npm run sounds`.
  assert.deepEqual(BUTTON_SOUNDS, scanSounds(LIBRARY_SOUNDS_DIR, "button-sounds", "button-"));
  assert.deepEqual(MODAL_SOUNDS, scanSounds(LIBRARY_SOUNDS_DIR, "modal-sounds", "modal-"));
  for (const s of [...BUTTON_SOUNDS, ...MODAL_SOUNDS]) assert.ok(fs.existsSync(onDisk(s.url)), s.url);
});

test("running the generator again changes nothing", () => {
  const file = path.join(ROOT, "src/sound-manifest.ts");
  const before = fs.readFileSync(file);
  execFileSync(process.execPath, [path.join(ROOT, "scripts/generate-sound-manifest.mjs")], { stdio: "ignore" });
  assert.ok(fs.readFileSync(file).equals(before), "src/sound-manifest.ts was out of date; it has now been rewritten");
});

test("file names make tidy display names and safe urls", () => {
  assert.equal(prettifySoundName("button-click-1.wav", "button-"), "Click 1");
  assert.equal(prettifySoundName("modal_big__woah.mp3", "modal-"), "Modal Big Woah");
  assert.equal(prettifySoundName("button-.wav", "button-"), "Button");
  assert.equal(soundUrl("button-sounds", "my click.wav"), "/sounds/button-sounds/my%20click.wav");
});

test("a sound folder that isn't there is an empty list, and other files are skipped", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), TEMP_PREFIX));
  try {
    fs.mkdirSync(path.join(dir, "x"));
    for (const f of ["a.wav", "notes.txt", "Thumbs.db", "b.MP3"]) fs.writeFileSync(path.join(dir, "x", f), "");
    assert.deepEqual(scanSounds(dir, "x").map((s) => s.id), ["a", "b"]);
    assert.deepEqual(scanSounds(dir, "missing"), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    assert.ok(!fs.existsSync(dir), `could not delete ${dir}`);
  }
});

/* ===== The credits ======================================================== */

test("every sound RBLibrary ships is credited in ATTRIBUTION.md", () => {
  // Not housekeeping: several are CC BY, where the credit is a condition of
  // the license. The entry's author and link come from a person reading the
  // sound's source page; this only checks there is one.
  const attribution = readText(path.join(ROOT, "ATTRIBUTION.md"));
  const missing = [];
  for (const p of SOUND_PACKS) if (!attribution.includes(`### Sound Pack: ${p.name}`)) missing.push(`pack ${p.name}`);
  for (const s of [...BUTTON_SOUNDS, ...MODAL_SOUNDS]) if (!attribution.includes(`**${s.name}**`)) missing.push(`cue ${s.name}`);
  assert.deepEqual(missing, []);
  // The Hamster Alliance's sounds are CC BY 4.0 by agreement: their credit
  // must name them and the license.
  assert.match(attribution, /The Hamster Alliance[^\n]*\n\*\*License:\*\* \[Creative Commons Attribution 4\.0/);
});

test("the sounds and their credits reach an app", () => {
  const pkg = JSON.parse(readText(path.join(ROOT, "package.json")));
  for (const entry of ["sound", "ATTRIBUTION.md"]) assert.ok(pkg.files.includes(entry), `${entry} would not reach an app`);
  assert.equal(pkg.exports["./sound.css"], "./sound/sound.css");
  assert.equal(pkg.exports["./vite"].default, "./vite/index.mjs");
  assert.equal(typeof viteIndex.rblibrarySounds, "function", "rblibrary/vite has no sounds plugin");
  assert.equal(typeof viteIndex.rblibraryThemes, "function", "rblibrary/vite lost the themes plugin");
});

/* ===== Serving ============================================================ */

test("the plugin finds RBLibrary's files at their old addresses, and nothing else", () => {
  const pop = BUTTON_SOUNDS.find((s) => s.id === "button-pop");
  assert.equal(librarySoundFile(pop.url), onDisk(pop.url));
  assert.equal(librarySoundFile(`${SOUND_PACKS[0].success}?v=1`), onDisk(SOUND_PACKS[0].success));
  for (const url of [
    "/sounds/timer-sounds/timer-chime-long.wav", // an app's own folder: Vite's public/ serves it
    "/sounds/button-sounds/nope.wav",
    "/sounds/button-sounds/../../package.json",
    "/sounds/button-sounds/%2e%2e/%2e%2e/package.json",
    "/sounds/button-sounds/..%5C..%5Cpackage.json",
    "/sounds/button-sounds",
    "/sounds/notification-sound-packs/default",
    "/other/button-sounds/button-pop.wav",
    "/sounds/button-sounds/%E0%A4%A",
  ]) assert.equal(librarySoundFile(url), null, url);
});

test("in dev the plugin answers its own files and passes the rest along", async () => {
  let middleware;
  rblibrarySounds().configureServer({ middlewares: { use: (fn) => (middleware = fn) } });
  const ask = (url) =>
    new Promise((resolve) => {
      const chunks = [];
      const res = {
        headers: {},
        setHeader(k, v) {
          this.headers[k] = v;
        },
        write: (c) => chunks.push(Buffer.from(c)),
        end(c) {
          if (c) chunks.push(Buffer.from(c));
          resolve({ status: this.statusCode, headers: this.headers, body: Buffer.concat(chunks) });
        },
        on() {},
        once() {},
        emit() {},
        removeListener() {},
      };
      middleware({ url }, res, () => resolve({ next: true }));
    });
  // createReadStream pipes into a writable; give it a real one.
  const { PassThrough } = await import("node:stream");
  const askStream = (url) =>
    new Promise((resolve) => {
      const res = new PassThrough();
      const chunks = [];
      res.headers = {};
      res.setHeader = (k, v) => (res.headers[k] = v);
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      middleware({ url }, res, () => resolve({ next: true }));
    });
  assert.deepEqual(await ask("/sounds/timer-sounds/timer-chime-long.wav"), { next: true });
  assert.deepEqual(await ask("/sounds/button-sounds/../../package.json"), { next: true });
  const url = BUTTON_SOUNDS[0].url;
  const got = await askStream(url);
  assert.equal(got.status, 200);
  assert.equal(got.headers["Content-Type"], "audio/wav");
  assert.ok(got.body.equals(fs.readFileSync(onDisk(url))), "served bytes differ from the file");
});

test("a build writes every one of RBLibrary's sound files at its old address", () => {
  const emitted = new Map();
  rblibrarySounds().generateBundle.call({ emitFile: (f) => emitted.set(f.fileName, f.source) });
  const expected = [
    ...SOUND_PACKS.flatMap((p) => [p.success, p.error]),
    ...BUTTON_SOUNDS.map((s) => s.url),
    ...MODAL_SOUNDS.map((s) => s.url),
  ].map((u) => decodeURIComponent(u).replace(/^\//, ""));
  for (const f of expected) assert.ok(emitted.has(f), `${f} is not in the build`);
  // Everything else written is a file in a pack folder no pack plays yet
  // (Cake's and Sassy Cake's caution sounds, which Swiss RB Knife shipped too).
  const extras = [...emitted.keys()].filter((f) => !expected.includes(f));
  assert.deepEqual(extras, ["sounds/notification-sound-packs/cake/cake-caution.wav", "sounds/notification-sound-packs/sassy-cake/sassy-cake-caution.wav"]);
  assert.equal(listLibrarySounds().length, emitted.size);
  assert.ok(LIBRARY_SOUND_FOLDERS.every((f) => [...emitted.keys()].some((k) => k.startsWith(`sounds/${f}/`))));
});

/* ===== The styles ========================================================= */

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

/** What counts as sound picker chrome. A sound layer may style only this. */
const SOUND_SELECTOR = /^(?:\.modal\.sound-pack-picker-modal|\.sound-(?:pack|volume)-[a-z-]+)(?![\w-])/;

test("sound.css styles only the sound pickers, and every color is a theme variable", () => {
  const css = readText(SOUND_CSS);
  assert.deepEqual(selectors(css).filter((s) => !SOUND_SELECTOR.test(s)), []);
  const known = new Set(THEME_VARIABLES);
  const unknown = [];
  for (const file of [SOUND_CSS, ...layerIds().map(layerFile)]) {
    for (const m of withoutComments(readText(file)).matchAll(/var\((--color-[a-z0-9-]+)/g)) if (!known.has(m[1])) unknown.push(`${path.basename(file)}: ${m[1]}`);
  }
  assert.deepEqual(unknown, []);
});

test("the pieces are all there, and a tile's button is visible when focused", () => {
  const sels = new Set(selectors(readText(SOUND_CSS)));
  for (const s of [
    ".modal.sound-pack-picker-modal", ".sound-pack-grid", ".sound-pack-tile", ".sound-pack-tile.active", ".sound-pack-tile-name",
    ".sound-pack-preview-btn", ".sound-pack-preview-btn.success", ".sound-pack-preview-btn.error", ".sound-pack-preview-btn.neutral",
    ".sound-volume-row", ".sound-volume-value.is-muted", ".sound-volume-edit", ".sound-volume-reset:disabled",
    ".sound-pack-tile .sound-pack-tile-pick", ".sound-pack-tile .sound-pack-tile-pick:hover", ".sound-pack-tile .sound-pack-tile-pick:focus-visible",
  ]) assert.ok(sels.has(s), `${s} is missing`);
  assert.match(withoutComments(readText(SOUND_CSS)), /\.sound-pack-tile \.sound-pack-tile-pick:focus-visible \{\s*outline: 2px solid var\(--color-text\)/);
});

test("the tile's name lets clicks through to the tile's button", () => {
  assert.match(withoutComments(readText(SOUND_CSS)), /\.sound-pack-tile-name \{[^}]*pointer-events: none/);
});

test("every sound layer belongs to a theme RBLibrary has, and styles only picker chrome", () => {
  const themes = new Set(listThemes());
  const strays = [];
  assert.ok(layerIds().length > 0, "no sound layers found");
  for (const id of layerIds()) {
    assert.ok(themes.has(id), `sound/themes/${id}.css has no theme`);
    for (const s of selectors(readText(layerFile(id)))) if (!SOUND_SELECTOR.test(s)) strays.push(`${id}: ${s}`);
    for (const m of withoutComments(readText(layerFile(id))).matchAll(/var\((--[a-z0-9-]+)/g)) {
      if (!m[1].startsWith("--color-") && m[1] !== "--hover-transition") strays.push(`${id}: ${m[1]}`);
    }
  }
  assert.deepEqual(strays, []);
});

test("sound files of text are plain UTF-8 with no byte order mark", () => {
  for (const file of [SOUND_CSS, ...layerIds().map(layerFile), path.join(ROOT, "ATTRIBUTION.md"), path.join(ROOT, "src/sound-manifest.ts")]) {
    const bytes = fs.readFileSync(file);
    assert.ok(!(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf), `${path.basename(file)} starts with a BOM`);
  }
});

const TEMP_PREFIX = "rblibrary-sound-test-";

test("a theme's sound layer is served after its menu layer and before the app's", () => {
  const id = "nostalgia";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), TEMP_PREFIX));
  try {
    fs.writeFileSync(path.join(dir, `${id}.css`), ".sound-pack-tile { color: red; }\n");
    const css = readTheme(id, { appThemesDir: dir });
    const menus = css.indexOf(fs.readFileSync(path.join(MENU_THEMES_DIR, `${id}.css`), "utf8"));
    const sound = css.indexOf(fs.readFileSync(layerFile(id), "utf8"));
    const app = css.indexOf(".sound-pack-tile { color: red; }");
    assert.ok(menus > 0, "the menu layer is missing");
    assert.ok(sound > menus, "the sound layer must come after the menus");
    assert.ok(app > sound, "the app's layer must come last, so the app wins");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    assert.ok(!fs.existsSync(dir), `could not delete ${dir}`);
  }
});

test("sound: false leaves every sound layer out, and a build includes them otherwise", () => {
  for (const id of layerIds()) {
    assert.ok(!readTheme(id, { sound: false }).includes(fs.readFileSync(layerFile(id), "utf8")), id);
    assert.ok(readTheme(id, { sound: false }).includes(fs.readFileSync(path.join(MENU_THEMES_DIR, `${id}.css`), "utf8")), `${id} lost its menu layer`);
  }
  const emitted = new Map();
  rblibraryThemes().generateBundle.call({ emitFile: (f) => emitted.set(f.fileName, f.source) });
  for (const id of layerIds()) assert.ok(emitted.get(`themes/${id}.css`).includes(fs.readFileSync(layerFile(id), "utf8")), id);
});

test("the sound tests leave no temporary folders behind", () => {
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith(TEMP_PREFIX)), []);
});
