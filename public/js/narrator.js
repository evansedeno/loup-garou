import { useEffect, useState } from '/vendor/hooks.js';
import { renderSVG } from '/vendor/uqr.js';
import { html, Avatar, Icon, RoleCard, FlipCard, MiniCard, PickGrid, Timer, Sheet, Top, Safe, toast, run, ROLES, campOf } from './ui.js';
import { BAL } from '/shared/roles.js';
import { act, connect, playFx, keepAwake, local } from './lib.js';
import { WhoAreYou } from './profile.js';

const byId = (v, id) => v.players.find((p) => p.id === id);
const nm = (v, id) => byId(v, id)?.name || '?';
const names = (v, ids = []) => ids.map((id) => nm(v, id)).join(', ');
const rn = (k) => ROLES[k]?.name || k;
const canPickStep = (s) => !!(s && (s.pick || s.witch || s.confirm) && !s.fake);
const classicNight = (v, s) => !!(v.options?.classic && v.mode !== 'single' && s && !s.day);
// Le meneur saisit lui-même : un seul téléphone, nuit à l'ancienne, ou joueur sans téléphone ou déconnecté.
const manualStep = (v, s) => canPickStep(s) && (v.mode === 'single' || classicNight(v, s)
  || s.actors?.some((id) => { const p = byId(v, id); return p && (!p.phone || !p.connected); }));

const TITLES = {
  sleep: 'La nuit tombe', CU: 'Cupidon', lovers: 'Les amoureux', ES: 'Enfant Sauvage', S2: 'Les sœurs', F3: 'Les frères',
  VO: 'Voyante', RE: 'Renard', SA: 'Salvateur', CO: 'Corbeau', LG: 'Loups-Garous', IP: 'Infect Père des Loups', LB: 'Loup Blanc',
  GM: 'Grand Méchant Loup', SO: 'Sorcière', FL: 'Joueur de Flûte', charmed: 'Les charmés', dawn: 'Le jour se lève',
  cand: 'Candidatures', mayor: 'Élection du maire', vote: 'Vote du village', CH: 'Le Chasseur', succ: 'Succession du maire', tie: 'Égalité', bouc: 'Le bouc émissaire', deal: 'Distribution',
};

export function NarratorGame({ sess, onExit }) {
  const [v, setV] = useState(null);
  const [gone, setGone] = useState(null);
  useEffect(() => connect(sess, setV, setGone), [sess.token]);
  useEffect(() => { keepAwake(true); return () => keepAwake(false); }, []);
  useEffect(() => { if (v?.fx) playFx(v.fx, v.code); }, [v?.ver]);
  useEffect(() => {
    document.body.className = v?.phase === 'play' ? (v.stage === 'night' && !['dawn', 'CH', 'succ'].includes(v.step?.key) ? 'night-dim' : 'day') : v?.phase === 'end' ? 'end' : '';
  }, [v?.phase, v?.stage, v?.step?.key]);

  if (gone) return html`<div class="panel stack center" style="margin-top:20vh"><h2>Partie fermée</h2><button class="btn big gold" onClick=${onExit}>Retour à l'accueil</button></div>`;
  if (!v) return html`<p class="mut center" style="margin-top:30vh">Connexion…</p>`;
  const send = (type, extra) => run(() => act(sess, type, extra));
  const props = { v, send, onExit };
  return html`<${Safe} k=${v.ver}>
    ${v.takeover?.filter((t) => t.state === 'pending').map((t) => html`<div class="banner"><span class="grow"><b>${t.name}</b> ${t.claim ? 'veut rejoindre la partie depuis un autre téléphone.' : 'veut reprendre sa place sur un autre téléphone.'}</span>
      <button class="btn small gold" onClick=${() => send('takeover', { id: t.id, accept: true })}>Accepter</button>
      <button class="btn small" onClick=${() => send('takeover', { id: t.id, accept: false })}>Refuser</button></div>`)}
    ${v.phase === 'lobby' ? html`<${Lobby} ...${props} />` : v.phase === 'deal' ? html`<${Deal} ...${props} />` : v.phase === 'end' ? html`<${End} ...${props} />` : html`<${Console} ...${props} />`}<//>`;
}

// ---------------------------------------------------------------- lobby

function QR({ text }) {
  return html`<div class="qr" role="img" aria-label="QR code pour rejoindre" dangerouslySetInnerHTML=${{ __html: renderSVG(text, { border: 1, pixelSize: 6 }) }}></div>`;
}

