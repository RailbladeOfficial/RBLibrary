# Themes

RBLibrary holds every theme's colors: one sheet per theme in `themes/`, plus `base-theme.css`, the palette Random and Custom themes are painted over. Each sheet is one `:root` block declaring the variables in `THEME_VARIABLES` (`src/themes.ts`), and nothing else.

How a theme draws the shared controls (buttons, fields, scrollbars) is in its control layer, `controls/themes/<id>.css`; see [controls.md](controls.md). How it draws modals, toasts and the (i) is in its overlay layer, `overlays/themes/<id>.css`; see [overlays.md](overlays.md). Styling for an app's own elements and tools stays in the app, in its **layer** for each theme.

## Serving themes in an app

Add the plugin to the app's `vite.config.ts`:

```ts
import { rblibraryThemes } from "rblibrary/vite";

export default defineConfig({
  plugins: [rblibraryThemes({ appThemesDir: path.join(ROOT_DIR, "app-themes") })],
});
```

The app then loads a theme from `/themes/<id>.css`, in dev and in a build, the same way it would load a file from its `public/` folder. Swapping one `<link>` changes the theme. A query string such as `?v=<build id>` is ignored, so the app can use one to keep the browser's cache from serving an old theme after an update.

## An app's layer for a theme

`app-themes/<id>.css` is served right after RBLibrary's parts for that theme (its colors, then its control layer and overlay layer if it has them), as part of the same stylesheet. Because it comes last, anything it declares wins:

- **Styling the app's own elements** for that theme: its tools, panels, its own kinds of button.
- **Adding variables of its own**, for example Swiss RB Knife's `--gs-*` variables for Game Stats.
- **Changing one of the theme's colors** for this app only, by declaring the variable again. Do this sparingly: the point of the shared palette is that a theme looks the same in every app.

An app doesn't need a layer for every theme; one without a layer gets RBLibrary's parts alone. A file in `app-themes/` whose name RBLibrary doesn't have is a theme of the app's own, and must declare every variable in `THEME_VARIABLES` itself.

## Adding or changing a theme

1. Change or add the sheet in `themes/`. A new theme declares every variable in `THEME_VARIABLES`, in the same order as `base-theme.css`.
2. Run `npm test`. The checks catch a missing or extra variable and drift in the Midnight family's shared palette.
3. Release RBLibrary, then move each app to the new tag. Each app lists the theme in its own picker.

## Choosing themes in an app

From v0.11.0, RBLibrary also does what choosing a theme involves: the Choose Theme window, Random, Cycle, Holiday Overrides, custom themes and their editor, and the theme animations. Moved from Swiss RB Knife in plan step 4.10. The app keeps its settings file and says how to save it; RBLibrary reads and writes the theme keys in it.

### The settings

The theme settings are the keys in `ThemeSettings` (`src/theme-settings.ts`), with defaults in `DEFAULT_THEME_SETTINGS`. They keep Swiss RB Knife's names, so no settings file needs migrating. Run what the app loads through `normalizeThemeSettings(raw)`: it fills in a missing key, replaces a value of the wrong kind with the default, and keeps a Day/Night window valid.

### Starting up: `setupThemes(options)`, then `startThemes()`

```ts
import { setupThemes, startThemes, normalizeThemeSettings } from "rblibrary";

setupThemes({
  settings: () => settings,
  save: () => saveSettings(),
  link: document.getElementById("themeLink") as HTMLLinkElement,
  themeUrl: (id) => `/themes/${id}.css?v=${__BUILD_ID__}`,
  loadCustomThemes: () => invoke("load_custom_themes"),
  saveCustomThemes: (json) => invoke("save_custom_themes", { data: json }),
  warn: devWarn,
});

// once the settings have loaded
Object.assign(settings, normalizeThemeSettings(loaded));
await startThemes();
```

Call `setupThemes()` once, before anything else here; a second call throws. `startThemes()` loads the custom themes and paints the chosen theme. A chosen theme that names nothing is reset to the default and saved.

