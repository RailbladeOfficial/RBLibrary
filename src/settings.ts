/* =============================================================================
   SETTINGS FILE: loading and saving an app's preferences safely
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife (plan step 4.7). The shape of the settings, their
   defaults and the check on each field stay the app's: every app's settings
   are different. What lives here is the part that has to be the same in every
   app, because getting it wrong loses someone's preferences:

   - LOADING merges what is on disk over the defaults, then hands the result to
     the app's own check, so a field added since the file was written gets its
     default and a bad value falls back instead of spreading.
   - A FILE THAT COULD NOT BE READ means a session on defaults, said out loud,
     and NO SAVES FOR THE REST OF THAT SESSION. The back end already refuses to
     merge over a file that will not parse. This covers the other case: a file
     that was there but locked for a moment (antivirus, a backup tool). Without
     it, the first preference changed would merge every default over the real
     file once it could be read again.
   - SAVING is a merge of the app's keys, never a whole-file write, so keys the
     app no longer knows (left by an older version, or another writer's) stay.

   It knows nothing about Tauri: the app passes the two calls that reach its
   back end. With RBLibrary's Rust half they are one line each (see
   docs/settings.md).
============================================================================= */

import { flash, type ToastKind } from "./toast.ts";

export type SettingsFileOptions<T> = {
  /** How a person would find the file, as toasts name it: "app/settings.json". */
  name: string;
  /** Reads the file: its text, or "{}" when there is none yet. Must throw (or
   *  reject) when the file is there but could not be read. */
  read: () => Promise<string>;
  /** Merges a JSON object of keys into the file, keeping the others. */
  merge: (patch: string) => Promise<void>;
  /** A fresh copy of the defaults. A function, so nothing shares one object. */
  defaults: () => T;
  /** The app's own check: takes the defaults with the stored values merged
   *  over them, and returns settings where every field is known to be good. */
  normalize: (merged: Record<string, unknown>) => T;
  /** Where to log a failure for the developer. Optional. */
  log?: (what: string, err: unknown) => void;
  /** How to tell the user. Defaults to RBLibrary's toast. */
  tell?: (message: string, kind: ToastKind, durationMs: number) => void;
};

export type SettingsFile<T> = {
  /** Loads the settings. Never throws: a file that can't be read gives the
   *  defaults, says so, and turns saving off for the session. */
  load(): Promise<T>;
  /** Saves them. Returns whether they reached the file. Never throws. */
  save(value: T): Promise<boolean>;
  /** False after a load that could not read the file. Saves are refused while
   *  it is, so the session's defaults can't land on the real file. */
  readonly canSave: boolean;
};

/** How long the two failure toasts stay, in ms. Long enough to read a path. */
export const SETTINGS_LOAD_FAILED_MS = 12000;
export const SETTINGS_SAVE_FAILED_MS = 10000;

/** What the user is told when the file could not be read. Both sentences are
 *  state, not advice: what the app is running on now, and what has happened to
 *  the file. The path stays, because it is the one thing here they can't work
 *  out for themselves. */
export function loadFailedMessage(name: string): string {
  return `${name} could not be read, so this session is running on defaults. Nothing has been written over it.`;
}

/** What the user is told the first time a change can't be saved because the
 *  file could not be read at startup. Once per session, not per change. */
export function savesOffMessage(name: string): string {
  return `Changes to settings aren't being saved this session, because ${name} could not be read when the app started. Restart the app to try again.`;
}

export function createSettingsFile<T>(options: SettingsFileOptions<T>): SettingsFile<T> {
  const tell = options.tell ?? ((message, kind, ms) => flash(message, kind, ms));
  let canSave = true;
  let toldSavesOff = false;

  return {
    get canSave() {
      return canSave;
    },

    async load(): Promise<T> {
      try {
        const parsed: unknown = JSON.parse(await options.read());
        // A file holding something other than an object (null, a list) has no
        // settings in it to keep, so it reads as an empty one.
        const stored = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
        const merged = { ...(options.defaults() as Record<string, unknown>), ...(stored as Record<string, unknown>) };
        // Inside the try: a check that throws is treated like a file that
        // could not be read, so a bug in it can't save defaults over the file.
        const settings = options.normalize(merged);
        canSave = true;
        return settings;
      } catch (err) {
        options.log?.(`${options.name} load failed`, err);
        canSave = false;
        tell(loadFailedMessage(options.name), "error", SETTINGS_LOAD_FAILED_MS);
        return options.defaults();
      }
    },

    async save(value: T): Promise<boolean> {
      if (!canSave) {
        if (!toldSavesOff) {
          toldSavesOff = true;
          tell(savesOffMessage(options.name), "error", SETTINGS_SAVE_FAILED_MS);
        }
        return false;
      }
      try {
        await options.merge(JSON.stringify(value));
        return true;
      } catch (err) {
        // The reason, not just the fact. The one failure worth telling apart is
        // a file that will not parse: the back end refuses that rather than
        // writing every other key out of it, and its message says what to do.
        options.log?.(`${options.name} save failed`, err);
        tell(`Failed to save settings: ${String(err)}`, "error", SETTINGS_SAVE_FAILED_MS);
        return false;
      }
    },
  };
}
