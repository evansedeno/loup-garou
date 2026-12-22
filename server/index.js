import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as G from './game.js';
import * as S from './store.js';
import { profileStats, leaderboard } from './stats.js';

const PORT = +process.env.PORT || 3000;
const ADMIN = process.env.LG_ADMIN_TOKEN || '';
const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MAX_GAMES = 8;
const GRACE = 3 * 3600e3; // une partie en cours peut finir après l'heure de fermeture

const games = new Map();
for (const g of S.loadLive()) games.set(g.code, g);

// ---------------------------------------------------------------- utilitaires HTTP

const SEC = {
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'geolocation=(), microphone=(), payment=()',
  'X-Frame-Options': 'SAMEORIGIN',
};
// Un 404 ne doit pas rester en cache chez Cloudflare après un déploiement.
const NO_STORE = { ...SEC, 'Cache-Control': 'no-store' };
const CSP = "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; this.expose = true; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC });
  res.end(JSON.stringify(obj));
}

function readBody(req, max = 16384) {
  return new Promise((ok, ko) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { ko(new HttpError(413, 'Envoi trop lourd.')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => ok(Buffer.concat(chunks)));
    req.on('error', ko);
  });
}
async function readJson(req) {
  const b = await readBody(req);
  try { return JSON.parse(b.toString() || '{}'); } catch { return fail(400, 'Requête invalide.'); }
}

const ipOf = (req) => String(req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '?').trim();

const buckets = new Map();
function limit(key, max, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now > b.reset) { b = { n: 0, reset: now + windowMs }; buckets.set(key, b); }
  b.n += 1;
  if (b.n > max) fail(429, 'Trop de tentatives, réessaie dans un moment.');
}

const same = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// ---------------------------------------------------------------- ouverture / fermeture

function gate() {
  if (!ADMIN) return { open: true, newGames: true, closesAt: null };
  const c = S.getConfig();
  if (!c.open) return { open: false, newGames: false, closesAt: null };
  return { open: true, newGames: !c.closesAt || Date.now() < c.closesAt, closesAt: c.closesAt };
}
// Connecté sur /ouverture, l'admin peut jouer et tester même quand le jeu est fermé.
function status(req) {
  let st = gate();
  const admin = !!(req && adminSession(req));
  if (!st.open && !admin) return st;
  if (!st.open) st = { open: true, newGames: true, closesAt: null };
  const art = {};
  for (const [k, a] of Object.entries(S.artList())) art[k] = { v: a.v, w: a.w, h: a.h };
  return { ...st, art, ...(admin ? { admin: true } : {}) };
}
const requireOpen = (req) => { if (!gate().open && !adminSession(req)) fail(403, 'Le jeu est fermé pour le moment.'); };

function closeAll() {
  S.setConfig({ open: false, closesAt: null });
  for (const g of games.values()) dropGame(g, 'closed');
}

setInterval(() => {
  const c = S.getConfig();
  if (!ADMIN || !c.open || !c.closesAt || Date.now() < c.closesAt) return;
  const playing = [...games.values()].some((g) => g.phase === 'deal' || g.phase === 'play');
  if (!playing || Date.now() > c.closesAt + GRACE) closeAll();
}, 30_000).unref();

// ---------------------------------------------------------------- page d'ouverture (/ouverture, mot de passe)

const PASS_HASH = process.env.LG_PASSWORD_HASH || ''; // scrypt$sel$hash en base64
const SESSION_MS = 12 * 3600e3;
const adminSessions = new Map(); // jeton -> expiration

const gameList = () => [...games.values()].map((g) => ({
  code: g.code, phase: g.phase, players: g.players.length, narrator: g.narrator.name, n: g.n, d: g.d,
  startedAt: g.startedAt, connected: g.players.filter((x) => x.connected).length,
}));

function checkPassword(pw) {
  const [alg, salt, hash] = PASS_HASH.split('$');
  if (alg !== 'scrypt' || !salt || !hash || typeof pw !== 'string' || !pw || pw.length > 200) return false;
  const want = Buffer.from(hash, 'base64');
  return crypto.timingSafeEqual(crypto.scryptSync(pw, Buffer.from(salt, 'base64'), want.length), want);
}

