// Editor della guida: accesso, navigazione, salvataggio e stato della pubblicazione.
import { useEffect, useRef, useState, useCallback } from 'preact/hooks';
import { createGitHub } from './lib/github.js';
import { loadAll } from './lib/content.js';
import { setBuiltPhotos, clearPending } from './lib/photos.js';
import { Login, Setup } from './components/Access.jsx';
import { Icon, icons, Spinner, Button } from './components/ui.jsx';
import { RoutesList } from './components/RoutesList.jsx';
import { RouteEditor } from './components/RouteEditor.jsx';
import { SketchEditor } from './components/SketchEditor.jsx';
import { ApproachEditor } from './components/ApproachEditor.jsx';
import { MapEditor } from './components/MapEditor.jsx';
import { ChaptersList, ChapterEditor } from './components/Chapters.jsx';
import { SectorsEditor } from './components/Sectors.jsx';
import { GuideEditor } from './components/Guide.jsx';
import { PhotoLibrary } from './components/PhotoLibrary.jsx';
import { ReportsQueue } from './components/Reports.jsx';
import { pruneDrafts } from './lib/drafts.js';
import { localAccessCopy, newerAccess, shasAfterCommit } from './lib/session.js';
import { storeKey } from '../lib/store.js';

const SESSION_KEY = storeKey('admin_token');
const LOCAL_ACCESS_KEY = storeKey('admin_access');

const ss = {
  get: k => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* non disponibile */ } },
  del: k => { try { sessionStorage.removeItem(k); } catch { /* non disponibile */ } },
};
const ls = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* non disponibile */ } },
};

const photoNamesOf = shas => [...shas.keys()].filter(p => p.startsWith('src/assets/foto/') && /\.(jpe?g|png|webp)$/i.test(p)).map(p => p.split('/').pop()).sort();

function parseHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  return parts.length ? parts : ['vie'];
}

const NAV = [
  { key: 'vie', label: 'Vie e falesie', icon: icons.route },
  { key: 'mappa', label: 'Punti della mappa', icon: icons.pin },
  { key: 'capitoli', label: 'Capitoli', icon: icons.book },
  { key: 'settori', label: 'Settori', icon: icons.grid },
  { key: 'foto', label: 'Foto', icon: icons.photo },
  { key: 'segnalazioni', label: 'Segnalazioni', icon: icons.inbox },
  { key: 'guida', label: 'Personalizza la guida', icon: icons.gear },
];

