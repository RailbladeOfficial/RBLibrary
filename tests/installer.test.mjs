/* =============================================================================
   THE WINDOWS INSTALLER
   -----------------------------------------------------------------------------
   installer/ is Tauri's own NSIS template and the two page files it includes,
   with RBLibrary's changes in marked blocks, plus the theme and the helper fix
   those blocks use. Nothing about a broken installer is loud: it still builds
   and installs, and just looks like 1998 again, or stops on a file in use, or
   deletes something it should not. These checks are the noticing.

   The last tests build a real installer from the template with the NSIS that
   Tauri 2.13 downloads, and install and uninstall it as the current user into
   a folder in Temp, which is how "uninstalling never touches the user's data"
   is proved rather than read off the source.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

import { renderTemplate } from "./_handlebars.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INSTALLER = path.join(ROOT, "installer");
const STOCK = path.join(ROOT, "tests", "fixtures", "tauri-2.13.1");
const read = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const ours = (rel) => read(path.join(INSTALLER, rel));

/** Ours with RBLibrary's blocks taken out and each "; stock: " line put back:
 *  what Tauri shipped, if every change was marked. */
function unmarked(src) {
  const out = [];
  let inBlock = false;
  for (const line of src.split("\n")) {
    const mark = line.trim();
    if (mark === "; >>> RBLibrary") {
      assert.ok(!inBlock, "a block opens inside another block");
      inBlock = true;
    } else if (mark === "; <<< RBLibrary") {
      assert.ok(inBlock, "a block closes that never opened");
      inBlock = false;
    } else if (!inBlock) {
      out.push(line.replace(/^(\s*); stock: /, "$1"));
    }
  }
  assert.ok(!inBlock, "the last block never closes");
  return out.join("\n");
}

const FILES = [
  ["installer.nsi", "installer.nsi"],
  ["pages/reinstall.nsh", "includes/pages/reinstall.nsh"],
  ["pages/uninstall-confirm.nsh", "includes/pages/uninstall-confirm.nsh"],
];

test("each file is Tauri's own, apart from RBLibrary's marked blocks", () => {
  /* The day the template moves to a newer CLI, an unmarked change is the one
     that gets lost. So every change is marked, and this fails on any that is
     not, with Tauri's 2.13.1 files as the stock to compare with. */
  for (const [mine, stock] of FILES) {
    assert.equal(unmarked(ours(mine)), read(path.join(STOCK, stock)), `${mine} has a change outside a marked block`);
  }
});

test("a replaced stock line sits right after the block that replaces it", () => {
  for (const [mine] of FILES) {
    const lines = ours(mine).split("\n");
    lines.forEach((line, i) => {
      if (/^\s*; stock: /.test(line)) {
        assert.equal(lines[i - 1]?.trim(), "; <<< RBLibrary", `${mine}:${i + 1} quotes a stock line away from its block`);
      }
    });
  }
});

test("the template uses RBLibrary's own copies of the two pages", () => {
  const nsi = ours("installer.nsi");
  assert.match(nsi, /^!include "\$\{RB_INSTALLER_DIR\}\\pages\\reinstall\.nsh"$/m);
  assert.match(nsi, /^!include "\$\{RB_INSTALLER_DIR\}\\pages\\uninstall-confirm\.nsh"$/m);
  assert.match(nsi, /^!include "\$\{RB_INSTALLER_DIR\}\\theme\.nsh"$/m);
  assert.match(nsi, /^!include "\$\{RB_INSTALLER_DIR\}\\helpers\.nsh"$/m);
  // The default, for apps whose node_modules is next to src-tauri.
  assert.match(nsi, /^!define \/ifndef RB_INSTALLER_DIR "\$\{TAURIDIR\}\\\.\.\\node_modules\\rblibrary\\installer"$/m);
});

