// Types for vite/sounds.mjs. See that file for what each one does.
import type { Plugin } from "vite";

export interface ScannedSound {
  id: string;
  name: string;
  url: string;
}

export const LIBRARY_SOUNDS_DIR: string;
export const LIBRARY_SOUND_FOLDERS: string[];
export const AUDIO_EXTENSIONS: string[];
export function prettifySoundName(fileName: string, prefix?: string): string;
export function soundUrl(folder: string, fileName: string, urlPrefix?: string): string;
export function scanSounds(dir: string, folder: string, prefix?: string): ScannedSound[];
export function renderSoundList(constName: string, folder: string, entries: ScannedSound[]): string;
export function librarySoundFile(url: string, urlPrefix?: string): string | null;
export function listLibrarySounds(urlPrefix?: string): { fileName: string; file: string }[];
export function rblibrarySounds(options?: { urlPrefix?: string }): Plugin;
