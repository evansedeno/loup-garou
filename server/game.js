import crypto from 'node:crypto';
import { ROLES, BAL, qty, compose, validComp, balance } from './roles.js';

export const rid = (n = 12) => crypto.randomBytes(n).toString('base64url');
const rnd = (n) => crypto.randomInt(n);

export const DEFAULT_OPTIONS = {
  mayor: true,        // élection du maire le premier jour
  debate: 180,        // durée du débat avant le vote, en secondes
  mayorDebate: 120,
  vibrate: false,     // vibration du téléphone du rôle appelé la nuit (Android)
  fakeDead: true,     // appeler aussi les rôles morts pour ne rien trahir
  deadSee: true,      // les morts voient les rôles de tout le monde
  revealDead: true,   // la carte d'un mort est révélée
  remote: false,      // partie à distance : la Petite Fille voit la cible des loups
  classic: false,     // nuit à l'ancienne : on montre du doigt, le meneur note les choix
};

const PHASE = { lobby: 'lobby', deal: 'deal', play: 'play', end: 'end' };

export const byId = (g, id) => g.players.find((p) => p.id === id);
const living = (g) => g.players.filter((p) => p.alive);
const name = (g, id) => byId(g, id)?.name || '?';
export const isWolf = (p) => !!(ROLES[p.role]?.wolf || p.infected || p.feral);
const hasPower = (g, p, key) => p && p.alive && p.role === key && !(g.mem.powersLost && ROLES[key].camp === 'V');
const holders = (g, key) => g.players.filter((p) => p.role === key);
const inComp = (g, key) => holders(g, key).length > 0;

function neighbors(g, p) {
  const ring = g.players.filter((x) => x.alive || x.id === p.id);
  const i = ring.findIndex((x) => x.id === p.id);
  if (ring.length < 2) return [];
  const left = ring[(i + 1) % ring.length];
  const right = ring[(i - 1 + ring.length) % ring.length];
  return left.id === right.id ? [left] : [left, right];
}

function firstWolfLeft(g, p) {
  const n = g.players.length;
  const i = g.players.findIndex((x) => x.id === p.id);
  for (let k = 1; k < n; k++) {
    const q = g.players[(i + k) % n];
    if (q.alive && isWolf(q)) return q;
  }
  return null;
}

// ---------------------------------------------------------------- création, lobby

export function createGame({ code, mode = 'multi', narrator }) {
  return {
    id: rid(9), code, mode, createdAt: Date.now(), startedAt: null, endedAt: null,
    narrator: { profileId: narrator.profileId, name: narrator.name, token: rid(18) },
    options: { ...DEFAULT_OPTIONS },
    comp: compose(5), prefs: { on: [], off: [], wolves: 0 },
    players: [], phase: PHASE.lobby, n: 0, d: 0,
    step: null, queue: [], mem: {}, vote: null, timer: null,
    ann: [], fx: [], log: [], result: null, undo: [], takeover: [], seq: 1, ver: 1,
  };
}

const nid = (g) => g.seq++;

export function addPlayer(g, { profileId, name: nm, photo, phone = true, fake = false }) {
  if (g.phase !== PHASE.lobby) throw err('La partie a déjà commencé.');
  if (g.players.length >= 24) throw err('La partie est pleine.');
  if (profileId && g.players.some((p) => p.profileId === profileId)) throw err('Ce profil est déjà dans la partie.');
  const p = {
    id: rid(6), profileId: profileId || null, name: nm, photo: photo || null, token: rid(18), phone, fake,
    joinedAt: Date.now(), ready: false, alive: true, role: null, death: null,
    lover: null, charmed: false, infected: false, feral: false, model: null, mayor: false, canVote: true,
    idiotShown: false, candidate: false,
  };
  g.players.push(p);
  recompose(g);
  touch(g);
  return p;
}

export function removePlayer(g, pid) {
  if (g.phase !== PHASE.lobby) throw err('On ne retire plus de joueur une fois la partie lancée.');
  g.players = g.players.filter((p) => p.id !== pid);
  recompose(g);
  touch(g);
}

export function movePlayer(g, pid, dir) {
  const i = g.players.findIndex((p) => p.id === pid);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= g.players.length) return;
  [g.players[i], g.players[j]] = [g.players[j], g.players[i]];
  touch(g);
}

const recompose = (g) => { g.comp = compose(Math.max(g.players.length, 5), g.prefs); };

// a.role + a.state ('auto' | 'on' | 'off'), a.wolves (0 = auto), a.reset
export function setComp(g, a = {}) {
  if (g.phase !== PHASE.lobby) throw err('La partie a déjà commencé.');
  if (a.reset) g.prefs = { on: [], off: [], wolves: 0 };
  const pr = g.prefs;
  if (a.role && BAL[a.role]) {
    pr.on = pr.on.filter((k) => k !== a.role);
    pr.off = pr.off.filter((k) => k !== a.role);
    if (a.state === 'on') pr.on.push(a.role);
    else if (a.state === 'off') pr.off.push(a.role);
  }
  if ('wolves' in a) pr.wolves = Math.max(0, Math.min(12, a.wolves | 0));
  recompose(g);
  touch(g);
}

// Ce que l'équilibrage a changé par rapport à la composition de base pour ce nombre de joueurs.
function compNote(g) {
  const n = Math.max(g.players.length, 5);
  const base = compose(n);
  const pr = g.prefs;
  const wolves = (c) => Object.entries(c).reduce((a, [k, x]) => a + (k === 'LG' || BAL[k]?.wolf ? x : 0), 0);
  return {
    added: Object.keys(g.comp).filter((k) => k !== 'LG' && !base[k] && !pr.on.includes(k)),
    removed: Object.keys(base).filter((k) => k !== 'LG' && !g.comp[k] && !pr.off.includes(k)),
    wolves: pr.wolves ? 0 : wolves(g.comp) - wolves(base),
  };
}

export function setOptions(g, o) {
  for (const k of Object.keys(DEFAULT_OPTIONS)) {
    if (!(k in o)) continue;
    const v = o[k];
    if (typeof DEFAULT_OPTIONS[k] === 'boolean') g.options[k] = !!v;
    else if (Number.isFinite(+v)) g.options[k] = Math.max(30, Math.min(900, Math.round(+v)));
  }
  touch(g);
}

// ---------------------------------------------------------------- distribution

