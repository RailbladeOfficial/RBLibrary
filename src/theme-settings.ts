/* =============================================================================
   THEME SETTINGS
   -----------------------------------------------------------------------------
   The settings the themes keep: which theme is chosen, how Random and Cycle
   behave, Holiday Overrides and the animations. They live in the app's own
   settings file, next to its other settings, under these names. The names
   are the ones Swiss RB Knife has always stored (the cycle* prefix on the
   Holiday Override keys is history, kept so no settings file needs moving).

   normalizeThemeSettings() is how an app reads them back: whatever the file
   held, it returns a full, valid set. Moved from Swiss RB Knife's shell.ts.
   ========================================================================== */

import { DEFAULT_THEME_ID, migrateThemeId } from "./themes.ts";

export type CycleTrigger = "onStartup" | "time" | "everything" | "click" | "dayNight";
export type CycleIntervalUnit = "seconds" | "minutes" | "hours" | "days";

export interface ThemeSettings {
  /** A built-in theme id, or "random", "custom" or "cycle". */
  theme: string;
  /** Random keeps one palette (true) or rolls a new one as the app is used. */
  randomPersistent: boolean;
  /** Random's palettes are built to go together (true) or anything goes. */
  randomHarmonized: boolean;
  /** Cycle walks its themes in order, or jumps to a random other one. */
  cycleOrder: "sequential" | "random";
  /** What moves Cycle on: each launch, a timer, any interaction, any click,
   *  or the time of day (two themes, no rotation). */
  cycleTrigger: CycleTrigger;
  cycleIntervalAmount: number;
  cycleIntervalUnit: CycleIntervalUnit;
  /** Saved custom themes join Cycle's rotation. */
  cycleIncludeCustom: boolean;
  /** On a Holiday theme's date, that theme is shown whatever is chosen. */
  cycleHolidayOverride: boolean;
  /** Holiday themes stay out of Cycle's rotation except on their dates. */
  cycleHolidaySeasonOnly: boolean;
  /** A holiday's dates are its whole season rather than the day itself. */
  cycleHolidayFullSeason: boolean;
  /** Where Cycle's rotation is. */
  cycleCurrentThemeId: string;
  /** When Cycle last moved on (ms since 1970), the timer's anchor. */
  cycleLastAdvance: number;
  cycleDayThemeId: string;
  cycleNightThemeId: string;
  /** "HH:MM", 24-hour. Day runs from start to end and may cross midnight. */
  cycleDayStart: string;
  cycleDayEnd: string;
  /** The master switch for every theme animation. */
  themeAnimations: boolean;
  /** Themes whose animation is switched off on its own. */
  themeAnimationsOff: string[];
}

export const DEFAULT_THEME_SETTINGS: Readonly<ThemeSettings> = Object.freeze({
  theme: DEFAULT_THEME_ID,
  randomPersistent: true,
  randomHarmonized: true,
  cycleOrder: "sequential",
  cycleTrigger: "click",
  cycleIntervalAmount: 1,
  cycleIntervalUnit: "hours",
  cycleIncludeCustom: false,
  cycleHolidayOverride: false,
  cycleHolidaySeasonOnly: false,
  cycleHolidayFullSeason: false,
  cycleCurrentThemeId: "",
  cycleLastAdvance: 0,
  cycleDayThemeId: "light",
  cycleNightThemeId: "dark",
  cycleDayStart: "07:00",
  cycleDayEnd: "19:00",
  themeAnimations: true,
  themeAnimationsOff: [] as string[],
} satisfies ThemeSettings);

/** Every key this module owns, so an app can pick them out of its settings. */
export const THEME_SETTING_KEYS = Object.keys(DEFAULT_THEME_SETTINGS) as (keyof ThemeSettings)[];

const CYCLE_TRIGGERS: readonly CycleTrigger[] = ["onStartup", "time", "everything", "click", "dayNight"];
const INTERVAL_UNITS: readonly CycleIntervalUnit[] = ["seconds", "minutes", "hours", "days"];

/** The shortest day or night the Day/Night window may leave. Equal times
 *  would be no switch at all; half an hour still allows a short evening
 *  theme. */
export const MIN_DAY_NIGHT_SPAN_MINUTES = 30;

const MINUTES_PER_DAY = 24 * 60;

