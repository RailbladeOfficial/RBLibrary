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

/* =============================================================================
   THE THEME LIST
   -----------------------------------------------------------------------------
   Which themes there are, what they're called and which tab of Choose Theme
   each sits on. Moved from Swiss RB Knife's theme-ids.ts.

   THIS FILE IMPORTS NOTHING, and must stay that way. The theme engine, the
   picker, the editor and Cycle all read these constants, and some of them at
   the top level of their module. A module with no imports is always fully
   loaded before anything that imports it, so none of them can ever read one
   of these before it exists, whatever order an app's modules load in.
   ========================================================================== */

/** What a new install starts on, and what an id that names no theme falls
 *  back to. An app's index.html should point its theme <link> at this
 *  theme's sheet, so the first paint before any script runs is right. */
export const DEFAULT_THEME_ID = "dark";

/** The values the chosen theme can hold that aren't a theme sheet: Random,
 *  Custom and Cycle. Which custom theme is in use is kept apart from this
 *  (see the custom themes in docs/themes.md); the chosen theme only ever says
 *  "custom". */
export const THEME_SENTINELS: readonly string[] = ["random", "custom", "cycle"];

/** Themes that were renamed, old id to new. Applied when settings load and
 *  again just before a theme is painted. Entries are permanent: dropping one
 *  strands anyone whose settings, backup or older copy still names the old
 *  id. An id earns an entry only if it ever shipped in a release. */
const THEME_ID_MIGRATIONS: Record<string, string> = {
  // Default joined the Midnight family with its palette unchanged.
  default: "midnight-blue",
  // The old Midnight is true black, which is what "Void" says.
  midnight: "void",
};

/** The current id for a theme that was renamed. Anything else, Random,
 *  Custom and Cycle included, comes back as it went in. This only knows
 *  renames: an id that never existed is resolveThemeId()'s to deal with. */
export function migrateThemeId(themeId: string): string {
  return THEME_ID_MIGRATIONS[themeId] ?? themeId;
}

/** The tabs of Choose Theme, in order. */
export type ThemePickerTab = "main" | "holiday" | "special" | "cycle" | "random" | "custom" | "preferences";

export interface ThemeListEntry {
  id: string;
  label: string;
}

export interface ThemeGroup {
  tab: "main" | "holiday" | "special";
  /** The tab's name, as Choose Theme and the Day/Night lists show it. */
  label: string;
  themes: ThemeListEntry[];
}

/** Every built-in theme, by tab. Choose Theme shows these, Cycle rotates
 *  through them, and a stored id is checked against them before it's painted.
 *
 *  Main is Dark and Light, then the three Midnights as a set. Dark leads
 *  because it's the default, and Cycle starts from whatever is first.
 *  Holiday is in calendar order. Special is alphabetical, because it has no
 *  running order of its own; keep it that way when adding a theme. */
export const THEME_GROUPS: ThemeGroup[] = [
  {
    tab: "main",
    label: "Main",
    themes: [
      { id: "dark", label: "Dark" },
      { id: "light", label: "Light" },
      { id: "midnight-blue", label: "Midnight Blue" },
      { id: "midnight-green", label: "Midnight Green" },
      { id: "midnight-red", label: "Midnight Red" },
    ],
  },
  {
    tab: "holiday",
    label: "Holiday",
    themes: [
      { id: "valentine", label: "Valentine" },
      { id: "mardi-gras", label: "Mardi Gras" },
      { id: "rainbow", label: "Rainbow" },
      { id: "patriot", label: "Patriot" },
      { id: "halloween", label: "Halloween" },
      { id: "thanksgiving", label: "Thanksgiving" },
      { id: "christmas", label: "Christmas" },
    ],
  },
  {
    tab: "special",
    label: "Special",
    themes: [
      { id: "audacious", label: "Audacious" },
      { id: "blades", label: "Blades" },
      { id: "cake", label: "Cake" },
      { id: "cartoon", label: "Cartoon" },
      { id: "halo", label: "Halo" },
      { id: "knowledge", label: "Knowledge" },
      { id: "lava", label: "Lava" },
      { id: "liminal", label: "Liminal" },
      { id: "matte", label: "Matte" },
      { id: "neon", label: "Neon" },
      { id: "nostalgia", label: "Nostalgia" },
      { id: "retro-electric", label: "Retro-Electric" },
      { id: "shadow", label: "Shadow" },
      { id: "terminal", label: "Terminal" },
      { id: "void", label: "Void" },
    ],
  },
];

/** True if `id` names a built-in theme sheet, the base sheet included. */
export function isKnownBuiltinTheme(id: string): boolean {
  if (id === BASE_THEME_ID) return true;
  return THEME_GROUPS.some((g) => g.themes.some((t) => t.id === id));
}

/** A built-in theme's name, or undefined for anything else. */
export function builtinThemeLabel(id: string): string | undefined {
  for (const group of THEME_GROUPS) {
    const hit = group.themes.find((t) => t.id === id);
    if (hit) return hit.label;
  }
  return undefined;
}

/** The Holiday tab's themes, in calendar order. */
export function holidayThemeIds(): string[] {
  return THEME_GROUPS.find((g) => g.tab === "holiday")?.themes.map((t) => t.id) ?? [];
}

export interface AnimatedTheme {
  id: string;
  label: string;
  /** What it does, as the Preferences tab says it. */
  effect: string;
  /** Its motion is keyframes in its own sheet rather than a canvas effect;
   *  those keyframes run only while <body> lacks .theme-animations-off. */
  css?: true;
}

/** Every theme with an animation, in the Holiday tab's order and then the
 *  Special ones. The effects dispatch on these ids, and the Preferences tab
 *  builds its switches from this list, so a new effect appears there by
 *  being listed here. */
export const ANIMATED_THEMES: AnimatedTheme[] = [
  { id: "valentine", label: "Valentine", effect: "Floating hearts" },
  { id: "mardi-gras", label: "Mardi Gras", effect: "Falling bead strands" },
  { id: "rainbow", label: "Rainbow", effect: "Cursor sparkle trail" },
  { id: "patriot", label: "Patriot", effect: "Fireworks" },
  { id: "halloween", label: "Halloween", effect: "Lightning strikes" },
  { id: "thanksgiving", label: "Thanksgiving", effect: "Blowing leaves" },
  { id: "christmas", label: "Christmas", effect: "Falling snow" },
  { id: "halo", label: "Halo", effect: "Cursor glow swirl" },
  { id: "lava", label: "Lava", effect: "Drifting lava blobs", css: true },
  { id: "liminal", label: "Liminal", effect: "Drifting haze and tape tracking", css: true },
];

/** An id that is sure to name a theme sheet: renames are brought up to date,
 *  and anything still unknown becomes the default theme.
 *
 *  Checking before the sheet is loaded is the only thing that works. A theme
 *  <link> pointed at a missing file doesn't reliably fail: Vite's dev server
 *  answers it with index.html, the browser reads that as CSS with no rules,
 *  every color variable comes out empty, and nothing reports an error. */
export function resolveThemeId(themeId: string): string {
  const migrated = migrateThemeId(themeId);
  return isKnownBuiltinTheme(migrated) ? migrated : DEFAULT_THEME_ID;
}
