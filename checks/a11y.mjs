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
  const { JSDOM } = await load("jsdom");
  return new JSDOM(html, { url: "http://localhost/", runScripts: "outside-only", pretendToBeVisual: true }).window;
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
  return result.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    targets: v.nodes.map((n) => n.target.join(" ")),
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
