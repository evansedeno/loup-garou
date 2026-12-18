// Verre liquide, comme le Liquid Glass d'Apple (voir "verre liquide" dans app.css).
// Centre : le panneau floute ce qui passe derrière (backdrop-filter, calculé par la carte graphique, donc
// les nuages et les étoiles bougent sans saccade). Bords : une couche .lens redessine le ciel fixe (lune,
// étoiles, toits) et un filtre SVG la réfracte ; ce filtre n'est recalculé que si le panneau change de
// taille ou si la nuit tombe. Les nuages qui dérivent sur les bords sont une couche à part (.lens-top),
// grossie comme à travers une lentille et déplacée par la carte graphique.
// Le filtre s'applique à la couche elle-même (filter: url()), ce qui marche aussi sur Safari, où
// backdrop-filter n'accepte pas de filtre SVG. La couche ne doit rien contenir qui déborde : WebKit place
// l'origine du filtre au coin de tout ce qui est dessiné, débordements compris.

const NS = 'http://www.w3.org/2000/svg';
const XLINK = 'http://www.w3.org/1999/xlink';
const BEZEL = 44; // largeur du bord qui réfracte (px)
const SCALE = 120; // déviation maximale au ras du bord : SCALE / 2 px
const SMOOTH = 0.5; // léger flou après la déviation, contre l'effet d'escalier sur le contour de la lune
// Même teinte que le centre (backdrop-filter: saturate(135%) brightness(.92)), pour que le bord ne tranche pas.
const TONE = '1.173 -.23 -.023 0 0  -.069 1.012 -.023 0 0  -.069 -.23 1.219 0 0  0 0 0 1 0';

let defs = null;
const lenses = new Map(); // "LxHrR" -> { id du filtre, masque du bord }
let seq = 0;

function svgDefs() {
  if (defs) return defs;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  defs = document.createElementNS(NS, 'defs');
  svg.append(defs);
  document.body.append(svg);
  return defs;
}

// Cartes d'un rectangle arrondi. Déplacement : rouge et vert (128 = aucun) ; près du bord, on va chercher
// le ciel vers l'intérieur, comme à travers une lentille ; bleu = poids du bord (255 au ras du bord, 0 à
// BEZEL px). Masque : le même poids en alpha, pour les nuages animés du bord.
function maps(w, h, r) {
  const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d'); return [c, ctx, ctx.createImageData(w, h)]; };
  const [mc, mctx, mimg] = mk();
  const [ec, ectx, eimg] = mk();
  const d = mimg.data, e = eimg.data;
  const hw = w / 2, hh = h / 2;
  const b = Math.min(BEZEL, hw, hh);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hw, py = y + 0.5 - hh;
      const ax = Math.abs(px), ay = Math.abs(py);
      const qx = ax - (hw - r), qy = ay - (hh - r);
      let dist, nx, ny;
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy) || 1;
        dist = r - len;
        nx = Math.sign(px) * qx / len;
        ny = Math.sign(py) * qy / len;
      } else if (hw - ax < hh - ay) {
        dist = hw - ax; nx = Math.sign(px); ny = 0;
      } else {
        dist = hh - ay; nx = 0; ny = Math.sign(py);
      }
      let s = 0, m = 0;
      if (dist < b) {
        const t = 1 - Math.max(0, dist) / b;
        s = 1 - Math.sqrt(1 - t * t); // profil d'un bord arrondi : nul vers l'intérieur, fort au ras du bord
        m = t * t * (3 - 2 * t);
      }
      const i = (y * w + x) * 4;
      d[i] = 128 - nx * s * 127;
      d[i + 1] = 128 - ny * s * 127;
      d[i + 2] = m * 255;
      d[i + 3] = 255;
      e[i] = e[i + 1] = e[i + 2] = 255;
      e[i + 3] = m * 255;
    }
  }
  mctx.putImageData(mimg, 0, 0);
  ectx.putImageData(eimg, 0, 0);
  return { map: mc.toDataURL('image/png'), edge: ec.toDataURL('image/png') };
}

