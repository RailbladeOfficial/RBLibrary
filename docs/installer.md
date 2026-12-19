# The installer

The Windows installer every app ships: Tauri's own NSIS wizard, wearing the app's colors and artwork on every page of the installer and the uninstaller. Moved from Swiss RB Knife in plan step 4.13, and moved onto Tauri CLI 2.13.1 on the way, so apps no longer need to hold the CLI on 2.12.

## What it does beyond Tauri's own

- **The app's theme on every page**, the uninstaller's included: the window frame, the button strip, every page in between, the check boxes and the progress bar. MUI's own color settings reach only the Welcome and Finish pages; the rest are painted control by control (`installer/theme.nsh`).
- **The app's artwork**: a sidebar on the Welcome and Finish pages, and a header strip on the right of every other page, drawn from the app's icon.
- **The version in the name**, so the title bar, "Welcome to ... Setup" and the uninstaller say which build this is. Folders, shortcuts and the Apps list don't gain a version.
- **Accept or decline** on the license page, rather than a bare I Agree button. The page appears when the app's bundle names a license file.
- **An upgrade installs over the top**, with no "Already installed" page and no uninstall first. A reinstall of the same version and a downgrade still get the page.
- **A downgrade runs the newer version's uninstaller quietly**, after asking to close the app if it's running, and keeps the user's data.
- **A helper something else keeps running steps aside.** An app's extra programs (`externalBin`) can be kept running by something other than the app, as an AI agent keeps SRBK's `srbk-agent.exe`. The running copy is renamed out of the way rather than stopping the install, and deleted by a later install or at the next restart (`installer/helpers.nsh`).
- **The app's own warning before "Delete application data"** deletes everything, if the app gives one. No is the default.

Uninstalling never touches the user's data unless "Delete application data" is checked, and then only the app's own two AppData folders (named by its bundle identifier). An upgrade, a reinstall and a quiet downgrade uninstall never delete it.

## Using it in an app

1. Point the bundle at RBLibrary's template and give it the app's hooks file, in `src-tauri/tauri.conf.json`:

   ```jsonc
   "windows": {
     "nsis": {
       "template": "../node_modules/rblibrary/installer/installer.nsi",
       "installerHooks": "installer/hooks.nsh",
       "headerImage": "installer/header.bmp",
       "sidebarImage": "installer/sidebar.bmp"
     }
   }
   ```

2. Pin `@tauri-apps/cli` to exactly the version the template is written for. The template's first lines name it (2.13.1 for now). It relies on include files that CLI supplies at build time, and a different CLI changes them.

3. Write `src-tauri/installer/theme.json` with the app's name and the colors its icon has:

   ```json
   {
     "name": "Swiss RB Knife",
     "copyright": "© 2026 Railblade",
     "colors": {
       "ink": "#0A0714",
       "text": "#F2EDFF",
       "textDim": "#A99CC4",
       "log": "#C9BCE4",
       "accentStart": "#FA2BD6",
       "accentEnd": "#2E8CFF"
     }
   }
   ```

   `ink` is the near-black the icon sits on, and the page background. `text` and `textDim` are the page text and the footnote line. `log` is the install log's text. `accentStart` and `accentEnd` are the two ends of the artwork's accent rules, and `accentStart` is the progress bar.

4. Add the art command to `package.json`, and run it (it needs Python with Pillow):

   ```json
   "installer:art": "python node_modules/rblibrary/installer/generate-installer-art.py"
   ```

   It draws `sidebar.bmp` and `header.bmp` from `src-tauri/icons/icon.png`, and writes `palette.nsh`, the same colors for the pages. Commit all three: a release build must not need Python. Rerun it whenever the icon or `theme.json` changes. A name too wide for the sidebar or the header strip stops it with a message.

5. Write `src-tauri/installer/hooks.nsh`:

   ```nsis
   !include "${TAURIDIR}\installer\palette.nsh"

   ; Optional: asked before "Delete application data" deletes everything.
   !define RB_DELETE_DATA_WARNING "This permanently deletes everything My App has saved. Uninstall and delete all of it?"
   ```

   The hooks file is included before Tauri defines the app's name, so write the name out rather than using `${PRODUCTNAME}`. It can also hold Tauri's own `NSIS_HOOK_*` macros. If the app's `node_modules` isn't next to `src-tauri`, define `RB_INSTALLER_DIR` here as the path to RBLibrary's `installer` folder.

A build with no theme stops with a message saying what's missing, rather than building a gray installer.

## Accessibility

The wizard is Windows' own dialogs and controls, so screen readers and the keyboard work with it as they do with any installer. The theme only changes colors; it doesn't replace any control. Check boxes and radio buttons are drawn in the classic style, because the modern style ignores the theme's text color and would leave their labels unreadable on a dark page.

## How it stays Tauri's

`installer/installer.nsi`, `installer/pages/reinstall.nsh` and `installer/pages/uninstall-confirm.nsh` are Tauri's own files from CLI 2.13.1 (tauri-bundler 2.11.1, MIT or Apache-2.0), with every change RBLibrary makes inside a marked block:

```nsis
; >>> RBLibrary
...RBLibrary's lines...
; <<< RBLibrary
; stock: the line those replace, if they replace one
```

`tests/installer.test.mjs` takes the blocks out, puts each `; stock:` line back, and checks the result is Tauri's file byte for byte, against the copies in `tests/fixtures/tauri-2.13.1`. An app's own tests can check the same against the CLI it has installed (Swiss RB Knife's do).

The same test file builds a real installer from the template with the NSIS Tauri downloads, then installs, upgrades and uninstalls it as the current user in Temp, and checks the user's data survives everything but "Delete application data". It also runs the helper fix against a program that really is running. Both are skipped on a machine that has never run a Tauri 2.13 build, since that's what downloads NSIS 3.13.

### Moving to a newer Tauri CLI

1. Get the new CLI's stock files from the `tauri-bundler` crate it depends on (`src/bundle/windows/nsis/`): `installer.nsi`, everything under `includes/`, and `languages/English.nsh`. Put them in a new `tests/fixtures/tauri-<cli version>` folder, and point the test at it.
2. Diff the old stock files against the new ones, and apply the same changes to RBLibrary's three files outside the marked blocks.
3. Check each marked block still makes sense where it sits, and move any whose surroundings changed.
4. Update the CLI version in the template's first block, and run `npm test`.
5. In each app, pin the new CLI, then build an installer and try it.
