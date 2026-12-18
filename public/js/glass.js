// Verre liquide, comme le Liquid Glass d'Apple : chaque .panel reçoit une couche .lens qui redessine le
// ciel situé derrière lui (voir "verre liquide" dans app.css). Un filtre SVG la déforme : flou normal au
// centre pour que le texte reste lisible, réfraction nette sur les bords.
// Le filtre s'applique à la couche elle-même (filter: url()), ce qui marche aussi sur Safari, où
// backdrop-filter n'accepte pas de filtre SVG. La couche ne doit rien contenir qui déborde : WebKit place
// l'origine du filtre au coin de tout ce qui est dessiné, débordements compris.

const NS = 'http://www.w3.org/2000/svg';
const XLINK = 'http://www.w3.org/1999/xlink';
const BEZEL = 44; // largeur du bord qui réfracte (px)
const SCALE = 120; // déviation maximale au ras du bord : SCALE / 2 px
const BLUR = 7; // flou du centre (px)
// Centre : saturation x1.35 (le verre avive ce qui passe dessous) et alpha forcé à 1, pour que le flou
// ne fonce pas contre les bords.
const VIVID = '1.275 -.25 -.025 0 0  -.075 1.1 -.025 0 0  -.075 -.25 1.325 0 0  0 0 0 0 1';
// Centre : les zones claires (la lune) sont adoucies pour que le texte posé dessus reste lisible.
const TAME = '0 .58 .84';

let defs = null;
const filters = new Map(); // "LxHrR" -> id du filtre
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

// Carte d'un rectangle arrondi. Rouge et vert : déplacement horizontal et vertical (128 = aucun) ; près du
// bord, on va chercher le ciel vers l'intérieur, comme à travers une lentille. Bleu : 255 au ras du bord,
// 0 vers le centre, pour garder le bord net et dépolir le centre.
function displacementMap(w, h, r) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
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
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

function filterFor(w, h, r) {
  const key = `${w}x${h}r${r}`;
  if (filters.has(key)) return filters.get(key);
  const id = `lens${++seq}`;
  const f = document.createElementNS(NS, 'filter');
  const add = (parent, tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    parent.append(n);
    return n;
  };
  for (const [k, v] of Object.entries({ id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })) f.setAttribute(k, v);
  const map = displacementMap(w, h, r);
  const im = add(f, 'feImage', { x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map', href: map });
  im.setAttributeNS(XLINK, 'xlink:href', map);
  add(f, 'feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: SCALE, xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent' });
  add(f, 'feGaussianBlur', { in: 'bent', stdDeviation: BLUR, result: 'soft' });
  add(f, 'feColorMatrix', { in: 'soft', type: 'matrix', values: VIVID, result: 'vivid' });
  const tame = add(f, 'feComponentTransfer', { in: 'vivid', result: 'inner' });
  for (const c of ['R', 'G', 'B']) add(tame, `feFunc${c}`, { type: 'table', tableValues: TAME });
  add(f, 'feColorMatrix', { in: 'map', type: 'matrix', values: '0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 1 0 0', result: 'rim' });
  add(f, 'feComposite', { in: 'bent', in2: 'rim', operator: 'in', result: 'sharp' });
  add(f, 'feComposite', { in: 'sharp', in2: 'inner', operator: 'over' });
  svgDefs().append(f);
  filters.set(key, id);
  if (filters.size > 40) { // pas de fuite si les tailles changent beaucoup
    const [oldKey, oldId] = filters.entries().next().value;
    filters.delete(oldKey);
    document.getElementById(oldId)?.remove();
  }
  return id;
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
    if (p.offsetHeight > TALL) {
      if (lens) { lens.remove(); p.classList.remove('has-lens'); }
      continue;
    }
    if (!lens) {
      lens = document.createElement('div');
      lens.className = 'lens';
      lens.setAttribute('aria-hidden', 'true');
      lens.innerHTML = '<i class="l-sky"></i><i class="l-stars"></i><i class="l-clouds"></i><i class="l-moon"></i><i class="l-roofs"></i>';
      p.classList.add('has-lens');
      ro.observe(lens);
      watched.add(lens);
    }
    if (p.firstElementChild !== lens) p.prepend(lens); // les sélecteurs CSS l'attendent en premier
    const box = lens.getBoundingClientRect(); // arrondi au-dessus : pas de liseré hors filtre
    const w = Math.ceil(box.width - 0.01), h = Math.ceil(box.height - 0.01);
    if (!w || !h) continue;
    const r = Math.min(parseFloat(getComputedStyle(p).borderTopLeftRadius) || 0, w / 2, h / 2);
    const id = filterFor(w, h, Math.round(r));
    if (lens.dataset.f !== id) { lens.style.filter = `url(#${id})`; lens.dataset.f = id; }
    align(lens.querySelector('.l-clouds'));
    const [x, y] = pagePos(lens);
    setVar(lens, '--lx', `${x - sx}px`);
    setVar(lens, '--ly', `${y - sy}px`);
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
