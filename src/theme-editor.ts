/* =============================================================================
   THE THEME EDITOR
   -----------------------------------------------------------------------------
   Create Custom Theme and Edit Custom Theme: a color for each theme variable
   on General, gradients and glows on Advanced, all previewed live on the
   app itself. And the window that asks before a custom theme is deleted.
   Built here in code, with the ids Swiss RB Knife's markup had. Moved from
   Swiss RB Knife's theme-editor.ts and its index.html markup.

   Reached only from Choose Theme (theme-picker.ts), and every way out goes
   back there, on its Custom tab.

   The preview runs on base-theme.css, the sheet a saved custom theme runs
   on, so what the editor shows is what the saved theme will look like, not
   a mix of it and whatever theme was on before.
   ========================================================================== */

import { Modal, ModalTabs } from "./modal.ts";
import { flash } from "./toast.ts";
import { BACK_SVG, CLOSE_SVG, h } from "./dom.ts";
import { BASE_THEME_ID, DEFAULT_THEME_ID, THEME_GROUPS, THEME_VARIABLES } from "./themes.ts";
import {
  type AdvancedOptions,
  type CustomTheme,
  type GlowIntensity,
  cleanThemeName,
  cssColorToHex,
  customThemes,
  findCustomTheme,
  MAX_CUSTOM_THEME_NAME,
  newCustomThemeId,
  setCustomThemes,
} from "./custom-themes.ts";
import {
  applyTheme,
  chooseTheme,
  clearCustomTheme,
  getActiveCustomId,
  paintCustomTheme,
  saveCustomThemes,
  setActiveCustomId,
  themeLinkElement,
  themeSettings,
  themeUrl,
} from "./theme-engine.ts";

export interface ThemeEditor {
  /** Opens on a new theme seeded from the colors on screen, or on a saved
   *  theme to edit. */
  open(mode: "create"): void;
  open(mode: "edit", id: string): void;
  /** Asks before deleting a saved custom theme. */
  requestDelete(id: string): void;
  readonly modal: Modal;
}

/** The General tab: which variable each swatch sets, by group. The ones
 *  not here (the accent, success, the changelog and chart colors) come from
 *  the base sheet, or for the accent, from the button color. */
const GENERAL_GROUPS: [string, [string, string][]][] = [
  ["Backgrounds", [["--color-bg", "App Background"], ["--color-panel", "Panel / Sidebar"], ["--color-input-bg", "Input Background"], ["--color-hover", "Hover State"]]],
  ["Text", [["--color-text", "Primary Text"], ["--color-text-muted", "Muted Text"]]],
  ["Borders", [["--color-border", "Border"], ["--color-border-dashed", "Dashed Border"]]],
  ["Buttons", [["--color-btn", "Primary Button"], ["--color-btn-hover", "Primary Button Hover"], ["--color-btn-text", "Button Text"]]],
  ["Danger / Destructive", [["--color-danger", "Danger"], ["--color-danger-subtle", "Danger Subtle"]]],
  ["Accent Colors", [["--color-accent-input", "Accent: Input Panel"], ["--color-accent-view", "Accent: Controls Panel"], ["--color-accent-totals", "Accent: Totals Panel"], ["--color-accent-entries", "Accent: Entries Panel"]]],
  ["Toggle Switch", [["--color-toggle-off", "Toggle Off"], ["--color-toggle-on", "Toggle On"]]],
  ["Toast Notifications", [["--color-toast-success-bg", "Success Background"], ["--color-toast-success-border", "Success Border"], ["--color-toast-success-text", "Success Text"], ["--color-toast-error-bg", "Error Background"], ["--color-toast-error-border", "Error Border"], ["--color-toast-error-text", "Error Text"]]],
];

const INTENSITIES: [GlowIntensity, string][] = [["low", "Low"], ["medium", "Med"], ["high", "High"]];

/** A color well and its hex field, side by side. */
interface ColorPair {
  swatch: HTMLInputElement;
  hex: HTMLInputElement;
}