export function startGame(g) {
  const n = g.players.length;
  if (n < 5) throw err('Il faut au moins 5 joueurs.');
  const bad = validComp(n, g.comp);
  if (bad) throw err(bad);
  const deck = [];
  for (const [k, c] of Object.entries(g.comp)) for (let i = 0; i < c * qty(k); i++) deck.push(k);
  while (deck.length < n) deck.push('VI');
  for (let i = deck.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  g.players.forEach((p, i) => Object.assign(p, {
    role: deck[i], card: deck[i], alive: true, death: null, ready: false, lover: null, charmed: false,
    infected: false, feral: false, model: null, mayor: false, canVote: true, idiotShown: false, candidate: false,
  }));
  g.mem = {
    salvLast: null, life: true, death: true, ipUsed: false, ancien: 1, renardOn: true, gmOn: true,
    powersLost: false, crow: null, cvDue: null, lovers: null,
  };
  g.n = 0; g.d = 0; g.ann = []; g.log = []; g.result = null; g.vote = null; g.timer = null; g.undo = [];
  g.phase = PHASE.deal;
  g.startedAt = Date.now();
  g.step = { key: 'deal', idx: 0, pass: g.players.filter((p) => !p.phone && !p.fake).map((p) => p.id) }; // les joueurs de test n'ont pas de carte à regarder
  g.queue = [];
  log(g, `Partie lancée avec ${n} joueurs.`);
  touch(g);
}

export function markReady(g, pid) {
  const p = byId(g, pid);
  if (p && !p.ready) { p.ready = true; touch(g); }
}

// ---------------------------------------------------------------- étapes

const T = (s) => s; // texte lu par le meneur

const STEPS = {
  sleep: {
    read: () => T("C'est la nuit, tout le village s'endort. Fermez les yeux."),
    enter: (g, s) => { s.info = true; fx(g, 'nuit'); },
  },
  CU: {
    read: () => T('Cupidon se réveille et désigne les deux joueurs qui vont tomber amoureux.'),
    after: 'Cupidon se rendort.',
    title: 'Désigne les deux amoureux',
    help: "Tu peux te choisir toi-même. Si l'un des deux meurt, l'autre meurt aussi.",
    setup: (g, s) => {
      const p = holders(g, 'CU').find((x) => hasPower(g, x, 'CU'));
      if (!p) return false;
      s.actors = [p.id];
      s.pick = { min: 2, max: 2, targets: living(g).map((x) => x.id) };
    },
    apply: (g, s) => {
      const [a, b] = s.choice || [];
      if (!a || !b) return;
      byId(g, a).lover = b; byId(g, b).lover = a;
      g.mem.lovers = [a, b];
      log(g, `Cupidon a lié ${name(g, a)} et ${name(g, b)}.`);
    },
  },
  lovers: {
    read: () => T('Les amoureux se réveillent, se reconnaissent, puis se rendorment.'),
    setup: (g, s) => {
      if (!g.mem.lovers) return false;
      s.actors = g.mem.lovers.filter((id) => byId(g, id).alive);
      s.info = true;
    },
  },
  ES: {
    read: () => T("L'Enfant Sauvage se réveille et choisit son modèle."),
    after: "L'Enfant Sauvage se rendort.",
    title: 'Choisis ton modèle',
    help: "S'il meurt, tu deviens un loup-garou.",
    setup: (g, s) => {
      const p = holders(g, 'ES').find((x) => hasPower(g, x, 'ES'));
      if (!p) return false;
      s.actors = [p.id];
      s.pick = { min: 1, max: 1, targets: living(g).filter((x) => x.id !== p.id).map((x) => x.id) };
    },
    apply: (g, s) => {
      const p = byId(g, s.actors[0]);
      if (s.choice?.[0]) { p.model = s.choice[0]; log(g, `L'Enfant Sauvage a pris ${name(g, p.model)} comme modèle.`); }
    },
  },
  S2: {
    read: () => T('Les deux sœurs se réveillent, se reconnaissent, puis se rendorment.'),
    setup: (g, s) => {
      s.actors = holders(g, 'S2').filter((p) => p.alive).map((p) => p.id);
      if (!s.actors.length) return false;
      s.info = true;
    },
  },
  F3: {
    read: () => T('Les trois frères se réveillent, se reconnaissent, puis se rendorment.'),
    setup: (g, s) => {
      s.actors = holders(g, 'F3').filter((p) => p.alive).map((p) => p.id);
      if (!s.actors.length) return false;
      s.info = true;
    },
  },
  VO: {
    read: () => T('La Voyante se réveille et désigne le joueur dont elle veut connaître la carte.'),
    after: 'La Voyante se rendort.',
    title: 'Quelle carte veux-tu voir ?',
    help: "Tu découvres sa carte. Personne d'autre ne la voit.",
    setup: (g, s) => {
      const p = holders(g, 'VO').find((x) => hasPower(g, x, 'VO'));
      if (!p) return false;
      s.actors = [p.id];
      s.pick = { min: 1, max: 1, targets: living(g).filter((x) => x.id !== p.id).map((x) => x.id) };
      s.reveal = true;
    },
    result: (g, s) => {
      const t = byId(g, s.choice[0]);
      return { target: t.id, role: t.role };
    },
    apply: (g, s) => {
      if (s.choice?.[0]) log(g, `La Voyante a vu la carte de ${name(g, s.choice[0])} (${ROLES[byId(g, s.choice[0]).role].name}).`);
    },
  },
  RE: {
    read: () => T('Le Renard se réveille. Il peut flairer un joueur et ses deux voisins.'),
    after: 'Le Renard se rendort.',
    title: 'Qui veux-tu flairer ?',
    help: 'Tu sauras si ce joueur ou un de ses deux voisins est un loup. Si aucun ne l’est, tu perds ton flair.',
    setup: (g, s) => {
      const p = holders(g, 'RE').find((x) => hasPower(g, x, 'RE'));
      if (!p || !g.mem.renardOn) return false;
      s.actors = [p.id];
      s.pick = { min: 0, max: 1, targets: living(g).map((x) => x.id) };
    },
    result: (g, s) => {
      const t = byId(g, s.choice[0]);
      const group = [t, ...neighbors(g, t)];
      return { target: t.id, group: group.map((x) => x.id), wolf: group.some(isWolf) };
    },
    apply: (g, s) => {
      if (!s.choice?.[0]) return;
      const r = STEPS.RE.result(g, s);
      if (!r.wolf) g.mem.renardOn = false;
      log(g, `Le Renard a flairé autour de ${name(g, r.target)} : ${r.wolf ? 'au moins un loup' : 'aucun loup, il perd son flair'}.`);
    },
  },
  SA: {
    read: () => T('Le Salvateur se réveille et désigne le joueur qu’il protège cette nuit.'),
    after: 'Le Salvateur se rendort.',
    title: 'Qui protèges-tu cette nuit ?',
    help: 'Tu peux te protéger toi-même, mais jamais la même personne deux nuits de suite.',
    setup: (g, s) => {
      const p = holders(g, 'SA').find((x) => hasPower(g, x, 'SA'));
      if (!p) return false;
      s.actors = [p.id];
      s.pick = { min: 1, max: 1, targets: living(g).filter((x) => x.id !== g.mem.salvLast).map((x) => x.id) };
    },
    apply: (g, s) => {
      g.mem.protect = s.choice?.[0] || null;
      g.mem.salvLast = g.mem.protect;
      if (g.mem.protect) log(g, `Le Salvateur protège ${name(g, g.mem.protect)}.`);
    },
  },
  CO: {
    read: () => T('Le Corbeau se réveille. Il peut désigner un joueur qui aura deux voix contre lui demain.'),
    after: 'Le Corbeau se rendort.',
    title: 'Qui aura 2 voix contre lui demain ?',
    help: 'Tu peux aussi ne désigner personne.',
    setup: (g, s) => {
      const p = holders(g, 'CO').find((x) => hasPower(g, x, 'CO'));
      if (!p) return false;
      s.actors = [p.id];
      s.pick = { min: 0, max: 1, targets: living(g).filter((x) => x.id !== p.id).map((x) => x.id) };
    },
    apply: (g, s) => {
      g.mem.crow = s.choice?.[0] || null;
      if (g.mem.crow) log(g, `Le Corbeau a désigné ${name(g, g.mem.crow)}.`);
    },
  },
  LG: {
    read: () => T('Les Loups-Garous se réveillent, se reconnaissent et choisissent ensemble leur victime.'),
    after: 'Les Loups-Garous se rendorment.',
    title: 'Choisissez votre victime',
    help: 'Mettez-vous d’accord : la victime est validée quand tous les loups ont choisi la même personne.',
    setup: (g, s) => {
      const wolves = living(g).filter(isWolf);
      if (!wolves.length) return false;
      s.actors = wolves.map((p) => p.id);
      s.team = true;
      s.pick = { min: 1, max: 1, targets: living(g).filter((x) => !isWolf(x)).map((x) => x.id) };
    },
    apply: (g, s) => {
      g.mem.victim = s.choice?.[0] || null;
      if (g.mem.victim) log(g, `Les loups ont choisi ${name(g, g.mem.victim)}.`);
    },
  },
  IP: {
    read: () => T('L’Infect Père des Loups décide s’il transforme la victime en loup-garou.'),
    after: 'L’Infect Père des Loups se rendort.',
    title: 'Infecter la victime ?',
    help: 'Une seule fois dans la partie : la victime ne meurt pas et devient un loup-garou.',
    setup: (g, s) => {
      const p = holders(g, 'IP').find((x) => x.alive && x.role === 'IP');
      if (!p || g.mem.ipUsed || !g.mem.victim) return false;
      s.actors = [p.id];
      s.confirm = { victim: g.mem.victim };
    },
    apply: (g, s) => {
      g.mem.infect = !!s.yes;
      if (s.yes) { g.mem.ipUsed = true; log(g, `L'Infect Père des Loups infecte ${name(g, g.mem.victim)}.`); }
    },
  },
  LB: {
    read: () => T('Le Loup Blanc se réveille. Il peut dévorer un autre loup-garou.'),
    after: 'Le Loup Blanc se rendort.',
    title: 'Dévorer un loup ?',
    help: 'Tu peux aussi épargner tout le monde cette nuit.',
    setup: (g, s) => {
      const p = holders(g, 'LB').find((x) => x.alive);
      if (!p || g.n % 2 !== 0) return false;
      const prey = living(g).filter((x) => isWolf(x) && x.id !== p.id);
      if (!prey.length) return false;
      s.actors = [p.id];
      s.pick = { min: 0, max: 1, targets: prey.map((x) => x.id) };
    },
    apply: (g, s) => {
      g.mem.lbVictim = s.choice?.[0] || null;
      if (g.mem.lbVictim) log(g, `Le Loup Blanc a dévoré ${name(g, g.mem.lbVictim)}.`);
    },
  },
  GM: {
    read: () => T('Le Grand Méchant Loup se réveille et peut choisir une seconde victime.'),
    after: 'Le Grand Méchant Loup se rendort.',
    title: 'Une seconde victime ?',
    help: 'Tant qu’aucun loup n’est mort, tu dévores une victime de plus.',
    setup: (g, s) => {
      const p = holders(g, 'GM').find((x) => x.alive);
      if (!p || !g.mem.gmOn) return false;
      s.actors = [p.id];
      s.pick = { min: 0, max: 1, targets: living(g).filter((x) => !isWolf(x) && x.id !== g.mem.victim).map((x) => x.id) };
    },
    apply: (g, s) => {
      g.mem.gmVictim = s.choice?.[0] || null;
      if (g.mem.gmVictim) log(g, `Le Grand Méchant Loup a choisi ${name(g, g.mem.gmVictim)}.`);
    },
  },
  SO: {
    read: () => T('La Sorcière se réveille. Je lui montre la victime. Veut-elle la sauver ? Veut-elle empoisonner quelqu’un ?'),
    after: 'La Sorcière se rendort.',
    title: 'Tes potions',
    setup: (g, s) => {
      const p = holders(g, 'SO').find((x) => hasPower(g, x, 'SO'));
      if (!p || (!g.mem.life && !g.mem.death)) return false;
      s.actors = [p.id];
      const victims = [g.mem.victim, g.mem.gmVictim].filter(Boolean);
      s.witch = { victims, life: g.mem.life, death: g.mem.death, targets: living(g).filter((x) => x.id !== p.id).map((x) => x.id) };
    },
    apply: (g, s) => {
      const w = s.witchChoice || {};
      if (w.save && g.mem.life) { g.mem.saved = w.save; g.mem.life = false; log(g, `La Sorcière sauve ${name(g, w.save)}.`); }
      if (w.kill && g.mem.death) { g.mem.poison = w.kill; g.mem.death = false; log(g, `La Sorcière empoisonne ${name(g, w.kill)}.`); }
    },
  },
  FL: {
    read: () => T('Le Joueur de Flûte se réveille et charme deux joueurs.'),
    after: 'Le Joueur de Flûte se rendort.',
    title: 'Charme deux joueurs',
    help: 'Tu gagnes quand tous les joueurs encore en vie sont charmés.',
    setup: (g, s) => {
      const p = holders(g, 'FL').find((x) => x.alive);
      if (!p) return false;
      const t = living(g).filter((x) => x.id !== p.id && !x.charmed);
      if (!t.length) return false;
      s.actors = [p.id];
      s.pick = { min: Math.min(2, t.length), max: Math.min(2, t.length), targets: t.map((x) => x.id) };
    },
    apply: (g, s) => {
      for (const id of s.choice || []) byId(g, id).charmed = true;
      if (s.choice?.length) log(g, `Le Joueur de Flûte charme ${s.choice.map((id) => name(g, id)).join(' et ')}.`);
    },
  },
  charmed: {
    read: () => T('Les joueurs charmés se réveillent, se reconnaissent, puis se rendorment.'),
    setup: (g, s) => {
      s.actors = living(g).filter((p) => p.charmed).map((p) => p.id);
      if (!s.actors.length) return false;
      s.info = true;
    },
  },
  dawn: {
    read: () => T('Le jour se lève, tout le village se réveille.'),
    enter: (g, s) => { s.info = true; resolveNight(g); },
  },
  // ---- jour
  cand: {
    read: () => T('Élection du maire : qui veut se présenter ?'),
    after: 'Clore les candidatures',
    enter: (g, s) => { s.info = true; for (const p of g.players) p.candidate = false; },
  },
  mayor: {
    read: () => T('Chaque candidat a quelques mots pour convaincre, puis tout le monde vote pour le maire.'),
    enter: (g) => openVote(g, 'mayor'),
  },
  vote: {
    read: () => T('Débat : qui est le loup ? Votez avant la fin du chrono.'),
    enter: (g) => openVote(g, 'lynch'),
  },
  CH: {
    read: () => T('Le Chasseur, dans son dernier souffle, emporte quelqu’un avec lui.'),
    title: 'Ton dernier tir',
    help: 'Tu emportes un joueur avec toi.',
    setup: (g, s) => {
      s.actors = [s.who];
      s.pick = { min: 1, max: 1, targets: living(g).map((x) => x.id) };
      s.day = true;
    },
    apply: (g, s) => {
      const t = s.choice?.[0];
      if (!t) return;
      log(g, `Le Chasseur ${name(g, s.who)} tire sur ${name(g, t)}.`);
      fx(g, 'tir');
      announceDeaths(g, kill(g, t, 'chasseur'), 'Le Chasseur a tiré.');
    },
  },
  succ: {
    read: () => T('Le maire est mort : il désigne son successeur.'),
    title: 'Désigne ton successeur',
    help: 'Il deviendra maire, avec une voix qui compte double.',
    setup: (g, s) => {
      const t = living(g).map((x) => x.id);
      if (!t.length) return false;
      s.actors = [s.who];
      s.pick = { min: 1, max: 1, targets: t };
      s.day = true;
    },
    apply: (g, s) => {
      const t = s.choice?.[0];
      if (!t) return;
      for (const p of g.players) p.mayor = false;
      byId(g, t).mayor = true;
      fx(g, 'maire');
      announce(g, 'mayor', `${name(g, t)} devient maire.`, [t]);
      log(g, `${name(g, t)} devient maire.`);
    },
  },
  bouc: {
    read: () => T('Le bouc émissaire désigne qui pourra voter au prochain vote.'),
    title: 'Qui pourra voter demain ?',
    help: 'Coche les joueurs autorisés à voter au prochain vote. Tu peux ne cocher personne.',
    setup: (g, s) => {
      const t = living(g).map((x) => x.id);
      if (!t.length) return false;
      s.actors = [s.who];
      s.pick = { min: 0, max: t.length, targets: t };
      s.day = true;
    },
    apply: (g, s) => {
      const ids = s.choice || [];
      g.mem.boucVoters = { d: g.d + 1, ids };
      announce(g, 'info', ids.length ? `Au prochain vote, seuls votent : ${ids.map((id) => name(g, id)).join(', ')}.` : 'Au prochain vote, personne ne vote.', ids);
      log(g, `Le bouc émissaire autorise ${ids.length} joueur(s) à voter demain.`);
    },
  },
  tie: {
    read: () => T('Égalité : le maire tranche entre les ex aequo.'),
    title: 'Égalité : c’est toi qui tranches',
    help: 'Choisis qui le village élimine.',
    setup: (g, s) => {
      s.actors = [s.who];
      s.pick = { min: 1, max: 1, targets: s.tied };
      s.day = true;
    },
    apply: (g, s) => {
      const t = s.choice?.[0];
      if (t) eliminate(g, t);
    },
  },
};

function nightQueue(g) {
  const q = ['sleep'];
  if (g.n === 1) {
    if (inComp(g, 'CU')) q.push('CU', 'lovers');
    if (inComp(g, 'S2')) q.push('S2');
    if (inComp(g, 'F3')) q.push('F3');
    if (inComp(g, 'ES')) q.push('ES');
  }
  for (const k of ['VO', 'RE', 'SA']) if (inComp(g, k)) q.push(k);
  q.push('LG');
  if (inComp(g, 'LB') && g.n % 2 === 0) q.push('LB');
  if (inComp(g, 'IP')) q.push('IP');
  if (inComp(g, 'GM')) q.push('GM');
  if (inComp(g, 'SO')) q.push('SO');
  if (inComp(g, 'FL')) q.push('FL', 'charmed');
  if (inComp(g, 'CO')) q.push('CO');
  q.push('dawn');
  return q.map((key) => ({ key }));
}

function dayQueue(g) {
  const q = [];
  if (g.options.mayor && g.d === 1 && !g.players.some((p) => p.mayor && p.alive)) {
    if (g.mode !== 'single') q.push({ key: 'cand' });
    q.push({ key: 'mayor' });
  }
  q.push({ key: 'vote' });
  return q;
}

function enterStep(g, s) {
  const def = STEPS[s.key];
  Object.assign(s, { id: nid(g), actors: s.actors || [], picks: {}, choice: null, done: false, fake: false, at: Date.now() });
  if (def.setup && def.setup(g, s) === false) {
    // Rôle absent, mort ou sans pouvoir : le meneur fait semblant pour ne rien trahir.
    const callable = ['CU', 'ES', 'VO', 'RE', 'SA', 'CO', 'IP', 'LB', 'GM', 'SO', 'FL'].includes(s.key);
    if (!callable || !g.options.fakeDead || !inComp(g, s.key)) return false;
    s.fake = true;
    s.actors = [];
  }
  if (def.enter) def.enter(g, s);
  if (s.key === 'LG' && !s.fake) g.mem.packMet = true; // les loups se découvrent en ouvrant les yeux, pas en lisant leur carte
  if (s.actors.length && g.options.vibrate && !s.day) s.buzz = s.actors.slice();
  return true;
}

function leaveStep(g) {
  const s = g.step;
  if (!s || s.fake) return;
  const def = STEPS[s.key];
  if (def?.apply) def.apply(g, s);
}

// Passe à l'étape suivante en générant la suite de la partie quand la file est vide.
function advance(g) {
  for (let guard = 0; guard < 80; guard++) {
    if (g.result) { g.step = { key: 'end', id: nid(g) }; g.phase = PHASE.end; return; }
    if (!g.queue.length) {
      if (g.step?.key === 'deal' || g.step?.key === 'vote' || g.step?.key === 'tie' || g.stage === 'day') {
        g.n += 1; g.stage = 'night'; g.ann = [];
        g.mem = { ...g.mem, protect: null, victim: null, gmVictim: null, lbVictim: null, saved: null, poison: null, infect: false, crow: null, nightDead: null };
        g.queue = nightQueue(g);
        log(g, `Nuit ${g.n}.`);
        if (g.mem.cvDue) rustyBlade(g);
      } else {
        g.d += 1; g.stage = 'day';
        g.queue = dayQueue(g);
      }
    }
    const s = g.queue.shift();
    if (enterStep(g, s)) { g.step = s; return; }
  }
  throw err('Boucle de déroulé : contacte Evan.');
}

// ---------------------------------------------------------------- nuit : résolution

function resolveNight(g) {
  const m = g.mem;
  const deaths = [];
  const attacked = (id, cause) => {
    if (!id) return;
    const p = byId(g, id);
    if (!p?.alive) return;
    // L'infection passe outre le Salvateur et la potion de vie ; l'Ancien y résiste une fois.
    if (cause === 'loups' && m.infect && id === m.victim) {
      if (p.role === 'AN' && m.ancien > 0) { m.ancien -= 1; return log(g, `L'Ancien résiste à l'infection.`); }
      p.infected = true;
      return log(g, `L'infection transforme ${p.name} en loup-garou.`);
    }
    if (m.protect === id && cause !== 'loupblanc') return log(g, `Le Salvateur protège ${p.name} de l'attaque.`);
    if (m.saved === id) return;
    if (p.role === 'AN' && m.ancien > 0 && (cause === 'loups' || cause === 'gml')) {
      m.ancien -= 1;
      return log(g, `L'Ancien résiste à l'attaque.`);
    }
    deaths.push(...kill(g, id, cause));
  };
  if (m.nightDead) { deaths.push(...m.nightDead.map((id) => byId(g, id))); m.nightDead = null; }
  attacked(m.victim, 'loups');
  attacked(m.gmVictim, 'gml');
  attacked(m.lbVictim, 'loupblanc');
  if (m.poison) { const p = byId(g, m.poison); if (p?.alive) deaths.push(...kill(g, p.id, 'sorciere')); }
  fx(g, 'jour');
  announceDeaths(g, deaths, deaths.length ? null : 'Personne n’est mort cette nuit.');
  // Le Montreur d'Ours grogne si un de ses voisins vivants est un loup.
  const mo = holders(g, 'MO').find((p) => hasPower(g, p, 'MO'));
  if (mo) {
    const growl = neighbors(g, mo).some((x) => x.alive && isWolf(x));
    announce(g, 'bear', growl ? "L'ours du Montreur grogne !" : "L'ours du Montreur reste calme.", []);
    if (growl) fx(g, 'ours');
  }
  if (g.mem.crow && byId(g, g.mem.crow)?.alive) announce(g, 'crow', `Le Corbeau a désigné ${name(g, g.mem.crow)} : 2 voix contre lui au vote.`, [g.mem.crow]);
  maybeEnd(g);
}

// L'épée rouillée : le loup meurt au début de la nuit suivante, sa mort est annoncée à l'aube.
function rustyBlade(g) {
  const w = byId(g, g.mem.cvDue);
  g.mem.cvDue = null;
  if (!w?.alive) return;
  const before = g.queue.length;
  const dead = kill(g, w.id, 'chevalier');
  // kill() met en tête de file les réactions (Chasseur, succession) : elles attendent l'aube.
  const extra = g.queue.splice(0, g.queue.length - before);
  const i = g.queue.findIndex((q) => q.key === 'dawn');
  g.queue.splice(i + 1, 0, ...extra);
  g.mem.nightDead = dead.map((p) => p.id);
}

// La fin de partie attend le tir du Chasseur, qui peut encore changer l'issue.
function maybeEnd(g) {
  if (!g.queue.some((q) => q.key === 'CH')) checkEnd(g);
}

// Tue un joueur et applique les conséquences immédiates. Renvoie tous les morts (chagrin compris).
export function kill(g, id, cause) {
  const p = byId(g, id);
  if (!p || !p.alive) return [];
  p.alive = false;
  p.candidate = false;
  p.death = { cause, n: g.n, d: g.d, stage: g.stage || 'night', at: Date.now() };
  const out = [p];
  if (isWolf(p)) g.mem.gmOn = false;
  if (p.role === 'AN' && ['vote', 'chasseur', 'sorciere'].includes(cause) && !g.mem.powersLost) {
    g.mem.powersLost = true;
    announce(g, 'info', "L'Ancien a été tué par le village : les villageois perdent leurs pouvoirs.", [p.id]);
  }
  if (p.role === 'CV' && (cause === 'loups' || cause === 'gml') && !g.mem.powersLost) {
    const w = cause === 'gml' ? holders(g, 'GM').find((x) => x.alive) : firstWolfLeft(g, p);
    if (w) g.mem.cvDue = w.id;
  }
  for (const es of g.players) {
    if (es.role === 'ES' && es.alive && es.model === p.id && !es.feral) { es.feral = true; log(g, `${es.name}, l'Enfant Sauvage, devient un loup.`); }
  }
  if (p.role === 'CH' && !(g.mem.powersLost)) g.queue.unshift({ key: 'CH', who: p.id });
  if (p.mayor && p.role === 'ID' && !g.mem.powersLost) {
    p.mayor = false;
    announce(g, 'info', 'Le village n’a plus de maire.', []);
  } else if (p.mayor) g.queue.unshift({ key: 'succ', who: p.id });
  log(g, (DEATH_TEXT[cause] || ((n) => `${n} quitte la partie.`))(p.name));
  if (p.lover) {
    const l = byId(g, p.lover);
    if (l?.alive) out.push(...kill(g, l.id, 'chagrin'));
  }
  return out;
}

// Formulations sans accord en genre : on ne connaît pas le genre des joueurs.
export const CAUSES = {
  loups: 'les loups', gml: 'le Grand Méchant Loup', loupblanc: 'le Loup Blanc', sorciere: 'la potion de la Sorcière',
  chasseur: 'le tir du Chasseur', chagrin: 'le chagrin', vote: 'le vote du village', chevalier: "l'épée rouillée du Chevalier",
  bouc: 'le sacrifice du bouc émissaire', meneur: 'décision du meneur',
};
const DEATH_TEXT = {
  loups: (n) => `Les loups ont dévoré ${n}.`, gml: (n) => `Le Grand Méchant Loup a dévoré ${n}.`, loupblanc: (n) => `Le Loup Blanc a dévoré ${n}.`,
  sorciere: (n) => `La Sorcière a empoisonné ${n}.`, chasseur: (n) => `Le Chasseur a abattu ${n}.`, chagrin: (n) => `${n} meurt de chagrin.`,
  vote: (n) => `Le village a éliminé ${n}.`, chevalier: (n) => `L'épée rouillée du Chevalier emporte ${n}.`,
  bouc: (n) => `Le village sacrifie ${n}, le bouc émissaire.`, meneur: (n) => `Le meneur retire ${n} de la partie.`,
};

function announceDeaths(g, deaths, emptyText) {
  if (!deaths.length) {
    if (emptyText) announce(g, 'calm', emptyText, []);
    return;
  }
  fx(g, 'mort');
  for (const p of deaths) announce(g, 'death', (DEATH_TEXT[p.death.cause] || ((n) => `${n} quitte la partie.`))(p.name), [p.id]);
}

function announce(g, kind, text, ids) {
  g.ann.push({ id: nid(g), kind, text, ids, n: g.n, d: g.d, at: Date.now() });
  if (g.ann.length > 30) g.ann.shift();
}

// ---------------------------------------------------------------- votes

function openVote(g, kind, { targets: only, revote = false, secs } = {}) {
  let voters = living(g).filter((p) => p.canVote).map((p) => p.id);
  const bv = g.mem.boucVoters;
  if (kind === 'lynch' && bv && bv.d === g.d) voters = voters.filter((id) => bv.ids.includes(id));
  let targets = living(g).map((p) => p.id);
  if (kind === 'mayor') {
    const cands = living(g).filter((p) => p.candidate).map((p) => p.id);
    if (cands.length) targets = cands;
  }
  if (only) targets = targets.filter((id) => only.includes(id));
  g.vote = { id: nid(g), kind, open: true, revote, voters, targets, ballots: {}, locked: {}, result: null };
  startTimer(g, secs || (kind === 'mayor' ? g.options.mayorDebate : g.options.debate));
}

// Égalité sans bouc ni maire : second vote limité aux ex aequo, une seule fois.
function revote(g, kind, lead) {
  announce(g, 'info', `Égalité entre ${lead.map((id) => name(g, id)).join(' et ')} : on revote entre eux.`, lead);
  log(g, `Égalité : second vote entre ${lead.map((id) => name(g, id)).join(', ')}.`);
  openVote(g, kind, { targets: lead, revote: true, secs: 60 });
}

export function castVote(g, pid, target, lock) {
  const v = g.vote;
  if (!v || !v.open) throw err('Le vote est fermé.');
  if (!v.voters.includes(pid)) throw err('Tu ne peux pas voter.');
  if (target !== null && !v.targets.includes(target)) throw err('Vote impossible.');
  if (target === pid && v.kind === 'lynch') throw err('Tu ne peux pas voter contre toi.');
  if (target && v.kind === 'lynch' && byId(g, pid)?.lover === target) throw err('Tu ne peux pas voter contre ton amour.');
  if (target === null) { delete v.ballots[pid]; delete v.locked[pid]; }
  else { v.ballots[pid] = target; if (lock) v.locked[pid] = true; else delete v.locked[pid]; }
  touch(g);
}

export function tally(g) {
  const v = g.vote;
  const counts = {};
  for (const [voter, t] of Object.entries(v.ballots)) {
    if (!v.locked[voter] && g.mode !== 'single') continue;
    const w = v.kind === 'lynch' && byId(g, voter)?.mayor ? 2 : 1;
    counts[t] = (counts[t] || 0) + w;
  }
  if (v.kind === 'lynch' && !v.revote && g.mem.crow && v.targets.includes(g.mem.crow)) counts[g.mem.crow] = (counts[g.mem.crow] || 0) + 2;
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const top = rows.length ? rows[0][1] : 0;
  const lead = rows.filter((r) => r[1] === top).map((r) => r[0]);
  return { counts, lead: top ? lead : [] };
}

export function closeVote(g) {
  const v = g.vote;
  if (!v || !v.open) return;
  v.open = false;
  stopTimer(g);
  const { counts, lead } = tally(g);
  v.result = { counts, lead };
  fx(g, 'gong');
  const multi = g.mode !== 'single';
  if (v.kind === 'mayor') {
    if (lead.length === 1) setMayor(g, lead[0]);
    else if (lead.length > 1 && multi && !v.revote) revote(g, 'mayor', lead);
    else if (lead.length > 1 && v.revote) {
      announce(g, 'info', 'Nouvelle égalité : tirage au sort.', lead);
      setMayor(g, lead[rnd(lead.length)]);
    } else v.result.pending = lead.length ? 'tie' : 'none';
  } else if (lead.length === 1) {
    eliminate(g, lead[0]);
  } else if (lead.length > 1) {
    const bouc = !g.mem.powersLost && holders(g, 'BO').find((p) => p.alive);
    const mayor = living(g).find((p) => p.mayor && v.voters.includes(p.id));
    const mv = mayor && (v.locked[mayor.id] || !multi) ? v.ballots[mayor.id] : null;
    if (bouc) {
      announce(g, 'info', 'Égalité : le bouc émissaire paie pour tout le monde.', [bouc.id]);
      announceDeaths(g, kill(g, bouc.id, 'bouc'));
      g.queue.unshift({ key: 'bouc', who: bouc.id });
      maybeEnd(g);
    } else if (mv && lead.includes(mv)) {
      announce(g, 'info', 'Égalité : le vote du maire tranche.', [mayor.id]);
      eliminate(g, mv);
    } else if (mayor) {
      g.queue.unshift({ key: 'tie', who: mayor.id, tied: lead });
      v.result.pending = 'tie';
    } else if (multi && !v.revote) {
      revote(g, 'lynch', lead);
    } else if (v.revote) {
      announce(g, 'calm', 'Nouvelle égalité : personne n’est éliminé aujourd’hui.', []);
    } else {
      v.result.pending = 'tie';
      announce(g, 'info', 'Égalité : le meneur décide.', lead);
    }
  } else {
    announce(g, 'calm', 'Personne n’a voté : personne n’est éliminé.', []);
  }
  touch(g);
}

function setMayor(g, id) {
  for (const p of g.players) p.mayor = false;
  byId(g, id).mayor = true;
  g.vote.result.mayor = id;
  fx(g, 'maire');
  announce(g, 'mayor', `${name(g, id)} devient maire.`, [id]);
  log(g, `${name(g, id)} devient maire.`);
}

function eliminate(g, id) {
  const p = byId(g, id);
  if (!p?.alive) return;
  if (p.role === 'ID' && !p.idiotShown && !g.mem.powersLost) {
    p.idiotShown = true;
    p.canVote = false;
    if (p.mayor) { p.mayor = false; announce(g, 'info', `${p.name} perd son titre : le village n’a plus de maire.`, [p.id]); }
    announce(g, 'idiot', `${p.name} est l'Idiot du village : le village l'épargne, mais ${p.name} ne vote plus.`, [p.id]);
    log(g, `Le village épargne ${p.name}, l'Idiot du village.`);
    return;
  }
  announceDeaths(g, kill(g, id, 'vote'));
  maybeEnd(g);
}

// ---------------------------------------------------------------- chrono

export function startTimer(g, secs) {
  g.timer = { endsAt: Date.now() + secs * 1000, dur: secs, left: null };
  touch(g);
}
export function addTimer(g, secs) {
  if (!g.timer) return startTimer(g, secs);
  if (g.timer.left != null) g.timer.left = Math.max(0, g.timer.left + secs * 1000);
  else g.timer.endsAt = Math.max(Date.now(), g.timer.endsAt) + secs * 1000;
  g.timer.dur += secs;
  touch(g);
}
export function pauseTimer(g) {
  if (!g.timer || g.timer.left != null) return;
  g.timer.left = Math.max(0, g.timer.endsAt - Date.now());
  touch(g);
}
export function resumeTimer(g) {
  if (!g.timer || g.timer.left == null) return;
  g.timer.endsAt = Date.now() + g.timer.left;
  g.timer.left = null;
  touch(g);
}
export function stopTimer(g) {
  if (g.timer) { g.timer = null; touch(g); }
}

// Appelé chaque seconde par le serveur : la fin du chrono ferme le vote en cours.
export function tick(g) {
  if (g.timer && g.timer.left == null && Date.now() >= g.timer.endsAt) {
    g.timer = null;
    if (g.vote?.open) closeVote(g);
    else fx(g, 'gong');
    touch(g);
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- fin de partie

export function checkEnd(g) {
  if (g.result) return g.result;
  const alive = living(g);
  const lovers = g.mem.lovers ? g.mem.lovers.map((id) => byId(g, id)) : null;
  const mixed = lovers && isWolf(lovers[0]) !== isWolf(lovers[1]);
  const fl = holders(g, 'FL').find((p) => p.alive);
  let w = null;
  if (!alive.length) w = { camp: 'personne', ids: [] };
  else if (fl && alive.every((p) => p.id === fl.id || p.charmed)) w = { camp: 'flute', ids: [fl.id] };
  else if (mixed && alive.length === 2 && lovers.every((p) => p.alive)) w = { camp: 'amoureux', ids: lovers.map((p) => p.id) };
  else {
    const wolves = alive.filter(isWolf);
    const others = alive.filter((p) => !isWolf(p));
    const lb = alive.find((p) => p.role === 'LB');
    if (lb && alive.length === 1) w = { camp: 'loupblanc', ids: [lb.id] };
    else if (!wolves.length && !(fl && !isWolf(fl))) w = { camp: 'village', ids: g.players.filter((p) => !isWolf(p) && ROLES[p.role].camp === 'V').map((p) => p.id) };
    else if (!others.length && !lb) w = { camp: 'loups', ids: g.players.filter((p) => isWolf(p) && p.role !== 'LB').map((p) => p.id) };
  }
  if (w) finish(g, w);
  return g.result;
}

export const WIN_LABEL = {
  village: 'Le village gagne', loups: 'Les loups-garous gagnent', amoureux: 'Les amoureux gagnent',
  loupblanc: 'Le Loup Blanc gagne', flute: 'Le Joueur de Flûte gagne', personne: 'Personne ne gagne',
};

export function finish(g, w) {
  g.result = { camp: w.camp, ids: w.ids, label: WIN_LABEL[w.camp] };
  g.queue = [];
  g.vote = g.vote ? { ...g.vote, open: false } : null;
  g.timer = null;
  g.endedAt = Date.now();
  fx(g, w.camp === 'loups' || w.camp === 'loupblanc' ? 'victoireLoups' : 'victoire');
  log(g, `${g.result.label}.`);
}

// ---------------------------------------------------------------- actions

function snapshot(g) {
  const { undo, ...rest } = g;
  g.undo.push(JSON.stringify(rest));
  if (g.undo.length > 40) g.undo.shift();
}

export function undo(g) {
  const last = g.undo.pop();
  if (!last) throw err('Rien à annuler.');
  const prev = JSON.parse(last);
  const keep = g.undo;
  for (const k of Object.keys(g)) delete g[k];
  Object.assign(g, prev, { undo: keep });
  touch(g);
}

// Choix d'un joueur (ou du meneur à sa place) pendant l'étape en cours.
export function pick(g, by, targets, { asNarrator = false } = {}) {
  const s = g.step;
  if (!s || !s.pick) throw err('Rien à choisir maintenant.');
  if (!asNarrator && !s.actors.includes(by)) throw err("Ce n'est pas ton tour.");
  const t = [...new Set((targets || []).filter(Boolean))];
  if (t.length < s.pick.min || t.length > s.pick.max) throw err(s.pick.min === s.pick.max ? `Choisis ${s.pick.min} joueur${s.pick.min > 1 ? 's' : ''}.` : 'Choix invalide.');
  if (t.some((id) => !s.pick.targets.includes(id))) throw err('Ce joueur ne peut pas être choisi.');
  if (s.done && !s.team && !asNarrator) throw err('Ton choix est déjà fait.');
  if (s.team && !asNarrator) {
    s.picks[by] = t;
    const all = s.actors.map((id) => s.picks[id]?.[0]);
    if (all.every((x) => x && x === all[0])) { s.choice = [all[0]]; s.done = true; }
    else { s.choice = null; s.done = false; }
  } else {
    s.picks[by] = t;
    s.choice = t;
    s.done = true;
    const def = STEPS[s.key];
    if (def.result && t.length) s.result = def.result(g, s);
  }
  touch(g);
}

export function confirmIP(g, by, yes, { asNarrator = false } = {}) {
  const s = g.step;
  if (!s || s.key !== 'IP' || s.fake) throw err('Rien à décider maintenant.');
  if (!asNarrator && !s.actors.includes(by)) throw err("Ce n'est pas ton tour.");
  s.yes = !!yes; s.done = true;
  touch(g);
}

export function witch(g, by, { save, kill: k }, { asNarrator = false } = {}) {
  const s = g.step;
  if (!s || s.key !== 'SO' || s.fake) throw err("Ce n'est pas le tour de la Sorcière.");
  if (!asNarrator && !s.actors.includes(by)) throw err("Ce n'est pas ton tour.");
  if (save && (!s.witch.life || !s.witch.victims.includes(save))) throw err('Potion de vie impossible.');
  if (k && (!s.witch.death || !s.witch.targets.includes(k))) throw err('Potion de mort impossible.');
  s.witchChoice = { save: save || null, kill: k || null };
  s.done = true;
  touch(g);
}

export function seen(g, by) {
  const s = g.step;
  if (s && s.actors.includes(by)) { s.seen = { ...(s.seen || {}), [by]: true }; touch(g); }
}

export function candidate(g, pid, on) {
  if (g.step?.key !== 'cand') throw err('Les candidatures sont fermées.');
  const p = byId(g, pid);
  if (!p?.alive) throw err('Seuls les vivants peuvent se présenter.');
  p.candidate = !!on;
  touch(g);
}

// Bouton « Suivant » du meneur.
export function next(g, { force = false } = {}) {
  if (g.phase === PHASE.lobby) throw err('Lance la partie depuis le lobby.');
  if (g.phase === PHASE.end) throw err('La partie est finie.');
  const s = g.step;
  if (s?.key === 'deal' && s.idx < s.pass.length && !force) throw err('Tout le monde n’a pas encore vu sa carte.');
  if (s && s.pick && !s.done && !s.fake && !force) throw err('En attente du choix.');
  if (s?.key === 'SO' && !s.done && !s.fake && !force) throw err('En attente de la Sorcière.');
  if (s?.key === 'IP' && !s.done && !s.fake && !force) throw err("En attente de l'Infect Père des Loups.");
  if ((s?.key === 'vote' || s?.key === 'mayor') && g.vote?.open) {
    if (!force) throw err('Le vote est encore ouvert.');
    closeVote(g);
    if (g.vote?.open) { touch(g); return; } // égalité : un second vote vient de s'ouvrir
  }
  if ((s?.key === 'vote' || s?.key === 'mayor') && g.vote?.result?.pending === 'tie' && !g.queue.some((q) => q.key === 'tie') && !force) {
    throw err('Égalité : choisis qui est éliminé ou passe.');
  }
  snapshot(g);
  if (s?.key === 'deal') { g.phase = PHASE.play; g.stage = 'deal'; }
  leaveStep(g);
  if (s?.key === 'mayor' || s?.key === 'vote') g.vote = null;
  checkEnd(g);
  advance(g);
  touch(g);
}

export function dealNext(g) {
  const s = g.step;
  if (s?.key !== 'deal') return;
  if (s.idx < s.pass.length) s.idx += 1;
  touch(g);
}

// Le meneur tranche une égalité sans maire, ou élimine directement (mode un seul téléphone).
export function decide(g, target) {
  const v = g.vote;
  if (!v) throw err('Pas de vote en cours.');
  snapshot(g);
  if (v.open) { v.open = false; stopTimer(g); v.result = v.result || { counts: {}, lead: [] }; }
  v.result = { ...(v.result || {}), pending: null, decided: target || null };
  g.queue = g.queue.filter((q) => q.key !== 'tie');
  if (v.kind === 'mayor') { if (target) setMayor(g, target); }
  else if (target) eliminate(g, target);
  else announce(g, 'calm', 'Personne n’est éliminé aujourd’hui.', []);
  touch(g);
}

export function manualKill(g, id, alive) {
  snapshot(g);
  const p = byId(g, id);
  if (!p) throw err('Joueur introuvable.');
  if (alive) { p.alive = true; p.death = null; }
  else announceDeaths(g, kill(g, id, 'meneur'));
  checkEnd(g);
  touch(g);
}

export function endNow(g, camp) {
  if (!WIN_LABEL[camp]) throw err('Camp inconnu.');
  snapshot(g);
  const ids = camp === 'village' ? g.players.filter((p) => !isWolf(p) && ROLES[p.role].camp === 'V').map((p) => p.id)
    : camp === 'loups' ? g.players.filter((p) => isWolf(p) && p.role !== 'LB').map((p) => p.id)
      : camp === 'amoureux' ? (g.mem.lovers || [])
        : camp === 'loupblanc' ? holders(g, 'LB').map((p) => p.id)
          : camp === 'flute' ? holders(g, 'FL').map((p) => p.id) : [];
  finish(g, { camp, ids });
  g.step = { key: 'end', id: nid(g) };
  g.phase = PHASE.end;
  touch(g);
}

// Rejouer avec les mêmes joueurs : retour au lobby, mêmes profils.
export function rematch(g) {
  for (const p of g.players) Object.assign(p, { role: null, card: null, alive: true, death: null, ready: false, lover: null, charmed: false, infected: false, feral: false, model: null, mayor: false, canVote: true, idiotShown: false, candidate: false });
  Object.assign(g, { id: rid(9), phase: PHASE.lobby, n: 0, d: 0, step: null, queue: [], mem: {}, vote: null, timer: null, ann: [], log: [], result: null, undo: [], startedAt: null, endedAt: null, stage: null, recorded: false });
  recompose(g);
  touch(g);
}

// ---------------------------------------------------------------- vues

const FX_TTL = 20000;
function fx(g, key, to = null) {
  g.fx.push({ id: nid(g), key, to, at: Date.now() });
  if (g.fx.length > 8) g.fx.shift();
}

function log(g, text) {
  g.log.push({ t: Date.now(), n: g.n, d: g.d, stage: g.stage || null, text });
  if (g.log.length > 400) g.log.shift();
}

export function touch(g) { g.ver += 1; g.updatedAt = Date.now(); }

const err = (m) => Object.assign(new Error(m), { status: 400, expose: true });

const pub = (g, p, me, full) => ({
  id: p.id, name: p.name, photo: p.photo, profileId: p.profileId, phone: p.phone, fake: !!p.fake, alive: p.alive, ready: p.ready,
  mayor: p.mayor, candidate: p.candidate, idiot: p.idiotShown,
  death: p.death ? { cause: p.death.cause, text: CAUSES[p.death.cause], n: p.death.n, d: p.death.d, stage: p.death.stage } : null,
  role: full || (p.death && g.options.revealDead) || p.idiotShown || p.id === me?.id ? p.role : null,
  ...(full ? { lover: p.lover, charmed: p.charmed, infected: p.infected, feral: p.feral, model: p.model, wolf: isWolf(p), canVote: p.canVote } : {}),
});

function stepPublic(g) {
  const s = g.step;
  if (!s) return null;
  const night = g.stage === 'night' && s.key !== 'dawn' && !s.day;
  return { key: s.key, id: s.id, night, day: !night };
}

function actView(g, s, me) {
  if (!s || !s.actors?.includes(me.id) || s.fake) return null;
  if (g.options.classic && !s.day) return null;
  const def = STEPS[s.key] || {};
  const a = { key: s.key, id: s.id, title: def.title || null, help: def.help || null, done: s.done, seen: !!s.seen?.[me.id], night: !s.day, buzz: !!s.buzz?.includes(me.id) };
  if (s.pick) a.pick = { min: s.pick.min, max: s.pick.max, targets: s.pick.targets, mine: s.picks[me.id] || null, choice: s.choice };
  if (s.team) a.team = s.actors.map((id) => ({ id, name: name(g, id), pick: s.picks[id]?.[0] || null }));
  if (s.result) a.result = s.result;
  if (s.key === 'IP') a.confirm = { victim: s.confirm.victim, yes: s.yes ?? null };
  if (s.key === 'SO') a.witch = { ...s.witch, choice: s.witchChoice || null };
  if (s.key === 'lovers' || s.key === 'S2' || s.key === 'F3' || s.key === 'charmed') a.group = s.actors.filter((id) => id !== me.id);
  if (s.key === 'tie') a.tied = s.tied;
  return a;
}

export function playerView(g, me) {
  const s = g.step;
  const full = g.phase === PHASE.end || (!me.alive && g.options.deadSee && g.phase === PHASE.play);
  const wolfTeam = isWolf(me) ? g.players.filter((p) => p.id !== me.id && isWolf(p) && p.role !== undefined).map((p) => p.id) : [];
  const out = {
    as: 'player', code: g.code, mode: g.mode, phase: g.phase, stage: g.stage || null, n: g.n, d: g.d, ver: g.ver,
    me: {
      id: me.id, name: me.name, photo: me.photo, alive: me.alive, role: me.role, ready: me.ready, mayor: me.mayor,
      candidate: me.candidate, canVote: me.canVote, lover: me.lover, charmed: me.charmed, infected: me.infected, feral: me.feral,
      wolf: isWolf(me), wolves: g.phase === PHASE.end || (g.phase !== PHASE.lobby && g.mem?.packMet) ? wolfTeam : null,
      siblings: me.role && ROLES[me.role]?.group ? g.players.filter((p) => p.id !== me.id && p.role === me.role).map((p) => p.id) : [],
      charmedWith: me.charmed ? g.players.filter((p) => p.id !== me.id && p.charmed && p.alive).map((p) => p.id) : [],
      loverMixed: me.lover ? isWolf(me) !== isWolf(byId(g, me.lover)) : false,
      model: me.model,
    },
    players: g.players.map((p) => pub(g, p, me, full)),
    comp: g.comp, options: { vibrate: g.options.vibrate, mayor: g.options.mayor },
    step: stepPublic(g),
    act: g.phase === PHASE.play ? actView(g, s, me) : null,
    timer: g.timer,
    vote: g.vote ? voteView(g, me) : null,
    ann: g.ann.slice(-12),
    fx: g.fx.filter((f) => Date.now() - f.at < FX_TTL && (!f.to || f.to.includes(me.id))),
    result: g.result ? { ...g.result } : null,
    narrator: g.narrator.name,
  };
  // À distance, la Petite Fille aperçoit la cible des loups, sans savoir qui ils sont.
  if (g.options.remote && s?.key === 'LG' && me.alive && me.role === 'PF' && !g.mem.powersLost) {
    const t = Object.values(s.picks).map((x) => x?.[0]).filter(Boolean);
    out.spy = [...new Set(t)];
  }
  return out;
}

function voteView(g, me) {
  const v = g.vote;
  const out = {
    id: v.id, kind: v.kind, open: v.open, revote: !!v.revote, targets: v.targets, canVote: v.voters.includes(me?.id),
    mine: me ? v.ballots[me.id] || null : null, locked: me ? !!v.locked[me.id] : false,
    count: Object.keys(v.locked).length, total: v.voters.length,
    crow: v.kind === 'lynch' ? g.mem.crow || null : null,
  };
  if (!v.open && v.result) {
    out.result = v.result;
    out.ballots = Object.fromEntries(Object.entries(v.ballots).filter(([k]) => v.locked[k] || g.mode === 'single'));
  }
  return out;
}

export function narratorView(g) {
  const s = g.step;
  const def = s ? STEPS[s.key] : null;
  const v = g.vote;
  return {
    as: 'narrator', code: g.code, mode: g.mode, phase: g.phase, stage: g.stage || null, n: g.n, d: g.d, ver: g.ver, test: !!g.test,
    options: g.options, comp: g.comp, prefs: g.prefs, compNote: g.phase === PHASE.lobby ? compNote(g) : null, balance: balance(Math.max(g.players.length, 5), g.comp),
    players: g.players.map((p) => ({ ...pub(g, p, null, true), role: p.role, ready: p.ready, connected: !!p.connected })),
    step: s ? {
      key: s.key, id: s.id, read: def?.read ? def.read(g, s) : null, after: def?.after || null, title: def?.title || null,
      actors: s.actors || [], fake: !!s.fake, info: !!s.info, done: !!s.done, day: !!s.day, pick: s.pick || null, picks: s.picks || {},
      choice: s.choice || null, result: s.result || null, team: !!s.team, witch: s.witch || null, witchChoice: s.witchChoice || null,
      confirm: s.confirm || null, yes: s.yes ?? null, idx: s.idx, pass: s.pass, who: s.who || null, tied: s.tied || null, seen: s.seen || {},
    } : null,
    queue: g.queue.map((q) => q.key),
    mem: g.mem, timer: g.timer,
    vote: v ? { ...v, tally: tally(g), lockedCount: Object.keys(v.locked).length } : null,
    ann: g.ann.slice(-12), log: g.log.slice(-60),
    fx: g.fx.filter((f) => Date.now() - f.at < FX_TTL && !f.to),
    result: g.result, canUndo: g.undo.length > 0, takeover: g.takeover.map(({ token, secret, ...t }) => t),
  };
}

export function summary(g) {
  return {
    id: g.id, code: g.code, mode: g.mode, startedAt: g.startedAt, endedAt: g.endedAt,
    narrator: { profileId: g.narrator.profileId, name: g.narrator.name },
    result: g.result ? { camp: g.result.camp } : null, nights: g.n, days: g.d,
    players: g.players.map((p) => ({
      profileId: p.profileId, name: p.name, role: p.role, wolf: isWolf(p), alive: p.alive,
      won: !!g.result?.ids?.includes(p.id), death: p.death ? { cause: p.death.cause, n: p.death.n, d: p.death.d, stage: p.death.stage } : null,
      mayor: p.mayor, lover: p.lover ? byId(g, p.lover)?.profileId || null : null, charmed: p.charmed, infected: p.infected,
    })),
  };
}
