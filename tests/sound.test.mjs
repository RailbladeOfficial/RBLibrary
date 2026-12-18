/* =============================================================================
   SOUND: the cues, the ids tools store, the priority gate and the dB scale
   -----------------------------------------------------------------------------
   src/sound.ts run for real against the stand-in page, with a stand-in
   <audio> that records what it was asked to play instead of playing it.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, el } from "./_fake-dom.mjs";

const page = installFakeDom();

/** Every play() asked for, oldest first: { src, volume }. */
const played = [];
class FakeAudio {
  constructor(src) {
    this.src = src;
    this.volume = 1;
    this.currentTime = 0;
    this.paused = true;
    this.listeners = {};
  }
  addEventListener(type, fn) {
    (this.listeners[type] ??= []).push(fn);
  }
  /** Fires one of its events, as the page would. */
  fire(type) {
    (this.listeners[type] ?? []).forEach((fn) => fn());
  }
  play() {
    FakeAudio.last = this;
    this.paused = false;
    played.push({ src: this.src, volume: this.volume });
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
}
globalThis.Audio = FakeAudio;

/** A Web Audio stand-in: records gain nodes, starts in the state given. */
const ctxLog = { created: 0, wired: 0, state: "running" };
class FakeAudioContext {
  constructor() {
    ctxLog.created++;
    this.destination = {};
  }
  get state() {
    return ctxLog.state;
  }
  resume() {
    return Promise.resolve();
  }
  createGain() {
    return { gain: { value: 1 }, connect() {} };
  }
  createMediaElementSource() {
    ctxLog.wired++;
    return { connect() {} };
  }
}
globalThis.AudioContext = FakeAudioContext;

const sound = await import("../src/sound.ts");
const {
  SOUND_PACKS,
  BUTTON_SOUNDS,
  MODAL_SOUNDS,
  CUE_COLLISION_MS,
  CUE_VOLUME_MUTED_DB,
  setupSound,
  soundSettings,
  resolveSoundUrl,
  getSoundOptions,
  soundNamespaces,
  loadSoundPack,
  applySoundSettings,
  soundPackName,
  cueSoundName,
  playButtonCue,
  playModalCue,
  playToastCue,
  playCue,
  playSoundUrl,
  previewSound,
  installButtonCue,
  clampCueVolumeDb,
  cueVolumeLabel,
  dbToGain,
  isSoundPack,
  currentSoundPackId,
} = sound;

const TIMER = [{ id: "timer-chime", name: "Chime", url: "/sounds/timer-sounds/timer-chime.wav" }];
let settings;
let saves = 0;
function freshSettings() {
  settings = { soundPack: "default", toastVolumeDb: 0, buttonSoundId: "", buttonVolumeDb: 0, modalSoundId: "", modalVolumeDb: 0 };
}

/** Waits for the gate's end-of-task queue, and past its collision window. */
const tick = () => new Promise((r) => setTimeout(r, 0));
const pastWindow = () => new Promise((r) => setTimeout(r, CUE_COLLISION_MS + 20));

test("before setupSound(), the settings are the defaults and nothing is saved", () => {
  assert.deepEqual(soundSettings(), { soundPack: "default", toastVolumeDb: 0, buttonSoundId: "", buttonVolumeDb: 0, modalSoundId: "", modalVolumeDb: 0 });
  sound.saveSoundSettings();
  assert.equal(saves, 0);
});

test("an extra source can't take a name a pack or a cue list already has", () => {
  for (const namespace of ["button", "modal", "machine", "alternate"]) {
    assert.throws(() => setupSound({ settings: () => settings, save() {}, extraSources: [{ namespace, label: "x", list: [] }] }), /already taken/, namespace);
  }
});

test("setup", () => {
  freshSettings();
  setupSound({ settings: () => settings, save: () => saves++, extraSources: [{ namespace: "timer", label: "Timer Sounds", list: TIMER, first: true }] });
  assert.deepEqual(soundNamespaces(), ["button", "modal", "timer"]);
  sound.saveSoundSettings();
  assert.equal(saves, 1);
});

test.beforeEach(() => {
  freshSettings();
  played.length = 0;
});

/* ===== The ids tools store ================================================ */

test("every stored id form resolves to the file it names", () => {
  const machine = SOUND_PACKS.find((p) => p.id === "machine");
  const def = SOUND_PACKS.find((p) => p.id === "default");
  assert.equal(resolveSoundUrl(""), def.success, "empty is the current pack's success");
  assert.equal(resolveSoundUrl(":error"), def.error);
  settings.soundPack = "machine";
  assert.equal(resolveSoundUrl(":success"), machine.success, "the current pack is read when played");
  assert.equal(resolveSoundUrl("machine"), machine.success, "no kind means success");
  assert.equal(resolveSoundUrl("machine:error"), machine.error);
  assert.equal(resolveSoundUrl("alternate:error"), machine.error, "a renamed pack still plays");
  assert.equal(resolveSoundUrl("button:button-pop"), BUTTON_SOUNDS.find((s) => s.id === "button-pop").url);
  assert.equal(resolveSoundUrl(`modal:${MODAL_SOUNDS[0].id}`), MODAL_SOUNDS[0].url);
  assert.equal(resolveSoundUrl("timer:timer-chime"), TIMER[0].url, "the app's own source");
});

test("an id naming something gone is silent, not an error", () => {
  for (const id of ["no-such-pack", "no-such-pack:error", "button:gone", "modal:", "timer:gone"]) assert.equal(resolveSoundUrl(id), null, id);
});

test("renames are followed, and only real packs count", () => {
  assert.equal(currentSoundPackId("alternate"), "machine");
  assert.equal(currentSoundPackId("sleek"), "sleek");
  assert.ok(isSoundPack("alternate") && isSoundPack("cake"));
  assert.ok(!isSoundPack("nope") && !isSoundPack(3));
});

test("tools are offered every group, the app's 'first' source leading, none empty", () => {
  const groups = getSoundOptions();
  assert.deepEqual(groups.map((g) => g.label), ["Timer Sounds", "Current App Sound Pack", "Notification Packs", "Button Sounds", "Modal Sounds"]);
  assert.deepEqual(groups[0].options, [{ id: "timer:timer-chime", name: "Chime" }]);
  assert.deepEqual(groups[1].options.map((o) => o.id), [":success", ":error"]);
  assert.equal(groups[2].options.length, SOUND_PACKS.length * 2);
  assert.deepEqual(groups[2].options[0], { id: "default:success", name: "Default: Success" });
  // Every id offered resolves to a sound.
  for (const g of groups) for (const o of g.options) assert.ok(resolveSoundUrl(o.id), o.id);
});

test("playSoundUrl resolves once the sound has ended, or failed", async () => {
  let done = false;
  const p = playSoundUrl("/x.wav").then(() => (done = true));
  await tick();
  assert.deepEqual(played, [{ src: "/x.wav", volume: 1 }]);
  assert.equal(done, false, "resolved before the sound ended");
  FakeAudio.last.fire("ended");
  await p;
  assert.equal(done, true);
  const failed = playSoundUrl("/missing.wav");
  FakeAudio.last.fire("error");
  await failed;
});

/* ===== Packs and badges =================================================== */

test("loading a pack points the toast cues at it; an unknown one falls back to the first", async () => {
  loadSoundPack("machine");
  playToastCue("error");
  await tick();
  assert.equal(played.at(-1).src, SOUND_PACKS.find((p) => p.id === "machine").error);
  loadSoundPack("gone");
  playToastCue("success");
  await tick();
  assert.equal(played.at(-1).src, SOUND_PACKS[0].success);
  await pastWindow();
});

test("the badges name the pack and the cues, or say a file is unavailable", () => {
  settings.soundPack = "saxy-time";
  assert.equal(soundPackName(), "Saxy Time");
  assert.equal(cueSoundName("button"), "None");
  settings.buttonSoundId = "button-pop";
  assert.equal(cueSoundName("button"), "Pop");
  settings.modalSoundId = "modal-gone";
  assert.equal(cueSoundName("modal"), "Unavailable");
  assert.equal(settings.modalSoundId, "modal-gone", "a missing file never rewrites the setting");
});

/* ===== The priority gate ================================================== */

async function cues(fn) {
  await pastWindow();
  played.length = 0;
  fn();
  await tick();
  await tick();
  return played.map((p) => p.src);
}

test("a click that also flashes a toast is heard as the toast only", async () => {
  settings.buttonSoundId = "button-pop";
  settings.modalSoundId = MODAL_SOUNDS[0].id;
  applySoundSettings();
  const heard = await cues(() => {
    playButtonCue();
    playToastCue("success");
  });
  assert.deepEqual(heard, [SOUND_PACKS[0].success]);
});

test("a click that opens a modal is heard as the modal", async () => {
  settings.buttonSoundId = "button-pop";
  settings.modalSoundId = MODAL_SOUNDS[0].id;
  applySoundSettings();
  assert.deepEqual(
    await cues(() => {
      playButtonCue();
      playModalCue();
    }),
    [MODAL_SOUNDS[0].url],
  );
});

test("a modal opening just after a toast is dropped; a second toast is not", async () => {
  settings.modalSoundId = MODAL_SOUNDS[0].id;
  applySoundSettings();
  await pastWindow();
  played.length = 0;
  playToastCue("success");
  await tick();
  playModalCue();
  await tick();
  playToastCue("error");
  await tick();
  assert.deepEqual(played.map((p) => p.src), [SOUND_PACKS[0].success, SOUND_PACKS[0].error]);
});

test("a cue well after the last one plays", async () => {
  settings.buttonSoundId = "button-pop";
  applySoundSettings();
  await pastWindow();
  played.length = 0;
  playToastCue("success");
  await tick();
  await pastWindow();
  playButtonCue();
  await tick();
  assert.equal(played.length, 2);
});

test("a cue set to None takes nobody's place", async () => {
  applySoundSettings(); // both None
  assert.deepEqual(
    await cues(() => {
      playModalCue();
      playButtonCue();
    }),
    [],
  );
});

/* ===== The button cue's click listener ==================================== */

test("presses play the button cue, except inside the pickers and the app's exclusions", async () => {
  settings.buttonSoundId = "button-pop";
  applySoundSettings();
  installButtonCue({ include: "button, .card", exclude: ["#test-btn"] });
  const plain = el("button");
  const card = el("div", { class: "card" }, el("span"));
  const grid = el("div", { id: "buttonSoundPickerGrid" }, el("button"));
  const volume = el("div", { class: "sound-volume-row" }, el("button"));
  const test_ = el("button", { id: "test-btn" });
  const other = el("p");
  page.body.append(plain, card, grid, volume, test_, other);
  const pressed = async (target) => (await cues(() => target.click())).length;
  assert.equal(await pressed(plain), 1);
  assert.equal(await pressed(card.children[0]), 1, "the nearest match is the press");
  assert.equal(await pressed(grid.children[0]), 0, "a picker's tile plays its own sound");
  assert.equal(await pressed(volume.children[0]), 0, "a volume row plays its own sound");
  assert.equal(await pressed(test_), 0, "the app's exclusion");
  assert.equal(await pressed(other), 0, "not a press");
});

/* ===== The decibel scale ================================================== */

test("levels are held in range and read in words", () => {
  assert.equal(clampCueVolumeDb(99), 5);
  assert.equal(clampCueVolumeDb(-99), CUE_VOLUME_MUTED_DB);
  assert.equal(clampCueVolumeDb(2.4), 2);
  assert.equal(clampCueVolumeDb(NaN), 0);
  assert.equal(cueVolumeLabel(CUE_VOLUME_MUTED_DB), "Muted");
  assert.equal(cueVolumeLabel(0), "Default");
  assert.equal(cueVolumeLabel(3), "+3 dB");
  assert.equal(cueVolumeLabel(-6), "-6 dB");
  assert.equal(dbToGain(0), 1);
  assert.equal(dbToGain(CUE_VOLUME_MUTED_DB), 0);
  assert.ok(Math.abs(dbToGain(-6) - 0.501) < 0.01);
});

test("quieter sets the element's volume; muted doesn't play at all", () => {
  const a = new FakeAudio("/q.wav");
  playCue(a, -6);
  assert.ok(Math.abs(played.at(-1).volume - 0.501) < 0.01);
  played.length = 0;
  playCue(new FakeAudio("/m.wav"), CUE_VOLUME_MUTED_DB);
  assert.deepEqual(played, []);
});

test("a boost wires the element once, and never into a suspended graph", () => {
  ctxLog.state = "suspended";
  const a = new FakeAudio("/b.wav");
  playCue(a, 3);
  assert.equal(ctxLog.wired, 0, "wiring into a suspended graph would mute the cue");
  assert.equal(played.at(-1).volume, 1, "it still plays at full volume");
  ctxLog.state = "running";
  playCue(a, 3);
  playCue(a, 4);
  assert.equal(ctxLog.wired, 1, "an element can only be wired once");
  playCue(a, 0);
  assert.equal(played.length, 4);
});

test("the notification level is the default for playCue", () => {
  settings.toastVolumeDb = -6;
  playCue(new FakeAudio("/t.wav"));
  assert.ok(played.at(-1).volume < 0.6);
});

/* ===== Previews =========================================================== */

test("one preview at a time: a new one stops the last; nothing to play plays nothing", () => {
  previewSound("/one.wav");
  previewSound("/two.wav");
  assert.deepEqual(played.map((p) => p.src), ["/one.wav", "/two.wav"]);
  previewSound(undefined);
  assert.equal(played.length, 2);
});
