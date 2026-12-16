/* store.js - Centralized State & Event Subscriptions */

import { openDB } from "./indexed-db.js";
import { generateId } from "./utils.js";

const isExtensionContext =
  typeof chrome !== "undefined" && chrome?.storage?.local;

export const DEFAULT_SETTINGS = {
  theme: "dark",
  clockStyle: "default",
  clockFormat: "24h",
  showSeconds: true,
  userName: "",
  searchEngine: "Browser Default",
  externalSuggest: false,
  cacheSuggestions: true,
  suggestProvider: "auto",
  customProxyUrl: "",
  historyEnabled: true,
  showTitles: false,
  forceDesktop: false,
  backgroundImage: null,
  shadowIntensity: 100,
};

/**
 * Safely loads data asynchronously from extension storage or fallback localStorage.
 * @param {string} key
 * @returns {Promise<any|null>}
 */
async function loadFromStorage(key, strict = false) {
  if (isExtensionContext) {
    try {
      const res = await chrome.storage.local.get([key]);
      let raw = res[key];
      if (raw !== undefined && raw !== null) {
        return typeof raw === "string" ? JSON.parse(raw) : raw;
      }
    } catch (err) {
      if (strict) throw err;
      console.warn(`chrome.storage.local read failed for ${key}:`, err);
    }
  }

  try {
    const rawLocal = localStorage.getItem(key);
    if (rawLocal !== null) {
      return JSON.parse(rawLocal);
    }
  } catch (err) {
    if (strict) throw err;
    console.error(`Failed parsing ${key} from localStorage:`, err);
  }

  return null;
}

/**
 * Persists data asynchronously to both localStorage and chrome.storage.local.
 * @param {string} key
 * @param {any} data
 */
async function saveEntries(entries) {
  const values = Object.fromEntries(
    entries.map(([key, value]) => [key, JSON.stringify(value)]),
  );
  if (isExtensionContext) {
    // Extension storage is authoritative. localStorage is the startup mirror.
    await chrome.storage.local.set(values);
  }
  const previous = new Map();
  try {
    for (const [key, value] of Object.entries(values)) {
      previous.set(key, localStorage.getItem(key));
      localStorage.setItem(key, value);
    }
  } catch (error) {
    if (isExtensionContext) return;
    for (const [key, value] of previous) {
      if (localStorage.getItem(key) === value) continue;
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
    throw error;
  }
}

export const DEFAULT_LINKS = [
  {
    id: "lnk_yt",
    name: "YouTube",
    url: "https://youtube.com",
    isFolder: false,
    parentId: null,
  },
  {
    id: "lnk_gh",
    name: "GitHub",
    url: "https://github.com",
    isFolder: false,
    parentId: null,
  },
  {
    id: "lnk_rd",
    name: "Reddit",
    url: "https://reddit.com",
    isFolder: false,
    parentId: null,
  },
  {
    id: "lnk_wk",
    name: "Wikipedia",
    url: "https://wikipedia.org",
    isFolder: false,
    parentId: null,
  },
  { id: "fld_tools", name: "Essential Tools", isFolder: true, parentId: null },
  {
    id: "lnk_ia",
    name: "Internet Archive",
    url: "https://archive.org",
    isFolder: false,
    parentId: "fld_tools",
  },
  {
    id: "lnk_ol",
    name: "Open Library",
    url: "https://openlibrary.org",
    isFolder: false,
    parentId: "fld_tools",
  },
];

async function loadInitialState() {
  let loadedLinks = await loadFromStorage("0fluff_links");
  let links = loadedLinks !== null ? loadedLinks : DEFAULT_LINKS;
  let settingsRaw = await loadFromStorage("0fluff_settings");
  let settings = settingsRaw
    ? { ...DEFAULT_SETTINGS, ...settingsRaw }
    : { ...DEFAULT_SETTINGS };
  // Retire the old cursor preference without changing other settings.
  if (Object.hasOwn(settings, "customCursorEnabled")) {
    delete settings.customCursorEnabled;
    try {
      await saveEntries([["0fluff_settings", settings]]);
    } catch (error) {
      console.warn("Could not persist retired setting cleanup:", error);
    }
  }
  let searchHistory = (await loadFromStorage("0fluff_history")) || [];
  let expandedFolderIds =
    (await loadFromStorage("0fluff_expanded_folders")) || [];

  let needsSave = loadedLinks === null;
  links = links.map((item) => {
    if (!item.id) {
      needsSave = true;
      return {
        id: generateId(),
        type: "link",
        name: item.name,
        url: item.url,
        parentId: null,
      };
    }
    return item;
  });

  if (needsSave) {
    await saveEntries([["0fluff_links", links]]);
  }

  return {
    links,
    settings,
    searchHistory,
    currentFolderId: null,
    folderStack: [],
    editorTargetFolderId: null,
    isEditingId: null,
    expandedFolderIds,
    isCreatingFolder: false,
  };
}

/**
 * @typedef {Object} Link
 * @property {string} id
 * @property {string} name
 * @property {string} [url]
 * @property {boolean} [isFolder]
 * @property {string|null} [parentId]
 */

/**
 * @typedef {Object} StoreState
 * @property {Link[]} links
 * @property {Object} settings
 * @property {string[]} searchHistory
 * @property {string|null} currentFolderId
 * @property {string|null} editorTargetFolderId
 * @property {string|null} isEditingId
 * @property {string[]} expandedFolderIds
 * @property {boolean} isCreatingFolder
 */

let state = {
  links: [],
  settings: { ...DEFAULT_SETTINGS },
  searchHistory: [],
  currentFolderId: null,
  folderStack: [],
  editorTargetFolderId: null,
  isEditingId: null,
  expandedFolderIds: [],
  isCreatingFolder: false,
};

let initializationPromise = null;
const listeners = new Set();
const storageKeys = {
  links: "0fluff_links",
  settings: "0fluff_settings",
  searchHistory: "0fluff_history",
  expandedFolderIds: "0fluff_expanded_folders",
};
let pendingWrite = Promise.resolve();
let linkSnapshot;
const committed = {};

function withStorageLock(action) {
  if (globalThis.navigator?.locks) {
    return navigator.locks.request("0fluffstart-storage", action);
  }
  // On plain HTTP, Web Locks may be unavailable. IndexedDB schedules
  // read/write transactions on this store one at a time across tabs.
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction("assets", "readwrite");
        const request = tx.objectStore("assets").getKey("0fluffstart-storage");
        let result;
        request.onsuccess = () => {
          result = action();
          result.catch(reject);
        };
        tx.oncomplete = () => resolve(result);
        tx.onabort = () =>
          reject(tx.error || new Error("Storage lock interrupted"));
      }),
  );
}

