/* =====================================================================
   Golf de la Salette – le jeu (version simple : un joueur contre le pro,
   le pro fait le par à chaque trou).
   Repère : mètres dans l'image du trou, x vers la droite, y vers le bas.
   Le départ est en bas, le green en haut (plans tournés dans l'axe du jeu).
   ===================================================================== */
'use strict';

// ---------------------------------------------------------------------
// Réglages du jeu
// ---------------------------------------------------------------------
const CLUBS = [
  { name: 'Driver',  d: 190 },
  { name: 'Bois 3',  d: 170 },
  { name: 'Hybride', d: 155 },
  { name: 'Fer 5',   d: 145 },
  { name: 'Fer 6',   d: 135 },
  { name: 'Fer 7',   d: 125 },
  { name: 'Fer 8',   d: 115 },
  { name: 'Fer 9',   d: 105 },
  { name: 'PW',      d: 90 },
  { name: 'SW',      d: 70 },
  { name: 'LW',      d: 45 },
];
const PUTTER = { name: 'Putter', d: 0 };

// codes de la carte des lies (voir export_game.py)
const LIE = { GROUND: 0, HIGH: 1, ROUGH: 2, FAIRWAY: 3, TEE: 4, GREEN: 5, BUNKER: 6, WATER: 7, TREES: 8, OUT: 9 };
const LIE_NAME = ['la pinède', "l'herbe haute", 'le rough', 'le fairway', 'le départ', 'le green', 'le bunker', "l'eau", 'les arbres', 'hors limites'];
const LIE_POWER = [0.75, 0.75, 0.88, 1, 1, 1, 0.65, 1, 0.45, 1];  // perte de distance selon l'endroit
const LIE_ROLL = [0.04, 0.02, 0.03, 0.10, 0.10, 0.07, 0.0, 0, 0, 0];  // roulé après l'atterrissage (part du vol)
const LAST_HOLE = 3;              // démo : trous 1 à 3 (mettre 18 pour le parcours complet)
const MAX_OVER_PAR = 4;            // au-delà, on ramasse la balle
const HOLE_RADIUS = 0.14;          // trou un peu agrandi pour les enfants (vrai : 0,054 m)
const GIMME = 0.5;                 // putt donné en dessous de 50 cm
const GREEN_FRICTION = 1.1;        // m/s² : vitesse du green (un peu lent pour que le putt ne dure pas)
const SLOPE_GAIN = 0.55;           // effet de la pente sur la balle au putting

// ---------------------------------------------------------------------
// État
// ---------------------------------------------------------------------
const S = {
  holeNo: 1, data: null, img: null, lie: null, elev: null,
  ball: { x: 0, y: 0 }, prevBall: { x: 0, y: 0 }, ballLie: LIE.TEE,
  strokes: 0, clubIdx: 5, aim: 0,              // aim : angle en radians, 0 = vers le haut de l'écran
  phase: 'loading',                             // aim | power | flying | rolling | done
  power: 0, powerDir: 1,
  anim: null, cam: { x: 0, y: 0, s: 2 }, camTarget: null,
  wind: { from: 0, kmh: 0 },
  scores: {},                                   // n° de trou -> coups du joueur
  fullRound: true,
};

const $ = (id) => document.getElementById(id);
const cv = $('map');
const ctx = cv.getContext('2d');

// ---------------------------------------------------------------------
// Chargement d'un trou
// ---------------------------------------------------------------------
function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
function pixels(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  return { w: img.width, h: img.height, d: x.getImageData(0, 0, img.width, img.height).data };
}

async function loadHole(n) {
  S.phase = 'loading';
  say('Chargement du trou ' + n + '…');
  const [meta, img, lieImg, elevImg] = await Promise.all([
    fetch(`data/hole_${n}.json`).then((r) => r.json()),
    loadImage(`data/hole_${n}.jpg`),
    loadImage(`data/lie_${n}.png`),
    loadImage(`data/elev_${n}.png`),
  ]);
  S.holeNo = n; S.data = meta; S.img = img;
  S.lie = pixels(lieImg); S.elev = pixels(elevImg);
  S.ball = { x: meta.tee[0], y: meta.tee[1] };
  S.prevBall = { ...S.ball };
  S.ballLie = LIE.TEE;
  S.strokes = 0;
  S.phase = 'aim';
  prepareShot(true);
  updateHud();
}

