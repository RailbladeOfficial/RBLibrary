/* =============================================================================
   THE HOUSE CHECKS, THE SAME IN EVERY APP
   -----------------------------------------------------------------------------
   The writing and file rules in STANDARDS.md, as checks an app runs in its
   own `npm test`. One test file is enough:

     // scripts/checks/standards.test.mjs
     import { standardChecks } from "rblibrary/checks";
     standardChecks({ root: ROOT, themeCss: ["app-themes/"], known: { ... } });

   Each check reads the files git tracks (so node_modules, build output and
   the private dev/ folder are never read) and returns what breaks the rule as
   "file:line: text" strings, so a failure says exactly where to look.

   KNOWN. An app that is part way through cleaning something up lists how many
   of each it still has, per file, in `known`. The check then fails only on a
   NEW one, or when a file has FEWER than listed (so the list comes down as the
   cleanup goes on, and can't quietly hide new ones under an old count).

   The checks:
     usEnglish       British spellings (colour, cancelled, organise...)
     emDashes        em dashes, apart from a lone one standing for "no value"
     themeColors     colors written into CSS instead of a theme variable
     encoding        not UTF-8, a byte order mark, or an invisible character
     projectDocs     README, SECURITY, CONTRIBUTING, LICENSE, ATTRIBUTION,
                     CHANGELOG, at the top of the project
   The accessibility check, which needs a page, is in rblibrary/checks/a11y.
   ========================================================================== */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

import { BRITISH } from "./british.mjs";

/** Extensions read as text. Anything else (images, sounds, fonts) is skipped. */
export const TEXT_EXTENSIONS = new Set([
  ".ts", ".mts", ".js", ".mjs", ".cjs", ".tsx", ".jsx", ".css", ".html", ".md", ".json",
  ".rs", ".toml", ".yml", ".yaml", ".txt", ".nsh", ".nsi", ".ps1", ".py", ".svg", ".xml", "",
]);

/** Files every check skips: lock files and other people's words. */
export const ALWAYS_SKIP = [
  /(^|\/)package-lock\.json$/,
  /(^|\/)Cargo\.lock$/,
  /(^|\/)LICENSE$/,
  /(^|\/)THIRD_PARTY_LICENSES\.md$/,
  /(^|\/)tests?\/fixtures\//,
];

/** The text files git tracks under `root`, as forward-slash paths. */
export function trackedFiles(root) {
  const out = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return out
    .split("\0")
    .filter(Boolean)
    .filter((f) => TEXT_EXTENSIONS.has(path.extname(f).toLowerCase()))
    .filter((f) => !ALWAYS_SKIP.some((re) => re.test(f)))
    .filter((f) => fs.existsSync(path.join(root, f)));
}

const matcher = (patterns = []) => (file) =>
  patterns.some((p) => (p instanceof RegExp ? p.test(file) : file === p || file.startsWith(p)));

/** Each line of a file, with its number: [[1, "text"], ...]. */
function lines(root, file) {
  return fs
    .readFileSync(path.join(root, file), "utf8")
    .split(/\r?\n/)
    .map((text, i) => [i + 1, text]);
}

const where = (file, n, text) => `${file}:${n}: ${text.trim().slice(0, 160)}`;

// ---------------------------------------------------------------------------
// US English
// ---------------------------------------------------------------------------

const BRITISH_RE = new RegExp(`\\b(${BRITISH.join("|")})\\b`, "i");

/**
 * Lines using a British spelling. `allow` is a list of phrases taken out of
 * each line before it is read (a name: "The Tauri Programme").
 */
export function usEnglish({ root, files = trackedFiles(root), skip = [], allow = [] }) {
  const skipped = matcher(skip);
  const found = [];
  for (const file of files.filter((f) => !skipped(f))) {
    for (const [n, text] of lines(root, file)) {
      let t = text;
      for (const phrase of allow) t = t.split(phrase).join(" ");
      const m = BRITISH_RE.exec(t);
      if (m) found.push(where(file, n, `"${m[1]}" in ${text}`));
    }
  }
  return found;
}

// ---------------------------------------------------------------------------
// Em dashes
// ---------------------------------------------------------------------------

// A lone em dash (U+2014) as the whole of a value: in quotes, between tags,
// or alone in a table cell.
const LONE_DASH = /(["'`>|]\s*)\u2014(?=\s*["'`<|])/g;

/**
 * Lines with an em dash. One that stands alone as a whole value (the "no value
 * yet" placeholder in a table cell or a status line) is allowed; one in a
 * sentence, a comment or a heading is not.
 */
export function emDashes({ root, files = trackedFiles(root), skip = [] }) {
  const skipped = matcher(skip);
  const found = [];
  for (const file of files.filter((f) => !skipped(f))) {
    for (const [n, text] of lines(root, file)) {
      if (text.replace(LONE_DASH, "$1").includes("\u2014")) found.push(where(file, n, text));
    }
  }
  return found;
}

// ---------------------------------------------------------------------------
// Theme colors
// ---------------------------------------------------------------------------

const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([^)]*\)/g;

// See-through black or white: a shadow or a dimmed backdrop, which every
// theme shares and none colors. Allowed; any other color is a theme's call.
const NEUTRAL = /^rgba?\(\s*(0|255)\s*[, ]\s*\1\s*[, ]\s*\1\s*[,/]\s*[\d.]+%?\s*\)$/;

/** CSS with comments blanked out (keeping line numbers). */
const stripCssComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));

