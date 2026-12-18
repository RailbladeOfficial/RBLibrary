/* =============================================================================
   FOCUS RINGS ON THE BASE CONTROLS
   -----------------------------------------------------------------------------
   Read off controls/controls.css and each theme's control layer. Before
   RBLibrary 0.5.0, ten themes turned the ring off on fields and showed focus
   only by a border color, the checkbox's ring was a box-shadow (which
   Windows' high contrast modes drop), and a switch reached by Tab showed
   nothing at all. The rules are in docs/accessibility.md.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Each rule as { selectors, body }, comments stripped. Flat rules only,
 *  which is all these files have outside @media. */
function rules(css) {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1].split(",").map((s) => s.trim()).filter(Boolean),
    body: m[2],
  }));
}

const hasOutline = (body) => /outline\s*:\s*(?!none|0\b)[^;]+/.test(body) || /outline\s*:\s*revert/.test(body);

test("a theme that turns a field's ring off gives it a real outline on keyboard focus", () => {
  const missing = [];
  for (const f of fs.readdirSync(path.join(ROOT, "controls/themes"))) {
    const rs = rules(read(`controls/themes/${f}`));
    for (const r of rs) {
      if (!/outline\s*:\s*none/.test(r.body)) continue;
      for (const sel of r.selectors.filter((s) => /^(input|select|textarea):focus$/.test(s))) {
        const field = sel.replace(":focus", "");
        const ringed = rs.some((o) => o.selectors.includes(`${field}:focus-visible`) && hasOutline(o.body));
        if (!ringed) missing.push(`${f}: ${field}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test("no control's only focus ring is a box-shadow", () => {
  const css = read("controls/controls.css");
  const checkbox = rules(css).find((r) => r.selectors.includes('input[type="checkbox"]:not(.toggle-switch input):focus-visible'));
  assert.ok(checkbox, "the checkbox has no keyboard focus rule");
  assert.ok(hasOutline(checkbox.body), "the checkbox's ring is a shadow only");
});

test("a switch shows keyboard focus on the slider it draws", () => {
  const slider = rules(read("controls/controls.css")).find((r) => r.selectors.includes(".toggle-switch input:focus-visible + .toggle-slider"));
  assert.ok(slider && hasOutline(slider.body), "a switch reached by Tab shows nothing");
});