function reconcileLinks(base, proposed, latest) {
  if (JSON.stringify(latest) === base) return proposed;
  const original = JSON.parse(base);
  const additions = proposed.slice(original.length);
  const isAppend =
    additions.length &&
    JSON.stringify(proposed.slice(0, original.length)) === base;
  if (
    isAppend &&
    additions.every(
      (link) =>
        !latest.some((item) => item.id === link.id) &&
        (!link.parentId ||
          latest.some((item) => item.id === link.parentId && item.isFolder)),
    )
  ) {
    return [...latest, ...additions];
  }
  throw new Error(
    "Quick Links changed in another tab. Review the updated list and retry.",
  );
}

function publish(changes, fromStorage = false) {
  const previous = state;
  state = { ...state, ...changes };
  listeners.forEach((listener) => listener(previous, state, fromStorage));
}

export async function readSavedSettings() {
  const saved = await loadFromStorage(storageKeys.settings, true);
  const settings = { ...DEFAULT_SETTINGS, ...saved };
  delete settings.customCursorEnabled;
  return settings;
}

// Read the latest value instead of replaying a possibly delayed event.
function refreshSettings() {
  const localSettings = state.settings;
  pendingWrite = pendingWrite
    .then(async () => {
      const settings = await readSavedSettings();
      if (state.settings !== localSettings) return;
      committed.settings = settings;
      if (JSON.stringify(settings) !== JSON.stringify(state.settings)) {
        publish({ settings }, true);
      }
    })
    .catch((error) => console.warn("Could not refresh settings:", error));
}

function refreshLinks() {
  const localLinks = state.links;
  pendingWrite = pendingWrite
    .then(async () => {
      const saved = await loadFromStorage(storageKeys.links, true);
      if (!Array.isArray(saved) || state.links !== localLinks) return;
      const nextSnapshot = JSON.stringify(saved);
      if (nextSnapshot !== linkSnapshot) {
        committed.links = structuredClone(saved);
        linkSnapshot = nextSnapshot;
        publish({ links: saved }, true);
      }
    })
    .catch((error) => console.warn("Could not refresh links:", error));
}

