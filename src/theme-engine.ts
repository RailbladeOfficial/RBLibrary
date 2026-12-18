/* =============================================================================
   THE THEME ENGINE
   -----------------------------------------------------------------------------
   What applying a theme does: swap the theme sheet, paint a Random palette or
   a custom theme, run Cycle, apply Holiday Overrides, start and stop the
   theme animations, and tell the browser whether the page is light or dark.
   Moved from Swiss RB Knife's theme-core.ts, cycle-theme.ts and
   random-theme.ts, which imported each other in a ring; here they're one
   module, so nothing can load before what it needs.

   The app calls setupThemes() once with its settings and its theme <link>,
   then startThemes() once its settings have loaded. From then on, anything
   that changes a theme setting calls applyTheme(settings.theme).

   Every change of colors ends with a "themechange" event on window, so
   anything that reads the theme variables while drawing (a chart on a
   canvas) knows to draw again.
   ========================================================================== */

import {
  ANIMATED_THEMES,
  BASE_THEME_ID,
  DEFAULT_THEME_ID,
  THEME_GROUPS,
  THEME_SENTINELS,
  THEME_VARIABLES,
  builtinThemeLabel,
  holidayThemeIds,
  isKnownBuiltinTheme,
  migrateThemeId,
  resolveThemeId,
} from "./themes.ts";
import type { ThemeSettings } from "./theme-settings.ts";
import { activeHolidayThemeId, holidayEndDate, isDaytime, isHolidayActive, nextDayNightSwitch } from "./holidays.ts";
import { generateChaoticPalette, generateRandomPalette, type Palette } from "./random-palette.ts";
import {
  type CustomTheme,
  type CustomThemeTargets,
  clearPaintedPalette,
  customThemes,
  effectiveThemeVars,
  findCustomTheme,
  paintCustomThemeExtras,
  paintPalette,
  parseCustomThemes,
  setCustomThemeTargets,
  setCustomThemes,
} from "./custom-themes.ts";
import {
  type ThemeEffectsLayers,
  runningThemeEffect,
  setThemeEffectLayers,
  startThemeEffect,
  stopThemeEffect,
} from "./theme-effects.ts";
import { flash } from "./toast.ts";

export interface ThemeOptions {
  /** The app's settings object, holding the keys in ThemeSettings. Read
   *  every time and written in place, never copied. */
  settings: () => ThemeSettings;
  /** Saves the app's settings after the themes change one. */
  save: () => void | Promise<void>;
  /** The <link> the theme sheet is loaded through. */
  link: HTMLLinkElement;
  /** A theme sheet's address. Default `/themes/<id>.css`, which is where
   *  rblibraryThemes() serves them. Add a build stamp (`?v=...`) so an
   *  updated app never shows a cached sheet. */
  themeUrl?: (themeId: string) => string;
  /** Reads the saved custom themes: a JSON string, or the parsed list. */
  loadCustomThemes?: () => Promise<unknown>;
  /** Writes the custom themes. Throwing says the save failed. */
  saveCustomThemes?: (json: string) => Promise<void>;
  /** Which of the app's elements a custom theme's extras paint. */
  customThemeTargets?: Partial<CustomThemeTargets>;
  /** Where the effects canvas stacks. */
  effectLayers?: Partial<ThemeEffectsLayers>;
  /** Controls that close or go back, which don't count as using the app
   *  for Regenerative Random and Cycle's interaction triggers. */
  notInteractions?: string;
  /** Where a Persistent Random palette is kept between launches. */
  persistentPaletteKey?: string;
  /** Told when a stored theme can't be found. Default: nothing. */
  warn?: (message: string) => void;
}

export const DEFAULT_NOT_INTERACTIONS = ".modal-close-btn, [data-modal-close], .nav-back-btn, .modal-cancel-btn";
export const DEFAULT_PERSISTENT_PALETTE_KEY = "shell-persistent-random-palette";
/** On <body> while the theme on screen has its animation off (or the system
 *  asks for less motion). Themes that animate in CSS gate their keyframes
 *  on body:not(.theme-animations-off). */
