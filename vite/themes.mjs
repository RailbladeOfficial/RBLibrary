/* =============================================================================
   THEMES, FOR VITE
   -----------------------------------------------------------------------------
   Serves each theme at /themes/<id>.css as ONE stylesheet, in parts:
   RBLibrary's colors for that theme, then RBLibrary's control layer for it
   (how the theme draws the shared buttons, fields and scrollbars, from
   controls/themes/), then its overlay layer (how it draws modals, toasts and
   the info bubble, from overlays/themes/), then its menu layer (menus and the
   edit list, from menus/themes/), then its sound layer (the sound pickers,
   from sound/themes/), then its sidebar layer (the sidebar and Home's cards,
   from sidebar/themes/), then the app's own layer for it.
   Any part a theme doesn't have is left out.
   The app's page swaps a single <link> to change theme, exactly as it did when
   each theme was one file in its public/ folder, so nothing in the app's
   theme switching has to know the sheet is made of several parts.

   Why one stylesheet and not two <link>s: an app swaps the theme in several
   places (picker, editor, cycle, holidays) and waits for the link's load
   event in each. Two sheets would mean two loads to wait for everywhere, and
   a theme half-applied whenever one of them lagged. Joining them where they
   are served keeps every one of those places as it is.

   Order matters and is fixed: the library parts come first, so anything the
   app's layer declares, a variable included, wins over them.

   This is plain JavaScript, not TypeScript, on purpose. Vite loads an app's
   config with Node, and Node will not strip types from a file inside
   node_modules, which is where RBLibrary lives in an app.
   ========================================================================== */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** RBLibrary's own theme sheets: colors only. */
export const LIBRARY_THEMES_DIR = path.resolve(HERE, "../themes");

/** RBLibrary's control layer for each theme that draws the shared controls
 *  its own way (controls/controls.css is the look every other theme gets). */
export const CONTROL_THEMES_DIR = path.resolve(HERE, "../controls/themes");

/** RBLibrary's overlay layer for each theme that draws modals, toasts or the
 *  info bubble its own way (overlays/overlays.css is the standard look). */
export const OVERLAY_THEMES_DIR = path.resolve(HERE, "../overlays/themes");

/** RBLibrary's menu layer for each theme that draws menus or the edit list
 *  its own way (menus/menus.css is the standard look). */
export const MENU_THEMES_DIR = path.resolve(HERE, "../menus/themes");

/** RBLibrary's sound layer for each theme that draws the sound pickers its
 *  own way (sound/sound.css is the standard look). */
export const SOUND_THEMES_DIR = path.resolve(HERE, "../sound/themes");

/** RBLibrary's sidebar layer for each theme that draws the sidebar or Home's
 *  cards its own way (sidebar/sidebar.css and home.css are the standard look). */
export const SIDEBAR_THEMES_DIR = path.resolve(HERE, "../sidebar/themes");

/** A theme id is a file name without its extension: lowercase letters, digits
 *  and hyphens. Anything else, "../x" above all, never reaches the disk. */
const THEME_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function idsIn(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".css"))
    .map((f) => f.slice(0, -4))
    .filter((id) => THEME_ID.test(id));
}

function readIfThere(dir, id) {
  if (!dir) return null;
  const file = path.join(dir, `${id}.css`);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}

/** Every theme id that can be served: RBLibrary's, plus any the app adds that
 *  RBLibrary doesn't have. Sorted, so the list is the same on every machine. */
export function listThemes({ appThemesDir } = {}) {
  return [...new Set([...idsIn(LIBRARY_THEMES_DIR), ...idsIn(appThemesDir)])].sort();
}

/** One theme as it is served: RBLibrary's colors, its control layer, its
 *  overlay layer, its menu layer, its sound layer, its sidebar layer, then
 *  the app's layer. A theme only the app has is the app's own: it gets
 *  no library parts and must declare every variable itself. Returns null for
 *  an id that names no theme, so the caller can answer it as not found.
 *
 *  controls: false leaves the control layer out, for an app that doesn't use
 *  controls/controls.css and so has no use for a theme's version of it.
 *  overlays: false does the same for overlays/overlays.css, menus: false for
 *  menus/menus.css, sound: false for sound/sound.css, and sidebar: false for
 *  sidebar/sidebar.css. */
export function readTheme(id, { appThemesDir, controls = true, overlays = true, menus = true, sound = true, sidebar = true } = {}) {
  if (typeof id !== "string" || !THEME_ID.test(id)) return null;
  const library = readIfThere(LIBRARY_THEMES_DIR, id);
  const app = readIfThere(appThemesDir, id);
  if (library === null && app === null) return null;
  const parts = [
    library,
    library !== null && controls ? readIfThere(CONTROL_THEMES_DIR, id) : null,
    library !== null && overlays ? readIfThere(OVERLAY_THEMES_DIR, id) : null,
    library !== null && menus ? readIfThere(MENU_THEMES_DIR, id) : null,
    library !== null && sound ? readIfThere(SOUND_THEMES_DIR, id) : null,
    library !== null && sidebar ? readIfThere(SIDEBAR_THEMES_DIR, id) : null,
    app,
  ];
  return parts.filter((p) => p !== null).reduce((all, p) => all + (all.endsWith("\n") ? "\n" : "\n\n") + p);
}

/** The theme id a request path asks for, or null when it isn't a theme. The
 *  query string an app adds to bust the cache (?v=<build id>) is ignored. */
export function themeIdFromUrl(url, urlPrefix = "/themes/") {
  if (typeof url !== "string") return null;
  const pathname = url.split(/[?#]/, 1)[0];
  if (!pathname.startsWith(urlPrefix) || !pathname.endsWith(".css")) return null;
  const id = pathname.slice(urlPrefix.length, -4);
  return THEME_ID.test(id) ? id : null;
}

/**
 * The Vite plugin. In `vite dev` it answers /themes/<id>.css from memory; in a
 * build it writes themes/<id>.css into the output, one per theme.
 *
 * Options:
 * - appThemesDir: the app's folder of layers, one <id>.css per theme it adds
 *   styling to. Leave it out and the app gets RBLibrary's parts alone.
 * - controls: false to leave out RBLibrary's control layers. Default true.
 * - overlays: false to leave out RBLibrary's overlay layers. Default true.
 * - menus: false to leave out RBLibrary's menu layers. Default true.
 * - sound: false to leave out RBLibrary's sound layers. Default true.
 * - sidebar: false to leave out RBLibrary's sidebar layers. Default true.
 * - urlPrefix: where themes are served. Default "/themes/".
 */
export function rblibraryThemes({ appThemesDir, controls = true, overlays = true, menus = true, sound = true, sidebar = true, urlPrefix = "/themes/" } = {}) {
  const options = { appThemesDir, controls, overlays, menus, sound, sidebar };
  const outDir = urlPrefix.replace(/^\/+/, "");

  return {
    name: "rblibrary-themes",

    configureServer(server) {
      // Added straight onto the server, so it runs before Vite's own file
      // serving and SPA fallback. An id that names no theme is passed along
      // untouched, which is what the app saw before the themes moved.
      server.middlewares.use((req, res, next) => {
        const id = themeIdFromUrl(req.url, urlPrefix);
        const css = id === null ? null : readTheme(id, options);
        if (css === null) return next();
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/css; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.end(css);
      });
    },

    generateBundle() {
      for (const id of listThemes(options)) {
        this.emitFile({ type: "asset", fileName: `${outDir}${id}.css`, source: readTheme(id, options) });
      }
    },
  };
}
