
/* Installation du jeu sur l'ecran d'accueil (PWA) */
(function () {
  var standalone = window.matchMedia('(display-mode: standalone)').matches ||
                   window.navigator.standalone === true;
  if (standalone) return;

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }

  var deferred = null;
  var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    show();
  });
  window.addEventListener('appinstalled', hide);

  function el(tag, css, html) {
    var n = document.createElement(tag);
    n.style.cssText = css;
    if (html) n.innerHTML = html;
    return n;
  }

  var wrap = el('div',
    'position:fixed;left:0;right:0;bottom:calc(10px + env(safe-area-inset-bottom));' +
    'display:none;justify-content:center;z-index:99999;pointer-events:none;padding:0 10px;');
  var card = el('div',
    'pointer-events:auto;display:flex;flex-direction:column;gap:8px;align-items:stretch;' +
    'background:rgba(255,255,255,0.97);border-radius:16px;padding:12px 14px;max-width:340px;' +
    'box-shadow:0 6px 24px rgba(0,0,0,0.28);font-family:system-ui,-apple-system,sans-serif;color:#17301F;' +
    'touch-action:auto;');
  card.innerHTML =
    '<div style="font-size:15px;font-weight:700;line-height:1.25">Installer le jeu sur l\u2019\u00e9cran d\u2019accueil ?</div>' +
    '<div style="font-size:12.5px;color:#4D6B57;line-height:1.3">L\u2019ic\u00f4ne s\u2019ajoute sur le t\u00e9l\u00e9phone et tu pourras jouer tout le temps.</div>' +
    '<div style="display:flex;gap:8px;margin-top:2px">' +
      '<button id="pwaYes" style="flex:2;border:0;border-radius:11px;padding:11px 10px;background:#1F6B3F;' +
        'color:#fff;font-size:14px;font-weight:700;font-family:inherit">Installer</button>' +
      '<button id="pwaNo" style="flex:1;border:0;border-radius:11px;padding:11px 10px;background:#E7EEE7;' +
        'color:#2C4436;font-size:14px;font-weight:600;font-family:inherit">Plus tard</button>' +
    '</div>';
  wrap.appendChild(card);
  document.body.appendChild(wrap);

  var guide = el('div',
    'position:fixed;inset:0;display:none;align-items:center;justify-content:center;z-index:100000;' +
    'background:rgba(10,25,15,0.72);padding:18px;touch-action:auto;');
  var help = isIOS
    ? '<div style="font-size:16px;font-weight:700;margin-bottom:8px">Sur iPhone / iPad</div>' +
      '<div style="font-size:14px;line-height:1.45">' +
        '1. Appuie sur <b>Partager</b> en bas de Safari ' +
        '<span style="display:inline-block;border:1.5px solid #1F6B3F;border-radius:5px;padding:0 5px">\u2191</span><br>' +
        '2. Choisis <b>Sur l\u2019\u00e9cran d\u2019accueil</b><br>' +
        '3. Appuie sur <b>Ajouter</b></div>'
    : '<div style="font-size:16px;font-weight:700;margin-bottom:8px">Installer \u00e0 la main</div>' +
      '<div style="font-size:14px;line-height:1.45">' +
        '1. Appuie sur le menu <b>\u22ee</b> en haut \u00e0 droite de Chrome<br>' +
        '2. Choisis <b>Installer l\u2019application</b> (ou <b>Ajouter \u00e0 l\u2019\u00e9cran d\u2019accueil</b>)<br>' +
        '3. Valide</div>';

  if (location.protocol !== 'https:' && location.hostname !== 'localhost' &&
      location.hostname !== '127.0.0.1') {
    help += '<div style="margin-top:10px;font-size:12.5px;color:#A33">' +
            'Le site n\u2019est pas en https : l\u2019installation ne peut pas \u00eatre propos\u00e9e.</div>';
  } else if (!('serviceWorker' in navigator)) {
    help += '<div style="margin-top:10px;font-size:12.5px;color:#A33">' +
            'Ce navigateur ne g\u00e8re pas l\u2019installation.</div>';
  }

  guide.innerHTML =
    '<div style="background:#fff;border-radius:18px;padding:18px;max-width:330px;font-family:system-ui,sans-serif;color:#17301F">' +
      help +
      '<button id="pwaOk" style="margin-top:14px;width:100%;border:0;border-radius:11px;padding:11px;' +
        'background:#1F6B3F;color:#fff;font-size:14px;font-weight:700;font-family:inherit">Compris</button>' +
    '</div>';
  document.body.appendChild(guide);

  function show() { wrap.style.display = 'flex'; }
  function hide() { wrap.style.display = 'none'; }

  card.querySelector('#pwaNo').onclick = function () {
    hide();
    try { localStorage.setItem('pwa_later', String(Date.now())); } catch (e) {}
  };
  card.querySelector('#pwaYes').onclick = function () {
    if (deferred) {
      deferred.prompt();
      deferred.userChoice.then(function () { deferred = null; hide(); });
      return;
    }
    // Pas de prompt natif disponible : on explique quoi faire
    if (isIOS) { guide.style.display = 'flex'; return; }
    guide.style.display = 'flex';
  };
  guide.querySelector('#pwaOk').onclick = function () {
    guide.style.display = 'none';
    hide();
  };

  // Proposition automatique a l'ouverture (sauf si deja refusee il y a moins de 3 jours)
  var later = 0;
  try { later = parseInt(localStorage.getItem('pwa_later') || '0', 10); } catch (e) {}
  var old = Date.now() - later > 3 * 24 * 3600 * 1000;
  setTimeout(function () {
    if (deferred) show();
    else if (isIOS && old) show();
    else if (old) show();
  }, 1500);

  // Secours : si Chrome n'a pas encore envoye l'evenement, le bouton reste utile
  setTimeout(function () { if (old && !deferred && !isIOS) show(); }, 4000);
})();