function Lobby({ v, send, onExit }) {
  const [sheet, setSheet] = useState(null);
  const url = `${location.origin}/?c=${v.code}`;
  const single = v.mode === 'single';
  const n = v.players.length;
  const err = n < 5 ? `Il faut au moins 5 joueurs (${n} pour l'instant).` : v.balance.villagers < 0 ? `Trop de rôles pour ${n} joueurs.` : '';
  const share = async () => {
    try { if (navigator.share) await navigator.share({ title: 'Loup-Garou', text: `Rejoins la partie ${v.code}`, url }); else { await navigator.clipboard.writeText(url); toast('Lien copié'); } } catch { /* annulé */ }
  };
  const needSeats = ['RE', 'MO', 'CV'].some((k) => v.comp[k]);
  return html`<${Top} title=${single ? 'Partie sur un téléphone' : 'Nouvelle partie'} right=${html`<button class="btn small ghost" aria-label="Options" onClick=${() => setSheet('options')}><${Icon} n="gear" /></button>`} />
    ${!single ? html`<div class="panel stack center">
      <p class="mut" style="margin:0">Code de la partie</p>
      <div class="bigcode">${v.code}</div>
      <${QR} text=${url} />
      <button class="btn" onClick=${share}><${Icon} n="share" /> Partager le lien</button>
    </div>` : null}
    <div class="panel">
      <div class="row between"><h3 style="margin:0">Joueurs (${n})</h3>
        <button class="btn small" onClick=${() => setSheet('add')}><${Icon} n="plus" /> ${single ? 'Ajouter' : 'Sans téléphone'}</button></div>
      ${needSeats ? html`<p class="mut small" style="margin:8px 0 0">Range les joueurs dans l'ordre où ils sont assis (sens des aiguilles d'une montre) : le Renard, le Montreur d'Ours et le Chevalier dépendent des voisins.</p>` : null}
      ${!n ? html`<p class="mut">${single ? 'Ajoute les joueurs un par un.' : 'Les joueurs apparaissent ici quand ils rejoignent.'}</p>` : null}
      ${v.test ? html`<p class="mut small" style="margin:8px 0 0">Partie de test : elle ne comptera pas dans les stats.</p>` : null}
      <ul class="plist">${v.players.map((p, i) => html`<li>
        <${Avatar} p=${p} />
        <div class="who"><b>${p.name}</b><span>${p.phone ? (p.connected ? html`<span class="dot on"></span> connecté` : html`<span class="dot"></span> hors ligne`) : p.fake ? 'joueur de test' : 'sans téléphone'}</span></div>
        ${needSeats ? html`<button class="btn small ghost" aria-label=${`Monter ${p.name}`} disabled=${i === 0} onClick=${() => send('move', { pid: p.id, dir: -1 })}><${Icon} n="up" /></button>
          <button class="btn small ghost" aria-label=${`Descendre ${p.name}`} disabled=${i === n - 1} onClick=${() => send('move', { pid: p.id, dir: 1 })}><${Icon} n="down" /></button>` : null}
        <button class="btn small ghost" aria-label=${`Retirer ${p.name}`} onClick=${() => send('remove', { pid: p.id })}><${Icon} n="x" /></button>
      </li>`)}</ul>
    </div>
    <${CompPanel} v=${v} send=${send} />
    <div class="spacer"></div>
    <div class="bottom stack">
      ${err ? html`<p class="center mut small" style="margin:0">${err}</p>` : null}
      <button class="btn big gold" disabled=${!!err} onClick=${() => send('start')}>Distribuer les cartes</button>
      <button class="linkbtn" onClick=${async () => { if (confirm('Fermer cette partie ?')) { await send('close'); onExit(); } }}>Annuler la partie</button>
    </div>
    <${Sheet} open=${sheet === 'add'} onClose=${() => setSheet(null)} title="Ajouter un joueur">
      <p class="mut">${single ? 'Tape son prénom : on retrouve son profil et ses stats.' : 'Pour quelqu’un qui joue sans téléphone : tu lui passeras le tien pour sa carte, et tu agiras à sa place.'}</p>
      <${WhoAreYou} title="Prénom" cta="Ajouter" autoFocus=${true} onDone=${async (p) => { await send('offline', { profileId: p.id }); setSheet(null); }} />
    <//>
    <${Options} v=${v} send=${send} open=${sheet === 'options'} onClose=${() => setSheet(null)} />`;
}

const SEG = [['auto', 'Auto'], ['on', 'Oui'], ['off', 'Non']];

function Gauge({ b }) {
  const d = b.score - b.target;
  const pos = Math.max(4, Math.min(96, 50 + d * 5));
  const label = Math.abs(d) <= 1 ? 'Équilibré' : `${Math.abs(d) <= 3 ? 'Léger avantage' : 'Avantage'} ${d > 0 ? 'village' : 'loups'}`;
  return html`<div><div class="row between small mut"><span>Loups</span><b style="color:var(--ink)">${label}</b><span>Village</span></div>
    <div class="gauge" style="margin-top:6px" role="img" aria-label=${label}><i style=${`left:${pos}%`}></i></div></div>`;
}

function CompPanel({ v, send }) {
  const [open, setOpen] = useState(false);
  const n = Math.max(v.players.length, 5);
  const keys = Object.keys(v.comp).filter((k) => v.comp[k]);
  const pr = v.prefs;
  const st = (k) => (pr.on.includes(k) ? 'on' : pr.off.includes(k) ? 'off' : 'auto');
  const note = v.compNote;
  const changes = note ? [
    ...note.added.map((k) => `${rn(k)} ajouté`),
    ...note.removed.map((k) => `${rn(k)} retiré`),
    note.wolves ? `${Math.abs(note.wolves)} loup${Math.abs(note.wolves) > 1 ? 's' : ''} ${note.wolves > 0 ? 'en plus' : 'en moins'}` : null,
  ].filter(Boolean) : [];
  const wolves = v.balance.wolves;
  const touched = pr.on.length || pr.off.length || pr.wolves;
  const row = (k) => {
    const s = st(k);
    const inPlay = !!v.comp[k];
    const why = inPlay ? 'En jeu' : s === 'off' ? 'Exclu' : BAL[k].opt && s === 'auto' ? 'Seulement si tu choisis Oui' : n < BAL[k].min && s === 'auto' ? `Proposé dès ${BAL[k].min} joueurs` : 'Pas en jeu';
    return html`<div class="rolerow" key=${k}>
      <div class="rolerow-card"><${MiniCard} role=${k} /></div>
      <div class="grow"><b>${rn(k)}${ROLES[k].q ? ` x${ROLES[k].q}` : ''}</b><div class=${`small ${inPlay ? 'ok' : 'mut'}`}>${why}</div></div>
      <div class="seg seg-s" role="group" aria-label=${rn(k)}>${SEG.map(([val, t]) => html`<button aria-pressed=${s === val} onClick=${() => send('comp', { role: k, state: val })}>${t}</button>`)}</div>
    </div>`;
  };
  return html`<div class="panel stack">
    <div class="row between"><h3 style="margin:0">Rôles</h3><button class="btn small" onClick=${() => setOpen(true)}>Modifier</button></div>
    <div class="row wrap" style="gap:6px">${keys.map((k) => html`<span class="chip" style="cursor:default">${rn(k)}${k === 'LG' ? ` x${v.comp.LG}` : ''}</span>`)}
      <span class="chip" style="cursor:default">Villageois x${Math.max(0, v.balance.villagers)}</span></div>
    <${Gauge} b=${v.balance} />
    ${pr.off.length || pr.on.length || changes.length ? html`<p class="mut small" style="margin:0">
      ${pr.on.length ? `Imposé : ${pr.on.map(rn).join(', ')}. ` : ''}${pr.off.length ? `Exclu : ${pr.off.map(rn).join(', ')}. ` : ''}${changes.length ? `Pour garder l’équilibre : ${changes.join(', ')}.` : ''}</p>` : null}
    <${Sheet} open=${open} onClose=${() => setOpen(false)} title="Rôles en jeu">
      <p class="mut small" style="margin-top:0">Auto : l’appli choisit selon le nombre de joueurs et garde l’équilibre. Oui : toujours en jeu. Non : jamais.</p>
      <div class="sticky-gauge"><${Gauge} b=${v.balance} /></div>
      <div class="rolerow">
        <div class="grow"><b>Loups</b><div class="small mut">${pr.wolves ? 'Nombre fixé par toi' : `Auto pour ${n} joueurs`}</div></div>
        <div class="row" style="gap:6px">
          <button class="chip" aria-pressed=${!pr.wolves} onClick=${() => send('comp', { wolves: 0 })}>Auto</button>
          <button class="btn small" aria-label="Un loup de moins" disabled=${wolves <= 1} onClick=${() => send('comp', { wolves: Math.max(1, wolves - 1) })}>-</button>
          <b style="width:24px;text-align:center" aria-live="polite">${wolves}</b>
          <button class="btn small" aria-label="Un loup de plus" onClick=${() => send('comp', { wolves: wolves + 1 })}>+</button>
        </div>
      </div>
      ${Object.keys(BAL).filter((k) => !BAL[k].wolf).map(row)}
      <h3 style="margin:22px 0 2px">Loups spéciaux</h3>
      <p class="mut small" style="margin:0 0 4px">Chacun prend la place d’un Loup-Garou.</p>
      ${Object.keys(BAL).filter((k) => BAL[k].wolf).map(row)}
      ${touched ? html`<button class="btn" style="margin-top:16px;width:100%" onClick=${() => send('comp', { reset: true })}>Tout remettre en auto</button>` : null}
    <//>
  </div>`;
}

function Options({ v, send, open, onClose }) {
  const o = v.options;
  const set = (k, val) => send('options', { options: { [k]: val } });
  const Toggle = ({ k, t, d }) => html`<div class="row" style="padding:10px 0;border-bottom:1px solid var(--line)">
    <div class="grow"><b>${t}</b>${d ? html`<div class="mut small">${d}</div>` : null}</div>
    <button class="chip" role="switch" aria-checked=${!!o[k]} aria-pressed=${!!o[k]} onClick=${() => set(k, !o[k])}>${o[k] ? 'Oui' : 'Non'}</button>
  </div>`;
  return html`<${Sheet} open=${open} onClose=${onClose} title="Options">
    ${v.mode !== 'single' ? html`<b>Choix de la nuit</b>
      <div class="seg" style="margin:8px 0 6px">
        <button aria-pressed=${!o.classic} onClick=${() => set('classic', false)}>Sur les téléphones</button>
        <button aria-pressed=${!!o.classic} onClick=${() => set('classic', true)}>Le meneur note</button>
      </div>
      <p class="mut small" style="margin:0 0 14px">${o.classic ? 'À l’ancienne : chacun montre du doigt et tu notes. Les téléphones servent aux cartes et aux votes.' : 'Chaque rôle choisit sur son téléphone, les yeux à peine ouverts.'}</p>` : null}
    <b>Durée du débat avant le vote</b>
    <div class="seg" style="margin:8px 0 14px">${[120, 180, 300].map((s) => html`<button aria-pressed=${o.debate === s} onClick=${() => set('debate', s)}>${s / 60} min</button>`)}</div>
    <${Toggle} k="mayor" t="Élection du maire" d="Le premier jour, le village élit un maire (voix double)." />
    <${Toggle} k="vibrate" t="Vibration la nuit" d="Le téléphone du rôle appelé vibre. Android seulement, et ça peut s'entendre." />
    <${Toggle} k="fakeDead" t="Appeler les rôles morts" d="Tu lis quand même leur texte, pour ne pas trahir qui est mort." />
    <${Toggle} k="revealDead" t="Révéler la carte des morts" />
    <${Toggle} k="deadSee" t="Les morts voient tous les rôles" />
    <${Toggle} k="remote" t="Partie à distance" d="La Petite Fille voit la cible des loups sur son téléphone." />
    <div style="padding-top:14px">
      <b>Tester seul</b>
      <p class="mut small" style="margin:4px 0 10px">Ajoute des joueurs fictifs : tu joues à leur place, et la partie ne compte pas dans les stats.</p>
      <div class="row wrap"><button class="btn small" onClick=${() => send('fakes', { count: 1 })}>+1 joueur de test</button><button class="btn small" onClick=${() => send('fakes', { count: 5 })}>+5 joueurs de test</button></div>
    </div>
  <//>`;
}

