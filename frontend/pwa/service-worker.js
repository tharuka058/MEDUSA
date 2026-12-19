const build = "__MEDUSA_BUILD__";
const assets = new Set(__MEDUSA_ASSETS__);
const prefix = "medusa-shell-";
const storage = prefix + build;
// The opt-in public library is written by the page and kept across app updates. Only these exact keys are served.
const library = "medusa-public-library-v2";
const libraryPath = /^\/public-library\/(?:en|si|ta)\.json$/;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(storage);
    try {
      await cache.addAll([...assets].map((path) => new Request(path, {
        cache: "reload", credentials: "omit", redirect: "error",
      })));
    } catch (error) {
      await caches.delete(storage);
      throw error;
    }
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const previous = (await caches.keys()).filter((key) => key.startsWith(prefix) && key !== storage);
    await Promise.all(previous.slice(0, -1).map((key) => caches.delete(key)));
    await caches.delete("medusa-public-reference-v1");
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data === "medusa-apply-update") event.waitUntil(self.skipWaiting());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || request.headers.has("Authorization")) return;
  if (libraryPath.test(url.pathname) && !url.search) {
    // Saved public reference text only. A missing copy is a 404, never a network request or the app shell.
    event.respondWith(caches.open(library).then(async (cache) => await cache.match(url.pathname) ||
      new Response('{"error":{"code":"NOT_SAVED"}}', { status: 404, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } })));
    return;
  }
  // Match the generated build list only. API, user content and arbitrary HTML never enter these caches.
  if (assets.has(url.pathname) && !url.search) {
    event.respondWith(caches.open(storage).then(async (cache) => await cache.match(url.pathname) || fetch(request)));
  } else if (request.mode === "navigate" &&
      (url.pathname === "/" || url.pathname === "/offline" || url.pathname === "/login" ||
       url.pathname === "/register" || url.pathname === "/app" || url.pathname.startsWith("/app/"))) {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(storage);
      return await cache.match("/index.html") || await cache.match("/offline-exit.html") || Response.error();
    }));
  } else if (!url.search && /^\/assets\/[\w.-]+\.(?:js|css|woff2?|webp|png)$/.test(url.pathname) &&
      ["script", "style", "font", "image"].includes(request.destination)) {
    event.respondWith((async () => {
      for (const key of (await caches.keys()).filter((key) => key.startsWith(prefix))) {
        const prior = await (await caches.open(key)).match(url.pathname);
        if (prior) return prior;
      }
      return fetch(request);
    })());
  }
});
