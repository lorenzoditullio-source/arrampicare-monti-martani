// Riquadro «Sole e montagne intorno» nella scheda: scarica le quote TINITALY (INGV, celle di
// 10 m, solo Italia) e calcola l'orizzonte della parete, così le ore di sole tengono conto
// delle montagne. Nelle vie lunghe calcola anche l'uscita, più in alto del dislivello dato.
// Il calcolo è in src/lib/horizon.js; qui ci sono il pulsante, l'anteprima e la correzione.
import { useState } from 'preact/hooks';
import { Button, Field, NumberInput } from './ui.jsx';
import { fetchHorizon, horizonOf, highestAhead, metres, DEM_CREDIT } from '../../lib/horizon.js';
import { exposureAzimuth, sunOnWall } from '../../lib/sun.js';

const DAYS = [['21 dicembre', 11, 21], ['21 marzo', 2, 21], ['21 giugno', 5, 21]];
const hm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const hours = info => (info.intervals.length ? info.intervals.map(([s, e]) => `${hm(s)}–${hm(e)}`).join(', ') : 'mai');

export function HorizonField({ draft, set }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { lat, lng } = draft.gps || {};
  const hasGps = typeof lat === 'number' && typeof lng === 'number';
  const multi = draft.type === 'multipitch';
  const h = draft.horizon || null;
  const az = exposureAzimuth(draft.exposure || '');
  const guess = multi ? (metres(draft.wallHeight) ?? metres(draft.length)) : null;
  // dislivello fra attacco e uscita: quello del calcolo già fatto, altrimenti dalla scheda
  const [riseIn, setRiseIn] = useState(h?.rise ?? guess ?? undefined);
  const rise = multi && riseIn > 0 ? riseIn : 0;
  const moved = h && (h.lat !== lat || h.lng !== lng);
  const hz = horizonOf(h);

  const compute = async () => {
    setBusy(true); setError('');
    try {
      const res = await fetchHorizon({ lat, lng, rise });
      set({ horizon: { ...res, lat, lng, ...(h?.scale ? { scale: h.scale } : {}) } });
    } catch (e) { setError(e.message || 'Calcolo non riuscito.'); }
    setBusy(false);
  };

  const year = new Date().getFullYear();
  const rows = hz && az !== null ? DAYS.map(([name, mo, d]) => {
    const day = new Date(year, mo, d);
    const win = horizon => hours(sunOnWall({ lat, lng, azimuth: az, day, horizon }));
    return { name, flat: win(null), base: win(hz.base), top: hz.top ? win(hz.top) : null };
  }) : null;
  const peak = hz ? highestAhead(hz.base, az) : null;

  return (
    <div data-horizon class="sm:col-span-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0 flex-1">
          <h3 class="text-sm font-extrabold text-stone-900">Sole e montagne intorno</h3>
          <p class="text-[13px] text-stone-600 mt-1 leading-relaxed">Senza questo calcolo le ore di sole contano solo l'esposizione. Con il calcolo la guida sa quando il sole spunta da dietro le montagne{multi ? ', all\'attacco e in uscita' : ''}. Usa le quote {DEM_CREDIT}: funziona solo in Italia e non vede gli alberi.</p>
        </div>
        <div class="flex flex-wrap items-end gap-2">
          {multi && (
            <Field label="Dislivello (m)" class="w-28">
              <NumberInput value={riseIn} onChange={v => setRiseIn(v)} data-horizon-rise />
            </Field>
          )}
          <Button variant="blue" onClick={compute} disabled={!hasGps || busy} data-horizon-compute>{busy ? 'Scarico le quote…' : h ? 'Ricalcola' : 'Calcola l\'orizzonte'}</Button>
          {h && <Button onClick={() => { set({ horizon: undefined }); setError(''); }} data-horizon-clear>Togli</Button>}
        </div>
      </div>
      {!hasGps && <p class="text-[13px] text-stone-600 mt-2">Prima metti le coordinate del punto (latitudine e longitudine).</p>}
      {error && <p role="alert" class="text-[13px] font-bold text-rose-700 mt-2">{error}</p>}
      {moved && <p role="status" data-horizon-moved class="text-[13px] font-bold text-amber-800 mt-2">Le coordinate sono cambiate dopo il calcolo: premi «Ricalcola».</p>}
      {h && multi && !moved && Math.round(rise) !== (h.rise ?? 0) && rise > 0 && <p role="status" class="text-[13px] font-bold text-amber-800 mt-2">Il dislivello è cambiato: premi «Ricalcola».</p>}
      {hz && (
        <div class="mt-3" data-horizon-result>
          <p class="text-[13px] text-stone-800">
            <strong>Calcolato.</strong>{Number.isFinite(h.quota) && ` Quota del punto nel modello: ${h.quota} m.`}{' '}
            {az === null ? 'Scrivi l\'esposizione per vedere le ore di sole.' : peak ? `Davanti alla parete le montagne arrivano a ${Math.round(peak.deg)}° verso ${peak.dir}.` : 'Davanti alla parete l\'orizzonte è libero.'}
            {multi && !hz.top && ' In uscita è uguale all\'attacco.'}
          </p>
          {rows && (
            <table class="mt-2 w-full text-[13px] border-collapse" data-horizon-table>
              <thead><tr class="text-left text-stone-500"><th class="font-bold py-1 pr-3">Giorno</th><th class="font-bold py-1 pr-3">Senza montagne</th><th class="font-bold py-1 pr-3">{hz.top ? 'Attacco' : 'Con le montagne'}</th>{hz.top && <th class="font-bold py-1">Uscita</th>}</tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr class="border-t border-amber-200"><td class="py-1 pr-3 font-bold">{r.name}</td><td class="py-1 pr-3 text-stone-500">{r.flat}</td><td class="py-1 pr-3">{r.base}</td>{hz.top && <td class="py-1">{r.top}</td>}</tr>
                ))}
              </tbody>
            </table>
          )}
          <label class="mt-3 flex flex-wrap items-center gap-3 text-[13px] text-stone-700">
            <span class="font-bold">Correzione a mano</span>
            <input type="range" min="50" max="150" step="5" value={h.scale ?? 100} onInput={e => set({ horizon: { ...h, scale: Number(e.currentTarget.value) } })} class="flex-1 min-w-[10rem] accent-orange-600" data-horizon-scale />
            <span class="w-40 tabular-nums">{(h.scale ?? 100) === 100 ? 'nessuna' : (h.scale ?? 100) < 100 ? `montagne più basse (${h.scale}%)` : `montagne più alte (${h.scale}%)`}</span>
          </label>
          <p class="text-[12px] text-stone-500 mt-1 leading-relaxed">Se sul posto il sole arriva prima di quanto dice la tabella, abbassa le montagne; se arriva dopo, alzale. Vicino alla parete bastano pochi metri di errore nel punto per cambiare il risultato.</p>
        </div>
      )}
    </div>
  );
}
