/* =============================================================================
   SOUND MANIFEST  (GENERATED FILE, DO NOT EDIT BY HAND)
   -----------------------------------------------------------------------------
   Written by scripts/generate-sound-manifest.mjs (`npm run sounds`) from the
   files in sound/files/button-sounds/ and sound/files/modal-sounds/. Editing
   this file by hand is undone the next time it runs.

   Imports nothing, so anything can import it without making a loop.
============================================================================= */

export interface SoundEffect {
  /** The file name without its extension. What a setting stores. */
  id: string;
  /** The name on the sound's tile, without the folder's prefix. */
  name: string;
  /** Where the file is served, ready for new Audio(). */
  url: string;
}

/** Everything in button-sounds/. An empty folder is an empty list. */
export const BUTTON_SOUNDS: SoundEffect[] = [
  { id: "button-blip", name: "Blip", url: "/sounds/button-sounds/button-blip.wav" },
  { id: "button-boop", name: "Boop", url: "/sounds/button-sounds/button-boop.wav" },
  { id: "button-click-1", name: "Click 1", url: "/sounds/button-sounds/button-click-1.wav" },
  { id: "button-click-2", name: "Click 2", url: "/sounds/button-sounds/button-click-2.wav" },
  { id: "button-click-3", name: "Click 3", url: "/sounds/button-sounds/button-click-3.wav" },
  { id: "button-ding", name: "Ding", url: "/sounds/button-sounds/button-ding.wav" },
  { id: "button-dong", name: "Dong", url: "/sounds/button-sounds/button-dong.wav" },
  { id: "button-knock", name: "Knock", url: "/sounds/button-sounds/button-knock.wav" },
  { id: "button-pop", name: "Pop", url: "/sounds/button-sounds/button-pop.wav" },
  { id: "button-tap-1", name: "Tap 1", url: "/sounds/button-sounds/button-tap-1.wav" },
  { id: "button-tap-2", name: "Tap 2", url: "/sounds/button-sounds/button-tap-2.wav" },
];

/** Everything in modal-sounds/. An empty folder is an empty list. */
export const MODAL_SOUNDS: SoundEffect[] = [
  { id: "modal-bloop", name: "Bloop", url: "/sounds/modal-sounds/modal-bloop.wav" },
  { id: "modal-doot", name: "Doot", url: "/sounds/modal-sounds/modal-doot.wav" },
  { id: "modal-woah", name: "Woah", url: "/sounds/modal-sounds/modal-woah.wav" },
];

/** Finds a sound in a list. Null for the empty id ("None") and for an id
 *  whose file has since left its folder, so a stale setting is silent rather
 *  than a failed fetch. */
export function findSoundEffect(list: SoundEffect[], id: string): SoundEffect | null {
  if (!id) return null;
  return list.find((s) => s.id === id) ?? null;
}