function colorPair(name: string, ids?: { swatch: string; hex: string }): { wrap: HTMLElement } & ColorPair {
  const swatch = h("input", { id: ids?.swatch, class: "te-swatch", attrs: { type: "color", "aria-label": `${name} color` } }) as HTMLInputElement;
  const hex = h("input", { id: ids?.hex, class: "te-hex", attrs: { type: "text", maxlength: "7", spellcheck: "false", "aria-label": `${name} hex code` } }) as HTMLInputElement;
  return { wrap: h("span", { class: "te-swatch-wrap" }, swatch, hex), swatch, hex };
}

/** One gradient or glow on the Advanced tab. */
interface AdvancedPart {
  toggle: HTMLInputElement;
  controls: HTMLElement;
  colorA?: ColorPair;
  colorB?: ColorPair;
  angle?: HTMLInputElement;
  glow?: ColorPair;
  intensity?: { value: GlowIntensity; buttons: HTMLElement[] };
}

let built: ThemeEditor | null = null;

/** Builds the editor and its delete window (once). `returnTo` reopens
 *  Choose Theme on its Custom tab. */
export function createThemeEditor(o: { returnTo: () => void }): ThemeEditor {
  if (built) return built;

  /* ── Header ──────────────────────────────────────────────────────────── */
  const backBtn = h("button", { id: "themeEditorBack", class: "modal-close-btn modal-header-left", attrs: { type: "button", title: "Back to Choose Theme", "aria-label": "Back to Choose Theme" } });
  backBtn.innerHTML = BACK_SVG;
  const title = h("span", { id: "themeEditorTitle", text: "Create Custom Theme" });
  const closeBtn = h("button", { id: "themeEditorClose", class: "modal-close-btn modal-header-right", attrs: { type: "button", title: "Close", "aria-label": "Close" } });
  closeBtn.innerHTML = CLOSE_SVG;

  /* ── Name and base ───────────────────────────────────────────────────── */
  const nameInput = h("input", { id: "teNameInput", class: "te-name-input", attrs: { type: "text", placeholder: "My Theme", autocomplete: "off", maxlength: String(MAX_CUSTOM_THEME_NAME) } }) as HTMLInputElement;
  const baseSelect = h("select", { id: "teBaseSelect", class: "settings-select" }) as HTMLSelectElement;
  const currentOption = document.createElement("option");
  currentOption.value = "";
  currentOption.id = "teBaseCurrentOption";
  currentOption.textContent = "Current theme";
  baseSelect.appendChild(currentOption);
  const systemGroup = document.createElement("optgroup");
  systemGroup.label = "System Themes";
  for (const t of THEME_GROUPS.flatMap((g) => g.themes)) {
    const opt = document.createElement("option");
    opt.value = t.id;
    opt.textContent = t.label;
    systemGroup.appendChild(opt);
  }
  const customGroup = document.createElement("optgroup");
  customGroup.id = "teBaseCustomGroup";
  customGroup.label = "Custom Themes";
  customGroup.style.display = "none";
  baseSelect.append(systemGroup, customGroup);
  const topRow = h(
    "div",
    { class: "te-top-row" },
    h("div", { class: "te-name-field" }, h("label", { class: "te-field-label", text: "Theme Name", attrs: { for: "teNameInput" } }), nameInput),
    h("div", { class: "te-base-field" }, h("label", { class: "te-field-label", text: "Start fresh from:", attrs: { for: "teBaseSelect" } }), baseSelect),
  );

  const tabStrip = h(
    "div",
    { class: "modal-tabs" },
    h("button", { class: "modal-tab active", text: "General", attrs: { type: "button", "data-te-tab": "general" } }),
    h("button", { class: "modal-tab", text: "Advanced", attrs: { type: "button", "data-te-tab": "advanced" } }),
  );

  /* ── General: a swatch per variable ──────────────────────────────────── */
  const swatches = new Map<string, ColorPair>();
  const general = h("div", { id: "teTabGeneral", class: "te-tab-pane te-groups" });
  for (const [group, vars] of GENERAL_GROUPS) {
    const g = h("div", { class: "te-group", attrs: { role: "group", "aria-label": group } }, h("div", { class: "te-group-label", text: group, attrs: { "aria-hidden": "true" } }));
    for (const [varName, label] of vars) {
      const pair = colorPair(label);
      swatches.set(varName, pair);
      g.appendChild(
        h(
          "div",
          { class: "te-row", attrs: { "data-var": varName } },
          pair.wrap,
          h("span", { class: "te-label", attrs: { "data-css": varName, "aria-hidden": "true" } }, h("span", { class: "te-label-text", text: label })),
        ),
      );
    }
    general.appendChild(g);
  }

  /* ── Advanced: gradients and glows ───────────────────────────────────── */
  const advanced = h("div", { id: "teTabAdvanced", class: "te-tab-pane te-groups", style: "display:none;" });
  const parts: Record<keyof AdvancedOptions, AdvancedPart> = {} as Record<keyof AdvancedOptions, AdvancedPart>;

  function advRow(label: string, control: HTMLElement): HTMLElement {
    return h("div", { class: "te-adv-row" }, h("label", { class: "te-adv-label", text: label, attrs: { "aria-hidden": "true" } }), control);
  }

  function advToggle(id: string, label: string, name: string): { row: HTMLElement; input: HTMLInputElement } {
    const input = h("input", { id, attrs: { type: "checkbox", "aria-label": name } }) as HTMLInputElement;
    return { row: advRow(label, h("label", { class: "toggle-switch te-adv-toggle" }, input, h("span", { class: "toggle-slider" }))), input };
  }

  function gradientPart(key: "headerGradient" | "bodyGradient", stem: string, group: string, defaultAngle: number): HTMLElement[] {
    const t = advToggle(`te${stem}GradientToggle`, "Use gradient", `${group}: use gradient`);
    const a = colorPair(`${group} gradient, first`, { swatch: `te${stem}ColorA`, hex: `te${stem}ColorAHex` });
    const b = colorPair(`${group} gradient, second`, { swatch: `te${stem}ColorB`, hex: `te${stem}ColorBHex` });
    const angle = h("input", { id: `te${stem}Angle`, class: "te-angle-input", attrs: { type: "number", min: "0", max: "360", value: String(defaultAngle), "aria-label": `${group} gradient angle, in degrees` } }) as HTMLInputElement;
    const controls = h(
      "div",
      { id: `te${stem}GradientControls`, class: "te-adv-sub", style: "display:none;" },
      advRow("Color A", a.wrap),
      advRow("Color B", b.wrap),
      advRow("Angle", h("div", { class: "te-angle-wrap" }, angle, h("span", { class: "te-angle-deg", text: "\u00b0", attrs: { "aria-hidden": "true" } }))),
    );
    parts[key] = { toggle: t.input, controls, colorA: a, colorB: b, angle };
    return [t.row, controls];
  }

  function glowPart(key: "headerGlow" | "modalGlow" | "panelGlow" | "buttonGlow", stem: string, group: string, label: string, initial: GlowIntensity): HTMLElement[] {
    const t = advToggle(`te${stem}GlowToggle`, label, `${group}: ${label.toLowerCase()}`);
    const glow = colorPair(`${group} glow`, { swatch: `te${stem}GlowColor`, hex: `te${stem}GlowColorHex` });
    const buttons = INTENSITIES.map(([val, text]) =>
      h("button", {
        class: val === initial ? "te-intensity-btn te-intensity-active" : "te-intensity-btn",
        text,
        attrs: { type: "button", "data-target": `te${stem}GlowIntensity`, "data-val": val, "aria-pressed": String(val === initial), "aria-label": `${text === "Med" ? "Medium" : text} intensity` },
      }),
    );
    const wrap = h("div", { class: "te-intensity-wrap", attrs: { role: "group", "aria-label": `${group} glow intensity` } }, ...buttons);
    const controls = h("div", { id: `te${stem}GlowControls`, class: "te-adv-sub", style: "display:none;" }, advRow("Glow color", glow.wrap), advRow("Intensity", wrap));
    parts[key] = { toggle: t.input, controls, glow, intensity: { value: initial, buttons } };
    return [t.row, controls];
  }

  const advGroup = (label: string, ...children: HTMLElement[]): HTMLElement =>
    h("div", { class: "te-group", attrs: { role: "group", "aria-label": label } }, h("div", { class: "te-group-label", text: label, attrs: { "aria-hidden": "true" } }), ...children);

  advanced.append(
    advGroup("Header Bar", ...gradientPart("headerGradient", "Header", "Header Bar", 90), ...glowPart("headerGlow", "Header", "Header Bar", "Header glow", "high")),
    advGroup("App Body Background", ...gradientPart("bodyGradient", "Body", "App Body Background", 160)),
    advGroup("Modals", ...glowPart("modalGlow", "Modal", "Modals", "Modal glow", "medium")),
    advGroup("Panels", ...glowPart("panelGlow", "Panel", "Panels", "Panel glow", "medium")),
    advGroup("Buttons", ...glowPart("buttonGlow", "Button", "Buttons", "Button glow", "medium")),
  );

  const cancelBtn = h("button", { id: "teCancel", class: "modal-cancel-btn", text: "Cancel", attrs: { type: "button" } });
  const saveBtn = h("button", { id: "teSave", text: "Save Theme", attrs: { type: "button" } });

  const backdrop = h(
    "div",
    { id: "themeEditorBackdrop", class: "modal-backdrop", style: "display: none;" },
    h(
      "div",
      { id: "themeEditorModal", class: "modal theme-editor-modal" },
      h("div", { class: "modal-header" }, backBtn, title, closeBtn),
      h("div", { class: "modal-body theme-editor-body" }, topRow, tabStrip, general, advanced, h("div", { class: "te-footer" }, cancelBtn, saveBtn)),
    ),
  );
  document.body.appendChild(backdrop);

  /* ── A swatch's variable name, after two seconds' hover ──────────────────
     For someone building a theme by hand: which CSS variable a swatch sets.
     Only over the label's text, and only for a mouse; the name is a detail
     for a theme author, and the swatch's own name says what it colors. */
  const varTip = h("div", { id: "teVarTooltip", class: "te-var-tooltip", style: "display:none;", attrs: { "aria-hidden": "true" } });
  document.body.appendChild(varTip);
  let varTipTimer: ReturnType<typeof setTimeout> | null = null;
  for (const text of general.querySelectorAll<HTMLElement>(".te-label-text")) {
    const label = text.closest<HTMLElement>(".te-label")!;
    text.addEventListener("mouseenter", (e) => {
      if (e.target !== text) return;
      varTipTimer = setTimeout(() => {
        varTip.textContent = label.dataset.css ?? "";
        varTip.style.display = "block";
        requestAnimationFrame(() => varTip.classList.add("visible"));
        const rect = text.getBoundingClientRect();
        varTip.style.left = `${rect.left}px`;
        varTip.style.top = `${rect.bottom + 4}px`;
      }, 2000);
    });
    text.addEventListener("mousemove", (e) => {
      if (!varTip.classList.contains("visible")) return;
      varTip.style.left = `${e.clientX + 10}px`;
      varTip.style.top = `${e.clientY + 16}px`;
    });
    text.addEventListener("mouseleave", () => {
      if (varTipTimer) clearTimeout(varTipTimer);
      varTipTimer = null;
      varTip.classList.remove("visible");
      varTip.style.display = "none";
    });
  }

  /* ── State ───────────────────────────────────────────────────────────── */
  let mode: "create" | "edit" = "create";
  let editId: string | null = null;
  let prevTheme = DEFAULT_THEME_ID;
  let workingVars: Record<string, string> = {};
  let workingAdv: AdvancedOptions = {};
  // What the editor opened with, which the base list's first entry puts back.
  let seedVars: Record<string, string> = {};
  let seedAdv: AdvancedOptions = {};
  let saved = false;
  const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));

  /** Every theme variable as the page computes it now, as six-digit hex. */
  function readCurrentVars(): Record<string, string> {
    const style = getComputedStyle(document.documentElement);
    const vars: Record<string, string> = {};
    for (const v of THEME_VARIABLES) vars[v] = cssColorToHex(style.getPropertyValue(v).trim()) ?? "#000000";
    return vars;
  }

  /** Points the theme link at a sheet and resolves once it's in. A sheet
   *  the browser already has fires no load, so it never waits past 150 ms. */
  function swapSheet(href: string): Promise<void> {
    const l = themeLinkElement();
    return new Promise<void>((resolve) => {
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        if (l.onload === finish) l.onload = null;
        resolve();
      };
      l.onload = finish;
      l.href = href;
      setTimeout(finish, 150);
    });
  }

  /** A built-in theme's colors, read by loading its sheet just long enough. */
  async function readSystemThemeVars(themeId: string): Promise<Record<string, string>> {
    clearCustomTheme();
    await swapSheet(themeUrl(themeId));
    const vars = readCurrentVars();
    await swapSheet(themeUrl(BASE_THEME_ID));
    return vars;
  }

  function populateSwatches(vars: Record<string, string>): void {
    for (const [varName, pair] of swatches) {
      const hex = cssColorToHex(vars[varName] ?? "#000000") ?? "#000000";
      pair.swatch.value = hex;
      pair.hex.value = hex.toUpperCase();
      workingVars[varName] = hex;
    }
  }

  function setIntensity(part: AdvancedPart, value: GlowIntensity): void {
    if (!part.intensity) return;
    part.intensity.value = value;
    for (const btn of part.intensity.buttons) {
      const on = btn.dataset.val === value;
      btn.classList.toggle("te-intensity-active", on);
      btn.setAttribute("aria-pressed", String(on));
    }
  }

  function populateAdvanced(adv: AdvancedOptions): void {
    workingAdv = copy(adv);
    for (const [key, part] of Object.entries(parts) as [keyof AdvancedOptions, AdvancedPart][]) {
      const value = adv[key];
      part.toggle.checked = !!value;
      part.controls.style.display = value ? "" : "none";
      if (!value) continue;
      if ("angle" in value) {
        setPair(part.colorA!, value.colorA);
        setPair(part.colorB!, value.colorB);
        part.angle!.value = String(value.angle);
      } else {
        setPair(part.glow!, value.color);
        setIntensity(part, value.intensity);
      }
    }
  }

  function setPair(pair: ColorPair, hex: string): void {
    pair.swatch.value = hex;
    pair.hex.value = hex.toUpperCase();
  }

  /** Puts the working colors and extras on the app, exactly. */
  function livePreview(): void {
    paintCustomTheme({ vars: workingVars, advanced: workingAdv });
  }

  function syncAdvanced(): void {
    workingAdv = {};
    for (const [key, part] of Object.entries(parts) as [keyof AdvancedOptions, AdvancedPart][]) {
      if (!part.toggle.checked) continue;
      if (part.angle) {
        const fallback = key === "bodyGradient" ? 160 : 90;
        (workingAdv as Record<string, unknown>)[key] = { colorA: part.colorA!.swatch.value, colorB: part.colorB!.swatch.value, angle: parseInt(part.angle.value, 10) || fallback };
      } else {
        (workingAdv as Record<string, unknown>)[key] = { color: part.glow!.swatch.value, intensity: part.intensity!.value };
      }
    }
    livePreview();
  }

  /* ── Wiring ──────────────────────────────────────────────────────────── */
  /** A well and its hex field kept in step. The hex field only takes a
   *  full code, is never rewritten while being typed in, and is tidied when
   *  it's left; Enter leaves it. */
  function wirePair(pair: ColorPair, onChange: (hex: string) => void): void {
    pair.swatch.addEventListener("input", () => {
      if (document.activeElement !== pair.hex) pair.hex.value = pair.swatch.value.toUpperCase();
      onChange(pair.swatch.value);
    });
    pair.hex.addEventListener("input", () => {
      const raw = pair.hex.value.trim();
      const hex = cssColorToHex(raw.startsWith("#") ? raw : "#" + raw);
      if (!hex) return;
      pair.swatch.value = hex;
      onChange(hex);
    });
    pair.hex.addEventListener("blur", () => (pair.hex.value = pair.swatch.value.toUpperCase()));
    pair.hex.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter") pair.hex.blur();
    });
  }

  for (const [varName, pair] of swatches) {
    wirePair(pair, (hex) => {
      workingVars[varName] = hex;
      livePreview();
    });
  }

  /** Each gradient or glow, when switched on with no colors yet, starts
   *  from the working theme's own colors. */
  const startColors: Record<keyof AdvancedOptions, [string, string][]> = {
    headerGradient: [["--color-btn", "#2563eb"], ["--color-panel", "#0f172a"]],
    headerGlow: [["--color-btn", "#2563eb"]],
    bodyGradient: [["--color-bg", "#0b1220"], ["--color-panel", "#0f172a"]],
    modalGlow: [["--color-btn", "#2563eb"]],
    panelGlow: [["--color-border", "#1f2937"]],
    buttonGlow: [["--color-btn", "#2563eb"]],
  };

  for (const [key, part] of Object.entries(parts) as [keyof AdvancedOptions, AdvancedPart][]) {
    part.toggle.addEventListener("change", () => {
      part.controls.style.display = part.toggle.checked ? "" : "none";
      if (part.toggle.checked) {
        const pairs = part.glow ? [part.glow] : [part.colorA!, part.colorB!];
        pairs.forEach((pair, i) => {
          const [v, fallback] = startColors[key][i]!;
          if (!pair.swatch.value) pair.swatch.value = workingVars[v] ?? fallback;
          pair.hex.value = pair.swatch.value.toUpperCase();
        });
      }
      syncAdvanced();
    });
    for (const pair of [part.colorA, part.colorB, part.glow]) if (pair) wirePair(pair, syncAdvanced);
    part.angle?.addEventListener("input", syncAdvanced);
    for (const btn of part.intensity?.buttons ?? []) {
      btn.addEventListener("click", () => {
        setIntensity(part, btn.dataset.val as GlowIntensity);
        syncAdvanced();
      });
    }
  }

  baseSelect.addEventListener("change", async () => {
    const val = baseSelect.value;
    if (val === "") {
      // Back to what the editor opened with; edits since are dropped, which
      // is what "start fresh from" means.
      workingVars = { ...seedVars };
      workingAdv = copy(seedAdv);
    } else if (val.startsWith("custom:")) {
      const theme = findCustomTheme(val.slice(7));
      if (theme) {
        workingVars = { ...theme.vars };
        workingAdv = copy(theme.advanced);
      }
    } else {
      workingVars = await readSystemThemeVars(val);
      workingAdv = {};
    }
    populateSwatches(workingVars);
    populateAdvanced(workingAdv);
    livePreview();
  });

  /* ── The window ──────────────────────────────────────────────────────── */
  const tabs = new ModalTabs<"general" | "advanced">({
    scope: "#themeEditorModal",
    key: "teTab",
    panes: { general: "teTabGeneral", advanced: "teTabAdvanced" },
  });

  /** Every way out but Save puts the theme back as it was and returns to
   *  Choose Theme. */
  const modal = new Modal(backdrop, {
    closeOnEsc: true,
    closeOnBackdrop: false,
    tabs,
    onOpen: () => {
      general.scrollTo?.(0, 0);
      advanced.scrollTo?.(0, 0);
    },
    onClosed: () => {
      if (!saved) {
        revertPreview();
        o.returnTo();
      }
      saved = false;
    },
  });

  function revertPreview(): void {
    clearCustomTheme();
    applyTheme(prevTheme);
  }

  function open(m: "create" | "edit", id?: string): void {
    mode = m;
    editId = id ?? null;
    prevTheme = themeSettings().theme;
    tabs.select("general");
    if (m === "create") {
      title.textContent = "Create Custom Theme";
      nameInput.value = "";
      // Read before the swap to the base sheet below, or this would measure
      // the base sheet instead of the theme on screen.
      workingVars = readCurrentVars();
      currentOption.textContent = "Current theme (unchanged)";
      populateSwatches(workingVars);
      populateAdvanced({});
    } else {
      const theme = findCustomTheme(id!);
      if (!theme) return;
      title.textContent = "Edit Custom Theme";
      nameInput.value = theme.name;
      workingVars = { ...theme.vars };
      currentOption.textContent = "This theme's saved colors";
      populateSwatches(workingVars);
      populateAdvanced(theme.advanced);
    }
    seedVars = { ...workingVars };
    seedAdv = copy(workingAdv);
    baseSelect.value = "";

    customGroup.replaceChildren();
    for (const t of customThemes()) {
      if (m === "edit" && t.id === id) continue;
      const opt = document.createElement("option");
      opt.value = `custom:${t.id}`;
      opt.textContent = t.name;
      customGroup.appendChild(opt);
    }
    customGroup.style.display = customGroup.children.length > 0 ? "" : "none";

    // The working colors are inline variables, which outrank any sheet and
    // survive the swap, so the order of these two doesn't matter.
    livePreview();
    void swapSheet(themeUrl(BASE_THEME_ID));
    modal.open();
  }

  backBtn.addEventListener("click", () => modal.close());
  closeBtn.addEventListener("click", () => modal.close());
  cancelBtn.addEventListener("click", () => modal.close());

  saveBtn.addEventListener("click", async () => {
    const name = cleanThemeName(nameInput.value);
    if (!name) {
      flash("Please enter a valid theme name", "error");
      nameInput.focus();
      return;
    }
    if (customThemes().some((t) => t.name.toLowerCase() === name.toLowerCase() && t.id !== editId)) {
      flash(`A theme named "${name}" already exists.`, "error");
      nameInput.focus();
      return;
    }
    syncAdvanced();
    if (mode === "create") {
      const theme: CustomTheme = { id: newCustomThemeId(), name, vars: { ...workingVars }, advanced: copy(workingAdv) };
      customThemes().push(theme);
      if (!(await saveCustomThemes())) {
        // Not saved, so not kept: the list stays what's on disk.
        setCustomThemes(customThemes().filter((t) => t !== theme));
        return;
      }
      setActiveCustomId(theme.id);
      // A new theme becomes the one in use.
      chooseTheme("custom");
      saved = true;
      modal.close();
      o.returnTo();
      flash(`Theme "${name}" created`, "success");
    } else {
      const theme = findCustomTheme(editId!)!;
      theme.name = name;
      theme.vars = { ...workingVars };
      theme.advanced = copy(workingAdv);
      if (!(await saveCustomThemes())) return;
      // An edit goes back to the theme that was on; choosing is the user's.
      revertPreview();
      saved = true;
      modal.close();
      o.returnTo();
      flash(`Theme "${name}" saved`, "success");
    }
  });

  /* ── Deleting ────────────────────────────────────────────────────────── */
  const delBack = h("button", { id: "customThemeDeleteBack", class: "modal-close-btn modal-header-left", attrs: { type: "button", title: "Back to Choose Theme", "aria-label": "Back to Choose Theme" } });
  delBack.innerHTML = BACK_SVG;
  const delMsg = h("p", { id: "customThemeDeleteMsg", text: "Are you sure you want to delete this theme?" });
  const delConfirm = h("button", { id: "customThemeDeleteConfirmBtn", class: "danger-btn", text: "Delete", attrs: { type: "button" } });
  const delCancel = h("button", { id: "customThemeDeleteCancelBtn", class: "modal-cancel-btn", text: "Cancel", attrs: { type: "button" } });
  const delBackdrop = h(
    "div",
    { id: "customThemeDeleteBackdrop", class: "modal-backdrop", style: "display: none;" },
    h(
      "div",
      { id: "customThemeDeleteModal", class: "modal" },
      h("div", { class: "modal-header" }, delBack, h("span", { text: "Delete Custom Theme" })),
      h("div", { class: "modal-body exit-modal-body" }, delMsg, h("div", { class: "exit-modal-actions" }, delConfirm, delCancel)),
    ),
  );
  document.body.appendChild(delBackdrop);

  let pendingDelete: string | null = null;
  const delModal = new Modal(delBackdrop, { onClosed: () => (pendingDelete = null) });

  function backFromDelete(): void {
    delModal.close();
    o.returnTo();
  }
  delBack.addEventListener("click", backFromDelete);
  delCancel.addEventListener("click", backFromDelete);

  delConfirm.addEventListener("click", async () => {
    const id = pendingDelete;
    const theme = id ? findCustomTheme(id) : undefined;
    if (!id || !theme) {
      backFromDelete();
      return;
    }
    const wasActive = themeSettings().theme === "custom" && getActiveCustomId() === id;
    const before = customThemes();
    setCustomThemes(before.filter((t) => t.id !== id));
    if (!(await saveCustomThemes())) {
      setCustomThemes(before);
      return;
    }
    delModal.close();
    if (wasActive) {
      // The theme in use is gone; the app goes back to the default.
      setActiveCustomId(null);
      chooseTheme(DEFAULT_THEME_ID);
    }
    o.returnTo();
    flash(`Theme "${theme.name}" deleted`, "success");
  });

  built = {
    open: open as ThemeEditor["open"],
    requestDelete(id: string) {
      const theme = findCustomTheme(id);
      if (!theme) return;
      pendingDelete = id;
      delMsg.textContent = `Are you sure you want to delete "${theme.name}"? This cannot be undone.`;
      delModal.open();
    },
    modal,
  };
  return built;
}
