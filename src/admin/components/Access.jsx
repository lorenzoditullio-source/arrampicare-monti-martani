// Accesso all'editor: login con password e configurazione iniziale.
import { useState } from 'preact/hooks';
import { Button, Field, ErrorList, Icon, icons } from './ui.jsx';
import { KeyGuide } from './KeyGuide.jsx';
import { encryptSecret, decryptSecret, passwordProblems } from '../lib/crypto.js';
import { createGitHub } from '../lib/github.js';
import { PATHS } from '../lib/content.js';

const inputCls = 'w-full rounded-xl border border-stone-300 bg-white px-3 py-3 text-base min-h-[48px] focus:outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-200';

function Logo() {
  return (
    <svg width="44" height="44" viewBox="0 0 512 512" aria-hidden="true">
      <rect width="512" height="512" rx="112" fill="#1c1917" />
      <polygon points="80,404 206,190 246,234 300,124 432,404" fill="#EA580C" />
      <polygon points="300,124 432,404 336,404 292,246" fill="#C2410C" />
      <circle cx="300" cy="134" r="14" fill="#fff" />
    </svg>
  );
}

function Card({ children }) {
  return (
    <main class="min-h-screen flex items-center justify-center px-4 py-10 bg-stone-100">
      <div class="w-full max-w-md bg-white rounded-3xl border border-stone-200 shadow-sm p-6 sm:p-8">{children}</div>
    </main>
  );
}

export function Login({ config, access, onToken, onSetup }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [badKey, setBadKey] = useState(false); // la password è giusta, la chiave non vale più
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const token = await decryptSecret(access, password);
      const gh = createGitHub({ token, owner: config.owner, repo: config.repo, branch: config.branch });
      const { canWrite } = await gh.checkAccess();
      if (!canWrite) {
        setBadKey(true);
        throw new Error('La chiave GitHub non ha il permesso di scrittura: configurane una nuova.');
      }
      onToken(token);
    } catch (err) {
      if (err.status === 401) {
        setBadKey(true);
        setError('La password è giusta, ma la chiave GitHub è scaduta: rinnovala con i passi qui sotto.');
      } else setError(err.message || String(err));
      setBusy(false);
    }
  }

  return (
    <Card>
      <div class="flex items-center gap-3 mb-6">
        <Logo />
        <div>
          <h1 class="text-xl font-extrabold">Editor della guida</h1>
          <p class="text-sm text-stone-600">{config.guideTitle || 'Guida di arrampicata'}</p>
        </div>
      </div>
      <form onSubmit={submit} class="flex flex-col gap-4">
        <label class="flex flex-col gap-1.5">
          <span class="text-sm font-bold text-stone-700">Password</span>
          <input type="password" autoComplete="current-password" class={inputCls} value={password} onInput={e => setPassword(e.currentTarget.value)} autoFocus required />
        </label>
        {error && <p role="alert" class="text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{error}</p>}
        <Button type="submit" variant="primary" class="min-h-[48px] text-base" disabled={busy || !password}>
          {busy ? 'Verifica in corso…' : 'Entra'}
        </Button>
      </form>
      <div class="mt-6"><KeyGuide open={badKey} onReconfigure={onSetup} /></div>
    </Card>
  );
}

