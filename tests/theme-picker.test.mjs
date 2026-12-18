/* =============================================================================
   CHOOSE THEME AND THE THEME EDITOR
   -----------------------------------------------------------------------------
   src/theme-picker.ts and src/theme-editor.ts run for real against the
   stand-in page: the windows they build (with the ids Swiss RB Knife's markup
   had), what each control changes, and how they work from the keyboard and
   with a screen reader.
   ========================================================================== */

import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { el } from "./_fake-dom.mjs";
import { installThemePage } from "./_theme-page.mjs";

const { root } = installThemePage();
// The engine's 15-minute Holiday Override check is a real interval; on the
// mock clock it can't keep this file running, and reset() clears it.
mock.timers.enable({ apis: ["setInterval"] });

globalThis.fetch = async () => ({ text: async () => ":root {\n  --color-bg: #101010;\n  --color-btn: #3366ff;\n  --color-chart-1: #ff0000;\n}" });
// The editor reads the colors on screen; give every theme variable one.
globalThis.getComputedStyle = (node) => ({
  backgroundColor: "rgb(17, 24, 39)",
  textShadow: "none",
  getPropertyValue: (name) => root.style.getPropertyValue(name) || "#223344",
});

const { DEFAULT_THEME_SETTINGS } = await import("../src/theme-settings.ts");
const engine = await import("../src/theme-engine.ts");
const custom = await import("../src/custom-themes.ts");
const { createThemePicker } = await import("../src/theme-picker.ts");
const { setupToasts } = await import("../src/toast.ts");

setupToasts?.();
const settings = { ...DEFAULT_THEME_SETTINGS, themeAnimationsOff: [] };
let saved = 0;
let storedCustom = "[]";
let failNextCustomSave = false;
const link = el("link");
link.id = "themeLink";
document.body.appendChild(link);

engine.setupThemes({
  settings: () => settings,
  save: () => void saved++,
  link,
  loadCustomThemes: async () => storedCustom,
  saveCustomThemes: async (json) => {
    if (failNextCustomSave) {
      failNextCustomSave = false;
      throw new Error("disk full");
    }
    storedCustom = json;
  },
});
await engine.startThemes();

let backs = 0;
const picker = createThemePicker({ onBack: () => backs++, backTitle: "Back to Settings" });
const $ = (id) => document.getElementById(id);
const backdrop = $("themePickerBackdrop");
const q = (sel) => backdrop.querySelector(sel);
const qa = (sel) => backdrop.querySelectorAll(sel);
const change = (input, value) => {
  if (value !== undefined) {
    if (input.attributes.type === "checkbox") input.checked = value;
    else input.value = value;
  }
  input.dispatch("change");
};
const tileButton = (id) => q(`.theme-tile[data-theme-id="${id}"] .theme-tile-choose`);
const toasts = () => document.body.querySelectorAll(".toast").map((t) => t.textContent);

/* ---------------------------------------------------------------------------
   The window
--------------------------------------------------------------------------- */

test("Choose Theme is built with Swiss RB Knife's ids, named, with a Back arrow", () => {
  for (const id of ["themePickerBackdrop", "themePickerGrid", "themePickerRandomPane", "themePickerCyclePane", "themePickerPreferencesPane", "rerollBtn", "saveRandomBtn", "cycleTriggerSelect", "cycleNowBtn", "themeAnimationsToggle", "themePickerBack", "themePickerClose"]) {
    assert.ok($(id), `#${id} is missing`);
  }
  assert.equal($("themePickerBack").attributes["aria-label"], "Back to Settings");
  assert.equal(qa(".modal-tab").length, 7);
});

test("it opens on the tab holding the theme in use", () => {
  settings.theme = "neon";
  picker.open();
  assert.equal(picker.tabs.active, "special");
  picker.close();
  settings.theme = "dark";
});

test("every theme tile is a named button, and the one in use is pressed", () => {
  picker.open("main");
  const buttons = qa("#themePickerGrid .theme-tile-choose");
  assert.equal(buttons.length, 5);
  for (const b of buttons) {
    assert.equal(b.tagName, "BUTTON");
    assert.ok(b.attributes["aria-label"]);
  }
  assert.equal(tileButton("dark").attributes["aria-pressed"], "true");
  assert.equal(tileButton("light").attributes["aria-pressed"], "false");
  assert.equal(q("#themePickerGrid").attributes["aria-label"], "Main themes");
});

