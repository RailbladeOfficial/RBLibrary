# Railblade app standards

The house rules every Railblade app follows, so the apps look, read and behave alike. This file is the start of them. Most of the detail still lives in Swiss RB Knife's working notes, and moves here piece by piece as the shared code does. The checks that enforce them, and how an app sets them up, are in [docs/testing.md](docs/testing.md).

## Writing

- **US English** everywhere: in the app, the docs and the code comments.
- **No em dashes** in anything a user reads. Use a comma, a colon, parentheses or a new sentence.
- On-screen text says what a thing does, not why it was designed that way.

**Checked by** the house checks in every app's `npm test`: British spellings, em dashes, and files that aren't clean UTF-8.

## Windows and notices

- A modal opened from another modal has a Back arrow; one opened from the app has a close and no Back. Back returns the parent as it was left.
- Escape is one press, one thing: from a field it leaves the field, and the next press closes the window.
- Toasts are success or error, nothing else, and every write says how it went. A toast states what is now true, not what to do next.
- Never a native browser dialog; confirms are modals.

The full rules are in [docs/overlays.md](docs/overlays.md).

## Accessibility

Every app is fully usable with a screen reader (NVDA on Windows), a keyboard alone, magnification and high contrast, from its first release. Something inherently visual (a whiteboard, a chart) gets an equivalent way in, such as a list, a table or keyboard commands, not a pretend one. Every shared piece in RBLibrary meets these rules, so an app built from it starts out accessible; what an app adds is its own to keep that way.

**Structure and names**
- Real elements for real jobs: a `<button>` for an action, a label for every field, headings in order. Never a clickable `<div>`.
- Every control has a name a screen reader can say: visible text, a `<label>` or an `aria-label`. An icon-only button has an `aria-label`; a `title` alone isn't enough. Decorative icons are `aria-hidden="true"`.
- A control that opens something says so (`aria-expanded`, `aria-haspopup`), and a control with a state announces it (`aria-pressed`, `aria-checked`).

**Windows, notices and focus**
- A modal is a dialog: `role="dialog"`, `aria-modal="true"`, named by its title. RBLibrary's Modal sets all three; the title is the header's `.modal-title` (or the first header item that isn't a button).
- Opening a modal moves focus into it: to its `[autofocus]` element if it has one, else to the window itself, so its name is read. Tab and Shift+Tab stay inside the top modal. Closing it puts focus back where it came from; a modal returned to by Back gets back the control that was focused when it was left.
- Toasts are announced: success politely, errors assertively. A toast fired while the app is out of sight is announced when the user comes back, the same moment its countdown starts.
- An (i) button is named ("More info" unless it's given a better one), says whether its bubble is open (`aria-expanded`), and its bubble's text is read when it opens.
- A menu is `role="menu"` with `role="menuitem"` rows, and can be used with the keyboard alone: opened from the keyboard it takes focus, the arrow keys move round it, Escape closes it, and focus goes back where it was. A grayed-out row stays in the list and is read as unavailable.
- Anything reordered by dragging can also be reordered from the keyboard, and the move is read out.
- Focus is always visible, as an `outline` at least 3:1 against what it sits on, in every theme. Never only a `box-shadow`.
- Escape is one press, one thing (see Windows and notices above), and focus is never left on something that has vanished.

**Color and motion**
- Text is at least 4.5:1 against its background, and control edges and the focus ring at least 3:1, in the high-contrast themes (planned, RBLibrary card #20), which are where a low-vision user is pointed. The existing themes are kept as designed (Railblade, 2026-12-17): many fall short on muted text and control edges, and they're decoration, not the accessible route.
- Every focus ring is a real `outline`, in every theme, styled to suit the theme but always there.
- Nothing is shown by color alone.
- `prefers-reduced-motion: reduce` cuts animations and transitions.

**Checked by** RBLibrary's tests for every shared piece, the automated check (axe-core) on every app's screens and RBLibrary's shared pieces, and by a pass with NVDA on anything whose structure or focus behavior changes, before release. The full rules for the shared pieces are in [docs/accessibility.md](docs/accessibility.md).

## Same commands in every app

Where the stack allows it, every app has the same commands:

- `npm run tauri dev`, the dev build, run in a terminal of its own
- `npm test`, which runs every test (RBLibrary's `testing/run-tests.mjs`)
- `npm run app`, which builds the installer (RBLibrary's `app/build-app.mjs`)
- `npm run app:install`, which builds the installer and installs it

An app on another stack keeps the same behaviors under that stack's names.

## Tests

- Every feature has tests, and every bug fix has a test that would have caught it.
- Tests run the way the app is really used, not just the one happy-path step.
- `npm test` runs every test the project has: `cargo test` too, wherever there is Rust.
- Passing tests are counted, not listed. Failures, skipped tests and crashes always show in full.
- Tests clean up after themselves: every process they start is stopped, and every file or folder they create is deleted, even when a test fails. Anything a test starts or creates also gets a test that checks it's gone afterward. `npm test` fails the run on anything left in Temp or left running.
- A commit is refused while a test fails (the `.githooks/pre-commit` hook).

How it all works is in [docs/testing.md](docs/testing.md).

## Project docs

Every app has a README, SECURITY, CONTRIBUTING, LICENSE (and LICENSING where the license needs explaining), ATTRIBUTION and a CHANGELOG, and the house checks fail if one is missing or empty. Its code is thoroughly commented: what each piece is for, and anything a reader couldn't work out from the code alone.

## Building on RBLibrary

- Stylesheets take their colors from the theme variables, never a color written in (see-through black or white for a shadow or backdrop is the one exception). A new variable goes in every theme. The house checks enforce it.
- An app pins RBLibrary by version tag, the same tag in its npm and Cargo dependencies (see the [README](README.md)).
- An app changes shared behavior only through RBLibrary's options and CSS variables, never by editing a copy (see [docs/options-and-overrides.md](docs/options-and-overrides.md)).
- An app's release names an RBLibrary version that's already on GitHub, so a fresh clone of the app builds.
- An app's Windows installer is built from RBLibrary's template, with the app's colors and art in its own small files, and its Tauri CLI is pinned to the version that template is written for (see [docs/installer.md](docs/installer.md)).

## Private notes

Each project keeps its private working notes in a `dev/` folder that's never committed.
