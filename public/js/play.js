import { useEffect, useState, useRef } from '/vendor/hooks.js';
import { html, Avatar, Icon, RoleCard, FlipCard, MiniCard, PickGrid, Timer, Sheet, CompSheet, Top, Safe, run, ROLES } from './ui.js';
import { act, connect, playFx, buzz, keepAwake, NS } from './lib.js';

const byId = (v, id) => v.players.find((p) => p.id === id);
const names = (v, ids) => ids.map((id) => byId(v, id)?.name).filter(Boolean).join(', ');

export function PlayerGame({ sess, onExit, go }) {
  const [v, setV] = useState(null);
  const [gone, setGone] = useState(null);
  const lastBuzz = useRef(null);

  useEffect(() => connect(sess, setV, setGone), [sess.token]);
  useEffect(() => { keepAwake(true); return () => keepAwake(false); }, []);
  useEffect(() => { if (v?.fx) playFx(v.fx, v.code); }, [v?.ver]);
  useEffect(() => {
    if (v?.act?.buzz && lastBuzz.current !== v.act.id) { lastBuzz.current = v.act.id; buzz(); }
    if (v?.step?.key === 'dawn' && lastBuzz.current !== `d${v.step.id}`) { lastBuzz.current = `d${v.step.id}`; buzz([300]); }
  }, [v?.act?.id, v?.step?.id]);
  useEffect(() => {
    const night = v?.phase === 'play' && v.step?.night;
    document.body.className = night ? 'night-dim' : v?.phase === 'play' ? 'day' : v?.phase === 'end' ? 'end' : '';
  }, [v?.phase, v?.step?.night]);

  if (gone) {
    const why = gone.reason === 'closed' ? 'Le jeu vient d’être fermé.' : gone.status === 401 ? 'Tu ne fais plus partie de cette partie.' : 'Cette partie est terminée.';
    return html`<div class="panel stack center" style="margin-top:20vh"><h2>Fin de la partie</h2><p>${why}</p><button class="btn big gold" onClick=${onExit}>Retour à l'accueil</button></div>`;
  }
  if (!v) return html`<p class="mut center" style="margin-top:30vh">Connexion à la partie…</p>`;
  if (v.gone) return html`<div class="panel stack center" style="margin-top:20vh"><h2>Tu as quitté la partie</h2><button class="btn big gold" onClick=${onExit}>Retour à l'accueil</button></div>`;

  const send = (type, extra) => run(() => act(sess, type, extra));
  const screen = v.phase === 'lobby' ? html`<${Lobby} v=${v} send=${send} onExit=${onExit} />`
    : v.phase === 'deal' ? html`<${Deal} v=${v} send=${send} />`
    : v.phase === 'end' ? html`<${End} v=${v} onExit=${onExit} go=${go} />`
    : html`<${Play} v=${v} send=${send} />`;
  return html`<${Safe} k=${v.ver}>${screen}<//>`;
}

// ---------------------------------------------------------------- lobby

function Lobby({ v, send, onExit }) {
  const [comp, setComp] = useState(false);
  const leave = async () => { await send('leave'); onExit(); };
  return html`<${Top} title=${`Partie ${v.code}`} right=${html`<span class="tag">Meneur : ${v.narrator}</span>`} />
    <div class="panel stack center">
      <h2>Tu es dans la partie</h2>
      <p class="mut">Le meneur lance la partie dès que tout le monde est là. Garde cette page ouverte.</p>
    </div>
    <div class="panel">
      <h3>Joueurs (${v.players.length})</h3>
      <ul class="plist">${v.players.map((p) => html`<li><${Avatar} p=${p} /><div class="who"><b>${p.name}${p.id === v.me.id ? ' (toi)' : ''}</b></div></li>`)}</ul>
    </div>
    <button class="btn big" onClick=${() => setComp(true)}><${Icon} n="book" /> Rôles en jeu</button>
    <button class="linkbtn" onClick=${leave}>Quitter la partie</button>
    <${CompSheet} comp=${v.comp} open=${comp} onClose=${() => setComp(false)} />`;
}

