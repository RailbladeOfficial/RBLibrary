/* =============================================================================
   SOUNDS, FOR VITE
   -----------------------------------------------------------------------------
   RBLibrary's sound files live in sound/files/, one folder per kind:
   notification-sound-packs/, button-sounds/ and modal-sounds/. An app serves
   them at /sounds/<folder>/<file>, the same addresses they had when they sat
   in Swiss RB Knife's public/sounds/, so every sound id and url an app has
   stored keeps working.

   rblibrarySounds() does the serving: in `vite dev` it answers those
   addresses from RBLibrary's folder, and in a build it writes the files into
   the output. A request for anything else under /sounds/ (a folder the app
   keeps in its own public/sounds/, like Swiss RB Knife's timer-sounds/) is
   passed along untouched, so Vite serves it from public/ as before.

   The rest of this file is what the manifest generators share: RBLibrary's
   own (scripts/generate-sound-manifest.mjs, for button-sounds/ and
   modal-sounds/) and any app's for folders of its own.

   Plain JavaScript, not TypeScript, for the same reason as themes.mjs: Node
   will not strip types from a file inside node_modules.
   ========================================================================== */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Where RBLibrary's sound folders are on disk. */
export const LIBRARY_SOUNDS_DIR = path.resolve(HERE, "../sound/files");

/** RBLibrary's sound folders, by name. Only these are served from it. */
export const LIBRARY_SOUND_FOLDERS = ["notification-sound-packs", "button-sounds", "modal-sounds"];

/** What counts as a playable sound. Anything else in a folder (a note, an OS
 *  thumbnail file) is skipped rather than offered as a sound that won't play. */
export const AUDIO_EXTENSIONS = [".wav", ".mp3", ".ogg", ".m4a", ".flac", ".webm"];

const CONTENT_TYPES = {
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac",
  ".webm": "audio/webm",
};

const isAudio = (name) => AUDIO_EXTENSIONS.includes(path.extname(name).toLowerCase());

/** "button-click-1.wav" -> "Click 1". The folder's prefix comes off the front
 *  when the file carries it, so a tile doesn't read "Button Click 1" inside a
 *  window already titled Choose Button Sound. The rest has its separators
 *  turned into spaces and each word capitalized. Only the display name loses
 *  the prefix: the id stays the whole file stem. */
export function prettifySoundName(fileName, prefix = "") {
  let stem = path.basename(fileName, path.extname(fileName));
  if (prefix && stem.toLowerCase().startsWith(prefix) && stem.length > prefix.length) stem = stem.slice(prefix.length);
  return stem
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ");
}

/** The address a sound is fetched from. Each part is encoded on its own, so a
 *  file whose name has a space still resolves without the slashes being
 *  encoded too. */
export function soundUrl(folder, fileName, urlPrefix = "/sounds/") {
  return `${urlPrefix}${encodeURIComponent(folder)}/${encodeURIComponent(fileName)}`;
}

/** Every sound in `dir`/`folder`, sorted by file name, as { id, name, url }.
 *  A folder that isn't there is an empty list. */
export function scanSounds(dir, folder, prefix = "") {
  const full = path.join(dir, folder);
  if (!fs.existsSync(full)) return [];
  return fs
    .readdirSync(full, { withFileTypes: true })
    .filter((e) => e.isFile() && isAudio(e.name))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b))
    .map((fileName) => ({
      id: path.basename(fileName, path.extname(fileName)),
      name: prettifySoundName(fileName, prefix),
      url: soundUrl(folder, fileName),
    }));
}

/** One list of a generated manifest, as TypeScript: `export const NAME:
 *  SoundEffect[] = [ ... ];` with a line saying where it came from. */
export function renderSoundList(constName, folder, entries) {
  const body = entries
    .map((e) => `  { id: ${JSON.stringify(e.id)}, name: ${JSON.stringify(e.name)}, url: ${JSON.stringify(e.url)} },`)
    .join("\n");
  return [
    `/** Everything in ${folder}/. An empty folder is an empty list. */`,
    `export const ${constName}: SoundEffect[] = [`,
    body,
    `];`,
  ]
    .filter((line) => line !== "")
    .join("\n");
}

/** The file a request asks for in one of RBLibrary's folders, or null when it
 *  asks for something else (another folder, a name that tries to climb out
 *  with "..", a file that isn't there). The query string is ignored. */
export function librarySoundFile(url, urlPrefix = "/sounds/") {
  if (typeof url !== "string") return null;
  const pathname = url.split(/[?#]/, 1)[0];
  if (!pathname.startsWith(urlPrefix)) return null;
  let parts;
  try {
    parts = pathname.slice(urlPrefix.length).split("/").map(decodeURIComponent);
  } catch {
    return null;
  }
  if (parts.length < 2 || !LIBRARY_SOUND_FOLDERS.includes(parts[0])) return null;
  if (parts.some((p) => p === "" || p === "." || p === ".." || p.includes("\\"))) return null;
  const file = path.join(LIBRARY_SOUNDS_DIR, ...parts);
  if (!file.startsWith(LIBRARY_SOUNDS_DIR + path.sep) || !isAudio(file)) return null;
  return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
}

/** Every one of RBLibrary's sound files, as its path under the output folder
 *  ("sounds/button-sounds/button-pop.wav") and where it is on disk. */
export function listLibrarySounds(urlPrefix = "/sounds/") {
  const outDir = urlPrefix.replace(/^\/+/, "");
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(LIBRARY_SOUNDS_DIR, rel), { withFileTypes: true })) {
      const next = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(next);
      else if (isAudio(e.name)) out.push({ fileName: `${outDir}${next}`, file: path.join(LIBRARY_SOUNDS_DIR, next) });
    }
  };
  for (const folder of LIBRARY_SOUND_FOLDERS) if (fs.existsSync(path.join(LIBRARY_SOUNDS_DIR, folder))) walk(folder);
  return out.sort((a, b) => a.fileName.localeCompare(b.fileName));
}

/**
 * The Vite plugin. In `vite dev` it answers /sounds/<folder>/<file> for
 * RBLibrary's folders; in a build it writes them into the output.
 *
 * Options:
 * - urlPrefix: where sounds are served. Default "/sounds/".
 */
export function rblibrarySounds({ urlPrefix = "/sounds/" } = {}) {
  return {
    name: "rblibrary-sounds",

    configureServer(server) {
      // Straight onto the server, so it runs before Vite's own public/
      // serving. Anything that isn't one of RBLibrary's files goes on to it.
      server.middlewares.use((req, res, next) => {
        const file = librarySoundFile(req.url, urlPrefix);
        if (file === null) return next();
        res.statusCode = 200;
        res.setHeader("Content-Type", CONTENT_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream");
        res.setHeader("Cache-Control", "no-cache");
        fs.createReadStream(file).pipe(res);
      });
    },

    generateBundle() {
      for (const { fileName, file } of listLibrarySounds(urlPrefix)) {
        this.emitFile({ type: "asset", fileName, source: fs.readFileSync(file) });
      }
    },
  };
}
