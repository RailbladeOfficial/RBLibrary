/* =============================================================================
   RANDOM PALETTES
   -----------------------------------------------------------------------------
   The Random theme's two palette makers. Harmonized builds a palette whose
   colors go together: one base hue, an accent across the wheel, lightness
   matched to whether it came out dark or light. Chaotic picks every color on
   its own. Both fill every variable in THEME_VARIABLES, so a palette painted
   over base-theme.css leaves nothing unset. Moved from Swiss RB Knife's
   random-theme.ts.

   Each takes the random-number source to use, Math.random by default, so a
   test can repeat a roll exactly.
   ========================================================================== */

/** A palette: theme variable name to color. */
export type Palette = Record<string, string>;

let rand: () => number = Math.random;

function rInt(min: number, max: number): number {
  return Math.floor(rand() * (max - min + 1)) + min;
}

function hslToHex(h: number, s: number, l: number): string {
  const sn = s / 100,
    ln = l / 100;
  const a = sn * Math.min(ln, 1 - ln);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = ln - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

export function generateRandomPalette(random: () => number = Math.random): Record<string, string> {
  rand = random;
  const baseHue = rInt(0, 359);
  const accentHue = (baseHue + rInt(120, 200)) % 360;
  const dangerHue = (baseHue + rInt(30, 60)) % 360;
  const isDark = rand() > 0.4;

  const bg = isDark
    ? hslToHex(baseHue, rInt(15, 35), rInt(8, 18))
    : hslToHex(baseHue, rInt(10, 30), rInt(88, 97));
  const panel = isDark
    ? hslToHex(baseHue, rInt(15, 35), rInt(13, 22))
    : hslToHex(baseHue, rInt(8, 25), rInt(93, 99));
  const inputBg = isDark
    ? hslToHex(baseHue, rInt(15, 30), rInt(17, 26))
    : hslToHex(baseHue, rInt(8, 20), rInt(88, 95));
  const border = hslToHex(baseHue, rInt(20, 45), rInt(35, 55));
  const borderD = hslToHex(accentHue, rInt(70, 100), rInt(45, 65));
  const text = isDark
    ? hslToHex(baseHue, rInt(10, 25), rInt(82, 96))
    : hslToHex(baseHue, rInt(10, 25), rInt(8, 18));
  const textMuted = isDark
    ? hslToHex(baseHue, rInt(10, 20), rInt(55, 70))
    : hslToHex(baseHue, rInt(10, 20), rInt(40, 55));
  const hover = isDark
    ? hslToHex(baseHue, rInt(15, 30), rInt(20, 30))
    : hslToHex(baseHue, rInt(10, 25), rInt(82, 90));
  const btn = hslToHex(accentHue, rInt(65, 100), rInt(40, 60));
  const btnHover = hslToHex(accentHue, rInt(65, 100), rInt(30, 48));
  // The bright highlight accent (active tabs, section titles, slider values):
  // a same-hue shade of the button color (lighter on dark themes, darker on
  // light themes) mirroring how the static themes relate --color-accent to
  // --color-btn (e.g. default #60a5fa vs #2563eb; light #1e40af vs #3b82f6).
  const accent = isDark
    ? hslToHex(accentHue, rInt(70, 95), rInt(62, 74))
    : hslToHex(accentHue, rInt(70, 95), rInt(28, 40));
  const btnText = isDark ? "#ffffff" : "#111111";
  const danger = hslToHex(dangerHue, rInt(70, 100), rInt(45, 60));
  const dangerSub = hslToHex(dangerHue, rInt(70, 100), rInt(45, 60)) + "26";
  const acIn = hslToHex(accentHue, rInt(65, 100), rInt(45, 65));
  const acView = hslToHex((accentHue + 60) % 360, rInt(50, 85), rInt(40, 60));
  const acTot = hslToHex(accentHue, rInt(65, 100), rInt(50, 68));
  const acEnt = hslToHex((baseHue + 60) % 360, rInt(50, 80), rInt(40, 58));
  const togOff = isDark
    ? hslToHex(baseHue, rInt(15, 30), rInt(22, 32))
    : hslToHex(baseHue, rInt(10, 20), rInt(75, 85));
  const togOn = hslToHex(accentHue, rInt(60, 90), rInt(45, 62));
  const tSBg = isDark
    ? hslToHex(120, rInt(20, 40), rInt(10, 20))
    : hslToHex(120, rInt(30, 50), rInt(88, 96));
  const tSBord = hslToHex(120, rInt(50, 80), rInt(35, 55));
  const tSText = isDark
    ? hslToHex(120, rInt(30, 50), rInt(70, 88))
    : hslToHex(120, rInt(30, 50), rInt(12, 28));
  const tEBg = isDark
    ? hslToHex(0, rInt(30, 50), rInt(10, 20))
    : hslToHex(0, rInt(30, 50), rInt(90, 97));
  const tEBord = hslToHex(0, rInt(60, 90), rInt(40, 58));
  const tEText = isDark
    ? hslToHex(0, rInt(30, 50), rInt(70, 88))
    : hslToHex(0, rInt(30, 50), rInt(12, 28));

  // Chart palette: 8 hues spread 45° apart from a random starting hue,
  // with alternating lightness increments so adjacent slices never match.
  // Saturation is moderate-to-high so colors pop on both dark and light themes.
  const chartBaseHue = rInt(0, 44); // 0-44 ensures we get a full even spread
  const chartColors: Record<string, string> = {};
  for (let i = 1; i <= 8; i++) {
    const hue = (chartBaseHue + (i - 1) * 45) % 360;
    // Alternate lightness: odd slots slightly lighter, even slightly darker
    // so even if two hues happen to be close, their lightness differs.
    const sat = isDark ? rInt(60, 85) : rInt(55, 80);
    const lit = isDark
      ? i % 2 === 1
        ? rInt(52, 65)
        : rInt(38, 50)
      : i % 2 === 1
        ? rInt(40, 52)
        : rInt(55, 67);
    chartColors[`--color-chart-${i}`] = hslToHex(hue, sat, lit);
  }

  // Changelog accents: 4 hues spread 90° apart from their own random start
  // (independent of baseHue/accentHue/chartBaseHue) so they're guaranteed
  // distinct from each other and from the rest of the palette, with lightness
  // matched to bg darkness the same way the button/accent colors are above.
  const clBaseHue = rInt(0, 89); // 0-89 ensures a full even spread across 4×90°
  const clLit = isDark ? rInt(55, 68) : rInt(38, 50);
  const clFeatures = hslToHex(clBaseHue, rInt(65, 90), clLit);
  const clImprovements = hslToHex((clBaseHue + 90) % 360, rInt(65, 90), clLit);
  const clBugfixes = hslToHex((clBaseHue + 180) % 360, rInt(65, 90), clLit);
  const clTool = hslToHex((clBaseHue + 270) % 360, rInt(65, 90), clLit);

  return {
    "--color-bg": bg,
    "--color-panel": panel,
    "--color-input-bg": inputBg,
    "--color-border": border,
    "--color-border-dashed": borderD,
    "--color-text": text,
    "--color-text-muted": textMuted,
    "--color-hover": hover,
    "--color-btn": btn,
    "--color-btn-hover": btnHover,
    "--color-accent": accent,
    "--color-btn-text": btnText,
    "--color-danger": danger,
    "--color-danger-subtle": dangerSub,
    "--color-success": tSBord,
    "--color-accent-input": acIn,
    "--color-accent-view": acView,
    "--color-accent-totals": acTot,
    "--color-accent-entries": acEnt,
    "--color-toggle-off": togOff,
    "--color-toggle-on": togOn,
    "--color-changelog-features": clFeatures,
    "--color-changelog-improvements": clImprovements,
    "--color-changelog-bugfixes": clBugfixes,
    "--color-changelog-tool": clTool,
    "--color-toast-success-bg": tSBg,
    "--color-toast-success-border": tSBord,
    "--color-toast-success-text": tSText,
    "--color-toast-error-bg": tEBg,
    "--color-toast-error-border": tEBord,
    "--color-toast-error-text": tEText,
    ...chartColors,
  };
}

export function generateChaoticPalette(random: () => number = Math.random): Record<string, string> {
  rand = random;
  const rHex = () => hslToHex(rInt(0, 359), rInt(0, 100), rInt(10, 90));
  return {
    "--color-bg": rHex(),
    "--color-panel": rHex(),
    "--color-input-bg": rHex(),
    "--color-border": rHex(),
    "--color-border-dashed": rHex(),
    "--color-text": rHex(),
    "--color-text-muted": rHex(),
    "--color-hover": rHex(),
    "--color-btn": rHex(),
    "--color-btn-hover": rHex(),
    "--color-accent": rHex(),
    "--color-btn-text": rHex(),
    "--color-danger": rHex(),
    "--color-danger-subtle": rHex(),
    "--color-success": rHex(),
    "--color-accent-input": rHex(),
    "--color-accent-view": rHex(),
    "--color-accent-totals": rHex(),
    "--color-accent-entries": rHex(),
    "--color-toggle-off": rHex(),
    "--color-toggle-on": rHex(),
    "--color-changelog-features": rHex(),
    "--color-changelog-improvements": rHex(),
    "--color-changelog-bugfixes": rHex(),
    "--color-changelog-tool": rHex(),
    "--color-toast-success-bg": rHex(),
    "--color-toast-success-border": rHex(),
    "--color-toast-success-text": rHex(),
    "--color-toast-error-bg": rHex(),
    "--color-toast-error-border": rHex(),
    "--color-toast-error-text": rHex(),
    "--color-chart-1": rHex(),
    "--color-chart-2": rHex(),
    "--color-chart-3": rHex(),
    "--color-chart-4": rHex(),
    "--color-chart-5": rHex(),
    "--color-chart-6": rHex(),
    "--color-chart-7": rHex(),
    "--color-chart-8": rHex(),
  };
}
