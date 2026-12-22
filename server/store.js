import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { rid } from './game.js';

export const DATA = path.resolve(process.env.DATA_DIR || './data');
for (const d of ['', 'photos', 'games', 'live', 'art']) fs.mkdirSync(path.join(DATA, d), { recursive: true });

export function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJSON(file, obj) {
  const p = path.join(DATA, file);
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, p);
}

// ---------------------------------------------------------------- profils

let profiles = readJSON('profiles.json', []);
const saveProfiles = () => writeJSON('profiles.json', profiles);

export const norm = (s) => String(s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  .replace(/[^a-z0-9' -]/g, '').replace(/\s+/g, ' ').trim();

export const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);

function lev(a, b) {
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[m][n];
}

// ---------------------------------------------------------------- propriété d'un profil
// Chaque profil a un secret aléatoire, gardé dans le navigateur du joueur ; le serveur n'en garde que l'empreinte.
// Un profil créé avant ce système n'a pas d'empreinte : le premier qui agit dessus reçoit son secret.

const hashSecret = (s) => crypto.createHash('sha256').update(String(s)).digest();

// 'ok' : bon secret ; 'new' : profil sans secret (à attribuer) ; 'bad' : secret absent ou faux
export function ownership(p, secret) {
  if (!p.secretHash) return 'new';
  if (!secret || typeof secret !== 'string' || secret.length > 200) return 'bad';
  const want = Buffer.from(p.secretHash, 'hex');
  return crypto.timingSafeEqual(hashSecret(secret), want) ? 'ok' : 'bad';
}

// Nouveau secret (remplace l'ancien) : renvoyé une seule fois à l'appelant
export function issueSecret(p) {
  const secret = crypto.randomBytes(24).toString('base64url');
  p.secretHash = hashSecret(secret).toString('hex');
  saveProfiles();
  return secret;
}

// Remet le profil sans propriétaire : le prochain qui agit dessus le reçoit (reprise par l'admin)
export function clearOwner(id) {
  const p = getProfile(id);
  if (!p) return false;
  delete p.secretHash;
  saveProfiles();
  return true;
}

export const publicProfile = (p) => p && { id: p.id, name: p.name, photo: p.photo ? `/photos/${p.id}.jpg?v=${p.photo}` : null };
export const getProfile = (id) => profiles.find((p) => p.id === id) || null;
export const allProfiles = () => profiles;

export function matchName(q) {
  const n = norm(q);
  if (!n) return { exact: [], close: [] };
  const real = profiles.filter((p) => !p.test);
  const exact = real.filter((p) => norm(p.name) === n);
  const first = n.split(' ')[0];
  const close = real.filter((p) => {
    if (exact.includes(p)) return false;
    const m = norm(p.name);
    const mf = m.split(' ')[0];
    if (n.length >= 2 && (m.startsWith(n) || mf === first)) return true;
    const tol = first.length >= 6 ? 2 : first.length >= 3 ? 1 : 0;
    return tol > 0 && lev(mf, first) <= tol;
  });
  return { exact: exact.map(publicProfile), close: close.slice(0, 6).map(publicProfile) };
}

export function createProfile(rawName) {
  const name = cleanName(rawName);
  if (name.length < 2) throw Object.assign(new Error('Prénom trop court.'), { status: 400, expose: true });
  if (profiles.length >= 2000) throw Object.assign(new Error('Trop de profils.'), { status: 400, expose: true });
  const p = { id: rid(8), name, photo: null, createdAt: Date.now(), seenAt: Date.now() };
  profiles.push(p);
  saveProfiles();
  return p;
}

// Profils des parties de test : réutilisés d'un test à l'autre, jamais proposés aux vrais joueurs.
export function testProfile(name) {
  let p = profiles.find((x) => x.test && x.name === name);
  if (!p) {
    p = { id: rid(8), name, photo: null, test: true, createdAt: Date.now(), seenAt: Date.now() };
    profiles.push(p);
    saveProfiles();
  }
  return p;
}

export function renameProfile(id, rawName) {
  const p = getProfile(id);
  const name = cleanName(rawName);
  if (!p || name.length < 2) throw Object.assign(new Error('Prénom invalide.'), { status: 400, expose: true });
  p.name = name;
  saveProfiles();
  return p;
}

export function touchProfile(id) {
  const p = getProfile(id);
  if (p) { p.seenAt = Date.now(); saveProfiles(); }
}

const MAGIC = [[0xff, 0xd8, 0xff], [0x89, 0x50, 0x4e, 0x47], [0x52, 0x49, 0x46, 0x46]];

export function setPhoto(id, buf) {
  const p = getProfile(id);
  if (!p) throw Object.assign(new Error('Profil introuvable.'), { status: 404, expose: true });
  if (!buf?.length || buf.length > 600_000) throw Object.assign(new Error('Photo trop lourde.'), { status: 400, expose: true });
  if (!MAGIC.some((m) => m.every((b, i) => buf[i] === b))) throw Object.assign(new Error('Format de photo non reconnu.'), { status: 400, expose: true });
  fs.writeFileSync(path.join(DATA, 'photos', `${p.id}.jpg`), buf);
  p.photo = Date.now();
  saveProfiles();
  return p;
}

export function removePhoto(id) {
  const p = getProfile(id);
  if (!p) return null;
  fs.rmSync(path.join(DATA, 'photos', `${p.id}.jpg`), { force: true });
  p.photo = null;
  saveProfiles();
  return p;
}

export const photoPath = (id) => (/^[\w-]{6,20}$/.test(id) ? path.join(DATA, 'photos', `${id}.jpg`) : null);

// ---------------------------------------------------------------- historique des parties

let history = null;
export function games() {
  if (!history) {
    history = [];
    for (const f of fs.readdirSync(path.join(DATA, 'games'))) {
      if (f.endsWith('.json')) {
        const g = readJSON(`games/${f}`, null);
        if (g) history.push(g);
      }
    }
    history.sort((a, b) => a.endedAt - b.endedAt);
  }
  return history;
}

export function saveGame(summary) {
  writeJSON(`games/${summary.id}.json`, summary);
  games().push(summary);
}

// ---------------------------------------------------------------- parties en cours (survivent à un redémarrage)

export function saveLive(g) {
  const { undo, ...rest } = g;
  const players = rest.players.map(({ connected, ...p }) => p);
  writeJSON(`live/${g.code}.json`, { ...rest, players, undo: undo.slice(-15) });
}

export function dropLive(code) {
  fs.rmSync(path.join(DATA, 'live', `${code}.json`), { force: true });
}

export function loadLive() {
  const out = [];
  for (const f of fs.readdirSync(path.join(DATA, 'live'))) {
    const g = readJSON(`live/${f}`, null);
    if (g && Date.now() - (g.updatedAt || g.createdAt) < 12 * 3600e3) out.push(g);
    else fs.rmSync(path.join(DATA, 'live', f), { force: true });
  }
  return out;
}

// ---------------------------------------------------------------- ouverture

let config = readJSON('config.json', { open: false, closesAt: null });
export const getConfig = () => config;
export function setConfig(c) {
  config = { ...config, ...c };
  writeJSON('config.json', config);
}

// ---------------------------------------------------------------- illustrations ajoutées par l'admin (hors dépôt git)

const ART_KEY = /^(?:[A-Z][A-Z0-9]|back)(?:_s)?$/; // _s : version réduite pour les vignettes
const bad = (msg) => Object.assign(new Error(msg), { status: 400, expose: true });

// Type et dimensions d'une image PNG, JPEG ou WebP, sans dépendance.
export function imageInfo(b) {
  if (b.length > 30 && b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return { ext: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) { i++; continue; }
      const mk = b[i + 1];
      if (mk >= 0xc0 && mk <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mk)) return { ext: 'jpg', h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      i += 2 + b.readUInt16BE(i + 2);
    }
    return null;
  }
  if (b.length > 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const c = b.toString('ascii', 12, 16);
    if (c === 'VP8X') return { ext: 'webp', w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (c === 'VP8 ') return { ext: 'webp', w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (c === 'VP8L') { const n = b.readUInt32LE(21); return { ext: 'webp', w: 1 + (n & 0x3fff), h: 1 + ((n >> 14) & 0x3fff) }; }
  }
  return null;
}

const ART_FILE = 'art.json';
export const artList = () => readJSON(ART_FILE, {});

export function setArt(key, buf) {
  if (!ART_KEY.test(key)) throw bad('Clé de carte inconnue.');
  if (!buf?.length || buf.length > 3_000_000) throw bad('Image vide ou trop lourde (3 Mo max).');
  const info = imageInfo(buf);
  if (!info || !info.w || !info.h) throw bad('Format non reconnu : PNG, JPEG ou WebP.');
  for (const e of ['png', 'jpg', 'webp']) fs.rmSync(path.join(DATA, 'art', `${key}.${e}`), { force: true });
  fs.writeFileSync(path.join(DATA, 'art', `${key}.${info.ext}`), buf);
  const list = artList();
  list[key] = { ext: info.ext, w: info.w, h: info.h, v: Date.now() };
  writeJSON(ART_FILE, list);
  return list[key];
}

export function removeArt(key) {
  const list = artList();
  if (!list[key]) return false;
  fs.rmSync(path.join(DATA, 'art', `${key}.${list[key].ext}`), { force: true });
  delete list[key];
  writeJSON(ART_FILE, list);
  return true;
}

export function artPath(key) {
  const a = ART_KEY.test(key) && artList()[key];
  return a ? path.join(DATA, 'art', `${key}.${a.ext}`) : null;
}
