import { render } from '/vendor/preact.js';
import { useEffect, useState } from '/vendor/hooks.js';
import { html, Avatar, Icon, Toasts, toast, run, Sheet, MiniCard, ROLES, campOf, Top, setArt } from './ui.js';
import { api, local, unlockAudio, ApiError } from './lib.js';
import { WhoAreYou, PhotoButton } from './profile.js';
import { PlayerGame } from './play.js';
import { NarratorGame } from './narrator.js';
import { startGlass } from './glass.js';

addEventListener('pointerdown', unlockAudio, { once: true, capture: true });

// ---------------------------------------------------------------- écrans simples

function Closed({ retry }) {
  return html`<div class="hero" style="margin-top:18vh">
    <h1>Loup-Garou</h1>
    <p>Le village dort : le jeu est fermé pour l'instant. Demande à Evan de l'ouvrir.</p>
    <button class="btn" style="margin-top:18px" onClick=${retry}>Réessayer</button>
  </div>`;
}

function Home({ me, setMe, go, joinCode, onJoined }) {
  const [code, setCode] = useState(joinCode || '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [newProfile, setNewProfile] = useState(null);
  const [wait, setWait] = useState(null);

  const join = async (e) => {
    e?.preventDefault();
    if (!/^\d{4}$/.test(code)) return setErr('Le code a 4 chiffres.');
    setErr(''); setBusy(true);
    try {
      const r = await api(`/api/games/${code}/join`, { method: 'POST', body: { profileId: me.id } });
      if (r.pending) setWait({ code, id: r.pending });
      else { if (r.secret) setMe({ ...me, secret: r.secret }); onJoined({ code, token: r.token, pid: r.pid, as: 'player' }); }
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };

  useEffect(() => { if (joinCode && me && /^\d{4}$/.test(joinCode)) join(); }, []);

  useEffect(() => {
    if (!wait) return;
    const t = setInterval(async () => {
      try {
        const r = await api(`/api/games/${wait.code}/takeover/${wait.id}`);
        if (r.state === 'ok') { clearInterval(t); if (r.secret) setMe({ ...me, secret: r.secret }); onJoined({ code: wait.code, token: r.token, pid: r.pid, as: 'player' }); }
        if (r.state === 'no') { clearInterval(t); setWait(null); setErr('Le meneur a refusé.'); }
      } catch { /* on réessaie */ }
    }, 2000);
    return () => clearInterval(t);
  }, [wait]);

  if (!me) {
    return html`<div class="hero"><h1>Loup-Garou</h1><p>Une partie entre amis, chacun avec son téléphone.</p></div>
      <div class="sec"><${WhoAreYou} onDone=${(p, created) => { setMe(p); if (created) setNewProfile(p); }} /></div>`;
  }
  if (newProfile) {
    return html`<div class="stack center" style="margin-top:8vh">
      <h2>Bienvenue, ${me.name}</h2>
      <${Avatar} p=${me} size="xl" />
      <p class="mut">Ajoute une photo pour que les autres te reconnaissent. Tu pourras la changer à tout moment.</p>
      <${PhotoButton} profile=${me} onChange=${setMe} />
      <button class="btn big gold" onClick=${() => setNewProfile(null)}>${me.photo ? 'Continuer' : 'Plus tard'}</button>
    </div>`;
  }
  if (wait) {
    return html`<div class="stack center" style="margin-top:12vh"><h2>Changement de téléphone</h2><p>Tu étais déjà dans cette partie. Le meneur doit accepter que tu continues sur ce téléphone.</p><p class="mut">En attente…</p>
      <button class="linkbtn" onClick=${() => setWait(null)}>Annuler</button></div>`;
  }
  return html`
    <div class="hero"><h1>Loup-Garou</h1><p>Une partie entre amis, chacun avec son téléphone.</p></div>
    <button class="row sec" style="background:none;border:0;border-top:1px solid var(--line);cursor:pointer;text-align:left;width:100%;color:inherit" onClick=${() => go('profil')} aria-label="Mon profil">
      <${Avatar} p=${me} />
      <div class="grow"><b style="font-size:19px">Salut ${me.name}</b><div class="mut small">Pas toi ? Change de profil.</div></div>
    </button>
    <form class="stack sec" onSubmit=${join}>
      <label for="code-in"><h2 style="margin:0">Code de la partie</h2></label>
      <input id="code-in" class="field codein" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="4" placeholder="0000"
        aria-describedby="code-help" value=${code} onInput=${(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 4)); setErr(''); }} />
      <p id="code-help" class="mut small" style="margin:0">Le meneur l'affiche sur son téléphone.</p>
      <p class="err" role="alert">${err}</p>
      <button class="btn big gold" disabled=${busy || code.length !== 4}>Rejoindre la partie</button>
    </form>
    <div class="foot">
      <button class="linkbtn" onClick=${() => go('meneur')}>Je suis meneur</button>
      <button class="linkbtn" onClick=${() => go('stats')}>Stats</button>
      <button class="linkbtn" onClick=${() => go('regles')}>Les rôles</button>
    </div>`;
}

function ProfileScreen({ me, setMe, go }) {
  const [rename, setRename] = useState(false);
  const [glass, setGlassState] = useState(local.glass());
  const setGlass = (g) => { local.setGlass(g); document.documentElement.dataset.glass = g; setGlassState(g); };
  const [val, setVal] = useState(me.name);
  const save = async (e) => {
    e.preventDefault();
    const p = await run(() => api(`/api/profiles/${me.id}/name`, { method: 'POST', body: { name: val } }), 'Prénom modifié');
    if (p) { setMe(p); setRename(false); }
  };
  return html`<${Top} title="Mon profil" back=${() => go('')} />
    <div class="panel stack center">
      <${Avatar} p=${me} size="xl" />
      ${rename ? html`<form class="stack" onSubmit=${save}><input class="field" value=${val} onInput=${(e) => setVal(e.target.value)} maxlength="24" /><button class="btn big gold">Enregistrer</button></form>`
        : html`<h2>${me.name}</h2><button class="linkbtn" onClick=${() => setRename(true)}>Modifier le prénom</button>`}
      <${PhotoButton} profile=${me} onChange=${setMe} />
      <button class="btn big" onClick=${() => go('stats/' + me.id)}><${Icon} n="chart" /> Mes stats</button>
      <button class="btn big ghost" onClick=${() => { setMe(null); go(''); }}>Ce n'est pas moi</button>
    </div>
    <div class="panel stack">
      <h3>Verre</h3>
      <div class="seg" role="group" aria-label="Verre">${[['tint', 'Teinté'], ['frost', 'Givré'], ['clear', 'Transparent']].map(([k, t]) => html`<button aria-pressed=${glass === k} onClick=${() => setGlass(k)}>${t}</button>`)}</div>
      <p class="mut small" style="margin:0">${{ tint: 'Voile sombre : on devine le ciel derrière.', frost: 'Voile clair, comme du verre dépoli.', clear: 'Laisse voir le ciel à travers les panneaux.' }[glass]}</p>
    </div>`;
}

function NarratorHome({ me, setMe, go, onCreated }) {
  const [mode, setMode] = useState('multi');
  const [busy, setBusy] = useState(false);
  if (!me) return html`<${Top} title="Meneur" back=${() => go('')} /><div class="panel"><${WhoAreYou} title="Ton prénom de meneur" onDone=${(p) => setMe(p)} /></div>`;
  const create = async () => {
    setBusy(true);
    const r = await run(() => api('/api/games', { method: 'POST', body: { profileId: me.id, mode } }));
    setBusy(false);
    if (r) onCreated({ code: r.code, token: r.token, as: 'narrator' });
  };
  return html`<${Top} title="Meneur" back=${() => go('')} />
    <div class="panel stack">
      <h2>Nouvelle partie</h2>
      <p class="mut">Tu guides la partie depuis ton téléphone : l'appli te dit quoi lire et qui appeler.</p>
      <div class="stack" role="radiogroup" aria-label="Façon de jouer">
        ${[['multi', 'Chacun son téléphone', 'Les joueurs rejoignent avec le code, votent et agissent la nuit sur leur téléphone.'],
          ['single', 'Un seul téléphone', 'On se passe ton téléphone pour découvrir les cartes, puis tu notes tout toi-même.']].map(([k, t, d]) => html`
          <button class="pick" style="align-items:flex-start;text-align:left;min-height:0;padding:14px" role="radio" aria-checked=${mode === k} aria-pressed=${mode === k} onClick=${() => setMode(k)}>
            <b style="font-size:18px">${t}</b><span class="mut" style="font-weight:400">${d}</span>
          </button>`)}
      </div>
      <button class="btn big gold" onClick=${create} disabled=${busy}>Créer la partie</button>
    </div>`;
}

function Stats({ me, go, id }) {
  const [board, setBoard] = useState(null);
  const [prof, setProf] = useState(null);
  const target = id || null;
  useEffect(() => {
    setProf(null);
    if (target) api(`/api/stats/${target}`).then(setProf, (e) => toast(e.message, true));
    else api('/api/stats').then(setBoard, (e) => toast(e.message, true));
  }, [target]);
  if (target) {
    if (!prof) return html`<${Top} title="Stats" back=${() => go('stats')} /><p class="mut center">Chargement…</p>`;
    const s = prof;
    return html`<${Top} title="Stats" back=${() => go('stats')} />
      <div class="stack center">
        <${Avatar} p=${s.profile} size="xl" />
        <h2>${s.profile.name}</h2>
        <div class="stats3">
          <div class="stat"><b>${s.played}</b><span>parties</span></div>
          <div class="stat"><b>${s.wins}</b><span>victoires</span></div>
          <div class="stat"><b>${s.winRate}%</b><span>de victoires</span></div>
          <div class="stat"><b>${s.wolf.wins}/${s.wolf.games}</b><span>victoires en loup</span></div>
          <div class="stat"><b>${s.village.wins}/${s.village.games}</b><span>victoires au village</span></div>
          <div class="stat"><b>${s.narrated}</b><span>parties menées</span></div>
        </div>
      </div>
      ${s.roles.length ? html`<div class="panel"><h3>Ses cartes</h3><div class="cards">${s.roles.map((r) => html`<figure><${MiniCard} role=${r.role} /><figcaption>${ROLES[r.role]?.name} x${r.count}</figcaption></figure>`)}</div></div>` : null}
      ${s.mates.length ? html`<div class="panel"><h3>Joue le plus avec</h3><ul class="plist">${s.mates.map((m) => html`<li><div class="who"><b>${m.name}</b></div><span class="mut">${m.count} partie${m.count > 1 ? 's' : ''}</span></li>`)}</ul></div>` : null}
      ${s.played ? html`<div class="panel"><h3>En bref</h3><p>Survivant à la fin : ${s.survived} fois. Mort la première nuit : ${s.firstNight} fois. Maire : ${s.mayor} fois.</p></div>` : html`<p class="mut center">Pas encore de partie jouée.</p>`}`;
  }
  return html`<${Top} title="Classement" back=${() => go('')} />
    ${!board ? html`<p class="mut center">Chargement…</p>` : !board.rows.length ? html`<div class="panel center"><p>Aucune partie enregistrée pour l'instant.</p></div>` : html`
    <div class="panel">
      <p class="mut small">${board.games} partie${board.games > 1 ? 's' : ''} enregistrée${board.games > 1 ? 's' : ''}</p>
      <ul class="plist">${board.rows.map((r, i) => html`<li>
        <b style="width:26px;text-align:center;font-family:var(--title);color:${i < 3 ? 'var(--gold2)' : 'var(--mut)'}">${i + 1}</b>
        <${Avatar} p=${r} />
        <button class="who" style="background:none;border:0;padding:0;text-align:left;cursor:pointer;color:inherit" onClick=${() => go('stats/' + r.id)}><b>${r.name}</b><span>${r.wins} victoire${r.wins > 1 ? 's' : ''} sur ${r.played} parties (${r.winRate} %)</span></button>
      </li>`)}</ul>
    </div>`}
    ${me ? html`<button class="btn big" onClick=${() => go('stats/' + me.id)}>Mes stats</button>` : null}`;
}

function Rules({ go }) {
  const [open, setOpen] = useState(null);
  return html`<${Top} title="Les rôles" back=${() => go('')} />
    <div class="cards" style="grid-template-columns:repeat(auto-fill,minmax(100px,1fr))">
      ${Object.keys(ROLES).map((k) => html`<button style="background:none;border:0;padding:0;cursor:pointer;color:inherit" onClick=${() => setOpen(k)}>
        <figure style="margin:0;text-align:center"><${MiniCard} role=${k} /><figcaption class="small" style="margin-top:6px;font-weight:700">${ROLES[k].name}</figcaption></figure>
      </button>`)}
    </div>
    <${Sheet} open=${!!open} onClose=${() => setOpen(null)} title=${open ? ROLES[open].name : ''}>
      ${open ? html`<div class="stack"><div style="width:180px;margin:0 auto"><${MiniCard} role=${open} /></div><p>${ROLES[open].desc}</p>
        <p class="mut small">Camp : ${campOf(open) === 'L' ? 'Loups-Garous' : campOf(open) === 'S' ? 'Solitaire' : 'Village'}</p></div>` : null}
    <//>`;
}

// ---------------------------------------------------------------- application

function App() {
  const [status, setStatus] = useState(null);
  const [me, setMeState] = useState(local.profile());
  const [sess, setSessState] = useState(local.session());
  const [route, setRoute] = useState(location.hash.slice(1));
  const joinCode = new URLSearchParams(location.search).get('c') || '';

  const setMe = (p) => {
    if (p?.secret) local.setSecret(p.id, p.secret);
    const { secret, ...rest } = p || {};
    const next = p ? rest : null;
    local.setProfile(next); setMeState(next);
  };
  const setSess = (s) => { local.setSession(s); setSessState(s); };
  const go = (r) => { location.hash = r ? `#${r}` : ''; setRoute(r); scrollTo(0, 0); };

  const load = () => api('/api/status').then((st) => { setArt(st.art); setStatus(st); }, () => setStatus({ open: false, offline: true }));
  useEffect(() => {
    load();
    const h = () => setRoute(location.hash.slice(1));
    addEventListener('hashchange', h);
    if (joinCode) history.replaceState(null, '', location.pathname + location.hash);
    return () => removeEventListener('hashchange', h);
  }, []);
  useEffect(() => {
    if (!me || !status?.open) return;
    api(`/api/profiles/${me.id}`).then(setMe, (e) => { if (e instanceof ApiError && e.status === 404) setMe(null); });
  }, [status?.open]);

  useEffect(() => { document.body.className = ''; }, [route, !!sess]);

  if (!status) return html`<div class="hero" style="margin-top:20vh"><h1>Loup-Garou</h1></div>`;
  if (!status.open) return html`<${Closed} retry=${load} />`;

  if (sess) {
    const exit = () => { setSess(null); go(''); };
    return sess.as === 'narrator'
      ? html`<${NarratorGame} sess=${sess} me=${me} onExit=${exit} />`
      : html`<${PlayerGame} sess=${sess} me=${me} onExit=${exit} go=${go} />`;
  }
  const [name, arg] = route.split('/');
  if (name === 'meneur') return html`<${NarratorHome} me=${me} setMe=${setMe} go=${go} onCreated=${(s) => { setSess(s); go(''); }} />`;
  if (name === 'stats') return html`<${Stats} me=${me} go=${go} id=${arg} />`;
  if (name === 'regles') return html`<${Rules} go=${go} />`;
  if (name === 'profil' && me) return html`<${ProfileScreen} me=${me} setMe=${setMe} go=${go} />`;
  return html`<${Home} me=${me} setMe=${setMe} go=${go} joinCode=${joinCode} onJoined=${(s) => { setSess(s); go(''); }} />`;
}

document.documentElement.dataset.glass = local.glass();
render(html`<div class="sky" aria-hidden="true"><div class="stars"><i class="a"></i><i class="b"></i><i class="c"></i></div><div class="clouds"></div><div class="moon"></div><div class="roofs"></div></div><main class="app"><${App} /></main><${Toasts} />`, document.body);
startGlass();