export function Setup({ config, hasExisting, onDone, onCancel }) {
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState('');

  const repoFull = `${config.owner}/${config.repo}`;
  const tokenUrl = `https://github.com/settings/personal-access-tokens/new?name=${encodeURIComponent(`Editor ${config.guideTitle || 'guida'}`.slice(0, 40))}&description=${encodeURIComponent('Usata dall\'editor in /admin/ per salvare i contenuti della guida')}&target_name=${encodeURIComponent(config.owner)}&expires_in=366&contents=write&actions=read`;

  async function submit(e) {
    e.preventDefault();
    const problems = [];
    const pw = passwordProblems(password);
    if (pw.length) problems.push(`La password deve avere ${pw.join(' e ')}`);
    if (password !== confirm) problems.push('Le due password non coincidono');
    if (!token.trim()) problems.push('Incolla la chiave GitHub');
    setErrors(problems);
    if (problems.length) return;

    try {
      setBusy('Verifico la chiave GitHub…');
      const gh = createGitHub({ token: token.trim(), owner: config.owner, repo: config.repo, branch: config.branch });
      const { canWrite } = await gh.checkAccess();
      if (!canWrite) throw new Error(`La chiave non può scrivere su ${repoFull}: nelle autorizzazioni scegli "Contents: Read and write".`);
      setBusy('Cifro la chiave con la password…');
      const blob = await encryptSecret(token.trim(), password, { repository: repoFull, createdAt: new Date().toISOString() });
      setBusy('Salvo il file di accesso su GitHub…');
      await gh.commit(
        [{ path: PATHS.accesso, text: JSON.stringify(blob, null, 2) + '\n' }],
        'Editor: aggiornato l\'accesso con password',
      );
      onDone(token.trim(), blob);
    } catch (err) {
      setErrors([err.message || String(err)]);
      setBusy('');
    }
  }

  return (
    <Card>
      <div class="flex items-center gap-3 mb-5">
        <Logo />
        <div>
          <h1 class="text-xl font-extrabold">Configura l'accesso</h1>
          <p class="text-sm text-stone-600">Da fare una sola volta{hasExisting ? ' (sostituisce la password attuale)' : ''}</p>
        </div>
      </div>

      <ol class="text-sm text-stone-700 leading-relaxed space-y-2 mb-5 list-decimal pl-5">
        <li>
          Su GitHub crea una chiave (<em>fine-grained token</em>):{' '}
          <a href={tokenUrl} target="_blank" rel="noopener noreferrer" class="font-bold text-orange-800 underline inline-flex items-center gap-1">apri la pagina di GitHub <Icon d={icons.external} size={13} /></a>
        </li>
        <li>In <strong>Repository access</strong> scegli <em>Only select repositories</em> → <strong>{config.repo}</strong>.</li>
        <li>In <strong>Permissions</strong>: <em>Contents</em> → <strong>Read and write</strong>; <em>Actions</em> → <strong>Read-only</strong> (per vedere lo stato della pubblicazione).</li>
        <li>Genera la chiave, copiala e incollala qui sotto; poi scegli la password dell'editor.</li>
      </ol>

      <form onSubmit={submit} class="flex flex-col gap-4">
        <Field label="Chiave GitHub" hint="Inizia con github_pat_… Non verrà mai salvata in chiaro.">
          <input type="password" autoComplete="off" class={`${inputCls} font-mono text-sm`} value={token} onInput={e => setToken(e.currentTarget.value)} />
        </Field>
        <Field label="Nuova password dell'editor" hint="Almeno 12 caratteri, con lettere e numeri o simboli. Una frase lunga è l'ideale.">
          <input type="password" autoComplete="new-password" class={inputCls} value={password} onInput={e => setPassword(e.currentTarget.value)} />
        </Field>
        <Field label="Ripeti la password">
          <input type="password" autoComplete="new-password" class={inputCls} value={confirm} onInput={e => setConfirm(e.currentTarget.value)} />
        </Field>
        <ErrorList errors={errors} title="Controlla questi punti" />
        <Button type="submit" variant="primary" class="min-h-[48px] text-base" disabled={!!busy}>{busy || 'Salva e entra'}</Button>
        {onCancel && <Button onClick={onCancel}>Annulla</Button>}
      </form>

      <p class="mt-5 text-xs text-stone-500 leading-relaxed">
        La chiave viene cifrata con la tua password e salvata nel sito come <code>admin/accesso.json</code>: senza password è inutilizzabile.
        Se pensi che la password sia stata scoperta, revoca la chiave su GitHub e ripeti questa configurazione.
      </p>
    </Card>
  );
}
