// «Com'era la roccia?»: le risposte di chi è stato in falesia, confrontate con il calcolo
// delle condizioni (metodo di Grip Conditions, src/lib/rock-conditions.js).
// Il telefono calcola il «previsto» per il giorno e l'ora che sceglie chi risponde (anche nei
// giorni passati: il meteo orario copre le ultime 3 settimane) e lo manda insieme alla risposta.
// Il servizio delle segnalazioni (worker/segnalazioni) le salva una per riga nei file
// roccia/osservazioni-AAAA.jsonl del ramo «segnalazioni»; l'editor le legge e le confronta.
// Servono a verificare il calcolo e la correzione della pioggia: sul sito non si vedono.
import { hourKind, seepWarning, HOUR_KINDS, RAIN_GATE } from './rock-conditions.js';

/** Le risposte possibili, dalla più asciutta. level: 0 asciutta, 1 umida, 2 bagnata */
export const OBS_STATES = {
  asciutta: { label: 'Asciutta', level: 0 },
  umida: { label: 'Umida', level: 1 },
  bagnata: { label: 'Bagnata', level: 2 },
  colate: { label: 'Colate', level: 2 },
};
/** Fin dove si può tornare indietro con la data (il meteo orario copre 21 giorni) */
export const OBS_MAX_DAYS = 14;
export const OBS_NOTE_MAX = 300;
export const OBS_DIR = 'roccia';
export const obsFile = day => `${OBS_DIR}/osservazioni-${String(day).slice(0, 4)}.jsonl`;

const round = (v, d = 1) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
const KIND_LEVEL = { wet: 2, hum: 1 };

/**
 * Il calcolo per un giorno e un'ora (sim: ore di simulateWall / placeSimulation).
 * time: «HH:MM» (conta l'ora intera). → { verdict, kind, wetState, score, grip, rockT, T, RH,
 * wind, rain24, rain72, seep, factor } oppure null se quell'ora non è nel meteo del telefono.
 */
export function predictedAt(sim, day, time, { rock = 'calcare', rainFactor = 1 } = {}) {
  if (!sim?.length) return null;
  const hour = Number(String(time).slice(0, 2));
  const i = sim.findIndex(h => h.date === day && h.hour === hour);
  if (i < 0) return null;
  const h = sim[i];
  let rain24 = 0, rain72 = 0;
  for (let k = i; k >= 0 && k > i - 72; k--) {
    const mm = sim[k].precip || 0;
    rain72 += mm;
    if (k > i - 24) rain24 += mm;
  }
  return {
    verdict: h.verdict,
    kind: hourKind(h),
    wetState: h.wetState,
    score: h.score,
    grip: h.grip,
    rockT: round(h.rockT),
    T: round(h.T),
    RH: Math.round(h.RH),
    wind: Math.round(h.wind),
    rain24: round(rain24),
    rain72: round(rain72),
    raining: h.precip >= RAIN_GATE,
    seep: !!seepWarning(sim, day, rock),
    factor: rainFactor,
  };
}

/** Il calcolo in poche parole: «perfetta», «troppo fredda, roccia umida» */
export function predictedText(pred) {
  if (!pred) return '';
  const kind = HOUR_KINDS[pred.kind] || pred.kind;
  // per le ore troppo calde, fredde o ventose si dice anche com'era la roccia
  const wet = ['hot', 'cold', 'wind'].includes(pred.kind) && pred.wetState ? `, roccia ${pred.wetState}` : '';
  return `${kind}${wet}`;
}

/** Quanto era bagnata per il calcolo: 0 asciutta, 1 umida, 2 bagnata */
export function predictedLevel(pred) {
  if (!pred) return null;
  const byKind = KIND_LEVEL[pred.kind] ?? 0;
  const byWet = pred.wetState === 'bagnata' ? 2 : pred.wetState === 'umida' ? 1 : 0;
  return Math.max(byKind, byWet);
}

/**
 * Chi c'era e il calcolo sono d'accordo? → 'same' | 'wetter' (più bagnata del calcolo) |
 * 'drier' (più asciutta) | null (calcolo non disponibile). Le colate il calcolo non le vede:
 * sono «d'accordo» se c'era l'avviso delle colate o se il calcolo la dava già umida o bagnata.
 */
export function compareObs(state, pred) {
  const level = predictedLevel(pred);
  if (level === null || !OBS_STATES[state]) return null;
  if (state === 'colate') return pred.seep || level >= 1 ? 'same' : 'wetter';
  const diff = OBS_STATES[state].level - level;
  return diff === 0 ? 'same' : diff > 0 ? 'wetter' : 'drier';
}
export const COMPARE_LABELS = { same: 'd’accordo', wetter: 'più bagnata', drier: 'più asciutta', none: 'senza calcolo' };

