# The window

The window around an app: its title bar, the question before it closes, the size it opens at, and the rule that only one copy runs. Moved from Swiss RB Knife in plan step 4.8. Apollo Switchboard's measured-height window is an option here, not a copy of its own.

Railblade apps turn Windows' own title bar off (`"decorations": false` in tauri.conf.json) and draw their own, so it takes the theme like everything else. Nothing here knows about Tauri: the app passes its window (`getCurrentWindow()`), and the Rust half takes plain values.

## Title bar: `setupTitleBar(bar, options)`

Fills an empty element, usually the first in `<body>`, with the app's name, the app's extras, and a close button.

```ts
import { setupTitleBar } from "rblibrary";
import "rblibrary/window.css"; // or @import it in the app's main stylesheet

setupTitleBar(document.getElementById("titleBar")!, {
  title: "Swiss RB Knife",
  extras: [clockElement],          // optional, shown before the close button
  onClose: () => closeConfirm.open(),
});
```

| Option | Default | What it does |
| --- | --- | --- |
| `title` | (required) | The name the bar shows. |
| `onClose` | (required) | What the close button does. Usually the close confirmation's `open()`. |
| `extras` | none | Elements to show between the title and the close button. |
| `closeLabel` | `"Close"` | The close button's name for screen readers, and its tooltip. |

- **It drags the window** through Tauri's `data-tauri-drag-region="deep"`, never a CSS drag region. A CSS drag region is a native caption, and a right-click on one opens Windows' Restore/Move/Size menu, so the app's own right-click menu on the bar never shows. The controls opt out, so the close button doesn't start a drag. The app's capabilities need `core:window:allow-start-dragging` (and `core:window:allow-internal-toggle-maximize` for double-click to maximize).
- **It stays usable while a window is open** (`data-rb-above-modal`), so the close button and the drag still work under a modal.
- **The ids are fixed**: `titleBar` (unless the element has its own), `appTitle`, `windowControls`, `closeBtn`, with classes `title`, `titlebar-btn` and `close-btn`. Themes style the bar by these.
- `window.css` sets `--titlebar-height` (36px). Lay the app's body out below it with the same variable; setting it to `0px` hides the bar's space.
- A theme that draws the bar its own way does it in the app's layer for that theme.

## Close confirmation: `setupCloseConfirm(options)`

Closing the window by the X, Alt+F4 or the taskbar asks first. Call it once at startup; it builds the window (closed, at the end of `<body>`) and starts catching close requests.

```ts
import { setupCloseConfirm } from "rblibrary";
import { getCurrentWindow } from "@tauri-apps/api/window";

const closeConfirm = setupCloseConfirm({
  window: getCurrentWindow(),
  appName: "Swiss RB Knife",
  message: "Put your Swiss RB Knife back in the drawer?",
  closeWithoutAsking: () => lockScreenIsUp(),
});

closeConfirm.flushOnQuit("kanban", () => saveKanbanNow());
```

| Option | Default | What it does |
| --- | --- | --- |
| `window` | (required) | Something with `onCloseRequested` and `close`. `getCurrentWindow()` has both. |
| `appName` | (required) | Used in the default question. |
| `title` | `"Close App"` | The window's title. |
| `message` | `"Close <appName>?"` | The question. |
| `confirmLabel` | `"Yup, we're done here."` | The button that quits. |
| `cancelLabel` | `"Whoa! I didn't mean to click that!"` | The button that backs out. |
| `closeWithoutAsking` | never | Return true to close without the question, when there is nothing to lose. Checked on each request. |
| `flushDeadlineMs` | 2000 | How long quitting waits for queued saves. |
| `log` | `console.error` | Where a failed flush is logged. |

It returns `open()`, `cancel()`, `quit()`, `flushOnQuit(name, flush)`, `isOpen` and the `modal`.

- **It is answered from the keyboard.** Focus lands on the quit button, so Enter or Space quits. Tab and Shift+Tab move between the two buttons and nowhere else. Backing out gives focus back to where it was, so a half-typed field carries on.
- **Queued saves are written before the window goes.** Anything that waits a moment before saving registers with `flushOnQuit`. On the way out, every flush runs at once; one that throws is logged and ignored; one that hangs is left behind at the deadline. A failed write is never a reason to trap someone in the app.
- `quit()` stops listening for close requests before it closes, or the close would be caught and asked again. The listener is also dropped when the page unloads, because Tauri keeps a page's window listeners across a reload, and the stale one breaks closing on the new page.
- The ids are `exitBackdrop`, `exitModal`, `exitMessage`, `exitConfirmBtn` and `exitCancelBtn`. Its layout is `.exit-modal-body` and `.exit-modal-actions` in overlays.css.

