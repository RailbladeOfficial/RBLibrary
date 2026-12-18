/* =============================================================================
   RBLIBRARY, FRONT END
   -----------------------------------------------------------------------------
   The front-end half of RBLibrary: the shared look and behavior every Railblade
   app builds on. Apps import it as a package named "rblibrary", pinned to a
   version tag on GitHub (see README.md).

   It ships as TypeScript source, not compiled JavaScript. Each app's own
   bundler (Vite) and type checker compile it with the app, so there is no
   build step here and no built files to keep in step with the source.

   Pieces move across from Swiss RB Knife one at a time and are exported from
   here. So far: the themes (docs/themes.md) and the base controls
   (docs/controls.md).
   ========================================================================== */

export { THEME_VARIABLES, BASE_THEME_ID, type ThemeVariable } from "./themes.ts";
export { SCROLLBAR_AREAS, setScrollbars, type ScrollbarArea } from "./scrollbars.ts";

/** This copy's version. Kept equal to package.json and rust/Cargo.toml by
 *  tests/version.test.mjs, so an app can say which RBLibrary it was built on. */
export const RBLIBRARY_VERSION = "0.3.0";
