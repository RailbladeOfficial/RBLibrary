#!/usr/bin/env node
/* =============================================================================
   WHAT CHANGED IN RBLIBRARY SINCE THIS APP LAST MOVED UP
   -----------------------------------------------------------------------------
   Run at the start of work on an app, so nobody has to remember what changed
   in the shared library since:

     node D:/Projects/Development/Apps/rblibrary/scripts/changes-since.mjs [app folder]

   The app's version is the tag it pins in package.json (and in
   src-tauri/Cargo.toml, which must agree). The newest version is this copy of
   RBLibrary's package.json. For every version in between, oldest first, it
   prints that version's CHANGELOG.md entry: what changed and what the app
   needs to do.

   With no folder, it uses the current folder or the nearest one above it that
   pins RBLibrary. If there is none (run from Apps\ itself), it reports every
   app under Apps\ that pins it.

   It only reads: no network, no git fetch, nothing written. It always exits 0
   unless the changelog itself can't be read, since it reports rather than
   checks.
   ========================================================================== */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const RBLIBRARY_ROOT = fileURLToPath(new URL("..", import.meta.url));

/** "v0.15.0" or "0.15.0" to [0, 15, 0]; null if it isn't a version. */
export function parseVersion(text) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(text ?? "").trim());
  return m ? m.slice(1).map(Number) : null;
}

/** Negative, zero or positive, like a sort comparator. */
export function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) throw new Error(`Not a version: ${!x ? a : b}`);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/**
 * CHANGELOG.md to its releases, in file order (newest first):
 * [{ version: "0.15.0", date, text, changed: [...lines], todo: [...lines] }].
 * `text` is the whole entry, heading included.
 */
export function parseChangelog(markdown) {
  const releases = [];
  let current = null;
  let section = null;
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const head = /^## v(\d+\.\d+\.\d+) \((\d{4}-\d{2}-\d{2})\)\s*$/.exec(line);
    if (head) {
      current = { version: head[1], date: head[2], lines: [line], changed: [], todo: [] };
      releases.push(current);
      section = null;
      continue;
    }
    if (/^## /.test(line)) throw new Error(`A release heading must read "## vX.Y.Z (YYYY-MM-DD)": ${line}`);
    if (!current) continue;
    current.lines.push(line);
    if (line === "### What changed") section = "changed";
    else if (line === "### What apps need to do") section = "todo";
    else if (/^### /.test(line)) section = null;
    else if (section && /^- /.test(line)) current[section].push(line.slice(2));
  }
  return releases.map(({ lines, ...r }) => ({ ...r, text: lines.join("\n").trimEnd() }));
}

/** The releases after `from` up to and including `to`, oldest first. */
export function releasesBetween(releases, from, to) {
  return releases
    .filter((r) => compareVersions(r.version, from) > 0 && compareVersions(r.version, to) <= 0)
    .sort((a, b) => compareVersions(a.version, b.version));
}

/** The RBLibrary tag an app pins: { npm, cargo }, each "0.15.0" or null. */
export function readPins(appDir) {
  const pins = { npm: null, cargo: null };
  const pkgFile = path.join(appDir, "package.json");
  if (fs.existsSync(pkgFile)) {
    const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
    const spec = { ...pkg.devDependencies, ...pkg.dependencies }.rblibrary;
    const m = /#v(\d+\.\d+\.\d+)$/.exec(spec ?? "");
    if (m) pins.npm = m[1];
  }
  const cargoFile = path.join(appDir, "src-tauri", "Cargo.toml");
  if (fs.existsSync(cargoFile)) {
    const m = /^\s*rblibrary\s*=\s*\{[^}]*\btag\s*=\s*"v(\d+\.\d+\.\d+)"/m.exec(fs.readFileSync(cargoFile, "utf8"));
    if (m) pins.cargo = m[1];
  }
  return pins;
}

function pinsRBLibrary(dir) {
  const pins = readPins(dir);
  return Boolean(pins.npm || pins.cargo);
}

/** The folder itself or the nearest one above it that pins RBLibrary, or null. */
export function findApp(start) {
  let dir = path.resolve(start);
  for (;;) {
    if (pinsRBLibrary(dir)) return dir;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** Every folder under `root`, up to three levels down, that pins RBLibrary. */
export function findApps(root, depth = 3) {
  const found = [];
  const walk = (dir, left) => {
    if (pinsRBLibrary(dir)) { found.push(dir); return; }
    if (left === 0) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || e.name === "node_modules" || e.name.startsWith(".") || e.name === "target") continue;
      walk(path.join(dir, e.name), left - 1);
    }
  };
  walk(path.resolve(root), depth);
  return found.sort();
}

function appName(dir) {
  try {
    const conf = JSON.parse(fs.readFileSync(path.join(dir, "src-tauri", "tauri.conf.json"), "utf8"));
    if (conf.productName) return conf.productName;
  } catch { /* no Tauri config: use the folder name */ }
  return path.basename(dir);
}

/** Commits in RBLibrary since its newest tag, or null when git can't say. */
function unreleasedCommits(root) {
  try {
    const tag = execFileSync("git", ["describe", "--tags", "--abbrev=0"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const count = Number(execFileSync("git", ["rev-list", "--count", `${tag}..HEAD`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim());
    return { tag, count };
  } catch {
    return null;
  }
}

/** The report for one app, as text. */
export function reportApp(appDir, releases, latest) {
  const name = appName(appDir);
  const { npm, cargo } = readPins(appDir);
  const out = [];
  if (npm && cargo && npm !== cargo) {
    out.push(`${name} pins two different RBLibrary versions: v${npm} in package.json and v${cargo} in src-tauri/Cargo.toml. Make them the same.`);
  }
  const pinned = [npm, cargo].filter(Boolean).sort(compareVersions)[0];
  const cmp = compareVersions(pinned, latest);
  if (cmp === 0) {
    out.push(`${name} is on RBLibrary v${pinned}, the newest. Nothing to catch up on.`);
  } else if (cmp > 0) {
    out.push(`${name} pins RBLibrary v${pinned}, newer than this copy of RBLibrary (v${latest}). This copy is out of date.`);
  } else {
    const behind = releasesBetween(releases, pinned, latest);
    out.push(`${name} is on RBLibrary v${pinned}. The newest is v${latest}: ${behind.length} ${behind.length === 1 ? "release" : "releases"} to catch up on, oldest first. Moving up means doing each "What apps need to do" list, then changing both tags.`);
    for (const r of behind) out.push("", r.text);
  }
  return out.join("\n");
}

/** The whole report: one app if `start` is in one, otherwise every app under Apps\. */
export function report(start, root = RBLIBRARY_ROOT) {
  const latest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
  const releases = parseChangelog(fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8"));
  const out = [];

  const git = unreleasedCommits(root);
  if (git && git.count > 0) {
    out.push(`RBLibrary has ${git.count} ${git.count === 1 ? "commit" : "commits"} since ${git.tag} that ${git.count === 1 ? "isn't" : "aren't"} in a release yet.`, "");
  }

  const app = findApp(start);
  const apps = app ? [app] : findApps(path.dirname(path.resolve(root)));
  if (apps.length === 0) out.push("No app here pins RBLibrary.");
  out.push(apps.map((dir) => reportApp(dir, releases, latest)).join("\n\n"));
  return out.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  console.log(report(process.argv[2] ?? process.cwd()));
}