// ---------------------------------------------------------------------
// Terrain : lie et altitude
// ---------------------------------------------------------------------
function lieAt(x, y) {
  const L = S.lie; const c = Math.floor(x), r = Math.floor(y);
  if (c < 0 || r < 0 || c >= L.w || r >= L.h) return LIE.OUT;
  return L.d[(r * L.w + c) * 4];
}
function elevCell(c, r) {
  const E = S.elev;
  c = Math.max(0, Math.min(E.w - 1, c)); r = Math.max(0, Math.min(E.h - 1, r));
  const i = (r * E.w + c) * 4;
  if (E.d[i + 2] === 0) return null;
  return (E.d[i] * 256 + E.d[i + 1]) / 10;
}
function elevAt(x, y) {          // grille de 2 m, interpolation bilinéaire
  const fx = x / 2 - 0.5, fy = y / 2 - 0.5;
  const c = Math.floor(fx), r = Math.floor(fy), u = fx - c, v = fy - r;
  const a = elevCell(c, r), b = elevCell(c + 1, r), cc = elevCell(c, r + 1), d = elevCell(c + 1, r + 1);
  if (a == null || b == null || cc == null || d == null) return a ?? b ?? cc ?? d ?? 0;
  return (a * (1 - u) + b * u) * (1 - v) + (cc * (1 - u) + d * u) * v;
}
function slopeAt(x, y) {         // pente (dz/dx, dz/dy) en m/m
  const h = 1.0;
  return { gx: (elevAt(x + h, y) - elevAt(x - h, y)) / (2 * h), gy: (elevAt(x, y + h) - elevAt(x, y - h)) / (2 * h) };
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const pin = () => ({ x: S.data.pin[0], y: S.data.pin[1] });
// angle 0 = haut de l'écran, sens horaire
const angleTo = (a, b) => Math.atan2(b.x - a.x, -(b.y - a.y));
const step = (p, ang, d) => ({ x: p.x + Math.sin(ang) * d, y: p.y - Math.cos(ang) * d });
function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

// ---------------------------------------------------------------------
// Vent : relevé en direct à la Salette (Open-Meteo), sinon vent tiré au hasard
// ---------------------------------------------------------------------
async function loadWind() {
  try {
    const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=43.3058&longitude=5.4834&current=wind_speed_10m,wind_direction_10m');
    const j = await r.json();
    S.wind = { from: j.current.wind_direction_10m, kmh: Math.round(j.current.wind_speed_10m) };
  } catch (e) {
    S.wind = { from: Math.random() * 360, kmh: 5 + Math.round(Math.random() * 15) };
  }
}
// vent dans le repère du trou : direction vers où il souffle (angle écran) et libellé
function windInHole() {
  const toward = ((S.wind.from + 180 - S.data.bearing) % 360 + 360) % 360;
  let rel = ((S.wind.from - S.data.bearing) % 360 + 360) % 360; if (rel > 180) rel -= 360;
  const a = Math.abs(rel), side = rel > 0 ? 'droite' : 'gauche';
  const label = a <= 22 ? 'de face' : a <= 67 ? '3/4 face ' + side : a <= 112 ? 'de ' + side : a <= 157 ? '3/4 dos ' + side : 'dans le dos';
  return { ang: toward * Math.PI / 180, label, rel };
}

// ---------------------------------------------------------------------
// Préparation d'un coup : club conseillé, visée, conseil du pro
// ---------------------------------------------------------------------
// mode putting : sur le green, ou juste au bord (rough ou fairway à moins de 15 m du drapeau)
function onGreen() {
  if (S.ballLie === LIE.GREEN) return true;
  if (!S.data) return false;
  return (S.ballLie === LIE.ROUGH || S.ballLie === LIE.FAIRWAY) && dist(S.ball, pin()) < 15;
}
function currentClub() { return onGreen() ? PUTTER : CLUBS[S.clubIdx]; }

// point de visée qui suit la ligne de jeu (utile dans les doglegs)
function aimPointAlongLine(carry) {
  const P = pin();
  if (dist(S.ball, P) <= carry * 1.05) return P;
  const line = S.data.line.map(([x, y]) => ({ x, y }));
  // point de la ligne le plus proche de la balle
  let best = { d: 1e9, i: 0, t: 0 };
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1], L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    let t = L2 ? ((S.ball.x - a.x) * (b.x - a.x) + (S.ball.y - a.y) * (b.y - a.y)) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    const p = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }, d = dist(p, S.ball);
    if (d < best.d) best = { d, i, t };
  }
  // on avance le long de la ligne jusqu'à être à "carry" de la balle
  let seg = best.i, t = best.t;
  for (let k = 0; k < 400; k++) {
    const a = line[seg], b = line[seg + 1];
    const p = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
    if (dist(p, S.ball) >= carry) return p;
    t += 2 / Math.max(1, dist(a, b));
    if (t > 1) { seg++; t = 0; if (seg >= line.length - 1) return P; }
  }
  return P;
}

