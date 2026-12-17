# Options and overrides

Apps build on RBLibrary and add their own features beside it. Sometimes an app needs one shared behavior to work differently, or not at all. This is how that's done, so every piece that moves into RBLibrary follows the same pattern.

## The rule

**An app never edits RBLibrary's code inside itself.** It doesn't patch the copy in `node_modules`, keep a fork, or copy a file across and change it. If an app needs something RBLibrary can't do yet, the switch is added to RBLibrary, with a default that leaves every other app exactly as it was. Then the app moves to the release that has it.

## Looks: CSS variables

RBLibrary's styles take every color, size and font from CSS variables, never fixed values. An app changes how something looks by setting the variable, in its theme or its own stylesheet, not by writing a competing rule for the same selector.

- Shared variable names are the theme variables every theme declares, listed in `THEME_VARIABLES` (`src/themes.ts`). An app adds styling and variables of its own for a theme in its layer for that theme; see [themes.md](themes.md).
- A variable that only one component uses is named after it, for example `--context-menu-width`, and has a default in RBLibrary's own stylesheet.

## Behavior: options with defaults

Each feature is turned on by one setup call that takes an options object. Every option has a default, and the defaults are what Swiss RB Knife does today, so an app passes only what it changes.

```ts
import { setupContextMenus } from "rblibrary";

setupContextMenus();                           // everything as standard
setupContextMenus({ spellingSuggestions: false }); // one thing changed
```

- **Turning a whole feature off:** don't call its setup.
- **Turning part of one off:** an option set to `false`.
- **Changing what something does:** an option that takes a value or a function, for example the text a menu shows or what happens when it's picked.

The Rust half works the same way: a config struct that implements `Default`, so an app writes `Config { only_what_changes, ..Default::default() }`.

## Adding a new option

1. Add the option to RBLibrary with a default that matches today's behavior, so no app changes until it asks to.
2. Add a test showing that the default is unchanged, and that the option does what it says.
3. Release RBLibrary, then move the app to the new tag and pass the option.

## Writing overrides down

Each app's own notes list every option it passes that isn't the default, and why. Then nobody has to wonder whether a difference between two apps is on purpose.
