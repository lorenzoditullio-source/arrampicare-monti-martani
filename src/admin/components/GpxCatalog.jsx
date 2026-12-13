// Tracce GPX da ricalcare: la finestra del catalogo (tutte le tracce, salvate su GitHub nella
// cartella `tracce/`; quali mostrare su questa scheda) e la scelta «Cosa vuoi farne?» dopo aver
// caricato un file. L'archivio è in ../lib/tracce.js.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Button, Icon, icons, TextInput } from './ui.jsx';
import { distanceToTrack, formatDistance } from '../../lib/approach.js';

/** Entro questa distanza (metri) una traccia è «vicina a questa scheda» */
export const NEAR = 1000;
export const VIOLET = '#7c3aed';

function useEscape(onClose) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
}

const fmtDate = iso => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
};

/** «6,4 km · registrata il 12 ott» */
export function trackDetails(t) {
  const when = t.recordedAt ? `registrata il ${fmtDate(t.recordedAt)}` : t.addedAt ? `aggiunta il ${fmtDate(t.addedAt)}` : '';
  return [formatDistance(t.meters), when].filter(Boolean).join(' · ');
}

export const trackName = t => (t.name || '').trim() || 'Traccia GPX';

/** Disegnino della forma della traccia */
export function TrackShape({ points, size = 48 }) {
  if (!points?.length) return <span class="shrink-0 rounded-xl bg-violet-100" style={{ width: size, height: size }} aria-hidden="true" />;
  const step = Math.ceil(points.length / 80);
  const pts = points.filter((_, i) => i % step === 0 || i === points.length - 1);
  const k = Math.cos((pts[0][0] * Math.PI) / 180);
  const xs = pts.map(p => p[1] * k), ys = pts.map(p => -p[0]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const w = Math.max(...xs) - minX, h = Math.max(...ys) - minY, span = Math.max(w, h) || 1;
  const pad = 7, box = size - 2 * pad;
  const ox = pad + (box - (w / span) * box) / 2, oy = pad + (box - (h / span) * box) / 2;
  const line = xs.map((x, i) => `${(ox + ((x - minX) / span) * box).toFixed(1)},${(oy + ((ys[i] - minY) / span) * box).toFixed(1)}`).join(' ');
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" class="shrink-0 rounded-xl bg-violet-100">
      <polyline points={line} fill="none" stroke={VIOLET} stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />
    </svg>
  );
}

/**
 * Quanto passa vicino alla scheda: il riferimento più vicino tra attacco, parcheggio e
 * sentiero disegnato (in quest'ordine di importanza, a parità entro 20 m).
 * refs: [{ label: "dall'attacco", points: [[lat, lng], …] }, …] → { d, label } o null
 */
export function proximity(points, refs) {
  const all = refs.map(r => ({ label: r.label, d: Math.min(...r.points.map(p => distanceToTrack(points, p))) }));
  if (!all.length) return null;
  const min = Math.min(...all.map(x => x.d));
  return all.find(x => x.d <= min + 20);
}

/** «passa dall'attacco», «passa a 300 m dal parcheggio», «a 4,1 km da qui» */
export function proximityText(n) {
  if (n.d > NEAR) return `a ${formatDistance(n.d)} da qui`;
  return n.d < 15 ? `passa ${n.label}` : `passa a ${formatDistance(n.d)} ${n.label}`;
}

const sheet = 'fixed inset-0 z-[1200] bg-stone-950/70 flex items-end sm:items-center justify-center sm:p-6';
const panel = 'bg-white w-full sm:max-w-lg max-h-[88vh] rounded-t-3xl sm:rounded-3xl shadow-xl flex flex-col';

