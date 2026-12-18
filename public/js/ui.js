import { h, render, Fragment } from '/vendor/preact.js';
import { useEffect, useState, useRef, useMemo, useLayoutEffect, useErrorBoundary } from '/vendor/hooks.js';
import htm from '/vendor/htm.js';
import { ROLES } from '/shared/roles.js';
import { initials, fmt, tick } from './lib.js';

export const html = htm.bind(h);
export { ROLES };

// ---------------------------------------------------------------- icônes (traits simples)

const I = {
  crown: 'M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z',
  heart: 'M12 20s-7-4.4-9.3-8.6C1 8 2.7 4.5 6.2 4.5c2 0 3.2 1.1 3.8 2.1.6-1 1.8-2.1 3.8-2.1 3.5 0 5.2 3.5 3.5 6.9C19 15.6 12 20 12 20z',
  phone: 'M8 2h8a2 2 0 012 2v16a2 2 0 01-2 2H8a2 2 0 01-2-2V4a2 2 0 012-2zm3 17h2',
  nophone: 'M8 2h8a2 2 0 012 2v16a2 2 0 01-2 2H8a2 2 0 01-2-2V4a2 2 0 012-2zM4 4l16 16',
  check: 'M4 12.5l5 5L20 6.5',
  x: 'M6 6l12 12M18 6L6 18',
  up: 'M12 19V5M5 12l7-7 7 7',
  down: 'M12 5v14M5 12l7 7 7-7',
  menu: 'M4 7h16M4 12h16M4 17h16',
  back: 'M15 5l-7 7 7 7',
  undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3',
  moon: 'M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z',
  sun: 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6L4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 17a5 5 0 100-10 5 5 0 000 10z',
  skull: 'M12 3a8 8 0 00-8 8c0 2.6 1.3 4.6 3 5.8V20h10v-3.2c1.7-1.2 3-3.2 3-5.8a8 8 0 00-8-8zM9 12h.01M15 12h.01M10 20v-2M14 20v-2',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zm10 3a3 3 0 100-6 3 3 0 000 6z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  users: 'M16 19v-1a4 4 0 00-4-4H7a4 4 0 00-4 4v1M9.5 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM21 19v-1a4 4 0 00-3-3.9M15.5 3.2a3.5 3.5 0 010 6.6',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-2.7 1.1V21a2 2 0 01-4 0v-.1a1.6 1.6 0 00-2.7-1.1l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.6 1.6 0 00-1.1-2.7H3a2 2 0 010-4h.1a1.6 1.6 0 001.1-2.7l-.1-.1a2 2 0 112.8-2.8l.1.1a1.6 1.6 0 002.7-1.1V3a2 2 0 014 0v.1a1.6 1.6 0 002.7 1.1l.1-.1a2 2 0 112.8 2.8l-.1.1a1.6 1.6 0 001.1 2.7H21a2 2 0 010 4h-.1a1.6 1.6 0 00-1.5 1z',
  share: 'M4 12v7a2 2 0 002 2h12a2 2 0 002-2v-7M16 6l-4-4-4 4M12 2v14',
  camera: 'M4 7h3l2-3h6l2 3h3a1 1 0 011 1v11a1 1 0 01-1 1H4a1 1 0 01-1-1V8a1 1 0 011-1zm8 10a4 4 0 100-8 4 4 0 000 8z',
  plus: 'M12 5v14M5 12h14',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  book: 'M4 4h6a3 3 0 013 3v13a2 2 0 00-2-2H4zM20 4h-6a3 3 0 00-3 3v13a2 2 0 012-2h7z',
};
export const Icon = ({ n, size = 22, fill = false }) => html`<svg width=${size} height=${size} viewBox="0 0 24 24" aria-hidden="true" fill=${fill ? 'currentColor' : 'none'} stroke=${fill ? 'none' : 'currentColor'} stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d=${I[n]} /></svg>`;

// ---------------------------------------------------------------- avatars et cartes

export function Avatar({ p, size = '', dead, badge, label }) {
  const isDead = dead ?? (p && p.alive === false);
  return html`<span class=${`av ${size} ${isDead ? 'dead' : ''}`} role=${label ? 'img' : null} aria-label=${label || null}>
    ${p?.photo ? html`<img src=${p.photo} alt="" loading="lazy" />` : initials(p?.name)}
    ${badge ? html`<span class="badge">${badge}</span>` : null}
  </span>`;
}

