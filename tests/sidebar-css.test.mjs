/* =============================================================================
   THE SIDEBAR'S STYLES AND THEME LAYER
   -----------------------------------------------------------------------------
   sidebar/sidebar.css, sidebar/home.css and sidebar/themes/: the buttons laid
   over each row and card draw nothing but a visible focus ring, the pulses
   stop under reduced motion, and a theme's sidebar layer is served after the
   other library layers and before the app's.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readTheme, SIDEBAR_THEMES_DIR, SOUND_THEMES_DIR } from "../vite/themes.mjs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const sidebarCss = read("sidebar/sidebar.css");
const homeCss = read("sidebar/home.css");

/** The declarations of the first rule whose selector is exactly `sel`. */
function rule(css, sel) {
  const at = css.indexOf(`${sel} {`);
  assert.ok(at !== -1, `no rule for ${sel}`);
  return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
}

test("the row and card buttons draw nothing of their own", () => {
  for (const [css, sel] of [
    [sidebarCss, "#sidebar .nav-item > .nav-item-btn"],
    [homeCss, ".tool-card-grid .tool-card > .tool-card-btn"],
  ]) {
    const body = rule(css, sel);
    for (const decl of ["position: absolute", "inset: 0", "background: transparent", "border: none", "box-shadow: none"]) {
      assert.ok(body.includes(decl), `${sel} has ${decl}`);
    }
  }
});

test("keyboard focus on a row or card shows a real outline, not only a shadow", () => {
  assert.match(rule(sidebarCss, "#sidebar .nav-item > .nav-item-btn:focus-visible"), /outline: 2px solid var\(--color-accent\)/);
  assert.match(rule(homeCss, ".tool-card-grid .tool-card > .tool-card-btn:focus-visible"), /outline: 2px solid var\(--color-accent\)/);
});

test("the pulses stop under reduced motion, keeping the lit state", () => {
  assert.match(sidebarCss, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.nav-item\.attention-pulse[\s\S]*?animation: none/);
  assert.match(homeCss, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.tool-card\.attention-pulse[\s\S]*?animation: none/);
});

test("the view modes hide the title bar and sidebar, and the second hides the tool headers", () => {
  assert.match(sidebarCss, /body\.immersive #titleBar \{\s*display: none;/);
  assert.match(sidebarCss, /body\.immersive-headers \.tool-view-header,\s*body\.immersive-headers \.section-header \{\s*display: none;/);
});

test("a theme's sidebar layer comes after the sound layer and before the app's", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rb-sidebar-css-"));
  try {
    fs.writeFileSync(path.join(dir, "blades.css"), "/* APP LAYER */\n");
    const css = readTheme("blades", { appThemesDir: dir });
    const side = fs.readFileSync(path.join(SIDEBAR_THEMES_DIR, "blades.css"), "utf8");
    const at = css.indexOf(side);
    assert.ok(at !== -1, "the sidebar layer is in the sheet");
    assert.ok(css.indexOf("/* APP LAYER */") > at);
    const sound = path.join(SOUND_THEMES_DIR, "blades.css");
    if (fs.existsSync(sound)) assert.ok(css.indexOf(fs.readFileSync(sound, "utf8")) < at);
    assert.ok(!readTheme("blades", { appThemesDir: dir, sidebar: false }).includes(side));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith("rb-sidebar-css-")), [], "no temporary folders left");
});

test("Blades' sidebar layer holds the five palettes on every surface the sidebar stamps", () => {
  const side = fs.readFileSync(path.join(SIDEBAR_THEMES_DIR, "blades.css"), "utf8");
  for (let n = 1; n <= 5; n++) {
    for (const sel of [`.nav-item[data-blade="${n}"]`, `.tool-card[data-blade="${n}"]`, `.tool-view[data-blade="${n}"]`, `body[data-active-blade="${n}"] .modal-backdrop`]) {
      assert.ok(side.includes(sel), sel);
    }
  }
});