/** Catalogo: aggiungi più file insieme, scegli quali mostrare, rinomina, togli */
export function GpxCatalog({ tracce, refs, onClose }) {
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false); // testo del salvataggio in corso
  const [draft, setDraft] = useState('');
  const [msg, setMsg] = useState(null);
  const fileRef = useRef(null);
  useEscape(onClose);

  const rows = useMemo(
    () => (tracce.tracks || []).map(t => ({ t, near: refs.length ? proximity(t.points, refs) : null })),
    [tracce.tracks, refs],
  );
  const isNear = r => r.near && r.near.d <= NEAR;
  const byDistance = (a, b) => (a.near?.d ?? Infinity) - (b.near?.d ?? Infinity);
  const near = rows.filter(isNear).sort(byDistance);
  const other = rows.filter(r => !isNear(r)).sort(byDistance);

  /** Un salvataggio su GitHub alla volta, con l'errore mostrato in cima */
  async function saving(label, fn) {
    setBusy(label);
    try {
      return await fn();
    } catch (e) {
      setMsg({ added: [], duplicates: [], errors: [`Non salvato su GitHub: ${e.message || e}`] });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function addFiles(files) {
    if (!files.length) return;
    const res = await saving('Salvo su GitHub…', () => tracce.add(files));
    if (!res) return;
    // Le nuove tracce vicine a questa scheda (o l'unica caricata) si vedono subito sulla mappa
    res.added.forEach(t => {
      const p = refs.length ? proximity(t.points, refs) : null;
      if (res.added.length === 1 || (p && p.d <= NEAR)) tracce.show(t.id, true);
    });
    setMsg(res);
  }

  const shownCount = tracce.shownIds.length;
  const row = ({ t, near: n }) => {
    const on = tracce.shownIds.includes(t.id);
    const expanded = open === t.id;
    const name = trackName(t);
    return (
      <li key={t.id} data-traccia={name} class={`rounded-2xl border p-2 flex flex-col gap-2 ${on ? 'border-violet-300 bg-violet-50' : 'border-stone-200 bg-white'}`}>
        <div class="flex items-center gap-2.5">
          <TrackShape points={t.points} />
          <div class="flex-1 min-w-0">
            <div class={`font-extrabold text-sm truncate ${on ? 'text-violet-950' : ''}`}>{name}</div>
            <div class="text-xs text-stone-600">{trackDetails(t)}</div>
            {n && <div class={`text-xs ${n.d <= NEAR ? 'font-bold text-emerald-700' : 'text-stone-600'}`}>{proximityText(n)}</div>}
          </div>
          <label class={`shrink-0 w-14 flex flex-col items-center gap-0.5 text-xs font-bold cursor-pointer ${on ? 'text-violet-900' : 'text-stone-700'}`}>
            <input type="checkbox" checked={on} aria-label={`Mostra «${name}» sulla mappa`} onChange={e => tracce.show(t.id, e.currentTarget.checked)} class="w-[22px] h-[22px] m-0 accent-violet-700" />
            Mostra
          </label>
          <button type="button" aria-expanded={expanded} aria-label={`Nome e altro: ${name}`} onClick={() => { setOpen(expanded ? null : t.id); setDraft(t.name || ''); }}
            class={`shrink-0 w-9 h-11 rounded-xl flex items-center justify-center ${expanded ? 'bg-stone-200 text-stone-900' : 'text-stone-600 hover:bg-stone-100'}`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
          </button>
        </div>
        {expanded && (
          <div class="flex flex-col gap-2 px-1 pb-1">
            <form class="flex flex-col gap-1" onSubmit={async e => {
              e.preventDefault();
              await saving('Salvo il nome…', () => tracce.rename(t.id, draft));
            }}>
              <label class="flex flex-col gap-1 text-xs font-bold text-stone-700">
                Nome
                <TextInput value={draft} maxLength={80} onInput={setDraft} />
              </label>
              {draft.trim() && draft.trim() !== t.name && (
                <Button type="submit" variant="primary" disabled={!!busy}>Salva il nome</Button>
              )}
            </form>
            <div class="flex gap-2">
              <Button variant="danger" class="flex-1" disabled={!!busy} onClick={async () => {
                if (!confirm(`Togliere «${name}» dal catalogo? Il file si cancella anche da GitHub (resta nella cronologia del repository). Il file GPX che hai sul dispositivo non cambia.`)) return;
                await saving('Tolgo la traccia…', () => tracce.remove(t.id));
                setOpen(null);
              }}><Icon d={icons.trash} size={15} />Togli dal catalogo</Button>
              <Button onClick={() => setOpen(null)}>Chiudi</Button>
            </div>
          </div>
        )}
      </li>
    );
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="tracce-title" data-tracce-dialog class={sheet} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div class={panel}>
        <div class="px-4 pt-4 pb-3 flex flex-col gap-2 border-b border-stone-100">
          <div class="flex items-center gap-2">
            <h2 id="tracce-title" class="flex-1 text-xl font-extrabold tracking-tight">Tracce GPX</h2>
            <button type="button" onClick={() => fileRef.current?.click()} disabled={busy}
              class="inline-flex items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 hover:bg-violet-100 text-violet-900 font-bold text-sm px-3 min-h-[40px] disabled:opacity-50">
              <Icon d={icons.plus} size={16} stroke={2.6} />{busy || 'Aggiungi GPX'}
            </button>
            <input ref={fileRef} type="file" multiple accept=".gpx,application/gpx+xml,application/xml,text/xml" class="sr-only" data-tracce-input
              onChange={e => { const files = [...(e.currentTarget.files || [])]; e.currentTarget.value = ''; addFiles(files); }} />
          </div>
          <p class="text-[13px] leading-snug text-stone-600" data-tracce-info>Si salvano su GitHub nella cartella «tracce», fuori dalla guida, con il percorso, il nome e il giorno, <strong>senza gli orari</strong>. Valgono per tutte le schede e da ogni dispositivo; se il repository è pubblico, chiunque può vederle. Puoi aggiungere più file insieme.</p>
          {tracce.loadErrors.length > 0 && (
            <p role="status" class="text-xs text-rose-800 bg-rose-50 rounded-lg px-2 py-1.5">Non riesco a leggere da GitHub: {tracce.loadErrors.join('; ')}</p>
          )}
          {msg && (
            <div role="status" data-tracce-msg class="text-xs text-stone-700 bg-stone-50 rounded-lg px-2 py-1.5 flex flex-col gap-0.5">
              {msg.added.length > 0 && <span>{msg.added.length === 1 ? `Aggiunta «${trackName(msg.added[0])}».` : `${msg.added.length} tracce aggiunte.`}</span>}
              {msg.duplicates.length > 0 && <span>{msg.duplicates.length === 1 ? `«${trackName(msg.duplicates[0])}» era già nel catalogo.` : `${msg.duplicates.length} tracce erano già nel catalogo.`}</span>}
              {msg.errors.map(e => <span class="text-rose-800">{e}</span>)}
            </div>
          )}
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto px-4 py-3 flex flex-col gap-2">
          {tracce.tracks === null && <p class="text-sm text-stone-600">Leggo il catalogo…</p>}
          {tracce.tracks?.length === 0 && (
            <p class="text-sm text-stone-600">Il catalogo è vuoto. Aggiungi i file GPX delle tue uscite (es. registrate con Mapy.cz): poi scegli quali vedere in viola sulla mappa e ricalcane il tratto che serve.</p>
          )}
          {near.length > 0 && refs.length > 0 && <h3 class="text-xs font-extrabold uppercase tracking-wider text-stone-600 mt-1">Vicine a questa scheda</h3>}
          {near.length > 0 && <ul class="flex flex-col gap-2">{near.map(row)}</ul>}
          {other.length > 0 && near.length > 0 && <h3 class="text-xs font-extrabold uppercase tracking-wider text-stone-600 mt-2">Altre tracce</h3>}
          {other.length > 0 && <ul class="flex flex-col gap-2">{other.map(row)}</ul>}
        </div>
        <div class="px-4 pt-3 pb-4 border-t border-stone-200 flex items-center gap-3">
          <p class="flex-1 text-[13px] text-stone-700" data-tracce-shown>
            {shownCount === 0 ? 'Nessuna traccia mostrata su questa mappa' : <><strong>{shownCount === 1 ? '1 traccia' : `${shownCount} tracce`}</strong> mostrat{shownCount === 1 ? 'a' : 'e'} su questa mappa</>}
          </p>
          <Button variant="primary" class="px-7" onClick={onClose}>Fatto</Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Dopo aver scelto un file GPX: ricalcarlo sulla mappa (entra nel catalogo e si vede in viola)
 * oppure usarlo tutto come sentiero (o come discesa, con lo strumento «discesa»).
 */
export function GpxChoice({ track, descent, onChoose, onClose }) {
  const [mode, setMode] = useState('ricalca');
  const [busy, setBusy] = useState(false);
  useEscape(busy ? () => {} : onClose);
  const option = (value, title, text, badge) => {
    const on = mode === value;
    return (
      <label class={`flex gap-3 rounded-2xl p-3 cursor-pointer ${on ? 'border-2 border-violet-700 bg-violet-50' : 'border border-stone-300'}`}>
        <input type="radio" name="gpx-uso" value={value} checked={on} onChange={() => setMode(value)} class="w-5 h-5 mt-0.5 shrink-0 accent-violet-700" />
        <span class="flex flex-col gap-1">
          <span class={`flex items-center gap-2 font-extrabold text-[15px] ${on ? 'text-violet-950' : ''}`}>{title}{badge && <span class="text-[11px] font-extrabold text-white bg-violet-700 rounded-full px-2 py-0.5">{badge}</span>}</span>
          <span class={`text-[13px] leading-snug ${on ? 'text-violet-950' : 'text-stone-700'}`}>{text}</span>
        </span>
      </label>
    );
  };
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="gpx-choice-title" data-gpx-choice class={sheet} onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div class={`${panel} p-4 gap-3.5 overflow-y-auto`}>
        <div class="flex items-center gap-3 bg-stone-100 rounded-xl px-3 py-2.5">
          <TrackShape points={track.points} size={40} />
          <div class="min-w-0">
            <div class="font-bold text-sm truncate">{trackName(track)}</div>
            <div class="text-xs text-stone-600">{trackDetails(track)}</div>
          </div>
        </div>
        <h2 id="gpx-choice-title" class="text-xl font-extrabold tracking-tight">Cosa vuoi farne?</h2>
        {option('ricalca', 'Ricalcarla sulla mappa', 'Entra nel catalogo delle tracce e compare in viola, solo qui nell\'editor. Con due tocchi prendi il tratto che ti serve; se disegni a mano, i punti si agganciano alla linea viola.', 'Nuovo')}
        {option('tutta', descent ? 'Usarla tutta come discesa' : 'Usarla tutta come sentiero',
          descent
            ? 'Come adesso: tutta la traccia, semplificata, diventa il sentiero di discesa. Resta anche nel catalogo, per le altre schede.'
            : 'Come adesso: tutta la traccia, semplificata, diventa il sentiero di accesso. Va bene se hai registrato solo l\'avvicinamento. Resta anche nel catalogo, per le altre schede.')}
        <div class="flex gap-2">
          <Button variant="primary" class="flex-1 min-h-[48px] text-[15px]" disabled={busy} onClick={() => { setBusy(true); onChoose(mode); }}>{busy ? 'Salvo nel catalogo…' : 'Continua'}</Button>
          <Button class="min-h-[48px] text-[15px]" disabled={busy} onClick={onClose}>Annulla</Button>
        </div>
      </div>
    </div>
  );
}