function suggestClub() {
  const P = pin(), d = dist(S.ball, P);
  const dz = elevAt(P.x, P.y) - elevAt(S.ball.x, S.ball.y);
  const w = windInHole(); const head = S.wind.kmh * Math.cos(w.rel * Math.PI / 180); // + = de face
  const lieF = LIE_POWER[S.ballLie];
  const need = (d + dz + head * d / 100 * 0.5) / lieF;
  let idx = 0;
  for (let i = 0; i < CLUBS.length; i++) if (CLUBS[i].d >= need * 0.98) idx = i;
  return { idx, d, dz, w, need };
}

function prepareShot(first) {
  S.phase = 'aim'; S.power = 0; $('gaugeFill').style.width = '0%';
  if (onGreen()) {
    S.aim = angleTo(S.ball, pin());
    adviceGreen();
  } else {
    const sug = suggestClub();
    S.clubIdx = sug.idx;
    S.aim = angleTo(S.ball, aimPointAlongLine(CLUBS[S.clubIdx].d * LIE_POWER[S.ballLie]));
    adviceLong(sug, first);
  }
  updateClub(); setCamera(true); updateHud();
  $('swing').disabled = false; $('swing').textContent = 'FRAPPER';
}

function adviceLong(sug, first) {
  const parts = [];
  if (first && S.holeNo && S.data) parts.push(`Trou ${S.holeNo}, par ${S.data.par}.`);
  if (S.ballLie !== LIE.TEE && S.ballLie !== LIE.FAIRWAY) parts.push(`Tu es dans ${LIE_NAME[S.ballLie]}.`);
  parts.push(`Il reste ${Math.round(sug.d)} m`);
  if (Math.abs(sug.dz) >= 3) parts[parts.length - 1] += sug.dz > 0 ? `, ça monte de ${Math.round(sug.dz)} m` : `, ça descend de ${Math.round(-sug.dz)} m`;
  if (S.wind.kmh >= 8) parts[parts.length - 1] += `, vent ${sug.w.label}`;
  parts[parts.length - 1] += '.';
  if (sug.need > CLUBS[0].d) parts.push('Trop loin pour un seul coup : joue le fairway !');
  else parts.push(`Prends le ${CLUBS[sug.idx].name}.`);
  say(parts.join(' '));
}

function adviceGreen() {
  const P = pin(), d = dist(S.ball, P);
  const g = slopeAt((S.ball.x + P.x) / 2, (S.ball.y + P.y) / 2);
  const a = angleTo(S.ball, P);
  // composante de la pente en travers de la ligne : >0 = le terrain monte vers la droite
  const right = { x: Math.cos(a), y: Math.sin(a) };
  const cross = g.gx * right.x + g.gy * right.y;
  const along = -(g.gx * Math.sin(a) - g.gy * Math.cos(a)); // >0 = ça descend vers le trou
  let txt = `Putt de ${d.toFixed(1).replace('.', ',')} m. `;
  if (Math.abs(cross) > 0.008) txt += cross > 0 ? 'Ça penche vers la gauche : vise un peu à droite. ' : 'Ça penche vers la droite : vise un peu à gauche. ';
  else txt += 'Presque tout droit. ';
  if (along > 0.01) txt += 'Ça descend : tape doucement !'; else if (along < -0.01) txt += 'Ça monte : tape un peu plus fort.';
  say(txt);
}

function say(t) { $('bubble').textContent = t; }
function toast(t, ms = 1600) { const el = $('toast'); el.textContent = t; el.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => (el.style.display = 'none'), ms); }

// ---------------------------------------------------------------------
// Frappe
// ---------------------------------------------------------------------
function swingPress() {
  if (S.phase === 'aim') { S.phase = 'power'; S.power = 0; S.powerDir = 1; $('swing').textContent = 'TAPE !'; return; }
  if (S.phase === 'power') { $('swing').disabled = true; hit(S.power); }
}

