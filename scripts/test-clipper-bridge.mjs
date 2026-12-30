import assert from "node:assert/strict";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import test from "node:test";
import vm from "node:vm";

const source = fs.readFileSync(
  new URL("../js/background.js", import.meta.url),
  "utf8",
);
const chromeId = "mdbaflkjkgdbhpcgfdndlpihgmikmdlm";
const firefoxId = "0fluffstart-clipper@extension.local";
const links = [
  { id: "folder", name: "Reading", isFolder: true, parentId: null },
  {
    id: "existing",
    name: "Article",
    url: "https://www.Example.com/article/",
    parentId: "folder",
    privateField: "not needed",
  },
  { id: "home", name: "Home", url: "https://other.example/", parentId: null },
];

function openBridge({ firefox = false, useLocks = true } = {}) {
  let handler;
  let lockQueue = Promise.resolve();
  let stored = JSON.stringify(links);
  let reads = 0;
  let writes = 0;
  const request = (key, action) => {
    assert.equal(key, "0fluffstart-storage");
    const result = lockQueue.then(action);
    lockQueue = result.catch(() => {});
    return result;
  };
  const ext = {
    runtime: {
      onMessageExternal: {
        addListener(listener) {
          handler = listener;
        },
      },
    },
    storage: {
      local: {
        async get(keys) {
          reads++;
          assert.equal(keys.join(","), "0fluff_links");
          return { "0fluff_links": stored };
        },
        async set(values) {
          writes++;
          stored = values["0fluff_links"];
        },
      },
    },
  };
  vm.runInNewContext(source, {
    [firefox ? "browser" : "chrome"]: ext,
    navigator: useLocks ? { locks: { request } } : {},
    URL,
    crypto: { randomUUID },
  });
  const send = (message, id = firefox ? firefoxId : chromeId) =>
    new Promise((resolve) => {
      handler(message, id ? { id } : {}, (response) =>
        resolve(JSON.parse(JSON.stringify(response))),
      );
    });
  return {
    send,
    readStored: () => JSON.parse(stored),
    counts: () => ({ reads, writes }),
  };
}

for (const firefox of [false, true]) {
  const browser = firefox ? "Firefox" : "Chrome";
  test(`${browser}: only the official Clipper can get state or save links`, async () => {
    const { send, counts } = openBridge({ firefox });
    for (const sender of [
      "untrusted",
      null,
      "lgfflmhehhgomnkonfaljnfilangoebb",
    ]) {
      for (const message of [
        { type: "GET_STATE" },
        { type: "SAVE_LINK", payload: { url: "https://new.example/" } },
      ]) {
        assert.deepEqual(await send(message, sender), {
          ok: false,
          error: "Unauthorized sender.",
        });
      }
    }
    assert.deepEqual(counts(), { reads: 0, writes: 0 });

    assert.deepEqual(await send({ type: "GET_STATE" }), {
      ok: true,
      folders: [{ id: "folder", name: "Reading", parentId: null }],
      existingLinks: [
        {
          name: "Article",
          url: "https://www.Example.com/article/",
          parentId: "folder",
        },
        { name: "Home", url: "https://other.example/", parentId: null },
      ],
    });
  });

  test(`${browser}: prevents duplicate and restricted URLs before any writes`, async () => {
    const { send, counts, readStored } = openBridge({ firefox });
    const duplicate = await send({
      type: "SAVE_LINK",
      payload: { url: "HTTPS://EXAMPLE.COM/article///" },
    });
    assert.equal(duplicate.ok, false);
    assert.match(duplicate.error, /Already exists as "Article"/);
    for (const url of [
      "chrome://settings",
      "edge://settings",
      "brave://settings",
      "opera://settings",
      "vivaldi://settings",
      "about:config",
      "chrome-extension://id/popup.html",
      "moz-extension://id/popup.html",
      "view-source:https://example.com",
      "devtools://devtools/",
      "https://chrome.google.com/webstore/detail",
      "https://chromewebstore.google.com/",
      "https://addons.mozilla.org/",
    ]) {
      const response = await send({
        type: "SAVE_LINK",
        payload: { url, newFolderName: "No orphan" },
      });
      assert.equal(response.ok, false, url);
      assert.match(
        response.error,
        /Browser pages can't be saved directly/,
        url,
      );
    }
    assert.equal(counts().writes, 0);
    assert.deepEqual(readStored(), links);
  });

  test(`${browser}: saves to existing and new folders and returns fresh state`, async () => {
    const { send, readStored } = openBridge({ firefox });
    const existing = await send({
      type: "SAVE_LINK",
      payload: {
        name: "Example",
        url: "https://example.net/",
        parentId: "folder",
      },
    });
    assert.equal(existing.ok, true);
    assert.equal(existing.link.parentId, "folder");
    const created = await send({
      type: "SAVE_LINK",
      payload: { url: "https://new.example/", newFolderName: "New folder" },
    });
    assert.equal(created.ok, true);
    assert.equal(created.createdFolder.name, "New folder");
    assert.equal(created.link.parentId, created.createdFolder.id);
    assert.equal(readStored().length, links.length + 3);
    const state = await send({ type: "GET_STATE" });
    assert.equal(state.folders.length, 2);
    assert.equal(state.existingLinks.length, 4);
    assert.equal(state.existingLinks.at(-1).url, "https://new.example/");
  });
}

for (const useLocks of [true, false]) {
  test(`parallel saves are serialized (Web Locks: ${useLocks})`, async () => {
    const { send, counts, readStored } = openBridge({ useLocks });
    const save = (url) => send({ type: "SAVE_LINK", payload: { url } });
    const results = await Promise.all([
      save("https://one.example/"),
      save("https://two.example/"),
      save("https://www.one.example"),
    ]);
    assert.equal(results.filter((result) => result.ok).length, 2);
    assert.equal(counts().writes, 2);
    assert.equal(readStored().length, links.length + 2);
  });
}

test("Chrome manifest excludes other extensions and websites", () => {
  const manifest = JSON.parse(
    fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(manifest.externally_connectable, { ids: [chromeId] });
});