// ---------------------------------------------------------------- distribution


function Pass({ v, p, onDone }) {
  const [shown, setShown] = useState(false);
  const [flip, setFlip] = useState(false);
  useEffect(() => { setShown(false); setFlip(false); }, [p.id]);
  if (!shown) {
    return html`<div class="stack center" style="margin-top:6vh">
      <${Avatar} p=${p} size="xl" />
      <h2>Passe le téléphone à ${p.name}</h2>
      <p class="mut">${p.name}, prends le téléphone et cache l'écran aux autres.</p>
      <button class="btn big gold" onClick=${() => setShown(true)}>Je suis ${p.name}</button>
    </div>`;
  }
  return html`<div class="stack center">
    <${FlipCard} role=${p.role} flipped=${flip} onFlip=${() => setFlip(!flip)} />
    ${flip ? html`<div class="panel reveal"><p>${ROLES[p.role].desc}</p></div>` : null}
    <button class="btn big gold" disabled=${!flip} onClick=${onDone}>Cacher et rendre le téléphone</button>
  </div>`;
}

// Sortir d'une partie lancée : retour au lobby avec les mêmes joueurs, ou fermeture. Rien n'est enregistré.
const toLobby = (send, then) => { if (confirm('Revenir au lobby avec les mêmes joueurs ? Les cartes seront redistribuées, rien n’est enregistré.')) { send('rematch'); then?.(); } };
const closeGame = async (send, onExit) => { if (confirm('Fermer la partie pour tout le monde ? Elle ne sera pas enregistrée.')) { await send('close'); onExit(); } };

