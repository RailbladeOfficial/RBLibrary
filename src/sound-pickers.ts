/* =============================================================================
   THE SOUND PICKERS: Choose Notification Sound Pack, Choose Button Sound and
   Choose Modal Sound
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife's sound/sound.ts and its markup in index.html in
   RBLibrary 0.7.0. Built here, in code, so an app has nothing to write in its
   page: createSoundPickers() makes all three, closed, and the app opens each
   from wherever its settings are. They keep the ids and classes they had.

   Each is a grid of tiles for what plays, then that cue's volume under a rule:
   a level only means anything next to the sound it applies to, and releasing
   the slider plays the sound at the new level so it can be judged by ear.

     the pack picker   one tile per notification pack, with a speaker button
                       each for its success and error sound. Choosing a pack
                       flashes a toast, which plays the new pack's sound.
     the cue pickers   a None tile, then one tile per file in the folder, with
                       one speaker button. Choosing one plays it.

   A stored id whose file isn't in this build lights no tile, and the setting
   is left alone: the folders are read at build time, so a sound can be gone
   from one build and back in the next.

   KEYBOARD AND SCREEN READERS. A tile is chosen with a real button that
   covers it (its name, pressed or not), so Tab reaches every tile, then its
   speaker buttons, each named for what it plays. A choice of cue is said
   aloud through a live region. The slider is named for its cue and reads its
   level in words ("Muted", "Default", "+3 dB"); arrows move it a decibel at a
   time. Double-clicking the read-out to type a level is a mouse extra.
============================================================================= */

import { announceIn, makeLiveRegion } from "./a11y.ts";
import { BACK_SVG, CLOSE_SVG, h } from "./dom.ts";
import { Modal } from "./modal.ts";
import {
  BUTTON_SOUNDS,
  CUE_VOLUME_MAX_DB,
  CUE_VOLUME_MIN_DB,
  CUE_VOLUME_MUTED_DB,
  MODAL_SOUNDS,
  SOUND_PACKS,
  clampCueVolumeDb,
  cueVolumeLabel,
  findSoundEffect,
  loadSoundPack,
  loadUiCues,
  onSoundSettingsApplied,
  playButtonCueNow,
  playCue,
  playModalCueNow,
  previewSound,
  saveSoundSettings,
  soundSettings,
  toastCueAudio,
  type SoundEffect,
  type SoundPack,
  type SoundSettings,
} from "./sound.ts";
import { flash } from "./toast.ts";

export interface SoundPickersOptions {
  /** Gives each window a Back arrow, for pickers opened from somewhere they
   *  should return to (Settings). Runs after the window has closed. */
  onBack?: () => void;
  /** The Back arrow's name. */
  backTitle?: string;
  /** Runs after every change, for badges shown elsewhere (soundPackName(),
   *  cueSoundName()). */
  onChange?: () => void;
}

export interface SoundPicker {
  readonly modal: Modal;
  open(): void;
  close(): void;
}

export interface SoundPickers {
  pack: SoundPicker;
  button: SoundPicker;
  modal: SoundPicker;
}

/** The live region the pickers speak through. */
export const SOUND_PICKER_STATUS_ID = "rbSoundPickerStatus";

const SPEAKER_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;

type VolumeField = "toastVolumeDb" | "buttonVolumeDb" | "modalVolumeDb";

interface WindowParts {
  modal: Modal;
  hint: HTMLElement;
  grid: HTMLElement;
  volume: HTMLElement;
}

/** One picker's window, closed, on <body>. `prefix` is the old ids' stem:
 *  "soundPack" makes soundPackPickerBackdrop, soundPackPickerGrid and so on. */
