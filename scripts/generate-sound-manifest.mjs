#!/usr/bin/env node
/* =============================================================================
   GENERATE SOUND MANIFEST
   -----------------------------------------------------------------------------
   Writes src/sound-manifest.ts from the files in sound/files/button-sounds/
   and sound/files/modal-sounds/. Run it (`npm run sounds`) after adding,
   renaming or removing a file in either folder; tests/sound-files.test.mjs
   fails until it has been.

   Why generated: those two folders are a drop-in bin. Adding a click sound
   should be copying a file in, not writing TypeScript. Notification packs are
   different (a hand-picked success and error pair with a name like "Saxy
   Time"), so they stay written by hand in src/sound.ts.
   ========================================================================== */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LIBRARY_SOUNDS_DIR, renderSoundList, scanSounds } from "../vite/sounds.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT = path.join(ROOT, "src", "sound-manifest.ts");

const LISTS = [
  { folder: "button-sounds", constName: "BUTTON_SOUNDS", prefix: "button-" },
  { folder: "modal-sounds", constName: "MODAL_SOUNDS", prefix: "modal-" },
];

const sections = LISTS.map(({ folder, constName, prefix }) =>
  renderSoundList(constName, folder, scanSounds(LIBRARY_SOUNDS_DIR, folder, prefix)),
);

const output = `/* =============================================================================
   SOUND MANIFEST  (GENERATED FILE, DO NOT EDIT BY HAND)
   -----------------------------------------------------------------------------
   Written by scripts/generate-sound-manifest.mjs (\`npm run sounds\`) from the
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

${sections.join("\n\n")}

/** Finds a sound in a list. Null for the empty id ("None") and for an id
 *  whose file has since left its folder, so a stale setting is silent rather
 *  than a failed fetch. */
export function findSoundEffect(list: SoundEffect[], id: string): SoundEffect | null {
  if (!id) return null;
  return list.find((s) => s.id === id) ?? null;
}
`;

fs.writeFileSync(OUTPUT, output, "utf8");
const counts = LISTS.map(({ folder, prefix }) => `${scanSounds(LIBRARY_SOUNDS_DIR, folder, prefix).length} in ${folder}`);
console.log(`Wrote src/sound-manifest.ts: ${counts.join(", ")}.`);
