// Orbitwire's service worker: what lets the site open from the home
// screen with no connection.
//
// It always asks the network first, so you get the newest code and data
// whenever you're online. Each answer is also saved in a cache. When the
// network is out, the saved copy is used instead, so you see the last
// news and prices you loaded.
//
// It sits at the top of the site so it covers every page under it,
// including https://<user>.github.io/orbitwire/.

const CACHE = "orbitwire-v1";

// The basics, saved as soon as the service worker installs.
const SHELL = ["./", "index.html", "css/styles.css", "js/app.js", "settings.json", "manifest.webmanifest", "assets/favicon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  // Clear out caches from older versions, then look after open pages straight away.
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// The page sends the list of files it loaded, so those are saved too
// (scripts, styles, the globe's files) without keeping a list here.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "cache-these") return;
  const urls = (event.data.urls || []).filter((url) => url.startsWith(self.registration.scope));
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(urls.map((url) => cache.match(url).then((hit) => hit || cache.add(url).catch(() => {}))))),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  // Only this site's own files. Links to news sites go straight through.
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE);
        const saved = await cache.match(request, { ignoreSearch: true });
        if (saved) return saved;
        // Opening the site offline: show the saved page.
        if (request.mode === "navigate") return (await cache.match("index.html")) || (await cache.match("./")) || Response.error();
        return Response.error();
      }),
  );
});
