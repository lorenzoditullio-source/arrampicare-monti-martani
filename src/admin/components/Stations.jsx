// Personalizza la guida → Zona e mappa: rete di stazioni meteo, correzione automatica della
// pioggia (recenti.json) e confronto fra la pioggia misurata e quella del modello (riepilogo.json),
// tutti nel ramo «stazioni-meteo» e scritti ogni 3 ore dal workflow «Stazioni meteo»: vedi
// src/lib/stations.js.
import { useEffect, useRef, useState } from 'preact/hooks';
import L from 'leaflet';
import { Button, Field, TextInput } from './ui.jsx';
import { TILE_LAYERS } from './GpsPicker.jsx';
import { STATIONS_BRANCH, STATIONS_SUMMARY, RECENT_FILE, stationsText, factorInfo } from '../../lib/stations.js';
import { RAIN_FACTORS } from '../../lib/rock-conditions.js';

const num = v => String(v).replace('.', ',');
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** «×1,6» = pioggia vera / pioggia del modello in quella stazione */
const ratioText = s => (s.mod > 0 && s.obs > 0 ? `×${num(Math.round((s.obs / s.mod) * 10) / 10)}` : s.obs > 0 ? 'solo vera' : '–');

/** Mappa «Dove sbaglia di più»: un bollino per stazione con il rapporto vera/modello */
function StationsMap({ stations, exclude, onToggle }) {
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const located = stations.filter(s => Number.isFinite(s.la) && Number.isFinite(s.lo));
  useEffect(() => {
    if (!el.current || !located.length) return undefined;
    map.current = L.map(el.current, { scrollWheelZoom: false, attributionControl: true });
    L.tileLayer(TILE_LAYERS.topo.url, TILE_LAYERS.topo.options).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    map.current.fitBounds(L.latLngBounds(located.map(s => [s.la, s.lo])).pad(0.25));
    return () => { map.current?.remove(); map.current = null; };
  }, [located.length]);
  useEffect(() => {
    if (!layer.current) return;
    layer.current.clearLayers();
    for (const s of located) {
      const off = exclude.includes(s.name);
      const html = `<button type="button" class="st-ed-pin${off ? ' st-ed-off' : ''}" title="${esc(s.name)}">${esc(ratioText(s))}</button>`;
      L.marker([s.la, s.lo], { icon: L.divIcon({ className: '', html, iconSize: [64, 28], iconAnchor: [32, 14] }) })
        .bindTooltip(s.name, { direction: 'top', offset: [0, -12] })
        .on('click', () => onToggle(s.name))
        .addTo(layer.current);
    }
  });
  if (!located.length) return null;
  return <div ref={el} class="h-56 rounded-xl border border-sky-200 overflow-hidden z-0" data-stations-map aria-label="Mappa delle stazioni: quanto sbaglia il modello in ognuna" />;
}

