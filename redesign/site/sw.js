/* Keeps CutStack working offline. VERSION and FILES are written by `node redesign/stamp.mjs`. */
const VERSION = "e97c3ae6d589";
const FILES = [
  "changelog.html",
  "css/app.css",
  "css/fonts.css",
  "css/primer.css",
  "css/primer/base-motion.css",
  "css/primer/base-size.css",
  "css/primer/base-typography.css",
  "css/primer/border.css",
  "css/primer/dark.css",
  "css/primer/light.css",
  "css/primer/motion.css",
  "css/primer/radius.css",
  "css/primer/size-coarse.css",
  "css/primer/size-fine.css",
  "css/primer/size.css",
  "css/primer/space.css",
  "css/primer/typography.css",
  "css/primer/z-index.css",
  "css/print.css",
  "flat-stock-worker.js",
  "fonts/mona-sans-extra-wght-normal.woff2",
  "fonts/mona-sans-latin-ext-wght-normal.woff2",
  "fonts/mona-sans-latin-wght-normal.woff2",
  "how-it-works.html",
  "icon-192.png",
  "icon-512.png",
  "icon.svg",
  "./",
  "js/app.js",
  "js/core.js",
  "js/framing.js",
  "js/grid.js",
  "js/icons.js",
  "js/model.js",
  "js/plan.js",
  "js/print.js",
  "js/results.js",
  "js/theme.js",
  "js/ui.js",
  "manifest.webmanifest",
  "optimizer-worker.js",
  "privacy.html",
  "support.html",
  "thanks.html",
];
const PREFIX = "cutstack-";
const CACHE = PREFIX + VERSION;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  // Only CutStack's own old caches. Other projects may share this address.
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const wanted = request.mode === "navigate" && url.pathname.endsWith("/index.html") ? self.registration.scope : request;
  event.respondWith(caches.open(CACHE).then(async (cache) => {
    // Files outside this folder, such as a shared header, can be in the list too. Addresses may carry ?mode= or ?v=, but there is only one copy of each file.
    const hit = await cache.match(wanted, { ignoreSearch: true });
    return hit || fetch(request);
  }));
});