const cookie = (req, name) => {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
};
const sessionCookie = (t, age) => `lg_admin=${t}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
function adminSession(req) {
  const t = cookie(req, 'lg_admin');
  return t && adminSessions.get(t) > Date.now() ? t : null;
}

const TEST_NAMES = ['Alice', 'Bruno', 'Chloé', 'David', 'Emma', 'Farid', 'Gaëlle', 'Hugo', 'Inès', 'Jules', 'Karim', 'Léa', 'Malo', 'Nina', 'Oscar', 'Paula'];

// Partie de test : un meneur et des joueurs fictifs, hors statistiques, pour la page /test.
function testGame(n) {
  for (const old of games.values()) if (old.test) dropGame(old, 'closed');
  if (games.size >= MAX_GAMES) fail(503, 'Trop de parties en cours.');
  const nar = S.testProfile('Meneur test');
  const g = G.createGame({ code: newCode(), mode: 'multi', narrator: { profileId: nar.id, name: nar.name } });
  g.test = true;
  games.set(g.code, g);
  const players = TEST_NAMES.slice(0, n).map((name, i) => {
    const prof = S.testProfile(name);
    const pl = G.addPlayer(g, { profileId: prof.id, name: prof.name, photo: null, phone: true });
    return { slot: i + 1, profile: pub(prof), session: { code: g.code, token: pl.token, pid: pl.id, as: 'player' } };
  });
  changed(g);
  return { code: g.code, narrator: { slot: 0, profile: pub(nar), session: { code: g.code, token: g.narrator.token, as: 'narrator' } }, players };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ouverture(req, res, p, ip) {
  const origin = req.headers.origin;
  if (req.method !== 'GET' && origin && origin !== `https://${req.headers.host}` && origin !== `http://${req.headers.host}`) fail(403, 'Requête refusée.');
  const state = () => send(res, 200, { ...gate(), games: gameList() });

  if (p === '/api/ouverture/login' && req.method === 'POST') {
    limit(`login:${ip}`, 6, 15 * 60e3);
    limit('login:all', 300, 3600e3);
    if (!PASS_HASH) fail(503, "L'ouverture par mot de passe n'est pas configurée.");
    const { password, website } = await readJson(req);
    // website : champ invisible, seuls les robots le remplissent
    if (website || !checkPassword(password)) {
      console.warn(`ouverture : mot de passe refusé depuis ${ip}`);
      await sleep(800);
      fail(401, 'Mot de passe incorrect.');
    }
    const t = crypto.randomBytes(24).toString('base64url');
    adminSessions.set(t, Date.now() + SESSION_MS);
    res.setHeader('Set-Cookie', sessionCookie(t, SESSION_MS / 1000));
    return state();
  }

  const t = adminSession(req);
  if (!t) fail(401, 'Session expirée, entre le mot de passe.');
  if (p === '/api/ouverture/status' && req.method === 'GET') return state();
  if (p === '/api/ouverture/open' && req.method === 'POST') {
    const { hours } = await readJson(req);
    S.setConfig({ open: true, closesAt: Date.now() + Math.max(1, Math.min(24, +hours || 6)) * 3600e3 });
    return state();
  }
  if (p === '/api/ouverture/close' && req.method === 'POST') { closeAll(); return state(); }
  if (p === '/api/ouverture/test' && req.method === 'POST') {
    limit(`test:${ip}`, 30, 3600e3);
    const { players } = await readJson(req);
    return send(res, 200, testGame(Math.max(5, Math.min(16, players | 0 || 8))));
  }
  if (p === '/api/ouverture/logout' && req.method === 'POST') {
    adminSessions.delete(t);
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    return send(res, 200, { ok: true });
  }
  fail(404, 'Introuvable.');
}

// ---------------------------------------------------------------- temps réel

const subs = new Map(); // code -> Set<{res, pid, narrator, last}>
let sseCount = 0;
const sseByIp = new Map();
const pending = new Set();
const saveTimers = new Map();