function lensFor(w, h, r) {
  const key = `${w}x${h}r${r}`;
  if (lenses.has(key)) return lenses.get(key);
  const id = `lens${++seq}`;
  const f = document.createElementNS(NS, 'filter');
  const add = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    f.append(n);
    return n;
  };
  for (const [k, v] of Object.entries({ id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })) f.setAttribute(k, v);
  const { map, edge } = maps(w, h, r);
  const im = add('feImage', { x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map', href: map });
  im.setAttributeNS(XLINK, 'xlink:href', map);
  add('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: SCALE, xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent' });
  add('feGaussianBlur', { in: 'bent', stdDeviation: SMOOTH, result: 'smooth' });
  add('feColorMatrix', { in: 'smooth', type: 'matrix', values: TONE, result: 'tone' });
  add('feColorMatrix', { in: 'map', type: 'matrix', values: '0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 1 0 0', result: 'rim' });
  add('feComposite', { in: 'tone', in2: 'rim', operator: 'in' }); // le centre reste transparent : le flou du panneau s'y voit
  svgDefs().append(f);
  const entry = { id, edge: `url(${edge})` };
  lenses.set(key, entry);
  if (lenses.size > 40) { // pas de fuite si les tailles changent beaucoup
    const [oldKey, old] = lenses.entries().next().value;
    lenses.delete(oldKey);
    document.getElementById(old.id)?.remove();
  }
  return entry;
}

// Position dans la page sans les transform : un panneau qui entre en glissant arrive aligné sur le ciel.
function pagePos(el) {
  let x = 0, y = 0;
  for (let e = el; e; e = e.offsetParent) {
    x += e.offsetLeft;
    y += e.offsetTop;
    if (e !== el) { x += e.clientLeft; y += e.clientTop; }
  }
  return [x, y];
}

const setVar = (el, k, v) => { if (el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v); };
// Les nuages du ciel et ceux du verre partent tous de l'instant 0 de la page, sinon ils se décalent.
const align = (el) => { for (const a of el?.getAnimations?.() || []) if (a.startTime !== 0 && a.playState === 'running') a.startTime = 0; };
let sky = null;
let queued = false;
let ro = null; // suit la taille de chaque couche : le filtre dépend de ses dimensions
const watched = new Set();
const reduced = matchMedia('(prefers-reduced-transparency: reduce)');
const TALL = 2400; // au-delà, le filtre coûte trop cher : le panneau garde le verre dépoli simple

function layer(cls, inner) {
  const el = document.createElement('div');
  el.className = `gl ${cls}`;
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = inner;
  return el;
}

function update() {
  queued = false;
  sky = sky?.isConnected ? sky : document.querySelector('body > .sky');
  if (!sky || reduced.matches) return;
  const root = document.documentElement;
  const app = document.querySelector('.app');
  setVar(root, '--sky-h', `${Math.max(innerHeight, app ? app.offsetTop + app.offsetHeight : 0)}px`);
  setVar(root, '--sw', `${sky.clientWidth}px`);
  const [sx, sy] = pagePos(sky);
  align(sky.querySelector('.clouds'));
  for (const p of document.querySelectorAll('.panel')) {
    if (p.closest('.sheet, .overlay')) continue;
    let lens = p.querySelector(':scope > .lens');
    let top = p.querySelector(':scope > .lens-top');
    if (p.offsetHeight > TALL) {
      if (lens || top) { lens?.remove(); top?.remove(); p.classList.remove('has-lens'); }
      continue;
    }
    if (!lens || !top) {
      lens?.remove(); top?.remove();
      lens = layer('lens', '<i class="l-sky"></i><i class="l-stars"></i><i class="l-moon"></i><i class="l-roofs"></i>');
      top = layer('lens-top', '<div class="lc-edge"><i class="lc-rim"></i></div>');
      p.classList.add('has-lens');
      ro.observe(lens);
      watched.add(lens);
    }
    // les sélecteurs CSS attendent les deux couches en premier
    if (p.firstElementChild !== lens || lens.nextElementSibling !== top) { p.prepend(top); p.prepend(lens); }
    const box = lens.getBoundingClientRect(); // arrondi au-dessus : pas de liseré hors filtre
    const w = Math.ceil(box.width - 0.01), h = Math.ceil(box.height - 0.01);
    if (!w || !h) continue;
    const r = Math.min(parseFloat(getComputedStyle(p).borderTopLeftRadius) || 0, w / 2, h / 2);
    const L = lensFor(w, h, Math.round(r));
    if (lens.dataset.f !== L.id) {
      lens.style.filter = `url(#${L.id})`;
      lens.dataset.f = L.id;
      const edge = top.firstElementChild;
      edge.style.webkitMaskImage = L.edge;
      edge.style.maskImage = L.edge;
    }
    align(top.querySelector('.lc-rim'));
    const [x, y] = pagePos(lens);
    setVar(p, '--lx', `${x - sx}px`);
    setVar(p, '--ly', `${y - sy}px`);
  }
  for (const l of watched) if (!l.isConnected) { ro.unobserve(l); watched.delete(l); }
}

export function startGlass() {
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });
  ro = new ResizeObserver(later);
  ro.observe(document.documentElement);
  addEventListener('resize', later);
  document.fonts?.ready.then(later);
  later();
}