/** Correzione automatica: valore attuale, su che dati, storia delle ultime settimane */
function FactorBox({ info, auto, onAuto, onFix }) {
  const lo = 1, hi = 2.5;
  const h = v => `${Math.round(Math.max(6, Math.min(100, ((v - lo) / (hi - lo)) * 100)))}%`;
  return (
    <div class="rounded-2xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950" data-factor-box>
      <p class="font-bold mb-1">{auto ? 'Correzione automatica usata adesso' : 'Correzione automatica calcolata'}</p>
      <p class="text-3xl font-extrabold leading-none" data-factor-value>{info.value}</p>
      <p class="text-xs text-sky-800 mt-1" data-factor-sub>{info.sub}</p>
      {info.bars.length > 1 && (
        <div class="mt-3">
          <div class="flex items-end gap-1 h-20 border-b border-sky-200" data-factor-bars aria-label="Correzione automatica, una barra per settimana">
            {info.bars.map(b => (
              <span key={b.day} class={`flex-1 rounded-t ${b.changed ? 'bg-sky-600' : 'bg-sky-200'}`} style={{ height: h(b.value) }}
                title={`${b.day}: ×${String(b.value).replace('.', ',')}${b.changed ? '' : ' (non cambiata)'}`} />
            ))}
          </div>
          <p class="text-[11px] text-stone-600 mt-1">Una barra per settimana, l'ultima è oggi. Chiare: settimane senza abbastanza pioggia, la correzione è rimasta quella di prima.</p>
        </div>
      )}
      {info.note && <p class="mt-2" data-factor-note>{info.note}</p>}
      {info.stale && <p class="mt-2 text-amber-900" data-factor-stale>Non è aggiornata da più di 3 giorni: il sito usa la correzione fissa finché il workflow «Stazioni meteo» non riparte.</p>}
      {info.suspect.map(name => (
        <p key={name} class="mt-2 rounded-lg bg-amber-100 text-amber-950 px-2 py-1.5 text-xs" data-factor-suspect>
          La stazione «{name}» segna 0 mm per molte ore mentre le vicine segnano pioggia: controlla se è guasta (in tabella togli la spunta «Usa»).
        </p>
      ))}
      <div class="flex flex-wrap gap-2 mt-3">
        {auto
          ? <Button onClick={() => onFix(info.raw)} data-factor-fix>Fissa {info.value}</Button>
          : <Button onClick={onAuto} data-factor-auto>Usa l'automatica</Button>}
      </div>
    </div>
  );
}

export function StationsCompare({ gh, network, rainFactor, rainAuto = false, exclude = [], onNetwork, onUseFactor, onExclude, onAuto, onFix }) {
  const [sum, setSum] = useState(undefined); // undefined = carico, null = niente
  const [recent, setRecent] = useState(null);
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    try {
      setSum(JSON.parse(await gh.readTextAt(STATIONS_SUMMARY, STATIONS_BRANCH)));
    } catch (e) {
      if (e?.status === 404) setSum(null);
      else { setSum(null); setError(e.message || String(e)); }
    }
    try {
      setRecent(JSON.parse(await gh.readTextAt(RECENT_FILE, STATIONS_BRANCH)));
    } catch { setRecent(null); }
  };
  useEffect(() => { if (gh && network) load(); else { setSum(null); setRecent(null); } }, [gh, Boolean(network)]);
  const info = network ? factorInfo(recent) : null;

  const text = sum ? stationsText(sum, rainFactor || 1, exclude) : null;
  const toggle = name => onExclude(exclude.includes(name) ? exclude.filter(n => n !== name) : [...exclude, name]);
  const stations = sum?.stations || [];
  const label = f => RAIN_FACTORS.find(x => x.value === f)?.label || String(f);

  return (
    <div class="flex flex-col gap-2" data-stations>
      <Field label="Stazioni meteo per il confronto" hint="Rete di stazioni di MeteoHub (Agenzia ItaliaMeteo), es. «dpcn-umbria». Vuoto = nessun confronto.">
        <TextInput value={network} onInput={v => onNetwork(v.trim().toLowerCase())} placeholder="dpcn-umbria" data-station-network />
      </Field>
      {info && <FactorBox info={info} auto={rainAuto} onAuto={onAuto} onFix={onFix} />}
      {network && (
        <div class="rounded-2xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950" data-stations-box>
          <p class="font-bold mb-1">Pioggia vera e pioggia del modello</p>
          {sum === undefined && <p class="text-stone-600">Carico il confronto…</p>}
          {error && <p class="text-red-700">Confronto non leggibile: {error}</p>}
          {sum === null && !error && (
            <p data-stations-empty>Le misure non sono ancora arrivate. Si raccolgono da sole ogni 3 ore dopo aver salvato la rete; per farlo subito: su GitHub, Actions → «Stazioni meteo» → Run workflow.</p>
          )}
          {text && (
            <div class="flex flex-col gap-1" data-stations-text>
              <p>{text.period}</p>
              <p>{text.rain}</p>
              {text.hours && <p>{text.hours}</p>}
              {text.temp && <p>{text.temp}</p>}
              <p class="font-bold" data-stations-advice>{text.advice}</p>
              {!rainAuto && text.suggested && text.suggested !== (rainFactor || 1) && (
                <div><Button onClick={() => onUseFactor(text.suggested)} data-stations-use>Usa «{label(text.suggested)}»</Button></div>
              )}
            </div>
          )}
          {text && stations.length > 0 && (
            <div class="flex flex-col gap-2 mt-3" data-stations-detail>
              <p class="font-bold">Dove sbaglia di più</p>
              <p class="text-xs text-stone-600">×2 = è piovuto il doppio di quanto stimava il modello. Togli la spunta «Usa» a una stazione che sembra guasta o troppo lontana dalle falesie: i totali qui sopra e il suggerimento si ricalcolano. Si salva con la guida.</p>
              <StationsMap stations={stations} exclude={exclude} onToggle={toggle} />
              <div class="overflow-x-auto">
                <table class="w-full text-xs" data-stations-table>
                  <thead>
                    <tr class="text-left text-stone-600">
                      <th class="py-1 pr-2">Stazione</th><th class="py-1 pr-2 text-right">Vera</th><th class="py-1 pr-2 text-right">Modello</th>
                      <th class="py-1 pr-2 text-right">Ore prese</th><th class="py-1 text-center">Usa</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stations.map(s => {
                      const off = exclude.includes(s.name);
                      return (
                        <tr key={s.name} class={`border-t border-sky-200 ${off ? 'text-stone-400 line-through' : ''}`} data-station-row={s.name}>
                          <td class="py-1.5 pr-2 font-bold">{s.name} <span class="font-normal">{ratioText(s)}</span></td>
                          <td class="py-1.5 pr-2 text-right">{num(s.obs)} mm</td>
                          <td class="py-1.5 pr-2 text-right">{num(s.mod)} mm</td>
                          <td class="py-1.5 pr-2 text-right">{s.rainyObs ? `${s.hits} su ${s.rainyObs}` : '–'}</td>
                          <td class="py-1.5 text-center">
                            <input type="checkbox" class="w-5 h-5 align-middle" checked={!off} onChange={() => toggle(s.name)} aria-label={`Usa ${s.name}`} data-station-use />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