function hit(p) {
  S.prevBall = { ...S.ball };
  S.strokes++;
  updateHud();
  if (onGreen()) return putt(p);

  const club = CLUBS[S.clubIdx];
  const lieF = LIE_POWER[S.ballLie];
  // précision : plus on force (au-delà de 95 %), plus on disperse
  const sdAng = (2.2 + (p > 0.95 ? 3 : 0) + (S.ballLie === LIE.ROUGH || S.ballLie === LIE.HIGH ? 1.5 : 0)) * Math.PI / 180;
  const ang = S.aim + gauss() * sdAng;
  let carry = club.d * Math.min(p, 1) * lieF * (1 + gauss() * 0.04);
  // vent : la balle dérive pendant le vol
  const w = windInHole();
  const drift = S.wind.kmh * carry / 100 * 0.5;
  let land = step(step(S.ball, ang, carry), w.ang, drift);
  // relief : en montée la balle retombe plus tôt, en descente plus loin
  const dz = elevAt(land.x, land.y) - elevAt(S.ball.x, S.ball.y);
  carry = Math.max(5, carry - dz * 0.9);
  land = step(step(S.ball, ang, carry), w.ang, drift);

  const from = { ...S.ball };
  const apex = Math.max(6, carry * 0.16);
  const dur = 700 + carry * 9;
  S.phase = 'flying';
  S.anim = { type: 'fly', t0: performance.now(), dur, from, to: land, apex, ang: angleTo(from, land), carry };
}

function afterLanding(land, shotAng, carry) {
  const L = lieAt(land.x, land.y);
  if (L === LIE.WATER) return penalty('Dans l\'eau ! +1 pénalité');
  if (L === LIE.OUT) return penalty('Hors limites ! +1 pénalité');
  // roulé
  let roll = carry * LIE_ROLL[L];
  const z = slopeAt(land.x, land.y); // en descente ça roule plus
  roll *= 1 + Math.max(-0.6, Math.min(0.8, -(z.gx * Math.sin(shotAng) - z.gy * Math.cos(shotAng)) * 8));
  let end = { ...land };
  const n = Math.ceil(roll / 0.5);
  for (let i = 0; i < n; i++) {
    const nx = step(end, shotAng, roll / n), l2 = lieAt(nx.x, nx.y);
    if (l2 === LIE.WATER) return penalty('Dans l\'eau ! +1 pénalité');
    if (l2 === LIE.OUT) return penalty('Hors limites ! +1 pénalité');
    end = nx;
    if (l2 === LIE.TREES || l2 === LIE.BUNKER) break;
    if (dist(end, pin()) < HOLE_RADIUS) break;
  }
  S.phase = 'rolling';
  S.anim = { type: 'roll', t0: performance.now(), dur: 350 + roll * 25, from: { ...land }, to: end };
}

function penalty(msg) {
  S.strokes++;
  toast(msg, 1800);
  S.ball = { ...S.prevBall };
  S.ballLie = lieAt(S.ball.x, S.ball.y);
  setTimeout(() => nextShotOrEnd(), 900);
}

function ballStopped() {
  S.ballLie = lieAt(S.ball.x, S.ball.y);
  const d = dist(S.ball, pin());
  const wasPutt = S.anim && S.anim.type === 'putt';
  if (!wasPutt && d <= HOLE_RADIUS * 2.5) return holed(S.strokes === 1 ? 'TROU EN UN !!!' : 'Dans le trou !');
  // putt donné (ou balle arrêtée tout près du trou) : un coup de plus et c'est fini
  if (d < GIMME) { S.strokes++; return holed('Donné !'); }
  if (S.ballLie === LIE.TREES) toast('Dans les arbres…', 1200);
  if (S.ballLie === LIE.BUNKER) toast('Bunker !', 1200);
  if (S.ballLie === LIE.GREEN && S.anim && S.anim.type !== 'putt') toast('Sur le green !', 1100);
  nextShotOrEnd();
}

function nextShotOrEnd() {
  if (S.strokes >= S.data.par + MAX_OVER_PAR) {
    toast('On ramasse la balle', 1500);
    return setTimeout(() => finishHole(S.data.par + MAX_OVER_PAR), 1200);
  }
  prepareShot(false);
}

function holed(msg) {
  S.phase = 'done';
  toast(msg, 1800);
  setTimeout(() => finishHole(S.strokes), 1500);
}