## Window size memory: `createWindowSizeMemory(options)`

The window opens the size it was left, maximized or not.

```ts
import { createWindowSizeMemory } from "rblibrary";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogicalSize } from "@tauri-apps/api/dpi";

const windowSize = createWindowSizeMemory({
  window: getCurrentWindow(),
  logicalSize: (w, h) => new LogicalSize(w, h),
  load: () => invoke<string>("load_window_size"),   // rejects when nothing is saved
  save: (data) => invoke("save_window_size", { data }),
  minWidth: 800,
  minHeight: 400,
});

await windowSize.restore(); // while the window is still hidden
windowSize.watch();
```

| Option | Default | What it does |
| --- | --- | --- |
| `window`, `logicalSize` | (required) | The window, and how to make a logical size it takes. |
| `load`, `save` | (required) | Read and write the saved text. `load` rejects when there is none. |
| `minWidth`, `minHeight` | (required) | The floor. Mirror `minWidth` and `minHeight` in tauri.conf.json. |
| `skipSave` | never | Return true while the size shouldn't be saved (an app's own full-screen mode). |
| `debounceMs` | 300 | How long after the last resize the size is saved. |
| `fitHeight` | off | Turns on the measured height; see below. |

- **Logical pixels**, so a size saved at one display scale opens the same at another.
- **Maximized** is saved with the last size before it, and on the way back that size is set first, then the window maximized, so un-maximizing lands right.
- **The floor holds on both ends.** Tauri applies the minimum to a drag but not to a programmatic resize, so a size below it is raised on save and on restore. One launch fixes a bad file.
- **Nothing is saved while minimized or full screen**, since neither is a size anyone chose.
- The back end writes the text with `atomic_write` (see [settings.md](settings.md)). Swiss RB Knife keeps it in `app/window.json`.

### Measured height (`fitHeight`)

For a window that is one screen of controls, like Apollo Switchboard, the smallest useful height is the one where everything fits without scrolling. Pass `fitHeight: () => contentHeight()`, the height the content needs at the window's current width, and:

- `restore()` sets the window to the minimum width, waits for the page to lay out (where text wraps most, so it is the tallest the content needs), and makes that height the floor and the default.
- Saves record the fit they were saved against (`fitHeight` in the file). A saved height equal to it was the app's own fit, not a choice, so the window follows the fit as measured now. A height the user chose is kept.
- `keepFitting(element)` watches the content: the floor follows it both ways, and so does a window that is at its fit. A window the user made taller is only grown, never shrunk.

## One copy at a time (Rust): `rblibrary::single_instance`

Two copies of an app would share one data folder with nothing coordinating them, and whichever saved last would silently overwrite the other. So a second launch brings the running window to the front and quits.

```rust
use rblibrary::single_instance::{self, InstanceConfig};

pub fn run() {
    let config = InstanceConfig {
        window_title: Some("Swiss RB Knife".into()),
        restart_env: Some("SRBK_RESTARTING_FOR_IMPORT"),
        ..InstanceConfig::new("swiss-rb-knife")
    };
    // First of all, before the builder opens anything.
    if !single_instance::claim(&config) {
        return;
    }
    tauri::Builder::default() /* ... */;
}
```

| Field | Default | What it does |
| --- | --- | --- |
| `app_id` | (required, in `new`) | The claim is `Local\<app_id>.single-instance`. |
| `dev` | a debug build | Adds `.dev` to the claim, so a dev build runs beside the installed app. |
| `window_title` | none | The running window must have this exact title as well as the same exe. Leave it unset for a title that changes (Apollo Switchboard's "Apollo ON"). |
| `restart_env` | none | An app that restarts itself sets this variable before relaunching; the new process waits for the old one's claim instead of quitting. |
| `restart_wait` | 15 seconds | How long it waits. |
| `test_dir_env` | none | A variable naming a test launch's data folder. A test launch gets a claim of its own from it, so it runs beside the real app while launches within one test still compete. |

- The claim is a named mutex. Windows releases it when the process ends, however it ends, so a crash never leaves the app refusing to start.
- It fails open: if the mutex itself misbehaves, the app starts.
- The running window is matched by its process's exe as well as any title, so a File Explorer window open on a folder with the app's name is never taken for it.
- It needs nothing from Tauri. On anything but Windows, `claim` always says yes.
