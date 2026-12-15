// Controlli nell'editor: rispecchiano lo schema di src/content.config.ts,
// così gli errori si vedono prima di salvare (la build ricontrolla comunque).

import { cragStats } from '../../lib/crag.js';
import { sketchParts } from '../../lib/sketch.js';

const empty = v => v === undefined || v === null || String(v).trim() === '';
const isNum = v => typeof v === 'number' && !isNaN(v);

export function validateRoute(d, sectorIds, parkingIds = null) {
  const e = [];
  if (parkingIds && d.parking && !parkingIds.includes(d.parking)) e.push('Il parcheggio scelto non esiste più tra i punti della mappa: scegline un altro nella pagina «Avvicinamento» della scheda');
  (d.approachTrack || []).forEach((p, i) => {
    if (!Array.isArray(p) || !isNum(p[0]) || !isNum(p[1]) || Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180) e.push(`Sentiero di accesso: il punto ${i + 1} non è valido`);
  });
  (d.descentTrack || []).forEach((p, i) => {
    if (!Array.isArray(p) || !isNum(p[0]) || !isNum(p[1]) || Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180) e.push(`Sentiero di discesa: il punto ${i + 1} non è valido`);
  });
  if ((d.descentTrack || []).length === 1) e.push('Sentiero di discesa: servono almeno due punti');
  if (empty(d.name)) e.push('Manca il nome della via');
  if (!['multipitch', 'falesia'].includes(d.type)) e.push('Tipo non valido');
  if (empty(d.sector) || !sectorIds.includes(d.sector)) e.push('Scegli un settore valido');
  if (empty(d.sectorLabel)) e.push("Manca l'etichetta del settore");
  if (d.type === 'multipitch' && empty(d.gradeMax)) e.push('Manca il grado massimo');
  if (d.type === 'falesia' && !cragStats(d.cragRoutes) && empty(d.gradeMax)) {
    e.push('Aggiungi almeno una via con un grado (es. 6a) nell\'elenco della falesia, oppure scrivi il grado della falesia');
  }
  if (!['facile', 'medio', 'difficile'].includes(d.difficultyLevel)) e.push('Scegli la difficoltà');
  if (!['sport', 'trad'].includes(d.protectionCategory)) e.push('Scegli il tipo di protezione');
  if (!isNum(d.ordine)) e.push('La posizione nell\'elenco deve essere un numero');
  const g = d.gps || {};
  if (isNum(g.lat) !== isNum(g.lng)) e.push('Le coordinate GPS richiedono sia latitudine sia longitudine');
  if (isNum(g.lat) && (g.lat < -90 || g.lat > 90)) e.push('Latitudine fuori intervallo');
  if (isNum(g.lng) && (g.lng < -180 || g.lng > 180)) e.push('Longitudine fuori intervallo');
  if (d.type === 'multipitch') {
    const pitches = d.pitches || [];
    if (!pitches.length) e.push('Una via multipitch deve avere almeno un tiro');
    pitches.forEach((p, i) => {
      if (empty(p.num)) e.push(`Tiro ${i + 1}: manca il nome (es. L${i + 1})`);
      if (empty(p.grade)) e.push(`Tiro ${i + 1}: manca il grado`);
    });
    const parts = sketchParts(d);
    const many = parts.length > 1;
    parts.forEach((part, k) => {
      const where = many ? `Schizzo, ${part.label || `parte ${k + 1}`}` : 'Schizzo';
      part.stations.forEach((s, i) => {
        if (s.pitchIndex !== undefined && s.pitchIndex >= pitches.length) e.push(`${where}: la sosta ${i + 1} è collegata a un tiro che non esiste`);
      });
      // Linee e foto si controllano sui dati salvati (normalizePart scarta quelle incomplete)
      const raw = d.sketchParts?.[k] || {};
      (raw.lines || []).forEach((l, i) => { if (!(l?.points?.length >= 2)) e.push(`${where}: la linea ${i + 1} ha meno di due punti`); });
      if (raw.photo && empty(raw.photo.src)) e.push(`${where}: la foto di sfondo non ha il file`);
    });
    // In ogni parte un tiro ha al più una sosta (la stessa sosta può comparire in due parti)
    parts.forEach((part, k) => {
      const seen = new Map();
      part.stations.forEach(s => { if (s.pitchIndex !== undefined) seen.set(s.pitchIndex, (seen.get(s.pitchIndex) || 0) + 1); });
      const where = many ? `Schizzo, ${part.label || `parte ${k + 1}`}` : 'Schizzo';
      for (const [i, n] of seen) if (n > 1 && i < pitches.length) e.push(`${where}: il tiro ${pitches[i].num || i + 1} ha ${n} soste, ne serve una sola`);
    });
  } else {
    (d.cragRoutes || []).forEach((r, i) => {
      if (empty(r.name)) e.push(`Via ${i + 1} della falesia: manca il nome`);
      if (empty(r.grade)) e.push(`Via ${i + 1} della falesia: manca il grado`);
    });
  }
  [d.photo, ...(d.gallery || [])].filter(Boolean).forEach(f => { if (empty(f.src)) e.push('Una foto non ha il file'); });
  (d.alerts || []).forEach((a, i) => {
    if (empty(a.text)) e.push(`Avviso ${i + 1}: manca il testo`);
    if (!/^\d{4}-\d{2}-\d{2}/.test(String(a.date || ''))) e.push(`Avviso ${i + 1}: data non valida`);
    if (a.until && !/^\d{4}-\d{2}-\d{2}/.test(String(a.until))) e.push(`Avviso ${i + 1}: data di fine non valida`);
    if (!['info', 'attenzione', 'chiusa'].includes(a.level)) e.push(`Avviso ${i + 1}: tipo non valido`);
  });
  return e;
}