export const ANIMATIONS_OFF_CLASS = "theme-animations-off";
export const THEME_CHANGE_EVENT = "themechange";

let opts: Required<Omit<ThemeOptions, "loadCustomThemes" | "saveCustomThemes" | "customThemeTargets" | "effectLayers">> &
  Pick<ThemeOptions, "loadCustomThemes" | "saveCustomThemes"> = null!;

const listeners = new Set<() => void>();

function s(): ThemeSettings {
  return opts.settings();
}

function link(): HTMLLinkElement {
  return opts.link;
}

/** Tells every listener, and anything watching for themechange, that the
 *  colors have changed. */
function announce(): void {
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT));
}

/** Hands RBLibrary the app's theme settings and theme <link>. Call once,
 *  before anything else here. Listening for the page (clicks, keys, the
 *  system's motion setting) starts here too. */
export function setupThemes(options: ThemeOptions): void {
  if (opts) throw new Error("setupThemes() was called twice");
  opts = {
    themeUrl: (id) => `/themes/${id}.css`,
    notInteractions: DEFAULT_NOT_INTERACTIONS,
    persistentPaletteKey: DEFAULT_PERSISTENT_PALETTE_KEY,
    warn: () => {},
    ...options,
  };
  setCustomThemeTargets(options.customThemeTargets);
  setThemeEffectLayers(options.effectLayers);
  link().addEventListener("load", scheduleColorSchemeSync);
  window.addEventListener(THEME_CHANGE_EVENT, () => {
    applyThemeEffect();
    for (const fn of listeners) fn();
  });
  installInteractionTriggers();
  watchReducedMotion();
  // The stored theme's sheet may already be loaded before this runs, in
  // which case its load event is gone; check once anyway.
  scheduleColorSchemeSync();
}

/** Runs `fn` after every change of colors, and after a theme setting is
 *  changed from Choose Theme. Returns a function that stops it. */
export function onThemeChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The <link> the theme sheet is loaded through. */
export function themeLinkElement(): HTMLLinkElement {
  return opts.link;
}

/** A theme sheet's address. */
export function themeUrl(themeId: string): string {
  return opts.themeUrl(themeId);
}

/* =============================================================================
   CUSTOM THEMES: loading, saving, which one is in use
============================================================================= */

/** Which custom theme is in use while the chosen theme is "custom". */
let activeCustomId: string | null = null;

export function getActiveCustomId(): string | null {
  return activeCustomId;
}

export function setActiveCustomId(id: string | null): void {
  activeCustomId = id;
}

/** Reads the saved custom themes. Nothing saved, or something unreadable,
 *  is no custom themes. */
export async function loadCustomThemes(): Promise<void> {
  try {
    setCustomThemes(parseCustomThemes(opts.loadCustomThemes ? await opts.loadCustomThemes() : []));
  } catch {
    setCustomThemes([]);
  }
}

/** Writes the custom themes, saying so out loud if it fails. Returns
 *  whether they were written. */
export async function saveCustomThemes(): Promise<boolean> {
  if (!opts.saveCustomThemes) return true;
  try {
    await opts.saveCustomThemes(JSON.stringify(customThemes()));
    return true;
  } catch {
    flash("Failed to save custom themes", "error");
    return false;
  }
}

/** Paints a saved custom theme by id and makes it the one in use. */
export function applyCustomThemeById(id: string): void {
  const theme = findCustomTheme(id);
  if (!theme) return;
  activeCustomId = id;
  paintCustomTheme(theme);
}

/** Paints a theme's colors and extras over the base sheet. Also how the
 *  editor previews the theme being made. */
export function paintCustomTheme(theme: Pick<CustomTheme, "vars" | "advanced">): void {
  paintPalette(effectiveThemeVars(theme.vars));
  paintCustomThemeExtras(theme.advanced);
  scheduleColorSchemeSync();
}

/** Takes a custom theme or Random palette back off the page. */
export function clearCustomTheme(): void {
  clearPaintedPalette();
}

/* =============================================================================
   APPLYING A THEME
============================================================================= */

/** Loads a sheet and runs `then` once it's in, and once now as well: a
 *  sheet the browser already has fires no load event. */
