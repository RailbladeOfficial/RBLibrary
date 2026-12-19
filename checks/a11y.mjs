/* =============================================================================
   THE AUTOMATED ACCESSIBILITY CHECK
   -----------------------------------------------------------------------------
   Runs axe-core, the usual automated accessibility checker, on a page built in
   jsdom: an app's index.html, or a shared piece built by a test. It finds what
   a machine can: a button or field with no name, a missing label, a role or
   ARIA attribute used wrongly, an id used twice, a list or table put together
   wrongly.

   What it can't find is most of what matters, so it never replaces a pass
   with NVDA (STANDARDS.md, Accessibility): whether the names make sense, where
   focus goes, what is announced. jsdom draws nothing, so color contrast is
   not checked here either (rules that need a drawn page are switched off).

   axe-core and jsdom are dev dependencies, not RBLibrary's own: an app that
   uses this adds them to its devDependencies.

     import { axeCheck, pageFrom } from "rblibrary/checks/a11y";
     const violations = await axeCheck(pageFrom(html));
   ========================================================================== */

import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/** Rules that need a drawn page, which jsdom can't give. */
export const NEEDS_RENDERING = ["color-contrast", "color-contrast-enhanced", "link-in-text-block", "target-size"];

/** The import, named, so a missing dev dependency says what to add. */
async function load(name) {
  try {
    return await import(name);
  } catch (e) {
    throw new Error(`the accessibility check needs ${name}: add it to the app's devDependencies (${e.message})`);
  }
}

/**
 * A jsdom window holding `html`, with no scripts run (the page's own code
 * isn't needed to read its markup, and might not run outside the app). It
 * has a real address, so storage works as it does in the app.
 */
export async function pageFrom(html) {
  const { JSDOM, VirtualConsole } = await load("jsdom");
  // jsdom says so when the page asks for something it doesn't have (a canvas
  // to draw on); that's jsdom, not the page, so it's not printed. Anything
  // else it reports still is.
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (e) => {
    if (!/^Not implemented/.test(e.message)) console.error(e);
  });
  return new JSDOM(html, { url: "http://localhost/", runScripts: "outside-only", pretendToBeVisual: true, virtualConsole }).window;
}

/**
 * Shows everything the page starts with hidden, so axe checks every screen
 * and window, not only the first one: axe skips what isn't shown, and an
 * app's index.html holds most of its screens hidden until they're opened.
 * Takes away `hidden` attributes and inline `display: none` (jsdom loads no
 * stylesheets, so those are the only ways the markup hides anything).
 * `aria-hidden` is left alone: it's what a screen reader is told, so it's
 * part of what's being checked. Returns how many elements it showed.
 */
export function revealAll(window) {
  let shown = 0;
  for (const el of window.document.querySelectorAll("[hidden], [style]")) {
    if (el.hasAttribute("hidden")) {
      el.removeAttribute("hidden");
      shown++;
    }
    if (/display\s*:\s*none/i.test(el.getAttribute("style") ?? "")) {
      el.style.removeProperty("display");
      shown++;
    }
  }
  return shown;
}

/**
 * Runs axe on `window`'s document (or the part `context` names). Resolves
 * with the violations, simplified: [{ id, impact, help, targets: [selector] }].
 * `disable` switches off more rules by id.
 */
export async function axeCheck(window, { context, disable = [] } = {}) {
  await load("axe-core");
  if (!window.axe) window.eval(fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8"));
  const rules = Object.fromEntries([...NEEDS_RENDERING, ...disable].map((id) => [id, { enabled: false }]));
  const result = await window.axe.run(context ?? window.document, { rules, resultTypes: ["violations"] });
  // Array.from, not .map: axe's arrays belong to the page's window, and a
  // test comparing them with its own [] would see two different kinds of array.
  return Array.from(result.violations, (v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    targets: Array.from(v.nodes, (n) => Array.from(n.target).join(" ")),
  }));
}

/**
 * Violations as "rule: selector" lines, one per element, for an assertion
 * message that says exactly what to fix.
 */
export const describe = (violations) =>
  violations.flatMap((v) => v.targets.map((t) => `${v.id} (${v.impact}): ${t}  [${v.help}]`));

/**
 * Compares violations with an app's known count per rule, like the house
 * checks' `known`: new ones fail, and a rule now below its count says to
 * lower it.
 */
export function againstKnownRules(violations, known = {}) {
  const problems = [];
  const counts = new Map(violations.map((v) => [v.id, v.targets.length]));
  for (const v of violations) {
    const allowed = known[v.id] ?? 0;
    if (v.targets.length > allowed) {
      problems.push(`${v.id}: ${v.targets.length} found, ${allowed} known  [${v.help}]`, ...v.targets.map((t) => `  ${t}`));
    }
  }
  for (const [id, allowed] of Object.entries(known)) {
    const now = counts.get(id) ?? 0;
    if (now < allowed) problems.push(`${id} is down to ${now} from the ${allowed} known: lower its count to ${now}`);
  }
  return problems;
}
