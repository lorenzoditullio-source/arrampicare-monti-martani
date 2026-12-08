// Accesso e sicurezza: cambio password, nuova chiave, uscita. Sta in fondo a «Personalizza
// la guida» (embedded) e si apre anche da #/impostazioni.
import { useState } from 'preact/hooks';
import { Button, ErrorList, Field, Icon, icons, Section } from './ui.jsx';
import { decryptSecret, encryptSecret, passwordProblems } from '../lib/crypto.js';
import { PATHS } from '../lib/content.js';
import { localAccessCopy } from '../lib/session.js';
import { storeKey } from '../../lib/store.js';

const inputCls = 'w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-[15px] min-h-[44px] focus:outline-none focus:border-orange-600';

export function Settings({ gh, save, access, onAccessChange, onReconfigure, onLogout, config, keyExpiry, embedded = false }) {
  const [current, setCurrent] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function changePassword(e) {
    e.preventDefault();
    const problems = [];
    const p = passwordProblems(pw);
    if (p.length) problems.push(`La nuova password deve avere ${p.join(' e ')}`);
    if (pw !== pw2) problems.push('Le due password non coincidono');
    setErrors(problems);
    setDone(false);
    if (problems.length) return;
    setBusy(true);
    try {
      const token = await decryptSecret(access, current);
      const blob = await encryptSecret(token, pw, { repository: `${config.owner}/${config.repo}`, createdAt: new Date().toISOString() });
      await save({ changes: [{ path: PATHS.accesso, text: JSON.stringify(blob, null, 2) + '\n' }], message: 'Editor: cambiata la password' });
      // In memoria si tiene la stessa copia del dispositivo (con «replaces»): serve a un
      // secondo cambio di password prima che il sito si aggiorni
      const copy = localAccessCopy(blob, access);
      try { localStorage.setItem(storeKey('admin_access'), JSON.stringify(copy)); } catch { /* non disponibile */ }
      onAccessChange(copy);
      setCurrent(''); setPw(''); setPw2('');
      setDone(true);
    } catch (err) {
      setErrors([err.message === 'Password errata' ? 'La password attuale non è corretta' : (err.message || String(err))]);
    }
    setBusy(false);
  }

  return (
    <div class="max-w-2xl flex flex-col gap-4">
      {!embedded && <h1 class="text-2xl sm:text-3xl font-extrabold tracking-tight">Impostazioni</h1>}

      <Section title="Cambia password">
        {access ? (
          <form onSubmit={changePassword} class="flex flex-col gap-4">
            <Field label="Password attuale"><input type="password" autoComplete="current-password" class={inputCls} value={current} onInput={e => setCurrent(e.currentTarget.value)} /></Field>
            <Field label="Nuova password" hint="Almeno 12 caratteri, con lettere e numeri o simboli"><input type="password" autoComplete="new-password" class={inputCls} value={pw} onInput={e => setPw(e.currentTarget.value)} /></Field>
            <Field label="Ripeti la nuova password"><input type="password" autoComplete="new-password" class={inputCls} value={pw2} onInput={e => setPw2(e.currentTarget.value)} /></Field>
            <ErrorList errors={errors} title="Controlla questi punti" />
            {done && <p role="status" class="text-sm text-emerald-800">Password cambiata. Sarà attiva su tutti i dispositivi dopo la prossima pubblicazione del sito.</p>}
            <div><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Salvataggio…' : 'Cambia password'}</Button></div>
          </form>
        ) : <p class="text-sm text-stone-600">Il file di accesso non è ancora pubblicato.</p>}
      </Section>

      <Section title="Chiave GitHub">
        {keyExpiry && (
          <p class="text-sm mb-3"><strong>Scadenza{keyExpiry.estimated ? ' stimata' : ''}:</strong> {keyExpiry.date.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })}{keyExpiry.days > 0 ? ` (tra ${keyExpiry.days} giorni)` : ' — scaduta'}. L'editor ti avvisa 30 giorni prima.</p>
        )}
        <p class="text-sm text-stone-600 mb-3">Se la chiave è scaduta o pensi che la password sia stata scoperta: revoca la chiave su GitHub, creane una nuova e configura di nuovo l'accesso.</p>
        <div class="flex flex-wrap gap-2">
          <a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-2 rounded-xl px-4 min-h-[44px] text-sm font-bold bg-white border border-stone-300 text-stone-700 no-underline">Le tue chiavi su GitHub <Icon d={icons.external} size={14} /></a>
          <Button onClick={onReconfigure}>Configura una nuova chiave</Button>
        </div>
      </Section>

      <Section title="Sessione">
        <p class="text-sm text-stone-600 mb-3">La sessione resta attiva finché non chiudi la scheda del browser.</p>
        <Button variant="dark" onClick={onLogout}><Icon d={icons.logout} size={16} />Esci dall'editor</Button>
      </Section>
    </div>
  );
}
