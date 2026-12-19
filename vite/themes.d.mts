// Types for vite/themes.mjs. See that file for what each one does.
import type { Plugin } from "vite";

export interface ThemeOptions {
  /** The app's folder of layers, one <id>.css per theme it adds styling to. */
  appThemesDir?: string;
  /** false leaves out RBLibrary's control layer for each theme. Default true. */
  controls?: boolean;
  /** false leaves out RBLibrary's overlay layer for each theme. Default true. */
  overlays?: boolean;
  /** false leaves out RBLibrary's menu layer for each theme. Default true. */
  menus?: boolean;
  /** false leaves out RBLibrary's sound layer for each theme. Default true. */
  sound?: boolean;
  /** false leaves out RBLibrary's sidebar layer for each theme. Default true. */
  sidebar?: boolean;
}

export interface ThemePluginOptions extends ThemeOptions {
  /** Where themes are served. Default "/themes/". */
  urlPrefix?: string;
}

export const LIBRARY_THEMES_DIR: string;
export const CONTROL_THEMES_DIR: string;
export const OVERLAY_THEMES_DIR: string;
export const MENU_THEMES_DIR: string;
export const SOUND_THEMES_DIR: string;
export const SIDEBAR_THEMES_DIR: string;
export function listThemes(options?: ThemeOptions): string[];
export function readTheme(id: string, options?: ThemeOptions): string | null;
export function themeIdFromUrl(url: string, urlPrefix?: string): string | null;
export function rblibraryThemes(options?: ThemePluginOptions): Plugin;
