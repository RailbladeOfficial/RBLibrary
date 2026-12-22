# Changelog

What changed in each RBLibrary release, newest first, and what an app has to do when it moves to that version. An app moving up several versions does every "What apps need to do" list between its old version and its new one, oldest first.

Every release has both lists. When an app has nothing to do, the list says so.

## v0.15.3 (2026-12-22)

### What changed
- Fixed an issue where `npm test` could miss something the tests left running, if whatever started it had closed within a second. A build helper, VCTIP.EXE, was left running that way.

### What apps need to do
- Nothing. If a run now fails on a process it never mentioned before, the test that starts it was already leaving it behind.

## v0.15.2 (2026-12-22)

### What changed
- Fixed an issue where `npm test` could end one of your own open programs, such as a browser. Windows had given a test the id of the program that first opened it, so it looked like something the test had started. Programs that were already open are now left alone.

### What apps need to do
- Nothing.

## v0.15.1 (2026-12-19)

### What changed
- Fixed an issue where info windows showed their text centered with a gap between sections. They're left-aligned again, with no gap.
- Added this changelog, and `scripts/changes-since.mjs`, which says what changed since the version an app pins and what the app needs to do.

### What apps need to do
- Nothing.

## v0.15.0 (2026-12-19)

### What changed
- Added the shared test runner. It runs every test quietly, Rust included, and fails the run if anything is left in Temp or left running.
- Added the house checks: US English, em dashes, theme colors written into CSS, file encoding and the project docs.
- Added an automated accessibility check, axe-core, which checks hidden screens too.
- Moved `npm run app` and `npm run app:install` here from Apollo Switchboard.
- Added a pre-commit hook that refuses a commit while a test fails.

### What apps need to do
- Point the `test` script at `node node_modules/rblibrary/testing/run-tests.mjs`, not the `rblibrary-test` command, since npm makes no command shims while RBLibrary is linked locally. Remove the app's own copy of the quiet-tests helper.
- Add a test file that runs the house checks from `rblibrary/checks` over the app, listing any counts still being cleaned up in `known`.
- Add axe-core and jsdom as dev dependencies, and a test that runs `rblibrary/checks/a11y` on every page.
- Add `app` and `app:install` scripts that run `node node_modules/rblibrary/app/build-app.mjs` (with `--install` for the second).
- Add `.githooks/pre-commit` and a `hooks` script, then run `npm run hooks` once in each copy.
- See docs/testing.md.

## v0.14.0 (2026-12-19)

### What changed
- Moved the Windows installer template here, on Tauri CLI 2.13.1, so apps no longer hold the CLI on 2.12.
- The installer and uninstaller wear the app's colors on every page.
- Added the art script, which draws each app's installer sidebar, header and palette from its icon and theme file.
- Fixed an issue where the installer stopped when something else was running its helper. It now steps aside.

### What apps need to do
- Pin `@tauri-apps/cli` to exactly 2.13.1.
- Point the bundle's NSIS template at `node_modules/rblibrary/installer`, and delete the app's own template copy and art script.
- Keep only `src-tauri/installer/theme.json`, a `hooks.nsh` and the generated art. Add an `installer:art` script that runs RBLibrary's art script.
- See docs/installer.md.

## v0.13.0 (2026-12-18)

### What changed
- Moved the data folder's version stamp, and the startup question when a folder came from a newer version.
- Moved each tool's hourly snapshots, the database snapshots (the "sqlite" feature) and whole-folder export and import (the "data-archive" feature).
- Moved the Data tab and the snapshot lists that restore them, now usable with a screen reader.
- Added `rblibrary/format` for file sizes and timestamps, which loads nothing else.

### What apps need to do
- Name the app's archives once with `ArchiveNames::for_app`. Swiss RB Knife keeps its old names so earlier exports still import.
- Turn on the "sqlite" or "data-archive" feature only if the app uses them.
- Keep the file dialogs, the restart and the database connection in the app. RBLibrary's Rust knows nothing about Tauri.
- Checks that read RBLibrary's Rust find it through `cargo metadata`, since the npm package ships only the front end.
- See docs/data.md.

## v0.12.0 (2026-12-18)

### What changed
- Moved the sidebar, Home's tool cards and Customize Home/Sidebar, all drawn from the app's tool list.
- Moved back and forward, each view's scroll place, where the app opens, and F11's view modes.
- Every sidebar row and Home card is now a real button you can Tab to, with Up and Down moving between rows.

### What apps need to do
- Hand RBLibrary the app's tools and groups once, keeping tool keys as "section/tool".
- Call `createSidebar`, `createSidebarEditor`, `createNavigator` and `setupViewModes`, and delete the sidebar, card and editor markup from index.html.
- Import `rblibrary/sidebar.css` and `rblibrary/home.css`.
- See docs/sidebar.md.

## v0.11.0 (2026-12-18)

### What changed
- Moved the theme engine: Choose Theme, Random, Cycle, Holiday Overrides, custom themes and the theme editor.
- Moved the theme animations, which now stop when the system asks for less motion.
- Every theme tile is now a real button, named and pressed when in use.
- Fixed an issue where a Random palette showed through an older custom theme.
- Fixed an issue where a custom theme that failed to save was kept as though it had saved.