test("choosing a tile applies and saves the theme, and keeps focus on that tile", () => {
  const before = saved;
  tileButton("light").focus();
  tileButton("light").click();
  assert.equal(settings.theme, "light");
  assert.equal(link.href, "/themes/light.css");
  assert.ok(saved > before);
  assert.equal(tileButton("light").attributes["aria-pressed"], "true");
  assert.equal(document.activeElement, tileButton("light"), "focus is on the re-drawn tile, not lost");
  picker.close();
});

test("Back closes Choose Theme and hands back to the app", () => {
  picker.open();
  $("themePickerBack").click();
  assert.equal(picker.modal.isOpen, false);
  assert.equal(backs, 1);
});

/* ---------------------------------------------------------------------------
   Random and Cycle
--------------------------------------------------------------------------- */

test("Random's settings are out of reach until Random is the theme in use", () => {
  settings.theme = "dark";
  picker.open("random");
  const controls = q("#randomSubsettings .theme-picker-random-controls");
  assert.equal(controls.hasAttribute("inert"), true);
  assert.equal($("randomSubsettings").classList.contains("inactive"), true);
  tileButton("random").click();
  assert.equal(settings.theme, "random");
  assert.equal(q("#randomSubsettings .theme-picker-random-controls").hasAttribute("inert"), false);
});

test("every switch has a name a screen reader can say", () => {
  for (const input of [...qa('input[type="checkbox"]')]) {
    assert.ok(input.attributes["aria-label"], `#${input.id} has no name`);
  }
  for (const id of ["cycleTriggerSelect", "cycleIntervalUnit", "cycleDayThemeSelect", "cycleNightThemeSelect", "cycleIntervalAmount"]) {
    assert.ok($(id).attributes["aria-labelledby"], `#${id} has no name`);
  }
  assert.ok($("cycleDayStart").attributes["aria-label"]);
});

test("Random's Mode switch picks Persistent or Regenerative and says which", () => {
  change($("randomModeToggle"), false);
  assert.equal(settings.randomPersistent, false);
  assert.equal($("randomModeLabel").textContent, "Regenerative");
  change($("randomModeToggle"), true);
  assert.equal($("randomModeLabel").textContent, "Persistent");
});

test("Save as Custom keeps the palette on screen as an rng- custom theme", async () => {
  const before = custom.customThemes().length;
  $("saveRandomBtn").click();
  await new Promise((r) => setTimeout(r, 0));
  const all = custom.customThemes();
  assert.equal(all.length, before + 1);
  assert.match(all.at(-1).name, /^rng-\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d$/);
  assert.equal(JSON.parse(storedCustom).length, before + 1);
  picker.close();
});

test("Cycle shows only the rows its trigger uses", () => {
  settings.theme = "cycle";
  picker.open("cycle");
  change($("cycleTriggerSelect"), "time");
  assert.equal($("cycleIntervalRow").style.display, "");
  assert.equal($("cycleDayNightRows").style.display, "none");
  change($("cycleTriggerSelect"), "dayNight");
  assert.equal($("cycleDayNightRows").style.display, "");
  assert.equal($("cycleOrderRow").style.display, "none");
  assert.equal($("cycleNowRow").style.display, "none");
  assert.match($("cycleDayNightNote").textContent, /right now, showing/);
});

test("a Day/Night window with too little night is refused and the field put back", () => {
  $("cycleDayEnd").value = "06:50";
  change($("cycleDayEnd"));
  assert.equal(settings.cycleDayEnd, "19:00");
  assert.equal($("cycleDayEnd").value, "19:00");
  assert.ok(toasts().some((t) => /at least 30 minutes/.test(t)));
  $("cycleDayEnd").value = "20:00";
  change($("cycleDayEnd"));
  assert.equal(settings.cycleDayEnd, "20:00");
});

test("Cycle can't be set faster than every 10 seconds", () => {
  change($("cycleTriggerSelect"), "time");
  change($("cycleIntervalUnit"), "seconds");
  change($("cycleIntervalAmount"), "3");
  assert.equal(settings.cycleIntervalAmount, 10);
  assert.equal($("cycleIntervalAmount").value, "10");
  change($("cycleTriggerSelect"), "click");
});

