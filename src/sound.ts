/* =============================================================================
   SOUND: every cue an app plays
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife's sound/sound.ts and its SOUND_PACKS in RBLibrary
   0.7.0. Three kinds of cue, each with its own sound and its own volume:

     notifications   a success/error pair from the chosen pack, played by
                     flash() through setupToasts({ playCue: playToastCue }).
     button presses  one cue, played by installButtonCue()'s click listener.
     modal opens     one cue, which the app plays from its modal open hook.

   The packs are written by hand below. Button and modal cues are whatever
   files are in sound/files/button-sounds/ and sound/files/modal-sounds/,
   listed in the generated sound-manifest.ts. Both cues default to None.

   The app owns the settings: setupSound() is handed a function that returns
   them (the six fields of SoundSettings) and one that saves them. Nothing here
   stores anything itself. The pickers that change them are sound-pickers.ts.

   When two cues would sound at the same instant, the CUE PRIORITY GATE below
   decides which one is heard.

   The files are served by rblibrarySounds() (vite/sounds.mjs) at the same
   /sounds/... addresses they had in Swiss RB Knife, so stored ids and urls
   keep working. docs/sound.md has the whole picture.
============================================================================= */

import { BUTTON_SOUNDS, MODAL_SOUNDS, findSoundEffect, type SoundEffect } from "./sound-manifest.ts";

export { BUTTON_SOUNDS, MODAL_SOUNDS, findSoundEffect, type SoundEffect };

/* =============================================================================
   NOTIFICATION PACKS
============================================================================= */

/** A notification pack: a success and an error sound. Leave either out to
 *  mute that cue. */
export interface SoundPack {
  /** Stable key, stored in the app's settings. */
  id: string;
  /** The name on the pack's tile. */
  name: string;
  success?: string;
  error?: string;
}

const pack = (id: string, name: string): SoundPack => ({
  id,
  name,
  success: `/sounds/notification-sound-packs/${id}/${id}-success.wav`,
  error: `/sounds/notification-sound-packs/${id}/${id}-error.wav`,
});

/** Every notification pack, in the order the picker shows them. Add one by
 *  putting its folder in sound/files/notification-sound-packs/, adding it
 *  here, and crediting it in ATTRIBUTION.md (a test checks all three). */
export const SOUND_PACKS: SoundPack[] = [
  pack("default", "Default"),
  pack("machine", "Machine"),
  pack("subtle", "Subtle"),
  pack("saxy-time", "Saxy Time"),
  pack("futuristic-1", "Futuristic 1"),
  pack("futuristic-2", "Futuristic 2"),
  pack("ancient-forest", "Ancient Forest"),
  pack("chipped", "Chipped"),
  pack("intergalactic", "Intergalactic"),
  pack("minimal", "Minimal"),
  pack("sleek", "Sleek"),
  pack("cake", "Cake"),
  pack("sassy-cake", "Sassy Cake"),
];

/** The pack every app starts on. */
export const DEFAULT_SOUND_PACK = "default";

/* Packs that have been renamed, old id -> current id. A pack id is stored in
   settings, and inside a tool's alarm cue id too. Without this, renaming a
   folder would quietly reset someone's pack and leave their alarm silent.
   An entry earns its place if the old id ever shipped, and is never removed:
   settings naming it may come back from an old build or a restored backup. */
export const RENAMED_SOUND_PACKS: Record<string, string> = {
  // Renamed 2026-08-24. "alternate" shipped in Swiss RB Knife v0.3.3 to v0.6.0.
  alternate: "machine",
};

/** Maps a possibly-old pack id to the current one. Others pass through. */
export function currentSoundPackId(id: string): string {
  return RENAMED_SOUND_PACKS[id] ?? id;
}

/** True when the id (after renames) names a pack. */
export function isSoundPack(id: unknown): boolean {
  return typeof id === "string" && SOUND_PACKS.some((p) => p.id === currentSoundPackId(id));
}

/* =============================================================================
   SETUP
============================================================================= */

/** The settings the cues read. The app keeps them; these are the names Swiss
 *  RB Knife has always stored them under. */