### What apps need to do
- Call `setupThemes` and `startThemes` with the app's settings, its save, its theme `<link>` and its custom-theme commands. The settings keep Swiss RB Knife's key names; check them on load with `normalizeThemeSettings`.
- Open Choose Theme through `createThemePicker`, and delete the picker, editor and delete-question markup from index.html.
- Import `rblibrary/themes-ui.css`.
- Call `setThemeEffectsElevated` for any full-window view the animations should sit over.
- See docs/themes.md.

## v0.10.0 (2026-12-18)

### What changed
- Moved About, What's New, Licensing & Attributions and the windows for the app's README, license, Security and Contributing docs.
- Moved the license agreement on first launch and the opt-in new-version check.
- Doc windows can be scrolled from the keyboard, and What's New releases are headings with toggles a screen reader can follow.

### What apps need to do
- Call `setupAbout`, `setupLicenseGate` and `setupUpdateCheck` with the app's wording and stored keys.
- Serve the app's root docs with `rblibraryDocs()` in vite.config, and delete any copies of them in public/.
- Turn on the Rust "update-check" feature only if the app checks for new versions, and drop its own HTTP library.
- Import `rblibrary/about.css`, and delete the About-family markup from index.html.
- See docs/about.md.

## v0.9.0 (2026-12-18)

### What changed
- Moved the app-drawn title bar, the question before the app closes, the window's size memory and one copy of the app at a time.
- The window size is no longer saved while the window is minimized.
- Fixed an issue where Tab from the close question's quit button went nowhere.

### What apps need to do
- Call `setupTitleBar`, `setupCloseConfirm` and `createWindowSizeMemory`, and import `rblibrary/window.css`.
- Hand the app's saves to the close question so they're written out before the window goes.
- Replace the app's own single-instance code with a config over `rblibrary::single_instance`.
- See docs/window.md.

## v0.8.0 (2026-12-18)

### What changed
- Moved safe file writes, the freeze on a data folder from a newer version, and loading and saving the app's settings.
- After a settings load fails, nothing is saved for the rest of the session, and you're told once. A file locked for a moment at startup used to get every default saved over it.

### What apps need to do
- Load and save settings through `createSettingsFile`, with the app's own check for each field.
- Write files with `atomic_write` and read them with `read_or` and `merge_json_object`, and give the freeze the app's name for its message.
- See docs/settings.md.

## v0.7.0 (2026-12-18)

### What changed
- Moved the notification packs, button and modal sounds, their volumes and the rule that stops two cues landing at once.
- Moved the three sound pickers, now usable from the keyboard and with a screen reader.
- Added ATTRIBUTION.md with every sound's credit.

### What apps need to do
- Serve the sounds with `rblibrarySounds()` in vite.config, and hand the app's settings to `setupSound()`.
- Import `rblibrary/sound.css`, and delete the pickers' markup from index.html and their rules from the app's styles.
- Credit the sounds in the app's own licenses list.
- See docs/sound.md.

## v0.6.0 (2026-12-18)

### What changed
- Moved right-click menus, the text-field Cut / Copy / Paste menu, the rows every background menu ends with and the screen that edits them.
- Menus now work from the keyboard and with a screen reader.
- Escape with a menu open now closes only the menu, not the modal under it.

### What apps need to do
- Call `installRightClick`, and hand `createGlobalMenu` the app's rows and what each one does.
- Fit `createGlobalMenuEditor` into the app's settings, and delete the editor's markup from index.html.
- Import `rblibrary/menus.css`.
- See docs/menus.md.

## v0.5.1 (2026-12-17)

### What changed
- While a modal is open, the app behind it can't be reached, even by a screen reader in browse mode.

### What apps need to do
- Mark anything that must stay usable over a modal, like the title bar, with `data-rb-above-modal`.

## v0.5.0 (2026-12-17)

### What changed
- Modals are named dialogs that take focus, keep it inside and hand it back when they close.
- Toasts are read out, successes politely and errors right away.
- Every (i) is named and its bubble is read.
- Focus rings are real outlines in every theme.

### What apps need to do
- Nothing. It comes with the pin.

## v0.4.0 (2026-12-17)

### What changed
- Moved modals and their tabs, toasts, and the (i) bubble and info window.

### What apps need to do
- Hand over the toast sound and anything else with `setupToasts`, and anything to close with a modal with `addModalCloseHook`.
- Import `rblibrary/overlays.css`, and delete the app's own toast, backdrop and (i) rules and each theme's modal and toast rules.
- See docs/overlays.md.

## v0.3.0 (2026-12-17)

### What changed
- Moved the base controls: buttons, fields, round checkboxes, switches, toggle buttons and scrollbars, with each theme's own version of them.

### What apps need to do
- Import `rblibrary/controls.css` first in the app's main stylesheet.
- Set scrollbars with `setScrollbars()`, and delete the app's own control rules from each theme.
- See docs/controls.md.

## v0.2.0 (2026-12-17)

### What changed
- Moved the 27 themes' colors and the base sheet.
- Added a Vite plugin that serves each theme with the app's own styling for it.

### What apps need to do
- Add `rblibraryThemes` to vite.config, and move the app's own styling for each theme into a folder of its own, like `app-themes/`.
- See docs/themes.md.

## v0.1.0 (2026-12-17)

### What changed
- Added the empty library, its test runner and the start of the shared standards.

### What apps need to do
- Pin RBLibrary's tag in package.json and src-tauri/Cargo.toml, as the README shows.
