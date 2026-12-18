/* =============================================================================
   THE SOUND PICKERS
   -----------------------------------------------------------------------------
   src/sound-pickers.ts run for real against the stand-in page: the windows
   it builds (with the ids Swiss RB Knife's markup had), what each control
   changes, and how it works from the keyboard and with a screen reader.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom } from "./_fake-dom.mjs";

const page = installFakeDom();

const played = [];
class FakeAudio {
  constructor(src) {
    this.src = src;
    this.volume = 1;
    this.currentTime = 0;
  }
  addEventListener() {}
  play() {
    played.push({ src: this.src, volume: this.volume });
    return Promise.resolve();
  }
  pause() {}
}
globalThis.Audio = FakeAudio;

const { setupSound, applySoundSettings, SOUND_PACKS, BUTTON_SOUNDS, MODAL_SOUNDS, CUE_VOLUME_MUTED_DB } = await import("../src/sound.ts");
const { setupToasts } = await import("../src/toast.ts");
const { createSoundPickers, SOUND_PICKER_STATUS_ID } = await import("../src/sound-pickers.ts");
const { ANNOUNCE_DELAY_MS } = await import("../src/a11y.ts");

let settings;
let saves = 0;
let changes = 0;
let backs = 0;
const toasts = [];
const fresh = () => ({ soundPack: "default", toastVolumeDb: 0, buttonSoundId: "", buttonVolumeDb: 0, modalSoundId: "", modalVolumeDb: 0 });
settings = fresh();

page.body.appendChild(Object.assign(document.createElement("div"), { id: "toastContainer" }));
setupToasts({ playCue: (kind) => toasts.push(kind) });
setupSound({ settings: () => settings, save: () => saves++ });
applySoundSettings();
const pickers = createSoundPickers({ onBack: () => backs++, backTitle: "Back to Settings", onChange: () => changes++ });

const $ = (id) => page.document.getElementById(id);
const tiles = (grid) => $(grid).children;
const tile = (grid, key) => tiles(grid).find((t) => t.getAttribute("data-sound-id") === key);
const pick = (t) => t.querySelector(".sound-pack-tile-pick");
const previews = (t) => t.querySelectorAll(".sound-pack-preview-btn");
const focused = () => page.document.activeElement;
const said = () => new Promise((r) => setTimeout(() => r($(SOUND_PICKER_STATUS_ID).textContent), ANNOUNCE_DELAY_MS + 20));

test.beforeEach(() => {
  settings = fresh();
  applySoundSettings();
  played.length = 0;
  toasts.length = 0;
  saves = 0;
  changes = 0;
  backs = 0;
  for (const p of [pickers.pack, pickers.button, pickers.modal]) p.close();
});

/* ===== The windows ======================================================== */

test("all three windows are built closed, with the ids the app's markup had", () => {
  for (const id of [
    "soundPackPickerBackdrop", "soundPackPickerBack", "soundPackPickerClose", "soundPackPickerGrid",
    "soundVolumeSlider", "soundVolumeValue", "soundVolumeReset",
    "buttonSoundPickerBackdrop", "buttonSoundPickerBack", "buttonSoundPickerClose", "buttonSoundPickerGrid", "buttonSoundPickerHint",
    "buttonVolumeSlider", "buttonVolumeValue", "buttonVolumeReset",
    "modalSoundPickerBackdrop", "modalSoundPickerBack", "modalSoundPickerClose", "modalSoundPickerGrid", "modalSoundPickerHint",
    "modalVolumeSlider", "modalVolumeValue", "modalVolumeReset",
  ]) assert.ok($(id), `#${id} is missing`);
  for (const [p, id] of [[pickers.pack, "soundPackPickerBackdrop"], [pickers.button, "buttonSoundPickerBackdrop"], [pickers.modal, "modalSoundPickerBackdrop"]]) {
    assert.match($(id).getAttribute("style"), /display:\s*none/, `${id} should start hidden`);
    assert.equal(p.modal.isOpen, false, `${id} should start closed`);
    assert.ok($(id).querySelector(".modal.sound-pack-picker-modal"), `${id} lost its width class`);
  }
});

test("each window is a dialog named by its title", () => {
  pickers.button.open();
  const dialog = $("buttonSoundPickerBackdrop").querySelector(".modal");
  assert.equal(dialog.getAttribute("role"), "dialog");
  const label = page.document.getElementById(dialog.getAttribute("aria-labelledby"));
  assert.equal(label?.textContent, "Choose Button Sound");
});