function Deal({ v, send, onExit }) {
  const s = v.step;
  const left = s.pass.slice(s.idx);
  if (left.length) {
    const p = byId(v, left[0]);
    return html`<${Top} title="Distribution" back=${() => toLobby(send)} right=${html`<span class="tag">${s.idx + 1}/${s.pass.length}</span>`} /><${Pass} v=${v} p=${p} onDone=${() => send('dealNext')} />`;
  }
  const phones = v.players.filter((p) => p.phone);
  const notReady = phones.filter((p) => !p.ready);
  return html`<${Top} title="Distribution" back=${() => toLobby(send)} />
    <div class="panel stack">
      <h2>${notReady.length ? 'Chacun découvre sa carte' : 'Tout le monde a vu sa carte'}</h2>
      ${phones.length ? html`<ul class="plist">${phones.map((p) => html`<li><${Avatar} p=${p} /><div class="who"><b>${p.name}</b><span>${rn(p.role)}</span></div>
        ${p.ready ? html`<span style="color:var(--green)"><${Icon} n="check" /></span>` : html`<span class="mut small">regarde…</span>`}</li>`)}</ul>` : null}
    </div>
    <div class="spacer"></div>
    <div class="bottom stack">
      <button class="btn big gold" onClick=${() => send('next', { force: true })}>${notReady.length ? `Commencer la nuit (${notReady.length} n'ont pas validé)` : 'Commencer la nuit'}</button>
      <button class="linkbtn" onClick=${() => closeGame(send, onExit)}>Fermer la partie</button>
    </div>`;
}

// ---------------------------------------------------------------- console de partie

function Console({ v, send, onExit }) {
  const [menu, setMenu] = useState(false);
  const [pick, setPick] = useState(false);
  const s = v.step;
  // Le joueur peut choisir sur son téléphone pendant que la feuille est ouverte : on la ferme dès que l'étape change ou est faite.
  useEffect(() => setPick(false), [s.id, s.done]);
  const night = v.stage === 'night' && !['dawn', 'CH', 'succ'].includes(s.key);
  const openPick = () => setPick(true);
  return html`<${Top} title=${night ? `Nuit ${v.n}` : `Jour ${v.d || 1}`} right=${html`
      <button class="btn small ghost" aria-label="Joueurs, chrono et options" onClick=${() => setMenu(true)}><${Icon} n="menu" /></button>`} />
    <${StepView} v=${v} send=${send} onPick=${openPick} />
    <div class="spacer"></div>
    <${NextBar} v=${v} send=${send} onPick=${openPick} />
    <${PickFor} v=${v} s=${s} send=${send} open=${pick && canPickStep(s) && !s.done} onClose=${() => setPick(false)} />
    <${Menu} v=${v} send=${send} open=${menu} onClose=${() => setMenu(false)} onExit=${onExit} />`;
}

function FakeWait({ id }) {
  const [left, setLeft] = useState(6);
  useEffect(() => { setLeft(6); const t = setInterval(() => setLeft((x) => Math.max(0, x - 1)), 1000); return () => clearInterval(t); }, [id]);
  return html`<div class="banner" style="border-color:#7c5bc488;background:#7c5bc422"><span>Ce rôle est hors jeu ou n'a plus de pouvoir. Lis le texte quand même et patiente ${left ? `encore ${left} s` : 'un instant'}, pour ne rien trahir.</span></div>`;
}

function Actors({ v, s }) {
  if (!s.actors?.length) return null;
  return html`<div class="row wrap" style="gap:8px">${s.actors.map((id) => {
    const p = byId(v, id);
    return html`<span class="chip" style="cursor:default"><${Avatar} p=${p} size="sm" /> ${p?.name}${p && !p.phone ? ' (sans téléphone)' : p && !p.connected ? ' (hors ligne)' : ''}</span>`;
  })}</div>`;
}

function stepSummary(v, s, manual) {
  if (!s.done) return null;
  const c = s.choice || [];
  switch (s.key) {
    case 'VO': if (!s.result) return null;
      // Sans téléphone côté joueur, le meneur tourne son écran vers la Voyante.
      return manual ? html`<div class="stack center"><p class="small" style="margin:0">Montre ton écran à la Voyante :</p>
          <div style="width:min(52vw,200px);margin:0 auto;aspect-ratio:3/4.35"><${RoleCard} role=${s.result.role} /></div>
          <p style="margin:0"><b>${nm(v, s.result.target)}</b> est <b>${rn(s.result.role)}</b></p></div>`
        : html`<div class="row"><div style="width:60px"><${MiniCard} role=${s.result.role} /></div><span><b>${nm(v, s.result.target)}</b> est <b>${rn(s.result.role)}</b></span></div>`;
    case 'RE': return s.result ? html`<p>Autour de <b>${nm(v, s.result.target)}</b> : ${s.result.wolf ? 'au moins un loup' : 'aucun loup (le Renard perd son flair)'}.</p>` : null;
    case 'CU': return html`<p>Amoureux : <b>${names(v, c)}</b></p>`;
    case 'LG': return html`<p>Victime : <b>${names(v, c)}</b></p>`;
    case 'IP': return html`<p>${s.yes ? `Infecte ${nm(v, s.confirm.victim)}` : 'Pas d’infection'}</p>`;
    case 'SO': return html`<p>Sauve : <b>${s.witchChoice?.save ? nm(v, s.witchChoice.save) : 'personne'}</b>. Empoisonne : <b>${s.witchChoice?.kill ? nm(v, s.witchChoice.kill) : 'personne'}</b></p>`;
    default: return html`<p>Choix : <b>${c.length ? names(v, c) : 'personne'}</b></p>`;
  }
}

function StepView({ v, send, onPick }) {
  const s = v.step;
  const canPick = canPickStep(s);
  const manual = manualStep(v, s);
  const classic = classicNight(v, s);
  const phones = !classic && v.mode !== 'single';
  const seen = Object.keys(s.seen || {}).length;
  return html`<div class=${`panel stack ${s.fake ? 'fake' : ''}`}>
    <div class="row between"><h2 style="margin:0">${TITLES[s.key] || s.key}</h2>${s.key in TITLES && s.actors?.length && canPick ? html`<span class="tag">${s.done ? 'fait' : 'en attente'}</span>` : null}</div>
    ${s.read ? html`<p class="script">${s.read}</p>` : null}
    ${s.fake ? html`<${FakeWait} id=${s.id} />` : html`<${Actors} v=${v} s=${s} />`}
    ${s.key === 'LG' && !s.fake && !manual ? html`<ul class="plist">${s.actors.map((id) => html`<li><${Avatar} p=${byId(v, id)} size="sm" /><div class="who"><b>${nm(v, id)}</b></div><span class="mut">${s.picks[id]?.[0] ? `vise ${nm(v, s.picks[id][0])}` : '…'}</span></li>`)}</ul>` : null}
    ${stepSummary(v, s, manual)}
    ${['lovers', 'S2', 'F3', 'charmed'].includes(s.key) && !s.fake && phones ? html`<p class="mut small">${seen}/${s.actors.length} ont confirmé sur leur téléphone.</p>` : null}
    ${canPick && !s.done && !manual ? html`<button class="btn big" onClick=${onPick}>Choisir à sa place</button>` : null}
    ${canPick && s.done && phones && (s.key === 'VO' || s.key === 'RE') && s.result ? html`<p class="mut small">${seen ? 'Résultat vu sur le téléphone.' : 'Regarde le résultat sur son téléphone…'}</p>` : null}
    ${s.key === 'dawn' ? html`<${DawnNews} v=${v} />` : null}
    ${s.key === 'cand' ? html`<${Cands} v=${v} send=${send} />` : null}
    ${(s.key === 'vote' || s.key === 'mayor') ? html`<${VoteDesk} v=${v} send=${send} />` : null}
  </div>
  ${(s.key !== 'vote' && s.key !== 'mayor' && v.queue.length) ? html`<p class="mut small center" style="margin-top:10px">Ensuite : ${v.queue.slice(0, 3).map((k) => TITLES[k] || k).join(', ')}</p>` : null}`;
}

function PickFor({ v, s, send, open, onClose }) {
  const [sel, setSel] = useState([]);
  const [save, setSave] = useState(null);
  useEffect(() => { setSel([]); setSave(null); }, [s.id, open]);
  if (!open || !(s.pick || s.witch || s.confirm)) return null;
  const alive = v.players.filter((p) => p.alive);
  if (s.confirm) {
    return html`<${Sheet} open onClose=${onClose} title="Infecter la victime ?">
      <p>Victime : <b>${nm(v, s.confirm.victim)}</b></p>
      <div class="row"><button class="btn big red grow" onClick=${async () => { await send('ipFor', { yes: true }); onClose(); }}>Infecter</button>
      <button class="btn big grow" onClick=${async () => { await send('ipFor', { yes: false }); onClose(); }}>Non</button></div>
    <//>`;
  }
  if (s.witch) {
    const w = s.witch;
    return html`<${Sheet} open onClose=${onClose} title="Potions de la Sorcière">
      <h3>Potion de vie</h3>
      ${w.life && w.victims.length ? html`<div class="row wrap">${w.victims.map((id) => html`<button class="chip" aria-pressed=${save === id} onClick=${() => setSave(save === id ? null : id)}>Sauver ${nm(v, id)}</button>`)}</div>` : html`<p class="mut">${w.life ? 'Personne à sauver.' : 'Déjà utilisée.'}</p>`}
      <h3 style="margin-top:14px">Potion de mort</h3>
      ${w.death ? html`<${PickGrid} players=${alive} targets=${w.targets} selected=${sel} onToggle=${(id) => setSel(sel[0] === id ? [] : [id])} label="Empoisonner" />` : html`<p class="mut">Déjà utilisée.</p>`}
      <button class="btn big gold" style="margin-top:12px" onClick=${async () => { await send('witchFor', { save, kill: sel[0] || null }); onClose(); }}>Valider</button>
    <//>`;
  }
  const max = s.pick.max;
  const players = s.key === 'tie' ? alive.filter((p) => s.tied?.includes(p.id)) : alive;
  return html`<${Sheet} open onClose=${onClose} title=${s.title || TITLES[s.key]}>
    <${PickGrid} players=${players} targets=${s.pick.targets} selected=${sel} label=${s.title || 'Choisir'}
      onToggle=${(id) => setSel(max === 1 ? [id] : sel.includes(id) ? sel.filter((x) => x !== id) : sel.length < max ? [...sel, id] : sel)} />
    <div class="stack" style="margin-top:12px">
      <button class="btn big gold" disabled=${sel.length < Math.max(1, s.pick.min) || sel.length > max} onClick=${async () => { await send('pickFor', { targets: sel }); onClose(); }}>Valider${sel.length ? ` : ${names(v, sel)}` : ''}</button>
      ${s.pick.min === 0 ? html`<button class="btn big ghost" onClick=${async () => { await send('pickFor', { targets: [] }); onClose(); }}>Personne</button>` : null}
    </div>
  <//>`;
}

function DawnNews({ v }) {
  return html`<div>${v.ann.length ? v.ann.map((a) => html`<div class=${`ann ${a.kind}`}>
      ${a.kind === 'death' && a.ids[0] ? html`<div style="width:44px;flex:none"><${MiniCard} role=${byId(v, a.ids[0])?.role} /></div>` : null}
      <b class="grow">${a.text}</b></div>`) : html`<p class="mut">Rien à annoncer.</p>`}</div>`;
}

function Cands({ v, send }) {
  const alive = v.players.filter((p) => p.alive);
  return html`<div class="stack">
    <p class="mut small">Les joueurs se présentent depuis leur téléphone. Tu peux aussi cocher à leur place.</p>
    <div class="row wrap" style="gap:6px">${alive.map((p) => html`<button class="chip" aria-pressed=${p.candidate} onClick=${() => send('candidateFor', { pid: p.id, on: !p.candidate })}><${Avatar} p=${p} size="sm" /> ${p.name}</button>`)}</div>
  </div>`;
}

function VoteDesk({ v, send }) {
  const vt = v.vote;
  if (!vt) return null;
  const counts = vt.tally?.counts || {};
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const single = v.mode === 'single';
  const alive = v.players.filter((p) => p.alive);
  const offline = v.players.filter((p) => p.alive && !p.phone && vt.voters.includes(p.id));
  const pending = vt.result?.pending === 'tie';
  return html`<div class="stack">
    ${vt.revote && vt.open ? html`<p class="center"><b>Second vote</b>, seulement entre ${names(v, vt.targets)}.</p>` : null}
    ${vt.open ? html`
      <${Timer} t=${v.timer} />
      <div class="row wrap" style="justify-content:center">
        <button class="btn small" onClick=${() => send('timer', { op: 'add', secs: 30 })}>+30 s</button>
        <button class="btn small" onClick=${() => send('timer', { op: 'add', secs: 60 })}>+1 min</button>
        ${v.timer?.left != null ? html`<button class="btn small" onClick=${() => send('timer', { op: 'resume' })}>Reprendre</button>` : html`<button class="btn small" onClick=${() => send('timer', { op: 'pause' })}>Pause</button>`}
      </div>
      ${!single ? html`<p class="center"><b>${vt.lockedCount}/${vt.voters.length}</b> ont voté</p>` : null}` : null}
    ${!single && rows.length ? html`<div>${rows.map(([id, c]) => html`<div class="bar-row"><b style="width:34%">${nm(v, id)}</b><div class="barbg"><div class="barfill" style=${`width:${(c / (rows[0][1] || 1)) * 100}%`}></div></div><b>${c}</b></div>`)}</div>` : null}
    ${!single && vt.open && offline.length ? html`<details><summary class="mut">Voter pour les joueurs sans téléphone</summary>
      ${offline.map((p) => html`<div class="row wrap" style="margin:8px 0;gap:6px"><b style="width:100%">${p.name} vote contre :</b>${vt.targets.filter((t) => t !== p.id).map((t) => html`<button class="chip" aria-pressed=${vt.ballots[p.id] === t} onClick=${() => send('voteFor', { voter: p.id, target: t })}>${nm(v, t)}</button>`)}</div>`)}
    </details>` : null}
    ${(single && vt.open) || pending ? html`<div class="stack">
      ${pending ? null : html`<b>${vt.kind === 'mayor' ? 'Qui devient maire ?' : 'Qui le village élimine ?'}</b>`}
      <div class="row wrap" style="gap:6px">${(pending ? vt.result.lead : vt.targets).map((id) => html`<button class="chip" onClick=${() => send('decide', { target: id })}><${Avatar} p=${byId(v, id)} size="sm" /> ${nm(v, id)}</button>`)}</div>
      <button class="btn ghost" onClick=${() => send('decide', { target: null })}>${vt.kind === 'mayor' ? 'Pas de maire' : 'Personne n’est éliminé'}</button>
    </div>` : null}
    ${pending ? html`<p><b>Égalité entre ${names(v, vt.result.lead)}.</b>${v.queue[0] === 'tie' ? ' Le maire tranche sur son téléphone, ou toi à sa place :' : ''}</p>` : null}
    ${v.ann.length && !vt.open ? html`<${DawnNews} v=${{ ...v, ann: v.ann.slice(-3) }} />` : null}
  </div>`;
}

function NextBar({ v, send, onPick }) {
  const s = v.step;
  const vt = v.vote;
  const waiting = !s.fake && ((s.pick && !s.done) || ((s.key === 'SO' || s.key === 'IP') && !s.done));
  const manual = waiting && manualStep(v, s);
  let label = s.after || 'Suivant';
  if (s.key === 'sleep') label = 'Suivant';
  if (s.key === 'dawn') label = v.queue[0] === 'CH' ? 'Au Chasseur de tirer' : 'Passer au jour';
  if (s.key === 'cand') label = 'Clore les candidatures';
  if ((s.key === 'vote' || s.key === 'mayor') && vt?.open && v.mode !== 'single') {
    return html`<div class="bottom stack"><button class="btn big gold" onClick=${() => send('closeVote')}>Révéler le résultat maintenant</button>
      <button class="btn ghost" onClick=${() => send('undo')}><${Icon} n="undo" /> Retour</button></div>`;
  }
  if ((s.key === 'vote' || s.key === 'mayor')) label = v.queue[0] === 'CH' ? 'Au Chasseur de tirer' : v.queue[0] === 'tie' ? 'Le maire tranche' : s.key === 'mayor' ? 'Passer au débat' : 'La nuit tombe';
  const blocked = (s.key === 'vote' || s.key === 'mayor') && (vt?.open || vt?.result?.pending === 'tie');
  return html`<div class="bottom">
    <div class="row">
      <button class="btn" disabled=${!v.canUndo} onClick=${() => send('undo')} aria-label="Revenir en arrière"><${Icon} n="undo" /></button>
      <button class="btn big gold grow" disabled=${(waiting && !manual) || blocked} onClick=${() => (manual ? onPick() : send('next'))}>${manual ? 'Noter le choix' : waiting ? 'En attente du choix…' : label}</button>
    </div>
    ${waiting ? html`<button class="linkbtn" style="display:block;margin:4px auto 0" onClick=${() => send('next', { force: true })}>Passer sans attendre</button>` : null}
  </div>`;
}

// ---------------------------------------------------------------- menu du meneur

function Menu({ v, send, open, onClose, onExit }) {
  const [tab, setTab] = useState('players');
  const [end, setEnd] = useState(false);
  return html`<${Sheet} open=${open} onClose=${onClose} title="Partie">
    <div class="seg" style="margin-bottom:12px">
      ${[['players', 'Joueurs'], ['timer', 'Chrono'], ['log', 'Journal'], ['options', 'Options']].map(([k, t]) => html`<button aria-pressed=${tab === k} onClick=${() => setTab(k)}>${t}</button>`)}
    </div>
    ${tab === 'players' ? html`<ul class="plist">${v.players.map((p) => html`<li>
      <div style="width:44px;flex:none"><${MiniCard} role=${p.role} /></div>
      <div class="who"><b>${p.name}${p.mayor ? ', maire' : ''}</b><span>${[rn(p.role), p.lover && `en couple avec ${nm(v, p.lover)}`, p.charmed && 'charmé', p.infected && 'infecté', p.feral && 'devenu loup', !p.alive && `hors jeu (${p.death?.text})`].filter(Boolean).join(', ')}</span></div>
      <button class="btn small" onClick=${() => { if (confirm(p.alive ? `Tuer ${p.name} ?` : `Ramener ${p.name} à la vie ?`)) send('kill', { pid: p.id, alive: !p.alive }); }}>${p.alive ? 'Tuer' : 'Ressusciter'}</button>
    </li>`)}</ul>` : null}
    ${tab === 'timer' ? html`<div class="stack">
      <${Timer} t=${v.timer} />
      <div class="row wrap" style="justify-content:center">${[60, 120, 180, 300].map((s) => html`<button class="btn small" onClick=${() => send('timer', { op: 'start', secs: s })}>${s / 60} min</button>`)}</div>
      ${v.timer ? html`<div class="row wrap" style="justify-content:center"><button class="btn small" onClick=${() => send('timer', { op: 'add', secs: 30 })}>+30 s</button><button class="btn small" onClick=${() => send('timer', { op: 'stop' })}>Arrêter</button></div>` : null}
      <p class="mut small center">Le chrono s'affiche sur tous les téléphones pendant les votes.</p>
    </div>` : null}
    ${tab === 'log' ? html`<ul class="plist">${[...v.log].reverse().map((l) => html`<li style="min-height:0"><span class="mut small" style="width:58px;flex:none">${l.stage === 'night' ? `Nuit ${l.n}` : l.d ? `Jour ${l.d}` : ''}</span><span class="grow small">${l.text}</span></li>`)}</ul>` : null}
    ${tab === 'options' ? html`<div class="stack">
      <${OptionsInline} v=${v} send=${send} />
      <button class="btn big red" onClick=${() => setEnd(!end)}>Terminer la partie</button>
      ${end ? html`<div class="row wrap">${[['village', 'Village'], ['loups', 'Loups'], ['amoureux', 'Amoureux'], ['loupblanc', 'Loup Blanc'], ['flute', 'Joueur de Flûte'], ['personne', 'Personne']].map(([k, t]) => html`<button class="chip" onClick=${() => { send('end', { camp: k }); onClose(); }}>${t} gagne</button>`)}</div>` : null}
      <button class="btn big" onClick=${() => toLobby(send, onClose)}>Revenir au lobby</button>
      <button class="btn big" onClick=${() => closeGame(send, onExit)}>Fermer la partie</button>
    </div>` : null}
  <//>`;
}

function OptionsInline({ v, send }) {
  const o = v.options;
  return html`${v.mode !== 'single' ? html`<b>Choix de la nuit</b><div class="seg" style="margin:6px 0">
      <button aria-pressed=${!o.classic} onClick=${() => send('options', { options: { classic: false } })}>Sur les téléphones</button>
      <button aria-pressed=${!!o.classic} onClick=${() => send('options', { options: { classic: true } })}>Le meneur note</button>
    </div>` : null}
    ${[['vibrate', 'Vibration la nuit (Android)'], ['fakeDead', 'Appeler les rôles morts'], ['revealDead', 'Révéler la carte des morts'], ['deadSee', 'Les morts voient les rôles'], ['remote', 'Partie à distance']].map(([k, t]) => html`
    <div class="row" style="padding:6px 0"><span class="grow">${t}</span><button class="chip" role="switch" aria-checked=${!!o[k]} aria-pressed=${!!o[k]} onClick=${() => send('options', { options: { [k]: !o[k] } })}>${o[k] ? 'Oui' : 'Non'}</button></div>`)}
    <div class="seg">${[120, 180, 300].map((s) => html`<button aria-pressed=${o.debate === s} onClick=${() => send('options', { options: { debate: s } })}>Débat ${s / 60} min</button>`)}</div>`;
}

// ---------------------------------------------------------------- fin

function End({ v, send, onExit }) {
  return html`<div class="stack center" style="margin-top:3vh">
    <h1>${v.result?.label}</h1>
    <div class="cards">${v.players.map((p) => html`<figure><${MiniCard} role=${p.role} /><figcaption>${p.name}<br /><span class="mut">${rn(p.role)}${v.result?.ids?.includes(p.id) ? ', victoire' : ''}</span></figcaption></figure>`)}</div>
    <p class="mut small">${v.test ? 'Partie de test : elle ne compte pas dans les stats.' : 'La partie est enregistrée dans les stats.'}</p>
    <button class="btn big gold" onClick=${() => send('rematch')}>Rejouer avec les mêmes joueurs</button>
    <button class="btn big" onClick=${async () => { await send('close'); onExit(); }}>Fermer la partie</button>
  </div>`;
}
