/* =====================================================================
   Trophée André BARNEAU – Golf des Milles : un joueur (ou une équipe
   en foursome avec le grand-père / la grand-mère) contre Bobby, qui
   fait le par à chaque trou.
   Repère : mètres dans l'image du trou, x vers la droite, y vers le bas.
   Le départ est en bas, le green en haut (plans tournés dans l'axe du jeu).
   ===================================================================== */
'use strict';

/* =====================================================================
   Vue de green « joueur » : caméra derrière la balle, 30° au-dessus du sol,
   face au trou. Relief IGN réel, pentes affichées x4 sur le green.
   Le décor est calculé une fois par putt (lancer de rayons), puis la balle,
   le trou et la ligne jaune sont dessinés par-dessus à chaque image.
   ===================================================================== */

const GV_EX = 4;            // exagération des pentes à l'écran (sur le green seulement)
const GV_PITCH = 30;        // angle de la caméra (degrés)
const GV_FRINGE = 1.6;      // largeur de l'avant-green (m)
let GV = null;              // vue en cours

// --- couleurs : du plus clair au plus foncé autour du green
const GV_COL = {
  green: [140, 214, 102], fairway: [120, 194, 84], fringeA: [107, 179, 74], fringeB: [99, 171, 69],
  rough: [69, 140, 51], far: [51, 102, 38], trees: [40, 66, 26], sand: [237, 222, 178], water: [59, 143, 203],
};

function gvPointInGreen(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function gvDistToEdge(x, y, poly) {
  let best = 1e9;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i];
    const L2 = (bx - ax) ** 2 + (by - ay) ** 2;
    let t = L2 ? ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2 : 0; t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay)));
    if (d < best) best = d;
  }
  return best;
}