function loadSheet(themeId: string, then: () => void): void {
  link().href = themeUrl(themeId);
  link().onload = then;
  then();
}

/** Paints the chosen theme: a built-in one, Random, Custom or Cycle. A
 *  Holiday Override, while one is on, paints its holiday instead and leaves
 *  the choice alone, so the choice comes back by itself afterward. */
export function applyTheme(themeName: string): void {
  applyThemeInner(themeName);
  // Every branch changes what :root computes to, and the browser has to be
  // told which way the result goes. See syncColorScheme().
  scheduleColorSchemeSync();
}

function applyThemeInner(themeName: string): void {
  // Cycle runs the same check in its own resolution, ahead of its rotation.
  if (themeName !== "cycle") {
    ensureHolidayOverrideWatch();
    if (applyHolidayOverrideIfActive()) return;
  }

  if (themeName === "custom") {
    link().href = themeUrl(BASE_THEME_ID);
    link().onload = () => {
      if (activeCustomId) applyCustomThemeById(activeCustomId);
    };
    if (activeCustomId) applyCustomThemeById(activeCustomId);
    return;
  }

  if (themeName === "cycle") {
    activateCycleTheme();
    return;
  }

  if (themeName === "random") {
    const palette = s().randomPersistent ? storedOrNewPalette() : newPalette();
    loadSheet(BASE_THEME_ID, () => paintRandom(palette));
    return;
  }

  // A built-in theme. Clearing runs now and again on load, because a sheet
  // that's already loaded (base-theme.css after Random) fires no load event.
  localStorage.removeItem(opts.persistentPaletteKey);
  paintBuiltin(themeName);
}

/** Loads a built-in theme's sheet, clearing any palette painted over it. */
function paintBuiltin(themeId: string): void {
  const resolved = resolveThemeId(themeId);
  if (!isKnownBuiltinTheme(migrateThemeId(themeId))) {
    opts.warn(`[theme] unknown theme id ${JSON.stringify(themeId)}, using ${JSON.stringify(resolved)}`);
  }
  const l = link();
  l.href = themeUrl(resolved);
  l.onload = () => {
    clearCustomTheme();
    announce();
  };
  // A sheet that's listed but missing from the build does fail properly in
  // a packaged app, so this catches it. Guarded so a missing base sheet
  // can't bounce back and forth.
  l.onerror = () => {
    if (l.dataset.fellBack === "1") return;
    l.dataset.fellBack = "1";
    l.href = themeUrl(BASE_THEME_ID);
  };
  if (resolved !== BASE_THEME_ID) delete l.dataset.fellBack;
  clearCustomTheme();
}

/* =============================================================================
   RANDOM
============================================================================= */

function newPalette(): Palette {
  return s().randomHarmonized ? generateRandomPalette() : generateChaoticPalette();
}

/** Persistent Random's palette: the stored one, or a new one, stored. */
function storedOrNewPalette(): Palette {
  let palette: Palette | null = null;
  const stored = localStorage.getItem(opts.persistentPaletteKey);
  if (stored) {
    try {
      const parsed = JSON.parse(stored);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) palette = parsed;
    } catch {
      // A new one below.
    }
  }
  palette ??= newPalette();
  localStorage.setItem(opts.persistentPaletteKey, JSON.stringify(palette));
  return palette;
}

function paintRandom(palette: Palette): void {
  const root = document.documentElement;
  for (const [key, value] of Object.entries(palette)) root.style.setProperty(key, value);
  announce();
}

/** Rolls Random again: a new palette, and a new stored one in Persistent. */
export function rerollRandom(): void {
  localStorage.removeItem(opts.persistentPaletteKey);
  applyTheme("random");
}

/** The Random palette on screen now, read off :root. Empty if none is. */
export function currentRandomPalette(): Palette {
  const root = document.documentElement;
  const vars: Palette = {};
  for (const key of THEME_VARIABLES) {
    const val = root.style.getPropertyValue(key).trim();
    if (val) vars[key] = val;
  }
  return vars;
}

let lastRegen = 0;

