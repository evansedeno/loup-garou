import { useState } from '/vendor/hooks.js';
import { html, Avatar, Icon, toast, run } from './ui.js';
import { api, squarePhoto } from './lib.js';

// ---------------------------------------------------------------- profil : « C'est qui ? »

export function WhoAreYou({ title = 'Ton prénom', cta = 'Continuer', onDone, allowPhoto = true, autoFocus = true }) {
  const [name, setName] = useState('');
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const create = async () => {
    setBusy(true);
    const p = await run(() => api('/api/profiles', { method: 'POST', body: { name } }));
    setBusy(false);
    if (p) onDone(p, true);
  };
  const submit = async (e) => {
    e.preventDefault();
    if (name.trim().length < 2) return setErr('Écris ton prénom (au moins 2 lettres).');
    setErr(''); setBusy(true);
    try {
      const m = await api('/api/profiles/match', { method: 'POST', body: { name } });
      if (!m.exact.length && !m.close.length) return await create();
      setFound(m);
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };

  if (found) {
    const list = [...found.exact, ...found.close];
    return html`<div class="stack">
      <h2>${found.exact.length === 1 && !found.close.length ? "C'est toi ?" : 'Ces profils te ressemblent'}</h2>
      <ul class="plist">${list.map((p) => html`<li>
        <${Avatar} p=${p} />
        <div class="who"><b>${p.name}</b></div>
        <button class="btn small gold" onClick=${() => onDone(p, false)}>C'est moi</button>
      </li>`)}</ul>
      <button class="btn big" onClick=${create} disabled=${busy}>Non, créer le profil « ${name.trim()} »</button>
      <button class="linkbtn" onClick=${() => setFound(null)}>Corriger le prénom</button>
    </div>`;
  }
  return html`<form class="stack" onSubmit=${submit}>
    <label for="who-name"><h2 style="margin:0">${title}</h2></label>
    <input id="who-name" class="field" autocomplete="given-name" autocapitalize="words" enterkeyhint="go" maxlength="24"
      placeholder="Ex. Juliette" value=${name} onInput=${(e) => setName(e.target.value)} autofocus=${autoFocus} />
    <p class="err" role="alert">${err}</p>
    <button class="btn big gold" disabled=${busy}>${cta}</button>
  </form>`;
}

export function PhotoButton({ profile, onChange, label = 'Ajouter une photo' }) {
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true);
    try {
      const blob = await squarePhoto(f);
      const p = await api(`/api/profiles/${profile.id}/photo`, { method: 'POST', raw: blob, type: 'image/jpeg' });
      onChange(p);
      toast('Photo enregistrée');
    } catch (e2) {
      toast(e2.message || 'Photo refusée', true);
    } finally { setBusy(false); }
  };
  return html`<label class="btn big" style="position:relative" aria-busy=${busy}>
    <${Icon} n="camera" /> ${busy ? 'Envoi…' : profile.photo ? 'Changer la photo' : label}
    <input type="file" accept="image/*" class="sr" onChange=${pick} />
  </label>`;
}

