/* =============================================================================
   WINDOW SIZE MEMORY
   -----------------------------------------------------------------------------
   src/window-size.ts against a stand-in window that records what is asked of
   it, and a "file" held in memory. Carried over from Swiss RB Knife's and
   Apollo Switchboard's checks.

   The bugs these guard:
   - A size below the floor was saved and handed straight back: a data folder
     held 787x392.5, a dev one 144x17.5, a window the size of its own title bar.
   - Full screen (SRBK's immersive mode) saved the monitor's size as the size
     to open at, forever after.
   - A minimized window's tiny size was saved (now skipped for every app).
   - Un-maximizing landed on the wrong size, because the saved size was not set
     before maximizing.
   - Apollo Switchboard: a layout change that freed space never reached a
     window opened once, because the old fit was restored as if chosen.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./_fake-dom.mjs";

const page = installFakeDom();
const { createWindowSizeMemory, usableWindowSize, parseSavedWindow, DEFAULT_WINDOW_SAVE_DEBOUNCE_MS } = await import("../src/window-size.ts");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A window that records every call. `inner` is in physical pixels. */
function fakeWindow({ inner = { width: 1500, height: 900 }, factor = 1.5, maximized = false, minimized = false, fullscreen = false } = {}) {
  const w = { inner, factor, maximized, minimized, fullscreen, calls: [], resized: null };
  w.innerSize = async () => w.inner;
  w.scaleFactor = async () => w.factor;
  w.isMaximized = async () => w.maximized;
  w.isMinimized = async () => w.minimized;
  w.isFullscreen = async () => w.fullscreen;
  w.setSize = async (s) => w.calls.push(["setSize", s.width, s.height]);
  w.setMinSize = async (s) => w.calls.push(["setMinSize", s.width, s.height]);
  w.maximize = async () => w.calls.push(["maximize"]);
  w.onResized = async (fn) => {
    w.resized = fn;
    return () => {};
  };
  return w;
}

function memory(win, file, extra = {}) {
  return createWindowSizeMemory({
    window: win,
    logicalSize: (width, height) => ({ width, height }),
    load: async () => {
      if (file.text === undefined) throw new Error("no saved size");
      return file.text;
    },
    save: async (data) => {
      file.saves = (file.saves ?? 0) + 1;
      file.text = data;
    },
    minWidth: 800,
    minHeight: 400,
    ...extra,
  });
}

test("a saved size is used only if it is a real one, and raised to the floor", () => {
  const floor = { width: 800, height: 400 };
  assert.deepEqual(usableWindowSize(1000, 600, floor), { width: 1000, height: 600 });
  assert.deepEqual(usableWindowSize(144, 17.5, floor), floor, "a window the size of its title bar came back");
  assert.deepEqual(usableWindowSize(787, 392.5, floor), floor);
  for (const [w, h] of [[0, 600], [1000, -1], [NaN, 600], [Infinity, 600], ["1000", 600], [null, null]]) {
    assert.equal(usableWindowSize(w, h, floor), null, `${w}x${h} was taken as a size`);
  }
});

test("it opens at the saved size", async () => {
  const win = fakeWindow();
  await memory(win, { text: '{"width":1000,"height":600,"maximized":false}' }).restore();
  assert.deepEqual(win.calls, [["setSize", 1000, 600]]);
});

test("a maximized window gets its restore size first, then is maximized", async () => {
  const win = fakeWindow();
  await memory(win, { text: '{"maximized":true,"width":1000,"height":600}' }).restore();
  assert.deepEqual(win.calls, [["setSize", 1000, 600], ["maximize"]], "un-maximizing would land on the wrong size");
});

test("a bad file gets fixed by opening once, and a missing or broken one changes nothing", async () => {
  const file = { text: '{"width":144,"height":17.5,"maximized":false}' };
  const win = fakeWindow();
  await memory(win, file).restore();
  assert.deepEqual(win.calls, [["setSize", 800, 400]]);
  for (const text of [undefined, "not json", "null", "[]", '{"width":"big"}']) {
    const w = fakeWindow();
    await memory(w, { text }).restore();
    assert.deepEqual(w.calls, [], `${text} moved the window`);
  }
});

test("it saves logical pixels, so a size opens the same on another display scale", async () => {
  const file = {};
  await memory(fakeWindow({ inner: { width: 1500, height: 900 }, factor: 1.5 }), file).saveNow();
  assert.deepEqual(JSON.parse(file.text), { width: 1000, height: 600, maximized: false });
});

test("maximized is saved with the last size it had before", async () => {
  const file = {};
  const win = fakeWindow();
  const mem = memory(win, file);
  await mem.saveNow();
  win.maximized = true;
  win.inner = { width: 3840, height: 2100 };
  await mem.saveNow();
  assert.deepEqual(JSON.parse(file.text), { maximized: true, width: 1000, height: 600 });
});