// ---------------------------------------------------------------------
// Putting : simulation du roulé avec la pente du green (relief IGN)
// ---------------------------------------------------------------------
function putt(p) {
  const d = dist(S.ball, pin());
  const maxD = Math.max(5, Math.min(30, d * 1.8));
  const target = p * maxD;
  const ang = S.aim + gauss() * 0.6 * Math.PI / 180;
  const v0 = Math.sqrt(2 * GREEN_FRICTION * target);
  S.phase = 'rolling';
  S.anim = { type: 'putt', pos: { ...S.ball }, vx: Math.sin(ang) * v0, vy: -Math.cos(ang) * v0, last: performance.now(), t: 0 };
}

function stepPutt(dt) {
  const A = S.anim; const P = pin();
  const sub = 8;
  for (let k = 0; k < sub; k++) {
    const h = dt / sub; A.t += h;
    const sp = Math.hypot(A.vx, A.vy);
    const lie = lieAt(A.pos.x, A.pos.y);
    const fr = lie === LIE.GREEN ? GREEN_FRICTION : (lie === LIE.ROUGH || lie === LIE.FAIRWAY) ? 1.8 : 3; // hors du green ça freine plus
    const g = slopeAt(A.pos.x, A.pos.y);
    let ax = -g.gx * 9.81 * SLOPE_GAIN, ay = -g.gy * 9.81 * SLOPE_GAIN;
    if (sp > 1e-3) { ax -= fr * A.vx / sp; ay -= fr * A.vy / sp; }
    A.vx += ax * h; A.vy += ay * h;
    // la balle s'arrête si elle va très lentement et que la pente ne suffit pas à la relancer
    if (Math.hypot(A.vx, A.vy) < 0.06 && Math.hypot(g.gx, g.gy) * 9.81 * SLOPE_GAIN < fr * 0.9) { A.vx = 0; A.vy = 0; }
    A.pos.x += A.vx * h; A.pos.y += A.vy * h;
    // tombe dans le trou si elle passe dessus pas trop vite
    if (dist(A.pos, P) < HOLE_RADIUS && Math.hypot(A.vx, A.vy) < 1.6) { S.ball = { ...P }; return 'in'; }
    const l2 = lieAt(A.pos.x, A.pos.y);
    if (l2 === LIE.WATER || l2 === LIE.OUT) return 'water';
    if (l2 === LIE.BUNKER) { A.vx = A.vy = 0; }
  }
  S.ball = { ...A.pos };
  if ((A.vx === 0 && A.vy === 0) || A.t > 8) return 'stop';
  return null;
}

// ---------------------------------------------------------------------
// Fin de trou et carte de score (le pro fait le par)
// ---------------------------------------------------------------------
const PARS = [4, 4, 5, 5, 3, 4, 4, 3, 5, 5, 4, 3, 5, 3, 3, 4, 5, 3];
function matchStatus() {
  let up = 0;
  for (const [h, s] of Object.entries(S.scores)) { const par = PARS[h - 1]; if (s < par) up++; else if (s > par) up--; }
  return up;
}
function matchText(up) { return up === 0 ? 'Égalité' : up > 0 ? `Toi ${up} up` : `Pro ${-up} up`; }

function finishHole(score) {
  S.scores[S.holeNo] = score;
  try { localStorage.setItem('salette-scores', JSON.stringify(S.scores)); } catch (e) {}
  const par = S.data.par, diff = score - par;
  const names = { '-3': 'Albatros !', '-2': 'Eagle !', '-1': 'Birdie !', '0': 'Par', '1': 'Bogey', '2': 'Double bogey' };
  $('endTitle').textContent = names[diff] || (diff > 0 ? `+${diff}` : `${diff}`);
  const res = diff < 0 ? 'Tu gagnes le trou contre le pro !' : diff === 0 ? 'Trou partagé avec le pro.' : 'Le pro gagne ce trou.';
  $('endText').textContent = `Trou ${S.holeNo} en ${score} coups (par ${par}). ${res}`;
  // tableau
  let rows = '<tr><th>Trou</th><th>Par</th><th>Toi</th><th>Pro</th><th></th></tr>';
  let tp = 0, tt = 0;
  for (let h = 1; h <= LAST_HOLE; h++) {
    if (S.scores[h] == null) continue;
    const s = S.scores[h], p = PARS[h - 1]; tp += p; tt += s;
    const r = s < p ? '<span class="win">gagné</span>' : s > p ? '<span class="lose">perdu</span>' : '=';
    rows += `<tr><td>${h}</td><td>${p}</td><td><b>${s}</b></td><td>${p}</td><td>${r}</td></tr>`;
  }
  rows += `<tr><th>Total</th><th>${tp}</th><th>${tt}</th><th>${tp}</th><th>${matchText(matchStatus())}</th></tr>`;
  $('scoreTable').innerHTML = rows;
  const last = S.holeNo >= LAST_HOLE || !S.fullRound;
  if (S.fullRound && S.holeNo >= LAST_HOLE) {
    const up = matchStatus();
    $('endTitle').textContent = up > 0 ? 'Tu as battu le pro !' : up === 0 ? 'Égalité avec le pro !' : 'Le pro a gagné…';
    $('endText').textContent = `Fin de la démo : ${tt} coups sur les ${LAST_HOLE} premiers trous (par ${tp}).`;
  }
  $('nextBtn').textContent = last ? (S.fullRound ? 'Rejouer la démo' : 'Rejouer ce trou') : `Trou ${S.holeNo + 1}`;
  $('endScreen').classList.add('show');
  updateHud();
}