export function validatePoint(d, sectorIds) {
  const e = [];
  if (empty(d.title)) e.push('Manca il titolo');
  if (empty(d.code)) e.push('Manca il codice');
  if (!['settore', 'parcheggio'].includes(d.kind)) e.push('Tipo non valido');
  if (!isNum(d.lat) || d.lat < -90 || d.lat > 90) e.push('Latitudine non valida');
  if (!isNum(d.lng) || d.lng < -180 || d.lng > 180) e.push('Longitudine non valida');
  if (d.sector && !sectorIds.includes(d.sector)) e.push('Settore collegato non valido');
  return e;
}

export function validateChapter(d) {
  const e = [];
  if (empty(d.title)) e.push('Manca il titolo');
  if (!isNum(d.ordine)) e.push('La posizione deve essere un numero');
  return e;
}

export function validateSector(d) {
  const e = [];
  ['code', 'name', 'shortName', 'exposure', 'approachTime', 'parkingName'].forEach(k => {
    if (empty(d[k])) e.push(`Campo obbligatorio vuoto: ${k}`);
  });
  if (!isNum(d.ordine)) e.push('La posizione deve essere un numero');
  return e;
}

// Codice GoatCounter da ciò che si incolla: «monti-martani», «monti-martani.goatcounter.com»,
// l'indirizzo intero https://monti-martani.goatcounter.com/… o il codice <script> che GoatCounter
// suggerisce di inserire nel sito diventano tutti «monti-martani»
export function goatcounterCode(v) {
  const s = String(v ?? '').trim().toLowerCase();
  const m = /(?:^|[^a-z0-9-])([a-z0-9-]+)\.goatcounter\.com/.exec(s);
  return m && m[1] !== 'www' ? m[1] : s;
}

// Lo stesso controllo dell'email fatto in pubblicazione (zod), così l'editor non accetta
// indirizzi che poi bloccherebbero l'aggiornamento della guida
export const EMAIL_RE = /^(?!\.)(?!.*\.\.)([A-Z0-9_'+\-\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\-]*\.)+[A-Z]{2,}$/i;

export function validateGuide(d) {
  const e = [];
  ['title', 'shortTitle', 'edition', 'license', 'author', 'area', 'tagline'].forEach(k => {
    if (empty(d[k])) e.push(`Campo obbligatorio vuoto: ${k}`);
  });
  const c = d.mapCenter || {};
  if (!isNum(c.lat) || !isNum(c.lng)) e.push('Centro mappa non valido');
  if (!isNum(c.zoom) || !Number.isInteger(c.zoom) || c.zoom < 1 || c.zoom > 18) e.push('Zoom della mappa: un numero intero tra 1 e 18');
  if (d.contactEmail && !EMAIL_RE.test(d.contactEmail)) e.push('Email per le segnalazioni non valida');
  if (d.reportsUrl && !/^https:\/\/[^\s/]+\.[^\s]+$/.test(d.reportsUrl)) e.push('L\'indirizzo del servizio segnalazioni deve iniziare con https://');
  if (d.donationUrl && !/^https?:\/\/\S+$/.test(d.donationUrl)) e.push('Il link per le donazioni deve iniziare con https://');
  if (d.appName && d.appName.length > 30) e.push('Nome dell\'app troppo lungo: al massimo 30 caratteri (sotto l\'icona del telefono si vede poco)');
  if (d.disclaimerShort && d.disclaimerShort.trim().length > 200) e.push('Riga breve delle avvertenze troppo lunga: al massimo 200 caratteri');
  if (d.description && d.description.length > 300) e.push('Descrizione breve troppo lunga: al massimo 300 caratteri');
  if (d.stationNetwork && !/^[a-z0-9_-]+$/.test(d.stationNetwork)) e.push('Rete di stazioni meteo non valida: solo lettere minuscole, numeri e trattini (es. dpcn-umbria)');
  if (d.goatcounter && !/^[a-z0-9-]+$/.test(d.goatcounter)) e.push('Codice GoatCounter non valido: scrivi il codice scelto su goatcounter.com (es. mia-guida) oppure incolla l\'indirizzo delle tue statistiche');
  return e;
}
