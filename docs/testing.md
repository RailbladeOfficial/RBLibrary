# Tests, house checks and the standard commands

Every app runs its tests, checks its own writing and files, and builds its installer the same way, with RBLibrary's tools. This page says how an app sets them up. The rules themselves are in [STANDARDS.md](../STANDARDS.md).

## npm test

`testing/run-tests.mjs` (also installed as `rblibrary-test`) runs every test the app has, then fails the run if the tests left anything behind. Apps name the file rather than the `rblibrary-test` command, because the command isn't there while an app is linked to a local copy of RBLibrary.

```jsonc
// package.json
"scripts": {
  "test": "node node_modules/rblibrary/testing/run-tests.mjs",
  "test:js": "node node_modules/rblibrary/testing/run-tests.mjs --only node",
  "test:rust": "node node_modules/rblibrary/testing/run-tests.mjs --only rust",
  "hooks": "git config core.hooksPath .githooks"
},
"rblibraryTests": {
  "node": ["scripts/checks/*.test.mjs"],
  "rust": { "dir": "src-tauri", "args": ["--lib"] }
}
```

- **`node`** is a list of `node --test` patterns.
- **`rust`** is the folder with the app's `Cargo.toml`, and any extra `cargo test` arguments. Leave it out only if the app has no Rust: a `Cargo.toml` the config doesn't name fails the run, because `npm test` runs every test there is.
- `npm test -- --all` shows every line, passes included. `--only node` or `--only rust` runs one kind, while working on it. The full run is what counts.

What the run does:

1. **Quiet output.** Passing tests are counted, not listed. Failures, skipped tests, warnings and crashes always show in full. A run where nothing passed is a failure, because nothing was checked.
2. **A private Temp folder.** Each step runs with `TEMP`, `TMP` and `TMPDIR` pointing at a folder made for this run. Node's `os.tmpdir()`, Rust's `std::env::temp_dir()` and a browser a test starts all use it. Afterwards it must be empty: anything left is named, deleted, and fails the run. Node's compile cache, which a build tool may switch on, stays in its usual shared folder instead (`NODE_COMPILE_CACHE`).
3. **No process left running.** While the tests run, a watcher notes every process they start, even one whose launcher ended straight away. Anything still running afterwards, and anything whose command line names the private Temp folder (a browser with its profile there), is named, ended with its whole process tree, and fails the run. A build tool's helper that's left running by design (VCTIP.EXE, which Microsoft's linker starts during a Rust build) is ended too, with a line saying so, but doesn't fail the run. A program that was already open before the run is never touched.
4. **Earlier runs.** A private Temp folder more than an hour old, from a run that was stopped part way, is named and deleted at the start of the next run.

A test still cleans up after itself, in a `finally` or an `after` hook, and a test that starts a process or makes files also checks they're gone. The runner is the safety net that makes a forgotten cleanup fail loudly instead of slowing the machine down for weeks.

## The commit check

`.githooks/pre-commit` holds one line, `npm test`, so a commit is refused while a test fails. Git uses it once `npm run hooks` has been run in that copy of the repo, and a test checks that it has. The hook must keep LF line endings (`.githooks/* text eol=lf` in `.gitattributes`), because `sh` reads a carriage return as part of the command.

## The house checks

One test file runs them all:

```js
// scripts/checks/standards.test.mjs
import { standardChecks } from "rblibrary/checks";
standardChecks({
  root: ROOT,
  themeCss: [/(^|\/)themes\//, "app-themes/"],
  known: { themeColors: { "src/tool/budget.css": 21 } },
});
```

| Check | Fails on |
| --- | --- |
| `usEnglish` | a British spelling (the list is in `checks/british.mjs`) |
| `emDashes` | an em dash, unless it stands alone as a whole value (a "no value yet" placeholder) |
| `themeColors` | a color written into a stylesheet outside the theme files. See-through black or white (shadows, backdrops) is allowed. |
| `encoding` | a file that isn't UTF-8, starts with a byte order mark, or holds an invisible character |
| `projectDocs` | a missing or empty README, SECURITY, CONTRIBUTING, LICENSE, ATTRIBUTION or CHANGELOG |

They read the files git tracks, so nothing in `node_modules`, build output or `dev/` is read. Lock files, `LICENSE`, `THIRD_PARTY_LICENSES.md` and test fixtures are always skipped. Options:

- **`skip`**: `{ check: [paths] }`, files a check doesn't read (someone else's text kept as they wrote it).
- **`allow`**: `{ usEnglish: [phrases] }`, a name or quote that isn't the app's own words ("The Tauri Programme").
- **`known`**: `{ check: { file: count } }`, for an app part way through a cleanup. The check fails on a new one, and also when a file has fewer than listed, so the count comes down as the cleanup goes on and can't hide new ones.
- **`docs`**: the documents required, when they differ (a list inside the list means "any one of these").

## The accessibility check

`rblibrary/checks/a11y` runs axe-core on a page built in jsdom. It finds what a machine can: a button or field with no name, a missing label, a role or ARIA attribute used wrongly, an id used twice. jsdom draws nothing, so color contrast isn't checked, and nothing here replaces a pass with NVDA.

```js
import { pageFrom, axeCheck, revealAll, againstKnownRules } from "rblibrary/checks/a11y";
const page = await pageFrom(fs.readFileSync("index.html", "utf8"));
revealAll(page); // every screen and window, not just the first
assert.deepEqual(againstKnownRules(await axeCheck(page), { "button-name": 3 }), []);
```

axe skips anything that isn't shown, and an app's `index.html` holds most of its screens hidden until they're opened, so without `revealAll` it checks almost nothing and passes. `revealAll` takes away `hidden` attributes and inline `display: none`; `aria-hidden` stays, since it's part of what's being checked.

The app adds `axe-core` and `jsdom` to its devDependencies. `known` works as it does for the house checks, counted per rule, so an app with an accessibility audit under way can't add new problems while it works through the old ones. RBLibrary runs the same check on its own shared pieces (`tests/axe.test.mjs`).

## npm run app and npm run app:install

```jsonc
"app": "node node_modules/rblibrary/app/build-app.mjs",
"app:install": "node node_modules/rblibrary/app/build-app.mjs --install"
```

`npm run app` builds the Windows installer, and `npm run app:install` builds it and installs it in passive mode (one UAC prompt, a progress bar, the app started again afterwards). A copy of the app running from `target/` is set aside rather than blocking the build. The dev build is `npm run tauri dev`, run in a terminal of its own.