export interface SoundSettings {
  /** A SOUND_PACKS id. */
  soundPack: string;
  /** Notification loudness, in dB from the level the app has always played
   *  at (0). See CUE PLAYBACK below. */
  toastVolumeDb: number;
  /** A BUTTON_SOUNDS id, or "" for None (the default). */
  buttonSoundId: string;
  buttonVolumeDb: number;
  /** A MODAL_SOUNDS id, or "" for None (the default). */
  modalSoundId: string;
  modalVolumeDb: number;
}

/** A folder of sounds the app ships itself, offered to tools beside
 *  RBLibrary's. Swiss RB Knife's timer-sounds/ is one. */
export interface ExtraSoundSource {
  /** The head word of its ids: "timer" makes "timer:<id>". It must not be a
   *  pack's id, "button" or "modal". */
  namespace: string;
  /** Its group's heading in getSoundOptions(). */
  label: string;
  list: SoundEffect[];
  /** Offer this group before RBLibrary's. Default false: after them. */
  first?: boolean;
}

export interface SoundSetup {
  /** The app's current settings. Read every time, never kept. */
  settings: () => SoundSettings;
  /** Saves the app's settings after a picker changes them. */
  save: () => void | Promise<void>;
  extraSources?: ExtraSoundSource[];
}

let setup: SoundSetup | null = null;

/** Hands RBLibrary the app's settings. Call once, before anything plays. */
export function setupSound(options: SoundSetup): void {
  const clash = (options.extraSources ?? []).map((s) => s.namespace).filter((n) => !isFreeNamespace(n));
  if (clash.length) throw new Error(`sound namespace already taken: ${clash.join(", ")}`);
  setup = options;
}

function isFreeNamespace(name: string): boolean {
  return !["button", "modal"].includes(name) && !SOUND_PACKS.some((p) => p.id === name) && !(name in RENAMED_SOUND_PACKS);
}

/** The app's settings, or the defaults before setupSound() has run. */
export function soundSettings(): SoundSettings {
  return setup?.settings() ?? { soundPack: DEFAULT_SOUND_PACK, toastVolumeDb: 0, buttonSoundId: "", buttonVolumeDb: 0, modalSoundId: "", modalVolumeDb: 0 };
}

/** Saves the app's settings. Nothing happens before setupSound(). */
export function saveSoundSettings(): void {
  void setup?.save();
}

/* =============================================================================
   SOUNDS FOR TOOLS
   -----------------------------------------------------------------------------
   A tool that needs its own alert (an alarm) picks from the sounds the app
   already ships. Its choice is stored as an id in one of these forms:

     ""  / ":success" / ":error"     the app's current pack, read when played
     "<packId>" / "<packId>:<kind>"  one pack; no kind means success
     "button:<id>" / "modal:<id>"    one of RBLibrary's cues
     "<namespace>:<id>"              one of the app's extra sources

   The namespaces are matched before the packs; setupSound() refuses an extra
   source whose namespace a pack already has.
============================================================================= */

/** The head words that name a cue list rather than a pack. */
export function soundNamespaces(): string[] {
  return ["button", "modal", ...(setup?.extraSources ?? []).map((s) => s.namespace)];
}

function namespaceList(head: string): SoundEffect[] | null {
  if (head === "button") return BUTTON_SOUNDS;
  if (head === "modal") return MODAL_SOUNDS;
  return setup?.extraSources?.find((s) => s.namespace === head)?.list ?? null;
}

/** One group of choices, for one <optgroup>. */
export interface SoundOptionGroup {
  label: string;
  options: { id: string; name: string }[];
}

/** Everything a tool can offer as an alert, grouped by where it comes from.
 *  Empty groups are left out. The app's own sources marked `first` lead;
 *  then the current pack (which follows the app's choice), every pack, the
 *  button and modal cues, and the app's other sources. */
export function getSoundOptions(): SoundOptionGroup[] {
  const fromList = (ns: string, list: SoundEffect[]) => list.map((s) => ({ id: `${ns}:${s.id}`, name: s.name }));
  const extra = (first: boolean): SoundOptionGroup[] =>
    (setup?.extraSources ?? []).filter((s) => !!s.first === first).map((s) => ({ label: s.label, options: fromList(s.namespace, s.list) }));
  return [
    ...extra(true),
    {
      label: "Current App Sound Pack",
      options: [
        { id: ":success", name: "Success" },
        { id: ":error", name: "Error" },
      ],
    },
    {
      label: "Notification Packs",
      options: SOUND_PACKS.flatMap((p) => [
        { id: `${p.id}:success`, name: `${p.name}: Success` },
        { id: `${p.id}:error`, name: `${p.name}: Error` },
      ]),
    },
    { label: "Button Sounds", options: fromList("button", BUTTON_SOUNDS) },
    { label: "Modal Sounds", options: fromList("modal", MODAL_SOUNDS) },
    ...extra(false),
  ].filter((group) => group.options.length > 0);
}