function buildWindow(prefix: string, title: string, hintText: string, opts: SoundPickersOptions, onOpen: () => void): WindowParts {
  const header = h("div", { class: "modal-header" });
  let backBtn: HTMLElement | null = null;
  if (opts.onBack) {
    backBtn = h("button", {
      id: `${prefix}PickerBack`,
      class: "nav-back-btn modal-header-left",
      attrs: { type: "button", title: opts.backTitle ?? "Back", "aria-label": opts.backTitle ?? "Back" },
    });
    backBtn.innerHTML = BACK_SVG;
    header.appendChild(backBtn);
  }
  header.appendChild(h("span", { text: title }));
  const closeBtn = h("button", {
    id: `${prefix}PickerClose`,
    class: "modal-close-btn modal-header-right",
    attrs: { type: "button", title: "Close", "aria-label": "Close" },
  });
  closeBtn.innerHTML = CLOSE_SVG;
  header.appendChild(closeBtn);

  const hint = h("p", { id: `${prefix}PickerHint`, class: "sidebar-edit-hint", text: hintText });
  const grid = h("div", { id: `${prefix}PickerGrid`, class: "sound-pack-grid", attrs: { role: "group", "aria-label": title.replace(/^Choose /, "") } });
  const volume = h("div", { class: "sound-volume-row" });

  const backdrop = h(
    "div",
    { id: `${prefix}PickerBackdrop`, class: "modal-backdrop", style: "display: none;" },
    h("div", { class: "modal sound-pack-picker-modal" }, header, h("div", { class: "modal-body", style: "text-align:left;" }, hint, grid, volume)),
  );
  document.body.appendChild(backdrop);

  const modal = new Modal(backdrop, { closeOnEsc: true, onOpen });
  backBtn?.addEventListener("click", () => {
    modal.close();
    opts.onBack?.();
  });
  closeBtn.addEventListener("click", () => modal.close());
  return { modal, hint, grid, volume };
}

/** One tile. `chosen` lights it; `previews` are its speaker buttons. */
function buildTile(
  key: string,
  name: string,
  chosen: boolean,
  choose: () => void,
  previews: { kind: "success" | "error" | "neutral"; title: string; label: string; src: string | undefined; db?: () => number }[],
): HTMLElement {
  const tile = h("div", { class: chosen ? "sound-pack-tile active" : "sound-pack-tile", attrs: { "data-sound-id": key } });
  const pick = h("button", {
    class: "sound-pack-tile-pick",
    attrs: { type: "button", "aria-pressed": String(chosen), "aria-label": name },
  });
  pick.addEventListener("click", choose);
  tile.appendChild(pick);
  tile.appendChild(h("span", { class: "sound-pack-tile-name", text: name, attrs: { "aria-hidden": "true" } }));

  const actions = h("div", { class: "sound-pack-tile-actions" });
  for (const p of previews) {
    const btn = h("button", {
      class: `sound-pack-preview-btn ${p.kind}`,
      attrs: { type: "button", title: p.title, "aria-label": p.label },
    }) as HTMLButtonElement;
    btn.innerHTML = SPEAKER_SVG;
    btn.disabled = !p.src;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      previewSound(p.src, p.db?.());
    });
    actions.appendChild(btn);
  }
  tile.appendChild(actions);
  return tile;
}

/** Draws a grid again and puts focus back on the chosen tile's button when
 *  focus was in the grid, since the old buttons are gone. */
function redraw(grid: HTMLElement, tiles: HTMLElement[], focusKey: string | null): void {
  const hadFocus = grid.contains(document.activeElement);
  grid.replaceChildren(...tiles);
  if (hadFocus && focusKey !== null) {
    tiles.find((t) => t.getAttribute("data-sound-id") === focusKey)?.querySelector<HTMLElement>(".sound-pack-tile-pick")?.focus();
  }
}

/* -----------------------------------------------------------------------------
   THE VOLUME ROW
----------------------------------------------------------------------------- */

/** Fills a picker's volume row and wires it to one setting. Returns the
 *  sync() that repaints it. Saving waits for "change" (the end of a drag),
 *  so a drag writes settings once, not thirty times. */
