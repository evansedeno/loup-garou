import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../server/game.js';

function setup(roles, opts = {}) {
  const g = G.createGame({ code: '1234', narrator: { profileId: 'n', name: 'Hugo' } });
  roles.forEach((_, i) => G.addPlayer(g, { profileId: 'p' + i, name: 'J' + i }));
  g.comp = { LG: 1 };
  G.setOptions(g, { mayor: false, fakeDead: false, ...opts });
  G.startGame(g);
  g.players.forEach((p, i) => { p.role = roles[i]; p.card = roles[i]; });
  return g;
}
const who = (g, role) => g.players.find((p) => p.role === role);
const byIdT = (g, id) => g.players.find((p) => p.id === id);
const all = (g, role) => g.players.filter((p) => p.role === role);
const step = (g) => g.step.key;
function until(g, key, max = 30) {
  for (let i = 0; i < max && step(g) !== key; i++) G.next(g, { force: true });
  assert.equal(step(g), key);
}
function wolvesKill(g, target) {
  until(g, 'LG');
  for (const id of g.step.actors) G.pick(g, id, [target.id]);
  assert.ok(g.step.done);
}

test('nuit simple : les loups tuent, le village vote', () => {
  const g = setup(['LG', 'LG', 'VO', 'VI', 'VI', 'VI']);
  G.next(g); // fin de la distribution
  assert.equal(step(g), 'sleep');
  const v = all(g, 'VI')[0];
  G.next(g);
  assert.equal(step(g), 'VO');
  G.pick(g, who(g, 'VO').id, [who(g, 'LG').id]);
  assert.equal(g.step.result.role, 'LG');
  G.next(g);
  wolvesKill(g, v);
  G.next(g);
  assert.equal(step(g), 'dawn');
  assert.equal(v.alive, false);
  assert.equal(v.death.cause, 'loups');
  G.next(g);
  assert.equal(step(g), 'vote');
  assert.ok(g.vote.open);
  const voters = g.players.filter((p) => p.alive && p.id !== all(g, 'LG')[0].id);
  for (const p of voters) G.castVote(g, p.id, all(g, 'LG')[0].id, true);
  G.closeVote(g);
  assert.equal(all(g, 'LG')[0].alive, false);
  G.next(g);
  assert.equal(step(g), 'sleep');
  assert.equal(g.n, 2);
});

test('la sorcière sauve la victime', () => {
  const g = setup(['LG', 'SO', 'VI', 'VI', 'VI']);
  G.next(g);
  const v = all(g, 'VI')[0];
  wolvesKill(g, v);
  G.next(g);
  assert.equal(step(g), 'SO');
  assert.deepEqual(g.step.witch.victims, [v.id]);
  G.witch(g, who(g, 'SO').id, { save: v.id });
  G.next(g);
  assert.equal(step(g), 'dawn');
  assert.equal(v.alive, true);
  assert.equal(g.mem.life, false);
});

test('le salvateur protège, pas deux fois de suite la même personne', () => {
  const g = setup(['LG', 'SA', 'VI', 'VI', 'VI']);
  G.next(g);
  const v = all(g, 'VI')[0];
  until(g, 'SA');
  G.pick(g, who(g, 'SA').id, [v.id]);
  G.next(g);
  wolvesKill(g, v);
  G.next(g);
  assert.equal(v.alive, true);
  until(g, 'SA');
  assert.ok(!g.step.pick.targets.includes(v.id));
});

test('les amoureux meurent ensemble', () => {
  const g = setup(['LG', 'CU', 'VI', 'VI', 'VI', 'VI']);
  G.next(g);
  const [a, b] = all(g, 'VI');
  until(g, 'CU');
  G.pick(g, who(g, 'CU').id, [a.id, b.id]);
  G.next(g);
  assert.equal(step(g), 'lovers');
  wolvesKill(g, a);
  G.next(g);
  assert.equal(a.alive, false);
  assert.equal(b.alive, false);
  assert.equal(b.death.cause, 'chagrin');
});

test('le chasseur tire en mourant', () => {
  const g = setup(['LG', 'LG', 'CH', 'VI', 'VI', 'VI']);
  G.next(g);
  const ch = who(g, 'CH');
  wolvesKill(g, ch);
  G.next(g);
  assert.equal(step(g), 'dawn');
  G.next(g);
  assert.equal(step(g), 'CH');
  const wolf = all(g, 'LG')[0];
  G.pick(g, ch.id, [wolf.id]);
  G.next(g);
  assert.equal(wolf.alive, false);
  assert.equal(wolf.death.cause, 'chasseur');
});

test("l'Ancien survit à la première attaque", () => {
  const g = setup(['LG', 'AN', 'VI', 'VI', 'VI']);
  G.next(g);
  const an = who(g, 'AN');
  wolvesKill(g, an);
  G.next(g);
  assert.equal(an.alive, true);
});