/** Whether a value is an "HH:MM" 24-hour time, the form a time field uses. */
export function isClockTime(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** "HH:MM" to minutes after midnight, or null if it isn't one. */
export function clockToMinutes(value: string): number | null {
  if (!isClockTime(value)) return null;
  const [h, m] = value.split(":");
  return Number(h) * 60 + Number(m);
}

/** Whether a Day/Night window leaves at least MIN_DAY_NIGHT_SPAN_MINUTES of
 *  both day and night, measured round the clock because it may wrap
 *  midnight (07:00 to 06:40 is a 20-minute night). */
export function isValidDayNightWindow(start: string, end: string): boolean {
  const s = clockToMinutes(start);
  const e = clockToMinutes(end);
  if (s === null || e === null) return false;
  const day = (e - s + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const night = MINUTES_PER_DAY - day;
  return day >= MIN_DAY_NIGHT_SPAN_MINUTES && night >= MIN_DAY_NIGHT_SPAN_MINUTES;
}

/** Cycle's interval, kept at 10 or more when it counts seconds (anything
 *  faster is a strobe) and 1 or more otherwise. */
export function clampCycleIntervalAmount(amount: number, unit: CycleIntervalUnit): number {
  return Math.max(unit === "seconds" ? 10 : 1, amount);
}

/**
 * A full, valid set of theme settings from whatever was stored.
 *
 * Each key that's missing or the wrong shape gets its default, so a hand-edited
 * or older settings file can't feed the themes nonsense. Renamed theme ids are
 * brought up to date in every key that holds one. Ids are not checked against
 * the theme list here, because a Day/Night pick may name a custom theme, and
 * custom themes load after settings; they're resolved safely when painted.
 *
 * `raw` is the app's settings object, or anything at all.
 */
export function normalizeThemeSettings(raw: unknown): ThemeSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_THEME_SETTINGS;
  const bool = (key: keyof ThemeSettings): boolean =>
    typeof r[key] === "boolean" ? (r[key] as boolean) : (d[key] as boolean);
  const id = (key: keyof ThemeSettings, allowEmpty: boolean): string => {
    const v = r[key];
    if (typeof v !== "string" || (!allowEmpty && !v)) return d[key] as string;
    return migrateThemeId(v);
  };

  const unit = INTERVAL_UNITS.includes(r.cycleIntervalUnit as CycleIntervalUnit)
    ? (r.cycleIntervalUnit as CycleIntervalUnit)
    : d.cycleIntervalUnit;
  const amount =
    typeof r.cycleIntervalAmount === "number" && r.cycleIntervalAmount > 0
      ? r.cycleIntervalAmount
      : d.cycleIntervalAmount;

  const out: ThemeSettings = {
    theme: id("theme", true),
    randomPersistent: bool("randomPersistent"),
    randomHarmonized: bool("randomHarmonized"),
    cycleOrder: r.cycleOrder === "sequential" || r.cycleOrder === "random" ? r.cycleOrder : d.cycleOrder,
    cycleTrigger: CYCLE_TRIGGERS.includes(r.cycleTrigger as CycleTrigger)
      ? (r.cycleTrigger as CycleTrigger)
      : d.cycleTrigger,
    cycleIntervalAmount: clampCycleIntervalAmount(amount, unit),
    cycleIntervalUnit: unit,
    cycleIncludeCustom: bool("cycleIncludeCustom"),
    cycleHolidayOverride: bool("cycleHolidayOverride"),
    // The old name for this one, from when it only applied with the override on.
    cycleHolidaySeasonOnly:
      typeof r.cycleHolidaySeasonOnly === "boolean"
        ? r.cycleHolidaySeasonOnly
        : typeof r.cycleHolidayExclusive === "boolean"
          ? r.cycleHolidayExclusive
          : d.cycleHolidaySeasonOnly,
    cycleHolidayFullSeason: bool("cycleHolidayFullSeason"),
    cycleCurrentThemeId: id("cycleCurrentThemeId", true),
    cycleLastAdvance: typeof r.cycleLastAdvance === "number" ? r.cycleLastAdvance : d.cycleLastAdvance,
    cycleDayThemeId: id("cycleDayThemeId", false),
    cycleNightThemeId: id("cycleNightThemeId", false),
    cycleDayStart: isClockTime(r.cycleDayStart) ? r.cycleDayStart : d.cycleDayStart,
    cycleDayEnd: isClockTime(r.cycleDayEnd) ? r.cycleDayEnd : d.cycleDayEnd,
    themeAnimations: bool("themeAnimations"),
    // Strings only: anything else would never match and never say why.
    themeAnimationsOff: Array.isArray(r.themeAnimationsOff)
      ? r.themeAnimationsOff.filter((x): x is string => typeof x === "string")
      : [],
  };

  // Checked as a pair, and both edges go back together: half of a rejected
  // window is just a different wrong window.
  if (!isValidDayNightWindow(out.cycleDayStart, out.cycleDayEnd)) {
    out.cycleDayStart = d.cycleDayStart;
    out.cycleDayEnd = d.cycleDayEnd;
  }
  return out;
}
