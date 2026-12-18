/* =============================================================================
   THE THEME LIST, THEME SETTINGS, HOLIDAY DATES AND RANDOM PALETTES
   -----------------------------------------------------------------------------
   The parts of the themes that are pure: no page needed. Most of these moved
   from Swiss RB Knife's checks (theme-ids, cycle-theme) with the code, and
   keep their names, which say what the user would have seen go wrong.

   The holiday dates matter beyond the app: the Railblade website copies them
   (#291), so a change nobody meant would leave the two disagreeing.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  BASE_THEME_ID,
  DEFAULT_THEME_ID,
  THEME_SENTINELS,
  THEME_GROUPS,
  THEME_VARIABLES,
  ANIMATED_THEMES,
  migrateThemeId,
  resolveThemeId,
  isKnownBuiltinTheme,
  builtinThemeLabel,
} from "../src/themes.ts";
import {
  DEFAULT_THEME_SETTINGS,
  THEME_SETTING_KEYS,
  normalizeThemeSettings,
  isValidDayNightWindow,
  clampCycleIntervalAmount,
} from "../src/theme-settings.ts";
import {
  activeHolidayThemeId,
  holidayEndDate,
  mardiGras,
  thanksgiving,
  easterSunday,
  isDaytime,
  nextDayNightSwitch,
} from "../src/holidays.ts";
import { generateRandomPalette, generateChaoticPalette } from "../src/random-palette.ts";

const THEMES_DIR = path.join(import.meta.dirname, "..", "themes");
const sheets = new Set(fs.readdirSync(THEMES_DIR).filter((f) => f.endsWith(".css")).map((f) => f.slice(0, -4)));
const allIds = THEME_GROUPS.flatMap((g) => g.themes.map((t) => t.id));

/* ---------------------------------------------------------------------------
   The theme list
--------------------------------------------------------------------------- */

test("every theme in the list has a sheet, and every sheet is in the list", () => {
  for (const id of allIds) assert.ok(sheets.has(id), `${id} is listed but themes/${id}.css is missing`);
  for (const id of sheets) {
    if (id === BASE_THEME_ID) continue;
    assert.ok(allIds.includes(id), `themes/${id}.css exists but no tab lists it`);
  }
});

test("no theme is listed twice", () => {
  assert.equal(new Set(allIds).size, allIds.length);
});

test("the Special tab stays in alphabetical order", () => {
  const labels = THEME_GROUPS.find((g) => g.tab === "special").themes.map((t) => t.label);
  assert.deepEqual(labels, [...labels].sort((a, b) => a.localeCompare(b)));
});

test("Dark is the default and comes first, so Cycle starts there", () => {
  assert.equal(DEFAULT_THEME_ID, "dark");
  assert.equal(THEME_GROUPS[0].themes[0].id, "dark");
});

test("every animated theme is a real theme", () => {
  for (const a of ANIMATED_THEMES) assert.ok(isKnownBuiltinTheme(a.id), `${a.id} is not a theme`);
});

test("the theme list file imports nothing", () => {
  const src = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "themes.ts"), "utf8");
  assert.equal([...src.matchAll(/^\s*import\s/gm)].length, 0, "themes.ts must not import anything");
});

test("a theme name that does not exist falls back instead of showing an unstyled app", () => {
  for (const junk of ["", "   ", "nonsense", "Dark", "DARK", "../../etc/passwd", "theme.css"]) {
    assert.equal(resolveThemeId(junk), DEFAULT_THEME_ID, `${JSON.stringify(junk)} should fall back`);
  }
});

test("a renamed theme still opens on the theme it became", () => {
  assert.equal(resolveThemeId("default"), "midnight-blue");
  assert.equal(resolveThemeId("midnight"), "void");
  for (const from of ["default", "midnight"]) assert.ok(isKnownBuiltinTheme(migrateThemeId(from)));
});

test("a normal theme name is left exactly as-is", () => {
  for (const id of allIds) assert.equal(resolveThemeId(id), id);
  assert.equal(resolveThemeId(BASE_THEME_ID), BASE_THEME_ID);
});

test("Random, Custom and Cycle are modes, not theme names", () => {
  assert.deepEqual([...THEME_SENTINELS].sort(), ["custom", "cycle", "random"]);
  for (const s of THEME_SENTINELS) {
    assert.equal(isKnownBuiltinTheme(s), false);
    assert.equal(migrateThemeId(s), s, `${s} must pass through renames untouched`);
  }
});

test("whatever the fallback resolves to actually exists on disk", () => {
  assert.ok(sheets.has(DEFAULT_THEME_ID));
  assert.ok(sheets.has(BASE_THEME_ID));
});

test("built-in themes have names; anything else has none", () => {
  assert.equal(builtinThemeLabel("retro-electric"), "Retro-Electric");
  assert.equal(builtinThemeLabel("random"), undefined);
});

/* ---------------------------------------------------------------------------
   Theme settings
--------------------------------------------------------------------------- */

test("nothing stored gives the defaults", () => {
  for (const raw of [undefined, null, 42, "x", {}]) {
    assert.deepEqual(normalizeThemeSettings(raw), { ...DEFAULT_THEME_SETTINGS, themeAnimationsOff: [] });
  }
});