/** Rolls a new palette if Regenerative Random is on. Several triggers can
 *  fire for one action (a click that opens a window), so anything within
 *  80 ms of the last roll is the same roll. */
export function maybeRegenerateRandom(): void {
  if (s().theme !== "random" || s().randomPersistent) return;
  const now = Date.now();
  if (now - lastRegen < 80) return;
  lastRegen = now;
  paintRandom(newPalette());
}

/* =============================================================================
   HOLIDAY OVERRIDES
   They sit above every mode, so someone who never touches Cycle can still
   have Christmas paint itself on Christmas.
============================================================================= */

/** The holiday a Holiday Override is showing today, or null if the
 *  override is off or no holiday is on. */
export function getActiveHolidayOverrideThemeId(now: Date = new Date()): string | null {
  return s().cycleHolidayOverride ? activeHolidayThemeId(now, s().cycleHolidayFullSeason) : null;
}

/** The last day the holiday on today keeps its override. */
export function getHolidayOverrideEndDate(themeId: string, now: Date = new Date()): Date | null {
  return holidayEndDate(themeId, now, s().cycleHolidayFullSeason);
}

/** What the override last painted outside Cycle, or null. */
let paintedHolidayId: string | null = null;

/** Paints the override's holiday if one is on, and says which. Null means
 *  nothing was touched and the caller paints its own theme. */
function applyHolidayOverrideIfActive(): string | null {
  const holidayId = getActiveHolidayOverrideThemeId();
  paintedHolidayId = holidayId;
  if (holidayId) applyUnderlyingTheme(holidayId, true);
  return holidayId;
}

const HOLIDAY_CHECK_INTERVAL_MS = 15 * 60 * 1000;
let holidayCheckHandle: ReturnType<typeof setInterval> | null = null;

/** Re-checks the date every 15 minutes while overrides are on, so one
 *  starts or ends at midnight with the app left open. Stops itself once
 *  they're switched off. */
function ensureHolidayOverrideWatch(): void {
  if (!s().cycleHolidayOverride || holidayCheckHandle !== null) return;
  holidayCheckHandle = setInterval(() => {
    if (!s().cycleHolidayOverride) {
      clearInterval(holidayCheckHandle!);
      holidayCheckHandle = null;
      return;
    }
    if (s().theme === "cycle") {
      applyResolvedCycleTheme();
      return;
    }
    // Repaint only when the answer changed, or the effect would restart
    // every 15 minutes.
    if (getActiveHolidayOverrideThemeId() === paintedHolidayId) return;
    applyTheme(s().theme);
  }, HOLIDAY_CHECK_INTERVAL_MS);
}

/* =============================================================================
   CYCLE
   Two shapes, meeting only in resolveActiveCycleThemeId(): the rotation modes
   walk a pointer through a set of themes; Day/Night picks one of two themes
   from the clock, with nothing stored.
============================================================================= */

/** Paints a theme by id, built-in or custom, without changing the choice
 *  away from "cycle" (or "random", under an override). */
function applyUnderlyingTheme(themeId: string, keepPersistentRandom = false): void {
  if (findCustomTheme(themeId)) {
    link().href = themeUrl(BASE_THEME_ID);
    link().onload = () => {
      applyCustomThemeById(themeId);
      announce();
    };
    applyCustomThemeById(themeId);
    announce();
    return;
  }
  // Leaving Random drops its stored palette, but an override hasn't left
  // it: the choice is still Random, and the palette must be there after.
  if (!keepPersistentRandom) localStorage.removeItem(opts.persistentPaletteKey);
  paintBuiltin(themeId);
}

/** Whether an id names something Cycle can paint: a built-in theme (not
 *  the base sheet) or a saved custom one. */
function themeIdExists(themeId: string): boolean {
  if (!themeId) return false;
  if (themeId !== BASE_THEME_ID && isKnownBuiltinTheme(themeId)) return true;
  return !!findCustomTheme(themeId);
}

/** The Day/Night theme for now, or Light/Dark if the picked one has gone
 *  (a custom theme deleted since). */
