/* =============================================================================
   CHANGELOG.md AND THE "WHAT CHANGED SINCE" CHECK
   -----------------------------------------------------------------------------
   The bugs these guard:
   - a release going out with no changelog entry, or with no "What apps need
     to do" list, so an app moving up has nothing to follow;
   - entries out of order, or a heading the check can't read, so it quietly
     skips a release;
   - the check listing releases newest first (apps do them oldest first), or
     missing an app whose two tags disagree.
   ========================================================================== */

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  parseChangelog, releasesBetween, compareVersions, readPins, findApp, findApps, reportApp, report,
} from "../scripts/changes-since.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCRIPT = path.join(ROOT, "scripts", "changes-since.mjs");
const CHANGELOG = fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8");
const RELEASES = parseChangelog(CHANGELOG);
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;

const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), "rblibrary-changes-since-"));
after(() => {
  fs.rmSync(TEMP, { recursive: true, force: true });
  assert.equal(fs.existsSync(TEMP), false, `${TEMP} was not deleted`);
});

/** A stand-in app folder pinning RBLibrary at the given tags. */
function makeApp(name, npm, cargo = npm) {
  const dir = path.join(TEMP, name);
  fs.mkdirSync(path.join(dir, "src-tauri"), { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({
    name, dependencies: { rblibrary: `github:RailbladeOfficial/RBLibrary#v${npm}` },
  }));
  fs.writeFileSync(path.join(dir, "src-tauri", "Cargo.toml"),
    `[dependencies]\nrblibrary = { git = "https://github.com/RailbladeOfficial/RBLibrary", tag = "v${cargo}" }\n`);
  fs.writeFileSync(path.join(dir, "src-tauri", "tauri.conf.json"), JSON.stringify({ productName: `App ${name}` }));
  return dir;
}

test("CHANGELOG.md: the top entry is this version", () => {
  assert.equal(RELEASES[0]?.version, VERSION);
});

test("CHANGELOG.md: every release has a dated entry with both lists filled", () => {
  for (const r of RELEASES) {
    assert.ok(r.changed.length > 0, `v${r.version} has nothing under "What changed"`);
    assert.ok(r.todo.length > 0, `v${r.version} has nothing under "What apps need to do" (write "Nothing. It comes with the pin." if so)`);
    assert.ok(!Number.isNaN(Date.parse(r.date)), `v${r.version} has a bad date`);
  }
});

test("CHANGELOG.md: newest first, each version once", () => {
  for (let i = 1; i < RELEASES.length; i++) {
    assert.ok(compareVersions(RELEASES[i - 1].version, RELEASES[i].version) > 0,
      `v${RELEASES[i - 1].version} should come before v${RELEASES[i].version}, and only once`);
    assert.ok(RELEASES[i - 1].date >= RELEASES[i].date, `v${RELEASES[i - 1].version} is dated before v${RELEASES[i].version}`);
  }
});

test("CHANGELOG.md: every release tag has an entry", () => {
  const tags = execFileSync("git", ["tag", "--list", "v*"], { cwd: ROOT, encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
  assert.ok(tags.length > 0, "no tags found");
  const have = new Set(RELEASES.map((r) => `v${r.version}`));
  for (const tag of tags) assert.ok(have.has(tag), `${tag} has no CHANGELOG.md entry`);
});

test("parseChangelog refuses a release heading it can't read", () => {
  assert.throws(() => parseChangelog("# Changelog\n\n## 0.2.0\n"), /must read/);
  assert.throws(() => parseChangelog("## v0.2.0 2026-12-17\n"), /must read/);
});

test("releasesBetween is oldest first and leaves out the app's own version", () => {
  const between = releasesBetween(RELEASES, "0.12.0", "0.15.0").map((r) => r.version);
  assert.deepEqual(between, ["0.13.0", "0.14.0", "0.15.0"]);
  assert.deepEqual(releasesBetween(RELEASES, "0.5.0", "0.6.0").map((r) => r.version), ["0.5.1", "0.6.0"]);
});

test("readPins reads both tags, and nothing from a folder that doesn't pin", () => {
  assert.deepEqual(readPins(makeApp("pins", "0.13.0", "0.14.0")), { npm: "0.13.0", cargo: "0.14.0" });
  const plain = path.join(TEMP, "plain");
  fs.mkdirSync(plain, { recursive: true });
  fs.writeFileSync(path.join(plain, "package.json"), JSON.stringify({ name: "plain", dependencies: { other: "1.0.0" } }));
  assert.deepEqual(readPins(plain), { npm: null, cargo: null });
});

test("an app behind gets each release's entry, oldest first", () => {
  const text = reportApp(makeApp("behind", "0.13.0"), RELEASES, "0.15.0");
  assert.match(text, /App behind is on RBLibrary v0\.13\.0\. The newest is v0\.15\.0: 2 releases/);
  assert.ok(text.indexOf("## v0.14.0") < text.indexOf("## v0.15.0"), "oldest first");
  assert.ok(!text.includes("## v0.13.0"), "its own version left out");
  assert.equal(text.split("### What apps need to do").length - 1, 2);
});

test("an app on the newest version, ahead of it, or with two different tags is told so", () => {
  assert.match(reportApp(makeApp("current", "0.15.0"), RELEASES, "0.15.0"), /the newest\. Nothing to catch up on\./);
  assert.match(reportApp(makeApp("ahead", "0.16.0"), RELEASES, "0.15.0"), /This copy is out of date\./);
  const split = reportApp(makeApp("split", "0.14.0", "0.15.0"), RELEASES, "0.15.0");
  assert.match(split, /two different RBLibrary versions: v0\.14\.0 in package\.json and v0\.15\.0/);
  assert.match(split, /is on RBLibrary v0\.14\.0/, "the older tag counts");
});

test("findApp walks up from inside an app; findApps skips node_modules", () => {
  const app = makeApp("walk", "0.15.0");
  const deep = path.join(app, "src", "core");
  fs.mkdirSync(deep, { recursive: true });
  assert.equal(findApp(deep), app);

  const tree = path.join(TEMP, "tree");
  fs.mkdirSync(path.join(tree, "group"), { recursive: true });
  fs.renameSync(makeApp("nested", "0.15.0"), path.join(tree, "group", "nested"));
  fs.mkdirSync(path.join(tree, "node_modules"), { recursive: true });
  fs.renameSync(makeApp("dependency", "0.15.0"), path.join(tree, "node_modules", "dependency"));
  assert.deepEqual(findApps(tree), [path.join(tree, "group", "nested")]);
});

test("run from inside an app, as a session would, it reports that app", () => {
  const app = makeApp("cli", "0.14.0");
  const out = execFileSync(process.execPath, [SCRIPT], { cwd: app, encoding: "utf8" });
  assert.match(out, /App cli is on RBLibrary v0\.14\.0/);
  assert.match(out, /## v0\.15\.0/);
  assert.equal(out, report(app) + "\n");
});