test("every setting has a default and a key", () => {
  assert.equal(THEME_SETTING_KEYS.length, 19);
  for (const k of THEME_SETTING_KEYS) assert.ok(k in DEFAULT_THEME_SETTINGS);
});

test("good stored values are kept", () => {
  const stored = {
    theme: "cycle", randomPersistent: false, randomHarmonized: false, cycleOrder: "random",
    cycleTrigger: "dayNight", cycleIntervalAmount: 5, cycleIntervalUnit: "minutes",
    cycleIncludeCustom: true, cycleHolidayOverride: true, cycleHolidaySeasonOnly: true,
    cycleHolidayFullSeason: true, cycleCurrentThemeId: "neon", cycleLastAdvance: 123,
    cycleDayThemeId: "abc123", cycleNightThemeId: "void", cycleDayStart: "20:00", cycleDayEnd: "06:00",
    themeAnimations: false, themeAnimationsOff: ["christmas"],
  };
  assert.deepEqual(normalizeThemeSettings(stored), stored);
});

test("wrong shapes fall back one key at a time", () => {
  const s = normalizeThemeSettings({
    theme: 7, randomPersistent: "yes", cycleOrder: "backwards", cycleTrigger: "never",
    cycleIntervalUnit: "weeks", cycleIntervalAmount: -3, cycleDayStart: "25:00",
    themeAnimationsOff: ["halo", 4, null], cycleDayThemeId: "",
  });
  assert.equal(s.theme, "dark");
  assert.equal(s.randomPersistent, true);
  assert.equal(s.cycleOrder, "sequential");
  assert.equal(s.cycleTrigger, "click");
  assert.equal(s.cycleIntervalUnit, "hours");
  assert.equal(s.cycleIntervalAmount, 1);
  assert.equal(s.cycleDayStart, "07:00");
  assert.deepEqual(s.themeAnimationsOff, ["halo"]);
  assert.equal(s.cycleDayThemeId, "light");
});

test("renamed theme ids are updated in every key that holds one", () => {
  const s = normalizeThemeSettings({
    theme: "default", cycleCurrentThemeId: "midnight", cycleDayThemeId: "default", cycleNightThemeId: "midnight",
  });
  assert.deepEqual([s.theme, s.cycleCurrentThemeId, s.cycleDayThemeId, s.cycleNightThemeId],
    ["midnight-blue", "void", "midnight-blue", "void"]);
});

test("the old name for Restrict to Holiday Season is still read", () => {
  assert.equal(normalizeThemeSettings({ cycleHolidayExclusive: true }).cycleHolidaySeasonOnly, true);
  assert.equal(normalizeThemeSettings({ cycleHolidayExclusive: true, cycleHolidaySeasonOnly: false }).cycleHolidaySeasonOnly, false);
});

test("Cycle can't be set faster than every 10 seconds", () => {
  assert.equal(normalizeThemeSettings({ cycleIntervalUnit: "seconds", cycleIntervalAmount: 2 }).cycleIntervalAmount, 10);
  assert.equal(clampCycleIntervalAmount(2, "minutes"), 2);
});

test("a Day/Night window with too little day or night goes back to 07:00 to 19:00, both ends", () => {
  for (const [start, end] of [["07:00", "07:00"], ["07:00", "07:20"], ["07:00", "06:40"]]) {
    assert.equal(isValidDayNightWindow(start, end), false, `${start}-${end}`);
    const s = normalizeThemeSettings({ cycleDayStart: start, cycleDayEnd: end });
    assert.deepEqual([s.cycleDayStart, s.cycleDayEnd], ["07:00", "19:00"]);
  }
  assert.equal(isValidDayNightWindow("20:00", "20:30"), true);
  assert.equal(isValidDayNightWindow("20:00", "06:00"), true);
});

/* ---------------------------------------------------------------------------
   Holiday dates
--------------------------------------------------------------------------- */

const on = (full, y, m, d) => activeHolidayThemeId(new Date(y, m - 1, d, 12), full);

test("Full Holiday Season: Valentine runs Feb 12 to 15", () => {
  // 2027: Fat Tuesday is Feb 9, so Mardi Gras is over before Valentine starts.
  assert.notEqual(on(true, 2027, 2, 11), "valentine");
  assert.equal(on(true, 2027, 2, 12), "valentine");
  assert.equal(on(true, 2027, 2, 15), "valentine");
  assert.notEqual(on(true, 2027, 2, 16), "valentine");
});

test("Full Holiday Season: Jun 30 is Rainbow, and Patriot runs Jul 1 to 7", () => {
  assert.equal(on(true, 2027, 6, 30), "rainbow");
  assert.equal(on(true, 2027, 7, 1), "patriot");
  assert.equal(on(true, 2027, 7, 7), "patriot");
  assert.equal(on(true, 2027, 7, 8), null);
});