function resolveDayNightThemeId(now: Date = new Date()): string {
  const day = isDaytime(s(), now);
  const wanted = day ? s().cycleDayThemeId : s().cycleNightThemeId;
  return themeIdExists(wanted) ? wanted : day ? "light" : "dark";
}

export interface DayNightStatus {
  daytime: boolean;
  themeId: string;
  nextSwitch: Date | null;
}

/** Where the Day/Night schedule stands, or null unless it's what's on. */
export function getDayNightStatus(now: Date = new Date()): DayNightStatus | null {
  if (s().theme !== "cycle" || s().cycleTrigger !== "dayNight") return null;
  return { daytime: isDaytime(s(), now), themeId: resolveDayNightThemeId(now), nextSwitch: nextDayNightSwitch(s(), now) };
}

/** The themes Cycle rotates through: every built-in one, and the custom
 *  ones if they're included. Restrict to Holiday Season keeps each Holiday
 *  theme out except on its dates. */
function buildCyclePool(now: Date = new Date()): string[] {
  const holidays = new Set(holidayThemeIds());
  const builtins = THEME_GROUPS.flatMap((g) => g.themes)
    .filter(
      (t) => !s().cycleHolidaySeasonOnly || !holidays.has(t.id) || isHolidayActive(t.id, now, s().cycleHolidayFullSeason),
    )
    .map((t) => t.id);
  const customs = s().cycleIncludeCustom ? customThemes().map((t) => t.id) : [];
  const pool = [...builtins, ...customs];
  return pool.length > 0 ? pool : [DEFAULT_THEME_ID];
}

/** What Cycle shows now: an override's holiday first, then the clock in
 *  Day/Night, else the stored place in the rotation (or its start, if that
 *  theme has left the rotation). */
function resolveActiveCycleThemeId(): string {
  if (s().cycleHolidayOverride) {
    const holidayId = activeHolidayThemeId(new Date(), s().cycleHolidayFullSeason);
    if (holidayId) return holidayId;
  }
  if (s().cycleTrigger === "dayNight") return resolveDayNightThemeId();
  const pool = buildCyclePool();
  const current = s().cycleCurrentThemeId;
  return current && pool.includes(current) ? current : pool[0]!;
}

function pickNextInPool(pool: string[], current: string): string {
  if (pool.length === 0) return DEFAULT_THEME_ID;
  if (s().cycleOrder === "random") {
    if (pool.length === 1) return pool[0]!;
    let next = current;
    while (next === current) next = pool[Math.floor(Math.random() * pool.length)]!;
    return next;
  }
  return pool[(pool.indexOf(current) + 1) % pool.length]!;
}

/** What Cycle last painted, so repeated calls don't reload the same sheet. */
let lastAppliedCycleThemeId: string | null = null;

function applyResolvedCycleTheme(force = false): void {
  const resolved = resolveActiveCycleThemeId();
  if (!force && resolved === lastAppliedCycleThemeId) return;
  lastAppliedCycleThemeId = resolved;
  applyUnderlyingTheme(resolved);
}

function advanceCyclePointer(): void {
  const pool = buildCyclePool();
  const cur = s().cycleCurrentThemeId;
  s().cycleCurrentThemeId = pickNextInPool(pool, cur && pool.includes(cur) ? cur : pool[0]!);
  s().cycleLastAdvance = Date.now();
  void opts.save();
  applyResolvedCycleTheme(true);
}

/** Cycle Now: moves the rotation on. Day/Night has no rotation to move. */
export function advanceCycleNow(): void {
  if (s().theme !== "cycle" || s().cycleTrigger === "dayNight") return;
  advanceCyclePointer();
}

const UNIT_MS: Record<string, number> = { seconds: 1000, minutes: 60_000, hours: 3_600_000, days: 86_400_000 };

function cycleIntervalMs(): number {
  return Math.max(1, s().cycleIntervalAmount || 1) * (UNIT_MS[s().cycleIntervalUnit] ?? UNIT_MS.hours!);
}

let cycleTimer: ReturnType<typeof setTimeout> | null = null;

