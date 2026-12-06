/* Service worker : le jeu marche meme sans reseau */
const CACHE = 'jeu-733fa0d0b051fa43b3027f3d9954a0e426531d48f4c8ab4c1d8366fbee30c9084f104617dc3dfabd9f7f96b673f2e585a3035a85c55645d343d5';
const FILES = [
  "README.md",
  "data/avatar_joueur.svg",
  "data/avatar_mamie.svg",
  "data/avatar_papy.svg",
  "data/bobby.jpg",
  "data/bobby_bravo.gif",
  "data/bobby_tete.png",
  "data/elev_1.png",
  "data/elev_2.png",
  "data/elev_3.png",
  "data/hole_1.jpg",
  "data/hole_1.json",
  "data/hole_2.jpg",
  "data/hole_2.json",
  "data/hole_3.jpg",
  "data/hole_3.json",
  "data/lie_1.png",
  "data/lie_2.png",
  "data/lie_3.png",
  "data/logo.jpg",
  "favicon.png",
  "game.js",
  "icon-180.png",
  "icon-192.png",
  "icon-512.png",
  "index.html",
  "pwa-install.js"
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) =>
    Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
  ).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const isPage = e.request.mode === 'navigate';
  if (isPage) {
    // une page : on prend la version en ligne, le cache seulement hors reseau
    e.respondWith(
      fetch(e.request).then((r) => {
        const copy = r.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        return r;
      }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((h) => h || caches.match('index.html')))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(e.request).then((r) => {
        const copy = r.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        return r;
      }).catch(() => caches.match('index.html'));
    })
  );
});
