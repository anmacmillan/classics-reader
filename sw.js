const CACHE = "classics-reader-v57";
const CORE = [
  "./", "index.html", "styles.css", "pagination.js", "scansion.js", "app.js", "data.js", "dictionary.js",
  "generated/imported-books.js", "generated/imported-latin-dictionary.js",
  "generated/imported-greek-dictionary.js",
  "generated/imported-old-english-dictionary.js",
  "generated/imported-middle-dutch-dictionary.js", "generated/imported-dutch-dictionary.js",
  "generated/imported-danish-dictionary.js", "generated/core-vocabulary.js", "generated/examples/manifest.js", "own-text-latin.js", "icon.png", "manifest.json"
];
const SHELL_RE = /\/(?:$|index\.html|styles\.css|app\.js|scansion\.js|pagination\.js)(?:\?|$)/;

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  if (event.request.mode === "navigate" || SHELL_RE.test(event.request.url)) {
    event.respondWith(
      fetch(event.request).then(response => {
        if (response.ok || response.type === "opaque") {
          caches.open(CACHE).then(cache => cache.put(event.request, response.clone()));
        }
        return response;
      }).catch(() => caches.match(event.request, { ignoreSearch: true }))
    );
    return;
  }
  event.respondWith(caches.match(event.request, { ignoreSearch: true }).then(cached => {
    if (cached) return cached;
    return fetch(event.request).then(response => {
      if (response.ok || response.type === "opaque") {
        caches.open(CACHE).then(cache => cache.put(event.request, response.clone()));
      }
      return response;
    });
  }));
});
