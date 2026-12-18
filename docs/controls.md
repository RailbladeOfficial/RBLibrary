# Base controls

The look every app's plain controls share, so a button in one app is a button in all of them: buttons, the danger button, fields (`input`, `select`, `textarea`), round checkboxes, switches, toggle buttons and scrollbars. Every color comes from the theme's variables, so the controls follow whichever theme is on.

## Using them in an app

Import the sheet at the top of the app's main stylesheet, before any rule of the app's own:

```css
@import "rblibrary/controls.css";
```

It has to come first. The app's own rules then win over it wherever they have the same weight, which is how an app restyles a control for one place (a smaller button in a toolbar, say) without fighting RBLibrary.

What each control needs in the markup:

| Control | Markup |
| --- | --- |
| Button | `<button>` |
| Danger button | `<button class="danger-btn">` |
| Field | `<input>`, `<select>`, `<textarea>` |
| Checkbox, drawn as a circle | `<input type="checkbox">` |
| Switch | `<label class="toggle-switch"><input type="checkbox"><span class="toggle-slider"></span></label>` |
| Switch with its text | wrap the switch and the text in `<span class="toggle-with-label">` |
| Toggle button | `<button class="toggle-btn">`, plus `active` while it's on |

Number fields have no spinner arrows, on purpose.

## Each theme's version of the controls

Most themes draw the controls from their colors alone. A theme that draws them its own way (Nostalgia's bevels and 90s scrollbar, Blades' silver pills, a glow in Neon) has a **control layer**, `controls/themes/<id>.css`. The theme plugin serves it inside `/themes/<id>.css`, after the theme's colors and before the app's own layer for it (see [themes.md](themes.md)), so the order is always:

1. the theme's colors
2. the theme's control layer, if it has one
3. the theme's overlay layer, if it has one (modals, toasts; see [overlays.md](overlays.md))
4. the app's layer for the theme, if it has one

A control layer styles only the shared controls; the tests fail on any other selector. Styling for an app's own elements under a theme stays in the app's layer.

An app that doesn't use `controls.css` passes `controls: false` to the plugin, and the control layers are left out:

```ts
rblibraryThemes({ appThemesDir, controls: false });
```

## Hover timing

`--hover-transition` (0.5s ease) is how long every hover and state change takes. Components reference it rather than picking their own duration. A theme may set it to `0s` in its control layer when instant changes are part of its look (Nostalgia and Blades do); nothing else should change it.

## Scrollbars

Every scrollbar is hidden by default, and scrolling still works. An app shows them per **area** by calling `setScrollbars()` with the areas the user turned on:

```ts
import { setScrollbars } from "rblibrary";

setScrollbars(["app", "text"]); // the main window and text boxes; modals and menus stay hidden
```

RBLibrary's areas are `app`, `modals`, `menus` and `text` (`SCROLLBAR_AREAS`). The area a scrollbar belongs to is the innermost one around it, so a text box in a modal follows the text area.

An app adds an area of its own in its stylesheet and passes the longer list:

```css
body { --sb-columns: none; }
body.scrollbars-columns { --sb-columns: auto; }
.board-columns { --sb: var(--sb-columns); }
```

```ts
setScrollbars(stored, [...SCROLLBAR_AREAS, "columns"]);
```

Where the user's choice is stored, and the screen that changes it, are still the app's.

## Changing a control

1. Change `controls/controls.css`, or a theme's control layer.
2. Run `npm test`.
3. Release RBLibrary, then move each app to the new tag and check it still looks right under each theme.