function viewFor(g, sub) {
  if (sub.narrator) return G.narratorView(g);
  const p = G.byId(g, sub.pid);
  return p ? G.playerView(g, p) : { gone: true };
}

function pushOne(g, sub) {
  const json = JSON.stringify(viewFor(g, sub));
  if (json === sub.last) return;
  sub.last = json;
  sub.res.write(`data: ${json}\n\n`);
}

function changed(g) {
  if (g.phase === 'end' && !g.recorded && g.result && !g.test) {
    g.recorded = true;
    try { S.saveGame(G.summary(g)); } catch (e) { console.error('stats', e); }
  }
  if (!saveTimers.has(g.code)) {
    saveTimers.set(g.code, setTimeout(() => {
      saveTimers.delete(g.code);
      if (games.get(g.code) === g) S.saveLive(g);
    }, 400));
  }
  if (pending.has(g)) return;
  pending.add(g);
  setImmediate(() => {
    pending.delete(g);
    for (const sub of subs.get(g.code) || []) pushOne(g, sub);
  });
}

function dropGame(g, reason) {
  games.delete(g.code);
  S.dropLive(g.code);
  for (const sub of subs.get(g.code) || []) {
    sub.res.write(`event: closed\ndata: ${JSON.stringify({ reason })}\n\n`);
    sub.res.end();
  }
  subs.delete(g.code);
}

function setConnected(g, pid, delta) {
  const p = G.byId(g, pid);
  if (!p) return;
  p.links = Math.max(0, (p.links || 0) + delta);
  const was = !!p.connected;
  p.connected = p.links > 0;
  if (was !== p.connected) changed(g);
}

function openStream(req, res, g, who) {
  const ip = ipOf(req);
  if (sseCount >= 300 || (sseByIp.get(ip) || 0) >= 16) fail(429, 'Trop de connexions.');
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', ...SEC });
  res.write('retry: 2000\n\n');
  const sub = { res, pid: who.pid || null, narrator: !!who.narrator, last: null };
  if (!subs.has(g.code)) subs.set(g.code, new Set());
  subs.get(g.code).add(sub);
  sseCount += 1;
  sseByIp.set(ip, (sseByIp.get(ip) || 0) + 1);
  if (sub.pid) setConnected(g, sub.pid, 1);
  pushOne(g, sub);
  const hb = setInterval(() => res.write(': hb\n\n'), 20_000);
  req.on('close', () => {
    clearInterval(hb);
    subs.get(g.code)?.delete(sub);
    sseCount -= 1;
    sseByIp.set(ip, Math.max(0, (sseByIp.get(ip) || 1) - 1));
    if (sub.pid && games.get(g.code) === g) setConnected(g, sub.pid, -1);
  });
}

setInterval(() => {
  for (const g of games.values()) if (G.tick(g)) changed(g);
}, 1000).unref();

// Ménage : lobbies abandonnés et parties finies depuis longtemps.
setInterval(() => {
  const now = Date.now();
  for (const [t, exp] of adminSessions) if (now > exp) adminSessions.delete(t);
  for (const g of games.values()) {
    const idle = now - (g.updatedAt || g.createdAt);
    if ((g.phase === 'lobby' && idle > 3 * 3600e3) || (g.phase === 'end' && idle > 2 * 3600e3) || idle > 10 * 3600e3) dropGame(g, 'expired');
  }
}, 60_000).unref();

// ---------------------------------------------------------------- authentification dans une partie

function gameOf(code) {
  const g = games.get(String(code || ''));
  if (!g) fail(404, 'Partie introuvable. Vérifie le code.');
  return g;
}

function whoIs(g, token) {
  if (token && same(token, g.narrator.token)) return { narrator: true };
  const p = token && g.players.find((x) => same(x.token, token));
  if (!p) fail(401, 'Tu ne fais pas partie de cette partie.');
  return { pid: p.id, player: p };
}

function newCode() {
  for (let i = 0; i < 200; i++) {
    const c = String(crypto.randomInt(1000, 10000));
    if (!games.has(c)) return c;
  }
  return fail(503, 'Trop de parties en cours.');
}

