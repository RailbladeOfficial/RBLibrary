# The sidebar, Home and getting around

The sidebar down the left of every app, the tool cards on its Home page, the window that customizes both, and everything about moving between views: back and forward, where each view's scroll was, where the app opens, and the F11 view modes. Moved from Swiss RB Knife in plan step 4.11. Game Stats uses it for its games.

An app hands RBLibrary one list of its tools and the groups they fall under. RBLibrary draws the sidebar and Home from it and keeps them in step with what the user has made of them. The app still lays out its own views and shows the one asked for, because every app arranges its views its own way.

The lock screen is not here: it stays in Swiss RB Knife until another app wants one.

## The tool list (`src/tool-list.ts`)

```ts
import type { ToolDef, ToolGroup } from "rblibrary";

const TOOLS: ToolDef[] = [
  { key: "productivity/kanban", label: "Kanban", icon: KANBAN_SVG, description: "Boards, columns and task cards…" },
  { key: "calculators/rng", label: "RNGesus", icon: DICE_SVG, title: "RNGesus (random number generator)" },
];
const GROUPS: ToolGroup[] = [
  { id: "productivity", label: "Productivity" },
  { id: "calculators", label: "Calculators" },
];
```

- **The list's order is "Classic" order**: the default for a new install, the Classic sort, and where a tool added in an update lands.
- **A key is `"<group>/<tool>"`** and is stored in settings, so renaming one needs a rename map (below). The group half is the tool's group.
- `icon` is SVG markup, used on the sidebar, Home and in Customize. `description` is the line on its Home card. `title` is the sidebar tooltip, where it should say more than the name.

What the user has made of it is a `SidebarItemState[]` (`{ key, pinned, lastUsedAt?, useCount? }`, `pinned` meaning shown), a sort mode (`classic`, `az`, `za`, `recent`, `used`, or `custom` after a drag) and whether grouping is on. The app stores those three; Swiss RB Knife keeps them as `sidebarItems`, `sidebarSort` and `toolCategories`.

- `freshSidebarItems(tools)`: every tool shown, in Classic order. A new array each call.
- `normalizeSidebarItems(tools, raw, rename?)`: brings a stored list up to date. Malformed, unknown and repeated entries go; `rename` maps an old key to its new one first, so a tool that moved group keeps its settings; a tool added since is slotted in after its nearest Classic neighbor that is shown, not at the end.
- `normalizeSidebarSort(raw)`: a stored mode, or Classic.

## The sidebar: `createSidebar(options)`

```ts
import { createSidebar } from "rblibrary";
import "rblibrary/sidebar.css"; // or @import them in the app's stylesheets
import "rblibrary/home.css";

const sidebar = createSidebar({
  root: document.getElementById("sidebar")!,       // an empty <nav>
  homeGrid: document.querySelector(".tool-card-grid"),
  tools: TOOLS,
  groups: GROUPS,
  load: () => ({ items: settings.sidebarItems, sort: settings.sidebarSort, grouped: settings.toolCategories }),
  save: (s) => { /* store the three, then save */ },
  onOpen: (key) => views.openTool(key),
  onHome: () => views.openSection("home"),
  bottom: [
    { id: "aboutBtn", label: "About", icon: ABOUT_SVG, onClick: () => about.open() },
    { id: "settingsBtn", label: "App Settings", icon: GEAR_SVG, onClick: () => settings.open() },
  ],
  onCustomize: () => editor.open(),
});
sidebar.apply(); // after the settings have loaded
```

| Option | Default | What it does |
| --- | --- | --- |
| `root` | (required) | The `<nav>` to draw into. Emptied first; given the id `sidebar` if it has none. |
| `tools`, `load`, `save`, `onOpen` | (required) | The list, the stored state, and what opening a tool does. |
| `groups` | none | The headings. Without them there is no grouping. |
| `homeGrid` | none | Home's card grid. Without it, no cards. |
| `onHome` | none | The Home row. Without it, no Home row. |
| `bottom` | none | Rows kept at the bottom, never sorted or hidden. Each keeps its `id`. |
| `onCustomize` | none | Adds Customize Home/Sidebar to the right-click menus. |
| `onChange` | none | Runs after every change, for counts and lists elsewhere. |
| `onHiddenWhileOpen` | none | A tool was hidden while it was open. Swiss RB Knife goes Home. |
| `label` | `"Sidebar"` | The landmark's name. |
| `text` | Swiss RB Knife's words | The menu rows and toasts, for an app that names things differently. |

What it draws: `ul#navList` (the toggle `#sidebarToggle`, Home, a `li.nav-item` per tool with `data-section` and `data-tool`, and the headings) and `ul#navBottom`, then a `div.tool-card` per tool in the grid. The ids and classes are Swiss RB Knife's, because the themes style them. Each row and card is drawn once and then moved and hidden, so a class a tool puts on its own row (Countdown's running dot) is never lost. A tool can find its row and card with `rowFor(key)` and `cardFor(key)`.