function buildGreenView() {
  const poly = S.data.green;
  const ball = { ...S.ball }, P = pin();
  const d = dist(ball, P), dEff = Math.max(3, d);
  const a0 = angleTo(ball, P);
  const zref = elevAt(ball.x, ball.y);

  // grille fine autour de la balle (0,25 m) : hauteur affichée + zones
  const R = 40, st = 0.25, n = Math.round(2 * R / st);
  const gx0 = ball.x - R, gy0 = ball.y - R;
  const H = new Float32Array(n * n), Z = new Uint8Array(n * n), FD = new Float32Array(n * n);
  // zones : 0 loin, 1 rough, 2 fairway, 3 avant-green, 4 green, 5 sable, 6 eau, 7 arbres
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const bx0 = Math.min(...xs) - 10, bx1 = Math.max(...xs) + 10, by0 = Math.min(...ys) - 10, by1 = Math.max(...ys) + 10;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const x = gx0 + (c + 0.5) * st, y = gy0 + (r + 0.5) * st, k = r * n + c;
    let zone = 0, ex = 1, fd = 99;
    const nearGreen = x > bx0 && x < bx1 && y > by0 && y < by1;
    const ing = nearGreen && gvPointInGreen(x, y, poly);
    if (nearGreen) fd = ing ? 0 : gvDistToEdge(x, y, poly);
    const l = lieAt(x, y);
    if (ing) { zone = 4; ex = GV_EX; }
    else if (l === LIE.BUNKER) zone = 5;
    else if (l === LIE.WATER) zone = 6;
    else if (fd <= GV_FRINGE) zone = 3;
    else if (l === LIE.FAIRWAY || l === LIE.TEE) zone = 2;
    else if (l === LIE.TREES) zone = 7;
    else if (fd < 9 || l === LIE.ROUGH) zone = 1;
    H[k] = (elevAt(x, y) - zref) * ex; Z[k] = zone; FD[k] = fd;
  }
  const cell = (x, y) => {
    const c = Math.floor((x - gx0) / st), r = Math.floor((y - gy0) / st);
    if (c < 0 || r < 0 || c >= n || r >= n) return -1;
    return r * n + c;
  };
  const height = (x, y) => {
    const fx = (x - gx0) / st - 0.5, fy = (y - gy0) / st - 0.5;
    const c = Math.floor(fx), r = Math.floor(fy);
    if (c < 0 || r < 0 || c >= n - 1 || r >= n - 1) return elevAt(x, y) - zref;
    const u = fx - c, v = fy - r, k = r * n + c;
    return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + n] * (1 - u) + H[k + n + 1] * u) * v;
  };

  // caméra (repère 3D : X = x, Y = -y, Z = hauteur)
  const f2 = [Math.sin(a0), Math.cos(a0)];
  const back = 2.6, ahead = dEff * 0.62;
  const Cm = [ball.x - f2[0] * back, -ball.y - f2[1] * back, (back + ahead) * Math.tan(GV_PITCH * Math.PI / 180)];
  const T = [ball.x + f2[0] * ahead, -ball.y + f2[1] * ahead, 0];
  let F = [T[0] - Cm[0], T[1] - Cm[1], T[2] - Cm[2]]; const fl = Math.hypot(...F); F = F.map((v) => v / fl);
  let Rv = [F[1], -F[0], 0]; const rl = Math.hypot(...Rv); Rv = Rv.map((v) => v / rl);           // F x (0,0,1)
  const Uv = [Rv[1] * F[2] - Rv[2] * F[1], Rv[2] * F[0] - Rv[0] * F[2], Rv[0] * F[1] - Rv[1] * F[0]];
  const W = innerWidth, Hs = innerHeight;
  const cx = W / 2, cy = Hs * 0.36, fp = (Hs / 2) / Math.tan(29 * Math.PI / 180) * 0.80;

  const proj = (x, y, z) => {
    const v = [x - Cm[0], -y - Cm[1], z - Cm[2]];
    const zc = v[0] * F[0] + v[1] * F[1] + v[2] * F[2];
    if (zc < 0.2) return null;
    return { x: cx + fp * (v[0] * Rv[0] + v[1] * Rv[1] + v[2] * Rv[2]) / zc, y: cy - fp * (v[0] * Uv[0] + v[1] * Uv[1] + v[2] * Uv[2]) / zc, zc };
  };
  // un rayon depuis un point de l'écran : renvoie le point du sol touché (repère image)
  const ray = (sx, sy) => {
    const a = (sx - cx) / fp, b = -(sy - cy) / fp;
    let dx = F[0] + a * Rv[0] + b * Uv[0], dy = F[1] + a * Rv[1] + b * Uv[1], dz = F[2] + a * Rv[2] + b * Uv[2];
    const L = Math.hypot(dx, dy, dz); dx /= L; dy /= L; dz /= L;
    let t = 0.4, prev = t;
    while (t < 90) {
      const X = Cm[0] + dx * t, Y = Cm[1] + dy * t, Zp = Cm[2] + dz * t;
      if (Zp <= height(X, -Y)) {
        let lo = prev, hi = t;               // affinage
        for (let i = 0; i < 5; i++) {
          const m = (lo + hi) / 2, Xm = Cm[0] + dx * m, Ym = Cm[1] + dy * m;
          if (Cm[2] + dz * m <= height(Xm, -Ym)) hi = m; else lo = m;
        }
        return { x: Cm[0] + dx * hi, y: -(Cm[1] + dy * hi) };
      }
      prev = t; t += Math.max(0.04, t * 0.012);
    }
    return null;
  };

  // décor : demi-résolution, puis agrandi à l'écran
  const RW = Math.ceil(W / 2), RH = Math.ceil(Hs / 2);
  const off = document.createElement('canvas'); off.width = RW; off.height = RH;
  const octx = off.getContext('2d'); const img = octx.createImageData(RW, RH); const px = img.data;
  const zoneBuf = new Int8Array(RW * RH).fill(-1);
  const fw = { x: Math.sin(a0), y: -Math.cos(a0) };
  for (let j = 0; j < RH; j++) for (let i = 0; i < RW; i++) {
    const hit = ray((i + 0.5) * 2, (j + 0.5) * 2);
    let col = [44, 68, 28], zone = -1;
    if (hit) {
      const k = cell(hit.x, hit.y);
      zone = k < 0 ? 0 : Z[k];
      let fdx = k < 0 ? 99 : FD[k];
      if (zone >= 1 && zone <= 4 && fdx < 6) {          // près du green : calcul exact, sans carreaux
        if (gvPointInGreen(hit.x, hit.y, poly)) { zone = 4; fdx = 0; }
        else { fdx = gvDistToEdge(hit.x, hit.y, poly); zone = fdx <= GV_FRINGE ? 3 : (zone === 4 || zone === 3 ? 1 : zone); }
      }
      const C = GV_COL;
      col = zone === 4 ? C.green : zone === 2 ? C.fairway : zone === 1 ? C.rough : zone === 5 ? C.sand : zone === 6 ? C.water : zone === 7 ? C.trees : C.far;
      if (zone === 3) col = (Math.floor(fdx / 0.4) % 2 === 0) ? C.fringeA : C.fringeB;   // avant-green tondu en bandes
      // ombrage : pente face à la caméra
      const h = 0.5, gx = (height(hit.x + h, hit.y) - height(hit.x - h, hit.y)) / (2 * h), gy = (height(hit.x, hit.y + h) - height(hit.x, hit.y - h)) / (2 * h);
      const sh = 1 - Math.max(-0.2, Math.min(0.2, -(gx * fw.x + gy * fw.y) * 0.9));
      col = col.map((v) => Math.min(255, v * sh));
    }
    const p = (j * RW + i) * 4; px[p] = col[0]; px[p + 1] = col[1]; px[p + 2] = col[2]; px[p + 3] = 255;
    zoneBuf[j * RW + i] = zone;
  }
  // liserés entre green / avant-green / rough
  for (let j = 0; j < RH - 1; j++) for (let i = 0; i < RW - 1; i++) {
    const a = zoneBuf[j * RW + i], b = zoneBuf[j * RW + i + 1], c = zoneBuf[(j + 1) * RW + i];
    if ((a !== b && Math.min(a, b) >= 1 && Math.max(a, b) >= 3) || (a !== c && Math.min(a, c) >= 1 && Math.max(a, c) >= 3)) {
      const p = (j * RW + i) * 4; px[p] *= 0.72; px[p + 1] *= 0.72; px[p + 2] *= 0.72;
    }
  }
  octx.putImageData(img, 0, 0);

  // grille de pente : un carreau par mètre, seulement sur le green
  const lines = [];
  const rt = { x: Math.cos(a0), y: Math.sin(a0) };
  const addLine = (fn, from, to) => {
    let seg = [];
    for (let s = from; s <= to; s += 0.25) {
      const q = fn(s);
      const k = cell(q.x, q.y);
      if (k < 0 || Z[k] !== 4) { if (seg.length > 1) lines.push(seg); seg = []; continue; }
      const p = proj(q.x, q.y, H[k]); if (p) seg.push(p);
    }
    if (seg.length > 1) lines.push(seg);
  };
  for (let i = -3; i <= dEff + 14; i += 1) addLine((s) => ({ x: ball.x + fw.x * i + rt.x * s, y: ball.y + fw.y * i + rt.y * s }), -14, 14);
  for (let j = -13; j <= 13; j += 1) addLine((s) => ({ x: ball.x + fw.x * s + rt.x * j, y: ball.y + fw.y * s + rt.y * j }), -3, dEff + 14);

  GV = { ball, off, lines, proj, ray, height, fp };
}