test('victoire du village quand le dernier loup meurt', () => {
  const g = setup(['LG', 'VI', 'VI', 'VI', 'VI']);
  G.next(g);
  wolvesKill(g, all(g, 'VI')[0]);
  G.next(g);
  G.next(g);
  assert.equal(step(g), 'vote');
  const wolf = who(g, 'LG');
  for (const p of g.players.filter((x) => x.alive && x.id !== wolf.id)) G.castVote(g, p.id, wolf.id, true);
  G.closeVote(g);
  assert.equal(g.result.camp, 'village');
  G.next(g);
  assert.equal(step(g), 'end');
});

test('victoire des loups quand il ne reste que des loups', () => {
  const g = setup(['LG', 'LG', 'VI', 'VI', 'VI']);
  G.next(g);
  const [v1, v2, v3] = all(g, 'VI');
  wolvesKill(g, v1);
  G.next(g); G.next(g);
  for (const p of [v2, v3, ...all(g, 'LG')]) G.castVote(g, p.id, p.id === v3.id ? v2.id : v3.id, true);
  G.closeVote(g);
  G.next(g);
  wolvesKill(g, v2);
  G.next(g);
  assert.equal(g.result.camp, 'loups');
});

function mayorGame() {
  const g = setup(['LG', 'VI', 'VI', 'VI', 'VI', 'VI']);
  G.setOptions(g, { mayor: true });
  G.next(g);
  wolvesKill(g, all(g, 'VI')[0]);
  G.next(g);
  G.next(g);
  assert.equal(step(g), 'cand');
  const [, a, b, c, d] = all(g, 'VI');
  G.candidate(g, a.id, true);
  G.next(g);
  assert.equal(step(g), 'mayor');
  assert.deepEqual(g.vote.targets, [a.id]);
  G.castVote(g, b.id, a.id, true);
  G.closeVote(g);
  assert.equal(a.mayor, true);
  G.next(g);
  assert.equal(step(g), 'vote');
  return { g, a, b, c, d };
}

test('égalité : le vote du maire tranche quand il porte sur un ex aequo', () => {
  const { g, a, b, c, d } = mayorGame();
  // 2 voix contre c (b et d), 2 voix contre d (le maire compte double)
  G.castVote(g, b.id, c.id, true);
  G.castVote(g, d.id, c.id, true);
  G.castVote(g, a.id, d.id, true);
  G.closeVote(g);
  assert.equal(d.alive, false);
  assert.equal(c.alive, true);
  assert.ok(!g.queue.some((q) => q.key === 'tie'));
});

test('égalité : le maire qui n’a pas voté choisit parmi les ex aequo', () => {
  const { g, a, b, c, d } = mayorGame();
  G.castVote(g, b.id, c.id, true);
  G.castVote(g, who(g, 'LG').id, d.id, true);
  G.closeVote(g);
  assert.deepEqual(g.vote.result.lead.sort(), [c.id, d.id].sort());
  G.next(g);
  assert.equal(step(g), 'tie');
  G.pick(g, a.id, [c.id]);
  G.next(g);
  assert.equal(c.alive, false);
});

test('égalité sans maire : second vote entre ex aequo, puis personne', () => {
  const g = setup(['LG', 'VI', 'VI', 'VI', 'VI', 'VI']);
  G.next(g);
  wolvesKill(g, all(g, 'VI')[0]);
  G.next(g);
  G.next(g);
  assert.equal(step(g), 'vote');
  const [, a, b, c, d] = all(g, 'VI');
  G.castVote(g, a.id, c.id, true);
  G.castVote(g, b.id, d.id, true);
  G.closeVote(g);
  assert.equal(g.vote.open, true);
  assert.equal(g.vote.revote, true);
  assert.deepEqual(g.vote.targets.sort(), [c.id, d.id].sort());
  G.castVote(g, a.id, c.id, true);
  G.castVote(g, b.id, d.id, true);
  G.closeVote(g);
  assert.equal(g.vote.open, false);
  assert.ok(c.alive && d.alive);
  G.next(g);
  assert.equal(step(g), 'sleep');
});

test('un amoureux ne vote pas contre son amour', () => {
  const g = setup(['LG', 'CU', 'VI', 'VI', 'VI', 'VI']);
  G.next(g);
  until(g, 'CU');
  const [x, y] = all(g, 'VI');
  G.pick(g, who(g, 'CU').id, [x.id, y.id]);
  until(g, 'vote');
  assert.throws(() => G.castVote(g, x.id, y.id, true), /amour/);
});