/** The url a stored sound id plays, or null when what it names is gone (a
 *  pack removed, a file taken out), so the caller stays silent. */
export function resolveSoundUrl(soundId: string): string | null {
  const sep = soundId.indexOf(":");
  const head = sep === -1 ? soundId : soundId.slice(0, sep);
  const tail = sep === -1 ? "" : soundId.slice(sep + 1);

  const list = namespaceList(head);
  if (list) return findSoundEffect(list, tail)?.url ?? null;

  const found = SOUND_PACKS.find((p) => p.id === currentSoundPackId(head || soundSettings().soundPack));
  if (!found) return null;
  return (tail === "error" ? found.error : found.success) ?? null;
}

/** Plays a sound once and resolves when it ends (or fails, quietly), so a
 *  caller can chain repeats without them overlapping. */
export function playSoundUrl(url: string): Promise<void> {
  return new Promise((resolve) => {
    const audio = new Audio(url);
    const done = (): void => resolve();
    audio.addEventListener("ended", done, { once: true });
    audio.addEventListener("error", done, { once: true });
    audio.play().catch(done);
  });
}

/* =============================================================================
   THE PLAYING CUES
   -----------------------------------------------------------------------------
   One reused <audio> element per cue rather than a new one per press: rapid
   clicks restart it instead of stacking voices, and the boost in playCue()
   can only wire an element once.
============================================================================= */

let successAudio: HTMLAudioElement | null = null;
let errorAudio: HTMLAudioElement | null = null;
let buttonAudio: HTMLAudioElement | null = null;
let modalAudio: HTMLAudioElement | null = null;

/** The notification cue elements, for a preview at the real level. */
export function toastCueAudio(kind: "success" | "error"): HTMLAudioElement | null {
  return kind === "error" ? errorAudio : successAudio;
}

/** Points the notification cues at a pack. An unknown id falls back to the
 *  first pack; a pack that leaves a sound out mutes that cue. */
export function loadSoundPack(id: string): void {
  const p = SOUND_PACKS.find((x) => x.id === currentSoundPackId(id)) ?? SOUND_PACKS[0];
  successAudio = p.success ? new Audio(p.success) : null;
  errorAudio = p.error ? new Audio(p.error) : null;
}

/** Points the button and modal cues at what the settings name. None, or an id
 *  whose file has gone, is no element at all, so a click costs nothing. */
export function loadUiCues(): void {
  const s = soundSettings();
  const button = findSoundEffect(BUTTON_SOUNDS, s.buttonSoundId);
  const modal = findSoundEffect(MODAL_SOUNDS, s.modalSoundId);
  buttonAudio = button ? new Audio(button.url) : null;
  modalAudio = modal ? new Audio(modal.url) : null;
}

const settingsListeners: (() => void)[] = [];

/** Runs `fn` whenever applySoundSettings() does. The pickers use it to
 *  repaint their volume rows. */
export function onSoundSettingsApplied(fn: () => void): void {
  settingsListeners.push(fn);
}

/** Brings every cue (and any picker on the page) in line with the current
 *  settings. The app calls it after loading, resetting or importing them. */
export function applySoundSettings(): void {
  loadSoundPack(soundSettings().soundPack);
  loadUiCues();
  settingsListeners.forEach((fn) => fn());
}

/** The current pack's name, for a badge. */
export function soundPackName(): string {
  const id = soundSettings().soundPack;
  return SOUND_PACKS.find((p) => p.id === currentSoundPackId(id))?.name ?? id;
}

/** The chosen button or modal sound's name, for a badge: "None", its name,
 *  or "Unavailable" for an id whose file isn't in this build. */
export function cueSoundName(kind: "button" | "modal"): string {
  const s = soundSettings();
  const id = kind === "button" ? s.buttonSoundId : s.modalSoundId;
  if (!id) return "None";
  return findSoundEffect(kind === "button" ? BUTTON_SOUNDS : MODAL_SOUNDS, id)?.name ?? "Unavailable";
}

