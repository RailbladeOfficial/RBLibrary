/* =============================================================================
   THE THEME ENGINE
   -----------------------------------------------------------------------------
   src/theme-engine.ts run for real against the stand-in page: what applying
   each kind of theme does to the theme <link> and :root, Random's two modes,
   custom themes, Holiday Overrides, Cycle's triggers, startup, the
   animations and the system's reduce-motion setting.

   The stand-in page has no root element style, <head>, storage, media
   queries or window events, so this file adds just those. The clock is
   Node's mock, so holiday dates and timers are exact; every timer the engine
   starts is cleared before the file ends (the last test checks).
   ========================================================================== */

import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { el } from "./_fake-dom.mjs";
import { installThemePage } from "./_theme-page.mjs";

const { page, root, store, motion, setInputBg, motionChanged } = installThemePage();

/* ---------------------------------------------------------------------------
   The app's side: settings, a link, saved custom themes
--------------------------------------------------------------------------- */

mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: new Date(2026, 4, 10, 12, 0) });

const { DEFAULT_THEME_SETTINGS } = await import("../src/theme-settings.ts");
const engine = await import("../src/theme-engine.ts");
const effects = await import("../src/theme-effects.ts");
const custom = await import("../src/custom-themes.ts");

const settings = { ...DEFAULT_THEME_SETTINGS, themeAnimationsOff: [] };
let saves = 0;
const warnings = [];
let storedCustom = JSON.stringify([
  { id: "c1", name: "Ocean", vars: { "--color-btn": "#225599", "--color-bg": "#001122" }, advanced: {} },
  { id: "c2", name: "Glow", vars: { "--color-bg": "#111111" }, advanced: { panelGlow: { color: "#ff0000", intensity: "high" } } },
]);
let savedCustom = null;

const link = el("link");
link.dataset = {};
document.body.appendChild(link);

engine.setupThemes({
  settings: () => settings,
  save: () => void saves++,
  link,
  themeUrl: (id) => `/themes/${id}.css?v=test`,
  loadCustomThemes: async () => storedCustom,
  saveCustomThemes: async (json) => void (savedCustom = json),
  warn: (m) => warnings.push(m),
});

let changes = 0;
engine.onThemeChange(() => changes++);

/** Fires the theme sheet's load, as the browser would once it's in. */
const loaded = () => link.onload?.();
const inline = () => Object.fromEntries(root.style.props);
const setNow = (y, m, d, h = 12, min = 0) => mock.timers.setTime(new Date(y, m - 1, d, h, min).getTime());

function reset(overrides = {}) {
  Object.assign(settings, { ...DEFAULT_THEME_SETTINGS, themeAnimationsOff: [] }, overrides);
  store.clear();
  root.style.props.clear();
  setNow(2026, 5, 10);
}

/* ---------------------------------------------------------------------------
   Built-in themes
--------------------------------------------------------------------------- */

test("a built-in theme loads its own sheet and clears any palette painted over the last one", () => {
  reset();
  root.style.setProperty("--color-bg", "#123456");
  engine.applyTheme("neon");
  assert.equal(link.href, "/themes/neon.css?v=test");
  assert.equal(inline()["--color-bg"], undefined);
  let fired = 0;
  const off = () => fired++;
  window.addEventListener("themechange", off);
  loaded();
  assert.equal(fired, 1, "themechange fires once the sheet is in");
});

test("an unknown theme opens on Dark instead of an unstyled app, and says so", () => {
  reset();
  warnings.length = 0;
  engine.applyTheme("nonsense");
  assert.equal(link.href, "/themes/dark.css?v=test");
  assert.equal(warnings.length, 1);
});

test("a renamed theme opens on the theme it became, without a warning", () => {
  reset();
  warnings.length = 0;
  engine.applyTheme("midnight");
  assert.equal(link.href, "/themes/void.css?v=test");
  assert.equal(warnings.length, 0);
});

test("a sheet missing from the build falls back to the base sheet once, not forever", () => {
  reset();
  engine.applyTheme("neon");
  link.onerror();
  assert.equal(link.href, "/themes/base-theme.css?v=test");
  link.onerror();
  assert.equal(link.href, "/themes/base-theme.css?v=test");
});

/* ---------------------------------------------------------------------------
   Random
--------------------------------------------------------------------------- */