test("one day only: Valentine is Feb 14 and Patriot is Jul 4", () => {
  assert.equal(on(false, 2027, 2, 13), null);
  assert.equal(on(false, 2027, 2, 14), "valentine");
  assert.equal(on(false, 2027, 2, 15), null);
  assert.equal(on(false, 2027, 7, 3), null);
  assert.equal(on(false, 2027, 7, 4), "patriot");
  assert.equal(on(false, 2027, 7, 5), null);
});

test("Valentine wins its days over a late Mardi Gras season", () => {
  // 2029: Fat Tuesday is Feb 13, so the Carnival season covers Feb 12 and 13.
  assert.equal(on(true, 2029, 2, 11), "mardi-gras");
  assert.equal(on(true, 2029, 2, 12), "valentine");
  assert.equal(on(true, 2029, 2, 13), "valentine");
});

test("Easter, Fat Tuesday and Thanksgiving land on their real dates", () => {
  const ymd = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];
  assert.deepEqual(ymd(easterSunday(2027)), [2027, 3, 28]);
  assert.deepEqual(ymd(mardiGras(2027)), [2027, 2, 9]);
  assert.deepEqual(ymd(mardiGras(2026)), [2026, 2, 17]);
  assert.deepEqual(ymd(thanksgiving(2026)), [2026, 11, 26]);
  assert.deepEqual(ymd(thanksgiving(2027)), [2027, 11, 25]);
});

test("Mardi Gras and Thanksgiving seasons run up to the day itself", () => {
  assert.equal(on(true, 2027, 1, 5), null);
  assert.equal(on(true, 2027, 1, 6), "mardi-gras");
  assert.equal(on(true, 2027, 2, 10), null);
  assert.equal(on(false, 2027, 2, 9), "mardi-gras");
  assert.equal(on(true, 2026, 11, 1), "thanksgiving");
  assert.equal(on(true, 2026, 11, 26), "thanksgiving");
  assert.equal(on(true, 2026, 11, 27), null);
  assert.equal(on(false, 2026, 11, 25), null);
});

test("Christmas runs Dec 24 to 26, or all of December to the 26th", () => {
  assert.equal(on(false, 2026, 12, 23), null);
  assert.equal(on(false, 2026, 12, 24), "christmas");
  assert.equal(on(false, 2026, 12, 26), "christmas");
  assert.equal(on(true, 2026, 12, 1), "christmas");
  assert.equal(on(true, 2026, 12, 27), null);
  assert.equal(holidayEndDate("christmas", new Date(2026, 11, 5), true).getDate(), 26);
});

/* ---------------------------------------------------------------------------
   The Day/Night clock
--------------------------------------------------------------------------- */

const at = (h, m) => new Date(2026, 11, 18, h, m, 30);
const win = (start, end) => ({ cycleDayStart: start, cycleDayEnd: end });

test("day is from the start time up to (not including) the end time", () => {
  const w = win("07:00", "19:00");
  assert.equal(isDaytime(w, at(6, 59)), false);
  assert.equal(isDaytime(w, at(7, 0)), true);
  assert.equal(isDaytime(w, at(18, 59)), true);
  assert.equal(isDaytime(w, at(19, 0)), false);
});

test("a day that runs past midnight works both sides of it", () => {
  const w = win("20:00", "06:00");
  assert.equal(isDaytime(w, at(23, 0)), true);
  assert.equal(isDaytime(w, at(3, 0)), true);
  assert.equal(isDaytime(w, at(12, 0)), false);
});

test("the next switch is the nearer edge, on the minute", () => {
  const next = nextDayNightSwitch(win("07:00", "19:00"), at(18, 0));
  assert.deepEqual([next.getHours(), next.getMinutes(), next.getSeconds()], [19, 0, 0]);
  const tomorrow = nextDayNightSwitch(win("07:00", "19:00"), at(20, 0));
  assert.deepEqual([tomorrow.getDate(), tomorrow.getHours()], [19, 7]);
  assert.equal(nextDayNightSwitch(win("07:00", "07:00"), at(1, 0)), null);
});

/* ---------------------------------------------------------------------------
   Random palettes
--------------------------------------------------------------------------- */

/** A repeatable stand-in for Math.random. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

test("both palettes set every theme variable, as a hex color", () => {
  for (const make of [generateRandomPalette, generateChaoticPalette]) {
    for (let seed = 1; seed <= 50; seed++) {
      const p = make(seeded(seed));
      assert.deepEqual(Object.keys(p).sort(), [...THEME_VARIABLES].sort());
      for (const [k, v] of Object.entries(p)) assert.match(v, /^#[0-9a-f]{6}([0-9a-f]{2})?$/, `${k} = ${v}`);
    }
  }
});

test("the same random source gives the same palette", () => {
  assert.deepEqual(generateRandomPalette(seeded(7)), generateRandomPalette(seeded(7)));
  assert.notDeepEqual(generateRandomPalette(seeded(7)), generateRandomPalette(seeded(8)));
});

test("a harmonized palette's button text suits the background", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const p = generateRandomPalette(seeded(seed));
    const light = parseInt(p["--color-bg"].slice(1, 3), 16) > 128;
    assert.equal(p["--color-btn-text"], light ? "#111111" : "#ffffff");
  }
});
