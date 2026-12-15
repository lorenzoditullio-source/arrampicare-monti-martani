// Personalizza la guida → Zona e mappa: rete di stazioni meteo e confronto fra la pioggia
// misurata e quella del modello (riepilogo.json del ramo «stazioni-meteo», scritto due volte a
// settimana dal workflow «Stazioni meteo»: vedi src/lib/stations.js).
import { useEffect, useState } from 'preact/hooks';
import { Button, Field, TextInput } from './ui.jsx';
import { STATIONS_BRANCH, STATIONS_SUMMARY, stationsText } from '../../lib/stations.js';
import { RAIN_FACTORS } from '../../lib/rock-conditions.js';

export function StationsCompare({ gh, network, rainFactor, onNetwork, onUseFactor }) {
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

  const text = sum ? stationsText(sum, rainFactor || 1) : null;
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
        </div>
      )}
    </div>
  );
}
