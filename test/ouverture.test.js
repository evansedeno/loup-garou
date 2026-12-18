import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PW = 'test-mot-de-passe-42';
const salt = crypto.randomBytes(16);
const HASH = `scrypt$${salt.toString('base64')}$${crypto.scryptSync(PW, salt, 32).toString('base64')}`;
const PORT = 3990 + Math.floor(Math.random() * 5);
const B = `http://127.0.0.1:${PORT}`;

async function withServer(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-ouv-'));
  const srv = spawn('node', ['server/index.js'], { env: { ...process.env, DATA_DIR: dir, PORT: String(PORT), LG_ADMIN_TOKEN: 'x'.repeat(32), LG_PASSWORD_HASH: HASH }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`${B}/healthz`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  try { await fn(); } finally { srv.kill(); }
}
const post = (p, body, headers = {}) => fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('page d’ouverture : mot de passe, session, ouverture et fermeture', async () => {
  await withServer(async () => {
    const page = await fetch(`${B}/ouverture`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Ouverture du Loup-Garou/);
    assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal((await fetch(`${B}/api/ouverture/status`)).status, 401);
    assert.equal((await post('/api/ouverture/login', { password: 'nope' })).status, 401);
    assert.equal((await post('/api/ouverture/login', { password: PW, website: 'http://spam' })).status, 401);
    assert.equal((await post('/api/ouverture/login', { password: PW }, { Origin: 'https://evil.example' })).status, 403);
    const ok = await post('/api/ouverture/login', { password: PW });
    assert.equal(ok.status, 200);
    const set = ok.headers.get('set-cookie');
    assert.match(set, /HttpOnly/);
    assert.match(set, /SameSite=Strict/);
    const C = { Cookie: set.split(';')[0] };
    assert.equal((await ok.json()).open, false);
    const opened = await (await post('/api/ouverture/open', { hours: 6 }, C)).json();
    assert.equal(opened.open, true);
    assert.ok(Math.abs(opened.closesAt - Date.now() - 6 * 3600e3) < 60e3);
    assert.equal((await (await fetch(`${B}/api/status`)).json()).open, true);
    assert.equal((await (await post('/api/ouverture/close', {}, C)).json()).open, false);
    assert.equal((await post('/api/ouverture/logout', {}, C)).status, 200);
    assert.equal((await fetch(`${B}/api/ouverture/status`, { headers: C })).status, 401);
    // au-delà de 6 essais en 15 minutes, la même adresse est bloquée
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await post('/api/ouverture/login', { password: 'faux' })).status);
    assert.equal(codes.at(-1), 429);
  });
});