test("both copies of Holiday Overrides stay in step", () => {
  change($("cycleHolidayOverrideToggle"), true);
  assert.equal(settings.cycleHolidayOverride, true);
  assert.equal($("prefHolidayOverrideToggle").checked, true);
  assert.equal($("prefHolidayOverrideLabel").textContent, "On");
  change($("prefHolidayOverrideToggle"), false);
  assert.equal($("cycleHolidayOverrideToggle").checked, false);
  picker.close();
});

/* ---------------------------------------------------------------------------
   Preferences
--------------------------------------------------------------------------- */

test("each animation has its own named switch, and turning one off is saved", () => {
  picker.open("preferences");
  const rows = qa("#themeAnimationsList input");
  assert.equal(rows.length, 10);
  assert.equal(rows[0].attributes["aria-label"], "Valentine animation (Floating hearts)");
  change(rows[0], false);
  assert.deepEqual(settings.themeAnimationsOff, ["valentine"]);
  change(rows[0], true);
  assert.deepEqual(settings.themeAnimationsOff, []);
});

test("the master switch hides the per-theme ones", () => {
  change($("themeAnimationsToggle"), false);
  assert.equal(settings.themeAnimations, false);
  assert.equal($("themeAnimationsPerTheme").style.display, "none");
  assert.equal($("themeAnimationsLabel").textContent, "Disabled");
  change($("themeAnimationsToggle"), true);
});

test("Preferences says when the system's reduce-motion setting has stopped the animations", () => {
  assert.equal($("themeAnimationsMotionNote").style.display, "none");
  picker.close();
});

/* ---------------------------------------------------------------------------
   The editor
--------------------------------------------------------------------------- */

const editor = picker.editor;
const swatchFor = (v) => document.getElementById("themeEditorBackdrop").querySelector(`.te-row[data-var="${v}"] .te-swatch`);

test("New Custom Theme opens the editor, seeded from the colors on screen", () => {
  settings.theme = "dark";
  picker.open("custom");
  const newTile = qa("#themePickerGrid .theme-tile").at(-1);
  newTile.querySelector(".theme-tile-choose").click();
  assert.equal(picker.modal.isOpen, false);
  assert.equal(editor.modal.isOpen, true);
  assert.equal($("themeEditorTitle").textContent, "Create Custom Theme");
  assert.equal(swatchFor("--color-text").value, "#223344");
});

test("the editor's fields are labelled and each color is named", () => {
  const back = $("themeEditorBackdrop");
  assert.equal(back.querySelector('label[for="teNameInput"]').textContent, "Theme Name");
  assert.equal(swatchFor("--color-bg").attributes["aria-label"], "App Background color");
  for (const input of back.querySelectorAll('input[type="checkbox"]')) assert.ok(input.attributes["aria-label"]);
  const intensity = back.querySelectorAll(".te-intensity-btn");
  assert.equal(intensity.length, 12);
  assert.ok(intensity.every((b) => b.attributes["aria-pressed"]));
});

test("hovering a color's name for two seconds shows the variable it sets", () => {
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const timers = [];
  globalThis.setTimeout = (fn, ms) => timers.push({ fn, ms });
  globalThis.clearTimeout = () => {};
  try {
    const text = $("themeEditorBackdrop").querySelector('.te-label[data-css="--color-bg"] .te-label-text');
    const tip = $("teVarTooltip");
    assert.equal(tip.attributes["aria-hidden"], "true");
    text.dispatch("mouseenter");
    assert.equal(timers.length, 1);
    assert.equal(timers[0].ms, 2000);
    assert.notEqual(tip.style.display, "block", "not before the two seconds are up");
    timers[0].fn();
    assert.equal(tip.textContent, "--color-bg");
    assert.equal(tip.style.display, "block");
    text.dispatch("mouseleave");
    assert.equal(tip.style.display, "none");
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  }
});

test("a color change shows on the app at once", () => {
  swatchFor("--color-bg").value = "#ff0000";
  swatchFor("--color-bg").dispatch("input");
  assert.equal(root.style.getPropertyValue("--color-bg"), "#ff0000");
});

