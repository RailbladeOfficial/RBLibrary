/* =============================================================================
   ONE VERSION NUMBER
   -----------------------------------------------------------------------------
   RBLibrary's version is written in three places: package.json (what npm
   reads), rust/Cargo.toml (what Cargo reads) and src/index.ts (what an app can
   show). Apps pin a release by its git tag, vX.Y.Z, so if these disagree an
   app would get a library that says it is a different version than it is.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const pkg = JSON.parse(read("package.json"));
const cargoVersion = read("rust/Cargo.toml").match(/^version = "([^"]+)"$/m)?.[1];

test("package.json has a full major.minor.patch version", () => {
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
});

test("rust/Cargo.toml has the same version as package.json", () => {
  assert.equal(cargoVersion, pkg.version);
});

test("the version the front end exports is the same as package.json", async () => {
  const { RBLIBRARY_VERSION } = await import("../src/index.ts");
  assert.equal(RBLIBRARY_VERSION, pkg.version);
});

test("both halves carry the same license", () => {
  assert.equal(pkg.license, "AGPL-3.0-or-later");
  assert.match(read("rust/Cargo.toml"), /^license = "AGPL-3\.0-or-later"$/m);
  assert.match(read("LICENSE"), /GNU AFFERO GENERAL PUBLIC LICENSE/);
});

test("the npm package ships the front end, the installer and the test tools, not the Rust half or the tests", () => {
  /* A git dependency installs whatever "files" lists into each app's
     node_modules. Without it, the Rust crate, tests and notes would ride
     along into every app. The installer ships on purpose: each app's Tauri
     build reads the template from node_modules (docs/installer.md). */
  assert.deepEqual(pkg.files, ["src", "themes", "controls", "overlays", "menus", "sound", "window", "about", "themes-ui", "sidebar", "installer", "vite", "testing", "app", "checks", "LICENSE", "README.md", "ATTRIBUTION.md", "CHANGELOG.md"]);
});

test("the README's examples name the current version's tag", () => {
  /* Apps copy these lines, so an old tag here sends a new app to an old
     RBLibrary. */
  const tags = [...read("README.md").matchAll(/#(v\d+\.\d+\.\d+)"|tag = "(v\d+\.\d+\.\d+)"/g)].map((m) => m[1] ?? m[2]);
  assert.equal(tags.length, 2, "expected one npm and one Cargo example in README.md");
  for (const tag of tags) assert.equal(tag, `v${pkg.version}`);
});
