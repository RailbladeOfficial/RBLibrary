# RBLibrary

The shared parts every Railblade app builds on, so someone who uses one app feels at home in the others. Right-click menus, modals, themes, sounds, About, the changelog and the rest live here once. Change it here, and every app gets the change the next time it moves to the new version.

It has two halves, released together under one version number:

- **Front end** (`src/`, `themes/`, `controls/`, `overlays/`, `menus/`, `sound/`, `window/`, `about/`, `themes-ui/`, `sidebar/`, `vite/`): TypeScript and CSS, used as the npm package `rblibrary`. It ships as source; each app's own bundler compiles it.
- **Back end** (`rust/`): the Rust crate `rblibrary`, for the Tauri side of each app.
- **Installer** (`installer/`): the Windows installer template, its theme and its art script, shipped in the npm package for each app's build to use.

Pieces move in from Swiss RB Knife one at a time. So far:

- **Themes:** the 27 themes' colors and the base sheet under Random and Custom themes, plus Choose Theme, Random, Cycle, Holiday Overrides, custom themes and their editor, and the theme animations. How an app serves them, sets them up and adds its own styling on top is in [docs/themes.md](docs/themes.md).
- **Base controls:** buttons, fields, round checkboxes, switches, toggle buttons and scrollbars, with each theme's own version of them. See [docs/controls.md](docs/controls.md).
- **Overlays:** modals and their tabs, toasts, and the (i) button's bubble and info window, with each theme's own version of them and the rules they follow. See [docs/overlays.md](docs/overlays.md).
- **Menus:** right-click and drop-down menus, the text-field editing menu, and the rows every background right-click ends with, with the screen that edits them. See [docs/menus.md](docs/menus.md).
- **Sound:** the notification packs, button and modal sounds, their volumes, the rule that stops two cues landing at once, and the three windows that choose them. See [docs/sound.md](docs/sound.md). The sounds' credits are in [ATTRIBUTION.md](ATTRIBUTION.md).
- **Settings and safe file writes:** loading and saving an app's preferences without losing them, writes that can't leave a half-written file, and the freeze on a data folder from a newer version. See [docs/settings.md](docs/settings.md).
- **The window:** the app-drawn title bar, the question before the app closes (and the saves it writes out first), the window's size memory, and one copy of the app at a time. See [docs/window.md](docs/window.md).
- **About:** the About window, What's New from the app's changelog, the windows that show its README, license and other docs, the license agreement on first launch, and the opt-in new-version check. See [docs/about.md](docs/about.md).
- **The data folder's safety net:** the version stamp that stops an older version writing over a newer one's data, each tool's hourly snapshots and the lists that restore them, database snapshots, and the Data tab's whole-folder export and import. See [docs/data.md](docs/data.md).
- **The sidebar and Home:** the sidebar and Home's tool cards drawn from the app's tool list, Customize Home/Sidebar, back and forward, where the app opens, and the F11 view modes. See [docs/sidebar.md](docs/sidebar.md).
- **Tests and the standard commands:** `npm test` with quiet output and a check for anything left behind, the house checks (US English, em dashes, theme colors, encoding, project docs), an automated accessibility check, the commit check, and `npm run app`. See [docs/testing.md](docs/testing.md).
- **The installer:** Tauri's Windows installer wearing the app's colors and artwork on every page, upgrades that install over the top, helpers that step aside when something else is running them, and the art script. Built for Tauri CLI 2.13.1. See [docs/installer.md](docs/installer.md).

## Using it in an app

Apps pin a released version by its git tag, in both halves:

```jsonc
// package.json
"dependencies": {
  "rblibrary": "github:RailbladeOfficial/RBLibrary#v0.15.1"
}
```

```toml
# src-tauri/Cargo.toml
[dependencies]
rblibrary = { git = "https://github.com/RailbladeOfficial/RBLibrary", tag = "v0.15.1" }
```

The two tags must be the same. Moving an app to a newer RBLibrary means doing each "What apps need to do" list in [CHANGELOG.md](CHANGELOG.md) between its version and the new one, changing both tags, then running `npm install` and `cargo update -p rblibrary`.

To see what changed since an app's version, run this from anywhere in the app (or from `Apps\` for every app):

```text
node D:/Projects/Development/Apps/rblibrary/scripts/changes-since.mjs
```

How an app changes or turns off something RBLibrary does is in [docs/options-and-overrides.md](docs/options-and-overrides.md).

## Releasing

1. Bump the version in `package.json`, `rust/Cargo.toml` and `src/index.ts` (the tests check they agree), add its entry at the top of [CHANGELOG.md](CHANGELOG.md) with both lists, "What changed" and "What apps need to do", and run `npm test`.
2. Commit, and tag the commit `vX.Y.Z`.
3. Push `main` and the tag to GitHub.
4. Only then release an app that names the new tag. An app's release check fails if the tag it names is not on GitHub yet, because a fresh clone of the app could not build.

Versions follow semantic versioning. While RBLibrary is below 1.0.0, a minor version (0.2.0) may change how something is used, and a patch version (0.1.1) never does.

## Tests

`npm test` runs both halves: the Node tests in `tests/`, then `cargo test --all-features` in `rust/` (so the optional pieces, the new-version check, export and import, and database snapshots, are tested too). Passing tests are counted, not listed; failures always show in full, and anything the tests leave in Temp or leave running fails the run. Run `npm run hooks` once in a new copy so a commit is refused while a test fails.

The same runner, the house checks, the accessibility check and the installer build are what every app uses. See [docs/testing.md](docs/testing.md).

## License

[GNU Affero General Public License v3.0 or later](LICENSE), the same as Swiss RB Knife.