// ---------------------------------------------------------------------
// Caméra et dessin
// ---------------------------------------------------------------------
let VR = null;
function viewRect() { return VR || measureView(); }
function measureView() {
  const top = $('hud').getBoundingClientRect().bottom + 6;
  const bottom = $('panel').getBoundingClientRect().top - 6;
  VR = { x: 0, y: top, w: innerWidth, h: Math.max(100, bottom - top) };
  return VR;
}

function setCamera(snap) {
  if (!S.data) return;
  const P = pin(); const pts = [S.ball, P];
  let pad = 25;
  if (onGreen()) { pts.push(...S.data.green.map(([x, y]) => ({ x, y }))); pad = 3; }
  else {
    const club = currentClub();
    pts.push(step(S.ball, S.aim, club.d * LIE_POWER[S.ballLie]));
  }
  let x0 = Math.min(...pts.map((p) => p.x)) - pad, x1 = Math.max(...pts.map((p) => p.x)) + pad;
  let y0 = Math.min(...pts.map((p) => p.y)) - pad, y1 = Math.max(...pts.map((p) => p.y)) + pad;
  const V = viewRect();
  const s = Math.min(V.w / (x1 - x0), V.h / (y1 - y0), onGreen() ? 40 : 12);
  S.camTarget = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, s };
  if (snap) S.cam = { ...S.camTarget };
}

function worldToScreen(p) {
  const V = viewRect();
  return { x: V.x + V.w / 2 + (p.x - S.cam.x) * S.cam.s, y: V.y + V.h / 2 + (p.y - S.cam.y) * S.cam.s };
}
function screenToWorld(x, y) {
  const V = viewRect();
  return { x: S.cam.x + (x - V.x - V.w / 2) / S.cam.s, y: S.cam.y + (y - V.y - V.h / 2) / S.cam.s };
}

function resize() {
  measureView();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  setCamera(true);
}

