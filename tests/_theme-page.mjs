/* =============================================================================
   THE PAGE THE THEME TESTS NEED
   -----------------------------------------------------------------------------
   The stand-in page (_fake-dom.mjs) plus what the themes touch and it lacks:
   the root element's style, <head>, local storage, the reduce-motion media
   query, window events, and a canvas whose drawing does nothing. Installed
   once per test file; node --test runs each file in its own process.
   ========================================================================== */

import { installFakeDom, el } from "./_fake-dom.mjs";

export function installThemePage() {
  const page = installFakeDom();
  function styleObject() {
    const props = new Map();
    return {
      props,
      setProperty: (k, v) => props.set(k, String(v)),
      removeProperty: (k) => props.delete(k),
      getPropertyValue: (k) => props.get(k) ?? "",
      colorScheme: "",
    };
  }

  const root = el("html");
  root.style = styleObject();
  document.documentElement = root;
  document.head = el("head");
  const headFind = document.getElementById.bind(document);
  document.getElementById = (id) => headFind(id) ?? document.head.children.find((c) => c.id === id) ?? null;

  window.dispatchEvent = (event) => {
    for (const l of [...(window.listeners[event.type] ?? [])]) l.fn(event);
    return true;
  };
  globalThis.CustomEvent = class CustomEvent {
    constructor(type) {
      this.type = type;
    }
  };
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  let motionListener = null;
  const motion = { matches: false, addEventListener: (_t, fn) => (motionListener = fn) };
  window.matchMedia = () => motion;
  window.clearTimeout = (id) => globalThis.clearTimeout(id);
  window.devicePixelRatio = 1;
  window.removeEventListener = (type, fn) => {
    window.listeners[type] = (window.listeners[type] ?? []).filter((l) => l.fn !== fn);
  };
  document.removeEventListener = (type, fn) => {
    document.listeners[type] = (document.listeners[type] ?? []).filter((l) => l.fn !== fn);
  };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.getComputedStyle = (node) => ({ backgroundColor: node.style?.background === "var(--color-input-bg)" ? inputBg : "" });
  let inputBg = "rgb(17, 24, 39)";

  /** A canvas whose drawing calls do nothing, so an effect can start. */
  const realCreate = document.createElement;
  document.createElement = (tag) => {
    const e = realCreate(tag);
    if (tag === "canvas") {
      e.getContext = () => new Proxy({}, { get: () => () => {} });
      e.remove = () => e.parentElement?.removeChild?.(e) ?? (e.parentElement && (e.parentElement.children = e.parentElement.children.filter((c) => c !== e)));
    }
    if (tag === "style") e.remove = () => (document.head.children = document.head.children.filter((c) => c !== e));
    return e;
  };


  return { page, root, store, motion, setInputBg: (v) => (inputBg = v), motionChanged: (m) => { motion.matches = m; motionListener?.({ matches: m }); } };
}
