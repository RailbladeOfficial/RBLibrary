/* =============================================================================
   BUILDING ELEMENTS
   -----------------------------------------------------------------------------
   The one helper the screens RBLibrary builds in code share (the global menu
   editor, the sound pickers).
============================================================================= */

/** Builds an element: tag, class, attributes, then children. */
export function h(
  tag: string,
  props: { id?: string; class?: string; text?: string; attrs?: Record<string, string>; style?: string } = {},
  ...children: HTMLElement[]
): HTMLElement {
  const el = document.createElement(tag);
  if (props.id) el.id = props.id;
  if (props.class) el.className = props.class;
  if (props.text !== undefined) el.textContent = props.text;
  for (const [k, v] of Object.entries(props.attrs ?? {})) el.setAttribute(k, v);
  if (props.style) el.setAttribute("style", props.style);
  children.forEach((c) => el.appendChild(c));
  return el;
}

export const BACK_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>`;
export const CLOSE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>`;