/** Conti per il riepilogo: { total, same, wetter, drier, none } */
export function summarize(records) {
  const out = { total: 0, same: 0, wetter: 0, drier: 0, none: 0 };
  for (const r of records) {
    out.total++;
    out[compareObs(r.state, r.pred) || 'none']++;
  }
  return out;
}

/** Testo della segnalazione (serve anche al servizio di prima, che la apre come issue) */
export function obsText(o, routeName = '') {
  const [y, m, d] = o.day.split('-');
  const calc = o.pred ? ` La guida calcolava: ${predictedText(o.pred)}.` : '';
  const note = o.note ? ` Nota: ${o.note}` : '';
  return `Roccia ${OBS_STATES[o.state]?.label.toLowerCase() || o.state}${routeName ? ` a ${routeName}` : ''} il ${d}/${m}/${y} alle ${o.time}.${calc}${note}`;
}

/** Le righe di un file osservazioni-AAAA.jsonl (quelle rovinate si saltano) */
export function parseObsLines(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (r && typeof r.route === 'string' && OBS_STATES[r.state] && /^\d{4}-\d{2}-\d{2}$/.test(r.day)) out.push(r);
    } catch { /* riga rovinata */ }
  }
  return out;
}

const CSV_COLUMNS = [
  ['giorno', r => r.day], ['ora', r => r.time], ['falesia', r => r.routeName || r.route], ['id', r => r.route],
  ['roccia', r => r.rock], ['quota_m', r => r.alt], ['esposizione_gradi', r => r.az], ['inclinazione_gradi', r => r.tilt],
  ['osservata', r => r.state],
  ['calcolo_giudizio', r => r.pred?.verdict], ['calcolo_ora', r => r.pred?.kind], ['calcolo_roccia', r => r.pred?.wetState],
  ['calcolo_punteggio', r => r.pred?.score], ['aderenza', r => r.pred?.grip],
  ['temp_roccia', r => r.pred?.rockT], ['temp_aria', r => r.pred?.T], ['umidita', r => r.pred?.RH], ['vento_kmh', r => r.pred?.wind],
  ['pioggia_24h_mm', r => r.pred?.rain24], ['pioggia_72h_mm', r => r.pred?.rain72], ['avviso_colate', r => (r.pred ? (r.pred.seep ? 'si' : 'no') : '')],
  ['correzione_pioggia', r => r.pred?.factor], ['confronto', r => compareObs(r.state, r.pred) || ''],
];
const cell = v => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** Il file da scaricare (separatore «;», si apre in Excel e LibreOffice). Niente note né nomi. */
export function obsCsv(records) {
  const rows = [...records].sort((a, b) => `${a.day} ${a.time}`.localeCompare(`${b.day} ${b.time}`));
  return [CSV_COLUMNS.map(c => c[0]).join(';'), ...rows.map(r => CSV_COLUMNS.map(([, f]) => cell(f(r))).join(';'))].join('\n') + '\n';
}

/**
 * Un consiglio sulla correzione della pioggia, quando le risposte vanno quasi tutte dalla
 * stessa parte (almeno 5 col calcolo). → testo oppure null
 */
export function rainAdvice(sum) {
  const counted = sum.same + sum.wetter + sum.drier;
  if (counted < 5) return null;
  if (sum.wetter >= 3 && sum.wetter >= 2 * sum.drier && sum.wetter / counted >= 0.3) {
    return `In ${sum.wetter} risposte su ${counted} la roccia era più bagnata del calcolo: forse la correzione della pioggia è bassa (Personalizza la guida → Zona e mappa).`;
  }
  if (sum.drier >= 3 && sum.drier >= 2 * sum.wetter && sum.drier / counted >= 0.3) {
    return `In ${sum.drier} risposte su ${counted} la roccia era più asciutta del calcolo: forse la correzione della pioggia è alta (Personalizza la guida → Zona e mappa).`;
  }
  return null;
}

/** Chiave di una risposta (per toglierla dall'archivio) */
export const obsKey = r => [r.received, r.route, r.day, r.time, r.state].join('|');

/** Il file dell'archivio senza la risposta con questa chiave */
export function withoutObs(text, key) {
  return String(text || '').split('\n').filter(line => {
    if (!line.trim()) return false;
    try { return obsKey(JSON.parse(line)) !== key; } catch { return true; }
  }).map(l => `${l}\n`).join('');
}