test("nothing is saved while minimized, full screen, or when the app says not to", async () => {
  let immersive = false;
  for (const state of [{ minimized: true }, { fullscreen: true }]) {
    const file = {};
    await memory(fakeWindow({ ...state, inner: { width: 3, height: 3 } }), file).saveNow();
    assert.equal(file.saves, undefined, `saved while ${Object.keys(state)[0]}`);
  }
  const file = {};
  const mem = memory(fakeWindow(), file, { skipSave: () => immersive });
  immersive = true;
  await mem.saveNow();
  assert.equal(file.saves, undefined, "saved during the app's own full screen");
  immersive = false;
  await mem.saveNow();
  assert.equal(file.saves, 1);
});

test("a size below the floor is saved as the floor, and a degenerate one not at all", async () => {
  const file = {};
  await memory(fakeWindow({ inner: { width: 216, height: 26 }, factor: 1.5 }), file).saveNow();
  assert.deepEqual(JSON.parse(file.text), { width: 800, height: 400, maximized: false });
  const none = {};
  await memory(fakeWindow({ inner: { width: 0, height: 0 } }), none).saveNow();
  assert.equal(none.saves, undefined);
});

test("a burst of resizes is one save, a moment after the last", async () => {
  const file = {};
  const win = fakeWindow();
  memory(win, file, { debounceMs: 20 }).watch();
  await Promise.resolve();
  for (let i = 0; i < 5; i++) win.resized();
  await wait(60);
  assert.equal(file.saves, 1);
  assert.equal(DEFAULT_WINDOW_SAVE_DEBOUNCE_MS, 300);
});

test("a failed save or a window call that throws never escapes", async () => {
  const win = fakeWindow();
  win.innerSize = async () => {
    throw new Error("gone");
  };
  await memory(win, {}).saveNow();
  const broken = memory(fakeWindow(), {}, { save: async () => { throw new Error("disk full"); } });
  await broken.saveNow();
});

/* ── Measured height (Apollo Switchboard) ── */

function fitted(win, file, height) {
  const p = { height };
  const mem = memory(win, file, { minWidth: 340, minHeight: 200, fitHeight: () => p.height });
  return { mem, p };
}

/** restore() waits two frames for the page to lay out at the minimum width. */
async function restoring(mem) {
  const done = mem.restore();
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
    page.flushFrames();
  }
  await done;
}

test("only a height the user chose is kept; one that was the old fit follows the new", () => {
  const floor = { width: 340, height: 300 };
  assert.deepEqual(parseSavedWindow('{"width":400,"height":500,"fitHeight":320}', floor, true).size, { width: 400, height: 500 });
  assert.deepEqual(parseSavedWindow('{"width":400,"height":320,"fitHeight":320}', floor, true).size, { width: 400, height: 300 }, "the old fit was kept as if chosen");
  assert.deepEqual(parseSavedWindow('{"width":400,"height":500}', floor, true).size, { width: 400, height: 300 }, "a file from before fitHeight kept its fit");
  // Without the option, a height is a height.
  assert.deepEqual(parseSavedWindow('{"width":400,"height":500}', floor).size, { width: 400, height: 500 });
});

test("the fit is measured at the minimum width and becomes the floor and the default", async () => {
  const win = fakeWindow();
  const { mem } = fitted(win, {}, 310);
  await restoring(mem);
  assert.deepEqual(win.calls, [["setSize", 340, 200], ["setMinSize", 340, 310], ["setSize", 340, 310]]);
  assert.deepEqual(mem.floor, { width: 340, height: 310 });
});

test("with a measured height, the save records the fit it was saved against", async () => {
  const file = {};
  const win = fakeWindow({ inner: { width: 400, height: 500 }, factor: 1 });
  const { mem } = fitted(win, file, 310);
  await restoring(mem);
  await mem.saveNow();
  assert.deepEqual(JSON.parse(file.text), { width: 400, height: 500, maximized: false, fitHeight: 310 });
});

test("keepFitting grows the window with its content, and shrinks it only while at the fit", async () => {
  const observers = [];
  globalThis.ResizeObserver = class {
    constructor(fn) {
      this.fn = fn;
      observers.push(this);
    }
    observe() {}
  };
  try {
    const win = fakeWindow({ factor: 1 });
    const { mem, p } = fitted(win, {}, 300);
    await restoring(mem);
    mem.keepFitting(page.body);
    const change = async (height, innerHeight) => {
      p.height = height;
      page.window.innerHeight = innerHeight;
      page.window.innerWidth = 360;
      win.calls.length = 0;
      observers[0].fn();
      page.flushFrames();
      await wait(5);
    };
    // At the fit: a notice appears, the window grows with it.
    await change(340, 300);
    assert.deepEqual(win.calls, [["setMinSize", 340, 340], ["setSize", 360, 340]]);
    // Still at the fit: the notice goes, the window follows it back.
    await change(300, 340);
    assert.deepEqual(win.calls, [["setMinSize", 340, 300], ["setSize", 360, 300]]);
    // Made taller by the user: only the floor moves.
    await change(320, 600);
    assert.deepEqual(win.calls, [["setMinSize", 340, 320]], "the user's chosen height was shrunk");
  } finally {
    delete globalThis.ResizeObserver;
  }
});

test("keepFitting does nothing without a measured height", () => {
  memory(fakeWindow(), {}).keepFitting(page.body); // would throw: no ResizeObserver here
});