The sidebar gives each row and card the right-click menu Open, Hide from Home & Sidebar, Customize Home/Sidebar… and Sort, and the toggle the Customize and sort rows. Its methods do what the menus and the editor do: `setShown`, `showAll`, `sort`, `setGrouped`, `move`, `setShownOrder`, `recordUse`, `setActive`, `setAttention` (the pulse on a row and every card for the tool, all locked to one clock), `setExpanded`, `isShown`. After any of them it fires `sidebarchange` on `window`, for tools that offer a hand-off to another tool.

**Blades.** The Blades theme gives each tool one of five colors by where it is drawn, so the sidebar stamps `data-blade` (1 to 5) on each row, card and the tool's view (`#<section>-tool-<tool>`), and `data-active-blade` on `<body>` for the open tool, beside `data-active-tool`. The palettes are in Blades' sidebar layer.

## Customize Home/Sidebar: `createSidebarEditor(sidebar, options)`

Builds the window on `<body>`, closed, with Swiss RB Knife's ids (`sidebarEditBackdrop`, `sidebarSortSelect`, `toolCategoriesToggle` and the rest). Sort, Categories (only with groups), the shown list to drag or move by keyboard, the eye on each row, and the Hidden group with Unhide All. With categories on, a tool stays in its own group.

| Option | Default | What it does |
| --- | --- | --- |
| `onBack` | none | Gives the window a Back arrow; runs after it closes. Swiss RB Knife returns to Settings > Preferences. |
| `backTitle` | `"Back"` | The Back arrow's name. |
| `title`, `hint`, `groupsInfo` | Swiss RB Knife's words | The title, the line over the list, and the Categories (i). |

Call its `refresh()` from the sidebar's `onChange`, so a change made from a menu while it is open shows in it. Its Sort and Categories rows use the app's `settings-row` and `settings-select` styles until the Settings screen moves to RBLibrary, and the list uses the edit-list styles in `menus/menus.css`.

## Getting around: `createNavigator(options)`

```ts
import { createNavigator } from "rblibrary";

const views = createNavigator({
  sidebar,
  show: (view) => { /* show "home", a tool key, or a section's own page; hide the rest */ },
  hasSection: (s) => document.getElementById(`section-${s}`) !== null,
  onLeave: (from, to) => { /* a tool that must save on the way out */ },
  onEnter: (key) => { /* a tool that gates entry */ },
  saveState: (state) => { /* store it for next time */ },
  scroller: () => document.getElementById("mainContent"),
});
views.restore(settings.startupTarget, savedState);
```

- `openTool(key)` and `openSection(section)` are what a click does: the view starts at the top. `showSection(section)` is what a Back button does: it keeps its place. Opening a tool marks its row, counts it for Most Recent and Most Used, and saves where the app is.
- `onClicked(key)` runs only after an explicit click, never after back, forward or a restore. `onViewChange(view)` runs after every change.
- **The mouse's back and forward buttons** walk the history (off with `mouseButtons: false`). A tool with sub-pages of its own registers `setSubNavHandler({ back, forward })`; every one registered is asked first, and the first to return true handles the press.
- **Where the app opens**: `restore(target, saved)` takes `"lastView"`, `"lastTool"`, `"lastCategory"`, `"home"`, a tool as `"<section>:<tool>"`, or a section. A hidden tool is never opened at launch: Home instead. `saved` is the `NavState` that `saveState` stored (Swiss RB Knife's shell-state.json shape). `startupToolChoices(sidebar)` gives a choice per tool for a select, saying which are hidden.
- A view's key, `activeViewKey`, is `"<section>/<tool>"`, or `"<section>/"` for Home and a section's page.

## View modes (F11): `setupViewModes(options)`

F11 steps Standard → Spacious (full screen, no title bar or sidebar) → Fullscreen (no tool header bar either) → Standard. It is never saved: Spacious hides the only close button, so every run starts in Standard. The look is `body.immersive` and `body.immersive-headers` in `sidebar.css`.

| Option | Default | What it does |
| --- | --- | --- |
| `setFullscreen` | none | Puts the window in or out of full screen: `(on) => getCurrentWindow().setFullscreen(on)`. A refusal is not an error. |
| `onChange` | none | Runs after every change, for buttons that show the mode. |
| `f11` | `true` | Listens for F11. |

It returns `get()`, `set(mode)`, `cycle()` and `isImmersive()`.

## Styles and themes

- `sidebar.css` (link it where the app's base stylesheet starts): the app body's layout (`#appBody`), the view modes, the sidebar, its headings and its pulse. Its sizes are variables with Swiss RB Knife's values as defaults: `--sidebar-collapsed-width` (52px), `--sidebar-expanded-width` (240px) and `--sidebar-transition`.
- `home.css`: the cards, their headings and their pulse. The grid itself (`.tool-card-grid`) is the app's.
- A theme that draws the sidebar or cards its own way has a sidebar layer in `sidebar/themes/`, served after the sound layer and before the app's (`rblibraryThemes({ sidebar: false })` leaves them out). Only Blades has one so far. The other themes' sidebar touches are still in Swiss RB Knife's layers, because most of them share their rules with panels and tabs; they move when an app needs them.
- Accessibility: see [accessibility.md](accessibility.md).
