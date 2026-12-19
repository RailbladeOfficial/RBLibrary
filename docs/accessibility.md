# Accessibility in the shared pieces

What RBLibrary's pieces do for screen readers and the keyboard, and what an app has to do to keep it that way. The rules themselves are in [STANDARDS.md](../STANDARDS.md#accessibility).

## Modals (`src/modal.ts`)

**What the Modal does by itself:**
- Makes the `.modal` panel a dialog: `role="dialog"`, `aria-modal="true"`, and `aria-labelledby` pointing at the title. It never replaces a role or name the markup already gives (a confirm can be `role="alertdialog"`).
- Finds the title as the header's `.modal-title`, or else the first item in `.modal-header` that isn't a button and has text. A title without an id is given one.
- Names icon-only `.modal-close-btn` buttons "Close" and `.nav-back-btn` buttons "Back", or uses their `title` if they have one ("Back to Settings"), and hides their icons from screen readers.
- On open, moves focus into the window: to its `[autofocus]` element if it has a visible one, else to the panel itself (`tabindex="-1"`, so it's read by its name but isn't a Tab stop).
- Keeps Tab and Shift+Tab going round the top window.
- While a window is open, makes everything outside the top one `inert`, so a screen reader in browse mode can't wander into the app behind it (NVDA's own Tab sends no keydown for the trap to catch). Windows underneath are covered, so they're inert too. Toasts, the (i) bubble, anything with `aria-live` and anything marked `data-rb-above-modal` stay live. Only what the Modal made inert is put back on close.
- If focus gets outside the top window anyway, pulls it back to where it last was inside it.
- On close, puts focus back where it came from: the control in the window underneath that opened it, or the control in the app that opened the first window. Anything in a window that has since closed is skipped, so a child dismissed with its X returns focus to whatever opened its parent.
- On a return (a child's Back reopening its parent after `close({ handoff: true })` or `replaceModal`), gives the parent back the control that was focused when it was left, the same way it gives back the scroll position.
- Leaves focus alone if, by the time a window closes, the user has already moved focus somewhere else.

**What the app does:**
- Put a title in every modal's header. Mark it `.modal-title` if it isn't the first non-button item.
- Mark the field a form should start in with `autofocus`. Leave it off where reading the window's name first matters more (a window of settings, an explanation).
- Give any icon-only button of its own an `aria-label`.
- Mark anything it floats on `<body>` over a window, that must stay usable while the window is open (a suggestion list), with `data-rb-above-modal`. Something added while a window is open is left alone anyway; the mark is for things made once and kept.

## Toasts (`src/toast.ts`)

- Every toast is read out through one of two hidden live regions, made by `setupToasts()` at startup (call it early: a region only speaks for changes made after it's on the page). A success is polite, read after whatever is being read now; an error is assertive, read straight away.
- The region is emptied and refilled each time, so the same message twice in a row is read twice.
- A toast fired while the app is out of sight is read when the user comes back, along with its countdown starting.
- The toast on screen is not itself a live region, so nothing is read twice.

## The (i) (`src/info-tooltip.ts`, `src/info-modal.ts`)

- Every `.info-trigger-btn` is named "More info", or by its `aria-label` or `title` if it has one. Better: give it a name that says what it explains (`aria-label="About Copy Speed"`, or `infoBubbleButton(text, { label: "About Copy Speed" })`).
- A bubble (i) has `aria-expanded` and `aria-controls`; the bubble is a polite live region, so its text is read the moment it opens, and emptied once it has faded out so nobody browsing finds stale text.
- A window (i) has `aria-haspopup="dialog"`; the info window is a Modal, so it gets everything above.
- Buttons in the markup are named when the installers run, and buttons added later are named as they arrive (one MutationObserver on the body).

## Base controls (`controls/controls.css`, `controls/themes/`)

- Every focus ring is a real `outline`, never only a `box-shadow`, because Windows' high contrast modes drop shadows. A theme may style its ring (Neon's is cyan, Blades' white), but may not remove it: a theme that sets `outline: none` on `input:focus` gives `input:focus-visible` an outline of its own. Tested.
- The checkbox's ring is an outline in `--color-accent`, with the theme's glow kept around it.
- A switch's input is invisible, so its keyboard focus shows as an outline on the `.toggle-slider` it drives.
- A switch has no name of its own: the app names it, by putting its text inside the `<label>` or giving the input an `aria-label`.
- Contrast: the existing themes are kept as designed, and many fall short of 4.5:1 on muted text and 3:1 on control edges. The accessible route will be a set of high-contrast themes (RBLibrary card #20), each tested against those numbers.

## Menus (`src/menu.ts`, `src/global-menu-edit.ts`)

- A menu is `role="menu"` with `role="menuitem"` rows, named by its `label` option and each submenu level by the row that opened it. A submenu row has `aria-haspopup="menu"`. A grayed-out row is `aria-disabled` rather than `disabled`, so a screen reader still reaches it and says it's unavailable. Decorations (chevron, swatch, rules) are hidden.
- A menu opened from the keyboard or by a screen reader takes focus on its first row; one opened by the mouse doesn't (so a text field keeps its selection) until an arrow key is pressed. Up, Down, Home, End, a letter, Right and Left move round it, Escape and Tab close it, and focus goes back where it was, before a row's action runs.
- The row with focus shows it: the hover wash plus a 2px ring inside the row.
- Menus carry `data-rb-above-modal`, so one opened over a window can take focus.
- In Edit Global Right Click Menu Actions, each drag handle is a button that moves its row with Up and Down; each eye is named for its row; moves and show/hide are read out; focus stays on the control used.

**What the app does:** give a menu a `label` where a name helps ("Card actions"), and keep a grayed-out row in rather than leaving it out.

## Sound pickers (`src/sound-pickers.ts`)

- Each tile is chosen with a real button covering it, named for the sound, with `aria-pressed` for the one chosen. The name on the tile is hidden, so it isn't read twice. Each speaker button is named for what it plays.
- A choice is read out: a pack by its toast, a button or modal sound through a polite live region. Focus stays on the chosen tile while the grid is drawn again.
- Each volume slider is named for its cue and reads its level in words (`aria-valuetext`). Reset puts focus back on the slider rather than leaving it on a button that has just been disabled.

## About and the doc windows (`src/about.ts`, `src/changelog.ts`, `src/license-gate.ts`, `src/update-check.ts`)

- Each doc window's scrolling body can take focus (Tab reaches it), so the arrow and Page keys scroll it, and it's a region named after its window. Every header button is named ("Back to About", "Close").
- Each release in What's New is a heading. Its toggle says whether it's open (`aria-expanded`) and which part it opens; a closed release is inert, so its hidden lines aren't read.
- A run of bullets in a doc is one list (`<ul>` with `display: contents`, so the layout is unchanged), so its items are counted.
- The Licensing tabs say which is showing (`aria-pressed`). The screenshot viewer's picture carries the screenshot's description.
- The license agreement's text can take focus to be scrolled, and the window says why Accept and Decline are off, and when they come on. The announcement, Ignore and turn-on windows read their message with their title.

## Choose Theme and the theme editor (`src/theme-picker.ts`, `src/theme-editor.ts`, `src/theme-effects.ts`)

- Each theme tile is chosen with a real button stretched over it, named for the theme, with `aria-pressed` for the one in use. A custom tile's Edit and Delete are buttons of their own, named for their theme, and show when the tile has focus as well as on hover.
- Every switch is named. Random's and Cycle's controls are inert while they're grayed out (inside a `display: contents` wrapper, so the layout is unchanged), so Tab skips them and the hint says why.
- In the editor, each color's swatch and hex field are named for what they color, grouped under their heading. The glow intensity buttons say which is pressed, and the gradient angle says it's in degrees. The variable-name tip on hover is hidden from screen readers: the swatch's own name already says what it colors.
- The theme animations' canvas is hidden from screen readers and lets every click through. No theme animates while the system asks for less motion, and Preferences says why.

## The sidebar, Home's cards and Customize Home/Sidebar (`src/sidebar.ts`, `src/sidebar-edit.ts`)

- The sidebar is a navigation landmark. Every row (the toggle, Home, each tool, the bottom rows) and every Home card has a real button stretched over it, named for the tool, because the themes style every `<button>` and drawing the row as one would change its look. The icon and words under the button are hidden from screen readers, so nothing is read twice; a card's description is its button's description.
- Tab reaches every row and card, and Up and Down also move between the sidebar's rows. The open tool's row has `aria-current="page"`. The toggle says whether the tools' names are showing (`aria-pressed`).
- With categories on, Home's headings are headings to a screen reader; the sidebar's are read as plain items.
- The pulse on a row or card that wants attention stops under reduced motion and holds its lit look.
- In Customize Home/Sidebar, each drag handle is also a button: Up and Down move the tool, the same as a drag, and its new place is said aloud ("Kanban moved to 2 of 12"). Each eye is named for its tool, a show or hide is said, and focus stays on the control that was used though the list is drawn again around it. A sort or categories change is said by its toast, once.

## The Data tab and the snapshot lists (`src/data-tab.ts`, `src/snapshot-list.ts`)

- Every control on the Data tab is a real button with a name ("Export Data", "Open the data folder", "Discard the staged import"), and each (i) is named for what it explains. A button that's working is disabled, `aria-busy`, and says what it's doing ("Exporting…"). Every outcome is a toast, so it's read out.
- When an import is unpacked and waiting, the Waiting to Apply row appears at the end of the tab, away from the Import button, so it's announced. Discarding it puts focus back on Import rather than letting it fall to the page.
- In a snapshot list, each snapshot is a group named for its time ("newest" on the first), and each Restore button is named for what it puts back and from when ("Restore Entries from 9/2/2026, 2:00:00 PM"), so ten Restore buttons aren't ten identical names. A database restore is said aloud when it's done, a failure is an alert, and focus stays in the list when the list is drawn again.

## Hidden text

`.rb-visually-hidden` (in `overlays.css`) hides text from sight but not from screen readers. The live regions use it; an app may too.

## Checking it

`npm test` runs `tests/modal-a11y.test.mjs`, `tests/modal-inert.test.mjs`, `tests/toast-a11y.test.mjs`, `tests/info-a11y.test.mjs`, `tests/controls-a11y.test.mjs`, `tests/menu-a11y.test.mjs`, `tests/global-menu-edit.test.mjs`, `tests/sound-pickers.test.mjs`, `tests/about.test.mjs`, `tests/changelog.test.mjs`, `tests/license-gate.test.mjs`, `tests/update-check.test.mjs`, `tests/data-tab.test.mjs` and `tests/snapshot-list.test.mjs`. Before a release that changes any of this, go over a few windows with NVDA: open one from a button, Tab round it, go to a child and Back, close it, and listen for a success toast and an error toast. For menus: open one with the Menu key, arrow round it, into a submenu and back, and close it with Escape. For About: open What's New, Tab to a release's toggle and open it, then open README and scroll it with the arrow keys.
