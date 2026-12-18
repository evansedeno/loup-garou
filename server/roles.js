// camp: V village, L loups, S solo. wolf: se réveille avec les loups. w: poids pour l'équilibrage (positif = aide le village).
export const ROLES = {
  LG: { name: 'Loup-Garou', camp: 'L', wolf: true, w: -6, desc: "Chaque nuit, avec les autres loups, vous choisissez une victime. Le jour, fais-toi passer pour un villageois." },
  VI: { name: 'Simple Villageois', camp: 'V', w: 1, desc: "Aucun pouvoir. Débusque les loups et vote juste." },
  VO: { name: 'Voyante', camp: 'V', w: 7, desc: "Chaque nuit, tu découvres la carte d'un joueur de ton choix." },
  SO: { name: 'Sorcière', camp: 'V', w: 4, desc: "Tu as une potion de vie et une potion de mort, chacune utilisable une seule fois dans la partie." },
  CH: { name: 'Chasseur', camp: 'V', w: 3, desc: "Quand tu meurs, tu élimines aussitôt un joueur de ton choix." },
  CU: { name: 'Cupidon', camp: 'V', w: -3, desc: "La première nuit, tu désignes deux amoureux. Si l'un meurt, l'autre meurt aussi." },
  PF: { name: 'Petite Fille', camp: 'V', w: 2, desc: "Pendant le tour des loups, tu peux entrouvrir les yeux pour les espionner. Si tu te fais griller, tu risques gros." },
  SA: { name: 'Salvateur', camp: 'V', w: 3, desc: "Chaque nuit, tu protèges un joueur de l'attaque des loups, toi compris. Jamais le même deux nuits de suite." },
  AN: { name: 'Ancien', camp: 'V', w: 2, desc: "Tu survis à la première attaque des loups. Si le village te tue, les villageois perdent leurs pouvoirs." },
  ID: { name: 'Idiot du village', camp: 'V', w: 2, desc: "Si le village vote contre toi, tu es révélé et gracié, mais tu ne votes plus." },
  RE: { name: 'Renard', camp: 'V', w: 3, desc: "La nuit, tu désignes un joueur : tu sais si lui ou un de ses deux voisins est un loup. Si aucun ne l'est, tu perds ton pouvoir." },
  CO: { name: 'Corbeau', camp: 'V', w: 2, desc: "Chaque nuit, tu peux désigner un joueur : il aura 2 voix contre lui au vote du lendemain." },
  MO: { name: "Montreur d'Ours", camp: 'V', w: 3, desc: "Chaque matin, si un de tes deux voisins vivants est un loup, l'ours grogne." },
  CV: { name: "Chevalier à l'épée rouillée", camp: 'V', w: 3, desc: "Si les loups te dévorent, le premier loup à ta gauche meurt la nuit suivante, infecté par ton épée." },
  S2: { name: 'Sœur', camp: 'V', w: 4, q: 2, group: true, desc: "Vous êtes deux sœurs et vous vous connaissez. Vous pouvez vous faire confiance." },
  F3: { name: 'Frère', camp: 'V', w: 6, q: 3, group: true, desc: "Vous êtes trois frères et vous vous connaissez. Vous pouvez vous faire confiance." },
  BO: { name: 'Bouc émissaire', camp: 'V', w: 1, desc: "En cas d'égalité au vote, c'est toi qui meurs à la place des ex aequo." },
  ES: { name: 'Enfant Sauvage', camp: 'V', w: -1, desc: "La première nuit, tu choisis un modèle. S'il meurt, tu deviens un loup." },
  LB: { name: 'Loup Blanc', camp: 'S', wolf: true, w: -5, desc: "Tu chasses avec les loups, mais tu joues seul : une nuit sur deux, tu peux dévorer un loup. Tu gagnes si tu es le dernier en vie." },
  GM: { name: 'Grand Méchant Loup', camp: 'L', wolf: true, w: -8, desc: "Tu chasses avec les loups. Tant qu'aucun loup n'est mort, tu dévores une victime de plus, seul, après eux." },
  IP: { name: 'Infect Père des Loups', camp: 'L', wolf: true, w: -9, desc: "Tu chasses avec les loups. Une fois dans la partie, tu peux transformer la victime des loups en loup au lieu de la tuer." },
  FL: { name: 'Joueur de Flûte', camp: 'S', w: -6, desc: "Tu joues seul. Chaque nuit, tu charmes deux joueurs. Tu gagnes quand tous les joueurs vivants sont charmés." },
};

export const SPECIALS = Object.keys(ROLES).filter((k) => k !== 'LG' && k !== 'VI');
export const qty = (k) => ROLES[k].q || 1;

export function cardsCount(comp) {
  return Object.entries(comp).reduce((a, [k, c]) => a + (k === 'VI' ? 0 : c * qty(k)), 0);
}