const profileOr404 = (id) => S.getProfile(id) || fail(404, 'Profil introuvable.');
const pub = S.publicProfile;

// Preuve de propriété d'un profil : secret dans l'en-tête X-Profile-Secret.
// Renvoie une fonction à appeler APRÈS l'opération réussie : elle donne le secret à un profil qui n'en a pas encore.
function guard(req, prof) {
  const st = S.ownership(prof, req.headers['x-profile-secret']);
  if (st === 'bad') fail(403, 'Ce profil est lié à un autre téléphone. Rejoins une partie : le meneur pourra te débloquer.');
  return () => (st === 'new' ? { secret: S.issueSecret(prof) } : {});
}

// ---------------------------------------------------------------- actions de jeu

const PLAYER = {
  ready: (g, p) => G.markReady(g, p.id),
  pick: (g, p, a) => G.pick(g, p.id, a.targets),
  seen: (g, p) => G.seen(g, p.id),
  ip: (g, p, a) => G.confirmIP(g, p.id, a.yes),
  witch: (g, p, a) => G.witch(g, p.id, { save: a.save || null, kill: a.kill || null }),
  vote: (g, p, a) => G.castVote(g, p.id, a.target ?? null, !!a.lock),
  candidate: (g, p, a) => G.candidate(g, p.id, a.on),
  leave: (g, p) => G.removePlayer(g, p.id),
};

const NARRATOR = {
  comp: (g, a) => G.setComp(g, a),
  options: (g, a) => G.setOptions(g, a.options || {}),
  move: (g, a) => G.movePlayer(g, a.pid, a.dir > 0 ? 1 : -1),
  remove: (g, a) => G.removePlayer(g, a.pid),
  offline: (g, a) => {
    const prof = profileOr404(a.profileId);
    G.addPlayer(g, { profileId: prof.id, name: prof.name, photo: pub(prof).photo, phone: false });
  },
  // Joueurs fictifs pour tester seul : le meneur joue à leur place, la partie sort des statistiques.
  fakes: (g, a) => {
    const used = new Set(g.players.map((p) => p.name));
    const names = TEST_NAMES.filter((n) => !used.has(n)).slice(0, Math.max(1, Math.min(16, +a.count || 1)));
    if (!names.length) fail(400, 'Plus de joueurs de test disponibles.');
    for (const name of names) {
      const prof = S.testProfile(name);
      G.addPlayer(g, { profileId: prof.id, name: prof.name, phone: false, fake: true });
    }
    g.test = true;
  },
  start: (g) => G.startGame(g),
  next: (g, a) => G.next(g, { force: !!a.force }),
  undo: (g) => G.undo(g),
  dealNext: (g) => G.dealNext(g),
  pickFor: (g, a) => G.pick(g, 'meneur', a.targets, { asNarrator: true }),
  ipFor: (g, a) => G.confirmIP(g, null, a.yes, { asNarrator: true }),
  witchFor: (g, a) => G.witch(g, null, { save: a.save || null, kill: a.kill || null }, { asNarrator: true }),
  voteFor: (g, a) => {
    const p = G.byId(g, a.voter);
    if (!p || p.phone) fail(400, 'Ce joueur vote depuis son téléphone.');
    G.castVote(g, p.id, a.target ?? null, true);
  },
  candidateFor: (g, a) => G.candidate(g, a.pid, a.on),
  closeVote: (g) => G.closeVote(g),
  decide: (g, a) => G.decide(g, a.target || null),
  timer: (g, a) => {
    const secs = Math.max(10, Math.min(900, +a.secs || 60));
    if (a.op === 'start') G.startTimer(g, secs);
    else if (a.op === 'add') G.addTimer(g, Math.max(-600, Math.min(600, +a.secs || 30)));
    else if (a.op === 'pause') G.pauseTimer(g);
    else if (a.op === 'resume') G.resumeTimer(g);
    else G.stopTimer(g);
  },
  kill: (g, a) => G.manualKill(g, a.pid, !!a.alive),
  end: (g, a) => G.endNow(g, a.camp),
  rematch: (g) => G.rematch(g),
  takeover: (g, a) => {
    const t = g.takeover.find((x) => x.id === a.id);
    if (!t || t.state !== 'pending') fail(404, 'Demande introuvable.');
    if (a.accept) {
      // Sans place (arrivée depuis un autre téléphone) : on l'ajoute au salon. Sinon on lui rend sa place.
      const p = t.pid ? G.byId(g, t.pid) : G.addPlayer(g, { profileId: t.profileId, name: t.name, photo: pub(S.getProfile(t.profileId))?.photo, phone: true });
      p.token = G.rid(18);
      t.token = p.token;
      t.pid = p.id;
      // Le meneur a validé le nouveau téléphone : il reçoit un nouveau secret de profil, l'ancien ne vaut plus.
      const prof = S.getProfile(p.profileId);
      if (prof) t.secret = S.issueSecret(prof);
      t.state = 'ok';
      for (const sub of subs.get(g.code) || []) if (sub.pid === p.id) sub.res.end();
    } else t.state = 'no';
    G.touch(g);
  },
  close: (g) => dropGame(g, 'ended'),
};