export default function App({ config }) {
  const [phase, setPhase] = useState('checking'); // checking | login | setup | loading | ready | error
  const [access, setAccess] = useState(null);
  const [gh, setGh] = useState(null);
  const [store, setStore] = useState(null);
  const [progress, setProgress] = useState('');
  const [fatal, setFatal] = useState('');
  const [route, setRoute] = useState(parseHash());
  const [publish, setPublish] = useState(null); // { sha, state, url, message }
  const [toast, setToast] = useState('');
  const [reportCount, setReportCount] = useState(undefined);
  const dirty = useRef(false);
  const lastHash = useRef(location.hash);
  // Copia sempre aggiornata dell'accesso: startSession può essere chiamata dal primo
  // caricamento, quando lo stato «access» non è ancora arrivato
  const accessRef = useRef(null);
  const updateAccess = blob => { accessRef.current = blob; setAccess(blob); };

  useEffect(() => { setBuiltPhotos(config.photos); }, []);
  // Bozze lasciate a metà da più di 30 giorni: si tolgono dal dispositivo
  useEffect(() => { pruneDrafts(30); }, []);

  // --- Accesso ---------------------------------------------------------------
  const startSession = useCallback(async token => {
    const client = createGitHub({ token, owner: config.owner, repo: config.repo, branch: config.branch });
    setGh(client);
    ss.set(SESSION_KEY, token);
    setPhase('loading');
    try {
      const data = await loadAll(client, (n, tot) => setProgress(`Carico i contenuti… ${n}/${tot}`));
      setStore(data);
      setPhase('ready');
    } catch (e) {
      if (e.status === 401) { ss.del(SESSION_KEY); setPhase(accessRef.current ? 'login' : 'setup'); return; }
      setFatal(e.message || String(e));
      setPhase('error');
    }
  }, []);

  useEffect(() => {
    (async () => {
      let published = null;
      try {
        const r = await fetch(config.accessUrl, { cache: 'no-store' });
        if (r.ok) published = await r.json();
      } catch { /* file non ancora pubblicato */ }
      let local = null;
      try { local = JSON.parse(ls.get(LOCAL_ACCESS_KEY) || 'null'); } catch { local = null; }
      const blob = newerAccess(published, local, `${config.owner}/${config.repo}`);
      updateAccess(blob);
      const saved = ss.get(SESSION_KEY);
      if (saved) return startSession(saved);
      setPhase(blob ? 'login' : 'setup');
    })();
  }, []);

  const logout = () => {
    if (dirty.current && !confirm('Ci sono modifiche non salvate. Uscire comunque?')) return;
    ss.del(SESSION_KEY);
    dirty.current = false;
    setGh(null);
    setStore(null);
    setPhase(access ? 'login' : 'setup');
  };

  // --- Navigazione con protezione delle modifiche non salvate ------------------
  useEffect(() => {
    const onHash = () => {
      if (dirty.current && !confirm('Ci sono modifiche non salvate. Vuoi lasciarle?')) {
        history.replaceState(null, '', lastHash.current || '#/');
        return;
      }
      dirty.current = false;
      lastHash.current = location.hash;
      setRoute(parseHash());
      window.scrollTo(0, 0);
    };
    const onUnload = e => { if (dirty.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('beforeunload', onUnload);
    return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener('beforeunload', onUnload); };
  }, []);

  const navigate = (hash, { force = false } = {}) => {
    if (force) dirty.current = false;
    location.hash = hash;
  };
  const setDirty = v => { dirty.current = v; };

  // --- Salvataggio --------------------------------------------------------------
  /**
   * changes: [{ path, text | base64 | delete }]
   * apply: (store) => nuovo store (aggiornamento locale dopo il commit)
   */
  const save = useCallback(async ({ changes, message, apply, photoNames = [] }) => {
    const expected = new Map();
    for (const c of changes) {
      if (c.path.startsWith('src/assets/foto/')) continue;
      expected.set(c.path, store.shas.get(c.path) || null);
    }
    const written = new Map();
    const sha = await gh.commit(changes, message, expected, written);
    clearPending(photoNames);
    dirty.current = false;
    // Il salvataggio è già su GitHub: da qui in poi un errore di rete non deve farlo
    // sembrare fallito. Se l'elenco aggiornato dei file non arriva, si aggiorna a mano.
    let tree = null;
    try { tree = await gh.tree(); } catch { tree = null; }
    setStore(prev => {
      const next = apply ? apply(prev) : prev;
      if (tree) {
        return {
          ...next,
          shas: tree.files,
          photos: photoNamesOf(tree.files),
        };
      }
      const shas = shasAfterCommit(next.shas, written);
      return { ...next, shas, photos: photoNamesOf(shas) };
    });
    setPublish({ sha, state: 'queued', message, startedAt: Date.now() });
    setToast('Salvato su GitHub ✓ La guida si aggiornerà tra pochi minuti: l\'indicatore in alto mostra quando è online.');
    return sha;
  }, [gh, store]);

  // Stato della pubblicazione (GitHub Actions)
  useEffect(() => {
    if (!publish || !gh || ['success', 'failure', 'unknown'].includes(publish.state)) return;
    let stop = false;
    const tick = async () => {
      if (stop) return;
      try {
        const s = await gh.publishStatus(publish.sha);
        if (stop) return;
        setPublish(p => (p && p.sha === publish.sha ? { ...p, ...s } : p));
        if (s.state === 'success' || s.state === 'failure') return;
      } catch (e) {
        setPublish(p => (p && p.sha === publish.sha ? { ...p, state: 'unknown' } : p));
        return;
      }
      if (Date.now() - publish.startedAt > 12 * 60 * 1000) {
        setPublish(p => ({ ...p, state: 'unknown' }));
        return;
      }
      setTimeout(tick, 8000);
    };
    const t = setTimeout(tick, 4000);
    return () => { stop = true; clearTimeout(t); };
  }, [publish && publish.sha, gh]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  // --- Schermate -----------------------------------------------------------------
  if (phase === 'checking') return <div class="p-8"><Spinner label="Avvio dell'editor…" /></div>;
  if (phase === 'login') return <Login config={config} access={access} onToken={startSession} onSetup={() => setPhase('setup')} />;
  if (phase === 'setup') {
    return (
      <Setup
        config={config}
        hasExisting={!!access}
        onCancel={access ? () => setPhase('login') : null}
        onDone={(token, blob) => { const copy = localAccessCopy(blob, accessRef.current); ls.set(LOCAL_ACCESS_KEY, JSON.stringify(copy)); updateAccess(copy); startSession(token); }}
      />
    );
  }
  if (phase === 'loading') return <div class="p-8"><Spinner label={progress || 'Carico i contenuti…'} /></div>;
  if (phase === 'error') {
    return (
      <div class="p-8 max-w-lg">
        <h1 class="text-lg font-extrabold mb-2">Impossibile caricare i contenuti</h1>
        <p class="text-sm text-stone-700 mb-4">{fatal}</p>
        <div class="flex gap-2"><Button variant="primary" onClick={() => location.reload()}>Riprova</Button><Button onClick={logout}>Esci</Button></div>
      </div>
    );
  }

  const ctx = { gh, store, setStore, save, navigate, setDirty, config, setToast };
  const keyExpiry = tokenExpiryInfo(gh, access);
  const [section, id, sub] = route;
  let view;
  if (section === 'vie' && !id) view = <RoutesList {...ctx} />;
  else if (section === 'vie' && sub === 'schizzo') view = <SketchEditor key={`s-${id}`} {...ctx} id={id} />;
  else if (section === 'vie' && sub === 'avvicinamento') view = <ApproachEditor key={`a-${id}`} {...ctx} id={id} />;
  else if (section === 'vie') view = <RouteEditor key={`r-${id}`} {...ctx} id={id} />;
  else if (section === 'mappa') view = <MapEditor {...ctx} />;
  else if (section === 'capitoli' && !id) view = <ChaptersList {...ctx} />;
  else if (section === 'capitoli') view = <ChapterEditor key={`c-${id}`} {...ctx} id={id} />;
  else if (section === 'settori') view = <SectorsEditor {...ctx} />;
  // «Personalizza la guida» comprende anche le impostazioni di accesso (#/impostazioni ci porta lì)
  else if (section === 'guida' || section === 'impostazioni') view = <GuideEditor {...ctx} focus={section === 'impostazioni' ? 'p-accesso' : null} access={access} keyExpiry={keyExpiry} onAccessChange={updateAccess} onReconfigure={() => setPhase('setup')} onLogout={logout} />;
  else if (section === 'foto') view = <PhotoLibrary {...ctx} />;
  else if (section === 'segnalazioni') view = <ReportsQueue {...ctx} onCount={setReportCount} />;
  else view = <RoutesList {...ctx} />;

  return (
    <div class="min-h-screen flex flex-col">
      <header class="bg-stone-900 text-white sticky top-0 z-[1000]" style="padding-top: env(safe-area-inset-top)">
        <div class="px-4 sm:px-6 min-h-[56px] flex flex-wrap items-center justify-between gap-3">
          <a href="#/vie" class="flex items-center gap-2.5 text-white no-underline">
            <svg width="30" height="30" viewBox="0 0 512 512" aria-hidden="true"><rect width="512" height="512" rx="112" fill="#292524" /><polygon points="80,404 206,190 246,234 300,124 432,404" fill="#EA580C" /><polygon points="300,124 432,404 336,404 292,246" fill="#C2410C" /><circle cx="300" cy="134" r="14" fill="#fff" /></svg>
            <span>
              <span class="block text-sm font-extrabold leading-none">Editor · {store?.guida?.data?.shortTitle || 'Guida'}</span>
              <span class="block text-[11px] text-stone-400 mt-1">Guida di arrampicata</span>
            </span>
          </a>
          <div class="flex items-center gap-2 flex-wrap">
            <PublishBadge publish={publish} />
            <a href={`${config.siteUrl}?v=${publish ? publish.sha.slice(0, 7) : Date.now()}`} target="_blank" rel="noopener noreferrer" class="text-xs font-bold text-orange-300 hover:text-orange-200 px-2 py-2 no-underline">Apri il sito ↗</a>
          </div>
        </div>
        <nav aria-label="Sezioni dell'editor" class="lg:hidden flex gap-1 overflow-x-auto px-3 pb-2 no-scrollbar">
          {NAV.map(n => {
            const on = section === n.key || (n.key === 'guida' && section === 'impostazioni');
            return <a href={`#/${n.key}`} aria-current={on ? 'page' : undefined} class={`shrink-0 px-3 py-2 rounded-xl text-xs font-bold no-underline ${on ? 'bg-stone-700 text-orange-300' : 'text-stone-300'}`}>{n.label}</a>;
          })}
        </nav>
      </header>

      <div class="flex-1 flex">
        <nav aria-label="Sezioni dell'editor" class="hidden lg:flex w-60 shrink-0 flex-col gap-1 bg-white border-r border-stone-200 p-3">
          <div class="text-[11px] font-bold tracking-wider uppercase text-stone-500 px-2.5 py-2">Contenuti</div>
          {NAV.map(n => {
            const count = { vie: store.vie.length, mappa: store.punti.length, capitoli: store.capitoli.length, settori: store.settori.length, foto: store.photos.length, segnalazioni: reportCount }[n.key];
            const on = section === n.key || (n.key === 'guida' && section === 'impostazioni');
            return (
              <a href={`#/${n.key}`} aria-current={on ? 'page' : undefined} class={`flex items-center gap-2.5 px-2.5 py-2.5 rounded-xl text-sm no-underline ${on ? 'bg-orange-50 text-orange-900 font-bold' : 'text-stone-700 font-semibold hover:bg-stone-100'}`}>
                <Icon d={n.icon} />
                <span class="flex-1">{n.label}</span>
                {count !== undefined && <span class="text-xs text-stone-500">{count}</span>}
              </a>
            );
          })}
          <div class="mt-auto p-3 rounded-2xl bg-stone-100 text-xs leading-relaxed text-stone-600">
            <div class="font-bold text-stone-900 mb-1">Pubblicazione sicura</div>
            Ogni salvataggio viene controllato: se un dato è sbagliato il sito resta alla versione precedente.
          </div>
        </nav>
        <main class="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 pb-24">
          {keyExpiry && keyExpiry.days <= 30 && (
            <div role="alert" class={`mb-5 rounded-2xl border p-4 text-sm flex flex-wrap items-center justify-between gap-3 ${keyExpiry.days <= 0 ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-amber-50 border-amber-200 text-amber-950'}`}>
              <span>
                {keyExpiry.days <= 0
                  ? <><strong>La chiave GitHub è scaduta</strong>: l'editor non può più salvare.</>
                  : <><strong>La chiave GitHub scade {keyExpiry.estimated ? 'circa ' : ''}il {keyExpiry.date.toLocaleDateString('it-IT')}</strong> (tra {keyExpiry.days} giorni).</>}
                {' '}Creane una nuova e configurala da «Personalizza la guida» → Accesso e sicurezza.
              </span>
              <a href="#/impostazioni" class="font-bold underline">Vai ad Accesso e sicurezza</a>
            </div>
          )}
          {view}
        </main>
      </div>

      {toast && (
        <div role="status" class="fixed bottom-5 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-sm z-[1100] bg-stone-900 text-white text-sm px-4 py-3 rounded-xl shadow-lg border border-stone-700">{toast}</div>
      )}
    </div>
  );
}

/** Scadenza della chiave: dichiarata da GitHub o stimata (1 anno dalla configurazione). */
export function tokenExpiryInfo(gh, access) {
  let date = gh && gh.tokenExpiration;
  let estimated = false;
  if (!date && access && access.createdAt) {
    date = new Date(new Date(access.createdAt).getTime() + 365 * 24 * 3600 * 1000);
    estimated = true;
  }
  if (!date || isNaN(date)) return null;
  return { date, estimated, days: Math.ceil((date - Date.now()) / (24 * 3600 * 1000)) };
}

function PublishBadge({ publish }) {
  const map = {
    queued: ['bg-amber-400', 'text-amber-200', 'In pubblicazione…'],
    running: ['bg-amber-400', 'text-amber-200', 'In pubblicazione…'],
    success: ['bg-emerald-400', 'text-emerald-300', 'Sito aggiornato'],
    failure: ['bg-rose-500', 'text-rose-300', 'Pubblicazione fallita'],
    unknown: ['bg-stone-400', 'text-stone-300', 'Salvato'],
  };
  if (!publish) return null;
  const [dot, fg, label] = map[publish.state] || map.unknown;
  const content = (
    <span class={`inline-flex items-center gap-1.5 text-xs font-semibold ${fg} bg-stone-800 border border-stone-700 rounded-full px-3 py-1.5`}>
      <span class={`w-2 h-2 rounded-full ${dot} ${['queued', 'running'].includes(publish.state) ? 'animate-pulse' : ''}`} />{label}
    </span>
  );
  return publish.url
    ? <a href={publish.url} target="_blank" rel="noopener noreferrer" class="no-underline" title={publish.state === 'failure' ? 'Apri i dettagli dell\'errore su GitHub' : 'Dettagli su GitHub'}>{content}</a>
    : content;
}
