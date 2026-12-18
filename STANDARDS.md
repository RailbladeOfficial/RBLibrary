# Railblade app standards

The house rules every Railblade app follows, so the apps look, read and behave alike. This file is the start of them. Most of the detail still lives in Swiss RB Knife's working notes, and moves here piece by piece as the shared code does. The shared checks that enforce these rules come later.

## Writing

- **US English** everywhere: in the app, the docs and the code comments.
- **No em dashes** in anything a user reads. Use a comma, a colon, parentheses or a new sentence.
- On-screen text says what a thing does, not why it was designed that way.

## Windows and notices

- A modal opened from another modal has a Back arrow; one opened from the app has a close and no Back. Back returns the parent as it was left.
- Escape is one press, one thing: from a field it leaves the field, and the next press closes the window.
- Toasts are success or error, nothing else, and every write says how it went. A toast states what is now true, not what to do next.
- Never a native browser dialog; confirms are modals.

The full rules are in [docs/overlays.md](docs/overlays.md).

## Same commands in every app

Where the stack allows it, every app has the same commands:

- a dev build, run from its own terminal
- `npm test`, which runs every test
- `npm run app`, which builds the installer
- `npm run app:install`, which builds the installer and installs it

An app on another stack keeps the same behaviors under that stack's names.

## Tests

- Every feature has tests, and every bug fix has a test that would have caught it.
- Tests run the way the app is really used, not just the one happy-path step.
- Passing tests are counted, not listed. Failures, skipped tests and crashes always show in full.
- Tests clean up after themselves: every process they start is stopped, and every file or folder they create is deleted, even when a test fails. Anything a test starts or creates also gets a test that checks it's gone afterward.

## Project docs

Every app has a README, SECURITY, CONTRIBUTING, LICENSE (and LICENSING where the license needs explaining), ATTRIBUTION and a CHANGELOG. Its code is thoroughly commented: what each piece is for, and anything a reader couldn't work out from the code alone.

## Building on RBLibrary

- An app pins RBLibrary by version tag, the same tag in its npm and Cargo dependencies (see the [README](README.md)).
- An app changes shared behavior only through RBLibrary's options and CSS variables, never by editing a copy (see [docs/options-and-overrides.md](docs/options-and-overrides.md)).
- An app's release names an RBLibrary version that's already on GitHub, so a fresh clone of the app builds.

## Private notes

Each project keeps its private working notes in a `dev/` folder that's never committed.
