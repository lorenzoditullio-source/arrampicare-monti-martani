// Scheda «Segnalazioni»: quello che arriva dal modulo «Segnala un problema» della guida.
// Da qui si pubblica come avviso nella scheda, si corregge la scheda o si archivia.
import { useEffect, useState } from 'preact/hooks';
import { Button, Spinner, Icon, icons } from './ui.jsx';
import { parseReport, alertFromReport, setPrefill, captionFromReport, reportPhotoFileName, REPORT_LABEL, REPORT_BRANCH } from '../lib/reports.js';
import { preparePhoto } from '../lib/photos.js';
import { photoSrc } from '../lib/content.js';
import { localDay } from '../../lib/alerts.js';
import { RockObs } from './RockObs.jsx';

const when = iso => {
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
};

export function ReportsQueue({ gh, store, navigate, setToast, onCount }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(0);
  const [confirming, setConfirming] = useState(null);   // { number, photos: true/false }
  const [taking, setTaking] = useState('');             // «numero-indice» della foto che si sta copiando
  const [tab, setTab] = useState('problemi');           // «problemi» o «roccia» (Com'era la roccia?)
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
    setPrefill(r.route, { alert: alertFromReport(r, localDay()) }, r.number);
    navigate(`#/vie/${encodeURIComponent(r.route)}`);
  };
  const fix = r => navigate(`#/vie/${encodeURIComponent(r.route)}`);
  // «Nella galleria della scheda»: la foto si copia tra le foto della guida (nuova, da salvare)
  const takePhoto = async (r, i) => {
    setTaking(`${r.number}-${i}`);
    try {
      const blob = await gh.readBlobAt(r.photoPaths[i], REPORT_BRANCH);
      const file = new File([blob], reportPhotoFileName(r, i), { type: 'image/jpeg' });
      const name = await preparePhoto(file, store.photos);
      setPrefill(r.route, { gallery: [{ src: photoSrc(name), caption: captionFromReport(r) }] }, r.number);
      navigate(`#/vie/${encodeURIComponent(r.route)}`);
    } catch (e) {
      setToast(e.status === 404 ? 'Questa foto non c\'è più: forse è già stata cancellata.' : e.message || String(e));
    } finally { setTaking(''); }
  };

  const archive = async (r, withPhotos) => {
    setConfirming(null);
    setBusy(r.number);
    try {
      await gh.closeIssue(r.number, withPhotos ? 'Archiviata dall\'editor della guida. Foto cancellate.' : 'Archiviata dall\'editor della guida.');
      setItems(list => { const next = list.filter(x => x.number !== r.number); onCount?.(next.length); return next; });
    } catch (e) {
      setToast(e.status === 403 || e.status === 404
        ? 'La chiave GitHub dell\'editor non ha il permesso «Issues: lettura e scrittura». Aggiungilo alla chiave su GitHub.'
        : e.message || String(e));
      setBusy(0);
      return;
    }
    if (!withPhotos) { setToast('Segnalazione archiviata.'); setBusy(0); return; }
    try {
      await gh.deleteFilesOn(REPORT_BRANCH, r.photoPaths, `Cancellate le foto della segnalazione #${r.number}`);
      setToast('Segnalazione archiviata e foto cancellate.');
    } catch (e) {
      setToast(`Segnalazione archiviata, ma le foto non si sono cancellate: ${e.message || e}`);
    } finally { setBusy(0); }
  };

  return (
    <div class="max-w-4xl">
      <div class="flex flex-wrap items-end justify-between gap-3 mb-5">
        <div>
          <h1 class="text-2xl font-extrabold tracking-tight">Segnalazioni</h1>
          <p class="text-sm text-stone-600 mt-1">Quello che scrive chi arrampica dal pulsante «Segnala un problema» nelle schede. Niente va sul sito finché non lo pubblichi tu.</p>
        </div>
        {tab === 'problemi' && <Button onClick={() => { setItems(null); load(); }}>Aggiorna</Button>}
      </div>

      <div role="tablist" aria-label="Tipo di segnalazioni" class="flex gap-1.5 mb-5">
        {[['problemi', `Problemi${items ? ` (${items.length})` : ''}`], ['roccia', 'Roccia osservata']].map(([id, label]) => (
          <button type="button" role="tab" aria-selected={tab === id} data-reports-tab={id} onClick={() => setTab(id)}
            class={`rounded-full px-4 py-2 text-sm font-bold border ${tab === id ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-700 border-stone-300'}`}>{label}</button>
        ))}
      </div>
      {tab === 'roccia' && <RockObs gh={gh} store={store} setToast={setToast} />}
      {tab === 'problemi' && (<>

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
                        <div class="flex flex-col gap-1.5 w-32" data-report-photo={i}>
                          <a href={src} target="_blank" rel="noopener noreferrer"><img src={src} alt={`Foto ${i + 1} della segnalazione`} loading="lazy" class="w-32 h-32 object-cover rounded-xl border border-stone-200" /></a>
                          {route && r.photoOk && (
                            <button type="button" class="text-xs font-bold text-orange-800 underline text-left disabled:opacity-50" disabled={!!taking} onClick={() => takePhoto(r, i)}>
                              {taking === `${r.number}-${i}` ? 'Preparo la foto…' : 'Metti nella galleria della scheda'}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {r.photos.length > 0 && !r.photoOk && (
                    <p class="text-xs text-stone-600" data-no-photo-ok>📷 Chi le ha inviate <strong>non ha dato il permesso</strong> di usare le foto nella guida: servono solo a capire il problema.</p>
                  )}
                  <p class="text-xs text-stone-500">{r.name ? `Da ${r.name} · ` : ''}<a href={r.url} target="_blank" rel="noopener noreferrer" class="underline">Apri su GitHub <Icon d={icons.external} size={12} /></a></p>
                  <div class="flex flex-wrap gap-2">
                    {route && <Button variant="primary" onClick={() => publish(r)}>Pubblica come avviso</Button>}
                    {route && <Button onClick={() => fix(r)}>Correggi la scheda</Button>}
                    <Button variant="danger" disabled={busy === r.number} onClick={() => setConfirming({ number: r.number, photos: r.photoPaths.length > 0 })}>{busy === r.number ? 'Archivio…' : 'Archivia'}</Button>
                  </div>
                  {confirming?.number === r.number && (
                    <div class="rounded-xl border border-rose-200 bg-rose-50 p-3 flex flex-col gap-2.5 text-sm text-rose-950" data-archive-confirm>
                      <p><strong>Archiviare questa segnalazione?</strong> Sparisce dall'elenco e resta su GitHub, tra le issue chiuse.</p>
                      {r.photoPaths.length > 0 && (
                        <label class="flex items-start gap-2">
                          <input type="checkbox" class="mt-0.5 w-5 h-5 accent-rose-700" checked={confirming.photos} onChange={e => setConfirming({ ...confirming, photos: e.currentTarget.checked })} />
                          <span>Cancella anche {r.photoPaths.length === 1 ? 'la foto' : `le ${r.photoPaths.length} foto`} della segnalazione. <span class="text-rose-800">Le foto già messe in una scheda restano: sono una copia.</span></span>
                        </label>
                      )}
                      <div class="flex flex-wrap gap-2">
                        <Button variant="danger" onClick={() => archive(r, r.photoPaths.length > 0 && confirming.photos)}>Archivia</Button>
                        <Button onClick={() => setConfirming(null)}>Annulla</Button>
                      </div>
                    </div>
                  )}
                  {route && <p class="text-[11px] text-stone-500">«Pubblica come avviso» apre la scheda con un avviso già scritto: rileggilo, cambialo se serve e salva. Dopo, archivia la segnalazione.</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      </>)}
    </div>
  );
}