/* =============================================================================
   CUE PRIORITY GATE
   -----------------------------------------------------------------------------
   Most buttons also do something with a cue of its own: open a modal, flash a
   toast, or both. Played as-is, two cues land on the same moment as mush.
   The rule: at most one cue per moment, and the most informative one wins.

     notification (3)  the outcome. Never dropped.
     modal        (2)  a surface opened.
     button       (1)  "your click registered". Gives way.

   1. Every cue waits for the end of the current task. A click handler runs
      in one task, so a modal open or a toast lands in the same queue as the
      click's cue, and the lower one is dropped before it is heard. One task
      is a few milliseconds, well under where a cue feels detached.
   2. For a short window after a cue plays, a STRICTLY lower one is dropped.
      That catches the reverse order (toast first, modal a tick later). Two
      toasts in a row still both play.

   A cue well after the one before it is not touched: a toast that lands
   300ms after a click (behind an await) reads as "click ... saved", two
   facts worth hearing. Previews skip the gate: hearing them is the point.
============================================================================= */

const CUE_RANK_BUTTON = 1;
const CUE_RANK_MODAL = 2;
const CUE_RANK_NOTIFICATION = 3;

/** How long after a cue a strictly lower one is "on top of" it. */
export const CUE_COLLISION_MS = 120;

let lastCueRank = 0;
let lastCueAt = -Infinity;
let queuedRank = 0;
let queuedTimer: ReturnType<typeof setTimeout> | null = null;

function requestCue(rank: number, play: () => void): void {
  const now = performance.now();
  if (now - lastCueAt < CUE_COLLISION_MS && lastCueRank > rank) return;
  if (queuedTimer !== null) {
    if (queuedRank > rank) return;
    clearTimeout(queuedTimer);
  }
  queuedRank = rank;
  queuedTimer = setTimeout(() => {
    queuedTimer = null;
    queuedRank = 0;
    lastCueRank = rank;
    lastCueAt = performance.now();
    play();
  }, 0);
}

/** Plays the button cue now, past the gate. For previews. */
export function playButtonCueNow(): void {
  if (buttonAudio) playCue(buttonAudio, soundSettings().buttonVolumeDb);
}

/** Plays the modal cue now, past the gate. For previews. */
export function playModalCueNow(): void {
  if (modalAudio) playCue(modalAudio, soundSettings().modalVolumeDb);
}

/** The button cue, through the gate. Nothing is queued when it's None, so a
 *  silent cue never takes the slot from a real one. */
export function playButtonCue(): void {
  if (!buttonAudio) return;
  requestCue(CUE_RANK_BUTTON, playButtonCueNow);
}

/** The modal-open cue, through the gate. The app calls it from its modal open
 *  hook (setGlobalModalOpenHook). */
export function playModalCue(): void {
  if (!modalAudio) return;
  requestCue(CUE_RANK_MODAL, playModalCueNow);
}

/** A toast's cue, through the gate. Give it to setupToasts() as playCue. */
export function playToastCue(kind: "success" | "error"): void {
  const audio = toastCueAudio(kind);
  if (!audio) return;
  requestCue(CUE_RANK_NOTIFICATION, () => playCue(audio));
}

/* =============================================================================
   THE BUTTON CUE'S CLICK LISTENER
============================================================================= */

/** Where a click never plays the button cue: RBLibrary's sound pickers, whose
 *  tiles and volume rows make a sound of their own. */
export const SOUND_PICKER_EXCLUDE = ["#soundPackPickerGrid", "#buttonSoundPickerGrid", "#modalSoundPickerGrid", ".sound-volume-row"];

export interface ButtonCueOptions {
  /** What counts as a press: a selector. The nearest match to the click wins. */
  include: string;
  /** Where presses are skipped, beside RBLibrary's pickers: anything that
   *  plays its own sound, like an alarm's Test button. */
  exclude?: string[];
}

/** Plays the button cue on every press. A disabled button never fires a
 *  click, so it needs no exclusion. Call once. */
export function installButtonCue({ include, exclude = [] }: ButtonCueOptions): void {
  const skip = [...SOUND_PICKER_EXCLUDE, ...exclude].join(", ");
  document.addEventListener(
    "click",
    (e) => {
      const pressed = (e.target as HTMLElement | null)?.closest?.(include);
      if (!pressed || pressed.closest(skip)) return;
      playButtonCue();
    },
    true,
  );
}

