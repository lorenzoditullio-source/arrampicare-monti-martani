// Quanto è completa una scheda: le 10 cose che servono di più a chi va ad arrampicare.
// Usata dall'editor (elenco schede e lista di controllo nella scheda). Funziona sia sui dati
// pubblicati sia sulla bozza dell'editor. Ogni voce dice dove si compila:
// anchor = sezione della scheda nell'editor, page = sottopagina (avvicinamento, schizzo).
const num = v => typeof v === 'number' && Number.isFinite(v);
const filled = v => typeof v === 'string' ? v.trim() !== '' : v !== undefined && v !== null;

export function completenessItems(d) {
  const multi = d.type === 'multipitch';
  const hasSketch = (d.sketchParts || []).length > 0 || (d.svgPath || []).length > 0 || (d.route || []).length > 0;
  return [
    { key: 'photo', label: 'Foto principale', done: filled(d.photo), anchor: 'e-foto' },
    { key: 'gps', label: 'Punto dell\'attacco (GPS)', done: num(d.gps?.lat) && num(d.gps?.lng), anchor: 'e-descr' },
    { key: 'parking', label: 'Parcheggio', done: filled(d.parking), page: 'avvicinamento' },
    { key: 'approachTrack', label: 'Sentiero disegnato sulla mappa', done: (d.approachTrack || []).length > 1, page: 'avvicinamento' },
    { key: 'approachTime', label: 'Tempo di avvicinamento', done: filled(d.approachTime), page: 'avvicinamento' },
    { key: 'exposure', label: 'Esposizione', done: filled(d.exposure), anchor: 'e-tecnici' },
    { key: 'season', label: multi ? 'Periodo consigliato' : 'Stagione', done: filled(d.season), anchor: 'e-tecnici' },
    { key: 'beauty', label: 'Bellezza (stelle)', done: num(d.beauty) && d.beauty > 0, anchor: 'e-tecnici' },
    { key: 'checkedOn', label: 'Data di verifica', done: filled(d.checkedOn) && String(d.checkedOn) !== '', anchor: 'e-tecnici' },
    multi
      ? { key: 'sketch', label: 'Schizzo delle soste', done: hasSketch, page: 'schizzo' }
      : { key: 'cragRoutes', label: 'Elenco delle vie', done: (d.cragRoutes || []).length > 0, anchor: 'e-vie' },
  ];
}

/** { done, total, missing: [voci mancanti] } */
export function completeness(d) {
  const items = completenessItems(d);
  const missing = items.filter(i => !i.done);
  return { done: items.length - missing.length, total: items.length, missing, items };
}
