# Sound: cues, packs and the pickers

The sounds an app plays: a success or error sound with every toast, an optional sound on every button press and every modal opening, each with its own volume, and the three windows that choose them (Choose Notification Sound Pack, Choose Button Sound, Choose Modal Sound). Tools that need an alarm pick from the same sounds. Moved from Swiss RB Knife in RBLibrary 0.7.0.

## Using it in an app

Serve the sound files with the Vite plugin, beside the themes one:

```ts
// vite.config.ts
import { rblibrarySounds, rblibraryThemes } from "rblibrary/vite";

plugins: [rblibraryThemes({ appThemesDir }), rblibrarySounds()],
```

It serves RBLibrary's files at `/sounds/notification-sound-packs/...`, `/sounds/button-sounds/...` and `/sounds/modal-sounds/...` in dev, and writes them into the build. Anything else under `/sounds/` is left to the app's own `public/sounds/`.

Link the stylesheet right **before** the overlays, where these rules sat in Swiss RB Knife:

```css
/* src/sound/sound.css in Swiss RB Knife, linked right after shell.css */
@import "rblibrary/sound.css";
```

At startup, before the settings are first applied, hand RBLibrary the app's settings, build the pickers, and hook up the cues:

```ts
import {
  setupSound, createSoundPickers, applySoundSettings, installButtonCue,
  playToastCue, playModalCue, setupToasts, setGlobalModalOpenHook,
} from "rblibrary";

setupSound({
  settings: () => settings, // has soundPack, toastVolumeDb, buttonSoundId, buttonVolumeDb, modalSoundId, modalVolumeDb
  save: () => saveSettings(),
});
const pickers = createSoundPickers({
  backTitle: "Back to Settings",
  onBack: () => openSettingsOnTab("audio"),
  onChange: refreshBadges, // soundPackName(), cueSoundName("button"), cueSoundName("modal")
});
setupToasts({ playCue: playToastCue });
setGlobalModalOpenHook(playModalCue);
installButtonCue({ include: "button, .tool-card" });

// After loading, resetting or importing settings:
applySoundSettings();
```

Open each picker from the app's own settings: `pickers.pack.open()`, `pickers.button.open()`, `pickers.modal.open()`. They build their own windows; the app writes nothing in its page.

When loading settings, keep them sane with `isSoundPack()`, `currentSoundPackId()` (old pack ids still work) and `clampCueVolumeDb()`. A button or modal sound id is never checked on load: a file missing from one build may be back in the next, so it plays nothing and its badge reads Unavailable, but the setting stays.

## Sounds of the app's own

An app can add a folder of its own, offered to tools beside RBLibrary's. Swiss RB Knife's alarm sounds are one:

```ts
setupSound({
  settings, save,
  extraSources: [{ namespace: "timer", label: "Timer Sounds", list: TIMER_SOUNDS, first: true }],
});
```

Keep the files in the app's `public/sounds/<folder>/`, and make the list with RBLibrary's helpers so it reads a folder the same way (`scanSounds()` and `renderSoundList()` from `rblibrary/vite`). The namespace can't be `button`, `modal` or a pack's id; `setupSound()` throws if it is.

## Alarms in tools

`getSoundOptions()` gives every choice, grouped for a `<select>` with optgroups. A tool stores the id, and plays it with `playSoundUrl(resolveSoundUrl(id))`. The ids:

- `""`, `":success"`, `":error"`: the app's current pack, read at play time.
- `"<pack>"`, `"<pack>:success"`, `"<pack>:error"`: one pack.
- `"button:<id>"`, `"modal:<id>"`, `"<namespace>:<id>"`: one file.

`resolveSoundUrl()` gives null for anything that's gone, so the tool stays silent rather than failing.

## How the cues behave

- Volume is in decibels from the level the app has always played at: 0 is Default, the range is -25 to +5, and one notch below -25 is Muted, which doesn't play at all. Above 0 the boost goes through Web Audio, wired only once the audio graph is running, so a boost restored at launch can't silence the first toast.
- At most one cue per moment: a toast beats a modal opening, which beats a button press. A click that opens a window is heard as the window. A cue well after the last one is never dropped.
- Previews (the speaker buttons, releasing a slider) always play, one at a time.
- Presses inside the pickers never play the button cue; add anything else that plays its own sound (an alarm's Test button) to `installButtonCue`'s `exclude`.

## Keyboard and screen readers

- Each tile is chosen with a real button that covers it, named for the sound and pressed or not. Tab reaches every tile, then its speaker buttons, each named for what it plays ("Preview Cake error sound").
- Choosing a pack flashes "Sound pack updated", which is read out and plays the new pack. Choosing a button or modal sound is read out ("Button sound: Pop") and plays it. Focus stays on the chosen tile while the grid is drawn again.
- Each slider is named ("Button Volume") and reads its level in words ("Muted", "Default", "+3 dB"). Arrows move it a decibel at a time. Reset puts focus back on the slider. Double-clicking the read-out to type a level is a mouse extra.

## Adding a sound

- **A button or modal sound:** copy the file into `sound/files/button-sounds/` or `sound/files/modal-sounds/`, run `npm run sounds`, and credit it in `ATTRIBUTION.md`.
- **A pack:** add its folder to `sound/files/notification-sound-packs/` with `<id>-success.wav` and `<id>-error.wav`, add it to `SOUND_PACKS` in `src/sound.ts`, and credit it.
- **Renaming a pack:** add the old id to `RENAMED_SOUND_PACKS`, and never take it out.

An app that ships these sounds credits them in its own attribution too: several are CC BY, where the credit is a condition of the license.

## Looks

`sound/sound.css` holds the pickers' window width, the tile grid, the preview buttons and the volume row. Blades and Nostalgia draw them their own way, in `sound/themes/`, served after their menu layer; `rblibraryThemes({ sound: false })` leaves those layers out.

## Checking it

`npm test` runs `tests/sound.test.mjs`, `tests/sound-pickers.test.mjs` and `tests/sound-files.test.mjs`. The last fails if a pack points at a missing file, a sound isn't credited, the manifest is out of date (`npm run sounds`), or the plugin stops serving a file.