test("Back closes the window and hands back to the app; Close just closes", () => {
  pickers.pack.open();
  $("soundPackPickerBack").click();
  assert.equal(pickers.pack.modal.isOpen, false);
  assert.equal(backs, 1);
  pickers.modal.open();
  $("modalSoundPickerClose").click();
  assert.equal(pickers.modal.modal.isOpen, false);
  assert.equal(backs, 1);
});

/* ===== The pack picker ==================================================== */

test("one tile per pack, the current one lit and pressed", () => {
  settings.soundPack = "machine";
  pickers.pack.open();
  assert.deepEqual(tiles("soundPackPickerGrid").map((t) => t.getAttribute("data-sound-id")), SOUND_PACKS.map((p) => p.id));
  const machine = tile("soundPackPickerGrid", "machine");
  assert.ok(machine.classList.contains("active"));
  assert.equal(pick(machine).getAttribute("aria-pressed"), "true");
  assert.equal(pick(tile("soundPackPickerGrid", "default")).getAttribute("aria-pressed"), "false");
});

test("choosing a pack stores it, saves, plays its sound through a toast, and keeps focus", () => {
  pickers.pack.open();
  const sleek = tile("soundPackPickerGrid", "sleek");
  pick(sleek).focus();
  pick(sleek).click();
  assert.equal(settings.soundPack, "sleek");
  assert.equal(saves, 1);
  assert.equal(changes, 1);
  assert.deepEqual(toasts, ["success"], "the toast is the confirmation");
  const again = tile("soundPackPickerGrid", "sleek");
  assert.notEqual(again, sleek, "the grid was drawn again");
  assert.equal(focused(), pick(again), "focus is back on the chosen tile");
  assert.equal(pick(again).getAttribute("aria-pressed"), "true");
});

test("a pack's speaker buttons preview its sounds without choosing it", () => {
  pickers.pack.open();
  const [success, error] = previews(tile("soundPackPickerGrid", "cake"));
  assert.equal(success.getAttribute("aria-label"), "Preview Cake success sound");
  assert.equal(error.getAttribute("aria-label"), "Preview Cake error sound");
  assert.ok(success.classList.contains("success") && error.classList.contains("error"));
  error.click();
  assert.equal(played.at(-1).src, SOUND_PACKS.find((p) => p.id === "cake").error);
  assert.equal(settings.soundPack, "default", "previewing chooses nothing");
  assert.equal(saves, 0);
});

/* ===== The cue pickers ==================================================== */

test("a cue picker leads with None, then every file, and lights the current one", () => {
  settings.modalSoundId = MODAL_SOUNDS[1].id;
  pickers.modal.open();
  assert.deepEqual(tiles("modalSoundPickerGrid").map((t) => t.getAttribute("data-sound-id")), ["", ...MODAL_SOUNDS.map((s) => s.id)]);
  assert.ok(tile("modalSoundPickerGrid", MODAL_SOUNDS[1].id).classList.contains("active"));
  const none = tile("modalSoundPickerGrid", "");
  assert.equal(pick(none).getAttribute("aria-label"), "None");
  assert.equal(previews(none)[0].disabled, true, "None has nothing to preview");
});

test("choosing a cue stores it, plays it at its level, and says so", async () => {
  settings.buttonVolumeDb = -6;
  pickers.button.open();
  const pop = BUTTON_SOUNDS.find((s) => s.id === "button-pop");
  pick(tile("buttonSoundPickerGrid", "button-pop")).click();
  assert.equal(settings.buttonSoundId, "button-pop");
  assert.equal(saves, 1);
  assert.equal(changes, 1);
  assert.equal(played.at(-1).src, pop.url);
  assert.ok(played.at(-1).volume < 0.6, "played at the button level");
  assert.equal(await said(), "Button sound: Pop");
  pick(tile("buttonSoundPickerGrid", "")).click();
  assert.equal(settings.buttonSoundId, "");
  assert.equal(await said(), "Button sound: None");
});

test("an id whose file is gone lights nothing and is left alone", () => {
  settings.buttonSoundId = "button-gone";
  pickers.button.open();
  assert.ok(!tiles("buttonSoundPickerGrid").some((t) => t.classList.contains("active")));
  assert.equal(settings.buttonSoundId, "button-gone");
});

/* ===== Volume ============================================================= */