// dessin de la vue de green (appelé à chaque image)
function drawGreenView() {
  if (!GV) return;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(GV.off, 0, 0, innerWidth, innerHeight);
  // grille
  ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1;
  for (const seg of GV.lines) { ctx.beginPath(); seg.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke(); }
  const P = pin();
  const pp = GV.proj(P.x, P.y, GV.height(P.x, P.y));
  // ligne jaune (chemin avec la bonne force) pendant la visée
  if (S.phase === 'aim' || S.phase === 'power') {
    let last = null;
    for (const q of puttPreview()) {
      const p = GV.proj(q.x, q.y, GV.height(q.x, q.y)); if (!p) continue;
      if (last && Math.hypot(p.x - last.x, p.y - last.y) < 10) continue;
      const r = Math.max(2.2, 30 / p.zc);
      ctx.fillStyle = '#FFE14D'; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill(); ctx.stroke(); last = p;
    }
  }
  // trou + drapeau
  if (pp) {
    const hr = Math.max(6, HOLE_RADIUS * GV.fp / pp.zc);
    ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.ellipse(pp.x, pp.y, hr + 4, (hr + 4) * 0.45, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#10180F'; ctx.beginPath(); ctx.ellipse(pp.x, pp.y, hr, hr * 0.45, 0, 0, 7); ctx.fill();
    const top = GV.proj(P.x, P.y, GV.height(P.x, P.y) + 1.0);
    if (top) {
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(pp.x, pp.y); ctx.lineTo(top.x, top.y); ctx.stroke();
      ctx.fillStyle = '#E53935'; ctx.fillRect(top.x, top.y, 18, 10); ctx.strokeStyle = '#9E1F1B'; ctx.lineWidth = 1; ctx.strokeRect(top.x, top.y, 18, 10);
      ctx.globalAlpha = 1;
    }
    // distance
    const label = `${dist(S.ball, P).toFixed(1).replace('.', ',')} m`;
    ctx.font = '700 13px system-ui'; const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(pp.x + hr + 8, pp.y - 11, tw + 12, 20, 7); else ctx.rect(pp.x + hr + 8, pp.y - 11, tw + 12, 20);
    ctx.fill(); ctx.fillStyle = '#1F6B3F'; ctx.fillText(label, pp.x + hr + 14, pp.y + 4);
  }
  // balle
  const bp = GV.proj(S.ball.x, S.ball.y, GV.height(S.ball.x, S.ball.y));
  if (bp) {
    const r = Math.max(4, 0.045 * GV.fp / bp.zc);   // balle grossie pour être bien visible
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(bp.x + 1.5, bp.y + 1, r, r * 0.5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = '#6E8577'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(bp.x, bp.y - r * 0.4, r, 0, 7); ctx.fill(); ctx.stroke();
  }
}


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
const LIE_NAME = ["l'herbe", "l'herbe haute", 'le rough', 'le fairway', 'le départ', 'le green', 'le bunker', "l'eau", 'les arbres', 'hors limites'];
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
  team: { players: [] },                        // grand-père / grand-mère (foursome)
  lastTeamShot: '',                             // nom du coéquipier qui vient de jouer
};

const BOBBY_AVATAR = 'data/bobby_tete.png';
const TAB_SCORES = 'tab-scores';
const TAB_TEAM = 'tab-team';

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
  GV = null;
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
// Vent : relevé en direct aux Milles (Open-Meteo), sinon vent tiré au hasard
// ---------------------------------------------------------------------
async function loadWind() {
  try {
    const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=43.4846&longitude=5.3680&current=wind_speed_10m,wind_direction_10m');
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
  talkAvatar(BOBBY_AVATAR);
  const note = S.lastTeamShot;
  S.lastTeamShot = '';
  if (onGreen()) {
    S.aim = angleTo(S.ball, pin());
    adviceGreen(note);
    GV = null;
    toast('Le green…', 700);
    setTimeout(() => { try { buildGreenView(); } catch (e) { GV = null; toast('Vue du green indisponible : ' + e.message, 4000); } }, 30);
  } else {
    GV = null;
    const sug = suggestClub();
    S.clubIdx = sug.idx;
    S.aim = angleTo(S.ball, aimPointAlongLine(CLUBS[S.clubIdx].d * LIE_POWER[S.ballLie]));
    adviceLong(sug, first, note);
  }
  updateClub(); setCamera(true); updateHud();
  $('swing').disabled = false; $('swingTxt').textContent = 'FRAPPER';
}

function adviceLong(sug, first, note) {
  const parts = [];
  if (note) parts.push(`${note} a bien avancé.`);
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

function adviceGreen(note) {
  const P = pin(), d = dist(S.ball, P);
  const g = slopeAt((S.ball.x + P.x) / 2, (S.ball.y + P.y) / 2);
  const a = angleTo(S.ball, P);
  // composante de la pente en travers de la ligne : >0 = le terrain monte vers la droite
  const right = { x: Math.cos(a), y: Math.sin(a) };
  const cross = g.gx * right.x + g.gy * right.y;
  const along = -(g.gx * Math.sin(a) - g.gy * Math.cos(a)); // >0 = ça descend vers le trou
  let txt = note ? `${note} t'a laissé un putt de ${d.toFixed(1).replace('.', ',')} m. ` : `Putt de ${d.toFixed(1).replace('.', ',')} m. `;
  if (Math.abs(cross) > 0.008) txt += cross > 0 ? 'Ça penche vers la gauche : vise un peu à droite. ' : 'Ça penche vers la droite : vise un peu à gauche. ';
  else txt += 'Presque tout droit. ';
  if (along > 0.01) txt += 'Ça descend : tape doucement !'; else if (along < -0.01) txt += 'Ça monte : tape un peu plus fort.';
  say(txt);
}

function say(t) { $('bubble').textContent = t; }
function toast(t, ms = 1600) { const el = $('toast'); el.textContent = t; el.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => (el.style.display = 'none'), ms); }

// ---------------------------------------------------------------------
// Équipe : grand-père / grand-mère en foursome
// ---------------------------------------------------------------------
function talkAvatar(src) { const el = $('talkAvatar'); if (el) el.src = src; }
function prettyName(v) {
  const s = String(v || '').trim().replace(/\s+/g, ' ');
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}
function readTeam() {
  const gp = prettyName($('grandpaName').value);
  const gm = prettyName($('grandmaName').value);
  $('grandpaName').value = gp;
  $('grandmaName').value = gm;
  const players = [];
  if (gp) players.push({ name: gp, role: 'grand-père', drive: 190, avatar: 'data/avatar_papy.svg' });
  if (gm) players.push({ name: gm, role: 'grand-mère', drive: 150, avatar: 'data/avatar_mamie.svg' });
  S.team = { players };
  try { localStorage.setItem(TAB_TEAM, JSON.stringify({ gp, gm })); } catch (e) {}
}
function updateStartButton() {
  const gp = prettyName($('grandpaName').value);
  const gm = prettyName($('grandmaName').value);
  let txt = 'Défier Bobby (trous 1 à 3)';
  if (gp && gm) txt = `Défier Bobby · ${gp} + ${gm}`;
  else if (gp) txt = `Défier Bobby · avec ${gp}`;
  else if (gm) txt = `Défier Bobby · avec ${gm}`;
  $('startBtn').textContent = txt;
  $('startBtn').style.fontSize = txt.length > 34 ? '14px' : '17px';
}
function teamForHole() {
  const ps = S.team.players;
  if (!ps.length) return null;
  return ps[(S.holeNo - 1) % ps.length];   // les deux se relaient au départ
}
function maybeTeamDrive() {
  if (!S.data || S.strokes !== 0) return;
  const who = teamForHole();
  if (!who) { talkAvatar(BOBBY_AVATAR); return; }
  const d = dist(S.ball, pin());
  const carry = Math.min(who.drive, Math.max(20, d - 2.5));
  const short = carry < who.drive - 1;      // trou court : on vise le green
  S.phase = 'waiting'; S.power = 0;
  $('gaugeFill').style.width = '0%';
  $('swing').disabled = true; $('swingTxt').textContent = 'AU DÉPART';
  talkAvatar(who.avatar);
  say(`${who.name} va frapper le départ…`);
  toast(`${who.name} au départ : ${Math.round(carry)} m`, 1400);
  setTimeout(() => {
    if (!S.data || S.strokes !== 0) return;
    S.strokes++;
    S.lastTeamShot = who.name;
    updateHud();
    const aimPt = short ? pin() : aimPointAlongLine(carry);
    const ang = angleTo(S.ball, aimPt);
    const from = { ...S.ball };
    const land = step(S.ball, ang, carry);
    const apex = Math.max(6, carry * 0.16);
    S.phase = 'flying';
    S.anim = { type: 'fly', t0: performance.now(), dur: 700 + carry * 9, from, to: land, apex, ang, carry, teamShort: short };
  }, 900);
}


// ---------------------------------------------------------------------
// Frappe
// ---------------------------------------------------------------------
function swingPress() {
  if (S.phase === 'aim') { S.phase = 'power'; S.power = 0; S.powerDir = 1; $('swingTxt').textContent = 'TAPE !'; return; }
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
// distance "équivalente" à donner au putt pour arriver au trou (montée = plus fort), + 30 cm pour ne pas rester court
function puttTarget() {
  const P = pin(), d = dist(S.ball, P);
  const dz = elevAt(P.x, P.y) - elevAt(S.ball.x, S.ball.y);
  return Math.max(0.3, d + 9.81 * SLOPE_GAIN / GREEN_FRICTION * dz + 0.3);
}
function puttMax() { return Math.max(5, Math.min(30, dist(S.ball, pin()) * 1.8 + 3)); }

function putt(p) {
  const target = p * puttMax();
  const ang = S.aim + gauss() * 0.6 * Math.PI / 180;
  const v0 = Math.sqrt(2 * GREEN_FRICTION * target);
  S.phase = 'rolling';
  S.anim = { type: 'putt', pos: { ...S.ball }, vx: Math.sin(ang) * v0, vy: -Math.cos(ang) * v0, last: performance.now(), t: 0 };
}

// un pas de simulation du roulé (sans rien afficher) : renvoie 'in', 'water', 'stop' ou null
function puttPhysics(A, dt) {
  const P = pin();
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
    if (dist(A.pos, P) < HOLE_RADIUS && Math.hypot(A.vx, A.vy) < 1.6) { A.pos = { ...P }; return 'in'; }
    const l2 = lieAt(A.pos.x, A.pos.y);
    if (l2 === LIE.WATER || l2 === LIE.OUT) return 'water';
    if (l2 === LIE.BUNKER) { A.vx = A.vy = 0; }
  }
  if ((A.vx === 0 && A.vy === 0) || A.t > 8) return 'stop';
  return null;
}

function stepPutt(dt) {
  const r = puttPhysics(S.anim, dt);
  S.ball = { ...S.anim.pos };
  return r;
}

// Ligne de lecture : le chemin que prendrait la balle, avec la visée actuelle
// et la bonne force (celle du trait noir). Elle montre comment le green fait tourner la balle.
let previewCache = { key: '', pts: [] };
function puttPreview() {
  const d = dist(S.ball, pin());
  const key = `${S.ball.x.toFixed(2)},${S.ball.y.toFixed(2)},${S.aim.toFixed(4)}`;
  if (previewCache.key === key) return previewCache.pts;
  const v0 = Math.sqrt(2 * GREEN_FRICTION * puttTarget());
  const A = { pos: { ...S.ball }, vx: Math.sin(S.aim) * v0, vy: -Math.cos(S.aim) * v0, t: 0 };
  const pts = [{ ...A.pos }];
  for (let i = 0; i < 400; i++) {
    const r = puttPhysics(A, 1 / 60);
    pts.push({ ...A.pos });
    if (r) break;
  }
  previewCache = { key, pts };
  return pts;
}

// ---------------------------------------------------------------------
// Fin de trou et carte de score (Bobby fait le par)
// ---------------------------------------------------------------------
const PARS = [4, 5, 3, 4, 3, 4, 5, 3, 4, 4, 5, 4, 5, 3, 4, 3, 4, 5];
function matchStatus() {
  let up = 0;
  for (const [h, s] of Object.entries(S.scores)) { const par = PARS[h - 1]; if (s < par) up++; else if (s > par) up--; }
  return up;
}
function sideName() { return S.team.players.length ? 'Équipe' : 'Toi'; }
function matchText(up) { return up === 0 ? 'Égalité' : up > 0 ? `${sideName()} ${up} up` : `Bobby ${-up} up`; }

const BOBBY_PERD = ['Bravo, vous gagnez ce trou. Bobby sourit… mais il veut la revanche au prochain !', 'Joli coup ! Bobby vous félicite poliment, mais il n\'aime pas perdre.'];
const BOBBY_PARTAGE = ['Trou partagé avec Bobby. « Bien joué ! » dit-il en ajustant sa casquette.', 'Égalité sur ce trou. Bobby applaudit… tout en préparant le suivant.'];
const BOBBY_GAGNE = ['Bobby gagne ce trou. « Désolé, celui-là était pour moi ! »', 'Bobby prend le trou, avec un grand sourire. « Courage, il en reste ! »'];
function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
let bravoN = 0;
function showBravo(on) {
  const el = $('bravoGif'); if (!el) return;
  if (on) { el.src = 'data/bobby_bravo.gif?n=' + (++bravoN); el.style.display = 'block'; }
  else { el.style.display = 'none'; el.removeAttribute('src'); }
}

function finishHole(score) {
  GV = null;
  S.scores[S.holeNo] = score;
  try { localStorage.setItem(TAB_SCORES, JSON.stringify(S.scores)); } catch (e) {}
  const par = S.data.par, diff = score - par, team = S.team.players.length > 0;
  const names = { '-3': 'Albatros !', '-2': 'Eagle !', '-1': 'Birdie !', '0': 'Par', '1': 'Bogey', '2': 'Double bogey' };
  $('endTitle').textContent = names[diff] || (diff > 0 ? `+${diff}` : `${diff}`);
  const res = diff < 0 ? pick(BOBBY_PERD) : diff === 0 ? pick(BOBBY_PARTAGE) : pick(BOBBY_GAGNE);
  showBravo(diff <= 0);
  $('endText').textContent = `Trou ${S.holeNo} en ${score} coups${team ? ' pour l\'équipe' : ''} (par ${par}). ${res}`;
  // tableau
  let rows = `<tr><th>Trou</th><th>Par</th><th>${team ? 'Équipe' : 'Toi'}</th><th>Bobby</th><th></th></tr>`;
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
    $('endTitle').textContent = up > 0 ? (team ? 'Ton équipe a battu Bobby !' : 'Tu as battu Bobby !') : up === 0 ? 'Égalité avec Bobby !' : 'Bobby a gagné…';
    $('endText').textContent = `Fin de la partie : ${tt} coups sur les ${LAST_HOLE} premiers trous (par ${tp}). ` + (up > 0 ? '« Bien joué. Je vous attends pour la revanche ! » dit Bobby, toujours souriant.' : up === 0 ? '« Match nul… la prochaine fois, je ne vous laisserai rien ! » sourit Bobby.' : '« Merci pour la partie ! Vous reviendrez me défier ? » dit Bobby, ravi.');
  }
  $('nextBtn').textContent = last ? (S.fullRound ? 'Revanche contre Bobby' : 'Rejouer ce trou') : `Trou ${S.holeNo + 1}`;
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
  if (onGreen()) { pad = Math.max(2.5, dist(S.ball, P) * 0.3); }   // zoom serré sur la balle et le trou
  else {
    const club = currentClub();
    pts.push(step(S.ball, S.aim, club.d * LIE_POWER[S.ballLie]));
  }
  let x0 = Math.min(...pts.map((p) => p.x)) - pad, x1 = Math.max(...pts.map((p) => p.x)) + pad;
  let y0 = Math.min(...pts.map((p) => p.y)) - pad, y1 = Math.max(...pts.map((p) => p.y)) + pad;
  const V = viewRect();
  let s = Math.min(V.w / (x1 - x0), V.h / (y1 - y0), onGreen() ? 90 : 12);
  s = Math.max(s, innerWidth / S.data.wm, innerHeight / S.data.hm);   // jamais de bord d'image visible
  let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  // on garde l'écran à l'intérieur de l'image du trou
  const L = (V.x + V.w / 2) / s, R = (innerWidth - V.x - V.w / 2) / s;
  const T = (V.y + V.h / 2) / s, B = (innerHeight - V.y - V.h / 2) / s;
  cx = Math.max(L, Math.min(S.data.wm - R, cx));
  cy = Math.max(T, Math.min(S.data.hm - B, cy));
  S.camTarget = { x: cx, y: cy, s };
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
  if (GV && onGreen() && S.phase === 'aim') setTimeout(() => buildGreenView(), 50);
  measureView();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  setCamera(true);
}

function draw() {
  measureView();
  ctx.fillStyle = '#6C9440'; ctx.fillRect(0, 0, innerWidth, innerHeight);
  if (!S.data) return;
  if (GV && onGreen() && S.phase !== 'flying') return drawGreenView();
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
  if (onGreen()) {
    // le trou, bien visible : cercle blanc + trou noir, à la taille où la balle y tombe
    const hr = Math.max(9, HOLE_RADIUS * S.cam.s);
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.arc(P.x, P.y, hr + 4, 0, 7); ctx.fill();
    ctx.fillStyle = '#10180F'; ctx.beginPath(); ctx.arc(P.x, P.y, hr, 0, 7); ctx.fill();
    ctx.globalAlpha = 0.55;   // drapeau transparent pour ne pas cacher le trou
  } else {
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(P.x, P.y, 4, 2, 0, 0, 7); ctx.fill();
  }
  ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(P.x, P.y); ctx.lineTo(P.x, P.y - 30); ctx.stroke();
  ctx.fillStyle = '#E53935'; ctx.fillRect(P.x + 1, P.y - 30, 20, 12);
  ctx.strokeStyle = '#9E1F1B'; ctx.lineWidth = 1; ctx.strokeRect(P.x + 1, P.y - 30, 20, 12);
  ctx.globalAlpha = 1;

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
    // direction visée (trait fin) …
    const len = Math.max(2, dist(S.ball, pin()) * 1.15);
    const E = worldToScreen(step(S.ball, S.aim, len));
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(B.x, B.y); ctx.lineTo(E.x, E.y); ctx.stroke();
    // … et chemin de la balle avec la bonne force (gros points jaunes)
    const pts = puttPreview();
    ctx.fillStyle = '#FFE14D'; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1;
    let last = null;
    for (const p of pts) {
      const q = worldToScreen(p);
      if (last && Math.hypot(q.x - last.x, q.y - last.y) < 14) continue;
      ctx.beginPath(); ctx.arc(q.x, q.y, 3.5, 0, 7); ctx.fill(); ctx.stroke(); last = q;
    }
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
    const A = S.anim;
    if (now - A.t0 >= A.dur) {
      S.ball = { ...A.to };
      if (A.teamShort) {
        // coup de départ du grand-père / de la grand-mère sur un trou court :
        // la balle s'arrête sur le green, sans le roulé qui la ferait dépasser.
        S.ballLie = lieAt(S.ball.x, S.ball.y);
        S.phase = 'rolling';
        ballStopped();
      } else afterLanding(A.to, A.ang, A.carry);
    }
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
  $('hudTitle').textContent = `T${S.holeNo} · Par ${S.data.par}`;
  const d = Math.round(dist(S.ball, pin()));
  $('hudSub').textContent = `coup ${S.strokes + 1} · ${d} m`;
  const w = windInHole();
  $('windSpeed').textContent = `${S.wind.kmh}`;
  $('windLabel').textContent = 'km/h';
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
  let ideal = onGreen() ? puttTarget() / puttMax() : suggestClub().need * LIE_POWER[S.ballLie] / (c.d * LIE_POWER[S.ballLie]);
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
  if (GV && onGreen()) { const h = GV.ray(e.clientX, e.clientY); if (h) S.aim = angleTo(S.ball, h); return; }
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
async function startHole(n, full) {
  S.fullRound = full;
  document.body.classList.remove('home');
  $('startScreen').classList.remove('show'); $('endScreen').classList.remove('show');
  await loadHole(n);
  maybeTeamDrive();
}
function startGame(n, full) {
  readTeam();
  S.scores = {};
  startHole(n, full);
}
$('startBtn').addEventListener('click', () => startGame(1, true));
const grid = $('holeGrid');
for (let h = 1; h <= LAST_HOLE; h++) {
  const b = document.createElement('button'); b.textContent = h;
  b.addEventListener('click', () => startGame(h, false));
  grid.appendChild(b);
}
$('nextBtn').addEventListener('click', () => {
  if (S.fullRound && S.holeNo < LAST_HOLE) startHole(S.holeNo + 1, true);
  else if (S.fullRound) { S.scores = {}; startHole(1, true); }
  else { delete S.scores[S.holeNo]; startHole(S.holeNo, false); }
});
$('menuBtn').addEventListener('click', () => { $('endScreen').classList.remove('show'); $('startScreen').classList.add('show'); document.body.classList.add('home'); updateStartButton(); });

// noms mémorisés + aperçu du mode sur le bouton
try {
  const saved = JSON.parse(localStorage.getItem(TAB_TEAM) || 'null');
  if (saved) {
    $('grandpaName').value = saved.gp || '';
    $('grandmaName').value = saved.gm || '';
  }
} catch (e) {}
['grandpaName', 'grandmaName'].forEach((id) => $(id).addEventListener('input', updateStartButton));
['grandpaName', 'grandmaName'].forEach((id) => $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('startBtn').click(); }));
updateStartButton();

addEventListener('resize', resize);
resize();
loadWind().then(updateHud);
requestAnimationFrame(loop);
