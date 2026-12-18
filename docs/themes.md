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