/* =============================================================================
   CUE PLAYBACK AND THE DECIBEL SCALE
   -----------------------------------------------------------------------------
   All three levels are a decibel offset from the level the app has always
   played at: 0 dB is that level and the default.

     quieter (<= 0 dB)  the element's volume, a 0..1 multiplier.
     louder  (>  0 dB)  volume is already at its 1.0 ceiling, so a boost goes
                        through a Web Audio GainNode.

   The Web Audio graph is built lazily, per element, and only for a boost, so
   people who never turn a cue up never depend on an AudioContext.
============================================================================= */

export const CUE_VOLUME_MAX_DB = 5;
export const CUE_VOLUME_MIN_DB = -25;
/** One step below the quietest level, standing for silence. */
export const CUE_VOLUME_MUTED_DB = CUE_VOLUME_MIN_DB - 1;

/** Holds a stored or typed value inside the range, mute notch included. */
export function clampCueVolumeDb(db: number): number {
  if (!Number.isFinite(db)) return 0;
  return Math.min(CUE_VOLUME_MAX_DB, Math.max(CUE_VOLUME_MUTED_DB, Math.round(db)));
}

/** How a level reads: "Muted", "Default" or "+3 dB". */
export function cueVolumeLabel(db: number): string {
  if (db <= CUE_VOLUME_MUTED_DB) return "Muted";
  if (db === 0) return "Default";
  return `${db > 0 ? "+" : ""}${db} dB`;
}

/** Linear gain for a decibel offset; the mute notch is a hard 0. */
export function dbToGain(db: number): number {
  if (db <= CUE_VOLUME_MUTED_DB) return 0;
  return Math.pow(10, db / 20);
}

let audioCtx: AudioContext | null = null;
/** Gain node per boosted element; createMediaElementSource() may only be
 *  called once per element. */
const boostNodes = new WeakMap<HTMLAudioElement, GainNode>();

function audioContext(): AudioContext | null {
  if (audioCtx) return audioCtx;
  try {
    audioCtx = new AudioContext();
  } catch {
    audioCtx = null;
  }
  return audioCtx;
}

/** Plays one cue element from the start at a level (default: the
 *  notification level). Never throws: a refused play() is swallowed, and a
 *  Web Audio failure leaves the element at full volume rather than silent. */
export function playCue(audio: HTMLAudioElement, db: number = soundSettings().toastVolumeDb): void {
  const gain = dbToGain(db);
  // Muted doesn't start playback at all, so it can't leak through a boost.
  if (gain === 0) return;

  audio.volume = Math.min(1, gain);

  if (gain > 1) {
    try {
      const ctx = audioContext();
      if (ctx) {
        if (ctx.state === "suspended") void ctx.resume();
        const existing = boostNodes.get(audio);
        if (existing) {
          existing.gain.value = gain;
        } else if (ctx.state === "running") {
          // Only into a RUNNING graph: wiring an element replaces its normal
          // output, so wiring into a suspended one would mute the cue. A boost
          // restored at launch, before any click, would silence the first
          // toast. Skipping the boost costs loudness; wiring blind costs it all.
          const node = ctx.createGain();
          ctx.createMediaElementSource(audio).connect(node);
          node.connect(ctx.destination);
          node.gain.value = gain;
          boostNodes.set(audio, node);
        }
      }
    } catch {
      /* No boost; the element still plays at full volume. */
    }
  } else {
    // Back to unity, so an element wired by an earlier boost stops multiplying.
    const node = boostNodes.get(audio);
    if (node) node.gain.value = 1;
  }

  audio.currentTime = 0;
  audio.play().catch(() => {});
}

/* =============================================================================
   PREVIEWS
============================================================================= */

let previewAudio: HTMLAudioElement | null = null;

/** Plays one sound as a preview, at the level `db` (default: notifications),
 *  past the gate. Only one preview plays at a time: a new one stops the last.
 *  No src plays nothing. */
export function previewSound(src: string | undefined, db?: number): void {
  if (!src) return;
  if (previewAudio) {
    previewAudio.pause();
    previewAudio.currentTime = 0;
  }
  const audio = new Audio(src);
  previewAudio = audio;
  audio.addEventListener("ended", () => {
    if (previewAudio === audio) previewAudio = null;
  });
  playCue(audio, db);
}