function watchSettings() {
  if (isExtensionContext) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes[storageKeys.settings]) refreshSettings();
      if (changes[storageKeys.links]) refreshLinks();
    });
  } else {
    globalThis.window?.addEventListener("storage", (event) => {
      if (event.storageArea !== localStorage) return;
      if (event.key === storageKeys.settings || event.key === null)
        refreshSettings();
    });
  }
  globalThis.window?.addEventListener("pageshow", (event) => {
    if (event.persisted) refreshSettings();
  });
}

export const store = {
  /**
   * Initializes store state from storage sources asynchronously.
   */
  async init() {
    if (!initializationPromise) {
      initializationPromise = Promise.resolve(withStorageLock(loadInitialState))
        .then((nextState) => {
          state = nextState;
          linkSnapshot = JSON.stringify(state.links);
          for (const key of Object.keys(storageKeys))
            committed[key] = structuredClone(state[key]);
          watchSettings();
          return state;
        })
        .catch((error) => {
          initializationPromise = null;
          throw error;
        });
    }
    return initializationPromise;
  },

  /**
   * @returns {StoreState}
   */
  getState() {
    return state;
  },

  /**
   * Updates store state asynchronously and notifies listeners with previous and next states.
   * @param {Partial<StoreState>|((prevState: StoreState) => Partial<StoreState>)} update
   */
  setState(update, settingsPatch) {
    const prevState = state;
    let nextState = typeof update === "function" ? update(prevState) : update;
    // Older backups and restore points can still contain this retired setting.
    if (
      nextState.settings &&
      Object.hasOwn(nextState.settings, "customCursorEnabled")
    ) {
      const settings = { ...nextState.settings };
      delete settings.customCursorEnabled;
      nextState = { ...nextState, settings };
    }

    const keys = Object.keys(storageKeys).filter((key) => key in nextState);
    if (!keys.length) {
      publish(nextState);
      return Promise.resolve();
    }

    const values = structuredClone(
      Object.fromEntries(keys.map((key) => [key, nextState[key]])),
    );
    const base = linkSnapshot;
    if ("links" in values) linkSnapshot = JSON.stringify(values.links);
    const write = pendingWrite
      .then(() =>
        withStorageLock(async () => {
          if (settingsPatch) {
            const latest = await readSavedSettings();
            committed.settings = latest;
            values.settings = { ...latest, ...settingsPatch };
          }
          if ("links" in values) {
            const latest = (await loadFromStorage(storageKeys.links)) ?? [];
            committed.links = latest;
            values.links = reconcileLinks(base, values.links, latest);
          }
          await saveEntries(keys.map((key) => [storageKeys[key], values[key]]));
          Object.assign(committed, structuredClone(values));
          if (
            settingsPatch &&
            state.settings === nextState.settings &&
            JSON.stringify(state.settings) !== JSON.stringify(values.settings)
          ) {
            publish({ settings: values.settings }, true);
          }
          if ("links" in values && state.links === nextState.links) {
            linkSnapshot = JSON.stringify(values.links);
            if (JSON.stringify(state.links) !== linkSnapshot)
              publish({ links: values.links });
          }
        }),
      )
      .catch((error) => {
        const rollback = {};
        for (const key of keys) {
          if (state[key] === nextState[key])
            rollback[key] = structuredClone(committed[key]);
        }
        if ("links" in rollback) linkSnapshot = JSON.stringify(rollback.links);
        publish(rollback, true);
        globalThis.window?.dispatchEvent(
          new CustomEvent("0fluff-save-error", { detail: error.message }),
        );
        throw error;
      });
    pendingWrite = write.catch(() => {});
    publish(nextState);
    return write;
  },

  // Ordinary preference edits merge under the same lock as reset and restore.
  // setState({ settings }) remains a full replacement for those operations.
  updateSettings(updates) {
    const patch = structuredClone(updates);
    delete patch.customCursorEnabled;
    return this.setState({ settings: { ...state.settings, ...patch } }, patch);
  },

  /**
   * @param {(prevState: StoreState, currentState: StoreState) => void} listener
   * @returns {() => void} Unsubscribe callback
   */
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  /**
   * @param {(prevState: StoreState, currentState: StoreState) => void} listener
   */
  unsubscribe(listener) {
    listeners.delete(listener);
  },
};
