/* =============================================================================
   RBLIBRARY KEEPS ITS OWN HOUSE RULES
   -----------------------------------------------------------------------------
   The same house checks every app runs (checks/index.mjs), run on RBLibrary
   itself, plus tests of the checks on small samples, so a check that stops
   finding anything is caught rather than passing quietly.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { standardChecks, usEnglish, emDashes, themeColors, encoding, projectDocs, againstKnown } from "../checks/index.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

standardChecks({
  root: ROOT,
  themeCss: [/(^|\/)themes\//],
  // A library, not an app: it has no SECURITY or CONTRIBUTING of its own.
  docs: ["README.md", "LICENSE", "ATTRIBUTION.md", "CHANGELOG.md"],
  // Tauri's own installer pages, kept as Tauri wrote them outside RBLibrary's
  // marked blocks; and the check's word list, its notes and its tests, which
  // have to spell the British words to look for them.
  skip: { usEnglish: ["installer/pages/", "checks/british.mjs", "checks/index.mjs", "tests/standards.test.mjs"] },
  allow: { usEnglish: ["The Tauri Programme"] },
});

/** Writes `files` into a throwaway folder, runs `use(dir, names)`, deletes it. */
function sample(files, use) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rblibrary-standards-"));
  try {
    for (const [name, body] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), body);
    }
    return use(dir, Object.keys(files));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    assert.equal(fs.existsSync(dir), false, `${dir} was left behind`);
  }
}

test("US English: British spellings are caught, ARIA's labelledby and allowed names are not", () => {
  sample({ "a.ts": 'const colour = 1;\nel.setAttribute("aria-labelledby", id);\n// The Tauri Programme\n// Cancelled, and the color was canceled\n' }, (root, files) => {
    const found = usEnglish({ root, files, allow: ["The Tauri Programme"] });
    assert.deepEqual(found.map((f) => f.split(":").slice(0, 2).join(":")), ["a.ts:1", "a.ts:4"]);
  });
});

test("em dashes: a lone placeholder is fine, one in a sentence is not", () => {
  const text = [
    'el.textContent = "\u2014";',
    "<span>\u2014</span>",
    "| HTML | Markup | \u2014 |",
    "content: '\u2014';",
    "// a comment \u2014 with a dash",
    'flash("Saved \u2014 nice");',
  ].join("\n");
  sample({ "a.ts": text }, (root, files) => {
    assert.deepEqual(emDashes({ root, files }).map((f) => f.split(":")[1]), ["5", "6"]);
  });
});

test("theme colors: literal colors outside the theme files are caught, shadows and comments are not", () => {
  const css = ".a { color: #ff0000; }\n.b { box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3); }\n/* #123456 in a comment */\n.c { background: rgb(10 20 30); }\n.d { color: var(--color-text); }\n";
  sample({ "app.css": css, "themes/dark.css": ".x { color: #000; }" }, (root, files) => {
    const found = themeColors({ root, files, themeCss: ["themes/"] });
    assert.deepEqual(found.map((f) => f.split(":").slice(0, 2).join(":")), ["app.css:1", "app.css:4"]);
  });
});

test("encoding: a byte order mark, bad bytes and invisible characters are caught", () => {
  sample({ "bom.ts": "\uFEFFok", "bad.ts": Buffer.from([0x61, 0xff, 0x62]), "hidden.ts": "a\nb\u200Bc", "backspace.mjs": "/\b/", "fine.ts": "tab\tok\r\n" }, (root, files) => {
    assert.deepEqual(encoding({ root, files }).sort(), [
      "backspace.mjs:1: invisible character U+0008",
      "bad.ts: is not valid UTF-8",
      "bom.ts: starts with a byte order mark",
      "hidden.ts:2: invisible character U+200B",
    ]);
  });
});

test("project docs: missing and empty documents are both caught", () => {
  sample({ "README.md": "# App", "SECURITY.md": "  \n" }, (root) => {
    assert.deepEqual(projectDocs({ root, required: ["README.md", "SECURITY.md", ["CHANGELOG.md", "CHANGELOG.json"]] }), ["SECURITY.md", "CHANGELOG.md or CHANGELOG.json"]);
  });
  sample({ "CHANGELOG.json": "[]" }, (root) => {
    assert.deepEqual(projectDocs({ root, required: [["CHANGELOG.md", "CHANGELOG.json"]] }), [], "either changelog will do");
  });
});

test("known counts: new ones fail in full, and a file that improved asks for its count to come down", () => {
  const found = ["a.css:1: #fff", "a.css:2: #000", "b.css:3: #111"];
  assert.deepEqual(againstKnown(found, { "a.css": 2, "b.css": 1 }), []);
  assert.deepEqual(againstKnown(found, { "a.css": 2 }), ["b.css:3: #111"]);
  assert.match(againstKnown(found, { "a.css": 1, "b.css": 1 })[0], /a\.css has 2, 1 known/);
  assert.match(againstKnown(found, { "a.css": 3, "b.css": 1 })[0], /down to 2 from the 3 known/);
});
