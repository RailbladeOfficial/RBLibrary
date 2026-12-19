#!/usr/bin/env node
/* =============================================================================
   npm run app AND npm run app:install, THE SAME IN EVERY APP
   -----------------------------------------------------------------------------
   Builds the app's Windows installer, and with --install runs it. Run from the
   app's folder (npm does that):

     "app": "rblibrary-app",
     "app:install": "rblibrary-app --install"

   npm run app           builds src-tauri/target/release/bundle/nsis/*-setup.exe
   npm run app:install   builds it, then installs it (one UAC prompt)

   The app is installed into Program Files, and its shortcuts run that copy.
   Nothing installed lives under target/, so deleting target/ (a backup, a
   cleanup) only deletes build output.

   The install runs the installer in passive mode (/P): a progress bar and no
   pages, which is how an update should feel. RBLibrary's installer template
   closes a running copy of the app first, installs over the top, and puts the
   shortcuts back if they're missing. /R starts the app again afterwards.

   Windows won't overwrite a running exe, so if a copy from target/ is open
   (a test launched it, or someone ran it from there), it's renamed aside
   first (renaming a running exe IS allowed), and copies set aside by earlier
   builds are deleted once nothing is running them.

   Started in Apollo Switchboard (2026-12-06) and moved here at plan step 4.14.
   ========================================================================== */

import { execFileSync, execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The Cargo package's name: the exe Cargo builds is named after it. */
export function cargoPackageName(cargoToml) {
  const pkg = cargoToml.split(/^\[/m).find((s) => s.startsWith("package]"));
  const m = pkg?.match(/^name\s*=\s*"([^"]+)"/m);
  if (!m) throw new Error("src-tauri/Cargo.toml has no [package] name");
  return m[1];
}

/**
 * Moves the last build's exe out of the way (it may be running), and deletes
 * copies set aside by earlier builds that nothing is running any more.
 * Returns false if the exe could not be moved.
 */
export function setAside(releaseDir, name) {
  // Cargo links the exe in deps/ and hard-links it out to release/, so a running
  // copy locks BOTH names. Setting aside only the release/ one left the linker
  // failing on deps/apollo_switchboard.exe in Apollo Switchboard (LNK1104) on 2026-12-06. Renaming
  // (not deleting) both is what frees the names for the new build.
  const exes = [join(releaseDir, `${name}.exe`), join(releaseDir, "deps", `${name.replace(/-/g, "_")}.exe`)];
  const OLD = ".old-";

  for (const exe of exes) {
    const dir = join(exe, "..");
    const base = exe.slice(dir.length + 1);
    if (existsSync(dir)) {
      for (const old of readdirSync(dir).filter((n) => n.startsWith(base + OLD))) {
        try {
          rmSync(join(dir, old));
        } catch {
          console.log(`Kept ${old}: still running. It is removed by a later build.`);
        }
      }
    }
    if (existsSync(exe)) {
      try {
        renameSync(exe, `${exe}${OLD}${Date.now()}`);
      } catch (e) {
        console.error(`Could not move ${exe} aside: ${e.message}`);
        return false;
      }
    }
  }
  return true;
}

/** Builds the installer, and installs it with `install`. Returns the exit code. */
export function buildApp({ install = false, app = process.cwd() } = {}) {
  const tauriDir = join(app, "src-tauri");
  const releaseDir = join(tauriDir, "target", "release");
  const name = cargoPackageName(readFileSync(join(tauriDir, "Cargo.toml"), "utf8"));

  if (!setAside(releaseDir, name)) return 1;

  execSync("npx tauri build", { stdio: "inherit", cwd: app });

  const conf = JSON.parse(readFileSync(join(tauriDir, "tauri.conf.json"), "utf8"));
  const setup = join(releaseDir, "bundle", "nsis", `${conf.productName}_${conf.version}_x64-setup.exe`);
  if (!existsSync(setup)) {
    console.error(`The build finished but the installer is not at ${setup}.`);
    return 1;
  }
  console.log(`\nInstaller: ${setup}`);

  if (install) {
    // A per-machine installer asks for admin in its manifest, which Node's
    // CreateProcess cannot satisfy (error 740), so it goes through ShellExecute
    // with RunAs. 1223 is the UAC prompt being declined.
    console.log("Installing. Approve the UAC prompt to continue.");
    const quoted = setup.replace(/'/g, "''");
    const ps =
      `try { $p = Start-Process -FilePath '${quoted}' -ArgumentList '/P','/R' -Verb RunAs -Wait -PassThru -ErrorAction Stop } ` +
      `catch { exit 1223 }; exit $p.ExitCode`;
    try {
      execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { stdio: "inherit" });
      console.log(`Installed into C:\\Program Files\\${conf.productName}.`);
    } catch (e) {
      const code = e.status;
      console.error(code === 1223 ? "Admin approval declined, the app was not installed." : `The installer failed (exit ${code}).`);
      return 1;
    }
  }
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = buildApp({ install: process.argv.includes("--install") });
  } catch (e) {
    console.error(`\nThe build failed: ${e.message}`);
    process.exitCode = 1;
  }
}
