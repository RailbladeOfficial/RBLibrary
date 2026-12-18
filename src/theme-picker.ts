/* =============================================================================
   CHOOSE THEME
   -----------------------------------------------------------------------------
   The window a person picks a theme in: a tab per group of built-in themes,
   then Cycle, Random, Custom and Preferences. Built here in code, with the
   ids Swiss RB Knife's markup had, so an app's styles and theme layers that
   name them still apply. Moved from Swiss RB Knife's theme-picker.ts, its
   index.html markup and the handlers in its shell.ts.

   What applying a theme does is the engine's (theme-engine.ts); this file is
   how a person chooses. It needs setupThemes() to have run first.

   Each theme tile is a real button over the tile's preview, named with the
   theme and pressed when it's the one in use, so the grid works from the
   keyboard and with a screen reader. A custom theme's Edit and Delete sit on
   top of it as buttons of their own.
   ========================================================================== */

import { Modal, ModalTabs } from "./modal.ts";
import { attachMenu } from "./menu.ts";
import { flash } from "./toast.ts";
import { BACK_SVG, CLOSE_SVG, h } from "./dom.ts";
import { ANIMATED_THEMES, THEME_GROUPS, type ThemePickerTab } from "./themes.ts";
import {
  clampCycleIntervalAmount,
  isClockTime,
  isValidDayNightWindow,
  MIN_DAY_NIGHT_SPAN_MINUTES,
  type CycleIntervalUnit,
  type CycleTrigger,
} from "./theme-settings.ts";
import {
  advanceCycleNow,
  chooseCustomTheme,
  chooseTheme,
  commitThemeSetting,
  currentRandomPalette,
  getActiveCustomId,
  getActiveHolidayOverrideThemeId,
  getDayNightStatus,
  getHolidayOverrideEndDate,
  onThemeChange,
  refreshThemeEffect,
  rerollRandom,
  saveCustomThemes,
  setActiveCustomId,
  systemReducesMotion,
  themeDisplayName,
  themeSettings,
  themeUrl,
  saveThemeSettings,
} from "./theme-engine.ts";
import { type CustomTheme, customThemes, newCustomThemeId, setCustomThemes } from "./custom-themes.ts";
import { createThemeEditor, type ThemeEditor } from "./theme-editor.ts";

export interface ThemePickerOptions {
  /** Shows a Back arrow that closes the window and runs this, for an app
   *  that opens Choose Theme from its settings. No Back arrow without it. */
  onBack?: () => void;
  /** The Back arrow's name. Default "Back". */
  backTitle?: string;
  /** Whether times are written 12-hour. Read each time. Default 24-hour. */
  hour12?: () => boolean;
}

export interface ThemePicker {
  /** Opens on the tab holding the theme in use, or on `tab`. */
  open(tab?: ThemePickerTab): void;
  close(): void;
  readonly modal: Modal;
  readonly tabs: ModalTabs<ThemePickerTab>;
  readonly editor: ThemeEditor;
}

