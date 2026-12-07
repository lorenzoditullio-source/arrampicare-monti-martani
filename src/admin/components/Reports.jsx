// Scheda «Segnalazioni»: quello che arriva dal modulo «Segnala un problema» della guida.
// Da qui si pubblica come avviso nella scheda, si corregge la scheda o si archivia.
import { useEffect, useState } from 'preact/hooks';
import { Button, Spinner, Icon, icons } from './ui.jsx';
import { parseReport, alertFromReport, setPrefill, REPORT_LABEL } from '../lib/reports.js';
import { localDay } from '../../lib/alerts.js';

const when = iso => {
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
};

export function ReportsQueue({ gh, store, navigate, setToast, onCount }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(0);
  const configured = !!store.guida?.data?.reportsUrl;
  const repo = `${gh.owner}/${gh.repo}`;

  const load = async () => {
    setError('');
    try {
      const list = await gh.listIssues(REPORT_LABEL);
      const parsed = list.map(i => parseReport(i, repo)).filter(Boolean);
      setItems(parsed);
      onCount?.(parsed.length);
    } catch (e) {
      setError(e.message || String(e));
      setItems([]);
    }
  };
  useEffect(() => { load(); }, []);

  const routeOf = r => store.vie.find(v => v.id === r.route);

  const publish = r => {
    setPrefill(r.route, alertFromReport(r, localDay()), r.number);
    navigate(`#/vie/${encodeURIComponent(r.route)}`);
  };
  const fix = r => navigate(`#/vie/${encodeURIComponent(r.route)}`);
  const archive = async r => {
    if (!confirm('Archiviare questa segnalazione? Sparisce dall\'elenco (resta su GitHub, tra le issue chiuse).')) return;
    setBusy(r.number);
    try {
      await gh.closeIssue(r.number, 'Archiviata dall\'editor della guida.');
      setItems(list => { const next = list.filter(x => x.number !== r.number); onCount?.(next.length); return next; });
      setToast('Segnalazione archiviata.');
    } catch (e) {
      setToast(e.status === 403 || e.status === 404
        ? 'La chiave GitHub dell\'editor non ha il permesso «Issues: lettura e scrittura». Aggiungilo alla chiave su GitHub.'
        : e.message || String(e));
    } finally { setBusy(0); }
  };

  return (
    <div class="max-w-4xl">
      <div class="flex flex-wrap items-end justify-between gap-3 mb-5">
        <div>
          <h1 class="text-2xl font-extrabold tracking-tight">Segnalazioni</h1>
          <p class="text-sm text-stone-600 mt-1">Quello che scrive chi arrampica dal pulsante «Segnala un problema» nelle schede. Niente va sul sito finché non lo pubblichi tu.</p>
        </div>
        <Button onClick={() => { setItems(null); load(); }}>Aggiorna</Button>
      </div>

      {!configured && (
        <div class="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <strong>Il modulo non è ancora attivo sul sito.</strong> Serve il piccolo servizio gratuito su Cloudflare: le istruzioni passo passo sono nel file <code>worker/segnalazioni/LEGGIMI.md</code> del repository. Poi incolla il suo indirizzo in «Personalizza la guida» → «Indirizzo del servizio segnalazioni».
        </div>
      )}
      {error && <div role="alert" class="mb-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">{error}</div>}
      {items === null && <Spinner label="Carico le segnalazioni…" />}
      {items && items.length === 0 && !error && (
        <div class="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600">Nessuna segnalazione da guardare. 👍</div>
      )}

      <ul class="flex flex-col gap-3" data-reports>
        {(items || []).map(r => {
          const route = routeOf(r);
          const expanded = open === r.number;
          return (
            <li class="rounded-2xl border border-stone-200 bg-white p-4" data-report={r.number}>
              <button type="button" class="w-full text-left flex flex-wrap items-start justify-between gap-2" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : r.number)}>
                <span class="min-w-0">
                  <span class="block text-[11px] font-extrabold uppercase tracking-wider text-orange-700">{r.typeLabel}{r.where && ` · ${r.where}`}</span>
                  <span class="block font-extrabold text-stone-900">{route ? route.data.name : `${r.route} (scheda non trovata)`}</span>
                  <span class={`block text-sm text-stone-700 mt-1 ${expanded ? '' : 'line-clamp-2'}`}>{r.text}</span>
                </span>
                <span class="shrink-0 text-xs text-stone-500">{when(r.created)}{r.photos.length > 0 && ` · 📷 ${r.photos.length}`}</span>
              </button>
              {expanded && (
                <div class="mt-3 flex flex-col gap-3">
                  {r.photos.length > 0 && (
                    <div class="flex flex-wrap gap-2">
                      {r.photos.map((src, i) => (
                        <a href={src} target="_blank" rel="noopener noreferrer"><img src={src} alt={`Foto ${i + 1} della segnalazione`} loading="lazy" class="w-32 h-32 object-cover rounded-xl border border-stone-200" /></a>
                      ))}
                    </div>
                  )}
                  <p class="text-xs text-stone-500">{r.name ? `Da ${r.name} · ` : ''}<a href={r.url} target="_blank" rel="noopener noreferrer" class="underline">Apri su GitHub <Icon d={icons.external} size={12} /></a></p>
                  <div class="flex flex-wrap gap-2">
                    {route && <Button variant="primary" onClick={() => publish(r)}>Pubblica come avviso</Button>}
                    {route && <Button onClick={() => fix(r)}>Correggi la scheda</Button>}
                    <Button variant="danger" disabled={busy === r.number} onClick={() => archive(r)}>{busy === r.number ? 'Archivio…' : 'Archivia'}</Button>
                  </div>
                  {route && <p class="text-[11px] text-stone-500">«Pubblica come avviso» apre la scheda con un avviso già scritto: rileggilo, cambialo se serve e salva. Dopo, archivia la segnalazione.</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
