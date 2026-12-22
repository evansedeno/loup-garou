import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Serveur réel sur un port libre, données dans un dossier temporaire.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 38000 + Math.floor(Math.random() * 1000);
const ADMIN = 'test-admin-token-test-admin-token';
const BASE = `http://127.0.0.1:${PORT}`;
let proc;
let dir;

async function call(method, url, { body, secret, admin, raw } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (secret) headers['X-Profile-Secret'] = secret;
  if (admin) headers.Authorization = `Bearer ${ADMIN}`;
  const res = await fetch(BASE + url, { method, headers, body: raw || (body ? JSON.stringify(body) : undefined) });
  let data = null;
  try { data = await res.json(); } catch { /* vide */ }
  return { status: res.status, data };
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-own-'));
  // Profil créé avant le système de secrets : pas d'empreinte
  fs.writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify([{ id: 'legacy01', name: 'Ancien', photo: null, createdAt: 1, seenAt: 1 }, { id: 'legacy02', name: 'Vieux', photo: null, createdAt: 1, seenAt: 1 }]));
  proc = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_DIR: dir, LG_ADMIN_TOKEN: ADMIN }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${BASE}/healthz`)).ok) break; } catch { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  const r = await call('POST', '/api/admin/open', { admin: true, body: { hours: 2 } });
  assert.equal(r.status, 200);
});

after(() => {
  proc?.kill();
  fs.rmSync(dir, { recursive: true, force: true });
});

const make = async (name) => (await call('POST', '/api/profiles', { body: { name } })).data;

test('création : le secret est rendu une fois, jamais exposé ensuite', async () => {
  const p = await make('Alice');
  assert.ok(p.secret && p.secret.length >= 30);
  const again = await call('GET', `/api/profiles/${p.id}`);
  assert.equal(again.data.secret, undefined);
  const stats = await call('GET', '/api/stats');
  assert.ok(!JSON.stringify(stats.data).includes(p.secret));
  const match = await call('POST', '/api/profiles/match', { body: { name: 'Alice' } });
  assert.ok(!JSON.stringify(match.data).includes('secret'));
});

test('renommer : bon secret oui, pas de secret ou faux secret non', async () => {
  const p = await make('Bernard');
  assert.equal((await call('POST', `/api/profiles/${p.id}/name`, { body: { name: 'Bernie' } })).status, 403);
  assert.equal((await call('POST', `/api/profiles/${p.id}/name`, { body: { name: 'Bernie' }, secret: 'faux' })).status, 403);
  const ok = await call('POST', `/api/profiles/${p.id}/name`, { body: { name: 'Bernie' }, secret: p.secret });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.name, 'Bernie');
  assert.equal((await call('GET', `/api/profiles/${p.id}`)).data.name, 'Bernie');
});

test('photo : refusée sans secret (envoi et suppression)', async () => {
  const p = await make('Camille');
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
  assert.equal((await call('POST', `/api/profiles/${p.id}/photo`, { raw: jpeg })).status, 403);
  assert.equal((await call('DELETE', `/api/profiles/${p.id}/photo`)).status, 403);
  assert.equal((await call('POST', `/api/profiles/${p.id}/photo`, { raw: jpeg, secret: p.secret })).status, 200);
  assert.equal((await call('DELETE', `/api/profiles/${p.id}/photo`, { secret: p.secret })).status, 200);
});

test('profil ancien sans secret : le premier qui agit le reçoit, ensuite plus personne d\'autre', async () => {
  const first = await call('POST', '/api/profiles/legacy01/name', { body: { name: 'Ancien' } });
  assert.equal(first.status, 200);
  assert.ok(first.data.secret);
  assert.equal((await call('POST', '/api/profiles/legacy01/name', { body: { name: 'Voleur' } })).status, 403);
  assert.equal((await call('POST', '/api/profiles/legacy01/name', { body: { name: 'Nouveau' }, secret: first.data.secret })).status, 200);
});

test('profil ancien : un nom invalide ne consomme pas le secret', async () => {
  const bad = await call('POST', '/api/profiles/legacy02/name', { body: { name: 'x' } });
  assert.equal(bad.status, 400);
  assert.equal(bad.data.secret, undefined);
  const good = await call('POST', '/api/profiles/legacy02/name', { body: { name: 'Vieux' } });
  assert.equal(good.status, 200);
  assert.ok(good.data.secret);
});

test('place dans un salon : le jeton d\'un autre joueur ne se vole pas', async () => {
  const meneur = await make('Meneur');
  const alice = await make('Alicia');
  const created = await call('POST', '/api/games', { body: { profileId: meneur.id, mode: 'multi' } });
  const { code, token: nToken } = created.data;
  const joined = await call('POST', `/api/games/${code}/join`, { body: { profileId: alice.id }, secret: alice.secret });
  assert.equal(joined.status, 200);
  const realToken = joined.data.token;

  // Un tiers sans secret essaie de prendre la place : il n'obtient pas de jeton, seulement une demande au meneur
  const thief = await call('POST', `/api/games/${code}/join`, { body: { profileId: alice.id } });
  assert.equal(thief.status, 200);
  assert.ok(thief.data.pending);
  assert.equal(thief.data.token, undefined);
  // Le vrai jeton marche toujours
  const view = await call('GET', `/api/view?code=${code}&token=${encodeURIComponent(realToken)}`);
  assert.equal(view.status, 200);
  // Le meneur ne voit ni jeton ni secret dans les demandes
  const nview = await call('GET', `/api/view?code=${code}&token=${encodeURIComponent(nToken)}`);
  assert.equal(nview.data.takeover.length, 1);
  assert.equal(nview.data.takeover[0].token, undefined);
  assert.equal(nview.data.takeover[0].secret, undefined);

  // Le meneur refuse : rien ne change
  await call('POST', '/api/act', { body: { code, token: nToken, type: 'takeover', id: thief.data.pending, accept: false } });
  const poll = await call('GET', `/api/games/${code}/takeover/${thief.data.pending}`);
  assert.equal(poll.data.state, 'no');
  assert.equal(poll.data.token, null);
  assert.equal(poll.data.secret, null);

  // Téléphone perdu : nouvelle demande, le meneur accepte, le nouveau téléphone reçoit jeton ET nouveau secret
  const again = await call('POST', `/api/games/${code}/join`, { body: { profileId: alice.id } });
  await call('POST', '/api/act', { body: { code, token: nToken, type: 'takeover', id: again.data.pending, accept: true } });
  const ok = await call('GET', `/api/games/${code}/takeover/${again.data.pending}`);
  assert.equal(ok.data.state, 'ok');
  assert.ok(ok.data.token && ok.data.token !== realToken);
  assert.ok(ok.data.secret && ok.data.secret !== alice.secret);
  // L'ancien secret ne marche plus, le nouveau oui
  assert.equal((await call('POST', `/api/profiles/${alice.id}/name`, { body: { name: 'Alicia2' }, secret: alice.secret })).status, 403);
  assert.equal((await call('POST', `/api/profiles/${alice.id}/name`, { body: { name: 'Alicia2' }, secret: ok.data.secret })).status, 200);
});

test('arrivée depuis un téléphone sans secret, sans place : le meneur peut l\'ajouter au salon', async () => {
  const meneur = await make('Meneur2');
  const bob = await make('Bob');
  const { code, token: nToken } = (await call('POST', '/api/games', { body: { profileId: meneur.id, mode: 'multi' } })).data;
  const req = await call('POST', `/api/games/${code}/join`, { body: { profileId: bob.id } });
  assert.ok(req.data.pending);
  assert.equal((await call('GET', `/api/games/${code}`)).data.players, 0);
  await call('POST', '/api/act', { body: { code, token: nToken, type: 'takeover', id: req.data.pending, accept: true } });
  const ok = await call('GET', `/api/games/${code}/takeover/${req.data.pending}`);
  assert.equal(ok.data.state, 'ok');
  assert.ok(ok.data.token && ok.data.secret);
  assert.equal((await call('GET', `/api/games/${code}`)).data.players, 1);
});

test('le propriétaire qui rejoint avec son secret entre directement, sans demande', async () => {
  const meneur = await make('Meneur3');
  const { code } = (await call('POST', '/api/games', { body: { profileId: meneur.id, mode: 'multi' } })).data;
  const dave = await make('Dave');
  assert.equal((await call('POST', `/api/games/${code}/join`, { body: { profileId: dave.id }, secret: dave.secret })).status, 200);
  // le propriétaire rejoint normalement avec son secret (pas de demande)
  const same = await call('POST', `/api/games/${code}/join`, { body: { profileId: dave.id }, secret: dave.secret });
  assert.ok(same.data.token && !same.data.pending);
});

test('admin : remise à zéro du propriétaire d\'un profil', async () => {
  const p = await make('Eve');
  assert.equal((await call('POST', `/api/admin/profiles/${p.id}/reset`)).status, 401);
  assert.equal((await call('POST', `/api/admin/profiles/${p.id}/reset`, { admin: true })).status, 200);
  const r = await call('POST', `/api/profiles/${p.id}/name`, { body: { name: 'Eve2' } });
  assert.equal(r.status, 200);
  assert.ok(r.data.secret && r.data.secret !== p.secret);
  assert.equal((await call('POST', '/api/admin/profiles/inconnu/reset', { admin: true })).status, 404);
});