test("Persistent Random keeps the same palette across launches", () => {
  reset({ theme: "random", randomPersistent: true });
  engine.applyTheme("random");
  assert.equal(link.href, "/themes/base-theme.css?v=test");
  const first = inline()["--color-bg"];
  assert.ok(first);
  root.style.props.clear();
  engine.applyTheme("random");
  assert.equal(inline()["--color-bg"], first);
  engine.rerollRandom();
  assert.ok(store.get("shell-persistent-random-palette"), "a new palette is stored");
});

test("choosing another theme forgets Persistent Random's palette", () => {
  reset({ theme: "random" });
  engine.applyTheme("random");
  engine.chooseTheme("dark");
  assert.equal(store.has("shell-persistent-random-palette"), false);
});

test("Regenerative Random rolls on a button press, but not on closing a window", () => {
  reset({ theme: "random", randomPersistent: false });
  engine.applyTheme("random");
  const btn = el("button");
  document.body.appendChild(btn);
  mock.timers.tick(100);
  const before = inline()["--color-bg"];
  let rolled = false;
  for (let i = 0; i < 5 && !rolled; i++) {
    page.fireDocument("click", { target: btn });
    rolled = inline()["--color-bg"] !== before;
    mock.timers.tick(100);
  }
  assert.ok(rolled, "a press rolls a new palette");
  const close = el("button", { class: "modal-close-btn" });
  document.body.appendChild(close);
  const now = inline()["--color-bg"];
  for (let i = 0; i < 5; i++) {
    page.fireDocument("click", { target: close });
    mock.timers.tick(100);
  }
  assert.equal(inline()["--color-bg"], now, "a close never rolls");
});

test("Persistent Random doesn't roll on presses", () => {
  reset({ theme: "random", randomPersistent: true });
  engine.applyTheme("random");
  const before = inline()["--color-bg"];
  mock.timers.tick(100);
  page.fireDocument("click", { target: document.body.children.find((c) => c.tagName === "BUTTON") });
  assert.equal(inline()["--color-bg"], before);
});

/* ---------------------------------------------------------------------------
   Custom themes
--------------------------------------------------------------------------- */

test("startup loads the custom themes and, on Custom, uses the first", async () => {
  reset({ theme: "custom" });
  engine.setActiveCustomId(null);
  await engine.startThemes();
  assert.deepEqual(custom.customThemes().map((t) => t.name), ["Ocean", "Glow"]);
  assert.equal(engine.getActiveCustomId(), "c1");
  assert.equal(link.href, "/themes/base-theme.css?v=test");
  assert.equal(inline()["--color-bg"], "#001122");
});

test("a custom theme with no accent gets one made from its button color", () => {
  reset();
  engine.chooseCustomTheme("c1");
  assert.equal(inline()["--color-accent"], custom.deriveAccent("#225599"));
});

test("a custom theme leaves nothing from the theme before it showing", () => {
  reset({ theme: "random" });
  engine.applyTheme("random");
  assert.ok(inline()["--color-success"]);
  engine.chooseCustomTheme("c1");
  assert.equal(inline()["--color-success"], undefined, "Ocean has no success color, so none may show");
});

