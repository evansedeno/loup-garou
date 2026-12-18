const $ = (s) => document.querySelector(s);
const PHASE = { lobby: 'dans le lobby', deal: 'distribution des cartes', play: 'en jeu', end: 'terminée' };
const hhmm = (t) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

async function call(path, body) {
  const r = await fetch(`/api/ouverture/${path}`, body === undefined
    ? { credentials: 'same-origin' }
    : { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Le serveur ne répond pas.'), { status: r.status });
  return j;
}

function showError(el, msg) {
  el.textContent = msg || '';
  el.hidden = !msg;
}

let last = null;
function show(st) {
  last = st;
  $('#login').hidden = true;
  $('#panel').hidden = false;
  $('#state').textContent = st.open ? (st.closesAt ? `Ouvert jusqu'à ${hhmm(st.closesAt)}.` : 'Ouvert.') : 'Fermé : personne ne peut jouer.';
  const ul = $('#games');
  ul.textContent = '';
  for (const g of st.games || []) {
    const li = document.createElement('li');
    li.textContent = `Partie ${g.code} : ${g.players} joueur${g.players > 1 ? 's' : ''}, ${PHASE[g.phase] || g.phase}${g.phase === 'play' && g.n ? `, nuit ${g.n}` : ''}`;
    ul.append(li);
  }
  ul.hidden = !(st.games || []).length;
  $('#when-closed').hidden = !!st.open;
  $('#when-open').hidden = !st.open;
}

function showLogin(msg) {
  $('#panel').hidden = true;
  $('#login').hidden = false;
  $('#state').textContent = 'Entre le mot de passe pour ouvrir ou fermer le jeu.';
  showError($('#err'), msg);
  $('#pw').focus();
}

$('#login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  const btn = f.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    show(await call('login', { password: f.password.value, website: f.website.value }));
    f.password.value = '';
    showError($('#err'));
  } catch (err) {
    showError($('#err'), err.message);
  } finally {
    btn.disabled = false;
  }
});

async function act(btn, path, body) {
  btn.disabled = true;
  try {
    show(await call(path, body));
    showError($('#err2'));
  } catch (err) {
    if (err.status === 401) showLogin(err.message);
    else showError($('#err2'), err.message);
  } finally {
    btn.disabled = false;
  }
}

for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => act(b, 'open', { hours: +b.dataset.open }));
$('#close').addEventListener('click', (e) => {
  const playing = (last?.games || []).some((g) => g.phase === 'play' || g.phase === 'deal');
  if (playing && !confirm('Une partie est en cours : elle s’arrête pour tout le monde. Fermer quand même ?')) return;
  act(e.currentTarget, 'close', {});
});
$('#logout').addEventListener('click', async () => {
  await call('logout', {}).catch(() => {});
  showLogin();
});

call('status').then(show, (err) => showLogin(err.status === 401 ? '' : err.message));
