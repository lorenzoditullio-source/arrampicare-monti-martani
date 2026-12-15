// Personalizza la guida → Zona e mappa: rete di stazioni meteo e confronto fra la pioggia
// misurata e quella del modello (riepilogo.json del ramo «stazioni-meteo», scritto due volte a
// settimana dal workflow «Stazioni meteo»: vedi src/lib/stations.js).
import { useEffect, useRef, useState } from 'preact/hooks';
import L from 'leaflet';
import { Button, Field, TextInput } from './ui.jsx';
import { TILE_LAYERS } from './GpsPicker.jsx';
import { STATIONS_BRANCH, STATIONS_SUMMARY, stationsText } from '../../lib/stations.js';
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

export function StationsCompare({ gh, network, rainFactor, exclude = [], onNetwork, onUseFactor, onExclude }) {
  const [sum, setSum] = useState(undefined); // undefined = carico, null = niente
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    try {
      setSum(JSON.parse(await gh.readTextAt(STATIONS_SUMMARY, STATIONS_BRANCH)));
    } catch (e) {
      if (e?.status === 404) setSum(null);
      else { setSum(null); setError(e.message || String(e)); }
    }
  };
  useEffect(() => { if (gh && network) load(); else setSum(null); }, [gh, Boolean(network)]);

  const text = sum ? stationsText(sum, rainFactor || 1, exclude) : null;
  const toggle = name => onExclude(exclude.includes(name) ? exclude.filter(n => n !== name) : [...exclude, name]);
  const stations = sum?.stations || [];
  const label = f => RAIN_FACTORS.find(x => x.value === f)?.label || String(f);

  return (
    <div class="flex flex-col gap-2" data-stations>
      <Field label="Stazioni meteo per il confronto" hint="Rete di stazioni di MeteoHub (Agenzia ItaliaMeteo), es. «dpcn-umbria». Vuoto = nessun confronto.">
        <TextInput value={network} onInput={v => onNetwork(v.trim().toLowerCase())} placeholder="dpcn-umbria" data-station-network />
      </Field>
      {network && (
        <div class="rounded-2xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950" data-stations-box>
          <p class="font-bold mb-1">Pioggia vera e pioggia del modello</p>
          {sum === undefined && <p class="text-stone-600">Carico il confronto…</p>}
          {error && <p class="text-red-700">Confronto non leggibile: {error}</p>}
          {sum === null && !error && (
            <p data-stations-empty>Le misure non sono ancora arrivate. Si raccolgono da sole il lunedì e il giovedì dopo aver salvato la rete; per farlo subito: su GitHub, Actions → «Stazioni meteo» → Run workflow.</p>
          )}
          {text && (
            <div class="flex flex-col gap-1" data-stations-text>
              <p>{text.period}</p>
              <p>{text.rain}</p>
              {text.hours && <p>{text.hours}</p>}
              {text.temp && <p>{text.temp}</p>}
              <p class="font-bold" data-stations-advice>{text.advice}</p>
              {text.suggested && text.suggested !== (rainFactor || 1) && (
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