test("a custom theme's glow lands on the app's panels, and goes when the theme does", () => {
  reset();
  engine.chooseCustomTheme("c2");
  const tag = document.getElementById(custom.CUSTOM_THEME_STYLE_ID);
  assert.match(tag.textContent, /^\.panel \{\n  box-shadow: 0 0 32px rgba\(255, 0, 0, 0\.65\);/);
  engine.chooseTheme("dark");
  assert.equal(document.getElementById(custom.CUSTOM_THEME_STYLE_ID), null);
});

test("a junk stored theme is reset to Dark and saved; Random, Custom and Cycle are kept", async () => {
  reset({ theme: "nonsense" });
  const before = saves;
  await engine.startThemes();
  assert.equal(settings.theme, "dark");
  assert.equal(saves, before + 1);
  for (const mode of ["random", "cycle"]) {
    reset({ theme: mode });
    await engine.startThemes();
    assert.equal(settings.theme, mode);
  }
});

test("unreadable saved custom themes are no custom themes, not a crash", async () => {
  const keep = storedCustom;
  storedCustom = "{not json";
  await engine.loadCustomThemes();
  assert.deepEqual(custom.customThemes(), []);
  storedCustom = keep;
  await engine.loadCustomThemes();
  assert.equal(custom.customThemes().length, 2);
});

test("saving custom themes writes them as JSON", async () => {
  assert.equal(await engine.saveCustomThemes(), true);
  assert.deepEqual(JSON.parse(savedCustom).map((t) => t.id), ["c1", "c2"]);
});

/* ---------------------------------------------------------------------------
   Holiday Overrides
--------------------------------------------------------------------------- */

test("a Holiday Override paints Christmas over the chosen theme and leaves the choice alone", () => {
  reset({ theme: "neon", cycleHolidayOverride: true });
  setNow(2026, 12, 25);
  engine.applyTheme("neon");
  assert.equal(link.href, "/themes/christmas.css?v=test");
  assert.equal(settings.theme, "neon");
  assert.equal(engine.paintedThemeId(), "christmas");
});

test("with overrides off, Christmas Day is just the chosen theme", () => {
  reset({ theme: "neon" });
  setNow(2026, 12, 25);
  engine.applyTheme("neon");
  assert.equal(link.href, "/themes/neon.css?v=test");
});

test("an override under Persistent Random keeps the palette for afterward", () => {
  reset({ theme: "random", cycleHolidayOverride: true });
  store.set("shell-persistent-random-palette", JSON.stringify({ "--color-bg": "#abcdef" }));
  setNow(2026, 12, 25);
  engine.applyTheme("random");
  assert.ok(store.has("shell-persistent-random-palette"));
});

test("the override ends by itself at midnight with the app left open", () => {
  reset({ theme: "neon", cycleHolidayOverride: true, cycleHolidayFullSeason: false });
  setNow(2026, 12, 26, 23, 50);
  engine.applyTheme("neon");
  assert.equal(link.href, "/themes/christmas.css?v=test");
  mock.timers.tick(15 * 60 * 1000);
  assert.equal(link.href, "/themes/neon.css?v=test");
});

/* ---------------------------------------------------------------------------
   Cycle
--------------------------------------------------------------------------- */

test("On Click moves Cycle along in order, but not for a close button", () => {
  reset({ theme: "cycle", cycleTrigger: "click", cycleCurrentThemeId: "dark" });
  engine.applyTheme("cycle");
  assert.equal(link.href, "/themes/dark.css?v=test");
  mock.timers.tick(100);
  page.fireDocument("mousedown", { target: document.body });
  assert.equal(settings.cycleCurrentThemeId, "light");
  assert.equal(link.href, "/themes/light.css?v=test");
  mock.timers.tick(100);
  page.fireDocument("mousedown", { target: document.body.children.find((c) => c.className === "modal-close-btn") });
  assert.equal(settings.cycleCurrentThemeId, "light");
});

test("Cycle Now moves on; in Day/Night there's nothing to move", () => {
  reset({ theme: "cycle", cycleTrigger: "onStartup", cycleCurrentThemeId: "void" });
  engine.applyTheme("cycle");
  engine.advanceCycleNow();
  assert.equal(settings.cycleCurrentThemeId, "dark", "Void is last, so Cycle wraps to Dark");
  settings.cycleTrigger = "dayNight";
  engine.advanceCycleNow();
  assert.equal(settings.cycleCurrentThemeId, "dark");
});

test("Restrict to Holiday Season keeps Christmas out of the rotation in May", () => {
  reset({ theme: "cycle", cycleTrigger: "click", cycleHolidaySeasonOnly: true, cycleCurrentThemeId: "midnight-red" });
  engine.applyTheme("cycle");
  engine.advanceCycleNow();
  assert.equal(settings.cycleCurrentThemeId, "audacious", "the Holiday tab is skipped");
});

test("Day/Night shows the day theme by day and the night theme by night", () => {
  reset({ theme: "cycle", cycleTrigger: "dayNight", cycleDayThemeId: "cake", cycleNightThemeId: "void" });
  setNow(2026, 5, 10, 12);
  engine.applyTheme("cycle");
  assert.equal(link.href, "/themes/cake.css?v=test");
  assert.deepEqual(engine.getDayNightStatus().daytime, true);
  setNow(2026, 5, 10, 18, 59);
  mock.timers.tick(61 * 1000);
  assert.equal(link.href, "/themes/void.css?v=test", "the switch happens at 19:00 with the app open");
});

test("a Day/Night pick that has gone falls back to Light by day", () => {
  reset({ theme: "cycle", cycleTrigger: "dayNight", cycleDayThemeId: "deleted-custom" });
  engine.applyTheme("cycle");
  assert.equal(link.href, "/themes/light.css?v=test");
});

test("After Time Passes catches up once for time missed while closed, not once per interval", () => {
  reset({ theme: "cycle", cycleTrigger: "time", cycleIntervalAmount: 1, cycleIntervalUnit: "hours", cycleCurrentThemeId: "dark" });
  settings.cycleLastAdvance = Date.now() - 5 * 3_600_000;
  engine.applyTheme("cycle");
  assert.equal(settings.cycleCurrentThemeId, "light");
  mock.timers.tick(3_600_000);
  assert.equal(settings.cycleCurrentThemeId, "midnight-blue");
  settings.theme = "dark";
  engine.applyTheme("dark");
});

test("Cycle can include custom themes", () => {
  reset({ theme: "cycle", cycleTrigger: "click", cycleIncludeCustom: true, cycleCurrentThemeId: "void" });
  engine.applyTheme("cycle");
  engine.advanceCycleNow();
  assert.equal(settings.cycleCurrentThemeId, "c1");
  assert.equal(link.href, "/themes/base-theme.css?v=test");
  assert.equal(inline()["--color-bg"], "#001122");
});

/* ---------------------------------------------------------------------------
   Animations
--------------------------------------------------------------------------- */

const canvas = () => document.body.children.find((c) => c.tagName === "CANVAS");

test("Christmas snows, on a canvas screen readers never see, under the app's toasts", () => {
  reset({ theme: "christmas" });
  engine.chooseTheme("christmas");
  loaded();
  assert.equal(effects.runningThemeEffect(), "christmas");
  assert.equal(canvas().attributes["aria-hidden"], "true");
  assert.equal(canvas().style.zIndex, "5000");
  effects.setThemeEffectsElevated(true);
  assert.equal(canvas().style.zIndex, "10002");
  effects.setThemeEffectsElevated(false);
});

test("switching Christmas's animation off stops it and removes the canvas", () => {
  settings.themeAnimationsOff = ["christmas"];
  engine.refreshThemeEffect();
  assert.equal(effects.runningThemeEffect(), null);
  assert.equal(canvas(), undefined);
  assert.equal(document.body.classList.contains("theme-animations-off"), true);
  settings.themeAnimationsOff = [];
  engine.refreshThemeEffect();
  assert.equal(effects.runningThemeEffect(), "christmas");
});

test("the system's reduce-motion setting stops every animation, CSS ones too", () => {
  motionChanged(true);
  assert.equal(effects.runningThemeEffect(), null);
  assert.equal(document.body.classList.contains("theme-animations-off"), true);
  assert.equal(engine.systemReducesMotion(), true);
  motionChanged(false);
  assert.equal(effects.runningThemeEffect(), "christmas");
});

test("a theme with no animation runs none", () => {
  engine.chooseTheme("dark");
  loaded();
  assert.equal(effects.runningThemeEffect(), null);
  assert.equal(canvas(), undefined);
  assert.equal(engine.isThemeEffectRunning(), false);
});

test("Lava animates in its own sheet, which the body class lets run", () => {
  engine.chooseTheme("lava");
  loaded();
  assert.equal(document.body.classList.contains("theme-animations-off"), false);
  assert.equal(engine.isThemeEffectRunning(), true);
});

/* ---------------------------------------------------------------------------
   The browser's own controls
--------------------------------------------------------------------------- */

test("a dark input background tells the browser the page is dark, a light one light", () => {
  setInputBg("rgb(17, 24, 39)");
  engine.syncColorScheme();
  assert.equal(root.style.colorScheme, "dark");
  setInputBg("rgb(250, 250, 250)");
  engine.syncColorScheme();
  assert.equal(root.style.colorScheme, "light");
});

test("listeners hear about chosen themes", () => {
  const before = changes;
  engine.chooseTheme("dark");
  assert.ok(changes > before);
});

test("setting up twice is refused", () => {
  assert.throws(() => engine.setupThemes({ settings: () => settings, save() {}, link }), /twice/);
});

test("nothing is left running: no effect, and every timer stopped", () => {
  settings.cycleHolidayOverride = false;
  engine.chooseTheme("dark");
  effects.stopThemeEffect();
  mock.timers.tick(16 * 60 * 1000); // lets the override's check see it's off and stop
  mock.timers.reset();
  assert.equal(effects.runningThemeEffect(), null);
});