const DIE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="16" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="8" cy="16" r="1.2" fill="currentColor" stroke="none"/><circle cx="16" cy="16" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/></svg>`;
const CYCLE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/></svg>`;
const PALETTE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22a9.5 9.5 0 1 1 0-19c4.7 0 9 3.5 9 8 0 2.5-2 4-4.5 4H15a2 2 0 0 0-1.5 3.3c.4.5.5 1.2.1 1.7-.4.6-1 1-1.6 1z"/><circle cx="7.5" cy="10.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="10.5" cy="7" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="7" r="1.2" fill="currentColor" stroke="none"/><circle cx="17" cy="11" r="1.2" fill="currentColor" stroke="none"/></svg>`;
const EDIT_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>`;
const TRASH_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></svg>`;

const TAB_LABELS: [ThemePickerTab, string][] = [
  ["main", "Main"],
  ["holiday", "Holiday"],
  ["special", "Special"],
  ["cycle", "Cycle"],
  ["random", "Random"],
  ["custom", "Custom"],
  ["preferences", "Preferences"],
];

/* -----------------------------------------------------------------------------
   Small builders
----------------------------------------------------------------------------- */

/** An (i) button; installInfoBubbles() makes every one of these work. */
function info(text: string, label: string): HTMLElement {
  return h("button", {
    class: "info-trigger-btn",
    text: "\u2139",
    attrs: { type: "button", "data-tooltip": text, "aria-label": `About ${label}` },
  });
}

/** A row's label: its text, an id to name the control by, and an (i). */
function rowLabel(text: string, id: string, infoText?: string): HTMLElement {
  if (!infoText) return h("span", { id, text: `${text}:` });
  const span = h("span", { id, class: "theme-picker-label-with-info" });
  span.append(`${text}:`, " ", info(infoText, text));
  return span;
}

interface Toggle {
  row: HTMLElement;
  input: HTMLInputElement;
  state: HTMLElement;
}

/** A settings row with a switch, and the word for its state beside it.
 *  `name` is what a screen reader calls the switch: on means it's true. */
function toggleRow(o: {
  rowId?: string;
  label: string;
  name: string;
  inputId: string;
  stateId: string;
  info?: string;
  hidden?: boolean;
}): Toggle {
  const input = h("input", { id: o.inputId, attrs: { type: "checkbox", "aria-label": o.name } }) as HTMLInputElement;
  const state = h("span", { id: o.stateId, attrs: { "aria-hidden": "true" } });
  const sw = h("label", { class: "toggle-switch" }, input, h("span", { class: "toggle-slider" }));
  const row = h(
    "div",
    { id: o.rowId, class: "settings-row", style: o.hidden ? "display:none;" : undefined },
    rowLabel(o.label, `${o.inputId}Name`, o.info),
    h("div", { class: "toggle-with-label" }, state, sw),
  );
  return { row, input, state };
}

function select(id: string, labelledBy: string, options: [string, string][]): HTMLSelectElement {
  const sel = h("select", { id, class: "settings-select", attrs: { "aria-labelledby": labelledBy } }) as HTMLSelectElement;
  for (const [value, text] of options) {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = text;
    sel.appendChild(opt);
  }
  return sel;
}

/** A section's heading: a heading to a screen reader, styled as the
 *  picker's dividers always were. */
function divider(text: string): HTMLElement {
  return h("div", { class: "theme-picker-section-divider", text, attrs: { role: "heading", "aria-level": "3" } });
}

/* -----------------------------------------------------------------------------
   Tile previews: a few of a theme's colors on a little mock window
----------------------------------------------------------------------------- */

const CHART_VARS = Array.from({ length: 8 }, (_, i) => `--color-chart-${i + 1}`);
const PREVIEW_VARS = ["--color-bg", "--color-panel", "--color-text", "--color-text-muted", "--color-btn", "--color-accent", ...CHART_VARS];

/** Each theme's preview colors, read once per session from its sheet. */
const previewCache = new Map<string, Record<string, string>>();

async function previewVars(themeId: string): Promise<Record<string, string>> {
  const cached = previewCache.get(themeId);
  if (cached) return cached;
  const vars: Record<string, string> = {};
  try {
    const text = await (await fetch(themeUrl(themeId))).text();
    for (const name of PREVIEW_VARS) {
      const m = text.match(new RegExp(`${name}:\\s*([^;]+);`));
      if (m) vars[name] = m[1]!.trim();
    }
  } catch {
    // The tile keeps its plain colors.
  }
  previewCache.set(themeId, vars);
  return vars;
}

function paintPreview(preview: HTMLElement, vars: Record<string, string>): void {
  const set = (sel: string, name: string): void => {
    const el = preview.querySelector<HTMLElement>(sel);
    if (el && vars[name]) el.style.background = vars[name]!;
  };
  if (vars["--color-bg"]) preview.style.background = vars["--color-bg"]!;
  set(".theme-tile-preview-header", "--color-panel");
  set(".theme-tile-preview-dot", "--color-btn");
  set(".theme-tile-preview-bar", "--color-accent");
  preview.querySelectorAll<HTMLElement>(".theme-tile-preview-chips span").forEach((chip, i) => {
    const v = vars[CHART_VARS[i]!];
    if (v) chip.style.background = v;
  });
  const lines = preview.querySelectorAll<HTMLElement>(".theme-tile-preview-lines span");
  if (lines[0] && vars["--color-text"]) lines[0].style.background = vars["--color-text"]!;
  if (lines[1] && vars["--color-text-muted"]) lines[1].style.background = vars["--color-text-muted"]!;
}

function swatchPreview(): HTMLElement {
  const preview = h("div", { class: "theme-tile-preview", attrs: { "aria-hidden": "true" } });
  preview.innerHTML =
    '<div class="theme-tile-preview-header"><span class="theme-tile-preview-dot"></span><span class="theme-tile-preview-bar"></span></div>' +
    `<div class="theme-tile-preview-chips">${CHART_VARS.map(() => "<span></span>").join("")}</div>` +
    '<div class="theme-tile-preview-lines"><span></span><span></span></div>';
  return preview;
}

function iconPreview(svg: string): HTMLElement {
  const wrap = h("div", { class: "theme-tile-preview-icon" });
  wrap.innerHTML = svg;
  return h("div", { class: "theme-tile-preview", attrs: { "aria-hidden": "true" } }, wrap);
}

/**
 * A tile: the preview and name, with a button stretched over both that does
 * the choosing. The tile itself stays a plain box, so its look is unchanged
 * and a custom tile can hold buttons of its own. `active` marks the theme in
 * use, both to the eye (the border) and to a screen reader (pressed).
 */
function tile(o: { id: string; label: string; active: boolean; preview: HTMLElement; footer?: HTMLElement; onChoose: () => void; pressable?: boolean }): HTMLElement {
  const t = h("div", { class: o.active ? "theme-tile active" : "theme-tile", attrs: { "data-theme-id": o.id } });
  const attrs: Record<string, string> = { type: "button", "aria-label": o.label };
  if (o.pressable !== false) attrs["aria-pressed"] = String(o.active);
  const choose = h("button", { class: "theme-tile-choose", attrs });
  choose.addEventListener("click", o.onChoose);
  t.append(choose, o.preview);
  t.append(o.footer ?? h("span", { class: "theme-tile-name", text: o.label, attrs: { "aria-hidden": "true" } }));
  return t;
}

/* =============================================================================
   THE WINDOW
============================================================================= */

let built: ThemePicker | null = null;

/** Builds Choose Theme (once) and returns it. */
export function createThemePicker(opts: ThemePickerOptions = {}): ThemePicker {
  if (built) return built;
  const st = themeSettings;
  const hour12 = opts.hour12 ?? (() => false);

  /* ── Header and tabs ─────────────────────────────────────────────────── */
  const header = h("div", { class: "modal-header" });
  let backBtn: HTMLElement | null = null;
  if (opts.onBack) {
    const title = opts.backTitle ?? "Back";
    backBtn = h("button", { id: "themePickerBack", class: "nav-back-btn modal-header-left", attrs: { type: "button", title, "aria-label": title } });
    backBtn.innerHTML = BACK_SVG;
    header.appendChild(backBtn);
  }
  header.appendChild(h("span", { text: "Choose Theme" }));
  const closeBtn = h("button", { id: "themePickerClose", class: "modal-close-btn modal-header-right", attrs: { type: "button", title: "Close", "aria-label": "Close" } });
  closeBtn.innerHTML = CLOSE_SVG;
  header.appendChild(closeBtn);

  const tabStrip = h("div", { class: "modal-tabs" });
  for (const [tab, label] of TAB_LABELS) {
    tabStrip.appendChild(h("button", { class: tab === "main" ? "modal-tab active" : "modal-tab", text: label, attrs: { type: "button", "data-theme-tab": tab } }));
  }

  const grid = h("div", { id: "themePickerGrid", class: "theme-picker-grid", attrs: { role: "group" } });

  /* ── Random pane ─────────────────────────────────────────────────────── */
  const randomTileWrap = h("div", { id: "themePickerRandomTileWrap", class: "theme-picker-random-tile-wrap" });
  const randomMode = toggleRow({ label: "Mode", name: "Persistent palette", inputId: "randomModeToggle", stateId: "randomModeLabel" });
  const randomPalette = toggleRow({ label: "Palette", name: "Harmonized palette", inputId: "randomPaletteToggle", stateId: "randomPaletteLabel" });
  const rerollBtn = h("button", { id: "rerollBtn", text: "Re-Roll", attrs: { type: "button", title: "Reroll random palette" } });
  const saveRandomBtn = h("button", { id: "saveRandomBtn", text: "Save as Custom", attrs: { type: "button", title: "Save this random palette as a custom theme" } });
  const randomHint = h("p", { id: "randomSubsettingsHint", class: "theme-picker-random-hint", text: "Select the Random tile to enable these settings." });
  const randomSettings = h(
    "div",
    { id: "randomSubsettings", class: "theme-picker-random-settings" },
    divider("Random Settings"),
    h("div", { class: "theme-picker-random-controls" }, randomMode.row, randomPalette.row, h("div", { class: "random-roll-actions" }, rerollBtn, saveRandomBtn)),
    randomHint,
  );
  const randomPane = h("div", { id: "themePickerRandomPane", class: "theme-picker-random-pane", style: "display:none;" }, randomTileWrap, randomSettings);

  /* ── Cycle pane ──────────────────────────────────────────────────────── */
  const cycleTileWrap = h("div", { id: "themePickerCycleTileWrap", class: "theme-picker-random-tile-wrap" });
  const triggerSelect = select("cycleTriggerSelect", "cycleTriggerName", [
    ["onStartup", "On Startup"],
    ["time", "After Time Passes"],
    ["everything", "On Interaction"],
    ["click", "On Click"],
    ["dayNight", "By Time of Day"],
  ]);
  const triggerRow = h("div", { class: "settings-row" }, rowLabel("Change", "cycleTriggerName"), triggerSelect);
  const order = toggleRow({ rowId: "cycleOrderRow", label: "Order", name: "Random order", inputId: "cycleOrderToggle", stateId: "cycleOrderLabel" });
  const intervalAmount = h("input", { id: "cycleIntervalAmount", attrs: { type: "number", min: "1", max: "999", "aria-labelledby": "cycleIntervalName" } }) as HTMLInputElement;
  const intervalUnit = select("cycleIntervalUnit", "cycleIntervalName", [
    ["seconds", "Seconds"],
    ["minutes", "Minutes"],
    ["hours", "Hours"],
    ["days", "Days"],
  ]);
  const intervalRow = h("div", { id: "cycleIntervalRow", class: "settings-row", style: "display:none;" }, rowLabel("Every", "cycleIntervalName"), h("div", { class: "cycle-interval-inputs" }, intervalAmount, intervalUnit));
  const dayThemeSelect = select("cycleDayThemeSelect", "cycleDayThemeName", []);
  const nightThemeSelect = select("cycleNightThemeSelect", "cycleNightThemeName", []);
  const dayStart = h("input", { id: "cycleDayStart", attrs: { type: "time", "aria-label": "Day starts" } }) as HTMLInputElement;
  const dayEnd = h("input", { id: "cycleDayEnd", attrs: { type: "time", "aria-label": "Day ends" } }) as HTMLInputElement;
  const dayNightNote = h("p", { id: "cycleDayNightNote", class: "theme-picker-holiday-note" });
  const dayNightRows = h(
    "div",
    { id: "cycleDayNightRows", style: "display:none;" },
    h("div", { class: "settings-row" }, rowLabel("Day Theme", "cycleDayThemeName", "The theme shown between the two times below."), dayThemeSelect),
    h("div", { class: "settings-row" }, rowLabel("Night Theme", "cycleNightThemeName"), nightThemeSelect),
    h(
      "div",
      { class: "settings-row" },
      rowLabel("Day Runs", "cycleDayRunsName", "The hours the Day Theme covers; Night covers the rest. May run past midnight. Both the same keeps Day on all day."),
      h("div", { class: "cycle-interval-inputs" }, dayStart, h("span", { class: "cycle-time-sep", text: "to", attrs: { "aria-hidden": "true" } }), dayEnd),
    ),
    dayNightNote,
  );
  const includeCustom = toggleRow({ rowId: "cycleIncludeCustomRow", label: "Include Custom Themes", name: "Include Custom Themes", inputId: "cycleIncludeCustomToggle", stateId: "cycleIncludeCustomLabel" });
  const cycleOverride = toggleRow({ label: "Holiday Overrides", name: "Holiday Overrides", inputId: "cycleHolidayOverrideToggle", stateId: "cycleHolidayOverrideLabel", info: "On a Holiday theme's date, forces that theme until the date passes. App-wide, and the same setting as on Preferences." });
  const seasonOnly = toggleRow({ rowId: "cycleSeasonOnlyRow", label: "Restrict to Holiday Season", name: "Restrict to Holiday Season", inputId: "cycleHolidaySeasonOnlyToggle", stateId: "cycleHolidaySeasonOnlyLabel", info: "Keeps Holiday themes out of the rotation except on their own dates, or their full season if that is on below." });
  const cycleFullSeason = toggleRow({ rowId: "cycleHolidayFullSeasonRow", label: "Full Holiday Season", name: "Full Holiday Season", inputId: "cycleHolidayFullSeasonToggle", stateId: "cycleHolidayFullSeasonLabel", info: "Widens each Holiday theme's range to its whole season (all of October for Halloween) instead of one date. Affects both settings above.", hidden: true });
  const cycleHolidayNote = h("p", { id: "cycleHolidayActiveNote", class: "theme-picker-holiday-note", style: "display:none;" });
  const cycleNowBtn = h("button", { id: "cycleNowBtn", text: "Cycle Now", attrs: { type: "button", title: "Advance to the next theme in the cycle now" } });
  const cycleNowRow = h("div", { id: "cycleNowRow", class: "random-roll-actions" }, cycleNowBtn);
  const cycleHint = h("p", { id: "cycleSubsettingsHint", class: "theme-picker-random-hint", text: "Select the Cycle tile to enable these settings." });
  const cycleSettings = h(
    "div",
    { id: "cycleSubsettings", class: "theme-picker-random-settings" },
    divider("Cycle Settings"),
    h(
      "div",
      { class: "theme-picker-random-controls" },
      triggerRow, order.row, intervalRow, dayNightRows, includeCustom.row, cycleOverride.row, seasonOnly.row, cycleFullSeason.row, cycleHolidayNote, cycleNowRow,
    ),
    cycleHint,
  );
  const cyclePane = h("div", { id: "themePickerCyclePane", class: "theme-picker-random-pane", style: "display:none;" }, cycleTileWrap, cycleSettings);

  /* ── Preferences pane ────────────────────────────────────────────────── */
  const prefOverride = toggleRow({ label: "Holiday Overrides", name: "Holiday Overrides", inputId: "prefHolidayOverrideToggle", stateId: "prefHolidayOverrideLabel", info: "On a Holiday theme's date, forces that theme until the date passes, whatever you have selected. Same setting as on the Cycle tab." });
  const prefFullSeason = toggleRow({ rowId: "prefHolidayFullSeasonRow", label: "Full Holiday Season", name: "Full Holiday Season", inputId: "prefHolidayFullSeasonToggle", stateId: "prefHolidayFullSeasonLabel", info: "Widens each Holiday theme's range to its whole season instead of one date. Same setting as on the Cycle tab.", hidden: true });
  const prefHolidayNote = h("p", { id: "prefHolidayActiveNote", class: "theme-picker-holiday-note", style: "display:none;" });
  const allAnimations = toggleRow({ label: "All Animations", name: "All theme animations", inputId: "themeAnimationsToggle", stateId: "themeAnimationsLabel" });
  const motionNote = h("p", { id: "themeAnimationsMotionNote", class: "theme-picker-holiday-note", style: "display:none;", text: "Your system is set to reduce motion, so no theme animates while that's on." });
  const animationsList = h("div", { id: "themeAnimationsList", class: "theme-animations-list" });
  const animationsPerTheme = h("div", { id: "themeAnimationsPerTheme" }, animationsList);
  const prefsPane = h(
    "div",
    { id: "themePickerPreferencesPane", class: "theme-picker-preferences-pane", style: "display:none;" },
    divider("Holiday Overrides"),
    prefOverride.row,
    prefFullSeason.row,
    prefHolidayNote,
    divider("Theme Animations"),
    allAnimations.row,
    motionNote,
    animationsPerTheme,
  );

  const backdrop = h(
    "div",
    { id: "themePickerBackdrop", class: "modal-backdrop", style: "display: none;" },
    h("div", { class: "modal theme-picker-modal" }, header, h("div", { class: "modal-body theme-picker-body", style: "text-align:left;" }, tabStrip, grid, cyclePane, randomPane, prefsPane)),
  );
  document.body.appendChild(backdrop);

  /* ── Tiles ───────────────────────────────────────────────────────────── */
  const editor = createThemeEditor({ returnTo: () => reopenOnCustomTab() });

  function themeTile(id: string, label: string): HTMLElement {
    const preview = swatchPreview();
    void previewVars(id).then((vars) => paintPreview(preview, vars));
    return tile({ id, label, active: st().theme === id, preview, onChoose: () => pick(id) });
  }

  function modeTile(id: "random" | "cycle", svg: string, label: string): HTMLElement {
    return tile({ id, label, active: st().theme === id, preview: iconPreview(svg), onChoose: () => pick(id) });
  }

  function customTile(theme: CustomTheme): HTMLElement {
    const preview = swatchPreview();
    paintPreview(preview, theme.vars);
    const edit = (): void => {
      modal.close();
      editor.open("edit", theme.id);
    };
    const remove = (): void => {
      modal.close();
      editor.requestDelete(theme.id);
    };
    const editBtn = h("button", { class: "theme-tile-icon-btn", attrs: { type: "button", title: "Edit theme", "aria-label": `Edit ${theme.name}` } });
    editBtn.innerHTML = EDIT_SVG;
    editBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      edit();
    });
    const deleteBtn = h("button", { class: "theme-tile-icon-btn theme-tile-icon-btn-danger", attrs: { type: "button", title: "Delete theme", "aria-label": `Delete ${theme.name}` } });
    deleteBtn.innerHTML = TRASH_SVG;
    deleteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      remove();
    });
    const footer = h(
      "div",
      { class: "theme-tile-footer" },
      h("span", { class: "theme-tile-name", text: theme.name, attrs: { "aria-hidden": "true" } }),
      h("div", { class: "theme-tile-custom-actions" }, editBtn, deleteBtn),
    );
    const active = st().theme === "custom" && getActiveCustomId() === theme.id;
    const t = tile({ id: theme.id, label: theme.name, active, preview, footer, onChoose: () => pickCustom(theme.id) });
    attachMenu(t, () => [
      { label: "Apply", onClick: () => pickCustom(theme.id) },
      { label: "Edit Theme\u2026", onClick: edit },
      { label: "Delete Theme", danger: true, onClick: remove },
    ]);
    return t;
  }

  function newCustomTile(): HTMLElement {
    return tile({
      id: "",
      label: "New Custom Theme",
      active: false,
      pressable: false,
      preview: iconPreview(PALETTE_SVG),
      onChoose: () => {
        modal.close();
        editor.open("create");
      },
    });
  }

  /** Keeps keyboard focus on the same tile when a re-render replaces it. */
  function rerenderKeepingFocus(): void {
    const focusedId = (document.activeElement as HTMLElement | null)?.closest?.<HTMLElement>(".theme-tile")?.dataset.themeId;
    tabs.restore();
    if (focusedId === undefined) return;
    backdrop.querySelector<HTMLElement>(`.theme-tile[data-theme-id="${focusedId}"] .theme-tile-choose`)?.focus();
  }

  function pick(id: string): void {
    chooseTheme(id);
    rerenderKeepingFocus();
  }

  function pickCustom(id: string): void {
    chooseCustomTheme(id);
    rerenderKeepingFocus();
  }

  /* ── Rendering each tab ──────────────────────────────────────────────── */
  function tabForCurrentTheme(): ThemePickerTab {
    const theme = st().theme;
    if (theme === "custom" || theme === "random" || theme === "cycle") return theme;
    return THEME_GROUPS.find((g) => g.themes.some((t) => t.id === theme))?.tab ?? "main";
  }

  /** Grays out (and takes out of reach) a pane's settings until its tile is
   *  the theme in use. */
  function setInactive(panel: HTMLElement, hint: HTMLElement, inactive: boolean): void {
    panel.classList.toggle("inactive", inactive);
    const controls = panel.querySelector<HTMLElement>(".theme-picker-random-controls")!;
    if (inactive) controls.setAttribute("inert", "");
    else controls.removeAttribute("inert");
    hint.setAttribute("aria-hidden", String(!inactive));
  }

  function renderTab(tab: ThemePickerTab): void {
    syncControls();
    if (tab === "preferences") {
      renderPreferences();
      return;
    }
    if (tab === "random") {
      randomTileWrap.replaceChildren(modeTile("random", DIE_SVG, "Random"));
      setInactive(randomSettings, randomHint, st().theme !== "random");
      return;
    }
    if (tab === "cycle") {
      cycleTileWrap.replaceChildren(modeTile("cycle", CYCLE_SVG, "Cycle"));
      setInactive(cycleSettings, cycleHint, st().theme !== "cycle");
      syncCycleVisibility();
      refreshHolidayNotes();
      return;
    }
    grid.replaceChildren();
    grid.setAttribute("aria-label", `${TAB_LABELS.find(([t]) => t === tab)![1]} themes`);
    if (tab === "custom") {
      customThemes().forEach((ct) => grid.appendChild(customTile(ct)));
      grid.appendChild(newCustomTile());
    } else {
      THEME_GROUPS.find((g) => g.tab === tab)?.themes.forEach((t) => grid.appendChild(themeTile(t.id, t.label)));
    }
    syncGridHeight();
  }

  /** Two full rows of tiles show; more scroll. One or two rows aren't
   *  capped, so the window grows to fit. Tile height depends on how many
   *  columns fit, so this measures rather than guesses. */
  function syncGridHeight(): void {
    const tiles = Array.from(grid.children) as HTMLElement[];
    if (tiles.length === 0) {
      grid.style.maxHeight = "";
      return;
    }
    const rowTops = [...new Set(tiles.map((t) => t.offsetTop))].sort((a, b) => a - b);
    if (rowTops.length < 3) {
      grid.style.maxHeight = "none";
      return;
    }
    const second = tiles.find((t) => t.offsetTop === rowTops[1])!;
    grid.style.maxHeight = `${rowTops[1]! + second.offsetHeight}px`;
  }

  window.addEventListener("resize", () => {
    if (modal.isOpen && grid.style.display !== "none") syncGridHeight();
  });

  /* ── Keeping the controls in step with the settings ──────────────────── */
  const onOff = (v: boolean): string => (v ? "On" : "Off");

  function syncControls(): void {
    const s = st();
    randomMode.input.checked = s.randomPersistent;
    randomMode.state.textContent = s.randomPersistent ? "Persistent" : "Regenerative";
    randomPalette.input.checked = s.randomHarmonized;
    randomPalette.state.textContent = s.randomHarmonized ? "Harmonized" : "Chaotic";
    populateDayNightSelects();
    dayStart.value = s.cycleDayStart;
    dayEnd.value = s.cycleDayEnd;
    order.input.checked = s.cycleOrder === "random";
    order.state.textContent = s.cycleOrder === "random" ? "Random" : "Sequential";
    triggerSelect.value = s.cycleTrigger;
    intervalAmount.min = s.cycleIntervalUnit === "seconds" ? "10" : "1";
    intervalAmount.value = String(s.cycleIntervalAmount);
    intervalUnit.value = s.cycleIntervalUnit;
    includeCustom.input.checked = s.cycleIncludeCustom;
    includeCustom.state.textContent = onOff(s.cycleIncludeCustom);
    seasonOnly.input.checked = s.cycleHolidaySeasonOnly;
    seasonOnly.state.textContent = onOff(s.cycleHolidaySeasonOnly);
    syncHolidayControls();
    syncCycleVisibility();
  }

  /** The Day/Night lists hold every built-in theme by tab, then the saved
   *  custom themes, and are rebuilt because those change. */
  function populateDayNightSelects(): void {
    for (const sel of [dayThemeSelect, nightThemeSelect]) {
      sel.replaceChildren();
      const groups: [string, { id: string; label: string }[]][] = THEME_GROUPS.map((g) => [g.label, g.themes]);
      if (customThemes().length > 0) groups.push(["Custom", customThemes().map((t) => ({ id: t.id, label: t.name }))]);
      for (const [label, themes] of groups) {
        const og = document.createElement("optgroup");
        og.label = label;
        for (const t of themes) {
          const opt = document.createElement("option");
          opt.value = t.id;
          opt.textContent = t.label;
          og.appendChild(opt);
        }
        sel.appendChild(og);
      }
    }
    dayThemeSelect.value = st().cycleDayThemeId;
    nightThemeSelect.value = st().cycleNightThemeId;
  }

  /** Shows only the Cycle rows that matter for the trigger in use. Day/Night
   *  builds no rotation, so the rows that shape one go away; Holiday
   *  Overrides stay, since they apply ahead of any mode. */
  function syncCycleVisibility(): void {
    const s = st();
    const dayNight = s.cycleTrigger === "dayNight";
    const show = (el: HTMLElement, on: boolean): void => void (el.style.display = on ? "" : "none");
    show(intervalRow, s.cycleTrigger === "time");
    show(dayNightRows, dayNight);
    show(order.row, !dayNight);
    show(includeCustom.row, !dayNight);
    show(seasonOnly.row, !dayNight);
    show(cycleNowRow, !dayNight);
    show(cycleFullSeason.row, s.cycleHolidayOverride || (s.cycleHolidaySeasonOnly && !dayNight));
    refreshDayNightNote();
  }

  function formatClock(at: Date): string {
    return at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: hour12() });
  }

  function refreshDayNightNote(): void {
    const status = getDayNightStatus();
    if (!status) {
      dayNightNote.style.display = "none";
      return;
    }
    dayNightNote.style.display = "";
    const side = status.daytime ? "Day" : "Night";
    const label = themeDisplayName(status.themeId);
    dayNightNote.textContent = status.nextSwitch
      ? `${side} right now, showing ${label}. Switches at ${formatClock(status.nextSwitch)}.`
      : `${side} all day, showing ${label}.`;
  }

  const noteDate = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" });

  /** Says, where the override switches are, why a Holiday theme is showing. */
  function refreshHolidayNotes(): void {
    const holidayId = getActiveHolidayOverrideThemeId();
    if (!holidayId) {
      cycleHolidayNote.style.display = "none";
      prefHolidayNote.style.display = "none";
      return;
    }
    let until = "";
    if (st().cycleHolidayFullSeason) {
      const end = getHolidayOverrideEndDate(holidayId);
      if (end) {
        const after = new Date(end);
        after.setDate(after.getDate() + 1);
        until = ` until ${noteDate.format(after)}`;
      }
    }
    const name = themeDisplayName(holidayId);
    cycleHolidayNote.textContent = `Holiday Override active: showing ${name} today, overriding the normal cycle rotation${until}.`;
    cycleHolidayNote.style.display = "";
    prefHolidayNote.textContent = `Holiday Override active: showing ${name} today, overriding your selected theme${until}.`;
    prefHolidayNote.style.display = "";
  }

  /** Holiday Overrides have a copy on Cycle and on Preferences, both
   *  writing the same settings; every change repaints all four switches. */
  function syncHolidayControls(): void {
    const s = st();
    for (const t of [cycleOverride, prefOverride]) {
      t.input.checked = s.cycleHolidayOverride;
      t.state.textContent = onOff(s.cycleHolidayOverride);
    }
    for (const t of [cycleFullSeason, prefFullSeason]) {
      t.input.checked = s.cycleHolidayFullSeason;
      t.state.textContent = onOff(s.cycleHolidayFullSeason);
    }
    // Preferences has no Restrict row, so here Full Season matters exactly
    // when the override is on.
    prefFullSeason.row.style.display = s.cycleHolidayOverride ? "" : "none";
    refreshHolidayNotes();
  }

  function renderAnimationRows(): void {
    animationsList.replaceChildren();
    for (const anim of ANIMATED_THEMES) {
      const input = h("input", { attrs: { type: "checkbox", "aria-label": `${anim.label} animation (${anim.effect})` } }) as HTMLInputElement;
      input.checked = !st().themeAnimationsOff.includes(anim.id);
      input.addEventListener("change", () => {
        const off = st().themeAnimationsOff.filter((id) => id !== anim.id);
        if (!input.checked) off.push(anim.id);
        st().themeAnimationsOff = off;
        void saveThemeSettings();
        refreshThemeEffect();
      });
      const label = h("span", { class: "theme-animation-label", attrs: { "aria-hidden": "true" } }, h("span", { text: `${anim.label}:` }), h("span", { class: "theme-animation-effect", text: anim.effect }));
      animationsList.appendChild(h("div", { class: "settings-row" }, label, h("label", { class: "toggle-switch" }, input, h("span", { class: "toggle-slider" }))));
    }
  }

  function renderPreferences(): void {
    syncHolidayControls();
    const on = st().themeAnimations;
    allAnimations.input.checked = on;
    allAnimations.state.textContent = on ? "Enabled" : "Disabled";
    motionNote.style.display = systemReducesMotion() ? "" : "none";
    animationsPerTheme.style.display = on ? "" : "none";
    if (on) renderAnimationRows();
  }

  /* ── The controls ────────────────────────────────────────────────────── */
  rerollBtn.addEventListener("click", () => rerollRandom());

  /** Keeps a good roll before Regenerative replaces it: the palette on
   *  screen becomes a custom theme named rng-<date>_<time>. */
  saveRandomBtn.addEventListener("click", async () => {
    const vars = currentRandomPalette();
    if (Object.keys(vars).length === 0) {
      flash("No random palette to save", "error");
      return;
    }
    const name = `rng-${fileTimestamp(new Date())}`;
    const theme: CustomTheme = { id: newCustomThemeId(), name, vars, advanced: {} };
    customThemes().push(theme);
    if (!(await saveCustomThemes())) {
      setCustomThemes(customThemes().filter((t) => t !== theme));
      return;
    }
    setActiveCustomId(theme.id);
    flash(`Saved palette as "${name}"`, "success");
  });

  /** A new palette right away, from the new mode or kind. */
  const randomChanged = (): void => {
    rerollRandom();
    void saveThemeSettings();
    syncControls();
  };
  randomMode.input.addEventListener("change", () => {
    st().randomPersistent = randomMode.input.checked;
    randomChanged();
  });
  randomPalette.input.addEventListener("change", () => {
    st().randomHarmonized = randomPalette.input.checked;
    randomChanged();
  });

  const cycleChanged = (): void => {
    syncControls();
    commitThemeSetting();
  };
  order.input.addEventListener("change", () => {
    st().cycleOrder = order.input.checked ? "random" : "sequential";
    syncControls();
    void saveThemeSettings();
  });
  triggerSelect.addEventListener("change", () => {
    st().cycleTrigger = triggerSelect.value as CycleTrigger;
    cycleChanged();
  });
  intervalAmount.addEventListener("change", () => {
    const parsed = parseInt(intervalAmount.value, 10);
    st().cycleIntervalAmount = clampCycleIntervalAmount(Number.isFinite(parsed) && parsed > 0 ? parsed : 1, st().cycleIntervalUnit);
    cycleChanged();
  });
  intervalUnit.addEventListener("change", () => {
    st().cycleIntervalUnit = intervalUnit.value as CycleIntervalUnit;
    st().cycleIntervalAmount = clampCycleIntervalAmount(st().cycleIntervalAmount, st().cycleIntervalUnit);
    cycleChanged();
  });
  dayThemeSelect.addEventListener("change", () => {
    st().cycleDayThemeId = dayThemeSelect.value;
    cycleChanged();
  });
  nightThemeSelect.addEventListener("change", () => {
    st().cycleNightThemeId = nightThemeSelect.value;
    cycleChanged();
  });

  /** "change", not "input", so a half-typed hour never becomes the
   *  schedule. A value that isn't a time, or a pair leaving too little day
   *  or night, puts back only the field just edited. */
  function commitDayWindow(edited: HTMLInputElement): void {
    const stored = edited === dayStart ? st().cycleDayStart : st().cycleDayEnd;
    if (!isClockTime(edited.value)) {
      edited.value = stored;
      return;
    }
    if (!isValidDayNightWindow(dayStart.value, dayEnd.value)) {
      edited.value = stored;
      flash(`Day and night each need at least ${MIN_DAY_NIGHT_SPAN_MINUTES} minutes`, "error");
      return;
    }
    st().cycleDayStart = dayStart.value;
    st().cycleDayEnd = dayEnd.value;
    cycleChanged();
  }
  dayStart.addEventListener("change", () => commitDayWindow(dayStart));
  dayEnd.addEventListener("change", () => commitDayWindow(dayEnd));

  includeCustom.input.addEventListener("change", () => {
    st().cycleIncludeCustom = includeCustom.input.checked;
    cycleChanged();
  });
  seasonOnly.input.addEventListener("change", () => {
    st().cycleHolidaySeasonOnly = seasonOnly.input.checked;
    cycleChanged();
  });
  for (const t of [cycleOverride, prefOverride]) {
    t.input.addEventListener("change", () => {
      st().cycleHolidayOverride = t.input.checked;
      cycleChanged();
    });
  }
  for (const t of [cycleFullSeason, prefFullSeason]) {
    t.input.addEventListener("change", () => {
      st().cycleHolidayFullSeason = t.input.checked;
      cycleChanged();
    });
  }
  cycleNowBtn.addEventListener("click", () => advanceCycleNow());

  allAnimations.input.addEventListener("change", () => {
    st().themeAnimations = allAnimations.input.checked;
    void saveThemeSettings();
    renderPreferences();
    refreshThemeEffect();
  });

  // Cycle repaints for reasons none of these controls see (a timer, an
  // interaction, the date check), so the notes follow every change.
  onThemeChange(() => {
    refreshHolidayNotes();
    refreshDayNightNote();
    if (modal.isOpen && tabs.active === "preferences") motionNote.style.display = systemReducesMotion() ? "" : "none";
  });

  /* ── The window and its tabs ─────────────────────────────────────────── */
  const tabs = new ModalTabs<ThemePickerTab>({
    scope: "#themePickerBackdrop",
    key: "themeTab",
    panes: {
      main: "themePickerGrid",
      holiday: "themePickerGrid",
      special: "themePickerGrid",
      cycle: "themePickerCyclePane",
      random: "themePickerRandomPane",
      custom: "themePickerGrid",
      preferences: "themePickerPreferencesPane",
    },
    defaultTab: () => tabForCurrentTheme(),
    onActivate: (tab) => renderTab(tab),
  });

  const modal = new Modal(backdrop, { closeOnEsc: true, tabs });

  /** Back to Custom after the editor or a delete. Chosen before opening,
   *  since an edit or delete doesn't always change the theme in use. */
  function reopenOnCustomTab(): void {
    tabs.select("custom");
    modal.open();
  }

  backBtn?.addEventListener("click", () => {
    modal.close();
    opts.onBack?.();
  });
  closeBtn.addEventListener("click", () => modal.close());

  built = {
    open(tab) {
      if (tab) tabs.select(tab);
      modal.open();
    },
    close: () => modal.close(),
    modal,
    tabs,
    editor,
  };
  return built;
}

/** YYYY-MM-DD_HH-MM-SS, local time: the house name format for saved things. */
function fileTimestamp(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}
