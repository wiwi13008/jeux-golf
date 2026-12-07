
/* Le jeu s'installe via le menu du navigateur (Chrome 2026 n'autorise plus
   les sites a ouvrir la fenetre d'installation eux-memes).
   Ici on ne fait qu'enregistrer le service worker pour le mode hors ligne. */
(function () {
  if (!('serviceWorker' in navigator)) return;
  var refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (refreshing) return;
    refreshing = true;
    location.reload();
  });
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(function () {});
  });
})();
