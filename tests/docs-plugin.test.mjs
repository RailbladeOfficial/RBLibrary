/* =============================================================================
   THE APP'S DOCS, FOR VITE
   -----------------------------------------------------------------------------
   vite/docs.mjs against a stand-in app folder made in Temp. Each test makes
   its own and deletes it in a finally, so nothing is left even when a test
   fails, and the last test checks that's so. The bugs these guard:
   - a request climbing out of the app's folder ("/screenshots/../secret");
   - serving a file that wasn't listed, or missing one that was;
   - a build that leaves a listed folder's files out.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { DEFAULT_DOC_FILES, docContentType, docFileFor, listDocFiles, rblibraryDocs } from "../vite/docs.mjs";
import * as viteIndex from "../vite/index.mjs";

const FILES = [...DEFAULT_DOC_FILES, "screenshots"];
const made = [];

/** Runs `fn` with a stand-in app folder, deleted afterwards whatever happens. */
async function withApp(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rblibrary-docs-"));
  made.push(root);
  try {
    fs.writeFileSync(path.join(root, "README.md"), "# Readme");
    fs.writeFileSync(path.join(root, "LICENSE"), "LICENSE TEXT");
    fs.writeFileSync(path.join(root, "secret.txt"), "not a doc");
    fs.mkdirSync(path.join(root, "screenshots", "deep"), { recursive: true });
    fs.writeFileSync(path.join(root, "screenshots", "home.png"), "png");
    fs.writeFileSync(path.join(root, "screenshots", "deep", "two shots.png"), "png");
    await fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("the plugin is exported from rblibrary/vite", () => {
  assert.equal(viteIndex.rblibraryDocs, rblibraryDocs);
});

test("listed files and files in listed folders are served, nothing else", () =>
  withApp((root) => {
    assert.equal(docFileFor("/README.md", root, FILES), path.join(root, "README.md"));
    assert.equal(docFileFor("/README.md?v=2", root, FILES), path.join(root, "README.md"));
    assert.equal(docFileFor("/screenshots/home.png", root, FILES), path.join(root, "screenshots", "home.png"));
    assert.equal(docFileFor("/screenshots/deep/two%20shots.png", root, FILES), path.join(root, "screenshots", "deep", "two shots.png"));
    assert.equal(docFileFor("/secret.txt", root, FILES), null, "an unlisted file was served");
    assert.equal(docFileFor("/CHANGELOG.json", root, FILES), null, "a listed file that isn't there was served");
    assert.equal(docFileFor("/screenshots", root, FILES), null, "a folder was served as a file");
  }));

test("a request can't climb out of a listed folder", () =>
  withApp((root) => {
    for (const url of ["/screenshots/../secret.txt", "/screenshots/%2e%2e/secret.txt", "/screenshots/..%5Csecret.txt", "/screenshots//home.png", "/%E0%A4%A"]) {
      assert.equal(docFileFor(url, root, FILES), null, `${url} was served`);
    }
  }));

test("content types", () => {
  assert.equal(docContentType("LICENSE"), "text/plain; charset=utf-8");
  assert.equal(docContentType("README.md"), "text/markdown; charset=utf-8");
  assert.equal(docContentType("CHANGELOG.json"), "application/json; charset=utf-8");
  assert.equal(docContentType("a.PNG"), "image/png");
});

test("a build writes every listed doc, folders included, by its path", () =>
  withApp((root) => {
    const emitted = [];
    const plugin = rblibraryDocs({ files: FILES });
    plugin.configResolved({ root });
    plugin.generateBundle.call({ emitFile: (f) => emitted.push(f.fileName) });
    assert.deepEqual(emitted, ["LICENSE", "README.md", "screenshots/deep/two shots.png", "screenshots/home.png"]);
    assert.deepEqual(listDocFiles(root, ["README.md"]).map((f) => f.fileName), ["README.md"]);
  }));

test("in dev, a listed doc is answered and anything else goes on to Vite", () =>
  withApp(async (root) => {
    const plugin = rblibraryDocs({ files: FILES });
    plugin.configResolved({ root });
    let handler;
    plugin.configureServer({ middlewares: { use: (fn) => (handler = fn) } });

    let passed = 0;
    handler({ url: "/secret.txt" }, {}, () => passed++);
    assert.equal(passed, 1, "an unlisted file was not passed on");

    const chunks = [];
    const headers = {};
    await new Promise((resolve, reject) => {
      const res = new Writable({
        write(chunk, _enc, cb) {
          chunks.push(chunk);
          cb();
        },
      });
      res.setHeader = (k, v) => (headers[k] = v);
      res.on("finish", resolve);
      res.on("error", reject);
      handler({ url: "/LICENSE" }, res, () => reject(new Error("a listed doc went on to Vite")));
      assert.equal(res.statusCode, 200);
    });
    assert.equal(headers["Content-Type"], "text/plain; charset=utf-8");
    assert.equal(Buffer.concat(chunks).toString(), "LICENSE TEXT");
  }));

test("every stand-in app folder is gone afterwards", () => {
  assert.ok(made.length >= 4, "the tests above made fewer folders than expected");
  for (const root of made) assert.ok(!fs.existsSync(root), `${root} was left behind`);
});
