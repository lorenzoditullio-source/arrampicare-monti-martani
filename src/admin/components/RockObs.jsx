// Scheda «Segnalazioni» → «Roccia osservata»: le risposte «Com'era la roccia?» dall'archivio
// (file roccia/osservazioni-AAAA.jsonl del ramo «segnalazioni», scritti dal servizio) messe a
// confronto con il calcolo delle condizioni. Si scaricano in un file per Grip Conditions.
import { useEffect, useState } from 'preact/hooks';
import { Button, Spinner } from './ui.jsx';
import { REPORT_BRANCH } from '../lib/reports.js';
import {
  parseObsLines, summarize, compareObs, predictedText, obsCsv, rainAdvice, obsKey, withoutObs,
  OBS_STATES, OBS_DIR, COMPARE_LABELS, obsFile,
} from '../../lib/rock-observations.js';
import { localDay } from '../../lib/alerts.js';

const MARK = {
  same: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  wetter: 'bg-sky-50 text-sky-800 border-sky-200',
  drier: 'bg-amber-50 text-amber-900 border-amber-200',
  none: 'bg-stone-100 text-stone-600 border-stone-200',
};
const when = r => {
  const [y, m, d] = r.day.split('-');
  return `${Number(d)}/${Number(m)}/${y} alle ${r.time}`;
};

