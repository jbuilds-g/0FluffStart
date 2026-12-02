const CACHE_NAME = "0fluffstart-cache-v2.0.48";

const CORE_APP_SHELL = [
  "./",
  "./index.html",
  "./settings.html",
  "./quick-links.html",
  "./pwa-manifest.json",
  "./icon.png",

  "./css/core.css",
  "./css/page-navigation.css",
  "./css/expressive-controls.css",
  "./css/base.css",
  "./css/cursor.css",
  "./css/layout.css",
  "./css/links.css",
  "./css/mobile.css",
  "./css/modal.css",
  "./css/search.css",
  "./css/settings-page.css",
  "./css/settings-controls.css",
  "./css/quick-links-page.css",
  "./css/themes.css",
  "./css/utilities.css",
  "./css/variables.css",
  "./css/material-typography.css",

  "./assets/fonts/gflex_variable.ttf",
  "./assets/fonts/LICENSE-GoogleSansFlex.txt",

  "./assets/icons/arrow-up.svg",
  "./assets/icons/back.svg",
  "./assets/icons/bing.svg",
  "./assets/icons/brave.svg",
  "./assets/icons/browser-globe.svg",
  "./assets/icons/check.svg",
  "./assets/icons/chevron-down.svg",
  "./assets/icons/chevron.svg",
  "./assets/icons/close.svg",
  "./assets/icons/delete.svg",
  "./assets/icons/duckduckgo.svg",
  "./assets/icons/ecosia.svg",
  "./assets/icons/edit.svg",
  "./assets/icons/expand-collapse.svg",
  "./assets/icons/folder.svg",
  "./assets/icons/google.svg",
  "./assets/icons/help.svg",
  "./assets/icons/image.svg",
  "./assets/icons/kagi.svg",
  "./assets/icons/link.svg",
  "./assets/icons/search.svg",
  "./assets/icons/searxng.svg",
  "./assets/icons/settings.svg",
  "./assets/icons/startpage.svg",
  "./assets/icons/suggest.svg",
  "./assets/icons/wikipedia.svg",
  "./assets/icons/youtube.svg",

  "./js/main.js",
  "./js/theme-init.js",
  "./js/settings-page.js",
  "./js/quick-links-page.js",
  "./js/store.js",
  "./js/ui.js",
  "./js/search.js",
  "./js/suggestions.js",
  "./js/links.js",
  "./js/storage.js",
  "./js/indexed-db.js",
  "./js/restore-point.js",
  "./js/settings-search.js",
  "./js/quick-links-drag.js",
  "./js/cursor.js",
  "./js/custom-scrollbar.js",
  "./js/material-you-engine.js",
  "./js/utils.js",
  "./js/version.js",
];

// Listen for immediate update activation messages from active clients
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

// 1. INSTALL: Cache minimal App Shell, then skip waiting
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

// 2. ACTIVATE: Nuke the old caches and immediately take control
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames.map((cache) => {
            if (
              cache.startsWith("0fluffstart-cache-") &&
              cache !== CACHE_NAME
            ) {
              console.log("Service Worker: Purging old cache ->", cache);
              return caches.delete(cache);
            }
          }),
        );
      })
      .then(() => self.clients.claim()),
  );
});

// Only the shipped app shell belongs in persistent storage.
const shellPaths = new Set(
  CORE_APP_SHELL.map(
    (asset) => new URL(asset, self.registration.scope).pathname,
  ),
);

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    !shellPaths.has(url.pathname)
  )
    return;
  // Deep links and versioned assets share the precached file. Other queries
  // can belong to user-configured endpoints, even on this origin.
  if (
    request.mode !== "navigate" &&
    [...url.searchParams.keys()].some(
      (key) => !["v", "focus", "folder"].includes(key),
    )
  )
    return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.ok && response.type === "basic" && !url.search) {
          await cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      } catch (error) {
        const cached = await cache.match(url.origin + url.pathname);
        if (cached) return cached;
        throw error;
      }
    })(),
  );
});