function buildVolumeRow(row: HTMLElement, prefix: string, label: string, field: VolumeField, preview: () => void): () => void {
  const value = h("span", {
    id: `${prefix}VolumeValue`,
    class: "sound-volume-value",
    text: "Default",
    // Not hidden from screen readers: the typing box opens inside it.
    attrs: { title: "Double-click to type an exact value" },
  });
  const slider = h("input", {
    id: `${prefix}VolumeSlider`,
    attrs: {
      type: "range",
      min: String(CUE_VOLUME_MUTED_DB),
      max: String(CUE_VOLUME_MAX_DB),
      step: "1",
      value: "0",
      "aria-label": `${label} Volume`,
    },
  }) as HTMLInputElement;
  slider.type = "range";
  const reset = h("button", { id: `${prefix}VolumeReset`, class: "sound-volume-reset", text: "Reset to Default", attrs: { type: "button" } }) as HTMLButtonElement;

  row.append(
    h("div", { class: "sound-volume-label" }, h("span", { text: `${label} Volume` }), value),
    h(
      "div",
      { class: "sound-volume-slider-row" },
      h("span", { class: "sound-volume-end", text: "Muted", attrs: { "aria-hidden": "true" } }),
      slider,
      h("span", { class: "sound-volume-end", text: `+${CUE_VOLUME_MAX_DB} dB`, attrs: { "aria-hidden": "true" } }),
    ),
    reset,
  );

  const get = (): number => soundSettings()[field];
  const set = (db: number): void => {
    (soundSettings() as SoundSettings)[field] = db;
  };

  function sync(): void {
    const db = get();
    const words = cueVolumeLabel(db);
    slider.value = String(db);
    slider.setAttribute("aria-valuetext", words);
    value.textContent = words;
    value.classList.toggle("is-muted", db <= CUE_VOLUME_MUTED_DB);
    reset.disabled = db === 0;
  }

  function commitValue(db: number): void {
    set(db);
    sync();
    saveSoundSettings();
    preview();
  }

  slider.addEventListener("input", () => {
    set(clampCueVolumeDb(Number(slider.value)));
    sync();
  });
  slider.addEventListener("change", () => {
    saveSoundSettings();
    preview();
  });
  reset.addEventListener("click", () => {
    commitValue(0);
    // The button has just been disabled under the keyboard; the slider is the
    // control it was about.
    if (document.activeElement === reset || document.activeElement === document.body) slider.focus();
  });

  /* Double-click the read-out to type an exact level: Enter or Tab commits,
     Escape cancels, leaving commits. "mute", "muted", "off" and "default" are
     words for the two ends that aren't numbers. */
  function beginEdit(): void {
    if (value.querySelector("input")) return;
    const original = get();
    const input = h("input", {
      class: "sound-volume-edit",
      attrs: { type: "text", "aria-label": `${label} volume in decibels` },
    }) as HTMLInputElement;
    input.type = "text";
    input.value = original <= CUE_VOLUME_MUTED_DB ? "muted" : String(original);
    value.textContent = "";
    value.appendChild(input);
    input.focus();
    input.select?.();

    let handledByKeydown = false;
    function commit(): void {
      const raw = input.value.trim().toLowerCase();
      if (raw === "muted" || raw === "mute" || raw === "off") return commitValue(CUE_VOLUME_MUTED_DB);
      if (raw === "default") return commitValue(0);
      const parsed = Number(raw.replace(/\s*db$/, "").replace(/^\+/, ""));
      if (!Number.isFinite(parsed)) {
        sync();
        flash(`Enter a number between ${CUE_VOLUME_MIN_DB} and ${CUE_VOLUME_MAX_DB}, or "muted"`, "error");
        return;
      }
      commitValue(clampCueVolumeDb(parsed));
    }
    input.addEventListener("keydown", (e) => {
      const ev = e as KeyboardEvent;
      ev.stopPropagation();
      if (ev.key === "Enter" || ev.key === "Tab") {
        ev.preventDefault();
        handledByKeydown = true;
        commit();
        slider.focus();
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        handledByKeydown = true;
        sync();
        slider.focus();
      }
    });
    input.addEventListener("blur", () => {
      if (!handledByKeydown) commit();
    });
  }
  value.addEventListener("dblclick", beginEdit);

  return sync;
}

/* -----------------------------------------------------------------------------
   THE PICKERS
----------------------------------------------------------------------------- */