test("a glow's intensity buttons say which is pressed", () => {
  $("tePanelGlowToggle").checked = true;
  $("tePanelGlowToggle").dispatch("change");
  const high = $("themeEditorBackdrop").querySelector('[data-target="tePanelGlowIntensity"][data-val="high"]');
  high.click();
  assert.equal(high.attributes["aria-pressed"], "true");
  assert.match(document.getElementById(custom.CUSTOM_THEME_STYLE_ID).textContent, /\.panel \{\n  box-shadow: 0 0 32px/);
});

test("a theme needs a name, and not one already taken", () => {
  $("teNameInput").value = "  ";
  $("teSave").click();
  assert.equal(editor.modal.isOpen, true);
  assert.ok(toasts().some((t) => /valid theme name/.test(t)));
});

test("Save creates the theme, makes it the one in use, and returns to Custom", async () => {
  $("teNameInput").value = "Sunset";
  $("teSave").click();
  await new Promise((r) => setTimeout(r, 0));
  const theme = custom.customThemes().find((t) => t.name === "Sunset");
  assert.ok(theme);
  assert.equal(theme.vars["--color-bg"], "#ff0000");
  assert.ok(theme.advanced.panelGlow);
  assert.equal(settings.theme, "custom");
  assert.equal(engine.getActiveCustomId(), theme.id);
  assert.equal(editor.modal.isOpen, false);
  assert.equal(picker.modal.isOpen, true);
  assert.equal(picker.tabs.active, "custom");
  assert.ok(JSON.parse(storedCustom).some((t) => t.name === "Sunset"));
});

test("each custom tile has Edit and Delete buttons named for its theme", () => {
  const tileEl = q(`.theme-tile[data-theme-id="${engine.getActiveCustomId()}"]`);
  const names = tileEl.querySelectorAll(".theme-tile-icon-btn").map((b) => b.attributes["aria-label"]);
  assert.deepEqual(names, ["Edit Sunset", "Delete Sunset"]);
});

test("a second theme with the same name is refused", async () => {
  picker.close();
  editor.open("create");
  $("teNameInput").value = "sunset";
  $("teSave").click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(editor.modal.isOpen, true);
  assert.ok(toasts().some((t) => /already exists/.test(t)));
});

/** A window's close finishes after its fade, and only then hands back. */
const afterFade = () => new Promise((r) => setTimeout(r, 400));

test("Cancel puts the theme back as it was and returns to Choose Theme", async () => {
  swatchFor("--color-bg").value = "#00ff00";
  swatchFor("--color-bg").dispatch("input");
  $("teCancel").click();
  await afterFade();
  assert.equal(editor.modal.isOpen, false);
  assert.equal(picker.modal.isOpen, true);
  assert.equal(root.style.getPropertyValue("--color-bg"), "#ff0000", "Sunset, the theme in use, is back");
  picker.close();
});

test("a custom save that fails keeps nothing that wasn't written", async () => {
  editor.open("create");
  $("teNameInput").value = "Unsaved";
  failNextCustomSave = true;
  $("teSave").click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(custom.customThemes().some((t) => t.name === "Unsaved"), false);
  assert.ok(toasts().some((t) => /Failed to save custom themes/.test(t)));
  $("teCancel").click();
  picker.close();
});

test("deleting the theme in use asks first, then goes back to Dark", async () => {
  const id = engine.getActiveCustomId();
  editor.requestDelete(id);
  assert.match($("customThemeDeleteMsg").textContent, /delete "Sunset"\? This cannot be undone\./);
  $("customThemeDeleteConfirmBtn").click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(custom.findCustomTheme(id), undefined);
  assert.equal(settings.theme, "dark");
  assert.equal(picker.tabs.active, "custom");
  picker.close();
});

test("everything this file opened is closed, and no timer is left", () => {
  assert.equal(picker.modal.isOpen, false);
  assert.equal(editor.modal.isOpen, false);
  mock.timers.reset();
});

test("Choose Theme's body keeps the window's 6px gap, as it always looked", async () => {
  // Swiss RB Knife's sheet gave .theme-picker-body 12px, but the window rules
  // loaded after it and won, so it always showed 6px. Loaded after them now,
  // the 12px would have won and spread the tabs and grid apart.
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../themes-ui/themes-ui.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (m[1].split(",").some((s) => /\.theme-picker-body\s*$/.test(s.trim()))) {
      assert.doesNotMatch(m[2], /(^|;|\s)gap\s*:/, `${m[1].trim()} sets a gap of its own`);
    }
  }
});
