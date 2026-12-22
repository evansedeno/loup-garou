// ---------------------------------------------------------------- stockage local

// Page de test : chaque téléphone simulé (?slot=N) a son propre stockage.
const params = new URLSearchParams(location.search);
export const SLOT = /^\d{1,2}$/.test(params.get('slot') || '') ? params.get('slot') : null;
export const NS = SLOT ? `lg.t${SLOT}.` : 'lg.';
let muted = params.get('mute') === '1';
export const setMuted = (m) => { muted = m; };

const LS = {
  get(k, d = null) { try { const v = localStorage.getItem(NS + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { v == null ? localStorage.removeItem(NS + k) : localStorage.setItem(NS + k, JSON.stringify(v)); } catch { /* navigation privée */ } },
};
export const local = {
  profile: () => LS.get('profile'),
  setProfile: (p) => LS.set('profile', p),
  // Secrets de profil, un par profil : « Ce n'est pas moi » ne fait pas perdre le secret du profil quitté
  secret: (id) => (id ? LS.get('secrets', {})[id] || null : null),
  setSecret: (id, s) => LS.set('secrets', { ...LS.get('secrets', {}), [id]: s }),
  session: () => LS.get('session'),
  setSession: (s) => LS.set('session', s),
  narratorPrefs: () => LS.get('prefs', {}),
  glass: () => { const g = LS.get('verre'); return ['tint', 'frost', 'clear'].includes(g) ? g : 'tint'; },
  setGlass: (g) => LS.set('verre', g),
  setNarratorPrefs: (p) => LS.set('prefs', p),
};

// ---------------------------------------------------------------- API

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function api(path, { method = 'GET', body, raw, type } = {}) {
  let res;
  const secret = local.secret(local.profile()?.id);
  try {
    res = await fetch(path, {
      method,
      headers: { ...(raw ? { 'Content-Type': type || 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {}), ...(secret ? { 'X-Profile-Secret': secret } : {}) },
      body: raw || (body ? JSON.stringify(body) : undefined),
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'Pas de connexion au serveur.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* corps vide */ }
  if (!res.ok) throw new ApiError(res.status, data?.error || 'Erreur du serveur.');
  return data;
}

export const act = (s, type, extra = {}) => api('/api/act', { method: 'POST', body: { code: s.code, token: s.token, type, ...extra } });

// Temps réel par SSE, avec relance et repli sur des requêtes si le flux se tait.
export function connect(s, onView, onGone) {
  let es = null;
  let stopped = false;
  let last = Date.now();
  const url = `/api/stream?code=${encodeURIComponent(s.code)}&token=${encodeURIComponent(s.token)}`;
  const refresh = async () => {
    try { onView(await api(`/api/view?code=${s.code}&token=${encodeURIComponent(s.token)}`)); last = Date.now(); } catch (e) { if (e.status === 401 || e.status === 404 || e.status === 403) onGone(e); }
  };
  const open = () => {
    if (stopped) return;
    es?.close();
    es = new EventSource(url);
    es.onmessage = (e) => { last = Date.now(); try { onView(JSON.parse(e.data)); } catch { /* message incomplet */ } };
    es.addEventListener('closed', (e) => { stopped = true; es.close(); onGone({ status: 410, reason: JSON.parse(e.data || '{}').reason }); });
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) setTimeout(open, 2000); };
  };
  const watch = setInterval(() => { if (Date.now() - last > 25000) { refresh(); open(); } }, 8000);
  const vis = () => { if (document.visibilityState === 'visible') { refresh(); open(); } };
  document.addEventListener('visibilitychange', vis);
  open();
  refresh();
  return () => { stopped = true; es?.close(); clearInterval(watch); document.removeEventListener('visibilitychange', vis); };
}

// ---------------------------------------------------------------- son, vibration, écran allumé

const SOUNDS = ['nuit', 'jour', 'mort', 'gong', 'ours', 'tir', 'maire', 'victoire', 'victoireLoups', 'idiot'];
let ctx = null;
const buffers = {};
let unlocked = false;

export function unlockAudio() {
  if (unlocked) return;
  unlocked = true;
  try {
    // Le son passe même si l'iPhone est en mode silencieux.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
  } catch { /* non pris en charge */ }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const b = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = b; src.connect(ctx.destination); src.start(0);
    ctx.resume();
  } catch { ctx = null; }
  for (const k of SOUNDS) load(k);
}

async function load(k) {
  if (!ctx || buffers[k]) return;
  try {
    const r = await fetch(`/sfx/${k}.mp3`);
    const data = await r.arrayBuffer();
    buffers[k] = await new Promise((ok, ko) => ctx.decodeAudioData(data, ok, ko));
  } catch { /* son manquant */ }
}

// Les sons d'annonce se suivent au lieu de se superposer (le coq, puis la mort).
let busyUntil = 0;
export function play(k, volume = 1, { queue = false } = {}) {
  if (!ctx || !buffers[k] || muted) return;
  if (ctx.state === 'suspended') ctx.resume();
  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  gain.gain.value = volume;
  src.buffer = buffers[k];
  src.connect(gain).connect(ctx.destination);
  const at = queue ? Math.max(ctx.currentTime, busyUntil) : ctx.currentTime;
  src.start(at);
  if (queue) busyUntil = at + buffers[k].duration + 0.2;
}

export function tick(high = false) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'square';
  o.frequency.value = high ? 1320 : 880;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.18, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + 0.08);
}

const heard = new Set((() => { try { return JSON.parse(sessionStorage.getItem(`${NS}fx`) || '[]'); } catch { return []; } })());
// Les ids d'effets repartent de 1 à chaque partie : on les range par code de partie.
export function playFx(list = [], scope = '') {
  for (const f of list) {
    const id = `${scope}:${f.id}`;
    if (heard.has(id)) continue;
    heard.add(id);
    play(f.key, 1, { queue: true });
  }
  try { sessionStorage.setItem(`${NS}fx`, JSON.stringify([...heard].slice(-60))); } catch { /* plein */ }
}

export const canVibrate = () => typeof navigator.vibrate === 'function';
export function buzz(pattern = [220, 90, 220]) {
  try { if (canVibrate()) navigator.vibrate(pattern); } catch { /* refusé */ }
}

let lock = null;
let wantLock = false;
export async function keepAwake(on = true) {
  wantLock = on;
  try {
    if (on && 'wakeLock' in navigator && (!lock || lock.released)) lock = await navigator.wakeLock.request('screen');
    if (!on && lock) { await lock.release(); lock = null; }
  } catch { /* refusé ou non pris en charge */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && wantLock) keepAwake(true); });

// ---------------------------------------------------------------- photos

// Recadre en carré et réduit avant l'envoi : un portrait léger suffit.
export async function squarePhoto(file, size = 480) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    c.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
    return await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const initials = (n) => String(n || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
export const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