/** The After Time Passes timer, anchored on the stored last move, so it
 *  counts across closing the app. Past due at launch, it moves once, not
 *  once for every interval missed. */
function rescheduleCycleTimer(): void {
  if (cycleTimer !== null) clearTimeout(cycleTimer);
  cycleTimer = null;
  if (s().theme !== "cycle" || s().cycleTrigger !== "time") return;
  if (!s().cycleLastAdvance) {
    s().cycleLastAdvance = Date.now();
    void opts.save();
  }
  const remaining = cycleIntervalMs() - (Date.now() - s().cycleLastAdvance);
  if (remaining <= 0) {
    advanceCyclePointer();
    rescheduleCycleTimer();
    return;
  }
  cycleTimer = setTimeout(() => {
    advanceCyclePointer();
    rescheduleCycleTimer();
  }, remaining);
}

/** The longest Day/Night waits between checks, so a PC asleep across the
 *  switch, or a clock that jumps, is caught within minutes. */
const DAY_NIGHT_MAX_WAIT_MS = 5 * 60 * 1000;
let dayNightTimer: ReturnType<typeof setTimeout> | null = null;

function rescheduleDayNightTimer(): void {
  if (dayNightTimer !== null) clearTimeout(dayNightTimer);
  dayNightTimer = null;
  if (s().theme !== "cycle" || s().cycleTrigger !== "dayNight") return;
  const now = new Date();
  const next = nextDayNightSwitch(s(), now);
  const untilEdge = next ? next.getTime() - now.getTime() : DAY_NIGHT_MAX_WAIT_MS;
  dayNightTimer = setTimeout(
    () => {
      applyResolvedCycleTheme();
      rescheduleDayNightTimer();
    },
    Math.max(1000, Math.min(untilEdge, DAY_NIGHT_MAX_WAIT_MS)),
  );
}

/** Whether this session has had its one On Startup move. Set on the first
 *  activation whatever the trigger, so picking On Startup mid-session never
 *  moves the rotation by surprise. */
let cycleActivatedOnce = false;

/** Paints what Cycle should show and starts its timers. Safe to call again
 *  whenever a Cycle setting changes. */
function activateCycleTheme(): void {
  paintedHolidayId = null;
  const first = !cycleActivatedOnce;
  cycleActivatedOnce = true;
  if (first && s().cycleTrigger === "onStartup") advanceCyclePointer();
  else applyResolvedCycleTheme(true);
  rescheduleCycleTimer();
  rescheduleDayNightTimer();
  ensureHolidayOverrideWatch();
}

/* =============================================================================
   USING THE APP: Regenerative Random and Cycle's interaction triggers
   On Click moves Cycle on any mouse press. On Interaction, like Regenerative
   Random, counts button presses, Enter or Escape in a field, and checkbox,
   radio and list changes. Closing or going back never counts, and neither do
   the theme settings themselves. Capture phase, so a handler that stops the
   event can't hide it.
============================================================================= */

/** The theme settings' own controls, which never count as using the app. */
const THEME_CONTROLS = "#themePickerCyclePane, #themePickerRandomPane";

let lastCycleInteraction = 0;

function tryAdvanceFromInteraction(): void {
  if (s().theme !== "cycle") return;
  const now = Date.now();
  if (now - lastCycleInteraction < 80) return;
  lastCycleInteraction = now;
  advanceCyclePointer();
}

function installInteractionTriggers(): void {
  const skip = (el: Element | null): boolean => !!el?.closest(`${THEME_CONTROLS}, ${opts.notInteractions}`);
  const isField = (el: Element | null): boolean => !!el?.matches("input, textarea, select");
  const isChoice = (el: Element | null): boolean =>
    !!el?.matches('input[type="checkbox"], input[type="radio"], select');

  document.addEventListener(
    "mousedown",
    (e) => {
      if (s().cycleTrigger === "click" && !skip(e.target as Element)) tryAdvanceFromInteraction();
    },
    true,
  );
  document.addEventListener(
    "click",
    (e) => {
      const btn = (e.target as Element | null)?.closest("button") ?? null;
      if (!btn || skip(btn)) return;
      maybeRegenerateRandom();
      if (s().cycleTrigger === "everything") tryAdvanceFromInteraction();
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Enter" && e.key !== "Escape") return;
      const target = e.target as Element | null;
      if (!isField(target) || skip(target)) return;
      maybeRegenerateRandom();
      if (s().cycleTrigger === "everything") tryAdvanceFromInteraction();
    },
    true,
  );
  document.addEventListener(
    "change",
    (e) => {
      const el = e.target as Element | null;
      if (!isChoice(el) || skip(el)) return;
      maybeRegenerateRandom();
      if (s().cycleTrigger === "everything") tryAdvanceFromInteraction();
    },
    true,
  );
}