export function RockObs({ gh, store, setToast }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [crag, setCrag] = useState('');
  const [onlyOff, setOnlyOff] = useState(false);
  const [confirming, setConfirming] = useState('');
  const [busy, setBusy] = useState('');

  const load = async () => {
    setError('');
    try {
      const names = (await gh.listDirAt(OBS_DIR, REPORT_BRANCH)).filter(n => /^osservazioni-\d{4}\.jsonl$/.test(n));
      const texts = await Promise.all(names.map(n => gh.readTextAt(`${OBS_DIR}/${n}`, REPORT_BRANCH)));
      const all = texts.flatMap(parseObsLines);
      all.sort((a, b) => `${b.day} ${b.time}`.localeCompare(`${a.day} ${a.time}`));
      setItems(all);
    } catch (e) {
      setError(e.message || String(e));
      setItems([]);
    }
  };
  useEffect(() => { load(); }, []);

  const nameOf = r => store.vie.find(v => v.id === r.route)?.data.name || r.routeName || r.route;
  const crags = [...new Map((items || []).map(r => [r.route, nameOf(r)])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const shown = (items || []).filter(r => (!crag || r.route === crag) && (!onlyOff || ['wetter', 'drier'].includes(compareObs(r.state, r.pred))));
  const sum = summarize((items || []).filter(r => !crag || r.route === crag));
  const advice = rainAdvice(sum);
  const counted = sum.same + sum.wetter + sum.drier;

  const download = () => {
    const blob = new Blob(['﻿', obsCsv(shown)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `roccia-osservata-${localDay()}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const remove = async r => {
    const key = obsKey(r);
    setConfirming('');
    setBusy(key);
    try {
      const path = obsFile(r.day);
      const text = await gh.readTextAt(path, REPORT_BRANCH);
      await gh.commitTo(REPORT_BRANCH, [{ path, text: withoutObs(text, key) }], `Tolta una risposta sulla roccia: ${r.route} ${r.day}`);
      setItems(list => list.filter(x => obsKey(x) !== key));
      setToast('Risposta tolta dall\'archivio.');
    } catch (e) {
      setToast(e.message || String(e));
    } finally { setBusy(''); }
  };

  return (
    <div data-rock-obs>
      <p class="text-sm text-stone-600 mb-4">Le risposte a «Com'era la roccia?» di chi è stato in falesia, accanto a quello che calcolava la guida per quel giorno e quell'ora. Sul sito non compaiono: servono a controllare il calcolo e la correzione della pioggia.</p>
      {error && <div role="alert" class="mb-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">{error}</div>}
      {items === null && <Spinner label="Carico le risposte…" />}
      {items && items.length === 0 && !error && (
        <div class="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600">
          Ancora nessuna risposta. Arrivano dal riquadro «Com'era la roccia?» nelle schede e nella Home.
          <span class="block mt-2 text-xs text-stone-500">Se hai messo in funzione il servizio delle segnalazioni prima di questa versione, aggiornalo: vedi <code>worker/segnalazioni/LEGGIMI.md</code>, «Aggiornare il servizio».</span>
        </div>
      )}
      {items && items.length > 0 && (
        <>
          <div class="flex flex-wrap items-end gap-3 mb-4">
            <label class="flex flex-col gap-1 text-xs font-bold text-stone-600">Falesia o via
              <select data-obs-crag value={crag} onChange={e => setCrag(e.currentTarget.value)} class="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-normal text-stone-900 min-h-[40px]">
                <option value="">Tutte</option>
                {crags.map(([id, name]) => <option value={id}>{name}</option>)}
              </select>
            </label>
            <label class="flex items-center gap-2 text-sm font-bold text-stone-700 min-h-[40px]">
              <input type="checkbox" data-obs-off checked={onlyOff} onChange={e => setOnlyOff(e.currentTarget.checked)} class="w-5 h-5 accent-orange-700" />
              Solo quelle che non tornano
            </label>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3" data-obs-summary>
            {['same', 'wetter', 'drier', 'none'].map(k => (
              <div class={`rounded-2xl border p-3 ${MARK[k]}`} data-obs-count={k}>
                <span class="block text-2xl font-extrabold">{sum[k]}</span>
                <span class="text-xs font-bold">{COMPARE_LABELS[k]}</span>
              </div>
            ))}
          </div>
          <p class="text-sm text-stone-700 mb-2">{counted > 0 ? `D'accordo con il calcolo ${Math.round((100 * sum.same) / counted)}% delle volte (${sum.same} su ${counted}).` : 'Nessuna risposta con il calcolo.'}</p>
          {advice && <p data-obs-advice class="mb-3 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{advice}</p>}
          <div class="flex flex-wrap gap-2 mb-5">
            <Button variant="primary" onClick={download} disabled={!shown.length} data-obs-download>Scarica il file (CSV) per Grip Conditions</Button>
            <Button onClick={() => { setItems(null); load(); }}>Aggiorna</Button>
          </div>
          <ul class="flex flex-col gap-2.5" data-obs-list>
            {shown.map(r => {
              const cmp = compareObs(r.state, r.pred) || 'none';
              const key = obsKey(r);
              return (
                <li class="rounded-2xl border border-stone-200 bg-white p-3.5" data-obs-item={r.route}>
                  <div class="flex flex-wrap items-start justify-between gap-2">
                    <span class="min-w-0">
                      <span class="block font-extrabold text-stone-900">{nameOf(r)}{r.where && <span class="font-semibold text-stone-600"> · {r.where}</span>}</span>
                      <span class="block text-xs text-stone-500">{when(r)}</span>
                    </span>
                    <span class={`shrink-0 text-xs font-extrabold rounded-full border px-2.5 py-0.5 ${MARK[cmp]}`}>{COMPARE_LABELS[cmp]}</span>
                  </div>
                  <p class="text-sm mt-1.5">
                    Detto: <strong>{OBS_STATES[r.state].label.toLowerCase()}</strong>
                    {' · '}Calcolo: {r.pred ? <strong>{predictedText(r.pred)}</strong> : <span class="text-stone-500">non disponibile</span>}
                  </p>
                  {r.pred && (
                    <p class="text-xs text-stone-500 mt-0.5">Roccia {r.pred.rockT}°, aria {r.pred.T}°, umidità {r.pred.RH}%, pioggia {r.pred.rain24} mm in 24 ore e {r.pred.rain72} mm in 72{r.pred.seep ? ', avviso colate' : ''}.</p>
                  )}
                  {r.note && <p class="text-sm text-stone-700 mt-1.5">«{r.note}»</p>}
                  <div class="mt-2">
                    {confirming === key ? (
                      <span class="flex flex-wrap items-center gap-2 text-sm">
                        <span class="font-bold text-rose-800">Togliere questa risposta dall'archivio?</span>
                        <Button variant="danger" onClick={() => remove(r)}>Togli</Button>
                        <Button onClick={() => setConfirming('')}>Annulla</Button>
                      </span>
                    ) : (
                      <button type="button" class="text-xs font-bold text-stone-500 underline disabled:opacity-50" disabled={busy === key} onClick={() => setConfirming(key)}>
                        {busy === key ? 'Tolgo…' : 'Togli (risposta sbagliata o per scherzo)'}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