// ---------------------------------------------------------------- découverte de la carte

function TeamInfo({ v }) {
  const m = v.me;
  return html`
    ${m.wolf && m.wolves?.length ? html`<div class="banner red"><${Icon} n="users" /><span>Tes complices : <b>${names(v, m.wolves)}</b></span></div>` : null}
    ${m.wolf && m.wolves && !m.wolves.length && m.role !== 'FL' ? html`<div class="banner red"><span>Tu es le seul loup.</span></div>` : null}
    ${m.siblings.length ? html`<div class="banner"><${Icon} n="users" /><span>${m.role === 'S2' ? 'Ta sœur' : 'Tes frères'} : <b>${names(v, m.siblings)}</b></span></div>` : null}
    ${m.lover ? html`<div class="banner" style="border-color:#f07aa888;background:#f07aa822"><${Icon} n="heart" fill /><span>Ton cœur appartient à <b>${byId(v, m.lover)?.name}</b>.${m.loverMixed ? ' Vous êtes de camps différents : vous gagnez ensemble si vous êtes les deux derniers en vie.' : " Si l'un meurt, l'autre aussi."}</span></div>` : null}
    ${m.infected ? html`<div class="banner red"><span>Infection : tu joues désormais avec les loups, en gardant ton pouvoir.</span></div>` : null}
    ${m.feral ? html`<div class="banner red"><span>Ton modèle a quitté la partie : te voilà loup-garou.</span></div>` : null}
    ${m.charmed ? html`<div class="banner" style="border-color:#9b7be688;background:#9b7be622"><span>Le Joueur de Flûte te tient sous son charme${m.charmedWith.length ? `, comme ${names(v, m.charmedWith)}` : ''}.</span></div>` : null}`;
}