test("each slider is named for its cue and reads its level in words", () => {
  settings.toastVolumeDb = 3;
  settings.buttonVolumeDb = CUE_VOLUME_MUTED_DB;
  applySoundSettings();
  const toast = $("soundVolumeSlider");
  assert.equal(toast.getAttribute("aria-label"), "Notification Volume");
  assert.equal(toast.getAttribute("type"), "range");
  assert.equal(toast.getAttribute("min"), String(CUE_VOLUME_MUTED_DB));
  assert.equal(toast.getAttribute("max"), "5");
  assert.equal(toast.value, "3");
  assert.equal(toast.getAttribute("aria-valuetext"), "+3 dB");
  assert.equal($("soundVolumeValue").textContent, "+3 dB");
  assert.equal($("buttonVolumeSlider").getAttribute("aria-valuetext"), "Muted");
  assert.ok($("buttonVolumeValue").classList.contains("is-muted"));
  assert.equal($("modalVolumeSlider").getAttribute("aria-label"), "Modal Volume");
  assert.equal($("modalVolumeReset").disabled, true, "nothing to reset at the default");
});

test("dragging tracks the level and saves once, at the end, then plays it", () => {
  const slider = $("buttonVolumeSlider");
  settings.buttonSoundId = "button-pop";
  applySoundSettings();
  for (const v of ["-1", "-2", "-3"]) {
    slider.value = v;
    slider.dispatch("input");
  }
  assert.equal(settings.buttonVolumeDb, -3);
  assert.equal(slider.getAttribute("aria-valuetext"), "-3 dB");
  assert.equal(saves, 0, "nothing saved mid-drag");
  slider.dispatch("change");
  assert.equal(saves, 1);
  assert.equal(played.at(-1).src, BUTTON_SOUNDS.find((s) => s.id === "button-pop").url);
});

test("Reset puts the level back to Default and leaves focus on the slider", () => {
  settings.modalVolumeDb = -10;
  applySoundSettings();
  const reset = $("modalVolumeReset");
  reset.focus();
  reset.click();
  assert.equal(settings.modalVolumeDb, 0);
  assert.equal($("modalVolumeValue").textContent, "Default");
  assert.equal(reset.disabled, true);
  assert.equal(focused(), $("modalVolumeSlider"), "focus would be lost on a disabled button");
});

test("double-clicking the read-out types a level: numbers, words, and nonsense", () => {
  const value = $("soundVolumeValue");
  const type = (text, key = "Enter") => {
    value.dispatch("dblclick");
    const input = value.querySelector("input");
    assert.ok(input, "no editor opened");
    assert.equal(input.getAttribute("aria-label"), "Notification volume in decibels");
    assert.equal(value.getAttribute("aria-hidden"), null, "the typing box would be hidden from screen readers");
    input.value = text;
    input.dispatch("keydown", { key });
  };
  type("+4 dB");
  assert.equal(settings.toastVolumeDb, 4);
  type("muted");
  assert.equal(settings.toastVolumeDb, CUE_VOLUME_MUTED_DB);
  type("default");
  assert.equal(settings.toastVolumeDb, 0);
  type("99");
  assert.equal(settings.toastVolumeDb, 5, "held in range");
  type("loud");
  assert.equal(settings.toastVolumeDb, 5, "nonsense changes nothing");
  assert.ok(page.document.querySelector(".toast.error"), "and says what to type");
  type("-3", "Escape");
  assert.equal(settings.toastVolumeDb, 5, "Escape cancels");
  assert.equal(value.textContent, "+5 dB");
  assert.equal(focused(), $("soundVolumeSlider"), "focus goes back to the slider");
});

test("applying settings repaints every picker's volume row", () => {
  settings.buttonVolumeDb = -12;
  applySoundSettings();
  assert.equal($("buttonVolumeValue").textContent, "-12 dB");
});

/* ===== Keyboard and screen readers ======================================== */

test("every tile and speaker button is a real, named button that Tab reaches", () => {
  pickers.button.open();
  for (const t of tiles("buttonSoundPickerGrid")) {
    const p = pick(t);
    assert.equal(p.tagName, "BUTTON");
    assert.equal(p.getAttribute("type"), "button");
    assert.ok(p.getAttribute("aria-label"), "a tile's button has no name");
    assert.ok(["true", "false"].includes(p.getAttribute("aria-pressed")));
    assert.equal(t.querySelector(".sound-pack-tile-name").getAttribute("aria-hidden"), "true", "the name would be read twice");
    for (const b of previews(t)) assert.ok(b.getAttribute("aria-label")?.startsWith("Preview") || b.getAttribute("aria-label") === "Nothing to preview");
  }
  assert.equal($("buttonSoundPickerGrid").getAttribute("role"), "group");
  assert.equal($("buttonSoundPickerGrid").getAttribute("aria-label"), "Button Sound");
});

test("the Back and Close arrows are named", () => {
  assert.equal($("buttonSoundPickerBack").getAttribute("aria-label"), "Back to Settings");
  assert.equal($("buttonSoundPickerClose").getAttribute("aria-label"), "Close");
});
