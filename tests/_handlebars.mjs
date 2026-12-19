/* =============================================================================
   JUST ENOUGH HANDLEBARS TO RENDER TAURI'S INSTALLER TEMPLATE
   -----------------------------------------------------------------------------
   Tauri renders installer.nsi with handlebars-rust before makensis sees it.
   The installer test does the same so that it can compile and run the real
   template, without a dependency: values, {{#if}} with {{else}}, {{#each}}
   over arrays and objects (with `this`, `this.[n]` and `@key`), and
   `no-escape`. Anything else the template asks for when it is rendered (a
   helper, `with`) throws, so a template this cannot render fails loudly rather
   than being rendered wrong. Escaping is Tauri's own (mod.rs,
   register_escape_fn).
   ========================================================================== */

const ESCAPES = { '"': '$\\"', $: "$$", "`": "$\\`", "\n": "$\\n", "\t": "$\\t", "\r": "$\\r" };
const escape = (s) => String(s).replace(/["$`\n\t\r]/g, (c) => ESCAPES[c]);

/** Splits a template into text and {{...}} tags, and nests the blocks. Each
 *  block has one branch, or two once it reaches {{else}}. */
function parse(src) {
  const root = { kind: "root", branches: [[]] };
  const stack = [root];
  const add = (node) => stack.at(-1).branches.at(-1).push(node);
  const re = /\{\{(.*?)\}\}/gs;
  let last = 0;
  for (let m; (m = re.exec(src)); ) {
    if (m.index > last) add({ kind: "text", text: src.slice(last, m.index) });
    last = re.lastIndex;
    const tag = m[1].replace(/^~|~$/g, "").trim();
    if (tag.startsWith("#")) {
      const [, kind, rest] = /^#(\S+)\s*(.*)$/s.exec(tag);
      const alias = /\s+as\s+\|(\w+)\|$/.exec(rest);
      const node = { kind, expr: alias ? rest.slice(0, alias.index).trim() : rest, alias: alias?.[1], branches: [[]] };
      add(node);
      stack.push(node);
    } else if (tag === "else") {
      stack.at(-1).branches.push([]);
    } else if (tag.startsWith("/")) {
      const node = stack.pop();
      if (!node || node.kind !== tag.slice(1)) throw new Error(`{{${tag}}} closes {{#${node?.kind}}}`);
    } else {
      add({ kind: "value", expr: tag });
    }
  }
  if (stack.length !== 1) throw new Error(`{{#${stack.at(-1).kind}}} is never closed`);
  if (last < src.length) add({ kind: "text", text: src.slice(last) });
  return root.branches[0];
}

function lookup(expr, scopes) {
  if (expr.startsWith("(")) throw new Error(`the test's renderer has no helpers: ${expr}`);
  const scope = scopes.at(-1);
  if (expr === "this") return scope.this;
  if (expr === "@key") return scope.key;
  const index = /^this\.\[(\d+)\]$/.exec(expr);
  if (index) return scope.this[Number(index[1])];
  const [head, ...rest] = expr.split(".");
  for (let i = scopes.length - 1; i >= 0; i--) {
    const vars = scopes[i].vars;
    if (vars && head in vars) return rest.reduce((v, k) => v?.[k], vars[head]);
  }
  return undefined;
}

const truthy = (v) =>
  Array.isArray(v) ? v.length > 0 : v && typeof v === "object" ? Object.keys(v).length > 0 : Boolean(v);

function render(nodes, scopes) {
  let out = "";
  for (const node of nodes) {
    if (node.kind === "text") {
      out += node.text;
    } else if (node.kind === "value") {
      const [first, second, extra] = node.expr.split(/\s+/);
      if (extra !== undefined || (second !== undefined && first !== "no-escape")) {
        throw new Error(`the test's renderer has no helper for {{${node.expr}}}`);
      }
      const value = lookup(second ?? first, scopes);
      if (value === undefined) throw new Error(`the template reads {{${node.expr}}}, which the test gives no value`);
      out += second !== undefined ? String(value) : escape(value);
    } else if (node.kind === "if") {
      const value = lookup(node.expr, scopes);
      if (value === undefined) throw new Error(`the template tests {{#if ${node.expr}}}, which the test gives no value`);
      out += render(truthy(value) ? node.branches[0] : (node.branches[1] ?? []), scopes);
    } else if (node.kind === "each") {
      const list = lookup(node.expr, scopes);
      if (list === undefined) throw new Error(`the template loops over ${node.expr}, which the test gives no value`);
      const entries = Array.isArray(list) ? list.map((v, i) => [i, v]) : Object.entries(list);
      for (const [key, value] of entries) {
        out += render(node.branches[0], [...scopes, { this: value, key, vars: node.alias ? { [node.alias]: value } : {} }]);
      }
    } else {
      throw new Error(`the test's renderer has no {{#${node.kind}}}`);
    }
  }
  return out;
}

/** Renders `src` with `data`, the way Tauri's bundler would. */
export function renderTemplate(src, data) {
  return render(parse(src), [{ vars: data }]);
}
