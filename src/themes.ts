/* =============================================================================
   THEMES
   -----------------------------------------------------------------------------
   The theme stylesheets themselves live in themes/, one per theme, and reach
   an app through the Vite plugin in vite/themes.mjs (see docs/themes.md).
   This file is the front end's view of them: the list of variables every
   theme declares.
   ========================================================================== */

/** Every CSS variable each theme in themes/ declares, in the order the sheets
 *  declare them. An app's styles may read any of these and count on a value
 *  under every theme, built-in, Random or Custom. A theme that leaves one out
 *  fails RBLibrary's tests, because whatever reads it would render with no
 *  color and no error anywhere.
 *
 *  An app can declare more variables in its own layer for a theme. Those are
 *  the app's own and are not listed here. */
export const THEME_VARIABLES = [
  // Neutrals: page, panels, fields, borders, text, hover.
  "--color-bg",
  "--color-panel",
  "--color-input-bg",
  "--color-border",
  "--color-border-dashed",
  "--color-text",
  "--color-text-muted",
  "--color-hover",

  // The accent ramp: button fill, accent ink, button hover, button label.
  "--color-btn",
  "--color-accent",
  "--color-btn-hover",
  "--color-btn-text",

  // Meaning: danger, a faint danger wash, success.
  "--color-danger",
  "--color-danger-subtle",
  "--color-success",

  // The four panel accent stripes.
  "--color-accent-input",
  "--color-accent-view",
  "--color-accent-totals",
  "--color-accent-entries",

  // Toggle switches.
  "--color-toggle-off",
  "--color-toggle-on",

  // Changelog section headings.
  "--color-changelog-features",
  "--color-changelog-improvements",
  "--color-changelog-bugfixes",
  "--color-changelog-tool",

  // Toasts.
  "--color-toast-success-bg",
  "--color-toast-success-border",
  "--color-toast-success-text",
  "--color-toast-error-bg",
  "--color-toast-error-border",
  "--color-toast-error-text",

  // Chart series, in the order a chart hands them out.
  "--color-chart-1",
  "--color-chart-2",
  "--color-chart-3",
  "--color-chart-4",
  "--color-chart-5",
  "--color-chart-6",
  "--color-chart-7",
  "--color-chart-8",
] as const;

export type ThemeVariable = (typeof THEME_VARIABLES)[number];

/** The sheet Random and Custom themes are painted over. It is never offered
 *  as a theme anyone can pick. */
export const BASE_THEME_ID = "base-theme";