/* =============================================================================
   ANIMATIONS
============================================================================= */

let reducedMotion = false;

/** Follows the system's "reduce motion" setting. While it's on, no theme
 *  animates, whatever the switches say: the accessibility standard asks
 *  for that, and the Preferences tab says why. */
function watchReducedMotion(): void {
  const mq = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  if (!mq) return;
  reducedMotion = mq.matches;
  mq.addEventListener?.("change", (e) => {
    reducedMotion = e.matches;
    applyThemeEffect();
    for (const fn of listeners) fn();
  });
}

/** Whether the system asks for less motion. */
export function systemReducesMotion(): boolean {
  return reducedMotion;
}

/** Whether a theme's animation is switched on: the master switch, then its
 *  own. A theme with no animation answers true and simply has none. */
export function isThemeAnimationEnabled(themeId: string): boolean {
  if (!s().themeAnimations) return false;
  return !s().themeAnimationsOff.includes(themeId);
}

/** Whether a theme's animation may run now: switched on, and the system
 *  not asking for less motion. */
function mayAnimate(themeId: string): boolean {
  return !reducedMotion && isThemeAnimationEnabled(themeId);
}

/** The theme actually on screen: Cycle's pick, an override's holiday, or
 *  the chosen theme. */
export function paintedThemeId(): string {
  if (s().theme === "cycle") return lastAppliedCycleThemeId ?? resolveActiveCycleThemeId();
  return paintedHolidayId ?? s().theme;
}

/** Whether the theme on screen has an animation running now. */
export function isThemeEffectRunning(): boolean {
  if (runningThemeEffect() !== null) return true;
  const painted = paintedThemeId();
  return ANIMATED_THEMES.some((t) => t.css && t.id === painted) && mayAnimate(painted);
}

/** Starts or stops the animation for the theme on screen. */
function applyThemeEffect(): void {
  const id = paintedThemeId();
  document.body?.classList.toggle(ANIMATIONS_OFF_CLASS, !mayAnimate(id));
  if (!mayAnimate(id)) {
    stopThemeEffect();
    return;
  }
  startThemeEffect(id);
}

/** Re-runs the animation decision after a switch changes. */
export function refreshThemeEffect(): void {
  announce();
}

/* =============================================================================
   THE BROWSER'S OWN CONTROLS
   A date field's calendar button, the calendar it opens and a list's
   drop-down are drawn by the browser, and the only say over them is telling
   it whether the page is light or dark (color-scheme). Left alone it assumes
   light, which drew a dark icon on a dark field in most themes. The answer
   is measured, not listed, so Random and custom themes get it right too.
============================================================================= */

/** Below this the input background counts as dark (relative luminance). */
const DARK_INPUT_LUMINANCE = 0.18;

let schemeProbe: HTMLElement | null = null;

/** The input background as the browser resolves it, read off a real
 *  element so the browser does the parsing of whatever the theme wrote. */
function resolvedInputBackground(): string | null {
  if (!document.body) return null;
  if (!schemeProbe) {
    schemeProbe = document.createElement("div");
    schemeProbe.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;pointer-events:none";
    schemeProbe.setAttribute("aria-hidden", "true");
    document.body.appendChild(schemeProbe);
  }
  schemeProbe.style.background = "var(--color-input-bg)";
  return getComputedStyle(schemeProbe).backgroundColor;
}