// ---------------------------------------------------------------- équilibrage
// Échelle d'Ultimate Werewolf (villageois +1, loup -6) adaptée aux rôles de Thiercelieux.
// min : nombre de joueurs à partir duquel le rôle est proposé. pri : coût d'un rôle éligible laissé de côté.
// ext : rôle d'extension (léger malus, on préfère le jeu de base). wolf : loup spécial qui remplace un Loup-Garou.
export const BAL = {
  VO: { v: 7, min: 5, pri: 100 },
  SO: { v: 4, min: 7, pri: 6 },
  CH: { v: 3, min: 7, pri: 5 },
  CU: { v: -3, min: 8, pri: 3 },
  PF: { v: 2, min: 9, pri: 1 },
  BO: { v: 1, min: 10, pri: 0.4, ext: true },
  SA: { v: 3, min: 10, pri: 2.5, ext: true },
  ID: { v: 2, min: 10, pri: 1.5, ext: true },
  AN: { v: 2, min: 11, pri: 1.2, ext: true },
  RE: { v: 3, min: 11, pri: 1.2, ext: true },
  S2: { v: 4, min: 12, pri: 1.4, ext: true },
  CV: { v: 3, min: 12, pri: 1, ext: true },
  ES: { v: -2, min: 12, pri: 0.9, ext: true },
  CO: { v: 1, min: 12, pri: 0.6, ext: true },
  MO: { v: 3, min: 13, pri: 0.9, ext: true },
  FL: { v: -2, min: 14, pri: 0.5, ext: true, opt: true },
  F3: { v: 6, min: 16, pri: 0.8, ext: true },
  LB: { v: -5, min: 14, wolf: true, ext: true },
  GM: { v: -8, min: 15, wolf: true, ext: true },
  IP: { v: -9, min: 16, wolf: true, ext: true },
};

// Compositions éprouvées, utilisées telles quelles tant que le meneur ne change rien.
const TABLE = {
  5: { LG: 1, VO: 1 }, 6: { LG: 1, VO: 1 },
  7: { LG: 2, VO: 1, SO: 1, CH: 1 }, 8: { LG: 2, VO: 1, SO: 1, CH: 1, CU: 1 },
  9: { LG: 2, VO: 1, SO: 1, CH: 1, CU: 1 }, 10: { LG: 2, VO: 1, SO: 1, CH: 1, CU: 1 },
  11: { LG: 3, VO: 1, SO: 1, CH: 1, CU: 1, SA: 1 },
  12: { LG: 3, VO: 1, SO: 1, CH: 1, CU: 1, SA: 1, ID: 1 },
  13: { LG: 3, VO: 1, SO: 1, CH: 1, CU: 1, SA: 1, ID: 1, ES: 1 },
  14: { LG: 3, VO: 1, SO: 1, CH: 1, CU: 1, SA: 1, ID: 1, ES: 1 },
  15: { LG: 4, VO: 1, SO: 1, CH: 1, CU: 1, SA: 1, ID: 1, RE: 1 },
  16: { LG: 3, GM: 1, VO: 1, SO: 1, CH: 1, CU: 1, SA: 1, ID: 1, RE: 1, S2: 1 },
  17: { LG: 3, GM: 1, VO: 1, SO: 1, CH: 1, CU: 1, SA: 1, ID: 1, RE: 1, S2: 1 },
  18: { LG: 3, IP: 1, VO: 1, SO: 1, CH: 1, CU: 1, SA: 1, ID: 1, AN: 1, RE: 1, S2: 1 },
  19: { LG: 3, LB: 1, GM: 1, VO: 1, SO: 1, CH: 1, CU: 1, SA: 1, ID: 1, RE: 1, CV: 1, S2: 1 },
  20: { LG: 3, LB: 1, GM: 1, VO: 1, SO: 1, CH: 1, CU: 1, SA: 1, ID: 1, RE: 1, CV: 1, MO: 1, S2: 1 },
};

export function wolfRange(n) {
  if (n <= 6) return [1, 1];
  if (n <= 9) return [2, 2];
  if (n === 10) return [2, 3];
  if (n <= 14) return [3, 3];
  if (n <= 18) return [4, 4];
  if (n <= 20) return [4, 5];
  const w = Math.round(n / 4);
  return [w, w + 1];
}
export const target = (n) => (n <= 7 ? 4 : n <= 11 ? 2 : 0);
const wolvesOf = (comp) => Object.entries(comp).reduce((a, [k, c]) => a + (k === 'LG' || BAL[k]?.wolf ? c : 0), 0);

export function balance(n, comp) {
  const used = cardsCount(comp);
  const vil = n - used;
  let s = vil * ROLES.VI.w;
  for (const [k, c] of Object.entries(comp)) if (k !== 'VI' && c) s += (k === 'LG' ? ROLES.LG.w : BAL[k]?.v ?? ROLES[k].w) * c;
  return { score: s, target: target(n), villagers: vil, wolves: wolvesOf(comp) };
}

// Composition la plus proche de l'équilibre avec les choix du meneur :
// on = rôles imposés, off = rôles exclus, wolves = nombre de loups imposé (0 = auto).
// On part de la table éprouvée et on cherche le moins de changements possible qui garde l'équilibre.
// Programmation dynamique sur (cartes, somme) : instantané même à 24 joueurs.
const balCost = (d) => (d <= 1 ? 0 : d <= 3 ? (d - 1) * 1.5 : 3 + (d - 3) * 4);
const ADD = 2;

