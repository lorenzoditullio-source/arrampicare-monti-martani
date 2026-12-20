'use strict';
// Monta il documento «Condizioni della roccia — metodologia».
// Riempie i segnaposto {{...}} delle pagine con i numeri di dati/*.json (calcolati da
// esempi.cjs con il codice della guida), disegna le figure SVG, calcola l'indice con i numeri
// di pagina veri (tre stampe: con i segni, con i numeri, finale) e stampa il PDF A4.
// Uso: node build.cjs
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const DIR = __dirname;
const P = (...f) => path.join(DIR, ...f);
const read = f => fs.readFileSync(P(f), 'utf8');
const E = JSON.parse(read('dati/esempi.json'));
const REC = JSON.parse(read('dati/recenti.json'));
const RIE = JSON.parse(read('dati/riepilogo.json'));
const REPO = path.resolve(DIR, '..', '..'); // la cartella del repository
// Il PDF va direttamente fra i file pubblicati del sito; i file di lavoro in out/ (non salvata in git)
const OUT_DIR = P('out');
const OUT_HTML = P('out', 'metodologia.html');
const OUT_PDF = path.join(REPO, 'public', 'docs', 'metodologia-condizioni-roccia.pdf');
const TMP_PDF = P('out', 'prova.pdf');
const INDEX = P('out', 'indice.json');
const PAGES = ['00-copertina.html', '01-in-breve.html', '02-dati.html', '03-calcolo.html', '04-giorno.html', '05-verifica.html', '06-appendici.html'];
const CENTER = { lat: 42.6075, lng: 12.6065 };
const K = E.fattore.value; // correzione della pioggia del 16/12/2026
const Z0 = E.modello.z; // quota del punto di Open-Meteo

// ---------------------------------------------------------------- formati e controlli
const MINUS = '−';
function it(v, d = 1) {
  if (v === null || v === undefined || Number.isNaN(v)) return '–';
  const s = Math.abs(v).toFixed(d);
  const neg = v < 0 && Number(s) !== 0;
  return (neg ? MINUS : '') + s.replace('.', ',');
}
function sci(v, d = 3) {
  const e = Math.floor(Math.log10(Math.abs(v)));
  return `${it(v / 10 ** e, d)} · 10<sup>${e < 0 ? MINUS : ''}${Math.abs(e)}</sup>`;
}
const pc = (v, d = 0) => `${it(v * 100, d)} %`;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r2 = v => Math.round(v * 100) / 100;
function check(ok, msg) { if (!ok) throw new Error(`Controllo fallito: ${msg}`); }
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const es = T => 0.6108 * Math.exp((17.27 * T) / (T + 237.3));
const curve = (x, pts) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x0, y0] = pts[i - 1];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return pts[pts.length - 1][1];
};
const v = s => `<var>${s}</var>`; // variabile in corsivo
const sub = (a, b) => `<var>${a}</var><sub>${b}</sub>`;

const KINDS = { top: 'perfetta', ok: 'accettabile', hum: 'umida', wet: 'bagnata', hot: 'troppo calda', cold: 'troppo fredda', wind: 'troppo vento' };
const KIND_COLOR = { top: '#047857', ok: '#6ee7b7', hum: '#fcd34d', wet: '#94a3b8', hot: '#fca5a5', cold: '#bae6fd', wind: '#d6d3d1' };
const VERDICT = { perfect: 'Perfetta', ok: 'Accettabile', no: 'No' };
const SHORT = { 'Lunedì': 'Lun', 'Martedì': 'Mar', 'Mercoledì': 'Mer', 'Giovedì': 'Gio', 'Venerdì': 'Ven', 'Sabato': 'Sab', 'Domenica': 'Dom' };
const dayNum = date => Number(date.slice(8, 10));
const dayLong = date => `${E.weekday[date]} ${dayNum(date)}`;
const dayShort = date => `${SHORT[E.weekday[date]]} ${dayNum(date)}`;
const nice = name => name.replace(/^S\.Gemini/, 'S. Gemini');
const F = 'font-family="Inter, sans-serif"';

// ---------------------------------------------------------------- striscia delle ore e riquadro dell'app
function stripHtml(hours, win, every = 2) {
  const n = hours.length;
  const cells = hours.map(h => `<i class="${h.kind}${win && h.hour >= win.from && h.hour < win.to ? ' win' : ''}"></i>`).join('');
  const ticks = hours.map(h => `<span>${h.hour % every === 0 ? h.hour : ''}</span>`).join('');
  return `<div class="strip" style="--n:${n}">${cells}</div><div class="ticks" style="--n:${n}">${ticks}</div>`;
}

function coverStrip() {
  const d = E.card.days[0];
  const win = d.rd.window;
  const n = d.strip.length;
  check(d.date === '2026-12-12' && win && d.strip[0].hour === 7 && d.strip.at(-1).hour === 16, 'striscia di copertina');
  const dry = d.strip.find(h => h.kind !== 'wet').hour;
  check(d.strip.every(h => (h.hour < dry ? h.kind === 'wet' : h.kind === 'top')), 'colori della copertina');
  return `<div class="cover-strip" style="--n:${n}">${d.strip.map(h => `<i class="${h.kind}${h.hour >= win.from && h.hour < win.to ? ' win' : ''}"></i>`).join('')}</div>`
    + `<div class="cover-ticks" style="--n:${n}">${d.strip.map(h => `<span>${h.hour}</span>`).join('')}</div>`
    + `<div class="cover-caption">Sabato 12 dicembre 2026, una parete di prova esposta a sud, ora per ora dalle 7 alle 17: bagnata fino alle ${dry} per la pioggia del giorno prima, poi perfetta. Il bordo bianco chiude le 3 ore migliori, dalle ${win.from} alle ${win.to}.</div>`;
}

function cardHtml() {
  const c = E.card;
  const rows = c.days.map(d => {
    const rd = d.rd;
    const tail = !rd ? 'Giornata finita' : rd.window && rd.verdict !== 'no' ? `${VERDICT[rd.verdict]} dalle ${rd.window.from} alle ${rd.window.to}` : 'No: nessuna finestra buona';
    const win = rd && rd.verdict !== 'no' ? rd.window : null;
    return `<div class="app-row"><span>${d.label}</span><div>${stripHtml(d.strip, win)}<small>${tail}</small></div></div>`;
  }).join('');
  const used = new Set(c.days.flatMap(d => d.strip.map(h => h.kind)));
  const legend = Object.entries(KINDS).filter(([k]) => used.has(k)).map(([k, l]) => `<span><i class="${k}"></i>${l}</span>`).join('');
  const credit = `Calcolo delle condizioni con il metodo di <a href="https://www.gripconditions.com/progetto">Grip Conditions</a>. Meteo Open-Meteo. Ore passate con le misure di ${E.checks.meteo.measured.stations} stazioni vicine (dati: MeteoHub – Agenzia ItaliaMeteo, CC BY). Pioggia prevista corretta ×${it(K, 1)} in base alle stazioni. È una stima: non vede alberi, muschio e camini.`;
  const card = `<div class="app-card"><h5>Condizioni della roccia</h5><p class="best">${esc(c.best)}</p>${rows}<div class="legend">${legend}</div><p class="credit">${credit}</p></div>`;
  const howto = `<ol class="howto">
    <li><strong>La frase in grassetto</strong> dice qual è il giorno migliore dei tre e a che ora.</li>
    <li><strong>Una riga per giorno</strong>: oggi, domani, dopodomani. Ogni quadratino è un’ora di luce; quello del 7 va dalle 7 alle 8.</li>
    <li><strong>Il bordo nero</strong> chiude le 3 ore di fila migliori: la finestra del giorno.</li>
    <li><strong>Sotto la striscia</strong> il giudizio del giorno con la sua finestra, oppure «No» se non ci sono 3 ore buone di fila.</li>
    <li><strong>In fondo, in piccolo</strong>, il metodo, da dove vengono i dati e la correzione della pioggia in uso.</li>
  </ol>`;
  return `<div class="card-fig">${card}${howto}</div>`;
}

function legendTable() {
  const rows = [
    ['top', 'Perfetta', 'punteggio da 82 a 100'],
    ['ok', 'Accettabile', 'punteggio da 58 a 81'],
    ['hum', 'Umida', 'umida, condensa o rischio pioggia'],
    ['wet', 'Bagnata', 'piove, roccia bagnata o neve'],
    ['hot', 'Troppo calda', 'roccia al sole troppo calda'],
    ['cold', 'Troppo fredda', 'roccia fredda, gelo o neve'],
    ['wind', 'Troppo vento', 'vento o raffiche forti'],
  ];
  return `<table class="tight legend-t"><tbody>${rows.map(([k, n, t]) => `<tr><td><i class="sw ${k}"></i><strong>${n}</strong></td><td>${t}</td></tr>`).join('')}</tbody></table>`;
}

