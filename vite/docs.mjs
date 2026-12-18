/* =============================================================================
   AN APP'S OWN DOCS, FOR VITE
   -----------------------------------------------------------------------------
   About's windows (src/about.ts) fetch the app's docs from the page's root:
   /README.md, /LICENSE, /CHANGELOG.json and the rest. Those files live at the
   top of the app's repo, where GitHub shows them, not in public/.

   rblibraryDocs() serves them from there: in `vite dev` it answers each
   listed file's address from the app's root (a listed folder, such as
   screenshots/, with everything inside it), and in a build it writes them
   into the output. It replaces Swiss RB Knife's copy-public-docs.mjs, which
   copied them into public/ before every run, so there are no copies to go
   stale or to keep out of git.

   Only the listed names are served. A request for anything else, or one that
   tries to climb out of a listed folder with "..", goes on to Vite.

   Plain JavaScript, not TypeScript, for the same reason as themes.mjs: Node
   will not strip types from a file inside node_modules.
   ========================================================================== */

import fs from "node:fs";
import path from "node:path";

/** What every app lists, unless it gives its own list. */
export const DEFAULT_DOC_FILES = [
  "README.md",
  "LICENSE",
  "LICENSING.md",
  "ATTRIBUTION.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  "CHANGELOG.json",
];

const CONTENT_TYPES = {
  ".md": "text/markdown; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

/** A file's content type. A name with no extension (LICENSE) is plain text. */
export function docContentType(file) {
  const ext = path.extname(file).toLowerCase();
  if (!ext) return "text/plain; charset=utf-8";
  return CONTENT_TYPES[ext] ?? "application/octet-stream";
}

/** The file a request asks for, or null when it isn't one of the listed
 *  docs (or doesn't exist, or tries to climb out). The query is ignored. */
export function docFileFor(url, root, files = DEFAULT_DOC_FILES) {
  if (typeof url !== "string") return null;
  let parts;
  try {
    parts = url.split(/[?#]/, 1)[0].replace(/^\/+/, "").split("/").map(decodeURIComponent);
  } catch {
    return null;
  }
  if (parts.length === 0 || !files.includes(parts[0])) return null;
  if (parts.some((p) => p === "" || p === "." || p === ".." || p.includes("\\"))) return null;
  const base = path.resolve(root, parts[0]);
  const file = path.resolve(root, ...parts);
  if (file !== base && !file.startsWith(base + path.sep)) return null;
  return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
}

/** Every listed doc that exists, as its name in the output and where it is
 *  on disk. A listed folder gives every file inside it. */
export function listDocFiles(root, files = DEFAULT_DOC_FILES) {
  const out = [];
  const walk = (rel) => {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) return;
    if (fs.statSync(full).isDirectory()) {
      for (const name of fs.readdirSync(full)) walk(`${rel}/${name}`);
    } else {
      out.push({ fileName: rel, file: full });
    }
  };
  for (const name of files) walk(name);
  return out.sort((a, b) => a.fileName.localeCompare(b.fileName));
}

/**
 * The Vite plugin.
 *
 * Options:
 * - root: the folder the docs are in. Default: Vite's root.
 * - files: the names to serve (files or folders). Default DEFAULT_DOC_FILES.
 *   An app adds its own, such as its logo or a screenshots folder.
 */
export function rblibraryDocs({ root, files = DEFAULT_DOC_FILES } = {}) {
  let docsRoot = root;
  return {
    name: "rblibrary-docs",

    configResolved(config) {
      docsRoot = path.resolve(config.root, root ?? ".");
    },

    configureServer(server) {
      // Straight onto the server, so it answers before Vite's own serving.
      server.middlewares.use((req, res, next) => {
        const file = docFileFor(req.url, docsRoot, files);
        if (file === null) return next();
        res.statusCode = 200;
        res.setHeader("Content-Type", docContentType(file));
        res.setHeader("Cache-Control", "no-cache");
        fs.createReadStream(file).pipe(res);
      });
    },

    generateBundle() {
      for (const { fileName, file } of listDocFiles(docsRoot, files)) {
        this.emitFile({ type: "asset", fileName, source: fs.readFileSync(file) });
      }
    },
  };
}