// ---------------------------------------------------------------- routes

async function api(req, res, url) {
  const p = url.pathname;
  const ip = ipOf(req);
  limit(`api:${ip}`, 120, 10_000);
  let m;

  if (p === '/api/status') return send(res, 200, status(req));

  if (p.startsWith('/api/admin/')) {
    const auth = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!ADMIN || !same(auth, ADMIN)) { limit(`admin:${ip}`, 10, 60_000); fail(401, 'Accès refusé.'); }
    if (p === '/api/admin/open' && req.method === 'POST') {
      const { hours } = await readJson(req);
      const h = Math.max(1, Math.min(24, +hours || 6));
      S.setConfig({ open: true, closesAt: Date.now() + h * 3600e3 });
    } else if (p === '/api/admin/close' && req.method === 'POST') {
      closeAll();
    } else if ((m = p.match(/^\/api\/admin\/art\/(\w+)$/)) && req.method === 'PUT') {
      return send(res, 200, S.setArt(m[1], await readBody(req, 3_000_000)));
    } else if ((m = p.match(/^\/api\/admin\/art\/(\w+)$/)) && req.method === 'DELETE') {
      return send(res, 200, { removed: S.removeArt(m[1]) });
    } else if ((m = p.match(/^\/api\/admin\/profiles\/([\w-]+)\/reset$/)) && req.method === 'POST') {
      if (!S.clearOwner(m[1])) fail(404, 'Profil introuvable.');
    } else if (p === '/api/admin/art' && req.method === 'GET') {
      return send(res, 200, S.artList());
    } else if (p !== '/api/admin/status') fail(404, 'Introuvable.');
    return send(res, 200, { ...status(), games: gameList(), connections: sseCount, profiles: S.allProfiles().length, played: S.games().length });
  }

  if (p.startsWith('/api/ouverture/')) return ouverture(req, res, p, ip);

  requireOpen(req);

  if (p === '/api/profiles/match' && req.method === 'POST') {
    const { name } = await readJson(req);
    return send(res, 200, S.matchName(name));
  }
  if (p === '/api/profiles' && req.method === 'POST') {
    limit(`profile:${ip}`, 30, 3600e3);
    const { name } = await readJson(req);
    const prof = S.createProfile(name);
    return send(res, 200, { ...pub(prof), secret: S.issueSecret(prof) });
  }
  if ((m = p.match(/^\/api\/profiles\/([\w-]+)$/)) && req.method === 'GET') {
    const prof = profileOr404(m[1]);
    S.touchProfile(prof.id);
    return send(res, 200, pub(prof));
  }
  if ((m = p.match(/^\/api\/profiles\/([\w-]+)\/name$/)) && req.method === 'POST') {
    const { name } = await readJson(req);
    const done = guard(req, profileOr404(m[1]));
    return send(res, 200, { ...pub(S.renameProfile(m[1], name)), ...done() });
  }
  if ((m = p.match(/^\/api\/profiles\/([\w-]+)\/photo$/))) {
    const done = guard(req, profileOr404(m[1]));
    if (req.method === 'DELETE') return send(res, 200, { ...pub(S.removePhoto(m[1])), ...done() });
    if (req.method !== 'POST') fail(405, 'Méthode non permise.');
    limit(`photo:${ip}`, 40, 3600e3);
    const buf = await readBody(req, 600_000);
    const prof = S.setPhoto(m[1], buf);
    // La photo suit le joueur dans les parties en cours.
    for (const g of games.values()) for (const pl of g.players) if (pl.profileId === prof.id) { pl.photo = pub(prof).photo; G.touch(g); changed(g); }
    return send(res, 200, { ...pub(prof), ...done() });
  }

  if (p === '/api/stats') {
    const all = S.allProfiles();
    const rows = leaderboard(S.games(), all).map((r) => ({ ...r, ...pub(S.getProfile(r.id)) }));
    return send(res, 200, { rows, games: S.games().length });
  }
  if ((m = p.match(/^\/api\/stats\/([\w-]+)$/))) {
    const prof = profileOr404(m[1]);
    const nameOf = (id) => S.getProfile(id)?.name || '?';
    return send(res, 200, { profile: pub(prof), ...profileStats(S.games(), prof.id, nameOf) });
  }

  if (p === '/api/games' && req.method === 'POST') {
    if (!status(req).newGames) fail(403, 'Le jeu ferme bientôt : plus de nouvelle partie.');
    if (games.size >= MAX_GAMES) fail(503, 'Trop de parties en cours.');
    limit(`create:${ip}`, 20, 3600e3);
    const { profileId, mode } = await readJson(req);
    const prof = profileOr404(profileId);
    const g = G.createGame({ code: newCode(), mode: mode === 'single' ? 'single' : 'multi', narrator: { profileId: prof.id, name: prof.name } });
    games.set(g.code, g);
    changed(g);
    return send(res, 200, { code: g.code, token: g.narrator.token });
  }
  if ((m = p.match(/^\/api\/games\/(\d{4})$/)) && req.method === 'GET') {
    const g = games.get(m[1]);
    if (!g) { limit(`miss:${ip}`, 20, 60_000); fail(404, 'Aucune partie avec ce code.'); }
    return send(res, 200, { code: g.code, phase: g.phase, mode: g.mode, players: g.players.length, narrator: g.narrator.name });
  }
  if ((m = p.match(/^\/api\/games\/(\d{4})\/join$/)) && req.method === 'POST') {
    const g = games.get(m[1]);
    if (!g) { limit(`miss:${ip}`, 20, 60_000); fail(404, 'Aucune partie avec ce code.'); }
    if (g.mode === 'single') fail(400, 'Cette partie se joue sur un seul téléphone.');
    const { profileId } = await readJson(req);
    const prof = profileOr404(profileId);
    const own = S.ownership(prof, req.headers['x-profile-secret']);
    const here = g.players.find((x) => x.profileId === prof.id);
    // Demande au meneur : changement de téléphone (place existante) ou arrivée depuis un téléphone qui n'a pas le secret du profil.
    const ask = (pid) => {
      const t = { id: G.rid(6), pid, profileId: prof.id, name: prof.name, claim: !pid, at: Date.now(), state: 'pending', token: null };
      g.takeover = [...g.takeover.filter((x) => x.profileId !== prof.id && (!pid || x.pid !== pid)), t].slice(-10);
      G.touch(g); changed(g);
      return send(res, 200, { pending: t.id });
    };
    if (here && g.phase === 'lobby' && own !== 'bad') {
      here.token = G.rid(18);
      here.phone = true;
      G.touch(g); changed(g);
      return send(res, 200, { token: here.token, pid: here.id, ...(own === 'new' ? { secret: S.issueSecret(prof) } : {}) });
    }
    // Partie lancée, ou profil d'un autre téléphone : le meneur doit accepter.
    if (here) return ask(here.id);
    if (g.phase !== 'lobby') fail(409, 'La partie a déjà commencé.');
    if (own === 'bad') return ask(null);
    const pl = G.addPlayer(g, { profileId: prof.id, name: prof.name, photo: pub(prof).photo, phone: true });
    S.touchProfile(prof.id);
    changed(g);
    return send(res, 200, { token: pl.token, pid: pl.id, ...(own === 'new' ? { secret: S.issueSecret(prof) } : {}) });
  }
  if ((m = p.match(/^\/api\/games\/(\d{4})\/takeover\/([\w-]+)$/))) {
    const g = gameOf(m[1]);
    const t = g.takeover.find((x) => x.id === m[2]);
    if (!t) fail(404, 'Demande introuvable.');
    return send(res, 200, { state: t.state, token: t.state === 'ok' ? t.token : null, pid: t.pid, secret: t.state === 'ok' ? t.secret || null : null });
  }

  if (p === '/api/view') {
    const g = gameOf(url.searchParams.get('code'));
    const who = whoIs(g, url.searchParams.get('token'));
    return send(res, 200, who.narrator ? G.narratorView(g) : G.playerView(g, who.player));
  }
  if (p === '/api/stream') {
    const g = gameOf(url.searchParams.get('code'));
    const who = whoIs(g, url.searchParams.get('token'));
    return openStream(req, res, g, who);
  }
  if (p === '/api/act' && req.method === 'POST') {
    const a = await readJson(req);
    const g = gameOf(a.code);
    const who = whoIs(g, a.token);
    const fn = who.narrator ? NARRATOR[a.type] : PLAYER[a.type];
    if (!fn) fail(400, 'Action inconnue.');
    if (who.narrator) fn(g, a);
    else fn(g, who.player, a);
    if (games.get(g.code) === g) changed(g);
    return send(res, 200, { ok: true });
  }
  fail(404, 'Introuvable.');
}