| Option | Default | What it does |
| --- | --- | --- |
| `settings` | required | Returns the app's settings object. Read every time and changed in place, never copied. |
| `save` | required | Saves the app's settings after a theme setting changes. |
| `link` | required | The `<link>` the theme sheet loads through. |
| `themeUrl` | `/themes/<id>.css` | A theme sheet's address. Add a build stamp so an update never shows a cached sheet. |
| `loadCustomThemes` | none | Reads the saved custom themes: a JSON string or the parsed list. Without it there are none. |
| `saveCustomThemes` | none | Writes them. Throwing says the save failed, and the editor tells the person. |
| `customThemeTargets` | Swiss RB Knife's | Which of the app's elements a custom theme's glows and gradients paint (below). |
| `effectLayers` | `{ normal: 5000, elevated: 10002 }` | Where the animation canvas stacks (below). |
| `notInteractions` | `DEFAULT_NOT_INTERACTIONS` | Controls that close or go back, which don't count as using the app for Regenerative Random and Cycle's interaction triggers. |
| `persistentPaletteKey` | `"shell-persistent-random-palette"` | The localStorage key a Persistent Random palette is kept under. |
| `warn` | nothing | Told when a stored theme can't be found. |

After that, anything that changes a theme setting itself calls `applyTheme(settings.theme)`, or `chooseTheme(id)` to choose and save in one go. `onThemeChange(fn)` runs `fn` after every change of colors and returns a function that stops it. A `themechange` event also fires on `window`, for anything that reads the theme variables while drawing, such as a chart on a canvas.

### Choose Theme: `createThemePicker(options)`

```ts
import { createThemePicker } from "rblibrary";
import "rblibrary/themes-ui.css"; // after controls.css and overlays.css

const picker = createThemePicker({
  onBack: () => openSettings("display"),
  hour12: () => settings.timeFormat === "12h",
});
chooseThemeButton.addEventListener("click", () => picker.open());
```

The window is built in code, with the ids Swiss RB Knife's markup had, so an app's styles and theme layers that name them still apply. The app's markup has none of it. Calling `createThemePicker()` again returns the same window. It needs `installInfoBubbles()` for its (i) buttons, and uses the app's `.settings-row` and `.settings-select` styles until the Settings screen moves to RBLibrary.

| Option | Default | What it does |
| --- | --- | --- |
| `onBack` | none | Shows a Back arrow that closes the window and runs this. No arrow without it. |
| `backTitle` | `"Back"` | The Back arrow's name. |
| `hour12` | 24-hour | Whether times are written 12-hour. Read each time. |

`picker.open(tab)` opens on the tab holding the theme in use, or on the one named. The editor, `picker.editor`, opens from the Custom tab.

For a keyboard and a screen reader: each theme tile is a real button, named with the theme and pressed when it's in use. A custom tile's Edit and Delete are buttons of their own. Random and Cycle's controls are made inert while they're grayed out, so Tab skips them.

### Custom themes: `customThemeTargets`

A custom theme can add a header gradient, a page gradient and glows on windows, panels and buttons. The headers and panels are the app's own, so the app names them, each as a CSS selector list:

| Target | Swiss RB Knife's (the default) |
| --- | --- |
| `header` | `.tool-view-header, .section-header` |
| `body` | `body` |
| `modal` | `body.solid-modals .modal, body:not(.solid-modals) .modal` |
| `panel` | `.panel` |
| `button` | `button` |

Name only the ones that differ; the rest keep the default. Applying a custom theme clears any theme variable it doesn't set, so an older custom theme never shows a Random palette's colors underneath.

Known gap: with Custom chosen, the app starts on the first saved custom theme, because which one was in use isn't saved yet.

### Theme animations

Snow, lightning, leaves, hearts, fireworks and swirl draw on one canvas over the page. It's hidden from screen readers and lets every click through. `effectLayers.normal` is where it stacks normally; Swiss RB Knife's 5000 is under its toasts and lock screen. `setThemeEffectsElevated(true)` raises it to `effectLayers.elevated`, over a full-window view of the app's own, and `false` puts it back. Swiss RB Knife raises it over the TTS Repeater's Display View. The choice sticks across theme changes.

Preferences has a master switch and a switch per animated theme. No theme animates while the system is set to reduce motion, and Preferences says why. While the theme on screen isn't animating, `<body>` has the class `theme-animations-off`, so a theme that animates in CSS gates its keyframes on `body:not(.theme-animations-off)`.
