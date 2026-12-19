/* =============================================================================
   npm run app: THE SHARED INSTALLER BUILD
   -----------------------------------------------------------------------------
   app/build-app.mjs can't build a real installer in a test, so these check the
   parts that decide what it touches: the exe's name from Cargo.toml, and the
   setting aside of the last build's exe, on a throwaway folder.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cargoPackageName, setAside } from "../app/build-app.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

test("the exe is named after the [package], not the [lib]", () => {
  assert.equal(cargoPackageName('[package]\nname = "swiss-rb-knife"\nversion = "1"\n\n[lib]\nname = "rb_tools_lib"\n'), "swiss-rb-knife");
  assert.throws(() => cargoPackageName('[lib]\nname = "x"\n'), /no \[package\] name/);
});

test("the last build's exe is set aside under both its names, and older set-aside copies are deleted", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rblibrary-build-app-"));
  try {
    fs.mkdirSync(path.join(dir, "deps"));
    fs.writeFileSync(path.join(dir, "my-app.exe"), "x");
    fs.writeFileSync(path.join(dir, "deps", "my_app.exe"), "x");
    fs.writeFileSync(path.join(dir, "my-app.exe.old-1"), "old");
    assert.equal(setAside(dir, "my-app"), true);
    const top = fs.readdirSync(dir).filter((n) => n.startsWith("my-app"));
    assert.equal(top.length, 1, top.join());
    assert.match(top[0], /^my-app\.exe\.old-\d+$/);
    assert.notEqual(top[0], "my-app.exe.old-1", "the older copy should be gone");
    assert.match(fs.readdirSync(path.join(dir, "deps")).join(), /^my_app\.exe\.old-\d+$/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    assert.equal(fs.existsSync(dir), false, `${dir} was left behind`);
  }
});

test("apps run it as rblibrary-app, and it ships in the package", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.bin["rblibrary-app"], "app/build-app.mjs");
  assert.ok(pkg.files.includes("app"));
});
