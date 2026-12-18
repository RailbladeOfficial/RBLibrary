# Overlays: modals, toasts and the (i)

Everything that floats over an app: modal windows (with their tabs and confirm rows), the toasts at the top of the window, and the two things an (i) button opens, a short bubble or a longer info window. RBLibrary owns how they look and behave; the app writes only what goes inside them.

## Using them in an app

Link the stylesheet **after** the app's main stylesheet, as its own sheet:

```css
/* src/modal/modal.css in Swiss RB Knife, linked right after shell.css */
@import "rblibrary/overlays.css";
```

After, not before: an app's own rules for what sits inside a modal are written knowing the modal rules come after them. (The base controls are the other way round: `controls.css` goes first. See [controls.md](controls.md).)

Then, at startup:

```ts
import { installInfoBubbles, installInfoModals, setupToasts, addModalCloseHook } from "rblibrary";

installInfoBubbles();
installInfoModals();
setupToasts({ playCue: (kind) => playSound(kind), onUnseen: () => flashTaskbar() });
addModalCloseHook(closeMyPopups); // anything the app floats on <body> over a window
```

The page needs `<div id="modalOverlay"></div>` and `<div id="toastContainer"></div>`, and the info window's frame (`#infoModalBackdrop`). Each one is built on first use if the markup doesn't have it.

## Modals

```html
<div id="exampleBackdrop" class="modal-backdrop" style="display: none;">
  <div class="modal">
    <div class="modal-header">
      <button class="nav-back-btn modal-header-left">...</button>   <!-- only when opened from another modal -->
      <span>Title</span>
      <button class="modal-close-btn modal-header-right" data-modal-close>...</button>
    </div>
    <div class="modal-body">...</div>
  </div>
</div>
```

```ts
import { Modal, ModalTabs } from "rblibrary";

const modal = new Modal(document.getElementById("exampleBackdrop")!, { onOpen: render });
modal.open();
modal.close({ handoff: true }); // stepping aside for a child that will hand back
```

Options: `closeOnBackdrop` (default false), `closeOnEsc` (default true), `onEscape` (return true to take the press yourself, e.g. to go back), `onOpen`, `onClosed`, `replaceModal`, and `tabs` (a `ModalTabs`). `setGlobalModalOpenHook()` runs before every open; `addModalCloseHook()` on every close.

Tabs: `.modal-tabs` holding `.modal-tab` buttons (each with its tab id in a data attribute), and one `.modal-tab-pane` per tab, driven by `new ModalTabs({ scope, key, panes })`.

Panels are frosted by default and solid when `body` has the class `solid-modals`; an app sets that from its own setting.

### The rules every modal follows

- **A modal opened from another modal has a Back arrow** that returns to the parent. A modal opened straight from the app has a close (X) and no Back.
- **Back returns the parent as it was left**, scroll position included. The Modal does this: close the parent with `{ handoff: true }`, or use `replaceModal`.
- **Every Back names the tab it returns to.** A modal forgets its tab on every close, so a Back arrow selects the tab it wants (`tabs.select()`) before reopening.
- **A modal reached by a handoff is handed what it needs** (an id, say), and never reads state its parent clears when it closes.
- **Escape is one press, one thing.** From a field you're typing in, it leaves the field and the modal stays; the next press closes the modal. A field with its own Escape handler still works, because the Modal reads the field off the event, not off `document.activeElement`.
- **Nesting is a chain, not a tree.** If a third level is needed, question the flow first.
- Destructive actions confirm first, in a modal (`.exit-modal-body`, `.exit-modal-actions`), never with `window.confirm` or any other native dialog: those block the app.

## Toasts

```ts
import { flash } from "rblibrary";

flash("Board archived.");                                     // success, 5 seconds
flash(`Couldn't save that file: ${String(err)}`, "error", 8000);
flash("Time's up", "success", 5000, true);                    // silent: the caller plays its own sound
```

Up to four at once; a fifth pushes out the oldest. Hovering pauses one, clicking puts it away. One that fires while the app is in the background waits, unstarted, until the user comes back, then stays at least seven seconds; the app's `onUnseen` runs meanwhile to draw them back.

### Toast wording

- **Exactly two kinds: success and error.** If it's neither, it probably shouldn't be a toast.
- Every action that writes, deletes, imports, exports or restores says how it went. Silence after a write isn't acceptable.
- An error toast says what failed, not just that something did.
- **A toast is the alert and stops there.** Cut a sentence that tells the reader what to DO; keep one that tells them what is now TRUE. "Nothing has been written over it" stays; "Close the app, then repair or move that file" goes, and so does anything explaining how a feature works or where to look next.
- A reason an error names is part of the alert and stays. Where the reason was advice, say it as a fact: "Couldn't read that duration: it is not 25m, 1:30:00, or a plain number of minutes."
- Confirms and empty states aren't held to this: a confirm exists to help someone decide, and an empty state's job is to say how to fill it.
- Startup notices queue one at a time rather than stacking.

## The (i) button

Every (i) is the same button, `class="info-trigger-btn"`, and opens one of two things:

- **A bubble**, for a sentence or two: `data-tooltip="..."` in markup, or `infoBubbleButton("...")` in code.
- **The info window**, for anything with headings: `data-info-modal="<template id>"`, plus a `<template id="..." data-title="...">` holding the content.

The bubble closes on a second click, a click anywhere else, Escape, a resize, and whenever the window it was opened over closes. No app styles, builds or wires an (i) of its own.

## Each theme's version

A theme that draws modals, toasts or the (i) its own way (Nostalgia's dialog boxes, a frosted panel's blur) has an **overlay layer**, `overlays/themes/<id>.css`. The theme plugin serves it inside `/themes/<id>.css`, so the order is:

1. the theme's colors
2. its control layer, if it has one
3. its overlay layer, if it has one
4. the app's layer for the theme

An overlay layer styles only the overlay chrome and reads only theme variables; the tests fail on anything else. A rule that needs an app's own variables (Blades' per-tool palette in Swiss RB Knife) stays in the app's layer. An app that doesn't use `overlays.css` passes `overlays: false` to the plugin.

## Changing an overlay

1. Change `src/modal.ts`, `src/toast.ts`, `src/info-*.ts`, `overlays/overlays.css` or a theme's overlay layer.
2. Run `npm test`.
3. Release RBLibrary, then move each app to the new tag and check modals, toasts and an (i) under a few themes.