export const campOf = (k) => (ROLES[k]?.camp === 'L' ? 'L' : ROLES[k]?.camp === 'S' ? 'S' : 'V');
const CAMP = { V: 'Village', L: 'Loups-Garous', S: 'Solitaire' };

// Illustrations ajoutées sur le serveur (/api/status), sinon les cartes dessinées.
let ART = {};
export const setArt = (a) => { ART = a || {}; };
export const artSrc = (k, small) => {
  const a = (small && ART[`${k}_s`]) ? `${k}_s` : ART[k] ? k : null;
  return a ? `/art/${a}?v=${ART[a].v}` : `/cards/${k}.svg`;
};
const artCls = (k) => (ART[k] ? 'art custom' : 'art');

export function RoleCard({ role }) {
  const r = ROLES[role];
  if (!r) return null;
  return html`<div class=${`card ${campOf(role)}`}>
    <div class=${artCls(role)}><img src=${artSrc(role)} alt="" /></div>
    <div class="label"><b class=${r.name.length > 15 ? 'long' : ''}>${r.name}</b><i>${CAMP[campOf(role)]}</i></div>
  </div>`;
}

export function CardBack({ hint }) {
  return html`<div class="card"><div class=${artCls('back')}><img src=${artSrc('back')} alt="" /></div>${hint ? html`<div class="tap-hint">${hint}</div>` : null}</div>`;
}

export function FlipCard({ role, flipped, onFlip, hint = 'Touche pour retourner ta carte' }) {
  return html`<button class=${`card3d ${flipped ? 'flipped' : ''}`} style="border:0;background:none;padding:0;display:block;cursor:pointer"
    onClick=${onFlip} aria-label=${flipped ? `Ta carte : ${ROLES[role]?.name}. Touche pour la cacher.` : 'Retourner ta carte'}>
    <div class="inner">
      <div class="backf"><${CardBack} hint=${hint} /></div>
      <div class="face"><${RoleCard} role=${role} /></div>
    </div>
  </button>`;
}

export const MiniCard = ({ role, cls = '' }) => html`<div class=${`mini ${campOf(role)} ${ART[role] ? 'custom' : ''} ${cls}`}><img src=${artSrc(role, true)} alt=${ROLES[role]?.name || ''} loading="lazy" /></div>`;

// ---------------------------------------------------------------- choix de joueurs

export function PickGrid({ players, targets, selected = [], onToggle, tags = {}, counts = {}, label = 'Choisir', mine }) {
  return html`<div class="grid" role="group" aria-label=${label}>
    ${players.map((p) => {
      const can = !targets || targets.includes(p.id);
      const on = selected.includes(p.id);
      return html`<button class="pick" aria-pressed=${on} disabled=${!can} onClick=${() => can && onToggle(p.id)}
        aria-label=${`${p.name}${p.id === mine ? ' (toi)' : ''}${on ? ', choisi' : ''}`}>
        ${counts[p.id] ? html`<span class="count">${counts[p.id]}</span>` : null}
        ${tags[p.id]?.length ? html`<span class="tags">${tags[p.id].map((t) => html`<${Avatar} p=${t} size="sm" />`)}</span>` : null}
        <${Avatar} p=${p} />
        <span>${p.name}${p.id === mine ? ' (toi)' : ''}</span>
      </button>`;
    })}
  </div>`;
}

// ---------------------------------------------------------------- chrono