export function compose(n, prefs = {}) {
  n = Math.max(5, n | 0);
  const on = new Set((prefs.on || []).filter((k) => BAL[k]));
  const off = new Set((prefs.off || []).filter((k) => BAL[k] && !on.has(k)));
  const fixedW = prefs.wolves > 0 ? Math.min(prefs.wolves | 0, n - 1) : 0;
  const base = TABLE[Math.min(n, 20)];
  if (!on.size && !off.size && !fixedW && n <= 20) return { ...base };

  const [w0, w1] = wolfRange(n);
  const baseW = n <= 20 ? wolvesOf(base) : w0;
  const allowed = (k) => !off.has(k) && (on.has(k) || n >= BAL[k].min);
  const forced = new Set(on);
  if (!off.has('VO')) forced.add('VO');
  const vill = Object.keys(BAL).filter((k) => !BAL[k].wolf && allowed(k));
  const specials = Object.keys(BAL).filter((k) => BAL[k].wolf && allowed(k));
  const maxSpecial = Math.max(n >= 18 ? 2 : 1, specials.filter((k) => on.has(k)).length);
  const subsets = [[]];
  for (const k of specials) for (const s of subsets.slice()) if (s.length < maxSpecial) subsets.push([...s, k]);
  const ws = fixedW ? [fixedW] : [w0 - 1, ...Array.from({ length: w1 - w0 + 1 }, (_, i) => w0 + i), w1 + 1].filter((w) => w >= 1 && w < n);
  const tgt = target(n);
  const skipCost = (k) => (base[k] ? ADD + BAL[k].pri / 2 : 0);
  const takeCost = (k) => (base[k] ? 0 : ADD + (BAL[k].ext ? 0.5 : 0) - BAL[k].pri * 0.2);
  let best = null;

  for (const W of ws) {
    const wCost = fixedW ? 0 : Math.abs(W - baseW) * 4 + (W < w0 || W > w1 ? 4 : 0);
    const vil = n - W;
    for (const S of subsets) {
      if ([...on].some((k) => BAL[k].wolf && !S.includes(k))) continue;
      if (S.includes('LB') && on.has('FL') && !on.has('LB')) continue;
      const plain = W - S.length;
      if (plain < 0 || (S.length && plain < 2 && !fixedW)) continue;
      // rôles interdits pour cette branche : ils restent dans la liste pour payer leur retrait
      const ban = new Set(vill.filter((k) => BAL[k].opt && !on.has(k)));
      if (S.includes('LB') && !on.has('FL')) ban.add('FL');
      const variants = [ban];
      if (n < 18 && vill.includes('S2') && vill.includes('F3') && !(on.has('S2') && on.has('F3'))) {
        variants.length = 0;
        if (!on.has('F3')) variants.push(new Set([...ban, 'F3']));
        if (!on.has('S2')) variants.push(new Set([...ban, 'S2']));
      }
      let sCost = 0;
      for (const k of S) if (!base[k]) sCost += ADD + (n >= 15 ? 0 : 1.5);
      for (const k of Object.keys(base)) if (BAL[k]?.wolf && !S.includes(k) && !off.has(k)) sCost += ADD;
      const wolvesVal = -6 * plain + S.reduce((a, k) => a + BAL[k].v, 0);

      for (const no of variants) {
        let st = new Map([['0|0', { c: 0, s: 0, cost: 0, picks: [] }]]);
        for (const k of vill) {
          const nx = new Map();
          const put = (c, s2, cost, picks) => {
            const key = c + '|' + s2;
            const cur = nx.get(key);
            if (!cur || cost < cur.cost) nx.set(key, { c, s: s2, cost, picks });
          };
          for (const x of st.values()) {
            if (!forced.has(k)) put(x.c, x.s, x.cost + skipCost(k), x.picks);
            const c2 = x.c + qty(k);
            if (c2 <= vil && !no.has(k)) put(c2, x.s + BAL[k].v, x.cost + takeCost(k), [...x.picks, k]);
          }
          st = nx;
        }
        for (const x of st.values()) {
          const nVI = vil - x.c;
          const need = Math.max(0, Math.ceil(0.25 * vil) - nVI);
          const sum = wolvesVal + x.s + nVI;
          const score = balCost(Math.abs(sum - tgt)) + 0.5 * Math.abs(nVI - Math.round(0.35 * vil)) + x.cost + sCost + wCost;
          if (!best || need < best.need || (need === best.need && score < best.score)) best = { need, score, W, S, picks: x.picks };
        }
      }
    }
  }
  if (!best) return { LG: fixedW || w0, ...Object.fromEntries([...on].map((k) => [k, 1])) };
  const comp = { LG: best.W - best.S.length };
  for (const k of [...best.S, ...best.picks]) comp[k] = 1;
  if (!comp.LG) delete comp.LG;
  return comp;
}

export function validComp(n, comp) {
  const used = cardsCount(comp);
  if (used > n) return `Trop de rôles : ${used} cartes pour ${n} joueurs.`;
  if (!wolvesOf(comp)) return 'Il faut au moins un loup.';
  return null;
}