function Deal({ v, send }) {
  const [flipped, setFlipped] = useState(false);
  const ready = v.players.filter((p) => p.ready).length;
  return html`<${Top} title="Ta carte" right=${html`<span class="tag">Partie ${v.code}</span>`} />
    <p class="center small" style="margin:0 0 6px"><span class="pill">Cache ton écran aux autres.</span></p>
    <${FlipCard} role=${v.me.role} flipped=${flipped} onFlip=${() => setFlipped(!flipped)} />
    ${flipped ? html`<div class="panel stack reveal" style="margin-top:16px">
      <p>${ROLES[v.me.role].desc}</p>
      <${TeamInfo} v=${v} />
    </div>` : null}
    <div class="spacer"></div>
    <div class="bottom">
      ${v.me.ready ? html`<p class="center mut">En attente des autres (${ready}/${v.players.length})…</p>`
        : html`<button class="btn big gold" disabled=${!flipped} onClick=${() => send('ready')}>J'ai vu ma carte</button>`}
    </div>`;
}

// ---------------------------------------------------------------- partie

function MyCardButton({ v }) {
  const [open, setOpen] = useState(false);
  const [comp, setComp] = useState(false);
  return html`<div class="row" style="margin-top:12px">
      <button class="btn grow" onClick=${() => setOpen(true)}><${Icon} n="eye" /> Ma carte</button>
      <button class="btn grow" onClick=${() => setComp(true)}><${Icon} n="book" /> Rôles en jeu</button>
    </div>
    <${Sheet} open=${open} onClose=${() => setOpen(false)} title="Ma carte">
      <div style="width:min(70vw,260px);margin:0 auto;aspect-ratio:3/4.35"><${RoleCard} role=${v.me.role} /></div>
      <div class="stack" style="margin-top:14px"><p>${ROLES[v.me.role].desc}</p><${TeamInfo} v=${v} /></div>
    <//>
    <${CompSheet} comp=${v.comp} open=${comp} onClose=${() => setComp(false)} />`;
}

function seenKey(v) { return `${NS}ann.${v.code}`; }

function Play({ v, send }) {
  const s = v.step;
  const [seen, setSeen] = useState(() => new Set(JSON.parse(sessionStorage.getItem(seenKey(v)) || '[]')));
  const fresh = v.ann.filter((a) => !seen.has(a.id));
  const markSeen = () => {
    const n = new Set([...seen, ...v.ann.map((a) => a.id)]);
    setSeen(n);
    try { sessionStorage.setItem(seenKey(v), JSON.stringify([...n].slice(-80))); } catch { /* plein */ }
  };
  const a = v.act;
  if (a && !(a.seen && a.night)) return html`<div class=${a.night ? 'dimui' : ''}><${Action} v=${v} a=${a} send=${send} /></div>`;
  if (s?.night) return html`<${Night} v=${v} />`;
  return html`
    ${fresh.length ? html`<${Dawn} v=${v} list=${fresh} onClose=${markSeen} />` : null}
    <${Day} v=${v} send=${send} />`;
}

function Night({ v }) {
  return html`<div class="nightscreen">
    <div>
      <svg class="eyes" viewBox="0 0 92 40" aria-hidden="true"><path d="M6 20c8 9 22 9 30 0M56 20c8 9 22 9 30 0" stroke="#687089" stroke-width="3" fill="none" stroke-linecap="round"/></svg>
      <h2>C'est la nuit</h2>
      <p>${v.me.alive ? 'Ferme les yeux et pose ton téléphone.' : 'Tu es hors jeu : regarde en silence.'}</p>
      ${v.spy?.length ? html`<p style="color:#b9a36a">Tu entrouvres les yeux… les loups visent ${names(v, v.spy)}.</p>` : null}
      <p class="small">Nuit ${v.n}</p>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- actions de nuit et de jour

function Action({ v, a, send }) {
  const alive = v.players.filter((p) => p.alive || a.key === 'CH' || a.key === 'succ');
  const head = html`<div class="center" style="margin:6px 0 14px">
    <div style="width:84px;margin:0 auto 10px"><${MiniCard} role=${v.me.role} /></div>
    ${a.title ? html`<h2>${a.title}</h2>` : null}
    ${a.help ? html`<p class="mut">${a.help}</p>` : null}
  </div>`;
  // Le meneur dit "se rendort" : le joueur confirme seulement qu'il a lu ce qu'on lui montre.
  const ok = html`<button class="btn big gold" onClick=${() => send('seen')}>C'est bon</button>`;
  const after = !a.night ? html`<p class="center mut">C'est noté.</p>` : html`<${Noted} send=${send} />`;

  if (['lovers', 'S2', 'F3', 'charmed'].includes(a.key)) {
    const t = { lovers: 'Ton cœur appartient à', S2: 'Ta sœur', F3: 'Tes frères', charmed: 'Sous le charme, comme toi' }[a.key];
    return html`<div class="stack center" style="margin-top:8vh">
      <h2>${t}</h2>
      <div class="row wrap" style="justify-content:center;gap:18px">${a.group.map((id) => html`<div><${Avatar} p=${byId(v, id)} size="lg" /><b style="display:block;margin-top:6px">${byId(v, id)?.name}</b></div>`)}</div>
      ${a.key === 'lovers' && v.me.loverMixed ? html`<p>Vous êtes de camps différents : votre but est d'être les deux derniers en vie.</p>` : null}
      ${a.key === 'lovers' ? html`<p class="mut">Si l'un de vous meurt, l'autre meurt de chagrin.</p>` : null}
      ${a.night ? ok : null}
    </div>`;
  }
  if (a.key === 'LG') return html`${head}<${Wolves} v=${v} a=${a} send=${send} />`;
  if (a.key === 'IP') return html`${head}<${Infect} v=${v} a=${a} send=${send} after=${after} />`;
  if (a.key === 'SO') return html`${head}<${Witch} v=${v} a=${a} send=${send} after=${after} />`;
  if (a.done && a.pick) {
    const read = a.night && a.result && (a.key === 'VO' || a.key === 'RE');
    return html`${head}<${Result} v=${v} a=${a} />${read ? html`<div class="spacer"></div><div class="bottom">${ok}</div>` : after}`;
  }
  return html`${head}<${GenericPick} v=${v} a=${a} send=${send} players=${alive} />`;
}

// Choix sans résultat à lire : "C'est noté" un instant, puis l'écran repasse en nuit tout seul.
function Noted({ send }) {
  useEffect(() => { const t = setTimeout(() => send('seen'), 1600); return () => clearTimeout(t); }, []);
  return html`<p class="center mut" style="margin-top:14px">C'est noté.</p>`;
}

function GenericPick({ v, a, send, players }) {
  const [sel, setSel] = useState(a.pick.mine || []);
  const max = a.pick.max;
  const toggle = (id) => setSel(max === 1 ? [id] : sel.includes(id) ? sel.filter((x) => x !== id) : sel.length < max ? [...sel, id] : sel);
  const ok = sel.length >= a.pick.min && sel.length <= max && sel.length > 0;
  const many = a.key === 'bouc';
  const verb = { VO: 'Voir la carte de', SA: 'Protéger', CO: 'Désigner', RE: 'Flairer', ES: 'Choisir', LB: 'Dévorer', GM: 'Dévorer', CH: 'Tirer sur', succ: 'Nommer', tie: 'Éliminer', CU: 'Unir', FL: 'Charmer' }[a.key] || 'Choisir';
  const targets = a.key === 'tie' ? players.filter((p) => a.tied?.includes(p.id)) : players;
  return html`<${PickGrid} players=${targets} targets=${a.pick.targets} selected=${sel} onToggle=${toggle} mine=${v.me.id} label=${a.title} />
    <div class="bottom stack">
      <button class="btn big gold" disabled=${!ok} onClick=${() => send('pick', { targets: sel })}>
        ${many ? (ok ? `Valider : ${sel.length} joueur${sel.length > 1 ? 's' : ''} votent` : 'Coche les joueurs qui votent') : ok ? `${verb} ${sel.map((id) => byId(v, id)?.name).join(' et ')}` : max > 1 ? `Choisis ${max} joueurs` : 'Choisis un joueur'}
      </button>
      ${a.pick.min === 0 ? html`<button class="btn big ghost" onClick=${() => send('pick', { targets: [] })}>${many ? 'Personne ne vote' : 'Personne cette fois'}</button>` : null}
    </div>`;
}

function Result({ v, a }) {
  const r = a.result;
  if (a.key === 'VO' && r) {
    return html`<div class="stack center reveal">
      <p>La carte de <b>${byId(v, r.target)?.name}</b> :</p>
      <div style="width:min(62vw,230px);margin:0 auto;aspect-ratio:3/4.35"><${RoleCard} role=${r.role} /></div>
    </div>`;
  }
  if (a.key === 'RE' && r) {
    return html`<div class="panel center reveal"><h2>${r.wolf ? 'Ça sent le loup !' : 'Aucune odeur de loup'}</h2>
      <p>${r.wolf ? 'Au moins un loup se cache parmi' : 'Aucun loup parmi'} ${names(v, r.group)}.</p>
      ${!r.wolf ? html`<p class="mut">Tu perds ton flair pour la suite de la partie.</p>` : null}</div>`;
  }
  const c = a.pick.mine || a.pick.choice || [];
  return html`<div class="panel center reveal"><p>${c.length ? html`Tu as choisi <b>${names(v, c)}</b>.` : 'Personne cette fois.'}</p></div>`;
}

function Wolves({ v, a, send }) {
  const tags = {};
  for (const w of a.team) if (w.pick) (tags[w.pick] = tags[w.pick] || []).push(byId(v, w.id));
  const mine = a.team.find((w) => w.id === v.me.id)?.pick;
  const players = v.players.filter((p) => p.alive);
  return html`
    ${a.done ? html`<div class="banner red"><span>Victime choisie : <b>${byId(v, a.pick.choice[0])?.name}</b>. Attendez que le meneur vous rendorme.</span></div>`
      : html`<p class="center mut small">Chaque loup touche sa cible. La victime est validée quand vous êtes tous d'accord.</p>`}
    <${PickGrid} players=${players} targets=${a.pick.targets} selected=${mine ? [mine] : []} tags=${tags} mine=${v.me.id} label="Victime des loups"
      onToggle=${(id) => send('pick', { targets: [id] })} />`;
}

function Infect({ v, a, send, after }) {
  const victim = byId(v, a.confirm.victim);
  if (a.done) return html`<div class="panel center"><p>${a.confirm.yes ? `Infection de ${victim?.name}.` : `Pas d'infection pour ${victim?.name}.`}</p></div>${after}`;
  return html`<div class="panel stack center">
    <${Avatar} p=${victim} size="lg" />
    <p>La victime des loups est <b>${victim?.name}</b>.</p>
    <p class="mut small">Une seule fois dans la partie : elle ne meurt pas et rejoint les loups.</p>
    <div class="row"><button class="btn big red grow" onClick=${() => send('ip', { yes: true })}>Infecter</button><button class="btn big grow" onClick=${() => send('ip', { yes: false })}>Non</button></div>
  </div>`;
}

function Witch({ v, a, send, after }) {
  const w = a.witch;
  const [save, setSave] = useState(w.choice?.save || null);
  const [kill, setKill] = useState(w.choice?.kill || null);
  if (a.done) {
    return html`<div class="panel center stack"><p>${save ? `Tu sauves ${byId(v, save)?.name}.` : 'Tu ne sauves personne.'}</p><p>${kill ? `Tu empoisonnes ${byId(v, kill)?.name}.` : "Tu n'empoisonnes personne."}</p></div>${after}`;
  }
  const others = v.players.filter((p) => p.alive && p.id !== v.me.id);
  return html`<div class="stack">
    <div class="panel stack">
      <h3>Potion de vie ${w.life ? '' : '(déjà utilisée)'}</h3>
      ${!w.victims.length ? html`<p class="mut">Personne n'a été attaqué cette nuit.</p>` : w.victims.map((id) => html`<div class="row">
        <${Avatar} p=${byId(v, id)} /><div class="grow"><b>${byId(v, id)?.name}</b><div class="mut small">attaqué cette nuit</div></div>
        ${w.life ? html`<button class="chip" aria-pressed=${save === id} onClick=${() => setSave(save === id ? null : id)}>${save === id ? 'Sauvé' : 'Sauver'}</button>` : null}
      </div>`)}
    </div>
    <div class="panel stack">
      <h3>Potion de mort ${w.death ? '' : '(déjà utilisée)'}</h3>
      ${w.death ? html`<${PickGrid} players=${others} targets=${w.targets} selected=${kill ? [kill] : []} onToggle=${(id) => setKill(kill === id ? null : id)} label="Empoisonner" />` : null}
    </div>
    <div class="bottom"><button class="btn big gold" onClick=${() => send('witch', { save, kill })}>
      ${save || kill ? 'Valider' : 'Ne rien faire cette nuit'}
    </button></div>
  </div>`;
}

// ---------------------------------------------------------------- jour

const ANN_ICON = { death: 'skull', mayor: 'crown', bear: 'eye', crow: 'eye', idiot: 'star', info: 'star', calm: 'sun' };

function AnnItem({ v, a }) {
  const p = a.ids?.[0] ? byId(v, a.ids[0]) : null;
  return html`<div class=${`ann reveal ${a.kind}`}>
    ${a.kind === 'death' && p?.role ? html`<${MiniCard} role=${p.role} />` : p ? html`<${Avatar} p=${p} />` : html`<span class="av"><${Icon} n=${ANN_ICON[a.kind] || 'star'} /></span>`}
    <div class="grow"><b>${a.text}</b>${a.kind === 'death' && p?.role ? html`<div class="mut small">C'était : ${ROLES[p.role]?.name}</div>` : null}</div>
  </div>`;
}

function Dawn({ v, list, onClose }) {
  const morning = list.some((a) => a.kind === 'death' || a.kind === 'calm') && v.step?.key === 'dawn';
  return html`<div class="overlay" role="dialog" aria-modal="true" aria-label="Nouvelles du village">
    <div class="inner stack">
      <h1 class="center">${morning ? 'Le jour se lève' : 'Nouvelles du village'}</h1>
      <div aria-live="polite">${list.map((a) => html`<${AnnItem} v=${v} a=${a} />`)}</div>
      <button class="btn big gold" onClick=${onClose}>Continuer</button>
    </div>
  </div>`;
}

function Day({ v, send }) {
  const s = v.step;
  const me = v.me;
  const waiting = { CH: 'Le Chasseur choisit sa cible…', succ: 'Le maire désigne son successeur…', tie: 'Égalité : le maire tranche…', dawn: 'Le meneur raconte la nuit…' }[s?.key];
  return html`<${Top} title=${`Jour ${v.d || 1}`} right=${html`<span class="tag">${me.mayor ? 'Maire' : me.alive ? 'En vie' : 'Hors jeu'}</span>`} />
    ${!me.alive ? html`<div class="banner red"><${Icon} n="skull" /><span>Tu es hors jeu. Tu peux suivre la partie, mais sans parler.</span></div>` : null}
    ${s?.key === 'cand' ? html`<${Candidates} v=${v} send=${send} />` : null}
    ${v.vote ? html`<${Vote} v=${v} send=${send} />` : null}
    ${waiting && !v.vote ? html`<div class="panel center"><p>${waiting}</p></div>` : null}
    ${v.ann.length ? html`<div class="panel"><h3>Aujourd'hui</h3>${v.ann.map((a) => html`<${AnnItem} v=${v} a=${a} />`)}</div>` : null}
    <${MyCardButton} v=${v} />`;
}

function Candidates({ v, send }) {
  const cands = v.players.filter((p) => p.candidate);
  return html`<div class="panel stack">
    <h2>Élection du maire</h2>
    <p class="mut">Le maire a une voix qui compte double et départage les égalités.</p>
    ${cands.length ? html`<ul class="plist">${cands.map((p) => html`<li><${Avatar} p=${p} /><div class="who"><b>${p.name}</b><span>candidat</span></div></li>`)}</ul>` : html`<p class="mut">Pas encore de candidat.</p>`}
    ${v.me.alive ? html`<button class=${`btn big ${v.me.candidate ? '' : 'gold'}`} onClick=${() => send('candidate', { on: !v.me.candidate })}>
      ${v.me.candidate ? 'Retirer ma candidature' : 'Je me présente'}</button>` : null}
  </div>`;
}

function Vote({ v, send }) {
  const vt = v.vote;
  const [sel, setSel] = useState(vt.mine);
  useEffect(() => setSel(vt.mine), [vt.id, vt.mine]);
  const mayor = vt.kind === 'mayor';
  const targets = v.players.filter((p) => vt.targets.includes(p.id));
  if (!vt.open) return html`<${VoteResult} v=${v} />`;
  return html`<div class="panel stack">
    <h2 class="center">${vt.revote ? 'Second vote' : mayor ? 'Vote pour le maire' : 'Vote du village'}</h2>
    ${vt.revote ? html`<p class="center mut" style="margin:0">Égalité au premier tour : on vote seulement entre ${targets.map((p) => p.name).join(' et ')}.</p>` : null}
    <${Timer} t=${v.timer} />
    <p class="center mut">${vt.count}/${vt.total} ont voté.${vt.crow ? ` ${byId(v, vt.crow)?.name} part avec 2 voix contre lui (Corbeau).` : ''}</p>
    ${!vt.canVote ? html`<p class="center">${v.me.alive ? "Tu n'as plus le droit de vote." : 'Hors jeu : tu ne votes plus.'}</p>` : vt.locked ? html`
      <div class="center stack"><p>Ton vote : <b>${byId(v, vt.mine)?.name}</b></p>
      <button class="btn" onClick=${() => send('vote', { target: vt.mine, lock: false })}>Changer mon vote</button></div>` : html`
      <${PickGrid} players=${targets} targets=${targets.filter((p) => mayor || (p.id !== v.me.id && p.id !== v.me.lover)).map((p) => p.id)} selected=${sel ? [sel] : []} mine=${v.me.id}
        onToggle=${(id) => setSel(id)} label=${mayor ? 'Voter pour' : 'Voter contre'} />
      <button class="btn big gold" disabled=${!sel} onClick=${() => send('vote', { target: sel, lock: true })}>
        ${sel ? `${mayor ? 'Voter pour' : 'Voter contre'} ${byId(v, sel)?.name}` : 'Choisis un joueur'}</button>`}
  </div>`;
}

function VoteResult({ v }) {
  const vt = v.vote;
  const r = vt.result || { counts: {}, lead: [] };
  const rows = Object.entries(r.counts).sort((x, y) => y[1] - x[1]);
  const max = rows[0]?.[1] || 1;
  const voters = (t) => Object.entries(vt.ballots || {}).filter(([, x]) => x === t).map(([k]) => byId(v, k)).filter(Boolean);
  return html`<div class="panel stack">
    <h2 class="center">${vt.kind === 'mayor' ? 'Résultat de l’élection' : 'Résultat du vote'}</h2>
    ${rows.map(([id, c]) => html`<div class=${`bar-row ${r.lead.includes(id) ? 'lead' : ''}`}>
      <${Avatar} p=${byId(v, id)} size="sm" /><b style="width:30%">${byId(v, id)?.name}</b>
      <div class="barbg"><div class="barfill" style=${`width:${(c / max) * 100}%`}></div></div><b>${c}</b>
    </div>
    <div class="row wrap" style="gap:4px;margin:-2px 0 8px 44px">${voters(id).map((p) => html`<${Avatar} p=${p} size="sm" />`)}</div>`)}
    ${r.pending === 'tie' ? html`<p class="center"><b>Égalité</b> : le maire ou le meneur tranche.</p>` : null}
    ${!rows.length ? html`<p class="center mut">Aucun vote.</p>` : null}
  </div>`;
}

// ---------------------------------------------------------------- fin

function End({ v, onExit, go }) {
  const won = v.result?.ids?.includes(v.me.id);
  return html`<div class="stack center" style="margin-top:4vh">
    <h1>${v.result?.label}</h1>
    <h2 style="color:${won ? 'var(--gold2)' : 'var(--mut)'}">${won ? 'Tu as gagné !' : 'Tu as perdu.'}</h2>
    <div class="cards" style="text-align:center">${v.players.map((p) => html`<figure class=${p.alive ? '' : 'dead'}>
      <${MiniCard} role=${p.role} /><figcaption>${p.name}<br /><span class="mut">${ROLES[p.role]?.name}${v.result?.ids?.includes(p.id) ? ', victoire' : ''}</span></figcaption>
    </figure>`)}</div>
    <p class="mut small">Si le meneur relance une partie, tu reviens automatiquement dans le lobby.</p>
    <button class="btn big" onClick=${() => { onExit(); go('stats'); }}><${Icon} n="chart" /> Classement</button>
    <button class="btn big ghost" onClick=${onExit}>Quitter</button>
  </div>`;
}
