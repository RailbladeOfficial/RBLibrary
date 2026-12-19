/* =============================================================================
   A SMALL STAND-IN FOR THE PAGE
   -----------------------------------------------------------------------------
   Just enough of the DOM for the overlay modules to run under plain Node:
   elements and text nodes in a tree, classes, ids, data- attributes, simple selectors
   (tag, #id, .class, [attr], and comma lists of them, plus one descendant
   step), events (document listeners in capture, then bubbling, order, with
   abort signals), computed styles of zero, and a requestAnimationFrame the
   test flushes by hand.
   Each test file installs its own copy, and node --test runs every file in
   its own process, so no state leaks between files.
   ========================================================================== */

export class FakeNode {}

export class HTMLElement extends FakeNode {
  constructor(tag = "div") {
    super();
    this.tagName = tag.toUpperCase();
    this.id = "";
    this.className = "";
    this.style = {};
    this.dataset = {};
    this.attributes = {};
    this.children = [];
    this.parentElement = null;
    this.textContent = "";
    this.title = "";
    this.type = "";
    this.scrollTop = 0;
    this.offsetWidth = 200;
    this.offsetHeight = 40;
    this.isContentEditable = false;
    this.hidden = false;
    this.disabled = false;
    this.innerHTML = "";
    this.listeners = {};
    const el = this;
    this.classList = {
      add: (...cs) => cs.forEach((c) => el.classList.contains(c) || (el.className = `${el.className} ${c}`.trim())),
      remove: (...cs) => (el.className = el.className.split(" ").filter((x) => x && !cs.includes(x)).join(" ")),
      contains: (c) => el.className.split(" ").includes(c),
      toggle: (c, force) => {
        const on = force ?? !el.classList.contains(c);
        if (on) el.classList.add(c);
        else el.classList.remove(c);
        return on;
      },
    };
  }
  appendChild(child) {
    // As on a page, a node already somewhere is moved, not copied.
    if (child.parentElement) child.remove();
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  replaceChildren(...kids) {
    for (const c of this.children) c.parentElement = null;
    this.children = [];
    // As on a page, a string becomes a text node.
    kids.forEach((k) => this.appendChild(typeof k === "string" ? textNode(k) : k));
  }
  /** As on a page, a string becomes a text node. */
  append(...kids) {
    kids.forEach((k) => this.appendChild(typeof k === "string" ? textNode(k) : k));
  }
  insertBefore(node, ref) {
    node.remove();
    node.parentElement = this;
    const at = ref ? this.children.indexOf(ref) : -1;
    if (at < 0) this.children.push(node);
    else this.children.splice(at, 0, node);
    return node;
  }
  get nextSibling() {
    const p = this.parentElement;
    return p ? p.children[p.children.indexOf(this) + 1] ?? null : null;
  }
  remove() {
    const p = this.parentElement;
    if (p) p.children = p.children.filter((c) => c !== this);
    this.parentElement = null;
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name.startsWith("data-")) this.dataset[name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(value);
  }
  hasAttribute(name) {
    return name in this.attributes;
  }
  getAttribute(name) {
    return name in this.attributes ? this.attributes[name] : null;
  }
  removeAttribute(name) {
    delete this.attributes[name];
  }
  toggleAttribute(name, force) {
    const on = force ?? !this.hasAttribute(name);
    if (on) this.setAttribute(name, "");
    else this.removeAttribute(name);
    return on;
  }
  /** The text of this element and everything in it, as a page joins it. */
  get innerText() {
    return this.textContent + this.children.map((c) => c.innerText ?? "").join("");
  }
  scrollTo(opts) {
    this.scrolledTo = opts;
  }
  /** On the page: an ancestor chain that reaches the body. */
  get isConnected() {
    for (let n = this; n; n = n.parentElement) if (n === globalThis.document?.body) return true;
    return false;
  }
  /** Empty when the element or an ancestor is display:none or hidden, as a
   *  real page's is for anything not rendered. */
  getClientRects() {
    for (let n = this; n; n = n.parentElement) if (n.style?.display === "none" || n.hidden || "hidden" in (n.attributes ?? {})) return [];
    return this.isConnected ? [this.getBoundingClientRect()] : [];
  }
  addEventListener(type, fn, opts) {
    (this.listeners[type] ??= []).push({ fn, once: typeof opts === "object" && opts?.once === true, signal: opts?.signal });
  }
  removeEventListener(type, fn) {
    const list = this.listeners[type];
    if (list) this.listeners[type] = list.filter((l) => l.fn !== fn);
  }
  /** Runs the document's capturing listeners, then this element's, then its
   *  ancestors' (bubbling), then the document's own. Returns the event. */
  dispatch(type, extra = {}) {
    const event = makeEvent(type, this, extra);
    fireOn(globalThis.document, event, "capture");
    for (let node = this; node && !event.stopped; node = node.parentElement) fireOn(node, event);
    if (!event.stopped) fireOn(globalThis.document, event, "bubble");
    if (!event.stopped) fireOn(globalThis.window, event);
    return event;
  }
  contains(node) {
    for (let n = node; n; n = n.parentElement) if (n === this) return true;
    return false;
  }
  /** On the page: <body> is somewhere above it. */
  get isConnected() {
    for (let n = this; n; n = n.parentElement) if (n === globalThis.document?.body) return true;
    return false;
  }
  matches(sel) {
    return matches(this, sel);
  }
  closest(sel) {
    for (let n = this; n; n = n.parentElement) if (n instanceof HTMLElement && matches(n, sel)) return n;
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (el) => {
      for (const c of el.children) {
        if (matches(c, sel, this)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  getBoundingClientRect() {
    return { left: 100, top: 100, bottom: 120, right: 120, width: 20, height: 20 };
  }
  blur() {
    if (globalThis.document.activeElement === this) globalThis.document.activeElement = globalThis.document.body;
    this.blurred = (this.blurred ?? 0) + 1;
  }
  focus() {
    globalThis.document.activeElement = this;
    this.focused = (this.focused ?? 0) + 1;
  }
  /** A click, as the element's own click() does on a page. */
  click() {
    return this.dispatch("click", { detail: 0 });
  }
  setPointerCapture() {}
  releasePointerCapture() {}
}

/** A text node: an element that matches nothing and holds only its text. */
export function textNode(text) {
  const t = new HTMLElement("#text");
  t.textContent = text;
  return t;
}

export class HTMLInputElement extends HTMLElement {
  constructor() {
    super("input");
    this.type = "text";
  }
}
export class HTMLTextAreaElement extends HTMLElement {
  constructor() {
    super("textarea");
  }
}
export class HTMLButtonElement extends HTMLElement {
  constructor() {
    super("button");
  }
}
export class HTMLTemplateElement extends HTMLElement {
  constructor() {
    super("template");
    this.content = { cloneNode: () => new HTMLElement("div") };
  }
}

function makeEvent(type, target, extra) {
  return {
    type,
    target,
    defaultPrevented: false,
    stopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.stopped = true;
    },
    stopImmediatePropagation() {
      this.stopped = true;
    },
    ...extra,
  };
}

/** Runs a node's listeners for the event: all of them, or only the
 *  capturing or only the bubbling ones. */
function fireOn(node, event, phase) {
  const list = node.listeners?.[event.type];
  if (!list) return;
  for (const l of [...list]) {
    if (event.stopped) return;
    if (phase === "capture" && !l.capture) continue;
    if (phase === "bubble" && l.capture) continue;
    if (l.signal?.aborted) continue;
    if (l.once) list.splice(list.indexOf(l), 1);
    l.fn(event);
  }
}

/** One simple selector: tag, #id, .class, [attr] or [attr="v"], combined. */
function matchesSimple(el, simple) {
  const m = simple.match(/^([a-z]+)?((?:[#.][\w-]+|\[[\w-]+(?:="[^"]*")?\])*)$/i);
  if (!m) throw new Error(`fake DOM can't read selector "${simple}"`);
  if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
  for (const part of m[2].match(/[#.][\w-]+|\[[\w-]+(?:="[^"]*")?\]/g) ?? []) {
    if (part[0] === "#" && el.id !== part.slice(1)) return false;
    if (part[0] === "." && !el.classList.contains(part.slice(1))) return false;
    if (part[0] === "[") {
      const [, name, value] = part.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
      const dataKey = name.startsWith("data-") ? name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()) : null;
      const has = name in el.attributes || (dataKey !== null && dataKey in el.dataset);
      if (!has) return false;
      const actual = name in el.attributes ? el.attributes[name] : el.dataset[dataKey];
      if (value !== undefined && actual !== value) return false;
    }
  }
  return true;
}

function matches(el, sel, scope) {
  return sel.split(",").some((one) => {
    const steps = one.trim().split(/\s+/);
    if (!matchesSimple(el, steps[steps.length - 1])) return false;
    if (steps.length === 1) return true;
    if (steps.length !== 2) throw new Error(`fake DOM reads one descendant step at most: "${one}"`);
    for (let p = el.parentElement; p && p !== scope?.parentElement; p = p.parentElement) {
      if (matchesSimple(p, steps[0])) return true;
    }
    return false;
  });
}

/** Builds an element: el("div", { id, class, data: {...}, attrs: {...} }, ...children). */
export function el(tag, props = {}, ...children) {
  const Ctor = { input: HTMLInputElement, textarea: HTMLTextAreaElement, button: HTMLButtonElement, template: HTMLTemplateElement }[tag] ?? HTMLElement;
  const e = tag in { input: 1, textarea: 1, button: 1, template: 1 } ? new Ctor() : new Ctor(tag);
  if (props.id) e.id = props.id;
  if (props.class) e.className = props.class;
  if (props.type) e.type = props.type;
  if (props.text) e.textContent = props.text;
  for (const [k, v] of Object.entries(props.data ?? {})) e.dataset[k] = v;
  for (const [k, v] of Object.entries(props.attrs ?? {})) e.setAttribute(k, v);
  children.forEach((c) => e.appendChild(c));
  return e;
}

/** Puts a fresh page on globalThis and returns its handles. */
export function installFakeDom({ visible = true, focused = true } = {}) {
  const body = new HTMLElement("body");
  const docListeners = {};
  const frames = [];
  const document = {
    body,
    activeElement: body,
    visibilityState: visible ? "visible" : "hidden",
    focused,
    listeners: docListeners,
    hasFocus() {
      return this.focused;
    },
    createElement: (tag) => el(tag),
    createTextNode: (text) => textNode(text),
    getElementById(id) {
      const find = (node) => {
        for (const c of node.children) {
          if (c.id === id) return c;
          const deeper = find(c);
          if (deeper) return deeper;
        }
        return null;
      };
      return find(body);
    },
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: (sel) => body.querySelector(sel),
    addEventListener(type, fn, opts) {
      const capture = opts === true || opts?.capture === true;
      (docListeners[type] ??= []).push({ fn, capture, signal: typeof opts === "object" ? opts?.signal : undefined });
    },
  };
  /* MutationObserver: records each observer, and mutate() hands it a batch of
     added nodes the way a real page does after markup is inserted. */
  const observers = [];
  class MutationObserver {
    constructor(fn) {
      this.fn = fn;
    }
    observe(target, opts) {
      this.target = target;
      this.opts = opts;
      observers.push(this);
    }
    disconnect() {
      observers.splice(observers.indexOf(this), 1);
    }
  }
  const winListeners = {};
  const window = {
    innerWidth: 1200,
    innerHeight: 800,
    listeners: winListeners,
    addEventListener(type, fn, opts) {
      (winListeners[type] ??= []).push({ fn, signal: typeof opts === "object" ? opts?.signal : undefined });
    },
    setTimeout: (...a) => globalThis.setTimeout(...a),
  };
  Object.assign(globalThis, {
    document,
    window,
    HTMLElement,
    HTMLInputElement,
    HTMLTextAreaElement,
    HTMLButtonElement,
    HTMLTemplateElement,
    MutationObserver,
    requestAnimationFrame: (fn) => frames.push(fn),
    getComputedStyle: () => ({ paddingTop: "0", paddingBottom: "0", borderTopWidth: "0", borderBottomWidth: "0", boxSizing: "border-box" }),
    CSS: { escape: (s) => String(s) },
  });
  return {
    document,
    window,
    body,
    /** Runs every queued animation frame, including ones queued while running. */
    flushFrames() {
      while (frames.length) frames.shift()();
    },
    /** Fires a document-level event at `target`, as a key press or click
     *  would: capturing listeners first, then the rest. */
    fireDocument(type, extra = {}) {
      const event = makeEvent(type, extra.target ?? body, extra);
      fireOn(document, event, "capture");
      fireOn(document, event, "bubble");
      return event;
    },
    /** Tells every MutationObserver these nodes were just added. */
    mutate(...added) {
      for (const o of [...observers]) o.fn([{ type: "childList", addedNodes: added, removedNodes: [] }], o);
    },
    fireWindow(type, extra = {}) {
      const event = makeEvent(type, extra.target ?? body, extra);
      fireOn(window, event);
      return event;
    },
  };
}