/** WCAG relative luminance of an "rgb(r, g, b)" string, 0 to 1. */
export function luminanceOf(rgb: string): number {
  const m = rgb.match(/\d+(?:\.\d+)?/g);
  if (!m || m.length < 3) return 1;
  const toLinear = (n: number): number => {
    const v = Math.min(255, Math.max(0, n)) / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(parseFloat(m[0]!)) + 0.7152 * toLinear(parseFloat(m[1]!)) + 0.0722 * toLinear(parseFloat(m[2]!));
}

/** Tells the browser which way the painted theme goes. Writes only when
 *  the answer changed. */
export function syncColorScheme(): void {
  const background = resolvedInputBackground();
  if (background === null) return;
  const scheme = luminanceOf(background) < DARK_INPUT_LUMINANCE ? "dark" : "light";
  const root = document.documentElement;
  if (root.style.colorScheme !== scheme) root.style.colorScheme = scheme;
}

let schemeSyncQueued = false;

/** The same, on the next frame, once a swapped sheet has applied. Several
 *  calls in one frame are one sync. */
export function scheduleColorSchemeSync(): void {
  if (schemeSyncQueued) return;
  schemeSyncQueued = true;
  requestAnimationFrame(() => {
    schemeSyncQueued = false;
    syncColorScheme();
  });
}

/* =============================================================================
   STARTUP AND CHOOSING
============================================================================= */

/**
 * Loads the custom themes and paints the chosen theme. Call once, after the
 * app's settings have loaded.
 *
 * A chosen theme that names nothing (not a theme, not Random, Custom or
 * Cycle) is reset to the default and saved, so it doesn't stay broken on
 * disk with no tile highlighted. Only the chosen theme: a Day/Night pick may
 * name a custom theme that's merely absent, and is resolved safely when
 * painted. With Custom chosen, the custom theme in use is the first saved
 * one.
 */
export async function startThemes(): Promise<void> {
  await loadCustomThemes();
  const stored = s().theme;
  if (!THEME_SENTINELS.includes(stored) && !isKnownBuiltinTheme(stored)) {
    opts.warn(`[theme] stored theme ${JSON.stringify(stored)} does not exist, resetting to ${JSON.stringify(DEFAULT_THEME_ID)}`);
    s().theme = DEFAULT_THEME_ID;
    await opts.save();
  }
  if (s().theme === "custom" && (!activeCustomId || !findCustomTheme(activeCustomId))) {
    activeCustomId = customThemes()[0]?.id ?? null;
  }
  applyTheme(s().theme);
  for (const fn of listeners) fn();
}

/** Makes `themeId` (a built-in theme, "random", "custom" or "cycle") the
 *  chosen theme, paints it and saves. */
export function chooseTheme(themeId: string): void {
  if (s().theme === "random" && themeId !== "random") localStorage.removeItem(opts.persistentPaletteKey);
  if (s().theme === "custom" && themeId !== "custom") clearCustomTheme();
  s().theme = themeId;
  applyTheme(themeId);
  void opts.save();
  for (const fn of listeners) fn();
}

/** Makes a saved custom theme the chosen theme. */
export function chooseCustomTheme(id: string): void {
  activeCustomId = id;
  chooseTheme("custom");
}

/** Saves a theme setting the picker changed, repaints and tells listeners. */
export function commitThemeSetting(repaint = true): void {
  if (repaint) applyTheme(s().theme);
  void opts.save();
  for (const fn of listeners) fn();
}

/** The name of a theme: a built-in one's label, a custom one's name,
 *  Random, Cycle, or the custom theme in use for "custom". */
export function themeDisplayName(themeId: string): string {
  if (themeId === "random") return "Random";
  if (themeId === "cycle") return "Cycle";
  if (themeId === "custom") {
    return (activeCustomId && findCustomTheme(activeCustomId)?.name) || "Custom";
  }
  return builtinThemeLabel(themeId) ?? findCustomTheme(themeId)?.name ?? themeId;
}

/** The app's theme settings. For the picker and editor. */
export function themeSettings(): ThemeSettings {
  return s();
}

/** Saves the app's settings. For the picker and editor. */
export function saveThemeSettings(): void | Promise<void> {
  return opts.save();
}
