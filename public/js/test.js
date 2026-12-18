const $ = (s) => document.querySelector(s);

async function call(path, body) {
  const r = await fetch(`/api/ouverture/${path}`, body === undefined
    ? { credentials: 'same-origin' }
    : { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Le serveur ne répond pas.'), { status: r.status });
  return j;
}
const showError = (msg) => { $('#err').textContent = msg || ''; $('#err').hidden = !msg; };

function ready() {
  $('#login').hidden = true;
  $('#controls').hidden = false;
  const sel = $('#count');
  for (let n = 5; n <= 16; n++) sel.append(new Option(`${n}`, n, false, n === 8));
}

$('#login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  try {
    await call('login', { password: f.password.value, website: f.website.value });
    f.password.value = '';
    showError();
    ready();
  } catch (err) { showError(err.message); }
});

// Chaque téléphone simulé lit sa session dans son propre espace (?slot=N).
const store = (slot, k, v) => localStorage.setItem(`lg.t${slot}.${k}`, JSON.stringify(v));

let last = null;
function render() {
  const grid = $('#frames');
  grid.textContent = '';
  if (!last) return;
  const sound = $('#sound').value;
  for (const who of [last.narrator, ...last.players]) {
    const muted = sound === 'none' || (sound === 'narrator' && who.slot !== 0);
    const src = `/?slot=${who.slot}${muted ? '&mute=1' : ''}`;
    const cell = document.createElement('section');
    cell.className = 'tcell';
    const head = document.createElement('div');
    head.className = 'thead';
    const name = document.createElement('b');
    name.textContent = who.slot === 0 ? 'Meneur' : who.profile.name;
    const open = document.createElement('a');
    open.href = src;
    open.target = '_blank';
    open.rel = 'noopener';
    open.textContent = 'Ouvrir seul';
    head.append(name, open);
    const box = document.createElement('div');
    box.className = 'tbox';
    const frame = document.createElement('iframe');
    frame.src = src;
    frame.title = name.textContent;
    frame.allow = 'screen-wake-lock; autoplay';
    box.append(frame);
    cell.append(head, box);
    grid.append(cell);
  }
}

$('#launch').addEventListener('click', async (e) => {
  const b = e.currentTarget;
  b.disabled = true;
  showError();
  try {
    last = await call('test', { players: +$('#count').value });
    for (const who of [last.narrator, ...last.players]) {
      store(who.slot, 'profile', who.profile);
      store(who.slot, 'session', who.session);
    }
    $('#info').textContent = `Partie ${last.code}, ${last.players.length} joueurs. Elle ne compte pas dans les stats.`;
    render();
  } catch (err) {
    if (err.status === 401) { $('#controls').hidden = true; $('#login').hidden = false; }
    showError(err.message);
  } finally { b.disabled = false; }
});

const zoom = () => document.documentElement.style.setProperty('--z', $('#zoom').value);
$('#zoom').addEventListener('input', zoom);
$('#sound').addEventListener('change', render);
zoom();

call('status').then(ready, (err) => {
  $('#login').hidden = false;
  if (err.status !== 401) showError(err.message);
});
