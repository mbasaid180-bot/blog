// Works offline after the first visit. Bump VERSION whenever a file changes.
const VERSION = "irtaqi-4";
const FILES = ["./", "index.html", "style.css", "app.js", "core.js", "mic.js", "recite.js", "data/plain.json", "manifest.webmanifest", "data/warsh.json",
  "fonts/UthmanicWarsh-v-3.0.ttf", "fonts/readex-pro-arabic-wght-normal.woff2", "fonts/readex-pro-latin-wght-normal.woff2", "icons/icon.svg", "icons/icon-192.png"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("irtaqi-") && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return; // recitations stream from the network
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