// ---------------------------------------------------------------- stazioni
function wrap(s, n) {
  const lines = [];
  let cur = '';
  for (const w of s.split(' ')) {
    if (cur && (cur + ' ' + w).length > n) { lines.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  return lines;
}
function textLines(x, y, lines, attrs, lh = 12) {
  return `<text x="${r2(x)}" y="${r2(y)}" ${F} ${attrs}>${lines.map((l, i) => `<tspan x="${r2(x)}" dy="${i ? lh : 0}">${l}</tspan>`).join('')}</text>`;
}

function mapSvg() {
  const W = 680, H = 352, S = 10.2, ox = 226, oy = 177;
  const kx = 111.32 * Math.cos((CENTER.lat * Math.PI) / 180), ky = 110.57;
  const X = lng => ox + (lng - CENTER.lng) * kx * S;
  const Y = lat => oy - (lat - CENTER.lat) * ky * S;
  const o = [];
  const HALO = 'paint-order="stroke" stroke="#fff" stroke-width="3.4" stroke-linejoin="round"';
  // rettangolo di ricerca su MeteoHub
  const bx0 = X(CENTER.lng - 0.16), bx1 = X(CENTER.lng + 0.16), by0 = Y(CENTER.lat + 0.12), by1 = Y(CENTER.lat - 0.12);
  o.push(`<rect x="${r2(bx0)}" y="${r2(by0)}" width="${r2(bx1 - bx0)}" height="${r2(by1 - by0)}" fill="#fafaf9" stroke="#78716c" stroke-width="0.9" stroke-dasharray="1.4 2.6"/>`);
  o.push(`<circle cx="${ox}" cy="${oy}" r="${15 * S}" fill="none" stroke="#a8a29e" stroke-width="1.1"/>`);
  o.push(`<circle cx="${ox}" cy="${oy}" r="${8 * S}" fill="none" stroke="#c2410c" stroke-width="1.1" stroke-dasharray="4 3"/>`);
  const onCircle = (r, deg) => { const a = (deg * Math.PI) / 180; return [ox + r * S * Math.cos(a), oy - r * S * Math.sin(a)]; };
  let [lx, ly] = onCircle(15, 26);
  o.push(`<text x="${r2(lx + 4)}" y="${r2(ly)}" ${F} ${HALO} font-size="9.5" fill="#57534e">15 km</text>`);
  [lx, ly] = onCircle(8, 16);
  o.push(`<text x="${r2(lx + 4)}" y="${r2(ly)}" ${F} ${HALO} font-size="9.5" fill="#9a3412">8 km</text>`);
  // stazioni
  const st = E.stazioni;
  check(st.length === 5 && st.filter(s => s.name.startsWith('S.Gemini')).length === 1, 'stazioni della mappa');
  for (const s of st) o.push(`<circle cx="${r2(X(s.lo))}" cy="${r2(Y(s.la))}" r="3.4" fill="#1c1917" stroke="#fff" stroke-width="1.2"/>`);
  const label = (s, anchor, dx, dy, name, line2) => {
    const x = X(s.lo) + dx, y = Y(s.la) + dy;
    return `<text x="${r2(x)}" y="${r2(y)}" ${F} ${HALO} text-anchor="${anchor}"><tspan font-size="10" font-weight="700" fill="#1c1917">${name}</tspan><tspan x="${r2(x)}" dy="11.5" font-size="9" fill="#57534e">${line2}</tspan></text>`;
  };
  const by = n => st.find(s => s.name === n);
  const l2 = s => `${it(s.km, 1)} km · peso ${pc(s.share)}`;
  o.push(label(by('S.Gemini'), 'end', -9, -2, 'S. Gemini', l2(by('S.Gemini'))));
  o.push(label(by('Terni'), 'start', 8, 1, 'Terni', l2(by('Terni'))));
  o.push(label(by('Castagnacupa'), 'start', 8, -1, 'Castagnacupa', l2(by('Castagnacupa'))));
  o.push(label(by('Narni Scalo'), 'end', -8, 1, 'Narni Scalo', l2(by('Narni Scalo'))));
  o.push(label(by('Casigliano'), 'end', -8, 1, 'Casigliano', l2(by('Casigliano'))));
  // centro
  o.push(`<circle cx="${ox}" cy="${oy}" r="4.6" fill="#fff" stroke="#ea580c" stroke-width="1.7"/><path d="M${ox - 9} ${oy}H${ox + 9}M${ox} ${oy - 9}V${oy + 9}" stroke="#ea580c" stroke-width="1.3"/>`);
  o.push(`<text x="${ox}" y="${oy + 23}" ${F} ${HALO} text-anchor="middle"><tspan font-size="10" font-weight="700" fill="#9a3412">Centro della guida</tspan><tspan x="${ox}" dy="11.5" font-size="9" fill="#57534e">punto del meteo</tspan></text>`);
  // nord e scala
  o.push(`<path d="M28 44 L34 26 L40 44 L34 39 Z" fill="#1c1917"/><text x="34" y="20" ${F} font-size="10" font-weight="700" text-anchor="middle" fill="#1c1917">N</text>`);
  const sb = 5 * S;
  o.push(`<path d="M24 334H${24 + sb}M24 330V338M${24 + sb} 330V338" stroke="#1c1917" stroke-width="1.2"/><text x="${24 + sb / 2}" y="326" ${F} font-size="9" text-anchor="middle" fill="#1c1917">5 km</text>`);
  // legenda
  const LX = 436;
  let ly2 = 30;
  const item = (sym, txt) => {
    const lines = wrap(txt, 44);
    o.push(sym(LX, ly2));
    o.push(textLines(LX + 26, ly2 + 3.5, lines, 'font-size="9.4" fill="#44403c"', 11.6));
    ly2 += lines.length * 11.6 + 13;
  };
  item((x, y) => `<circle cx="${x + 9}" cy="${y}" r="4" fill="#fff" stroke="#ea580c" stroke-width="1.6"/><path d="M${x + 1} ${y}H${x + 17}M${x + 9} ${y - 8}V${y + 8}" stroke="#ea580c" stroke-width="1.2"/>`,
    `Centro della guida (42,6075 N, 12,6065 E): qui si chiede il meteo e qui si portano le misure delle stazioni.`);
  item((x, y) => `<circle cx="${x + 9}" cy="${y}" r="3.4" fill="#1c1917" stroke="#fff" stroke-width="1.2"/>`,
    'Stazione meteo, con la distanza dal centro e il peso nella media della pioggia quando tutte misurano.');
  item((x, y) => `<path d="M${x} ${y}H${x + 18}" stroke="#c2410c" stroke-width="1.3" stroke-dasharray="4 3"/>`,
    `8 km: il modello Open-Meteo entra nella media come una stazione a questa distanza (peso ${pc(E.modello.share)}).`);
  item((x, y) => `<path d="M${x} ${y}H${x + 18}" stroke="#a8a29e" stroke-width="1.3"/>`,
    '15 km: oltre questa distanza una stazione non entra nel calcolo.');
  item((x, y) => `<rect x="${x}" y="${y - 6}" width="18" height="12" fill="#fafaf9" stroke="#78716c" stroke-width="0.9" stroke-dasharray="1.4 2.6"/>`,
    'Rettangolo in cui la guida cerca le stazioni su MeteoHub: ±0,12° di latitudine e ±0,16° di longitudine.');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Mappa delle stazioni meteo intorno al centro della guida">${o.join('')}</svg>`;
}

function stTable() {
  const rows = E.stazioni.map(s => {
    const r = REC.stations.find(x => x.name === s.name);
    check(r, `stazione ${s.name}`);
    const has = k => (r[k] || []).some(x => x !== null && x !== undefined);
    const yes = b => (b ? 'sì' : '—');
    return `<tr><td>${esc(nice(s.name))}</td><td class="n">${s.z} m</td><td class="n">${it(s.km, 1)} km</td><td class="n">${pc(s.share)}</td><td class="c">${yes(has('po'))}</td><td class="c">${yes(has('to'))}</td><td class="c">${yes(has('uo'))}</td><td class="c">${r.suspect ? 'sì' : 'no'}</td></tr>`;
  });
  rows.push(`<tr class="hl"><td>Modello Open-Meteo</td><td class="n">${Z0} m</td><td class="n">8 km*</td><td class="n">${pc(E.modello.share)}</td><td class="c">sì</td><td class="c">sì</td><td class="c">sì</td><td class="c">–</td></tr>`);
  const sum = E.stazioni.reduce((a, s) => a + s.share, 0) + E.modello.share;
  check(near(sum, 1, 1e-9), 'somma dei pesi');
  return `<table class="tight"><caption>Dal file <code>recenti.json</code> del 16 dicembre 2026 alle 11:04 (${REC.hours} ore a partire dal 25 novembre), rifatto con le regole della v. 2.13: San Gemini una volta sola (§6.4) e i minuti mancanti coperti (§6.2). Peso: la parte di ogni stazione nella media della pioggia quando tutte hanno la misura; nelle ore in cui una stazione non ha il dato, il suo peso si divide fra le altre. * Il modello non è un punto vero: entra nella media come se fosse a 8 km. «Sospetta»: segna 0 mm mentre le altre misurano pioggia (§6.4).</caption>
<thead><tr><th>Stazione</th><th class="n">Quota</th><th class="n">Distanza</th><th class="n">Peso</th><th class="c">Pioggia</th><th class="c">Temperatura</th><th class="c">Umidità</th><th class="c">Sospetta</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

// ---------------------------------------------------------------- media pesata (§6.6)
function idwParts() {
  const d = E.idw;
  const wM = 1 / 64;
  const rows = d.rows;
  const ok = x => x !== null && x !== undefined && Number.isFinite(x);
  const same = r => Math.abs(r.z - Z0) <= 300; // §6.6: temperatura e umidità solo da stazioni a quota simile
  const rain = rows.filter(r => ok(r.po)), temp = rows.filter(r => ok(r.to) && same(r)), hum = rows.filter(r => ok(r.td) && same(r));
  const wR = rain.reduce((a, r) => a + r.w, 0) + wM;
  const pNum = rain.reduce((a, r) => a + r.w * r.po, 0) + wM * d.modelK;
  const wT = temp.reduce((a, r) => a + r.w, 0) + wM;
  const tNum = temp.reduce((a, r) => a + r.w * r.tz, 0) + wM * d.modelT;
  const wH = hum.reduce((a, r) => a + r.w, 0) + wM;
  const dNum = hum.reduce((a, r) => a + r.w * r.td, 0) + wM * d.modelTd;
  const Pm = pNum / wR, Tm = tNum / wT, Tdm = dNum / wH;
  check(near(Pm, d.used, 1e-9), `pioggia media ${Pm} ${d.used}`);
  check(near(Tm, d.usedT, 1e-9), 'temperatura media');
  check(near(Math.min(Tdm, Tm), d.usedTd, 1e-9), 'rugiada media');
  check(hum.length === 0 && near(d.usedTd, Math.min(Tm, d.modelTd), 1e-9), 'rugiada del modello');
  const es = T => Math.exp(17.62 * T / (243.12 + T));
  check(near(d.usedRH, 100 * es(d.usedTd) / es(Tm), 1e-6), 'umidità finale');
  check(near(d.modelK, d.modelRaw * K, 1e-9), 'modello corretto');
  const tr = rows.map(r => `<tr><td>${esc(nice(r.name))}</td><td class="n">${it(r.km, 2)}</td><td class="n">${r.z}</td><td class="n">${it(r.w, 4)}</td><td class="n">${ok(r.po) ? it(r.po, 1) : '—'}</td><td class="n">${ok(r.to) ? it(r.to, 1) : '—'}</td><td class="n">${ok(r.tz) && same(r) ? it(r.tz, 2) : ok(r.tz) ? `<s>${it(r.tz, 2)}</s>` : '—'}</td><td class="n">${ok(r.td) && same(r) ? it(r.td, 2) : ok(r.td) ? `<s>${it(r.td, 2)}</s>` : '—'}</td></tr>`);
  tr.push(`<tr class="hl"><td>Modello (pioggia ×${it(K, 1)})</td><td class="n">8*</td><td class="n">${Z0}</td><td class="n">${it(wM, 4)}</td><td class="n">${it(d.modelRaw, 1)} × ${it(K, 1)} = ${it(d.modelK, 2)}</td><td class="n">${it(d.modelT, 1)}</td><td class="n">${it(d.modelT, 2)}</td><td class="n">${it(d.modelTd, 2)}</td></tr>`);
  tr.push(`<tr class="sum"><td>Media pesata</td><td></td><td></td><td></td><td class="n">${it(Pm, 2)}</td><td></td><td class="n">${it(Tm, 2)}</td><td class="n">${it(d.usedTd, 2)}</td></tr>`);
  const table = `<table class="tight"><caption>Pioggia in mm nell’ora, temperature in °C. «T a ${Z0} m» = T + 0,0065 × (quota − ${Z0}); «T<sub>d</sub> a ${Z0} m» = punto di rugiada con la formula di Magnus + 0,002 × (quota − ${Z0}), solo per le stazioni con l’umidità. Barrati: valori di stazioni a più di 300 m di differenza da ${Z0} m, che non entrano nella media (§6.6). * Distanza convenzionale.</caption>
<thead><tr><th>Stazione</th><th class="n">km</th><th class="n">Quota (m)</th><th class="n">Peso <var>w</var></th><th class="n">Pioggia</th><th class="n">T misurata</th><th class="n">T a ${Z0} m</th><th class="n">T<sub>d</sub> a ${Z0} m</th></tr></thead><tbody>${tr.join('')}</tbody></table>`;
  const sg = rows.find(r => r.name === 'S.Gemini');
  check(sg && sg.po === 4.6 && rows.length === 5 && rain.length === 5 && temp.length === 1 && temp[0].name === 'Castagnacupa', 'stazioni dell’esempio');
  const share = wM / wR;
  check(near(share, E.modello.share, 1e-9), 'peso del modello nell’esempio');
  const intro = `Venerdì 11 dicembre, l’ora fra le 7 e le 8: la riga delle 8:00 (ora italiana) di Open-Meteo e, per le stazioni, l’ora che finisce alle 7:00 UTC. In quell’ora tutte e 5 le stazioni hanno la pioggia e la temperatura, solo Terni e Narni Scalo l’umidità; ma per temperatura e umidità conta solo Castagnacupa (${rows.find(r => r.name === 'Castagnacupa').z} m), l’unica a meno di 300 m di differenza da ${Z0} m. A San Gemini mancano le misure dalle 6:51 alle 6:59 UTC: quella delle 7:00 (0,6 mm) copre il buco (§6.2) e l’ora vale ${it(sg.po, 1)} mm.`;
  const after = `Pioggia: ${it(pNum, 4)} / ${it(wR, 4)} = <strong>${it(Pm, 2)} mm</strong>. Il modello, già moltiplicato per ${it(K, 1)}, conta per il ${pc(share)}, come nella tabella del §6.1, perché tutte le stazioni hanno il dato; da solo avrebbe dato ${it(d.modelK, 2)} mm. Temperatura: media di Castagnacupa portata a ${Z0} m e del modello, <strong>${it(Tm, 2)} °C</strong>. Le stazioni con l’umidità (Terni e Narni Scalo) sono in fondovalle: il punto di rugiada resta quello del modello, ${it(d.usedTd, 2)} °C, e l’umidità diventa del <strong>${it(d.usedRH, 0)} %</strong> (il modello dava ${it(d.modelRH, 0)} %).`;
  return { table, intro, after, when: '11 dicembre, fra le 7 e le 8' };
}

// ---------------------------------------------------------------- correzione della pioggia (§7)
function fattore() {
  const f = E.fattore;
  check(f.replica.value === f.value && f.replica.est === f.est, 'replica della correzione');
  const num = f.obs + 20 * f.base, den = f.mod + 20;
  check(near(Math.round((num / den) * 100) / 100, f.est, 1e-9), 'stima della correzione');
  const prev = f.history.at(-2)[1];
  check(near(f.value, Math.min(prev + 0.1, f.est), 1e-9), 'passo di 0,1');
  check(near(RIE.total.obs, f.obs, 1e-9) && near(RIE.total.mod, f.mod, 1e-9) && RIE.total.rainyObs === f.rainy, 'riepilogo e correzione');
  return {
    'f.stations': String(RIE.stations.length), 'f.obs': it(f.obs, 1), 'f.rainy': String(f.rainy), 'f.mod': it(f.mod, 1), 'f.ratio': it(RIE.total.ratio, 2),
    'f.base': it(f.base, 1), 'f.num': it(num, 1), 'f.den': it(den, 1), 'f.est': it(f.est, 2), 'f.prev': it(prev, 1), 'f.value': it(f.value, 1),
    'f.sugg': `×${it(RIE.suggested, Number.isInteger(RIE.suggested) ? 0 : 1)}`,
  };
}
function fattoreCasi() {
  const why = {
    poca: 'resta com’è: meno di 15 mm misurati o meno di 8 ore di pioggia («poca pioggia»)',
    fuori: 'resta com’è: stima fuori dai limiti ×1–×2,5',
  };
  const names = ['Poca pioggia', 'Modello molto scarso', 'Modello quasi giusto'];
  const rows = E.fattoreEsempi.map((x, i) => {
    const r = x.r;
    const est = (x.obs + 20 * x.base) / (x.mod + 20);
    check(near(Math.round(est * 100) / 100, r.est, 1e-9), 'esempio di correzione');
    const txt = r.note ? why[r.note] : r.value > x.base ? 'sale di 0,1 (il massimo in un giorno)' : 'scende di 0,1 (il massimo in un giorno)';
    return `<tr><td>${names[i]}</td><td class="n">${it(x.obs, 0)} mm</td><td class="n">${x.rainy}</td><td class="n">${it(x.mod, 0)} mm</td><td class="n">${it(r.est, 2)}</td><td class="n">${it(x.base, 1)} → <strong>${it(r.value, 1)}</strong></td><td>${txt}</td></tr>`;
  });
  return `<table class="tight"><caption>Tre casi inventati, calcolati con il codice della guida, partendo da ×${it(1.6, 1)}.</caption>
<thead><tr><th>Caso</th><th class="n">∑<var>P</var><sub>mis</sub></th><th class="n">Ore di pioggia</th><th class="n">∑<var>P</var><sub>mod</sub></th><th class="n"><var>k</var><sub>stima</sub></th><th class="n">Correzione</th><th>Perché</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

// ---------------------------------------------------------------- curve dei fattori
function curvesSvg() {
  const W = 700, H = 372, pw = 178, ph = 66, gx = 52, gy = 58, left = 36, top = 26;
  const panels = [
    { t: 'Acqua sulla roccia, calcare (mm)', x: [0, 0.5], ticks: [[0.04, '0,04'], [0.15, '0,15'], [0.3, '0,3'], [0.5, '0,5']], lines: [{ pts: [[0, 1], [0.04, 1], [0.15, 0.5], [0.5, 0]] }] },
    { t: 'Condensa: roccia − rugiada (°C)', x: [-1, 6], ticks: [[0, '0'], [2, '2'], [4, '4'], [6, '6']], lines: [{ pts: [[-1, 0.15], [1.025, 0.15], [4, 1], [6, 1]] }] },
    { t: 'Condensa: umidità dell’aria (%)', x: [50, 100], ticks: [[50, '50'], [75, '75'], [100, '100']], lines: [{ pts: [[50, 1], [75, 1], [100, 0.45]] }] },
    { t: 'Temperatura della roccia (°C)', x: [-8, 40], ticks: [[-4, '−4'], [6, '6'], [14, '14'], [22, '22'], [30, '30'], [38, '38']], lines: [{ pts: [[-8, 0.1], [-4, 0.1], [0, 0.4], [4, 0.9], [6, 1], [14, 1], [22, 0.75], [30, 0.35], [38, 0.1], [40, 0.1]] }] },
    { t: 'Vento medio e raffiche (km/h)', x: [0, 80], ticks: [[0, '0'], [30, '30'], [40, '40'], [50, '50'], [70, '70']], lines: [{ pts: [[0, 1], [30, 1], [50, 0.4], [80, 0.4]], label: 'medio' }, { pts: [[0, 1], [40, 1], [70, 0.2], [80, 0.2]], label: 'raffiche', dash: true }] },
    { t: 'Neve per terra (cm)', x: [0, 30], ticks: [[0, '0'], [3, '3'], [10, '10'], [20, '20'], [30, '30']], lines: [{ pts: [[0, 1], [3, 1], [3, 0.5], [20, 0.1], [30, 0.1]] }] },
    { t: 'Pioggia nell’ora (mm)', x: [0, 0.5], ticks: [[0, '0'], [0.2, '0,2'], [0.5, '0,5']], lines: [{ pts: [[0, 1], [0.2, 0.3], [0.5, 0.3]] }] },
    { t: 'Aderenza: temperatura roccia (°C)', x: [-8, 40], ticks: [[-5, '−5'], [4, '4'], [12, '12'], [24, '24'], [38, '38']], lines: [{ pts: [[-8, 0.55], [-5, 0.55], [0, 0.85], [4, 1], [12, 1], [18, 0.8], [24, 0.55], [30, 0.3], [38, 0.1], [40, 0.1]] }] },
    { t: 'Aderenza: evaporazione (mm/h)', x: [0, 0.25], ticks: [[0, '0'], [0.06, '0,06'], [0.12, '0,12'], [0.2, '0,2']], lines: [{ pts: [[0, 0.35], [0.02, 0.5], [0.06, 0.75], [0.12, 0.95], [0.2, 1], [0.25, 1]] }] },
  ];
  const o = [];
  panels.forEach((p, i) => {
    const c = i % 3, r = Math.floor(i / 3);
    const x0 = left + c * (pw + gx), y0 = top + r * (ph + gy);
    const X = val => x0 + ((val - p.x[0]) / (p.x[1] - p.x[0])) * pw;
    const Y = val => y0 + ph - val * ph;
    o.push(`<text x="${x0 - 22}" y="${y0 - 11}" ${F} font-size="10" font-weight="700" fill="#1c1917">${p.t}</text>`);
    for (const g of [0, 0.5, 1]) {
      o.push(`<path d="M${x0} ${r2(Y(g))}H${x0 + pw}" stroke="${g === 0 ? '#a8a29e' : '#e7e5e4'}" stroke-width="${g === 0 ? 0.9 : 0.7}"/>`);
      o.push(`<text x="${x0 - 5}" y="${r2(Y(g) + 3)}" ${F} font-size="8.6" text-anchor="end" fill="#78716c">${g === 0.5 ? '0,5' : g}</text>`);
    }
    for (const [tv, tl] of p.ticks) {
      o.push(`<path d="M${r2(X(tv))} ${y0 + ph}V${y0 + ph + 3}" stroke="#a8a29e" stroke-width="0.8"/>`);
      o.push(`<text x="${r2(X(tv))}" y="${y0 + ph + 13}" ${F} font-size="8.6" text-anchor="middle" fill="#57534e">${tl}</text>`);
    }
    p.lines.forEach((ln, j) => {
      const pts = ln.pts.map(([a, b]) => `${r2(X(a))},${r2(Y(b))}`).join(' ');
      o.push(`<polyline points="${pts}" fill="none" stroke="${j ? '#57534e' : '#c2410c'}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"${ln.dash ? ' stroke-dasharray="4 2.6"' : ''}/>`);
      if (ln.label) {
        const [ex, ey] = ln.pts.at(-1);
        o.push(`<text x="${r2(X(ex) + 4)}" y="${r2(Y(ey) + 3)}" ${F} font-size="8.6" fill="#44403c">${ln.label}</text>`);
      }
    });
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Curve dei fattori e dell’aderenza">${o.join('')}</svg>`;
}

// ---------------------------------------------------------------- il caso reale (§10)
function casoSvg() {
  const G = E.grafico;
  // 143 ore: l'ora 23–24 del 15 dicembre è nella riga delle 0:00 del 16, fuori dal meteo scaricato (è notte)
  check(G.length === 143 && G[0].date === '2026-12-10' && G[0].hour === 0 && G.at(-1).date === '2026-12-15' && G.at(-1).hour === 22, 'ore del grafico');
  const W = 700, x0 = 48, x1 = 604, n = 144, w = (x1 - x0) / n;
  const X = t => x0 + t * w; // t: ore dalle 0 del 10 dicembre
  const P1 = { y: 42, h: 56, max: 4 }, P2 = { y: 128, h: 78, max: 0.5 }, P3 = { y: 236, h: 96, min: -4, max: 24 };
  const SY = 352, SH = 10, SG = 4;
  const Y1 = val => P1.y + P1.h - (val / P1.max) * P1.h;
  const Y2 = val => P2.y + P2.h - (Math.min(val, P2.max) / P2.max) * P2.h;
  const Y3 = val => P3.y + P3.h - ((val - P3.min) / (P3.max - P3.min)) * P3.h;
  const o = [];
  // notte
  const runs = [];
  G.forEach((h, i) => { if (!h.daylight) { const l = runs.at(-1); if (l && l[1] === i) l[1] = i + 1; else runs.push([i, i + 1]); } });
  if (runs.at(-1)?.[1] === G.length) runs.at(-1)[1] = n; // l'ultima ora (23–24 del 15) è notte
  for (const p of [P1, P2, P3]) for (const [a, b] of runs) o.push(`<rect x="${r2(X(a))}" y="${p.y}" width="${r2(X(b) - X(a))}" height="${p.h}" fill="#f1f0ee"/>`);
  // griglie e assi
  const grid = (p, Y, ticks, fmt) => {
    for (const t of ticks) {
      o.push(`<path d="M${x0} ${r2(Y(t))}H${x1}" stroke="#e7e5e4" stroke-width="0.7"/>`);
      o.push(`<text x="${x0 - 5}" y="${r2(Y(t) + 3)}" ${F} font-size="8.6" text-anchor="end" fill="#78716c">${fmt(t)}</text>`);
    }
    o.push(`<path d="M${x0} ${p.y + p.h}H${x1}" stroke="#a8a29e" stroke-width="0.9"/>`);
  };
  grid(P1, Y1, [0, 2, 4], t => it(t, 0));
  grid(P2, Y2, [0, 0.25, 0.5], t => (t === 0 ? '0' : it(t, 2)));
  grid(P3, Y3, [0, 10, 20], t => it(t, 0));
  for (let d = 1; d < 6; d++) for (const p of [P1, P2, P3]) o.push(`<path d="M${r2(X(24 * d))} ${p.y}V${p.y + p.h}" stroke="#a8a29e" stroke-width="0.7"/>`);
  const title = (p, s) => o.push(`<text x="${x0 - 30}" y="${p.y - 8}" ${F} font-size="9.8" font-weight="700" fill="#1c1917">${s}</text>`);
  title(P1, 'Pioggia nell’ora (mm)');
  title(P2, 'Acqua sulla roccia (mm)');
  title(P3, 'Temperatura (°C)');
  // pioggia: barre (usata) e trattini (modello ×k); la riga h è la pioggia fra h−1 e h
  G.forEach((h, i) => {
    if (i === 0) return;
    if (h.pUsed > 0.004) o.push(`<rect x="${r2(X(i - 1) + 0.35)}" y="${r2(Y1(h.pUsed))}" width="${r2(w - 0.7)}" height="${r2(P1.y + P1.h - Y1(h.pUsed))}" fill="#475569"/>`);
    if (h.pModelK > 0) o.push(`<path d="M${r2(X(i - 1))} ${r2(Y1(h.pModelK))}H${r2(X(i))}" stroke="#ea580c" stroke-width="1.8"/>`);
  });
  // acqua: soglie del calcare e due pareti
  for (const [t, s] of [[0.04, 'asciutta sotto 0,04'], [0.15, 'bagnata da 0,15']]) {
    o.push(`<path d="M${x0} ${r2(Y2(t))}H${x1}" stroke="#78716c" stroke-width="0.8" stroke-dasharray="3 2.4"/>`);
    o.push(`<text x="${x1 + 4}" y="${r2(Y2(t) + 3)}" ${F} font-size="8.4" fill="#57534e">${s}</text>`);
  }
  const line = (vals, Y, color, width, dash) => o.push(`<polyline points="${vals.map((val, i) => `${r2(X(i))},${r2(Y(val))}`).join(' ')}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`);
  const SUD = '#f47230', NORD = '#257de0';
  line(G.map(h => h.nord.wet), Y2, NORD, 1.6);
  line(G.map(h => h.sud.wet), Y2, SUD, 1.6);
  line(G.map(h => h.T), Y3, '#78716c', 1.2, '3 2');
  line(G.map(h => h.nord.rockT), Y3, NORD, 1.6);
  line(G.map(h => h.sud.rockT), Y3, SUD, 1.6);
  // strisce delle ore di luce
  const dates = [...new Set(G.map(h => h.date))];
  [['sud', 'Sud'], ['nord', 'Nord']].forEach(([wall, lab], k) => {
    const y = SY + k * (SH + SG);
    o.push(`<text x="${x0 - 5}" y="${y + 8}" ${F} font-size="9" font-weight="700" text-anchor="end" fill="#1c1917">${lab}</text>`);
    G.forEach((h, i) => { if (h.daylight) o.push(`<rect x="${r2(X(i) + 0.3)}" y="${y}" width="${r2(w - 0.6)}" height="${SH}" rx="1" fill="${KIND_COLOR[h[wall].kind]}"/>`); });
    E.giorni[wall].forEach(g => {
      if (!g.window || g.verdict === 'no') return;
      const d = dates.indexOf(g.date);
      o.push(`<rect x="${r2(X(24 * d + g.window.from))}" y="${y - 0.6}" width="${r2(X(24 * d + g.window.to) - X(24 * d + g.window.from))}" height="${SH + 1.2}" rx="1.2" fill="none" stroke="#1c1917" stroke-width="1.3"/>`);
    });
  });
  dates.forEach((d, i) => o.push(`<text x="${r2(X(24 * i + 12))}" y="${SY + 2 * SH + SG + 14}" ${F} font-size="9.6" font-weight="600" text-anchor="middle" fill="#1c1917">${dayLong(d)}</text>`));
  // legenda in alto
  let lx = x0 - 30;
  const ly = 14;
  const leg = (sym, s) => { o.push(sym(lx, ly)); o.push(`<text x="${lx + 22}" y="${ly + 3.2}" ${F} font-size="9.2" fill="#1c1917">${s}</text>`); lx += 22 + s.length * 5.1 + 16; };
  leg((x, y) => `<path d="M${x} ${y}H${x + 16}" stroke="${SUD}" stroke-width="2"/>`, 'parete a sud');
  leg((x, y) => `<path d="M${x} ${y}H${x + 16}" stroke="${NORD}" stroke-width="2"/>`, 'parete a nord');
  leg((x, y) => `<path d="M${x} ${y}H${x + 16}" stroke="#78716c" stroke-width="1.4" stroke-dasharray="3 2"/>`, 'aria a 600 m');
  leg((x, y) => `<rect x="${x + 4}" y="${y - 5}" width="8" height="10" fill="#475569"/>`, 'pioggia usata');
  leg((x, y) => `<path d="M${x + 3} ${y}H${x + 13}" stroke="#ea580c" stroke-width="2.2"/>`, `modello ×${it(K, 1)}`);
  // colori delle ore presenti
  const used = new Set(G.flatMap(h => (h.daylight ? [h.sud.kind, h.nord.kind] : [])));
  let kx = x0;
  const ky = SY + 2 * SH + SG + 32;
  for (const [k, l] of Object.entries(KINDS)) {
    if (!used.has(k)) continue;
    o.push(`<rect x="${kx}" y="${ky - 7.5}" width="9" height="9" rx="1.5" fill="${KIND_COLOR[k]}"/><text x="${kx + 13}" y="${ky}" ${F} font-size="8.8" fill="#44403c">${l}</text>`);
    kx += 13 + l.length * 4.9 + 14;
  }
  o.push(`<rect x="${kx}" y="${ky - 7.5}" width="18" height="9" rx="1.5" fill="none" stroke="#1c1917" stroke-width="1.3"/><text x="${kx + 22}" y="${ky}" ${F} font-size="8.8" fill="#44403c">finestra del giorno</text>`);
  const H = ky + 8;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Pioggia, acqua sulla roccia, temperature e strisce delle ore dal 10 al 15 dicembre 2026">${o.join('')}</svg>`;
}

function giorniTable() {
  const dry = g => (g.allDry ? 'tutto il giorno' : g.dryFrom != null ? `dalle ${g.dryFrom}` : g.dryUntil != null ? `fino alle ${g.dryUntil}` : 'no');
  const rows = [];
  E.giorni.sud.forEach((s, i) => {
    const nrd = E.giorni.nord[i];
    check(s.date === nrd.date, 'date dei giorni');
    [['Sud', s], ['Nord', nrd]].forEach(([lab, g], k) => {
      const good = g.window && g.verdict !== 'no';
      rows.push(`<tr${k ? '' : ' class="first"'}>${k ? '' : `<td rowspan="2"><strong>${dayShort(g.date)}</strong></td>`}<td>${lab}</td><td>${g.verdict === 'no' ? 'No' : `<strong>${VERDICT[g.verdict]}</strong>`}</td><td class="n">${good ? `${g.window.from}–${g.window.to}` : '—'}</td><td class="n">${good ? g.score : '—'}</td><td>${g.limitText || '—'}</td><td>${dry(g)}</td><td class="n">${g.grip.value} alle ${g.grip.hour}</td></tr>`);
    });
  });
  return `<table class="tight"><caption>Le due pareti di prova con il calcolo della guida. Punti: media delle 3 ore della finestra. «Fattore più basso»: per i giorni buoni quello che toglie di più nella finestra, per i giorni No quello più basso nelle ore di luce (§9.1). Aderenza: la più alta del giorno e la sua ora.</caption>
<thead><tr><th>Giorno</th><th>Parete</th><th>Giudizio</th><th class="n">Finestra</th><th class="n">Punti</th><th>Fattore più basso</th><th>Asciutta</th><th class="n">Aderenza</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

function pioggia() {
  const p = E.pioggia11;
  const day = d => E.grafico.filter(h => h.date === d).reduce((a, h) => a + h.pUsed, 0);
  check(near(day('2026-12-11'), p.used, 1e-9), 'pioggia dell’11');
  const by = n => p.stazioni.filter(s => s.name.startsWith(n));
  const sg = by('S.Gemini');
  check(sg.length === 1, 'San Gemini una volta');
  const mm = n => it(by(n)[0].mm, 1);
  return {
    'p11.used': it(p.used, 1), 'p11.model': it(p.modelRaw, 1), 'p11.modelK': it(p.modelK, 1),
    'p11.list': `Terni ${mm('Terni')} mm, Narni Scalo ${mm('Narni Scalo')}, San Gemini ${it(sg[0].mm, 1)}, Casigliano ${mm('Casigliano')}, Castagnacupa ${mm('Castagnacupa')}`,
    'p13.used': it(day('2026-12-13'), 1),
    ...casoChecks(),
  };
}

// I fatti del caso scritti a mano nel capitolo 10: se il calcolo cambia, la stampa si ferma.
function casoChecks() {
  const G = E.grafico, at = d => G.filter(h => h.date === d), light = d => at(d).filter(h => h.daylight);
  const rainy = at('2026-12-11').filter(h => h.pUsed >= 0.2).map(h => h.hour);
  check(rainy.join() === '5,6,7,8,9', 'l’11 piove fra le 5 e le 10');
  check(Math.max(...at('2026-12-11').map(h => h.sud.wet)) === 0.5 && Math.max(...at('2026-12-11').map(h => h.nord.wet)) === 0.5, 'l’11 le due pareti a 0,5 mm');
  const sud12 = E.giorni.sud[2], nord12 = E.giorni.nord[2], nord13 = E.giorni.nord[3], sud14 = E.giorni.sud[4];
  check(sud12.date === '2026-12-12' && sud12.verdict === 'perfect' && sud12.window.from === 10 && sud12.window.to === 13 && sud12.dryFrom === 10, 'sud il 12');
  check(light('2026-12-12').every(h => (h.hour < 10 ? h.sud.kind === 'wet' : h.sud.kind === 'top')), 'striscia sud del 12');
  check(light('2026-12-12').every(h => (h.hour < 12 ? h.nord.kind === 'wet' : h.hour < 14 ? h.nord.kind === 'hum' : h.nord.kind === 'top')) && light('2026-12-12').at(-1).hour === 16, 'nord il 12: bagnata fino alle 12, umida fino alle 14');
  check(nord12.verdict === 'perfect' && nord12.window.from === 14 && nord12.window.to === 17 && nord12.dryFrom === 14, 'nord il 12');
  check(nord13.date === '2026-12-13' && nord13.verdict === 'perfect' && nord13.window.from === 11 && nord13.window.to === 14 && nord13.allDry, 'nord il 13');
  check(sud14.date === '2026-12-14' && sud14.verdict === 'perfect' && sud14.window.from === 14 && sud14.window.to === 17 && sud14.dryFrom === 11, 'sud il 14');
  check(E.giorni.nord[4].verdict === 'no' && E.giorni.nord[4].limitText === 'roccia bagnata' && E.giorni.nord[5].verdict === 'no' && E.giorni.nord[5].limitText === 'condensa e umidità', 'nord il 14 e il 15');
  const days = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15'];
  check(Math.max(...days.flatMap(d => at(d).map(h => h.nord.rockT))) < 8.5, 'nord intorno agli 8 °C');
  check(at('2026-12-13').filter(h => h.pUsed > 0).map(h => h.hour).join() === '19,20,21,22,23', 'il 13 piove la sera');
  const d12 = at('2026-12-12');
  return {
    'c12.rock': String(Math.round(Math.max(...d12.map(h => h.sud.rockT)))),
    'c12.air': String(Math.round(Math.max(...d12.map(h => h.T)))),
  };
}

// ---------------------------------------------------------------- prova del punto di partenza (appendice D)
function partenza() {
  const P = JSON.parse(fs.readFileSync(path.join(__dirname, 'dati/partenza.json'), 'utf8'));
  const all = ['sud', 'nord'].flatMap(w => ['asciutta', 'piena', 'piu5', 'meno5'].map(k => ({ k, ...P[w][k] })));
  const store = all.filter(r => r.k === 'asciutta' || r.k === 'piena'), dT = all.filter(r => r.k === 'piu5' || r.k === 'meno5');
  check(store.every(r => r.caso_ore_diverse === 0 && r.caso_giudizio_o_finestra_diversi === 0 && r.caso_max_diff_roccia < 0.01), 'partenza: acqua');
  const mx = (list, k) => Math.max(...list.map(r => r[k]));
  const changed = ['sud', 'nord'].flatMap(w => ['piu5', 'meno5'].flatMap(k => (P[w][k].caso_giorni_cambiati || []).map(c => ({ w, k, ...c }))));
  const say = x => (x.verdict === 'no' ? 'No' : `${VERDICT[x.verdict].toLowerCase()} dalle ${x.window.from} alle ${x.window.to}`);
  check(changed.length === 2 && changed.every(c => c.w === 'nord'), 'partenza: due giorni della parete nord');
  const txt = changed.map(c => `il ${dayShort(c.date)} (${c.k === 'piu5' ? '+5' : `${MINUS}5`} °C) passa da ${say(c.prima)} a ${say(c.dopo)}`).join('; ');
  return {
    'pz.store': it(mx(store, 'caso_max_diff_roccia'), 3), 'pz.dT': it(mx(dT, 'caso_max_diff_roccia'), 2), 'pz.changed': txt,
    'pz.hours': String(dT.reduce((a, r) => a + r.caso_ore_diverse, 0)),
  };
}

// ---------------------------------------------------------------- frasi d'esempio (§9.2), dal calcolo vero
function frasi() {
  const r12 = E.reasons12.reasons, r14 = E.reasons14n.reasons;
  const dry = r12.find(r => r.title.startsWith('Asciutta dalle'));
  const perf = r12.find(r => r.title.startsWith('Condizioni perfette'));
  const wet = r14.find(r => r.title === 'Roccia bagnata');
  check(dry && perf && wet, 'frasi del calcolo');
  const head = dry.text.replace(/: prima non è ancora asciutta\.$/, '');
  check(head !== dry.text && /^\d+,\d mm di pioggia nei tre giorni prima, l’ultima ieri alle \d+$/.test(head), 'frase della pioggia');
  // nel caso di dicembre nessun giorno è solo accettabile: la frase si mostra con le parti variabili
  const okDay = [...E.giorni.sud, ...E.giorni.nord].find(g => g.verdict === 'ok');
  const gw = x => (x >= 80 ? 'ottima' : x >= 60 ? 'buona' : x >= 40 ? 'discreta' : x >= 20 ? 'scarsa' : 'nulla');
  return {
    'fr.allDry': `${head}: ormai è asciutta.`,
    'fr.dryTitle': dry.title, 'fr.dry': dry.text,
    'fr.wet': wet.text,
    'fr.perfTitle': perf.title, 'fr.perf': perf.text,
    'fr.okTitle': okDay ? `Condizioni accettabili dalle ${okDay.window.from} alle ${okDay.window.to}` : 'Condizioni accettabili dalle <var>h</var> alle <var>h</var> + 3',
    'fr.ok': okDay ? `Il limite: ${okDay.limitText}. Aderenza ${gw(okDay.grip.value)}.` : 'Il limite: <var>fattore più basso</var> (per esempio «condensa e umidità»). Aderenza <var>livello</var>.',
    'st.n': String(E.checks.meteo.measured.stations),
    'mod.share': pc(E.modello.share),
  };
}

// ---------------------------------------------------------------- un'ora passo per passo (§11)
function oraTable() {
  const o = E.ora, tr = o.trace, h = o.input, c = o.centre, m = o.model, s = o.sun;
  const RAD = Math.PI / 180;
  const SIGMA = 5.670374e-8, EPS = 0.95, LAMBDA = 2.45e6;
  const rock = { inertia: 2290, absorb: 0.6, film: 0.3, pores: 0.2, dryAt: 0.04, wetAt: 0.15 };
  const elev = 600, dz = elev - Z0;
  check(o.date === '2026-12-12' && o.hour === 9 && o.utc === '2026-12-12T09:00:00.000Z', 'ora dell’esempio');
  const H = o.hour; // quadratino H–(H+1): riga delle H+1 ora italiana, H:00 UTC
  const gw = x => (x >= 80 ? 'ottima' : x >= 60 ? 'buona' : x >= 40 ? 'discreta' : x >= 20 ? 'scarsa' : 'nulla');
  // controlli: i numeri della tabella si ricavano dalle formule del documento
  check(near(h.T, c.T - 0.0065 * dz, 1e-9) && near(h.Td, Math.min(c.Td, h.T), 1e-9) && near(h.RH, (100 * es(h.Td)) / es(h.T), 1e-9), 'meteo a 600 m');
  const sinZ = Math.sqrt(1 - s.cosZ ** 2), cosAz = Math.cos((s.az - 180) * RAD);
  check(near(tr.irr.beam, h.dni * sinZ * cosAz, 1e-9), 'luce diretta');
  check(near(tr.irr.diffuse, h.dhi / 2, 1e-9) && near(tr.irr.reflected, h.ghi * 0.2 / 2, 1e-9), 'diffusa e riflessa');
  check(near(tr.sunIn, rock.absorb * tr.irr.total, 1e-9), 'luce assorbita');
  const ea = es(h.T) * (h.RH / 100);
  check(near(tr.ea, ea, 1e-9), 'pressione del vapore');
  const fu = 2.626 + 1.381 * (h.wind / 3.6) * 0.748;
  check(near(tr.fu, fu, 1e-9), 'funzione del vento');
  const gamma = 0.000665 * 101.3 * ((293 - 0.0065 * elev) / 293) ** 5.26;
  const TK = h.T + 273.15;
  const hA = (LAMBDA * gamma * fu) / 86400, hB = 4 * EPS * SIGMA * TK ** 3;
  check(near(tr.hT, hA + hB, 1e-9), 'scambio di calore');
  const sky = EPS * 0.5 * SIGMA * TK ** 4 * Math.max(0, 0.34 - 0.14 * Math.sqrt(ea)) * (1 - h.cloud / 100);
  check(near(tr.skyLoss, sky, 1e-9), 'perdita verso il cielo');
  const c1 = (2 * Math.sqrt(Math.PI)) / (rock.inertia * Math.sqrt(86400)), c2 = (2 * Math.PI) / 86400, dt = 600;
  const den = 1 + dt * (c1 * tr.hT + c2);
  const run = lat => { const q = c1 * (tr.sunIn - tr.skyLoss - lat + tr.hT * h.T) + c2 * tr.deep0; let t = tr.Ts0; const st = []; for (let k = 0; k < 6; k++) { t = (t + dt * q) / den; st.push(t); } return st; };
  const s1 = run(0), s2 = run(tr.latent);
  check(near(s1[5], tr.T1a, 1e-9) && near(s2[5], tr.T1, 1e-9), 'passi della roccia');
  check(near(o.prev.rockT, tr.Ts0, 1e-12) && near(o.prev.wet, tr.store0, 1e-12), 'ora prima');
  const drip = tr.seep0 * (1 - Math.exp(-1 / 20));
  check(near(drip, tr.drip, 1e-9), 'goccia delle colate');
  const avail = tr.store0 + drip;
  const pot1 = (fu * (es(tr.T1a) - ea)) / 24, pot2 = (fu * (es(tr.T1) - ea)) / 24;
  check(near(pot1, tr.pot1, 1e-9) && near(pot2, tr.pot, 1e-9) && tr.kp === 1 && avail > rock.pores, 'evaporazione');
  check(near(tr.latent, (LAMBDA * tr.evap1) / 3600, 1e-9), 'calore latente');
  const deep = tr.deep0 + (tr.T1 - tr.deep0) / 72;
  check(near(deep, tr.deep, 1e-9), 'temperatura profonda');
  const over = Math.max(0, tr.store0 + tr.rIn - tr.evap - tr.cap);
  const store = Math.min(tr.cap, Math.max(0, tr.store0 + tr.rIn + drip - tr.evap));
  check(over === 0 && near(store, tr.store, 1e-9) && near(tr.seep, tr.seep0 - drip, 1e-9), 'acqua sulla roccia');
  const fWet = curve(store, [[0.04, 1], [0.15, 0.5], [0.5, 0]]);
  check(near(fWet, tr.f.wet, 1e-9) && near(tr.f.rain, 1 - (0.7 * h.precip) / 0.2, 1e-9), 'fattori');
  check(h.cloud === 0 && tr.f.cond === 1 && tr.f.temp === 1 && tr.f.wind === 1 && tr.f.frost === 1 && tr.f.snow === 1, 'fattori a 1');
  const state = store < rock.dryAt ? 'asciutta' : store < rock.wetAt ? 'umida' : 'bagnata';
  const mean = tr.sum / 7;
  const rawX = 100 * (0.65 * tr.f.wet + 0.35 * mean);
  check(Math.round(rawX) === tr.raw && tr.score === tr.raw && tr.score >= 58 && tr.score < 82 && tr.verdict === 'no' && tr.blocked && state === 'bagnata', 'punteggio');
  check(E.card.days[0].strip.find(x => x.hour === H + 1).kind === 'top', 'ora dopo l’esempio');
  const airEvap = (fu * (es(h.T) - ea)) / 24;
  const gT = curve(tr.T1, [[-5, 0.55], [0, 0.85], [4, 1], [12, 1], [18, 0.8], [24, 0.55], [30, 0.3], [38, 0.1]]);
  const gE = curve(airEvap, [[0, 0.35], [0.02, 0.5], [0.06, 0.75], [0.12, 0.95], [0.2, 1]]);
  const gripX = 100 * tr.f.wet * tr.f.rain * gT ** 0.6 * gE ** 0.4;
  check(Math.round(gripX) === tr.grip && near(airEvap, tr.airEvap, 1e-9), 'aderenza');
  check(o.app.kind === 'wet' && o.app.wetState === 'bagnata' && o.app.verdict === 'no' && o.app.score === tr.score && o.app.grip === tr.grip, 'risultato dell’app');
  const hrMin = (s.hr * 60 + s.eq + 4 * CENTER.lng) / 4 - 180;
  check(near(hrMin, s.ha, 1e-9), 'angolo orario');

  const g = t => `<tr class="g"><td colspan="3">${t}</td></tr>`;
  const nb = t => t.replace(/(\d) (%|°C|°|mm|km\/h|W\/m²|m|kPa|rad|min)(?=$|[ ·;:,)<])/g, '$1\u00a0$2');
  const row = (a, b, cc) => `<tr><td>${a}</td><td>${b}</td><td class="n">${nb(cc)}</td></tr>`;
  const arrow = list => list.map(x => it(x, 2)).join(' → ');
  const rows = [
    g(`Il meteo dell’ora (riga delle ${H + 1}:00 del 12 dicembre, quadratino ${H}–${H + 1})`),
    row(`Modello nel punto del meteo (${Z0} m)`, `Open-Meteo: ${v('T')}, ${v('RH')}, ${sub('T', 'd')}, pioggia`, `${it(m.T, 1)} °C · ${it(m.RH, 0)} % · ${it(m.Td, 1)} °C · ${it(m.precip, 0)} mm`),
    row('Con le stazioni (§6.6)', 'media pesata delle stazioni e del modello: ora già passata, misure vere', `${it(c.T, 2)} °C · ${it(c.RH, 1)} % · ${it(c.Td, 2)} °C · ${it(c.precip, 4)} mm`),
    row('Alla quota della parete (§8.3)', `${v('dz')} = 600 − ${Z0} = ${it(dz, 0)} m; ${v('T')} = ${it(c.T, 2)} + 0,0065 × ${-dz}; ${sub('T', 'd')} = min(${it(c.Td, 2)}; ${v('T')}); ${v('RH')} = 100 · ${sub('e', 's')}(${sub('T', 'd')}) / ${sub('e', 's')}(${v('T')})`, `${it(h.T, 2)} °C · ${it(h.RH, 1)} % · ${it(h.Td, 2)} °C`),
    row('Il resto, sempre dal modello', `vento ${v('u')} e raffiche da ${h.windDir}°; nuvole ${v('N')}; luce globale ${v('G')}, diretta ${sub('D', 'n')}, diffusa ${sub('D', 'd')}; zero termico; probabilità di pioggia; neve`, `${it(h.wind, 1)} e ${it(h.gust, 1)} km/h · ${h.cloud} % · ${it(h.ghi, 0)}, ${it(h.dni, 1)}, ${it(h.dhi, 0)} W/m² · ${h.fl} m · ${h.pp} % · 0`),
    g('Il sole (§8.4)'),
    row('Giorno dell’anno, ora UTC', `a metà dell’ora: ${String(H).padStart(2, '0')}:00 UTC − 30 minuti`, `${v('n')} = ${s.doy}; ${it(s.hr, 1)}`),
    row('Angolo del giorno', `${v('g')} = 2π/365 · (${s.doy} − 1 + (${it(s.hr, 1)} − 12)/24)`, `${it(s.g, 4)} rad`),
    row('Equazione del tempo, declinazione', 'formule di Spencer (§8.4)', `${it(s.eq, 3)} min; ${it(s.decl, 3)}°`),
    row('Angolo orario', `(${it(s.hr, 1)} · 60 + ${it(s.eq, 3)} + 4 · ${it(CENTER.lng, 4)}) / 4 − 180`, `${it(s.ha, 3)}°`),
    row('Altezza e azimut del sole', `cos ${v('Z')} = sin ${v('φ')} sin ${v('δ')} + cos ${v('φ')} cos ${v('δ')} cos ${v('h')}`, `cos ${v('Z')} = ${it(s.cosZ, 5)}: altezza ${it(s.elev, 2)}°, azimut ${it(s.az, 2)}°`),
    g('Il sole sulla parete (sud, verticale: <span class="nc"><var>α</var><sub>p</sub> = 180°, <var>β</var> = 90°</span>)'),
    row('Luce diretta', `${it(h.dni, 1)} × (cos ${v('Z')} · cos 90° + sin ${v('Z')} · sin 90° · cos(${it(s.az, 2)}° − 180°)) = ${it(h.dni, 1)} × ${it(sinZ, 4)} × ${it(cosAz, 4)}`, `${it(tr.irr.beam, 2)} W/m²`),
    row('Diffusa e riflessa', `${it(h.dhi, 0)} × (1 + cos 90°)/2 &nbsp;e&nbsp; ${it(h.ghi, 0)} × 0,2 × (1 − cos 90°)/2`, `${it(tr.irr.diffuse, 2)} + ${it(tr.irr.reflected, 2)} W/m²`),
    row(`Assorbita dalla roccia, ${sub('Q', 'sole')}`, `0,6 × (${it(tr.irr.beam, 2)} + ${it(tr.irr.diffuse, 2)} + ${it(tr.irr.reflected, 2)}) = 0,6 × ${it(tr.irr.total, 2)}`, `${it(tr.sunIn, 2)} W/m²`),
    g('Gli scambi con l’aria (§8.5)'),
    row(`Pressione del vapore ${sub('e', 'a')}`, `${sub('e', 's')}(${it(h.T, 2)}) × ${it(h.RH, 1)}/100 = ${it(es(h.T), 4)} × ${it(h.RH / 100, 4)}`, `${it(ea, 4)} kPa`),
    row(`Funzione del vento ${v('f')}(${v('u')})`, `2,626 + 1,381 × (${it(h.wind, 1)}/3,6) × 0,748`, it(fu, 4)),
    row(`Costante psicrometrica ${v('γ')} a 600 m`, '0,000665 × 101,3 × ((293 − 0,0065 × 600)/293)<sup>5,26</sup>', `${it(gamma, 5)} kPa/°C`),
    row(`Scambio di calore ${sub('h', 'T')}`, `2,45·10<sup>6</sup> × ${it(gamma, 5)} × ${it(fu, 4)} / 86400 + 4 × 0,95 × ${v('σ')} × ${it(TK, 2)}<sup>3</sup> = ${it(hA, 3)} + ${it(hB, 3)}`, `${it(tr.hT, 3)} W m<sup>${MINUS}2</sup> K<sup>${MINUS}1</sup>`),
    row(`Perdita verso il cielo ${sub('Q', 'cielo')}`, `0,95 × (1 + cos 90°)/2 × ${v('σ')} × ${it(TK, 2)}<sup>4</sup> × (0,34 − 0,14 √${it(ea, 4)}) × (1 − 0/100)`, `${it(tr.skyLoss, 2)} W/m²`),
    g('La temperatura della roccia (§8.5)'),
    row(`Partenza: la roccia alle ${H}`, `superficie ${sub('T', 's')}; roccia profonda ${sub('T', 'p')}`, `${it(tr.Ts0, 2)} °C; ${it(tr.deep0, 3)} °C`),
    row('Costanti del calcare', `${sub('c', '1')} = 2√π / (2290 √86400); ${sub('c', '2')} = 2π/86400; 6 passi di 600 s`, `${sci(c1, 4)}; ${sci(c2, 4)}`),
    row('Primo calcolo, senza evaporazione', `${v('T')} ← (${v('T')} + 600 ${v('q')}) / (1 + 600 (${sub('c', '1')} ${sub('h', 'T')} + ${sub('c', '2')})), 6 volte: ${arrow(s1)}`, `${it(tr.T1a, 2)} °C`),
    g('L’acqua sulla roccia (§8.6)'),
    row(`Partenza: l’acqua alle ${H}`, `sulla roccia ${v('W')}; nella riserva delle colate ${v('S')}`, `${it(tr.store0, 4)}; ${it(tr.seep0, 4)} mm`),
    row('Goccia dalle colate', `${it(tr.seep0, 4)} × (1 − e<sup>${MINUS}1/20</sup>); la riserva scende a ${it(tr.seep0 - drip, 4)}`, `${it(drip, 4)} mm`),
    row('Acqua che può evaporare', `${it(tr.store0, 4)} + ${it(drip, 4)}`, `${it(avail, 4)} mm`),
    row('Evaporazione possibile (1)', `${it(fu, 4)} × (${sub('e', 's')}(${it(tr.T1a, 2)}) − ${it(ea, 4)}) / 24; ${sub('k', 'p')} = 1 perché ${it(avail, 4)} &gt; pori 0,2`, `${it(pot1, 4)} mm`),
    row(`Calore portato via, ${sub('Q', 'lat')}`, `2,45·10<sup>6</sup> × ${it(tr.evap1, 4)} / 3600`, `${it(tr.latent, 2)} W/m²`),
    row('Secondo calcolo della roccia', `gli stessi 6 passi togliendo ${sub('Q', 'lat')}: ${arrow(s2)}`, `${sub('T', 's')} = ${it(tr.T1, 2)} °C`),
    row(`Evaporazione dell’ora ${v('E')}`, `${it(fu, 4)} × (${sub('e', 's')}(${it(tr.T1, 2)}) − ${it(ea, 4)}) / 24, al massimo ${it(avail, 4)}`, `${it(tr.evap, 4)} mm`),
    row('Roccia profonda', `${it(tr.deep0, 3)} + (${it(tr.T1, 3)} − ${it(tr.deep0, 3)}) / 72`, `${it(deep, 3)} °C`),
    row('Pioggia sulla parete', 'parete verticale: tutta la pioggia dell’ora', `${it(tr.rIn, 4)} mm`),
    row('Riserva delle colate', `troppo pieno: max(0; ${it(tr.store0, 4)} + ${it(tr.rIn, 4)} − ${it(tr.evap, 4)} − 0,5) = 0`, `${it(tr.seep, 4)} mm`),
    row(`Acqua sulla roccia ${v('W')}`, `limita(${it(tr.store0, 4)} + ${it(tr.rIn, 4)} + ${it(drip, 4)} − ${it(tr.evap, 4)}; 0; 0,5)`, `<strong>${it(tr.store, 4)} mm: ${state}</strong>`),
    g('Fattori, punteggio e aderenza (§8.7–8.9)'),
    row('Acqua', store < rock.wetAt ? `fra (0,04; 1) e (0,15; 0,5): 1 − 0,5 × (${it(tr.store, 4)} − 0,04)/0,11` : `fra (0,15; 0,5) e (0,5; 0): 0,5 − 0,5 × (${it(tr.store, 4)} − 0,15)/0,35`, it(tr.f.wet, 3)),
    row('Condensa', `min(limita((${it(tr.T1, 2)} − ${it(h.Td, 2)} − 0,5)/3,5; 0,15; 1); curva dell’umidità a ${it(h.RH, 1)} %)`, '1'),
    row('Temperatura, vento, gelo, neve', `roccia a ${it(tr.T1, 2)} °C nel tratto piatto; vento ${it(h.wind, 1)} e raffiche ${it(h.gust, 1)} km/h sotto le soglie; zero termico ${h.fl} m; niente neve`, '1 · 1 · 1 · 1'),
    row('Pioggia', `1 − 0,7 × ${it(h.precip, 4)}/0,2`, it(tr.f.rain, 3)),
    row('Punteggio', `minimo ${it(tr.f.wet, 3)}, media ${it(tr.sum, 3)}/7 = ${it(mean, 4)}; arrotonda(100 × (0,65 × ${it(tr.f.wet, 3)} + 0,35 × ${it(mean, 4)})) = arrotonda(${it(rawX, 2)})`, `<strong>${tr.score}</strong>`),
    row('Giudizio dell’ora', `con ${tr.score} punti sarebbe Accettabile (fra 58 e 81), ma l’acqua sulla roccia è ${it(tr.store, 3)} mm, da 0,15 in su: la roccia è bagnata e l’ora è No (§8.8; per la guida basterebbe la roccia umida, da 0,04). Gli altri blocchi non scattano: pioggia sotto 0,2 mm, raffiche sotto 60 km/h, roccia sopra −3 °C, niente neve`, '<strong>No</strong>'),
    row('Aderenza', `${sub('E', 'aria')} = ${it(fu, 4)} × (${sub('e', 's')}(${it(h.T, 2)}) − ${it(ea, 4)})/24 = ${it(airEvap, 4)}; ${sub('g', 'T')}(${it(tr.T1, 2)}) = ${it(gT, 3)}; ${sub('g', 'E')}(${it(airEvap, 4)}) = ${it(gE, 3)}; 100 × ${it(tr.f.wet, 3)} × ${it(tr.f.rain, 3)} × ${it(gT, 3)}<sup>0,6</sup> × ${it(gE, 3)}<sup>0,4</sup> = ${it(gripX, 2)}`, `${tr.grip}: ${gw(tr.grip)}`),
    row('Nella striscia', `giudizio No con la roccia bagnata → grigio (§9.3): l’ora non può entrare nella finestra del giorno. Il quadratino dopo, dalle ${H + 1} alle ${H + 2}, è già asciutto e perfetto`, 'bagnata'),
  ];
  return `<table class="tight ora"><colgroup><col style="width:22%"><col style="width:51%"><col style="width:27%"></colgroup><thead><tr><th>Passo</th><th>Calcolo</th><th class="n">Risultato</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

// ---------------------------------------------------------------- appendici C e D
function controlloTable() {
  const c = E.controllo;
  const rows = [
    ['Pressione del vapore saturo', `${v('T')} = 0, 10, 20 °C`, `${it(c.es0, 4)} · ${it(c.es10, 4)} · ${it(c.es20, 4)} kPa`],
    ['Evaporazione dell’aria', `vento 10 km/h, ${sub('e', 's')} − ${sub('e', 'a')} = 0,5 kPa`, `${it(c.evap, 4)} mm/h`],
    ['Punto di rugiada (Magnus) e ritorno', `${v('T')} = 10 °C, ${v('RH')} = 70 %`, `${it(c.td, 4)} °C; ${it(c.rh, 2)} %`],
    ['Meteo alla quota della parete', `${v('T')} 8 °C, ${sub('T', 'd')} 4 °C, ${v('RH')} 76 %, ${v('dz')} = −118 m`, `${it(c.alt.T, 3)} °C · ${it(c.alt.Td, 0)} °C · ${it(c.alt.RH, 2)} %`],
    ['Posizione del sole', '21/12/2026 alle 11:00 UTC, 42,6075 N, 12,6065 E', `cos ${v('Z')} ${it(c.sun.cosZ, 5)} · altezza ${it(c.sun.elev, 3)}° · azimut ${it(c.sun.az, 3)}°`],
    ['Sole sulla parete', `stessa ora, ${sub('D', 'n')} 600, ${sub('D', 'd')} 80, ${v('G')} 350 W/m²: verticale a sud · verticale a nord · placca (65°) a sud`, `${it(c.irrSud, 2)} · ${it(c.irrNord, 2)} · ${it(c.irrPlacca, 2)} W/m²`],
    ['Pioggia su uno strapiombo (110°) a sud', '2 mm, vento 20 km/h da 200° · lo stesso con il vento da 20°', `${it(c.rainStrap, 4)} · ${it(c.rainStrapCtrovento, 0)} mm`],
    [`Costante psicrometrica ${v('γ')}`, 'parete a 600 m', `${it(c.gamma600, 5)} kPa/°C`],
    [`${sub('c', '1')} e ${sub('c', '2')} del calcare`, 'inerzia termica 2290', `${sci(c.c1, 4)} · ${sci(c.c2, 4)}`],
    ['Fattore temperatura', 'roccia a −2, 10, 18, 26 °C', c.curveTemp.map(([, y]) => it(y, 3)).join(' · ')],
    ['Media pesata (§6.6)', 'stazioni a 2 e 5 km con 3 e 1 mm, modello già corretto 0,5 mm', `pesi ${it(c.idwTest.w1, 2)} · ${it(c.idwTest.w2, 2)} · ${it(c.idwTest.wm, 6)}; ${it(c.idwTest.p, 4)} mm`],
    ['Correzione della pioggia (§7.4)', `∑${sub('P', 'mis')} 34,6 mm in 66 ore, ∑${sub('P', 'mod')} 16 mm, ${sub('k', '0')} = 1,6, nessun valore prima`, `stima ${it(c.factor.est, 2)}; correzione ${it(c.factor.value, 1)}`],
    ['Avviso delle colate (§9.6)', 'calcare, 30 mm l’1 dicembre, giorno 3 dicembre · lo stesso sul granito', `${it(c.seep[0].mm, 0)} mm in ${c.seep[0].days} giorni · ${c.seep[1] ? 'avviso' : 'nessun avviso'}`],
  ];
  return `<table class="tight"><thead><tr><th>Che cosa</th><th>Dati</th><th class="n">Risultato</th></tr></thead><tbody>${rows.map(([a, b, cc]) => `<tr><td>${a}</td><td>${b}</td><td class="n">${cc}</td></tr>`).join('')}</tbody></table>`;
}

function verificaList() {
  const c = E.checks;
  check(c.meteo.maxDiff === 0 && c.simulazione.giudiziDiversi === 0 && c.giorni.diversi === 0 && c.fattore.app === c.fattore.replica, 'verifica');
  const exp = Math.floor(Math.log10(c.simulazione.maxDiff));
  return `<ul>
  <li><strong>Il meteo delle ore</strong>, con le misure delle stazioni al posto del modello e la correzione della pioggia: ${c.meteo.hours} ore, dal 25 novembre al 15 dicembre, tutte identiche. Le misure entrano in ${c.meteo.measured.hours} ore, da ${c.meteo.measured.stations} stazioni.</li>
  <li><strong>La simulazione delle due pareti</strong>: ${c.simulazione.ore} ore. Su temperatura della roccia, acqua, punteggio, aderenza, evaporazione, condensa e meteo alla quota la differenza più grande è ${it(c.simulazione.maxDiff / 10 ** exp, 1)} · 10<sup>${MINUS}${-exp}</sup>, cioè solo gli arrotondamenti del calcolatore; nessuna ora ha un giudizio, un fattore che limita, uno stato della roccia o un’ora di luce diversi.</li>
  <li><strong>Il giudizio dei giorni</strong>: ${c.giorni.giorni} giorni (6 per parete), identici in giudizio, punteggio, finestra, fattore che limita, «asciutta dalle / fino alle» e aderenza.</li>
  <li><strong>Il sole con l’orizzonte del terreno</strong> (§8.4): la Terza Via, ${dayShort(E.orizzonte.day)}, con il profilo di 72 direzioni; la differenza più grande è ${it(c.orizzonte.maxDiff / 10 ** Math.floor(Math.log10(c.orizzonte.maxDiff || 1e-16)), 1)} · 10<sup>${MINUS}${-Math.floor(Math.log10(c.orizzonte.maxDiff || 1e-16))}</sup>.</li>
  <li><strong>La correzione della pioggia</strong> del 16 dicembre: ×${it(c.fattore.app, 1)}, con stima ${it(c.fattore.est[0], 2)}, in tutti e due i calcoli.</li>
</ul>`;
}

// ---------------------------------------------------------------- indice
function tocEntries(html) {
  const re = /<header class="part-title" id="([^"]+)">[\s\S]*?<div class="n">([^<]+)<\/div>\s*<h1>([\s\S]*?)<\/h1>|<h2 id="([^"]+)"[^>]*>([\s\S]*?)<\/h2>|<h3 id="([^"]+)" data-toc[^>]*>([\s\S]*?)<\/h3>/g;
  const strip = s => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const split = inner => { const mm = inner.match(/<span class="num">([^<]+)<\/span>([\s\S]*)/); return mm ? { num: mm[1], title: strip(mm[2]) } : { num: '', title: strip(inner) }; };
  const out = [];
  let m;
  while ((m = re.exec(html))) {
    if (m[1]) out.push({ id: m[1], level: 0, num: m[2].trim(), title: strip(m[3]) });
    else if (m[4]) out.push({ id: m[4], level: 1, ...split(m[5]) });
    else out.push({ id: m[6], level: 2, ...split(m[7]) });
  }
  return out;
}
function tocHtml(entries, pageOf) {
  const li = e => {
    const p = pageOf ? pageOf[e.id] : '00';
    if (e.level === 0) return `<li class="part"><a href="#${e.id}"><span class="t">${e.num} · ${e.title}</span><span class="dots"></span><span class="p">${p}</span></a></li>`;
    return `<li class="l${e.level}"><a href="#${e.id}"><span class="t"><span class="tn">${e.num}</span>${e.title}</span><span class="dots"></span><span class="p">${p}</span></a></li>`;
  };
  return `<ol>${entries.map(li).join('')}</ol>`;
}
function addMarks(html) {
  const mark = id => `<span class="tocm">[[toc:${id}]]</span>`;
  return html
    .replace(/(<header class="part-title" id="([^"]+)">[\s\S]*?<h1>)/g, (m0, pre, id) => pre + mark(id))
    .replace(/<h2 id="([^"]+)"([^>]*)>/g, (m0, id) => m0 + mark(id))
    .replace(/<h3 id="([^"]+)" data-toc([^>]*)>/g, (m0, id) => m0 + mark(id));
}

// ---------------------------------------------------------------- orizzonte (§8.4)
// I disegni dell'orizzonte sono SVG fissi in figure/. Lo stile dentro un SVG in linea vale per
// tutta la pagina: lo si limita al disegno con la classe «oz».
function ozSvg(name) {
  const s = read(`figure/orizzonte-${name}.svg`);
  check(s.startsWith('<svg') && s.includes('</svg>'), `disegno orizzonte-${name}`);
  return s.replace('<svg ', '<svg class="oz" ').replace(/<style>text\{/, '<style>.oz text{').replace(/\}\.sm\{/, '}.oz .sm{');
}
function orizzonte() {
  const o = E.orizzonte;
  check(o && o.hz.length === 72, 'profilo dell’orizzonte di 72 valori');
  check(E.checks.orizzonte.maxDiff < 1e-6, 'orizzonte: app e replica uguali');
  const c = o.ore.con, n = o.ore.senza;
  const first = a => a[0], dryFrom = rows => rows.find(r => r.wet === 'asciutta').hour;
  const rows = c.map((a, i) => {
    const b = n[i];
    check(a.hour === b.hour, 'ore dell’orizzonte');
    const cell = (r) => `<td class="n">${Math.round(r.beam)}</td><td class="n">${it(r.rockT, 1)}</td><td>${r.wet}</td><td>${r.verdict === 'no' ? 'No' : `<strong>${VERDICT[r.verdict]}</strong>`}</td>`;
    return `<tr><td class="n"><strong>${a.hour}</strong></td>${cell(a)}${cell(b)}</tr>`;
  });
  const gc = o.giorno.con, gs = o.giorno.senza;
  check(gc.window && gs.window, 'finestre dell’esempio orizzonte');
  return {
    'svg:oz-sezione': ozSvg('sezione'), 'svg:oz-fogli': ozSvg('fogli'), 'svg:oz-direzioni': ozSvg('direzioni'),
    'svg:oz-linea': ozSvg('linea'), 'svg:oz-panorama': ozSvg('panorama'),
    'oz.day': dayShort(o.day), 'oz.h90': it(o.hz[18], 1), 'oz.h135': it(o.hz[27], 1),
    'oz.sole.con': `dalle ${first(o.sole.con)} alle ${o.sole.con.at(-1)}`, 'oz.sole.senza': `dalle ${first(o.sole.senza)} alle ${o.sole.senza.at(-1)}`,
    'oz.dry.con': String(dryFrom(c)), 'oz.dry.senza': String(dryFrom(n)),
    'oz.max.con': it(o.maxT.con, 1), 'oz.max.senza': it(o.maxT.senza, 1),
    'oz.win.con': `${gc.window.from}–${gc.window.to}`, 'oz.win.senza': `${gs.window.from}–${gs.window.to}`,
    'oz-table': `<table class="tight"><caption>La Terza Via, ${dayShort(o.day)}: lo stesso giorno calcolato con l’orizzonte del terreno e senza. Sole: radiazione diretta del sole sulla parete nell’ora (W/m²). Roccia: temperatura della superficie.</caption>
<thead><tr><th class="n" rowspan="2">Ora</th><th colspan="4">Con l’orizzonte</th><th colspan="4">Senza orizzonte</th></tr><tr><th class="n">Sole</th><th class="n">Roccia °C</th><th>Stato</th><th>Giudizio</th><th class="n">Sole</th><th class="n">Roccia °C</th><th>Stato</th><th>Giudizio</th></tr></thead><tbody>${rows.join('')}</tbody></table>`,
  };
}

// ---------------------------------------------------------------- montaggio e stampa
async function main() {
  const rc = await import(`file://${REPO}/src/lib/rock-conditions.js`);
  const url = rc.rockWeatherUrl(CENTER.lat, CENTER.lng);
  check(url.includes('past_days=21') && url.includes('forecast_days=4'), 'indirizzo di Open-Meteo');
  const [base, query] = url.split('?');
  const urlHtml = `${esc(base)}\n  ?${query.split('&').map(p => esc(decodeURIComponent(p)).replace(/,/g, ',<wbr>')).join('\n  &amp;')}\n<span class="c">// nell’indirizzo vero le virgole e la barra sono codificate (%2C, %2F)</span>`;

  const idw = idwParts();
  const values = {
    'cover-strip': coverStrip(), card: cardHtml(), 'legend-table': legendTable(),
    k: it(K, 1), z0: String(Z0), url: urlHtml,
    'svg:mappa': mapSvg(), 'st-table': stTable(),
    'idw.when': idw.when, 'idw.intro': idw.intro, 'idw-table': idw.table, 'idw.after': idw.after,
    ...fattore(), 'fattore-casi': fattoreCasi(),
    'svg:curve': curvesSvg(), 'svg:caso': casoSvg(), 'giorni-table': giorniTable(), ...pioggia(),
    'ora-table': oraTable(), 'controllo-table': controlloTable(), verifica: verificaList(), ...frasi(), ...partenza(), ...orizzonte(),
  };
  let body = PAGES.map(f => read(`pagine/${f}`)).join('\n');
  body = body.replace(/\{\{([^}]+)\}\}/g, (m0, key) => {
    if (key === 'toc') return m0;
    check(Object.prototype.hasOwnProperty.call(values, key), `segnaposto senza valore: ${key}`);
    return values[key];
  });
  const entries = tocEntries(body);
  check(entries.length > 50, 'voci dell’indice');
  const css = read('pagine/stile.css');
  const doc = (b, pageOf, marks) => `<!doctype html>
<html lang="it"><head><meta charset="utf-8">
<title>Condizioni della roccia — metodologia</title>
<meta name="author" content="Lorenzo Di Tullio">
<meta name="description" content="Metodo e flusso dei dati per il calcolo delle condizioni della roccia nella guida Arrampicare nei Monti Martani">
<style>${css}</style></head>
<body>${(marks ? addMarks(b) : b).replace('{{toc}}', tocHtml(entries, pageOf))}</body></html>`;
  check(!/\{\{/.test(body.replace('{{toc}}', '')), 'segnaposto rimasti');

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(OUT_PDF), { recursive: true });
  const browser = await chromium.launch();
  const print = async (html, out) => {
    fs.writeFileSync(OUT_HTML, html);
    const page = await browser.newPage();
    await page.goto(`file://${OUT_HTML}`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.pdf({ path: out, preferCSSPageSize: true, printBackground: true, outline: true, tagged: true });
    await page.close();
  };
  const findPages = pdf => {
    const pages = execFileSync('pdftotext', ['-enc', 'UTF-8', pdf, '-'], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\f');
    const pageOf = {};
    pages.forEach((t, i) => { for (const m of t.matchAll(/\[\[toc:([^\]]+)\]\]/g)) if (!pageOf[m[1]]) pageOf[m[1]] = i + 1; });
    return { pageOf, count: pages.filter(t => t.trim()).length };
  };
  // 1) con i segni e numeri finti; 2) con i numeri veri e i segni (controllo); 3) finale
  await print(doc(body, null, true), TMP_PDF);
  const a = findPages(TMP_PDF);
  for (const e of entries) check(a.pageOf[e.id], `segno non trovato: ${e.id}`);
  await print(doc(body, a.pageOf, true), TMP_PDF);
  const b = findPages(TMP_PDF);
  for (const e of entries) check(b.pageOf[e.id] === a.pageOf[e.id], `pagina cambiata: ${e.id}`);
  await print(doc(body, a.pageOf, false), OUT_PDF);
  await browser.close();
  fs.unlinkSync(TMP_PDF);
  // controllo finale: ogni titolo dell'indice sta davvero alla pagina scritta
  const norm = t => t.replace(/\u00ad/g, '').replace(/[\u2010\u2011]/g, '-').replace(/\s+/g, ' ').trim();
  const finalPages = execFileSync('pdftotext', ['-enc', 'UTF-8', OUT_PDF, '-'], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\f');
  check(finalPages.filter(t => t.trim()).length === a.count, `numero di pagine diverso: ${finalPages.filter(t => t.trim()).length} invece di ${a.count}`);
  check(!finalPages.some(t => t.includes('[[toc:')), 'segni rimasti nel PDF finale');
  for (const e of entries) {
    const p = a.pageOf[e.id];
    const words = norm(e.title).split(' ').slice(0, 4).join(' ');
    check(norm(finalPages[p - 1] || '').includes(words), `indice: «${e.title}» non è a pagina ${p}`);
    if (p > 1) check(!norm(finalPages[p - 2]).split(' ').join(' ').endsWith(words), `indice: «${e.title}» in fondo a pagina ${p - 1}`);
  }
  console.log(`indice controllato: ${entries.length} voci alle pagine giuste`);
  fs.writeFileSync(INDEX, JSON.stringify(entries.map(e => ({ ...e, page: a.pageOf[e.id] })), null, 1));
  execFileSync('python3', [P('rifinitura.py'), OUT_PDF, INDEX], { stdio: 'inherit' });
  const final = execFileSync('pdfinfo', [OUT_PDF], { encoding: 'utf8' });
  console.log(final.split('\n').filter(l => /Pages|Title|Page size/.test(l)).join('\n'));
  console.log(entries.map(e => `${e.num.padEnd(8)} ${String(a.pageOf[e.id]).padStart(3)}  ${e.title}`).join('\n'));
}

main().catch(e => { console.error(e); process.exit(1); });
