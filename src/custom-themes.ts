/* =============================================================================
   CUSTOM THEMES
   -----------------------------------------------------------------------------
   Themes a person makes in the theme editor: a name, the color variables,
   and some extras (gradients and glows). This file keeps the list, checks it
   on load, and paints one onto the page. Where the list is stored is the
   app's: setupThemes() takes a load and a save (docs/themes.md). Moved from
   Swiss RB Knife's theme-editor.ts.

   A custom theme is painted over base-theme.css: its colors go on :root as
   inline variables, and its extras go in one <style> tag after the theme
   sheet, so they win on order alone.
   ========================================================================== */

import { THEME_VARIABLES } from "./themes.ts";

export type GlowIntensity = "low" | "medium" | "high";

export interface GradientOption {
  colorA: string;
  colorB: string;
  /** Degrees, 0 to 360. */
  angle: number;
}

export interface GlowOption {
  color: string;
  intensity: GlowIntensity;
}

/** A custom theme's extras. Each one is off unless present. */
export interface AdvancedOptions {
  headerGradient?: GradientOption;
  headerGlow?: GlowOption;
  bodyGradient?: GradientOption;
  modalGlow?: GlowOption;
  panelGlow?: GlowOption;
  buttonGlow?: GlowOption;
}

export interface CustomTheme {
  id: string;
  name: string;
  /** Theme variable to color. An older theme may hold fewer than all of them. */
  vars: Record<string, string>;
  advanced: AdvancedOptions;
}

/** Which of the app's elements a custom theme's extras paint. The app's
 *  own headers and panels are its own, so it names them. The defaults are
 *  Swiss RB Knife's. Each is a CSS selector list. */
export interface CustomThemeTargets {
  /** Headers, for the header gradient and glow. */
  header: string;
  /** The page, for the background gradient. */
  body: string;
  /** Windows, for the window glow. */
  modal: string;
  /** Panels, for the panel glow. */
  panel: string;
  /** Buttons, for the button glow. */
  button: string;
}

export const DEFAULT_CUSTOM_THEME_TARGETS: Readonly<CustomThemeTargets> = Object.freeze({
  header: ".tool-view-header, .section-header",
  body: "body",
  // Both forms, so the glow outranks Swiss RB Knife's own solid and
  // see-through window rules, which carry a body class.
  modal: "body.solid-modals .modal, body:not(.solid-modals) .modal",
  panel: ".panel",
  button: "button",
});

/** The <style> tag holding the active custom theme's extras. */
export const CUSTOM_THEME_STYLE_ID = "custom-theme-adv-styles";

/** The longest name a custom theme may have. */
export const MAX_CUSTOM_THEME_NAME = 48;

let themes: CustomTheme[] = [];
let targets: CustomThemeTargets = { ...DEFAULT_CUSTOM_THEME_TARGETS };

/** The saved custom themes. The same array until the list is replaced. */
export function customThemes(): CustomTheme[] {
  return themes;
}

/** Replaces the list (after a load, or a delete). */
export function setCustomThemes(list: CustomTheme[]): void {
  themes = list;
}

export function findCustomTheme(id: string): CustomTheme | undefined {
  return themes.find((t) => t.id === id);
}

export function setCustomThemeTargets(t: Partial<CustomThemeTargets> = {}): void {
  targets = { ...DEFAULT_CUSTOM_THEME_TARGETS, ...t };
}

/** A new, unique id for a custom theme. */
export function newCustomThemeId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/** A proposed name, trimmed, or null if it's empty, too long, or holds a
 *  quote, backslash or control character. */