test('épée rouillée : le loup meurt au début de la nuit suivante, avant de chasser', () => {
  const g = setup(['LG', 'LG', 'CV', 'VI', 'VI', 'VI', 'VI']);
  G.next(g);
  const cv = who(g, 'CV');
  wolvesKill(g, cv);
  until(g, 'dawn');
  assert.equal(cv.alive, false);
  assert.ok(g.mem.cvDue);
  const doomed = byIdT(g, g.mem.cvDue);
  until(g, 'vote');
  G.closeVote(g);
  until(g, 'LG');
  assert.equal(doomed.alive, false);
  assert.ok(!g.step.actors.includes(doomed.id));
  until(g, 'dawn');
  assert.ok(g.ann.some((x) => x.kind === 'death' && x.ids.includes(doomed.id)));
});

test('l’infection passe outre le Salvateur', () => {
  const g = setup(['LG', 'IP', 'SA', 'VI', 'VI', 'VI', 'VI']);
  G.next(g);
  const v = all(g, 'VI')[0];
  until(g, 'SA');
  G.pick(g, who(g, 'SA').id, [v.id]);
  until(g, 'LG');
  for (const id of g.step.actors) G.pick(g, id, [v.id]);
  until(g, 'IP');
  G.confirmIP(g, who(g, 'IP').id, true);
  until(g, 'dawn');
  assert.equal(v.alive, true);
  assert.equal(v.infected, true);
});

test('le village ne gagne pas tant que le Joueur de Flûte vit', () => {
  const g = setup(['LG', 'FL', 'VI', 'VI', 'VI', 'VI']);
  G.next(g);
  for (const p of g.players) if (p.role === 'LG') p.alive = false;
  assert.equal(G.checkEnd(g), null);
  who(g, 'FL').alive = false;
  assert.equal(G.checkEnd(g).camp, 'village');
});

test('bouc émissaire : il meurt à l’égalité et choisit les votants du lendemain', () => {
  const g = setup(['LG', 'BO', 'VI', 'VI', 'VI', 'VI', 'VI']);
  G.next(g);
  wolvesKill(g, all(g, 'VI')[0]);
  until(g, 'vote');
  const [, a, b, c, d] = all(g, 'VI');
  G.castVote(g, a.id, c.id, true);
  G.castVote(g, b.id, d.id, true);
  G.closeVote(g);
  const bo = who(g, 'BO');
  assert.equal(bo.alive, false);
  G.next(g);
  assert.equal(step(g), 'bouc');
  G.pick(g, bo.id, [a.id, b.id]);
  until(g, 'vote', 40);
  assert.deepEqual(g.vote.voters.sort(), [a.id, b.id].filter((id) => g.players.find((p) => p.id === id).alive).sort());
});

test('annuler revient à l’étape précédente', () => {
  const g = setup(['LG', 'VO', 'VI', 'VI', 'VI']);
  G.next(g);
  G.next(g);
  assert.equal(step(g), 'VO');
  G.undo(g);
  assert.equal(step(g), 'sleep');
});

test('rôle mort appelé pour faire semblant', () => {
  const g = setup(['LG', 'VO', 'VI', 'VI', 'VI', 'VI']);
  G.setOptions(g, { fakeDead: true });
  G.next(g);
  wolvesKill(g, who(g, 'VO'));
  G.next(g); G.next(g);
  const wolf = who(g, 'LG');
  const t = all(g, 'VI')[0];
  for (const p of g.players.filter((x) => x.alive && x.id !== t.id)) G.castVote(g, p.id, t.id, true);
  G.closeVote(g);
  G.next(g);
  G.next(g);
  assert.equal(step(g), 'VO');
  assert.equal(g.step.fake, true);
  assert.ok(wolf.alive);
});

test('le chrono ferme le vote', () => {
  const g = setup(['LG', 'VI', 'VI', 'VI', 'VI', 'VI']);
  G.next(g);
  wolvesKill(g, all(g, 'VI')[0]);
  G.next(g); G.next(g);
  const t = all(g, 'VI')[1];
  for (const p of g.players.filter((x) => x.alive && x.id !== t.id)) G.castVote(g, p.id, t.id, true);
  g.timer.endsAt = Date.now() - 1;
  assert.equal(G.tick(g), true);
  assert.equal(g.vote.open, false);
  assert.equal(t.alive, false);
});

test('vue joueur : pas de fuite des rôles', () => {
  const g = setup(['LG', 'VO', 'VI', 'VI', 'VI']);
  const vi = all(g, 'VI')[0];
  const v = G.playerView(g, vi);
  assert.equal(v.players.filter((p) => p.role).length, 1);
  assert.equal(v.me.wolves, null);
  const w = G.playerView(g, who(g, 'LG'));
  assert.equal(w.me.wolf, true);
});

