// Dati di una scheda (via o falesia) come si scrivono nel file YAML, con i campi
// nell'ordine abituale. In un modulo a parte così i test lo usano senza l'interfaccia.
import { cragLength, cragStats } from '../../lib/crag.js';
import { serializeSectors } from '../../lib/crag-sectors.js';
import { cleanTopo } from '../../lib/topo.js';
import { routeSketchParts, serializeStyle } from './sketch-data.js';
import { OVERALL_GRADES, COMMITMENT, BOLT_SCALES, beautyValue } from '../../lib/route-info.js';
import { TILTS } from '../../lib/rock-conditions.js';
import { horizonData } from '../../lib/horizon.js';

/** Oggetto da salvare nel file YAML, con i campi nell'ordine abituale. */
export function buildRouteData(d) {
  const multi = d.type === 'multipitch';
  const gps = {};
  if (typeof d.gps?.lat === 'number') gps.lat = d.gps.lat;
  if (typeof d.gps?.lng === 'number') gps.lng = d.gps.lng;
  if (d.gps?.note && d.gps.note.trim()) gps.note = d.gps.note.trim();
  const out = {
    ordine: d.ordine, type: d.type, sector: d.sector, sectorLabel: d.sectorLabel, name: d.name,
    // Scheda nascosta (bozza): salvata ma fuori dalla guida. Scritto solo se vero
    ...(d.hidden === true ? { hidden: true } : {}),
    openers: d.openers || '',
  };
  // Falesia: il grado minimo e massimo si calcolano dall'elenco vie; il grado scritto serve solo se l'elenco non ha gradi
  if (multi) { out.gradeMax = d.gradeMax; out.gradeObbl = d.gradeObbl || ''; }
  else if (!cragStats(d.cragRoutes) && d.gradeMax) out.gradeMax = d.gradeMax;
  Object.assign(out, {
    difficultyLevel: d.difficultyLevel,
    // Falesia con elenco: il numero di vie si calcola dall'elenco
    length: multi ? (d.length || '') : cragLength(d.cragRoutes || [], d.length || ''), pitchesCount: multi ? (d.pitches || []).length : (Number(d.pitchesCount) || 0),
    protectionType: d.protectionType || '', protectionCategory: d.protectionCategory, exposure: d.exposure || '',
  });
  if (multi) { out.climbTime = d.climbTime || ''; out.descentTime = d.descentTime || ''; }
  else { out.season = d.season || ''; out.altitude = d.altitude || ''; }
  out.gear = d.gear || '';
  // Dati in più: scritti solo se compilati
  const text = v => (typeof v === 'string' ? v.trim() : '');
  if (multi) {
    if (OVERALL_GRADES.includes(d.overallGrade)) out.overallGrade = d.overallGrade;
    if (COMMITMENT.includes(d.commitment)) out.commitment = d.commitment;
    if (BOLT_SCALES.includes(d.boltScale)) out.boltScale = d.boltScale;
    if (text(d.wallHeight)) out.wallHeight = text(d.wallHeight);
    if (text(d.altitude)) out.altitude = text(d.altitude);
    if (text(d.season)) out.season = text(d.season);
    const year = Number(d.firstAscentYear);
    if (Number.isInteger(year) && year >= 1800 && year <= 2100) out.firstAscentYear = year;
    for (const k of ['rope', 'belays', 'retreat']) if (text(d[k])) out[k] = text(d[k]);
  }
  if (beautyValue(d.beauty)) out.beauty = beautyValue(d.beauty);
  if (text(d.rock)) out.rock = text(d.rock);
  if (typeof d.inclination === 'string' && Object.hasOwn(TILTS, d.inclination)) out.inclination = d.inclination;
  if (d.checkedOn) {
    const day = new Date(d.checkedOn);
    if (!Number.isNaN(day.getTime())) out.checkedOn = day.toISOString().slice(0, 10);
  }
  if (Object.keys(gps).length) out.gps = gps;
  // Orizzonte per il sole: vale solo con le coordinate
  const hz = typeof gps.lat === 'number' && typeof gps.lng === 'number' ? horizonData(d.horizon) : null;
  if (hz) out.horizon = hz;
  if (d.parking) out.parking = d.parking;
  if (d.photo && d.photo.src) out.photo = { src: d.photo.src, caption: d.photo.caption || '' };
  const gallery = (d.gallery || []).filter(g => g && g.src);
  if (gallery.length) out.gallery = gallery.map(g => ({ src: g.src, caption: g.caption || '' }));
  out.summary = d.summary || '';
  out.approach = d.approach || '';
  out.descent = d.descent || '';
  // Avvicinamento sulla mappa (vedi ApproachEditor)
  if (d.approachTime && d.approachTime.trim()) out.approachTime = d.approachTime.trim();
  if (d.approachGain && d.approachGain.trim()) out.approachGain = d.approachGain.trim();
  if (d.approachTrack && d.approachTrack.length) out.approachTrack = d.approachTrack.map(([la, ln]) => [Math.round(la * 1e5) / 1e5, Math.round(ln * 1e5) / 1e5]);
  // Sentiero di discesa: solo per le vie lunghe, con almeno due punti
  if (multi && d.descentTrack && d.descentTrack.length > 1) out.descentTrack = d.descentTrack.map(([la, ln]) => [Math.round(la * 1e5) / 1e5, Math.round(ln * 1e5) / 1e5]);
  const alerts = (d.alerts || []).filter(a => a && (a.text || '').trim());
  if (alerts.length) {
    out.alerts = alerts.map(a => {
      const o = { date: a.date, level: a.level || 'info', text: a.text.trim() };
      if (a.until) o.until = a.until;
      return o;
    });
  }
  if (multi) {
    // Schizzo a parti (le schede del formato precedente si convertono qui)
    const parts = routeSketchParts(d);
    if (parts.length) out.sketchParts = parts;
    const style = serializeStyle(d.sketchStyle);
    if (style) out.sketchStyle = style;
    out.pitches = (d.pitches || []).map(p => ({ num: p.num, grade: p.grade, length: p.length || '', bolts: p.bolts || '', desc: p.desc || '' }));
  } else {
    out.cragRoutes = (d.cragRoutes || []).map(c => {
      const r = { name: c.name, grade: c.grade, meters: c.meters || '-', stars: c.stars || '' };
      if (c.sectorTag && c.sectorTag.trim()) r.sectorTag = c.sectorTag.trim();
      const topo = cleanTopo(c.topo);
      if (topo.length) r.topo = topo;
      return r;
    });
    // Settori con posizione, dati e foto (solo se servono: vedi serializeSectors)
    const sectors = serializeSectors(d.cragSectors || [], out.cragRoutes);
    if (sectors.length) out.cragSectors = sectors;
  }
  return out;
}

/**
 * Scheda nascosta (hidden: true): salvata ma fuori dalla guida. Testi del pulsante di
 * salvataggio e del messaggio della modifica su GitHub, secondo lo stato salvato e quello nuovo.
 */
export function hiddenTexts({ isNew, wasHidden, hidden, name }) {
  if (!hidden) {
    return {
      label: 'Salva e pubblica',
      message: isNew ? `Nuova scheda: ${name}` : wasHidden ? `Pubblicata nella guida: ${name}` : `Aggiornata scheda: ${name}`,
    };
  }
  if (isNew) return { label: 'Salva nascosta', message: `Nuova scheda nascosta: ${name}` };
  if (!wasHidden) return { label: 'Salva e nascondi', message: `Scheda nascosta: ${name}` };
  return { label: 'Salva · resta nascosta', message: `Aggiornata scheda nascosta: ${name}` };
}