test("every page in the wizard is painted, not just the ones someone remembered", () => {
  /* A page with no SHOW callback keeps the system's own colors: black text on
     a black background wherever the theme's background reached it. */
  const nsi = ours("installer.nsi");
  for (const page of [
    "MUI_PAGE_WELCOME",
    "MUI_PAGE_LICENSE",
    "MUI_PAGE_DIRECTORY",
    "MUI_PAGE_STARTMENU",
    "MUI_PAGE_INSTFILES",
    "MUI_PAGE_FINISH",
    "MUI_UNPAGE_INSTFILES",
  ]) {
    const at = nsi.indexOf(`!insertmacro ${page}`);
    assert.ok(at > 0, `the template no longer has a ${page}`);
    // The last SHOW define before the macro wins, and MUI clears it after each page.
    const before = nsi.slice(0, at);
    const show = [...before.matchAll(/MUI_PAGE_CUSTOMFUNCTION_SHOW (\S+)/g)].at(-1);
    const lastPage = before.lastIndexOf("!insertmacro MUI_");
    assert.ok(show && show.index > lastPage, `${page} has no SHOW callback of its own`);
    assert.match(show[1], /^(un\.)?ThemeInner$/, `${page} is not painted`);
  }

  // The two pages built by hand are painted from inside their own functions.
  const reinstall = ours("pages/reinstall.nsh");
  const show = reinstall.indexOf("nsDialogs::Show");
  assert.ok(reinstall.lastIndexOf("Call ThemeInner", show) > reinstall.lastIndexOf("nsDialogs::Create", show), "the Already Installed page is not painted");

  const confirm = ours("pages/uninstall-confirm.nsh");
  const confirmShow = confirm.slice(confirm.indexOf("Function un.ConfirmShow"), confirm.indexOf("Function un.ConfirmLeave"));
  assert.match(confirmShow, /Call un\.ThemeInner/, "the uninstall confirm page is not painted");
  assert.match(confirmShow, /SetCtlColors \$DeleteAppDataCheckbox/, "the hand-made check box has no color, and the id walk cannot reach it");
});

test("the theme is all there, in the installer and the uninstaller", () => {
  const theme = ours("theme.nsh");
  assert.match(theme, /!define MUI_HEADERIMAGE_RIGHT/, "the header bitmap is back on the left");
  assert.match(theme, /!define MUI_LICENSEPAGE_RADIOBUTTONS/, "the license page lost its accept/decline choice");
  assert.match(theme, /!insertmacro RB_THEME_INNER ""/, "the installer has no page painter");
  assert.match(theme, /!insertmacro RB_THEME_INNER "un\."/, "the uninstaller has no page painter");
  assert.match(theme, /!insertmacro RB_THEME_GUI_INIT ""/, "the installer frame is unpainted");
  assert.match(theme, /!insertmacro RB_THEME_GUI_INIT "un\."/, "the uninstaller frame is unpainted");
  assert.match(theme, /!define MUI_CUSTOMFUNCTION_UNGUIINIT un\.ThemeGuiInit/, "the uninstaller's pages will sit in system gray");
  for (const name of ["THEME_BG", "THEME_TEXT", "THEME_DIM", "THEME_LOG", "THEME_BAR_REF", "THEME_BG_REF"]) {
    assert.match(theme, new RegExp(`RB_NEEDS_DEFINE ${name}$`, "m"), `a missing ${name} would build an unthemed installer without a word`);
  }
});

test("every running-app check names the exe by its full installed path", () => {
  /* Restart Manager watches a file by its full path, so a bare exe name would
     never see the running app (SRBK card #320). Install, uninstall, and
     RBLibrary's own check before a quiet downgrade uninstall. */
  const calls = [ours("installer.nsi"), ours("pages/reinstall.nsh")].flatMap((src) => src.match(/^\s*!insertmacro CheckIfAppIsRunning .*$/gm) ?? []);
  assert.equal(calls.length, 3, `expected 3 CheckIfAppIsRunning calls, found ${calls.length}`);
  for (const call of calls) {
    assert.ok(call.includes('"$INSTDIR\\${MAINBINARYNAME}.exe"'), `this check uses a bare exe name: ${call.trim()}`);
  }
});

