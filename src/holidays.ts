/* =============================================================================
   HOLIDAY DATES AND THE DAY/NIGHT CLOCK
   -----------------------------------------------------------------------------
   The date and time arithmetic behind Holiday Overrides, Cycle's "Restrict to
   Holiday Season" and Cycle's "By Time of Day" mode. Pure functions of a date
   and the settings they need, so every one can be checked against fixed
   dates. Moved from Swiss RB Knife's cycle-theme.ts.

   Each Holiday theme has two windows: the day itself, and its whole season
   (the "Full Holiday Season" setting). Mardi Gras and Thanksgiving move every
   year, so theirs are worked out rather than listed.
   ========================================================================== */

import { holidayThemeIds } from "./themes.ts";
import { clockToMinutes, DEFAULT_THEME_SETTINGS } from "./theme-settings.ts";

interface HolidayWindow {
  startMonth: number;
  startDay: number;
  endMonth: number;
  endDay: number;
}

/** The day itself. */
const HOLIDAY_WINDOWS_TIGHT: Record<string, HolidayWindow> = {
  valentine: { startMonth: 2, startDay: 14, endMonth: 2, endDay: 14 },
  rainbow: { startMonth: 6, startDay: 1, endMonth: 6, endDay: 30 }, // Pride Month
  patriot: { startMonth: 7, startDay: 4, endMonth: 7, endDay: 4 },
  halloween: { startMonth: 10, startDay: 31, endMonth: 10, endDay: 31 },
  christmas: { startMonth: 12, startDay: 24, endMonth: 12, endDay: 26 },
};

/** The whole season. */
const HOLIDAY_WINDOWS_WIDE: Record<string, HolidayWindow> = {
  valentine: { startMonth: 2, startDay: 12, endMonth: 2, endDay: 15 },
  rainbow: { startMonth: 6, startDay: 1, endMonth: 6, endDay: 30 },
  patriot: { startMonth: 7, startDay: 1, endMonth: 7, endDay: 7 },
  halloween: { startMonth: 10, startDay: 1, endMonth: 10, endDay: 31 },
  christmas: { startMonth: 12, startDay: 1, endMonth: 12, endDay: 26 },
};

function isWithinMonthDayRange(now: Date, win: HolidayWindow): boolean {
  const val = (now.getMonth() + 1) * 100 + now.getDate();
  return val >= win.startMonth * 100 + win.startDay && val <= win.endMonth * 100 + win.endDay;
}

/** Easter Sunday (the Meeus/Jones/Butcher method, Gregorian calendar). */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

/** Fat Tuesday: 47 days before Easter. */
export function mardiGras(year: number): Date {
  const d = easterSunday(year);
  d.setDate(d.getDate() - 47);
  return d;
}

/** US Thanksgiving: the fourth Thursday of November. */
export function thanksgiving(year: number): Date {
  const nov1 = new Date(year, 10, 1);
  const firstThursday = 1 + ((4 - nov1.getDay() + 7) % 7);
  return new Date(year, 10, firstThursday + 21);
}

const sameDay = (a: Date, b: Date): boolean => a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const dateOnly = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Whether `themeId`'s holiday is on at `now`. Mardi Gras's season is
 *  Epiphany (January 6) to Fat Tuesday; Thanksgiving's is November 1 to the
 *  day. A theme that isn't a holiday is never on. */
export function isHolidayActive(themeId: string, now: Date, fullSeason: boolean): boolean {
  if (themeId === "mardi-gras" || themeId === "thanksgiving") {
    const year = now.getFullYear();
    const day = themeId === "mardi-gras" ? mardiGras(year) : thanksgiving(year);
    if (!fullSeason) return sameDay(now, day);
    const start = themeId === "mardi-gras" ? new Date(year, 0, 6) : new Date(year, 10, 1);
    const today = dateOnly(now);
    return today >= start && today <= day;
  }
  const win = (fullSeason ? HOLIDAY_WINDOWS_WIDE : HOLIDAY_WINDOWS_TIGHT)[themeId];
  return win ? isWithinMonthDayRange(now, win) : false;
}

/** The Holiday theme on at `now`, if any, in calendar order. No two windows
 *  overlap, so the order never actually decides anything. */
export function activeHolidayThemeId(now: Date, fullSeason: boolean): string | null {
  for (const id of holidayThemeIds()) {
    if (isHolidayActive(id, now, fullSeason)) return id;
  }
  return null;
}

/** The last day (inclusive) that `themeId`'s window, as it stands at `now`,
 *  keeps it on. Only meaningful while that holiday is the one on. */
export function holidayEndDate(themeId: string, now: Date, fullSeason: boolean): Date | null {
  const year = now.getFullYear();
  if (themeId === "mardi-gras") return mardiGras(year);
  if (themeId === "thanksgiving") return thanksgiving(year);
  const win = (fullSeason ? HOLIDAY_WINDOWS_WIDE : HOLIDAY_WINDOWS_TIGHT)[themeId];
  return win ? new Date(year, win.endMonth - 1, win.endDay) : null;
}

/* -----------------------------------------------------------------------------
   The Day/Night clock. Everything is worked out from the time now rather than
   stored, so closing the app, sleeping the PC or changing the clock can't
   leave it on the wrong side. The window may wrap midnight (a day of 20:00 to
   06:00 is allowed), so every comparison has a wrapped branch.
----------------------------------------------------------------------------- */

const MINUTES_PER_DAY = 24 * 60;

export interface DayWindow {
  cycleDayStart: string;
  cycleDayEnd: string;
}

function windowMinutes(w: DayWindow): [number, number] {
  return [
    clockToMinutes(w.cycleDayStart) ?? clockToMinutes(DEFAULT_THEME_SETTINGS.cycleDayStart)!,
    clockToMinutes(w.cycleDayEnd) ?? clockToMinutes(DEFAULT_THEME_SETTINGS.cycleDayEnd)!,
  ];
}

/** Whether `now` is inside the day window. Equal ends can't be entered any
 *  more, but if they reach here they read as day all day. */
export function isDaytime(w: DayWindow, now: Date): boolean {
  const [start, end] = windowMinutes(w);
  if (start === end) return true;
  const mins = now.getHours() * 60 + now.getMinutes();
  return start < end ? mins >= start && mins < end : mins >= start || mins < end;
}

/** When the window next flips, or null while it covers the whole day. */
export function nextDayNightSwitch(w: DayWindow, now: Date): Date | null {
  const [start, end] = windowMinutes(w);
  if (start === end) return null;
  const mins = now.getHours() * 60 + now.getMinutes();
  const until = (edge: number): number => {
    const delta = edge - mins;
    return delta > 0 ? delta : delta + MINUTES_PER_DAY;
  };
  const at = new Date(now);
  at.setSeconds(0, 0);
  at.setMinutes(at.getMinutes() + Math.min(until(start), until(end)));
  return at;
}
