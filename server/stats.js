import { ROLES } from './roles.js';

const top = (obj, n) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n);

export function profileStats(games, pid, nameOf) {
  const mine = games.filter((g) => g.players.some((p) => p.profileId === pid));
  const me = (g) => g.players.find((p) => p.profileId === pid);
  const roles = {};
  const mates = {};
  const killers = {};
  let wins = 0, wolfGames = 0, wolfWins = 0, villageGames = 0, villageWins = 0, survived = 0, firstNight = 0, mayor = 0;
  for (const g of mine) {
    const p = me(g);
    roles[p.role] = (roles[p.role] || 0) + 1;
    if (p.won) wins++;
    if (p.wolf) { wolfGames++; if (p.won) wolfWins++; } else if (ROLES[p.role]?.camp === 'V') { villageGames++; if (p.won) villageWins++; }
    if (p.alive) survived++;
    if (p.death && p.death.n === 1 && p.death.stage === 'night') firstNight++;
    if (p.mayor) mayor++;
    if (p.death) killers[p.death.cause] = (killers[p.death.cause] || 0) + 1;
    for (const o of g.players) if (o.profileId && o.profileId !== pid) mates[o.profileId] = (mates[o.profileId] || 0) + 1;
  }
  const narrated = games.filter((g) => g.narrator?.profileId === pid).length;
  return {
    played: mine.length, wins, narrated, survived, firstNight, mayor,
    winRate: mine.length ? Math.round((wins / mine.length) * 100) : 0,
    wolf: { games: wolfGames, wins: wolfWins }, village: { games: villageGames, wins: villageWins },
    roles: top(roles, 22).map(([k, c]) => ({ role: k, count: c })),
    mates: top(mates, 5).map(([id, c]) => ({ id, name: nameOf(id), count: c })),
    deaths: top(killers, 8).map(([cause, c]) => ({ cause, count: c })),
    last: mine.slice(-8).reverse().map((g) => {
      const p = me(g);
      return { id: g.id, endedAt: g.endedAt, role: p.role, won: p.won, camp: g.result?.camp || null, players: g.players.length };
    }),
  };
}

export function leaderboard(games, profiles) {
  const rows = new Map();
  for (const g of games) {
    for (const p of g.players) {
      if (!p.profileId) continue;
      const r = rows.get(p.profileId) || { id: p.profileId, played: 0, wins: 0, wolfWins: 0, survived: 0 };
      r.played++;
      if (p.won) r.wins++;
      if (p.won && p.wolf) r.wolfWins++;
      if (p.alive) r.survived++;
      rows.set(p.profileId, r);
    }
  }
  const byId = new Map(profiles.map((p) => [p.id, p]));
  return [...rows.values()]
    .filter((r) => byId.has(r.id))
    .map((r) => ({ ...r, winRate: Math.round((r.wins / r.played) * 100) }))
    .sort((a, b) => b.wins - a.wins || b.winRate - a.winRate || b.played - a.played);
}