function draw() {
  measureView();
  ctx.fillStyle = '#B8AD7C'; ctx.fillRect(0, 0, innerWidth, innerHeight);
  if (!S.data) return;
  // plan du trou
  const k = S.img.width / S.data.wm; // pixels image par mètre
  const o = worldToScreen({ x: 0, y: 0 });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(S.img, o.x, o.y, S.img.width / k * S.cam.s, S.img.height / k * S.cam.s);

  // pentes du green (au putting) : petites flèches vers le bas de la pente
  if (onGreen() && S.phase !== 'flying') drawSlopes();

  // visée
  if (S.phase === 'aim' || S.phase === 'power') drawAim();

  // drapeau
  const P = worldToScreen(pin());
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(P.x, P.y, 4, 2, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(P.x, P.y); ctx.lineTo(P.x, P.y - 30); ctx.stroke();
  ctx.fillStyle = '#E53935'; ctx.fillRect(P.x + 1, P.y - 30, 20, 12);
  ctx.strokeStyle = '#9E1F1B'; ctx.lineWidth = 1; ctx.strokeRect(P.x + 1, P.y - 30, 20, 12);

  // balle (+ hauteur pendant le vol)
  let b = S.ball, hgt = 0;
  if (S.anim && S.anim.type === 'fly' && S.phase === 'flying') {
    const A = S.anim, t = Math.min(1, (performance.now() - A.t0) / A.dur);
    b = { x: A.from.x + (A.to.x - A.from.x) * t, y: A.from.y + (A.to.y - A.from.y) * t };
    hgt = 4 * A.apex * t * (1 - t);
  }
  const B = worldToScreen(b);
  const lift = hgt * Math.min(S.cam.s, 3) * 0.6;
  const r = 4.5 + hgt * 0.06;
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(B.x + 1, B.y + 1, r, r * 0.55, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = '#6E8577'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(B.x, B.y - lift, r, 0, 7); ctx.fill(); ctx.stroke();
}

function drawAim() {
  const club = currentClub();
  const B = worldToScreen(S.ball);
  if (onGreen()) {
    const len = Math.max(2, Math.min(12, dist(S.ball, pin()) + 1));
    const E = worldToScreen(step(S.ball, S.aim, len));
    ctx.setLineDash([6, 6]); ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(B.x, B.y); ctx.lineTo(E.x, E.y); ctx.stroke(); ctx.setLineDash([]);
    return;
  }
  const carry = club.d * LIE_POWER[S.ballLie] * (S.phase === 'power' ? Math.max(0.05, S.power) : 1);
  const E = worldToScreen(step(S.ball, S.aim, carry));
  ctx.setLineDash([7, 6]); ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(B.x, B.y); ctx.lineTo(E.x, E.y); ctx.stroke(); ctx.setLineDash([]);
  const rr = Math.max(8, carry * 0.07 * S.cam.s);
  ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(E.x, E.y, rr, rr * 0.7, 0, 0, 7); ctx.fill(); ctx.stroke();
  ctx.font = '700 13px system-ui'; ctx.textAlign = 'left';
  const label = `${Math.round(carry)} m`;
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(E.x + rr + 4, E.y - 11, tw + 12, 20, 8); else ctx.rect(E.x + rr + 4, E.y - 11, tw + 12, 20);
  ctx.fill();
  ctx.fillStyle = '#1F6B3F'; ctx.fillText(label, E.x + rr + 10, E.y + 4);
}

function drawSlopes() {
  const g = S.data.green; const xs = g.map((p) => p[0]), ys = g.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const t = (performance.now() / 1000) % 1;
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let x = x0 + 1; x < x1; x += 2) for (let y = y0 + 1; y < y1; y += 2) {
    if (lieAt(x, y) !== LIE.GREEN) continue;
    const s = slopeAt(x, y); const m = Math.hypot(s.gx, s.gy); if (m < 0.004) continue;
    // petit point qui glisse dans le sens de la descente, plus vite si ça penche plus
    const ux = -s.gx / m, uy = -s.gy / m, run = Math.min(1.6, m * 40);
    const p = worldToScreen({ x: x + ux * run * t, y: y + uy * run * t });
    ctx.globalAlpha = 0.25 + 0.6 * (1 - t);
    ctx.beginPath(); ctx.arc(p.x, p.y, 2.8, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------------
// Boucle principale
// ---------------------------------------------------------------------
let lastT = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  // jauge : va-et-vient 0 -> 100 % en 1,1 s
  if (S.phase === 'power') {
    S.power += S.powerDir * dt / 1.1;
    if (S.power >= 1.05) { S.power = 1.05; S.powerDir = -1; }
    if (S.power <= 0) { S.power = 0; S.powerDir = 1; }
    $('gaugeFill').style.width = Math.min(100, S.power / 1.05 * 100) + '%';
  }
  // animations
  if (S.anim && S.phase === 'flying' && S.anim.type === 'fly') {
    const A = S.anim; if (now - A.t0 >= A.dur) { S.ball = { ...A.to }; afterLanding(A.to, A.ang, A.carry); }
  } else if (S.anim && S.phase === 'rolling' && S.anim.type === 'roll') {
    const A = S.anim, t = Math.min(1, (now - A.t0) / A.dur), e = 1 - (1 - t) * (1 - t);
    S.ball = { x: A.from.x + (A.to.x - A.from.x) * e, y: A.from.y + (A.to.y - A.from.y) * e };
    if (t >= 1) ballStopped();
  } else if (S.anim && S.phase === 'rolling' && S.anim.type === 'putt') {
    const r = stepPutt(dt);
    if (r === 'in') holed(S.strokes === 1 ? 'TROU EN UN !!!' : 'Dans le trou !');
    else if (r === 'water') penalty('Dans l\'eau ! +1 pénalité');
    else if (r === 'stop') ballStopped();
  }
  // caméra : suit la balle en vol, glisse doucement vers la cible
  if (S.camTarget) {
    const c = S.cam, T = S.camTarget, f = Math.min(1, dt * 3);
    c.x += (T.x - c.x) * f; c.y += (T.y - c.y) * f; c.s += (T.s - c.s) * f;
  }
  draw();
  requestAnimationFrame(loop);
}

// ---------------------------------------------------------------------
// Affichage du haut et du club
// ---------------------------------------------------------------------
function updateHud() {
  if (!S.data) return;
  $('hudTitle').textContent = `Trou ${S.holeNo} · Par ${S.data.par}`;
  const d = Math.round(dist(S.ball, pin()));
  $('hudSub').textContent = `Coup ${S.strokes + 1} · ${d} m`;
  const w = windInHole();
  $('windSpeed').textContent = `${S.wind.kmh} km/h`;
  $('windLabel').textContent = w.label;
  $('windArrow').parentNode.style.transform = `rotate(${w.ang * 180 / Math.PI}deg)`;
  $('matchTxt').textContent = matchText(matchStatus());
}
function updateClub() {
  const c = currentClub();
  $('club').innerHTML = onGreen() ? 'Putter<span>sur le green</span>' : `${c.name}<span>${Math.round(c.d * LIE_POWER[S.ballLie])} m</span>`;
  $('clubPrev').disabled = $('clubNext').disabled = onGreen();
  // repère "idéal" de la jauge : la puissance qui amène au drapeau
  const d = dist(S.ball, pin());
  // en tenant compte du relief et du vent, comme le conseil du pro
  let ideal = onGreen() ? d / Math.max(5, Math.min(30, d * 1.8)) : suggestClub().need * LIE_POWER[S.ballLie] / (c.d * LIE_POWER[S.ballLie]);
  ideal = Math.max(0.05, Math.min(1, ideal));
  $('gaugeTarget').style.left = (ideal / 1.05 * 100) + '%';
}

// ---------------------------------------------------------------------
// Commandes : doigt, boutons, clavier (et plus tard télécommande)
// ---------------------------------------------------------------------
function changeClub(dir) {
  if (S.phase !== 'aim' || onGreen()) return;
  S.clubIdx = Math.max(0, Math.min(CLUBS.length - 1, S.clubIdx + dir));
  updateClub(); setCamera(false);
}
function rotateAim(deg) {
  if (S.phase !== 'aim') return;
  S.aim += deg * Math.PI / 180; setCamera(false);
}
function holdRepeat(el, fn) {
  let t = null;
  const start = (e) => { e.preventDefault(); fn(); t = setInterval(fn, 70); };
  const stop = () => { clearInterval(t); t = null; };
  el.addEventListener('pointerdown', start); ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => el.addEventListener(ev, stop));
}
holdRepeat($('aimLeft'), () => rotateAim(onGreen() ? -0.5 : -1));
holdRepeat($('aimRight'), () => rotateAim(onGreen() ? 0.5 : 1));
$('clubPrev').addEventListener('click', () => changeClub(-1));
$('clubNext').addEventListener('click', () => changeClub(1));
$('swing').addEventListener('click', swingPress);
cv.addEventListener('pointerdown', (e) => {
  if (S.phase !== 'aim') return;
  const w = screenToWorld(e.clientX, e.clientY);
  S.aim = angleTo(S.ball, w);
  if (!onGreen()) setCamera(false);
});
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') rotateAim(-1);
  else if (e.key === 'ArrowRight') rotateAim(1);
  else if (e.key === 'ArrowUp') changeClub(-1);
  else if (e.key === 'ArrowDown') changeClub(1);
  else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if ($('endScreen').classList.contains('show')) $('nextBtn').click(); else if (!$('startScreen').classList.contains('show')) swingPress(); }
});

// écrans
function startHole(n, full) {
  S.fullRound = full;
  $('startScreen').classList.remove('show'); $('endScreen').classList.remove('show');
  loadHole(n);
}
$('startBtn').addEventListener('click', () => { S.scores = {}; startHole(1, true); });
const grid = $('holeGrid');
for (let h = 1; h <= LAST_HOLE; h++) {
  const b = document.createElement('button'); b.textContent = h;
  b.addEventListener('click', () => { S.scores = {}; startHole(h, false); });
  grid.appendChild(b);
}
$('nextBtn').addEventListener('click', () => {
  if (S.fullRound && S.holeNo < LAST_HOLE) startHole(S.holeNo + 1, true);
  else if (S.fullRound) { S.scores = {}; startHole(1, true); }
  else { delete S.scores[S.holeNo]; startHole(S.holeNo, false); }
});
$('menuBtn').addEventListener('click', () => { $('endScreen').classList.remove('show'); $('startScreen').classList.add('show'); });

addEventListener('resize', resize);
resize();
loadWind().then(updateHud);
requestAnimationFrame(loop);