// ---------------------------------------------------------------- fichiers

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};
const LONG = /^\/(cards|sfx|vendor|fonts|img)\//;

function serveFile(req, res, file, cache) {
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404, NO_STORE); return res.end('Introuvable'); }
    const etag = `"${st.size.toString(36)}-${st.mtimeMs.toString(36)}"`;
    const headers = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', ETag: etag, 'Cache-Control': cache, ...SEC };
    if (file.endsWith('.html')) headers['Content-Security-Policy'] = CSP;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

function statics(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  let m;
  if ((p.match(/^\/photos\/([\w-]+)\.jpg$/))) {
    const f = S.photoPath(p.match(/^\/photos\/([\w-]+)\.jpg$/)[1]);
    if (!f) { res.writeHead(404, NO_STORE); return res.end(); }
    return serveFile(req, res, f, 'public, max-age=31536000, immutable');
  }
  if ((m = p.match(/^\/art\/(\w+)$/))) {
    // Illustrations ajoutées par l'admin : servies seulement quand le jeu est ouvert (ou à l'admin).
    const f = (gate().open || adminSession(req)) && S.artPath(m[1]);
    if (!f) { res.writeHead(404, NO_STORE); return res.end(); }
    return serveFile(req, res, f, 'private, max-age=86400');
  }
  if (p === '/shared/roles.js') return serveFile(req, res, path.join(path.dirname(fileURLToPath(import.meta.url)), 'roles.js'), 'no-cache');
  if (p === '/ouverture' || p === '/test') p = `${p}.html`;
  else if (p === '/' || !path.extname(p)) p = '/index.html';
  const file = path.join(PUBLIC, path.normalize(p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(404, NO_STORE); return res.end(); }
  serveFile(req, res, file, LONG.test(p) ? 'public, max-age=604800' : 'no-cache');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'Méthode non permise.');
    return statics(req, res, url);
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500 && !e.expose) console.error(e);
    if (!res.headersSent) send(res, status, { error: e.expose ? e.message : 'Erreur du serveur.' });
    else res.end();
  }
});

server.listen(PORT, () => console.log(`Loup-Garou sur le port ${PORT}${ADMIN ? '' : ' (sans LG_ADMIN_TOKEN : toujours ouvert)'}`));

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    for (const g of games.values()) S.saveLive(g);
    process.exit(0);
  });
}