test('équilibrage : exclure un rôle le remplace sans casser la partie', async () => {
  const R = await import('../server/roles.js');
  for (let n = 5; n <= 24; n++) {
    const c = R.compose(n);
    assert.equal(R.validComp(n, c), null, `table ${n}`);
    assert.ok(R.balance(n, c).villagers >= Math.ceil(0.25 * (n - R.balance(n, c).wolves)) - 1, `villageois ${n}`);
    for (const k of ['CU', 'CH', 'SO', 'SA', 'VO']) {
      const c2 = R.compose(n, { off: [k] });
      assert.ok(!c2[k], `${k} exclu à ${n}`);
      assert.equal(R.validComp(n, c2), null, `${k} à ${n}`);
      if (k !== 'VO' || n >= 8) assert.ok(Math.abs(R.balance(n, c2).score - R.balance(n, c2).target) <= 5, `${k} équilibre à ${n}`);
    }
  }
  const c = R.compose(12, { on: ['LB'] });
  assert.ok(c.LB && c.LG >= 2);
  assert.ok(!R.compose(20, { on: ['FL'] }).LB);
  assert.ok(!R.compose(16, {}).FL && !R.compose(14, { off: ['CU'] }).FL);
  assert.equal(R.compose(10, { wolves: 3 }).LG + (R.compose(10, { wolves: 3 }).LB || 0), 3);
});

test('composition : le meneur impose et exclut des rôles dans le lobby', () => {
  const g = G.createGame({ code: '1234', narrator: { profileId: 'n', name: 'Hugo' } });
  for (let i = 0; i < 12; i++) G.addPlayer(g, { profileId: 'p' + i, name: 'J' + i });
  assert.ok(g.comp.CU);
  G.setComp(g, { role: 'CU', state: 'off' });
  assert.ok(!g.comp.CU);
  G.setComp(g, { role: 'CO', state: 'on' });
  assert.ok(g.comp.CO && !g.comp.CU);
  G.setComp(g, { role: 'CU', state: 'auto' });
  assert.ok(g.comp.CU);
  G.setComp(g, { wolves: 4 });
  assert.equal(g.comp.LG, 4);
  G.addPlayer(g, { profileId: 'p99', name: 'J99' });
  assert.ok(g.comp.CO && g.comp.LG === 4);
  G.setComp(g, { reset: true });
  assert.deepEqual(g.prefs, { on: [], off: [], wolves: 0 });
});

test('joueurs de test : pas de carte à faire passer, le meneur joue à leur place', () => {
  const g = G.createGame({ code: '1234', narrator: { profileId: 'n', name: 'Hugo' } });
  G.addPlayer(g, { profileId: 'p0', name: 'Evan' });
  G.addPlayer(g, { profileId: 'p1', name: 'Sans tel', phone: false });
  ['Alice', 'Bruno', 'Chloé', 'David'].forEach((name, i) => G.addPlayer(g, { profileId: 't' + i, name, phone: false, fake: true }));
  G.startGame(g);
  assert.deepEqual(g.step.pass, [g.players[1].id]);
  assert.equal(G.narratorView(g).players.filter((p) => p.fake).length, 4);
});

test('les loups ne voient leurs complices qu’au premier réveil des loups', () => {
  const g = setup(['LG', 'LG', 'VO', 'VI', 'VI', 'VI']);
  const [a] = all(g, 'LG');
  assert.equal(G.playerView(g, a).me.wolves, null);
  until(g, 'VO');
  assert.equal(G.playerView(g, a).me.wolves, null);
  until(g, 'LG');
  assert.deepEqual(G.playerView(g, a).me.wolves, [all(g, 'LG')[1].id]);
});

test('nuit à l’ancienne : rien sur les téléphones la nuit, le meneur note, le jour reste sur les téléphones', () => {
  const g = setup(['LG', 'VO', 'CH', 'VI', 'VI'], { classic: true });
  const vo = who(g, 'VO');
  until(g, 'VO');
  assert.equal(G.playerView(g, vo).act, null);
  G.pick(g, 'meneur', [who(g, 'LG').id], { asNarrator: true });
  assert.ok(g.step.done);
  assert.equal(G.narratorView(g).step.result.role, 'LG');
  G.next(g);
  const ch = who(g, 'CH');
  until(g, 'LG');
  assert.equal(G.playerView(g, who(g, 'LG')).act, null);
  G.pick(g, 'meneur', [ch.id], { asNarrator: true });
  until(g, 'CH');
  assert.equal(G.narratorView(g).step.day, true);
  assert.ok(G.playerView(g, ch).act?.pick, 'le Chasseur tire depuis son téléphone');
  G.setOptions(g, { classic: false });
  assert.equal(G.narratorView(g).options.classic, false);
});