/** Builds the three pickers on <body>, closed. Call once, after setupSound(). */
export function createSoundPickers(opts: SoundPickersOptions = {}): SoundPickers {
  const status = makeLiveRegion(SOUND_PICKER_STATUS_ID, false);
  const changed = (): void => opts.onChange?.();

  /* ----- Choose Notification Sound Pack ----- */

  const packWin = buildWindow(
    "soundPack",
    "Choose Notification Sound Pack",
    "Click a pack to select it. Use the speaker icons to preview its success/error sounds.",
    opts,
    () => renderPacks(null),
  );

  function selectPack(p: SoundPack): void {
    soundSettings().soundPack = p.id;
    loadSoundPack(p.id);
    saveSoundSettings();
    renderPacks(p.id);
    changed();
    // Played with the new pack, the toast is also the sound's confirmation,
    // and read out it says the choice was made.
    flash("Sound pack updated", "success");
  }

  function renderPacks(focusKey: string | null): void {
    const current = soundSettings().soundPack;
    const tiles = SOUND_PACKS.map((p) =>
      buildTile(p.id, p.name, p.id === current, () => selectPack(p), [
        { kind: "success", title: "Preview success sound", label: `Preview ${p.name} success sound`, src: p.success },
        { kind: "error", title: "Preview error sound", label: `Preview ${p.name} error sound`, src: p.error },
      ]),
    );
    redraw(packWin.grid, tiles, focusKey);
  }

  const syncPackVolume = buildVolumeRow(packWin.volume, "sound", "Notification", "toastVolumeDb", () => {
    const audio = toastCueAudio("success");
    if (audio) playCue(audio);
  });

  /* ----- Choose Button Sound / Choose Modal Sound ----- */

  function cuePicker(kind: "button" | "modal"): { picker: SoundPicker; sync: () => void } {
    const list: SoundEffect[] = kind === "button" ? BUTTON_SOUNDS : MODAL_SOUNDS;
    const idField = kind === "button" ? "buttonSoundId" : "modalSoundId";
    const dbField: VolumeField = kind === "button" ? "buttonVolumeDb" : "modalVolumeDb";
    const label = kind === "button" ? "Button" : "Modal";
    const folder = `${kind}-sounds`;
    const defaultHint =
      kind === "button"
        ? "Click a sound to play it on every button press. Use the speaker icon to hear one without selecting it."
        : "Click a sound to play it whenever a modal opens. Use the speaker icon to hear one without selecting it.";
    const db = (): number => soundSettings()[dbField];

    const win = buildWindow(`${kind}Sound`, `Choose ${label} Sound`, defaultHint, opts, () => render(null));

    function select(id: string): void {
      soundSettings()[idField] = id;
      loadUiCues();
      saveSoundSettings();
      render(id);
      changed();
      const sound = findSoundEffect(list, id);
      announceIn(status, `${label} sound: ${sound ? sound.name : "None"}`);
      // Playing the new choice is the confirmation. None plays nothing.
      previewSound(sound?.url, db());
    }

    function render(focusKey: string | null): void {
      win.hint.textContent = list.length > 0 ? defaultHint : `Nothing in the ${folder} folder yet, so None is the only option.`;
      const current = soundSettings()[idField];
      const tiles = [
        buildTile("", "None", current === "", () => select(""), [
          { kind: "neutral", title: "Nothing to preview", label: "Nothing to preview", src: undefined },
        ]),
        ...list.map((s) =>
          buildTile(s.id, s.name, s.id === current, () => select(s.id), [
            { kind: "neutral", title: `Preview ${s.name}`, label: `Preview ${s.name}`, src: s.url, db },
          ]),
        ),
      ];
      redraw(win.grid, tiles, focusKey);
    }

    const sync = buildVolumeRow(win.volume, kind, label, dbField, kind === "button" ? playButtonCueNow : playModalCueNow);
    return { picker: { modal: win.modal, open: () => win.modal.open(), close: () => win.modal.close() }, sync };
  }

  const button = cuePicker("button");
  const modal = cuePicker("modal");

  const syncAll = (): void => {
    syncPackVolume();
    button.sync();
    modal.sync();
  };
  syncAll();
  onSoundSettingsApplied(syncAll);

  return {
    pack: { modal: packWin.modal, open: () => packWin.modal.open(), close: () => packWin.modal.close() },
    button: button.picker,
    modal: modal.picker,
  };
}
