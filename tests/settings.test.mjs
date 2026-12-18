/* =============================================================================
   SETTINGS FILE
   -----------------------------------------------------------------------------
   src/settings.ts against a stand-in back end: a "file" held in memory, with
   read and merge behaving the way RBLibrary's Rust half does (absent reads as
   "{}", a merge keeps the keys it was not given).

   What these guard, carried over from Swiss RB Knife:
   - stored values are merged over the defaults, then checked by the app;
   - a file that can't be read gives the defaults and says so;
   - saves are merges, and a failed one says why.
   And the gap closed in the move: after a load that failed, nothing is saved
   for the rest of the session, so the defaults can't land on the real file.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";

const {
  createSettingsFile,
  loadFailedMessage,
  savesOffMessage,
  SETTINGS_LOAD_FAILED_MS,
  SETTINGS_SAVE_FAILED_MS,
} = await import("../src/settings.ts");

const DEFAULTS = { theme: "dark", fontScale: 0, sounds: true };

/** A back end with one file in it. `text` is the file (undefined: none). */
function backEnd(text) {
  const disk = { text, readFails: null, mergeFails: null, merges: 0 };
  disk.read = async () => {
    if (disk.readFails) throw new Error(disk.readFails);
    return disk.text ?? "{}";
  };
  disk.merge = async (patch) => {
    if (disk.mergeFails) throw new Error(disk.mergeFails);
    disk.merges++;
    disk.text = JSON.stringify({ ...JSON.parse(disk.text ?? "{}"), ...JSON.parse(patch) });
  };
  return disk;
}

function store(disk, extra = {}) {
  const told = [];
  const logged = [];
  const file = createSettingsFile({
    name: "app/settings.json",
    read: disk.read,
    merge: disk.merge,
    defaults: () => ({ ...DEFAULTS }),
    normalize: (merged) => ({
      theme: typeof merged.theme === "string" ? merged.theme : DEFAULTS.theme,
      fontScale: Number.isFinite(merged.fontScale) ? merged.fontScale : DEFAULTS.fontScale,
      sounds: typeof merged.sounds === "boolean" ? merged.sounds : DEFAULTS.sounds,
    }),
    log: (what, err) => logged.push([what, String(err)]),
    tell: (message, kind, ms) => told.push({ message, kind, ms }),
    ...extra,
  });
  return { file, told, logged };
}

test("no file yet loads the defaults, quietly, and saving works", async () => {
  const disk = backEnd(undefined);
  const { file, told } = store(disk);
  assert.deepEqual(await file.load(), DEFAULTS);
  assert.equal(file.canSave, true);
  assert.deepEqual(told, []);
  assert.equal(await file.save({ ...DEFAULTS, theme: "light" }), true);
  assert.equal(JSON.parse(disk.text).theme, "light");
});

test("stored values win over defaults, and a bad one falls back", async () => {
  const disk = backEnd(JSON.stringify({ theme: "ocean", fontScale: "huge" }));
  const { file } = store(disk);
  assert.deepEqual(await file.load(), { theme: "ocean", fontScale: 0, sounds: true });
});

test("a file holding something other than an object reads as empty", async () => {
  for (const text of ["null", "[1,2]", "7"]) {
    const { file, told } = store(backEnd(text));
    assert.deepEqual(await file.load(), DEFAULTS, text);
    assert.equal(file.canSave, true, text);
    assert.deepEqual(told, [], text);
  }
});

test("saving keeps keys the app does not know", async () => {
  const disk = backEnd(JSON.stringify({ theme: "dark", legacyKey: 5 }));
  const { file } = store(disk);
  const loaded = await file.load();
  await file.save({ ...loaded, fontScale: 2 });
  assert.deepEqual(JSON.parse(disk.text), { theme: "dark", legacyKey: 5, fontScale: 2, sounds: true });
});

test("a file that won't parse gives the defaults and says so, naming the file", async () => {
  const disk = backEnd("{ not json");
  const { file, told, logged } = store(disk);
  assert.deepEqual(await file.load(), DEFAULTS);
  assert.deepEqual(told, [{ message: loadFailedMessage("app/settings.json"), kind: "error", ms: SETTINGS_LOAD_FAILED_MS }]);
  assert.match(told[0].message, /^app\/settings\.json could not be read, so this session is running on defaults\. Nothing has been written over it\.$/);
  assert.equal(logged.length, 1);
});

test("after a failed load nothing is saved, and the user is told once", async () => {
  // The gap: a file locked for a moment at startup reads as an error, and the
  // first preference changed used to merge every default over it.
  const disk = backEnd(JSON.stringify({ theme: "ocean", fontScale: 3 }));
  disk.readFails = "Could not read app/settings.json: The process cannot access the file";
  const { file, told } = store(disk);
  await file.load();
  assert.equal(file.canSave, false);
  disk.readFails = null; // the lock has gone

  assert.equal(await file.save({ ...DEFAULTS, sounds: false }), false);
  assert.equal(await file.save({ ...DEFAULTS, sounds: true }), false);
  assert.equal(disk.merges, 0, "a default reached the file");
  assert.deepEqual(JSON.parse(disk.text), { theme: "ocean", fontScale: 3 });
  assert.equal(told.length, 2, "load toast, then one saves-off toast, not one per change");
  assert.deepEqual(told[1], { message: savesOffMessage("app/settings.json"), kind: "error", ms: SETTINGS_SAVE_FAILED_MS });
});

test("a check that throws counts as a failed load, so it can't save defaults", async () => {
  const disk = backEnd(JSON.stringify({ theme: "ocean" }));
  const { file, told } = store(disk, { normalize: () => { throw new Error("bug"); } });
  assert.deepEqual(await file.load(), DEFAULTS);
  assert.equal(file.canSave, false);
  assert.equal(told.length, 1);
});

test("loading again after the file is readable turns saving back on", async () => {
  const disk = backEnd(JSON.stringify({ theme: "ocean" }));
  disk.readFails = "locked";
  const { file } = store(disk);
  await file.load();
  assert.equal(file.canSave, false);
  disk.readFails = null;
  assert.equal((await file.load()).theme, "ocean");
  assert.equal(file.canSave, true);
});

test("a save the back end refuses says why", async () => {
  const disk = backEnd("{}");
  const { file, told } = store(disk);
  await file.load();
  disk.mergeFails = "app/settings.json is on disk but could not be read as JSON (x), so nothing was written over it. Repair or move that file.";
  assert.equal(await file.save(DEFAULTS), false);
  assert.equal(told.length, 1);
  assert.equal(told[0].kind, "error");
  assert.equal(told[0].ms, SETTINGS_SAVE_FAILED_MS);
  assert.match(told[0].message, /^Failed to save settings: Error: app\/settings\.json is on disk but could not be read as JSON/);
  // Unlike a failed load, one refused save doesn't stop the next.
  disk.mergeFails = null;
  assert.equal(await file.save(DEFAULTS), true);
});

test("the defaults are a fresh copy each time", async () => {
  const { file } = store(backEnd(undefined));
  const a = await file.load();
  a.theme = "changed";
  assert.equal((await file.load()).theme, "dark");
});

test("the messages are plain sentences: no em dashes, no double spaces", () => {
  for (const message of [loadFailedMessage("app/settings.json"), savesOffMessage("app/settings.json")]) {
    assert.ok(!message.includes("\u2014"), message);
    assert.ok(!message.includes("  "), message);
  }
});