export function useNow(ms = 250) {
  const [now, set] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => set(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

export function timeLeft(t, now) {
  if (!t) return 0;
  const ms = t.left != null ? t.left : t.endsAt - now;
  return Math.max(0, Math.ceil(ms / 1000));
}

export function Timer({ t, small, sound = true }) {
  const now = useNow(250);
  const left = timeLeft(t, now);
  const last = useRef(null);
  useEffect(() => {
    if (!sound || !t || t.left != null) return;
    if (left !== last.current && left > 0 && left <= 10) tick(left <= 3);
    last.current = left;
  }, [left]);
  if (!t) return null;
  const R = 70, C = 2 * Math.PI * R;
  const frac = t.dur ? Math.min(1, left / t.dur) : 0;
  return html`<div class=${`timer ${small ? 'small' : ''} ${left <= 10 ? 'low' : ''}`} role="timer" aria-label=${`Temps restant ${fmt(left)}${t.left != null ? ', en pause' : ''}`}>
    <svg viewBox="0 0 160 160"><circle class="track" cx="80" cy="80" r=${R} /><circle class="bar" cx="80" cy="80" r=${R} stroke-dasharray=${C} stroke-dashoffset=${C * (1 - frac)} /></svg>
    <div class="val">${t.left != null ? 'Pause' : fmt(left)}</div>
  </div>`;
}

// ---------------------------------------------------------------- feuilles et toasts

// Rendu dans <body> : un ancêtre avec backdrop-filter ou transform piège les position:fixed (feuille coupée, impossible à faire défiler).
function Portal({ children }) {
  const host = useMemo(() => document.createElement('div'), []);
  useLayoutEffect(() => {
    document.body.appendChild(host);
    return () => { render(null, host); host.remove(); };
  }, []);
  useLayoutEffect(() => { render(h(Fragment, null, children), host); });
  return null;
}

export function Sheet({ open, onClose, title, children }) {
  useEffect(() => {
    if (!open) return;
    const k = (e) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open]);
  if (!open) return null;
  return html`<${Portal}><div class="sheet-bg" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label=${title}>
      <div class="grab"></div>
      <div class="row between" style="margin-bottom:8px"><h2 style="margin:0">${title}</h2><button class="btn small ghost" onClick=${onClose} aria-label="Fermer"><${Icon} n="x" /></button></div>
      ${children}
    </div><//>`;
}

// Un écran qui plante laisserait des morceaux d'interface orphelins : on affiche un message et on réessaie à la mise à jour suivante (k).
export function Safe({ k, children }) {
  const [err, reset] = useErrorBoundary((e) => console.error(e));
  useEffect(() => { if (err) reset(); }, [k]);
  if (err) {
    return html`<div class="panel stack center" style="margin-top:18vh">
      <h2>Petit bug d'affichage</h2>
      <p class="mut small">${String(err?.message || err)}</p>
      <button class="btn big gold" onClick=${reset}>Réessayer</button>
      <button class="linkbtn" onClick=${() => location.reload()}>Recharger la page</button>
    </div>`;
  }
  return children;
}

let toastSet = null;
export function toast(msg, bad = false) { toastSet?.({ msg, bad, id: Date.now() }); }
export function Toasts() {
  const [t, set] = useState(null);
  toastSet = set;
  useEffect(() => { if (!t) return; const x = setTimeout(() => set(null), 3200); return () => clearTimeout(x); }, [t?.id]);
  return t ? html`<div class=${`toast ${t.bad ? 'bad' : ''}`} role="status" aria-live="polite">${t.msg}</div>` : null;
}

export async function run(fn, okMsg) {
  try {
    const r = await fn();
    if (okMsg) toast(okMsg);
    return r;
  } catch (e) {
    toast(e.message || 'Erreur', true);
    return null;
  }
}

// Infos des rôles en jeu, pour les joueurs qui débutent.
export function CompSheet({ comp, open, onClose }) {
  const keys = Object.keys(comp || {}).filter((k) => comp[k]);
  return html`<${Sheet} open=${open} onClose=${onClose} title="Rôles en jeu">
    <div class="stack">
      ${[...keys, 'VI'].map((k) => html`<div class="row" style="align-items:flex-start;gap:14px">
        <div style="width:72px;flex:none"><${MiniCard} role=${k} /></div>
        <div><b style="font-family:var(--title)">${ROLES[k].name}${k === 'LG' && comp.LG > 1 ? ` x${comp.LG}` : ''}${ROLES[k].q ? ` x${ROLES[k].q}` : ''}</b><p class="mut small" style="margin:4px 0 0">${ROLES[k].desc}</p></div>
      </div>`)}
    </div>
  <//>`;
}

export function Top({ title, back, right }) {
  return html`<div class="top">
    ${back ? html`<button class="btn small ghost" onClick=${back} aria-label="Retour"><${Icon} n="back" /></button>` : null}
    <div class="title">${title}</div>${right || null}
  </div>`;
}