/**
 * Colors written into CSS instead of taken from a theme variable. Theme
 * files (`themeCss`, path prefixes or patterns) are where colors belong, so
 * they're skipped, and see-through black or white (shadows, backdrops) is
 * allowed anywhere. Returns one entry per color.
 */
export function themeColors({ root, files = trackedFiles(root), themeCss = [], skip = [] }) {
  const isTheme = matcher(themeCss);
  const skipped = matcher(skip);
  const found = [];
  for (const file of files.filter((f) => f.endsWith(".css") && !isTheme(f) && !skipped(f))) {
    const css = stripCssComments(fs.readFileSync(path.join(root, file), "utf8"));
    css.split(/\r?\n/).forEach((text, i) => {
      for (const m of text.matchAll(COLOR_RE)) {
        if (!NEUTRAL.test(m[0])) found.push(where(file, i + 1, `${m[0]} in ${text}`));
      }
    });
  }
  return found;
}

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

// Invisible characters that have no business in a source file: control
// characters other than tab, newline and carriage return (a regex's \b pasted
// through the wrong tool arrives as a literal backspace, and the pattern quietly
// stops matching), zero-width characters, and the bidirectional controls that
// can make code read differently from how it runs.
// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069]/;

/** Files that aren't clean UTF-8: bad bytes, a byte order mark, or an invisible character. */
export function encoding({ root, files = trackedFiles(root), skip = [] }) {
  const skipped = matcher(skip);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const found = [];
  for (const file of files.filter((f) => !skipped(f))) {
    const bytes = fs.readFileSync(path.join(root, file));
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      found.push(`${file}: starts with a byte order mark`);
      continue;
    }
    let text;
    try {
      text = decoder.decode(bytes);
    } catch {
      found.push(`${file}: is not valid UTF-8`);
      continue;
    }
    const hit = INVISIBLE.exec(text);
    if (hit) {
      const line = text.slice(0, hit.index).split("\n").length;
      found.push(`${file}:${line}: invisible character U+${hit[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
    }
  }
  return found;
}

// ---------------------------------------------------------------------------
// Project docs
// ---------------------------------------------------------------------------

/** The documents every app has at its top level. A list is "any one of these". */
export const APP_DOCS = ["README.md", "SECURITY.md", "CONTRIBUTING.md", "LICENSE", "ATTRIBUTION.md", ["CHANGELOG.md", "CHANGELOG.json"]];

/** Which of `required` are missing or empty at the top of the project. */
export function projectDocs({ root, required = APP_DOCS }) {
  const present = (f) => {
    try {
      return fs.readFileSync(path.join(root, f), "utf8").trim() !== "";
    } catch {
      return false;
    }
  };
  return required.filter((r) => !(Array.isArray(r) ? r : [r]).some(present)).map((r) => (Array.isArray(r) ? r.join(" or ") : r));
}

// ---------------------------------------------------------------------------
// Known counts, and the tests
// ---------------------------------------------------------------------------

/**
 * Compares what a check found with the counts an app says it still has.
 * Returns the problems: new ones in full, and files now below their count.
 */
export function againstKnown(found, known = {}) {
  const byFile = new Map();
  for (const f of found) {
    const file = f.split(/:\d+:|: /)[0];
    if (!byFile.has(file)) byFile.set(file, []);
    byFile.get(file).push(f);
  }
  const problems = [];
  for (const [file, hits] of byFile) {
    const allowed = known[file] ?? 0;
    if (hits.length > allowed) {
      problems.push(...(allowed ? [`${file} has ${hits.length}, ${allowed} known:`, ...hits.map((h) => `  ${h}`)] : hits));
    }
  }
  for (const [file, allowed] of Object.entries(known)) {
    const now = byFile.get(file)?.length ?? 0;
    if (now < allowed) problems.push(`${file} is down to ${now} from the ${allowed} known: lower its count in "known" to ${now}`);
  }
  return problems;
}

/**
 * Registers the house checks as node:test tests. Every option but `root` is
 * optional:
 *   themeCss     theme stylesheets (path prefixes or patterns): colors belong there
 *   docs         the top-level documents required (default APP_DOCS)
 *   skip         { check: [paths] } files a check doesn't read at all
 *   allow        { usEnglish: [phrases] } names and quotes that aren't the app's words
 *   known        { check: { file: count } } what's still being cleaned up
 */
export function standardChecks({ root, themeCss = [], docs = APP_DOCS, skip = {}, allow = {}, known = {} }) {
  const files = trackedFiles(root);
  const check = (name, title, run, advice) =>
    test(title, () => {
      const problems = againstKnown(run({ root, files, skip: skip[name] ?? [] }), known[name]);
      assert.deepEqual(problems, [], advice);
    });

  check("usEnglish", "the app's text uses US English spellings", (o) => usEnglish({ ...o, allow: allow.usEnglish ?? [] }),
    "use the US spelling (color, canceled, organize); a name or quote goes in allow.usEnglish");
  check("emDashes", "there are no em dashes, apart from a lone one standing for no value", emDashes,
    "rewrite with a comma, a colon, parentheses or two sentences");
  check("themeColors", "stylesheets take their colors from the theme variables", (o) => themeColors({ ...o, themeCss }),
    "use a theme variable (var(--color-...)); a new variable goes in every theme");
  check("encoding", "every text file is clean UTF-8, with no byte order mark or invisible character", encoding,
    "save as UTF-8 without a byte order mark, and remove the invisible character");
  test("the project has its documents", () => {
    assert.deepEqual(projectDocs({ root, required: docs }), [], "every app has these at its top level (STANDARDS.md, Project docs)");
  });
}