export function cleanThemeName(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/["\\\x00-\x1f]/.test(trimmed)) return null;
  if (trimmed.length > MAX_CUSTOM_THEME_NAME) return null;
  return trimmed;
}

/** The custom themes in whatever was stored: a JSON string, an array, or
 *  anything else. A malformed entry is dropped rather than left to break the
 *  app later; anything that isn't a list gives no themes. */
export function parseCustomThemes(stored: unknown): CustomTheme[] {
  let parsed = stored;
  if (typeof stored === "string") {
    try {
      parsed = JSON.parse(stored);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
  return parsed
    .filter(
      (t): t is Record<string, unknown> =>
        isObject(t) && typeof t.id === "string" && t.id.length > 0 && typeof t.name === "string" && isObject(t.vars),
    )
    .map((t) => ({
      id: t.id as string,
      name: t.name as string,
      vars: t.vars as Record<string, string>,
      advanced: isObject(t.advanced) ? (t.advanced as AdvancedOptions) : {},
    }));
}

const GLOW_INTENSITY: Record<GlowIntensity, { opacity: number; spread: number }> = {
  low: { opacity: 0.25, spread: 12 },
  medium: { opacity: 0.45, spread: 20 },
  high: { opacity: 0.65, spread: 32 },
};

function hexToRgba(hex: string, opacity: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

/** The CSS for a theme's extras, empty when it has none. */
export function customThemeCss(adv: AdvancedOptions, t: CustomThemeTargets = targets): string {
  const rules: string[] = [];
  const glow = (g: GlowOption): { spread: number; color: string } => {
    const { opacity, spread } = GLOW_INTENSITY[g.intensity] ?? GLOW_INTENSITY.medium;
    return { spread, color: hexToRgba(g.color, opacity) };
  };
  if (adv.headerGradient) {
    const { colorA, colorB, angle } = adv.headerGradient;
    rules.push(`${t.header} {\n  background: linear-gradient(${angle}deg, ${colorA}, ${colorB});\n}`);
  }
  if (adv.headerGlow) {
    const g = glow(adv.headerGlow);
    rules.push(`${t.header} {\n  box-shadow: 0 0 ${g.spread}px ${g.color};\n}`);
  }
  if (adv.bodyGradient) {
    const { colorA, colorB, angle } = adv.bodyGradient;
    rules.push(`${t.body} {\n  background: linear-gradient(${angle}deg, ${colorA}, ${colorB}) fixed;\n}`);
  }
  if (adv.modalGlow) {
    const g = glow(adv.modalGlow);
    rules.push(`${t.modal} {\n  box-shadow: 0 0 ${g.spread}px ${g.color}, 0 24px 48px rgba(0,0,0,0.6);\n}`);
  }
  if (adv.panelGlow) {
    const g = glow(adv.panelGlow);
    rules.push(`${t.panel} {\n  box-shadow: 0 0 ${g.spread}px ${g.color};\n}`);
  }
  if (adv.buttonGlow) {
    const g = glow(adv.buttonGlow);
    rules.push(`${t.button} {\n  box-shadow: 0 0 ${g.spread}px ${g.color};\n}`);
  }
  return rules.join("\n");
}

/** Puts a theme's extras in the page, or takes them out if it has none. */
export function paintCustomThemeExtras(adv: AdvancedOptions): void {
  const css = customThemeCss(adv);
  let tag = document.getElementById(CUSTOM_THEME_STYLE_ID) as HTMLStyleElement | null;
  if (!css) {
    tag?.remove();
    return;
  }
  if (!tag) {
    tag = document.createElement("style");
    tag.id = CUSTOM_THEME_STYLE_ID;
    document.head.appendChild(tag);
  }
  tag.textContent = css;
}

/** Lightens a dark color, or darkens a light one, to serve as the accent,
 *  the way the built-in themes relate their accent to their button color. */
export function deriveAccent(hex: string): string {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m || !m[1]) return hex;
  const n = parseInt(m[1], 16);
  let r = (n >> 16) & 255,
    g = (n >> 8) & 255,
    b = n & 255;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const t = lum < 0.6 ? 0.4 : -0.35;
  const adj = (c: number): number =>
    Math.max(0, Math.min(255, Math.round(t >= 0 ? c + (255 - c) * t : c * (1 + t))));
  r = adj(r);
  g = adj(g);
  b = adj(b);
  return "#" + [r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("");
}

/** The colors a custom theme really shows: what it stores, plus an accent
 *  made from its button color when it stores none. The editor's preview and
 *  a saved theme both go through this, so the two can't disagree. */
export function effectiveThemeVars(vars: Record<string, string>): Record<string, string> {
  const out = { ...vars };
  if (!out["--color-accent"] && out["--color-btn"]) out["--color-accent"] = deriveAccent(out["--color-btn"]);
  return out;
}

/** A CSS color as six-digit hex (#rgb, #rrggbb, #rrggbbaa without its alpha,
 *  rgb() and rgba()), or null for anything else. */
export function cssColorToHex(css: string): string | null {
  const s = css.trim();
  if (s.startsWith("#")) {
    const h = s.slice(1).replace(/[^0-9a-fA-F]/g, "");
    if (h.length === 3) return "#" + h.split("").map((c) => c + c).join("");
    if (h.length >= 6) return "#" + h.slice(0, 6);
    return null;
  }
  const m = s.match(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/);
  if (m) return "#" + [m[1], m[2], m[3]].map((n) => parseInt(n!).toString(16).padStart(2, "0")).join("");
  return null;
}

/** Sets a palette's colors on :root. The set is made to match exactly:
 *  every theme variable the palette lacks is cleared, so nothing from the
 *  theme painted before can show through. Variables the palette holds that
 *  aren't theme variables are set as they are. */
export function paintPalette(vars: Record<string, string>): void {
  const root = document.documentElement;
  for (const key of THEME_VARIABLES) {
    const value = vars[key];
    if (value === undefined) root.style.removeProperty(key);
    else root.style.setProperty(key, value);
  }
  for (const [key, value] of Object.entries(vars)) {
    if (!(THEME_VARIABLES as readonly string[]).includes(key)) root.style.setProperty(key, value);
  }
}

/** Takes every theme variable off :root and removes the extras' <style>. */
export function clearPaintedPalette(): void {
  const root = document.documentElement;
  for (const key of THEME_VARIABLES) root.style.removeProperty(key);
  document.getElementById(CUSTOM_THEME_STYLE_ID)?.remove();
}
