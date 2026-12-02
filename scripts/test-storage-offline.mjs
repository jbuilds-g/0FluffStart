import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

let lockQueue = Promise.resolve();
Object.defineProperty(globalThis.navigator, "locks", {
  value: {
    request(name, action) {
      const result = lockQueue.then(action);
      lockQueue = result.catch(() => {});
      return result;
    },
  },
});

const disk = new Map();
let failKey;
globalThis.localStorage = {
  getItem: (key) => disk.get(key) ?? null,
  setItem(key, value) {
    if (key === failKey) throw new Error("Quota exceeded");
    disk.set(key, value);
  },
  removeItem: (key) => disk.delete(key),
};

disk.set("0fluff_settings", JSON.stringify({ theme: "light", customCursorEnabled: true }));

const tabs = await Promise.all(
  ["a", "b"].map(async (id) => {
    const { store } = await import("../js/store.js?" + id);
    await store.init();
    return store;
  }),
);
for (const tab of tabs) {
  assert.equal(tab.getState().settings.theme, "light");
  assert.equal(Object.hasOwn(tab.getState().settings, "customCursorEnabled"), false);
}
assert.equal(Object.hasOwn(JSON.parse(disk.get("0fluff_settings")), "customCursorEnabled"), false);
await tabs[0].setState({ settings: { theme: "dark", customCursorEnabled: true } });
assert.deepEqual(tabs[0].getState().settings, { theme: "dark" });
assert.deepEqual(JSON.parse(disk.get("0fluff_settings")), { theme: "dark" });

const add = (tab, id) =>
  tab.setState({
    links: [
      ...tab.getState().links,
      { id, name: id, url: "https://example.org" },
    ],
  });
await Promise.all([add(tabs[0], "first"), add(tabs[1], "second")]);
assert.deepEqual(
  tabs[1]
    .getState()
    .links.slice(-2)
    .map((link) => link.id),
  ["first", "second"],
);
await assert.rejects(tabs[0].setState({ links: [] }), /another tab/);
assert.deepEqual(tabs[0].getState().links, tabs[1].getState().links);
const original = new Map(disk);
failKey = "0fluff_settings";
await assert.rejects(
  tabs[0].setState({ links: [], settings: { theme: "light" } }),
  /Quota/,
);
assert.deepEqual(disk, original);
assert.deepEqual(tabs[0].getState().links, tabs[1].getState().links);
failKey = null;
await add(tabs[0], "retry");

globalThis.document = { readyState: "loading", addEventListener() {} };
globalThis.FileReader = class {
  readAsText(file) {
    this.onload({ target: { result: file } });
  }
};
const { restoreData } = await import("../js/storage.js");
const error = await new Promise((resolve) =>
  restoreData({ target: { files: ["{}"] } }, null, resolve),
);
assert.match(error, /Choose a 0FluffStart backup/);

const events = {};
const removed = [];
const available = new Set();
const origin = "https://example.org";
const scope = origin + "/dashboard/";
const cache = {
  addAll(paths) {
    for (const path of paths) {
      assert.ok(fs.existsSync(new URL("../" + path, import.meta.url)));
      available.add(new URL(path, scope).href);
    }
  },
  match: (url) => (available.has(url) ? "cached" : undefined),
};
vm.runInNewContext(
  fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8"),
  {
    URL,
    console,
    self: {
      registration: { scope },
      location: { origin },
      clients: { claim() {} },
      skipWaiting() {},
      addEventListener: (name, callback) => (events[name] = callback),
    },
    caches: {
      open: async () => cache,
      keys: async () => ["unrelated", "0fluffstart-cache-v2.0.39"],
      delete: async (key) => removed.push(key),
    },
    fetch: async () => {
      throw new Error("Offline");
    },
  },
);
for (const name of ["install", "activate"]) {
  let work;
  events[name]({ waitUntil: (promise) => (work = promise) });
  await work;
}
assert.deepEqual(removed, ["0fluffstart-cache-v2.0.39"]);
function request(url) {
  let handled;
  events.fetch({
    request: { url, method: "GET" },
    respondWith: (p) => (handled = p),
  });
  return handled;
}
assert.equal(await request(scope + "css/settings-controls.css"), "cached");
assert.equal(request("https://proxy.example/?q=private"), undefined);
assert.equal(request(scope + "suggest?q=private"), undefined);
console.log(
  "Storage, restore validation, cache isolation and offline shell checks passed.",
);