test("the installer and uninstaller both free a running helper before touching it", () => {
  const nsi = ours("installer.nsi");
  const install = nsi.slice(nsi.indexOf("\nSection Install\n"), nsi.indexOf("\nSection Uninstall\n"));
  const uninstall = nsi.slice(nsi.indexOf("\nSection Uninstall\n"));
  const free = '!insertmacro RbFreeHelper "$INSTDIR" "{{this}}"';
  assert.match(install, /\{\{#each binaries\}\}[\s\S]*?RbFreeHelper "\$INSTDIR" "\{\{this\}\}"[\s\S]*?File \/a "\/oname=\{\{this\}\}"/, "a helper is copied over a running one");
  assert.ok(uninstall.includes(free), "the uninstaller trips over a running helper");
  assert.ok(!/^\s*Delete "\$INSTDIR\\\\\{\{this\}\}"/m.test(uninstall), "the uninstaller still deletes helpers without freeing them");
});

test("an upgrade installs over the top, and a downgrade's old uninstaller runs quietly", () => {
  const page = ours("pages/reinstall.nsh");
  assert.match(page, /\$\{If\} \$VersionCompareResult = 1\n\s*\$\{AndIf\} \$WixUninstallKey == ""\n\s*Abort/, "an upgrade shows the reinstall page again");
  assert.match(page, /\$RbQuietUninstall = 1 \$\{\|\} StrCpy \$UninstallCommand "\$UninstallCommand \/S"/, "a downgrade shows the other version's uninstaller");
  // /S without /DELETEAPPDATA: a quiet uninstall keeps the user's data.
  assert.ok(!page.includes("/DELETEAPPDATA"), "the reinstall page asks an old uninstaller to delete app data");
});

test("deleting app data asks again, when the app gives a warning", () => {
  const confirm = ours("pages/uninstall-confirm.nsh");
  const leave = confirm.slice(confirm.indexOf("Function un.ConfirmLeave"));
  assert.match(leave, /!ifdef RB_DELETE_DATA_WARNING[\s\S]*MB_YESNO\|MB_ICONEXCLAMATION\|MB_DEFBUTTON2 "\$\{RB_DELETE_DATA_WARNING\}" IDYES \+2\n\s*Abort/, "one click on the box deletes everything, with No not the default");
});

test("the uninstaller deletes nothing of the user's but its own app data folders, and only when asked", () => {
  /* Read off the source; the real run below proves it. The only recursive
     deletes in the uninstaller are the app's own two AppData folders, named
     by its bundle id, inside the "Delete app data" check. */
  const nsi = ours("installer.nsi");
  const uninstall = nsi.slice(nsi.indexOf("\nSection Uninstall\n"), nsi.indexOf("SectionEnd", nsi.indexOf("\nSection Uninstall\n")));
  const recursive = uninstall.match(/^\s*RmDir \/r .*$/gim) ?? [];
  assert.deepEqual(recursive.map((l) => l.trim()), ['RmDir /r "$APPDATA\\${BUNDLEID}"', 'RmDir /r "$LOCALAPPDATA\\${BUNDLEID}"']);
  const guard = uninstall.indexOf("${If} $DeleteAppDataCheckboxState = 1");
  assert.ok(guard > 0 && guard < uninstall.indexOf("RmDir /r"), "app data is deleted without the check box");
});

/* -----------------------------------------------------------------------------
   THE REAL THING
----------------------------------------------------------------------------- */

const TAURI = path.join(process.env.LOCALAPPDATA ?? "", "tauri");
const MAKENSIS = path.join(TAURI, "NSIS-3.13", "makensis.exe");

function tauriPlugins() {
  const dir = path.join(TAURI, "NSIS-plugins");
  if (!fs.existsSync(dir)) return null;
  const utils = fs.readdirSync(dir).find((n) => n.startsWith("nsis_tauri_utils-"));
  const plugins = utils && path.join(dir, utils, "Plugins", "x86-unicode");
  return plugins && fs.existsSync(path.join(plugins, "nsis_tauri_utils.dll")) ? plugins : null;
}

const realNsis = () => process.platform === "win32" && fs.existsSync(MAKENSIS) && tauriPlugins();
const NEEDS_NSIS = "needs the NSIS 3.13 and plugin that a Tauri 2.13 build downloads (run `npm run tauri build` in an app once)";

function reg(args) {
  return spawnSync("reg", args, { encoding: "utf8", windowsHide: true });
}
const regExists = (key) => reg(["query", key]).status === 0;

test("the template builds, installs, upgrades and uninstalls, and the user's data survives", { timeout: 180000 }, (t) => {
  if (!realNsis()) return t.skip(NEEDS_NSIS);

  const id = `${process.pid}-${Date.now()}`;
  const product = `RBLibrary Installer Test ${id}`;
  const manufacturer = `RBLibrary Test ${id}`;
  const bundleId = `rblibrary-installer-test-${id}`;
  const uninstKey = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${product}`;
  const manuKey = `HKCU\\Software\\${manufacturer}`;
  const roaming = path.join(process.env.APPDATA, bundleId);
  const local = path.join(process.env.LOCALAPPDATA, bundleId);
  const neighbor = path.join(process.env.APPDATA, `${bundleId}-neighbor`);
  // Where a current-user install goes when /D= is not read: cleaned up too.
  const defaultDir = path.join(process.env.LOCALAPPDATA, product);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rblibrary-installer-test-"));
  const instDir = path.join(dir, "installed app");

  const build = (version) => {
    const out = path.join(dir, `build-${version}`);
    fs.cpSync(path.join(STOCK, "includes"), out, { recursive: true });
    fs.copyFileSync(path.join(STOCK, "English.nsh"), path.join(out, "English.nsh"));
    const src = path.join(out, "src");
    fs.mkdirSync(src);
    fs.writeFileSync(path.join(src, "app.exe"), `app ${version}`);
    fs.writeFileSync(path.join(src, "helper.exe"), `helper ${version}`);
    const hooks = path.join(out, "hooks.nsh");
    fs.writeFileSync(
      hooks,
      [
        `!define RB_INSTALLER_DIR "${INSTALLER}"`,
        '!define THEME_BG   "0A0714"',
        '!define THEME_TEXT "F2EDFF"',
        '!define THEME_DIM  "A99CC4"',
        '!define THEME_LOG  "C9BCE4"',
        "!define THEME_BAR_REF 0xD62BFA",
        "!define THEME_BG_REF  0x14070A",
        '!define RB_DELETE_DATA_WARNING "This deletes everything the test app saved."',
        "",
      ].join("\r\n"),
    );
    const data = {
      installer_target: "x86-unicode",
      unicode: true,
      compression: "none",
      signed_plugins_path: "",
      additional_plugins_paths: [tauriPlugins()],
      tauri_dir: path.join(dir, "no-app", "src-tauri"),
      installer_hooks: hooks,
      manufacturer,
      product_name: product,
      version,
      version_with_build: `${version}.0`,
      homepage: "",
      install_mode: "currentUser",
      license: "",
      installer_icon: "",
      sidebar_image: "",
      header_image: "",
      uninstaller_icon: "",
      uninstaller_header_image: "",
      main_binary_name: "app",
      main_binary_path: path.join(src, "app.exe"),
      bundle_id: bundleId,
      copyright: "",
      out_file: "setup.exe",
      arch: "x64",
      allow_downgrades: true,
      display_language_selector: false,
      install_webview2_mode: "",
      webview2_installer_args: "",
      webview2_bootstrapper_path: "",
      webview2_installer_path: "",
      minimum_webview2_version: "",
      uninstaller_sign_cmd: "",
      estimated_size: 1,
      start_menu_folder: product,
      resources: {},
      resources_dirs: [],
      resources_ancestors: [],
      binaries: { [path.join(src, "helper.exe")]: "helper.exe" },
      file_associations: [],
      deep_link_protocols: [],
      languages: ["English"],
      language_files: [path.join(out, "English.nsh")],
    };
    fs.writeFileSync(path.join(out, "installer.nsi"), "\ufeff" + renderTemplate(read(path.join(INSTALLER, "installer.nsi")), data));
    const made = spawnSync(MAKENSIS, ["-INPUTCHARSET", "UTF8", "-OUTPUTCHARSET", "UTF8", "-V2", "installer.nsi"], { cwd: out, encoding: "utf8", windowsHide: true });
    assert.equal(made.status, 0, `makensis failed:\n${made.stdout}${made.stderr}`);
    const warnings = `${made.stdout}${made.stderr}`.split(/\r?\n/).filter((l) => /warning/i.test(l) && /rblibrary|theme|helpers|reinstall|uninstall-confirm/i.test(l));
    assert.deepEqual(warnings, [], "RBLibrary's parts compile with warnings");
    return path.join(out, "setup.exe");
  };

  const run = (exe, args) => {
    /* Verbatim: NSIS reads /D= and _?= raw to the end of the command line, and
       a quoted one is not read at all, so the install lands in the default
       folder instead. The folder has a space in it on purpose, as Program
       Files does. */
    const result = spawnSync(exe, args, { argv0: `"${exe}"`, timeout: 60000, windowsHide: true, encoding: "utf8", windowsVerbatimArguments: true });
    assert.equal(result.status, 0, `${path.basename(exe)} ${args.join(" ")} exited with ${result.status}${result.error ? `: ${result.error.message}` : ""}`);
  };
  const install = (setup) => run(setup, ["/S", "/NS", `/D=${instDir}`]);
  const uninstall = (...flags) => {
    const uninstaller = path.join(instDir, "uninstall.exe");
    // In place (_?=), so it can be waited for; it cannot delete itself then.
    run(uninstaller, ["/S", ...flags, `_?=${instDir}`]);
    fs.rmSync(uninstaller, { force: true });
    fs.rmSync(instDir, { recursive: true, force: true });
  };
  const userData = () => [roaming, local].map((d) => fs.existsSync(path.join(d, "data.json")));

  try {
    const v1 = build("1.0.0");
    const v2 = build("1.1.0");

    install(v1);
    assert.equal(fs.readFileSync(path.join(instDir, "app.exe"), "utf8"), "app 1.0.0");
    assert.equal(fs.readFileSync(path.join(instDir, "helper.exe"), "utf8"), "helper 1.0.0");
    assert.ok(regExists(uninstKey), "the install did not register itself");

    // The app saves things, and something else keeps its own folder alongside.
    for (const d of [roaming, local, neighbor]) {
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, "data.json"), "{}");
    }

    install(v2);
    assert.equal(fs.readFileSync(path.join(instDir, "app.exe"), "utf8"), "app 1.1.0", "the upgrade did not replace the app");
    assert.equal(fs.readFileSync(path.join(instDir, "helper.exe"), "utf8"), "helper 1.1.0", "the upgrade did not replace the helper");
    assert.deepEqual(userData(), [true, true], "the upgrade touched the user's data");

    uninstall();
    assert.ok(!fs.existsSync(path.join(instDir, "app.exe")) || !fs.existsSync(instDir), "the uninstall left the app behind");
    assert.ok(!regExists(uninstKey), "the uninstall left its Apps entry behind");
    assert.deepEqual(userData(), [true, true], "a plain uninstall deleted the user's data");

    install(v2);
    uninstall("/DELETEAPPDATA");
    assert.deepEqual(userData(), [false, false], "Delete app data did not delete the app's data");
    assert.ok(fs.existsSync(path.join(neighbor, "data.json")), "Delete app data reached past the app's own folders");
    for (const lnk of [path.join(os.homedir(), "Desktop", `${product}.lnk`), path.join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", product)]) {
      assert.ok(!fs.existsSync(lnk), `/NS still made ${lnk}`);
    }
  } finally {
    reg(["delete", uninstKey, "/f"]);
    reg(["delete", manuKey, "/f"]);
    for (const d of [roaming, local, neighbor, defaultDir, dir]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
  for (const d of [roaming, local, neighbor, defaultDir, dir]) assert.ok(!fs.existsSync(d), `the test left ${d} behind`);
  assert.ok(!regExists(uninstKey) && !regExists(manuKey), "the test left registry keys behind");
});

test("a running helper steps aside, and is cleaned up by a later install", async (t) => {
  /* SRBK's installer stopped when Claude Code was connected (SRBK card #337),
     so this runs the real macro, compiled by the NSIS Tauri builds with,
     against a program that really is running. */
  if (!realNsis()) return t.skip(NEEDS_NSIS);
  const src = ours("helpers.nsh");
  const start = src.indexOf("!macro RbFreeHelper");
  const end = src.indexOf("; End of RbFreeHelper.");
  assert.ok(start >= 0 && end > start, "the macro or its end marker is gone");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rblibrary-helper-test-"));
  const helper = path.join(dir, "helper.exe");
  let agent = null;
  try {
    const script = path.join(dir, "test.nsi");
    const setup = path.join(dir, "setup.exe");
    fs.writeFileSync(path.join(dir, "new-helper.txt"), "new");
    fs.writeFileSync(
      script,
      [
        "Unicode true",
        "RequestExecutionLevel user",
        "SilentInstall silent",
        "!include LogicLib.nsh",
        `OutFile "${setup}"`,
        // Left empty, so the test leaves Windows' restart list alone.
        "!macro RbDeleteAtRestart PATH",
        "!macroend",
        src.slice(start, end),
        "Section",
        `  SetOutPath "${dir}"`,
        `  !insertmacro RbFreeHelper "${dir}" "helper.exe"`,
        `  File "/oname=helper.exe" "${path.join(dir, "new-helper.txt")}"`,
        "SectionEnd",
      ].join("\n"),
    );
    const built = spawnSync(MAKENSIS, ["/V2", script], { encoding: "utf8", windowsHide: true });
    assert.equal(built.status, 0, `the macro does not compile:\n${built.stdout}${built.stderr}`);
    const install = () => {
      const run = spawnSync(setup, ["/S"], { timeout: 30000, windowsHide: true });
      assert.equal(run.status, 0, "the install did not finish");
      assert.equal(fs.readFileSync(helper, "utf8"), "new", "the new helper was not installed");
    };
    const aside = () => fs.readdirSync(dir).filter((n) => n.startsWith("helper.exe.old-"));

    // cmd.exe waiting on its input stands in for a connected agent's helper.
    fs.copyFileSync(path.join(process.env.SystemRoot, "System32", "cmd.exe"), helper);
    agent = spawn(helper, ["/d", "/q", "/k"], { stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
    await once(agent, "spawn");

    install();
    assert.equal(aside().length, 1, "the running helper was not moved aside");
    assert.equal(agent.exitCode, null, "the helper something else was running was killed");

    install();
    assert.equal(aside().length, 1, "a copy that is still running was lost or doubled");

    const exited = once(agent, "exit");
    agent.kill();
    await exited;
    agent = null;
    install();
    assert.deepEqual(aside(), [], "the old helper was never cleaned up");
  } finally {
    if (agent) {
      const exited = once(agent, "exit");
      agent.kill();
      await exited;
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
  assert.ok(!fs.existsSync(dir), "the test left its folder in Temp");
});

/* -----------------------------------------------------------------------------
   THE ARTWORK AND THE PALETTE
----------------------------------------------------------------------------- */

/** A solid-color PNG, enough of an app icon for the art script to draw from. */
function png(size, [r, g, b]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => [r, g, b]).flat())]);
  const pixels = zlib.deflateSync(Buffer.concat(Array.from({ length: size }, () => row)));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", pixels), chunk("IEND", Buffer.alloc(0))]);
}

const hasPillow = () => spawnSync("python", ["-c", "import PIL"], { windowsHide: true }).status === 0;

test("the art script draws both bitmaps and writes the palette from theme.json", (t) => {
  if (!hasPillow()) return t.skip("needs Python with Pillow");
  const app = fs.mkdtempSync(path.join(os.tmpdir(), "rblibrary-art-test-"));
  try {
    fs.mkdirSync(path.join(app, "src-tauri", "icons"), { recursive: true });
    fs.mkdirSync(path.join(app, "src-tauri", "installer"));
    fs.writeFileSync(path.join(app, "src-tauri", "icons", "icon.png"), png(64, [80, 40, 160]));
    const theme = { name: "Test App", copyright: "© 2026 Railblade", colors: { ink: "#0A0714", text: "#F2EDFF", textDim: "#A99CC4", log: "#C9BCE4", accentStart: "#FA2BD6", accentEnd: "#2E8CFF" } };
    const themeFile = path.join(app, "src-tauri", "installer", "theme.json");
    fs.writeFileSync(themeFile, JSON.stringify(theme));

    const run = () => spawnSync("python", [path.join(INSTALLER, "generate-installer-art.py"), app], { encoding: "utf8", windowsHide: true });
    const result = run();
    assert.equal(result.status, 0, result.stderr);

    for (const [name, w, h] of [["sidebar.bmp", 164, 314], ["header.bmp", 150, 57]]) {
      const buf = fs.readFileSync(path.join(app, "src-tauri", "installer", name));
      assert.equal(buf.subarray(0, 2).toString("latin1"), "BM", `${name} is not a BMP`);
      assert.equal(`${buf.readInt32LE(18)}x${buf.readInt32LE(22)}`, `${w}x${h}`, `${name} is not the size MUI reserves, and MUI does not scale it`);
      assert.equal(buf.readUInt16LE(28), 24, `${name} is not 24-bit, so its alpha would render black`);
    }

    /* The palette the pages are painted with is the artwork's own. The bar is
       a COLORREF: the same color with its bytes reversed. Wrong, it is not a
       build error but a blue bar where a magenta one was meant. */
    const palette = read(path.join(app, "src-tauri", "installer", "palette.nsh"));
    assert.match(palette, /^!define THEME_BG {3}"0A0714"$/m);
    assert.match(palette, /^!define THEME_TEXT "F2EDFF"$/m);
    assert.match(palette, /^!define THEME_DIM {2}"A99CC4"$/m);
    assert.match(palette, /^!define THEME_LOG {2}"C9BCE4"$/m);
    assert.match(palette, /^!define THEME_BAR_REF 0xD62BFA$/m);
    assert.match(palette, /^!define THEME_BG_REF {2}0x14070A$/m);

    // A name too long for the sidebar fails rather than running off its edge.
    fs.writeFileSync(themeFile, JSON.stringify({ ...theme, name: "A Name Far Too Long For The Sidebar" }));
    const tooLong = run();
    assert.notEqual(tooLong.status, 0, "a name too wide for the sidebar was drawn anyway");
    assert.match(tooLong.stderr, /too wide/);
  } finally {
    fs.rmSync(app, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
  assert.ok(!fs.existsSync(app), "the test left its folder in Temp");
});
