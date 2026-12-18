/* =============================================================================
   TITLE BAR: the app-drawn bar across the top of the window
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife (plan step 4.8). Railblade apps turn off Windows'
   own title bar (decorations: false in tauri.conf.json) and draw this one, so
   it takes the theme like everything else.

   What it is: the app's name on the left, then whatever the app adds (Swiss
   RB Knife's clock), then the close button. The bar itself drags the window.

   DRAGGED BY TAURI'S data-tauri-drag-region, NOT A CSS DRAG REGION. A CSS drag
   region is a native caption, and a right-click on a caption opens Windows'
   Restore/Move/Size menu instead of reaching the page, so an app's own
   right-click menu on the bar would never show. "deep" makes every child drag
   too, except the controls, which opt out.

   It sits above an open window (data-rb-above-modal, see modal.ts), so the
   close button and the drag still work while a modal is up.

   The close button only calls onClose. What closing means (asking first,
   writing out queued saves) is the close confirmation's job, close-confirm.ts.

   ACCESSIBILITY: the close button is a real button with a name ("Close" by
   default) and its icon hidden from screen readers.
============================================================================= */

import { h, CLOSE_SVG } from "./dom.ts";

export type TitleBarOptions = {
  /** The app's name, as the bar shows it. */
  title: string;
  /** Called by the close button. Usually the close confirmation's open(). */
  onClose: () => void;
  /** Things to show between the title and the close button, in order. */
  extras?: HTMLElement[];
  /** The close button's name for screen readers and its tooltip. */
  closeLabel?: string;
};

export type TitleBar = {
  bar: HTMLElement;
  title: HTMLElement;
  controls: HTMLElement;
  closeButton: HTMLButtonElement;
};

/** Fills `bar` (an empty element, usually the first in <body>) with the title
 *  bar. The ids are the ones Swiss RB Knife's themes already style: titleBar,
 *  appTitle, windowControls and closeBtn. */
export function setupTitleBar(bar: HTMLElement, opts: TitleBarOptions): TitleBar {
  const label = opts.closeLabel ?? "Close";
  if (!bar.id) bar.id = "titleBar";
  bar.setAttribute("data-tauri-drag-region", "deep");
  bar.setAttribute("data-rb-above-modal", "");

  const title = h("span", { id: "appTitle", class: "title", text: opts.title });
  const controls = h("div", { id: "windowControls", attrs: { "data-tauri-drag-region": "false" } });
  for (const extra of opts.extras ?? []) controls.appendChild(extra);

  const closeButton = h("button", {
    id: "closeBtn",
    class: "titlebar-btn close-btn",
    attrs: { type: "button", title: label, "aria-label": label },
  }) as HTMLButtonElement;
  closeButton.innerHTML = CLOSE_SVG.replace("<svg ", '<svg aria-hidden="true" focusable="false" ');
  closeButton.addEventListener("click", () => opts.onClose());
  controls.appendChild(closeButton);

  bar.replaceChildren(title, controls);
  return { bar, title, controls, closeButton };
}
