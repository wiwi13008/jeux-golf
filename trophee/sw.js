/* Service worker : le jeu marche meme sans reseau */
const CACHE = 'jeu-e4449954c704fa439954a0e426531d4809b76c455e08271f74af74b2d5785159a265f4c8ab4c8c153ce59575cdd01c521c1e1d8366fb788137844e413acb527da0496502baa5c6431f884e9cf323f25579b5e96b60b26f4d55b5ee30c9084f1046175e2ba0cd770faca8f71f64ebf5c002de04e571143dda887b5714d4c052a031a916680c6ec7c2f8c2767213d0ca2e3c24bb395f0932958003a6152dbb96b65b9866d19571925fb132009643d5';
const FILES = [
  "README.md",
  "data/avatar_joueur.svg",
  "data/bobby.jpg",
  "data/bobby_bravo.gif",
  "data/bobby_tete.png",
  "data/elev_1.png",
  "data/elev_10.png",
  "data/elev_11.png",
  "data/elev_12.png",
  "data/elev_13.png",
  "data/elev_14.png",
  "data/elev_15.png",
  "data/elev_16.png",
  "data/elev_17.png",
  "data/elev_18.png",
  "data/elev_2.png",
  "data/elev_3.png",
  "data/elev_4.png",
  "data/elev_5.png",
  "data/elev_6.png",
  "data/elev_7.png",
  "data/elev_8.png",
  "data/elev_9.png",
  "data/hole_1.jpg",
  "data/hole_1.json",
  "data/hole_10.jpg",
  "data/hole_10.json",
  "data/hole_11.jpg",
  "data/hole_11.json",
  "data/hole_12.jpg",
  "data/hole_12.json",
  "data/hole_13.jpg",
  "data/hole_13.json",
  "data/hole_14.jpg",
  "data/hole_14.json",
  "data/hole_15.jpg",
  "data/hole_15.json",
  "data/hole_16.jpg",
  "data/hole_16.json",
  "data/hole_17.jpg",
  "data/hole_17.json",
  "data/hole_18.jpg",
  "data/hole_18.json",
  "data/hole_2.jpg",
  "data/hole_2.json",
  "data/hole_3.jpg",
  "data/hole_3.json",
  "data/hole_4.jpg",
  "data/hole_4.json",
  "data/hole_5.jpg",
  "data/hole_5.json",
  "data/hole_6.jpg",
  "data/hole_6.json",
  "data/hole_7.jpg",
  "data/hole_7.json",
  "data/hole_8.jpg",
  "data/hole_8.json",
  "data/hole_9.jpg",
  "data/hole_9.json",
  "data/lie_1.png",
  "data/lie_10.png",
  "data/lie_11.png",
  "data/lie_12.png",
  "data/lie_13.png",
  "data/lie_14.png",
  "data/lie_15.png",
  "data/lie_16.png",
  "data/lie_17.png",
  "data/lie_18.png",
  "data/lie_2.png",
  "data/lie_3.png",
  "data/lie_4.png",
  "data/lie_5.png",
  "data/lie_6.png",
  "data/lie_7.png",
  "data/lie_8.png",
  "data/lie_9.png",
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
