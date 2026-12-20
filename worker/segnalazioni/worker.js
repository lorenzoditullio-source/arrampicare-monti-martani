// Servizio delle segnalazioni della guida (Cloudflare Worker).
// Riceve il modulo «Segnala un problema» della scheda e apre una issue su GitHub con
// l'etichetta «segnalazione»; le foto vanno nel ramo «segnalazioni» (non pubblica il sito).
// L'editor (/admin/, scheda «Segnalazioni») legge queste issue.
// Le risposte «Com'era la roccia?» (kind: 'roccia') non diventano issue: si aggiungono, una per
// riga, al file roccia/osservazioni-AAAA.jsonl dello stesso ramo, l'archivio che l'editor
// confronta con il calcolo delle condizioni (src/lib/rock-observations.js).
// GET /radar?p=lat,lng;lat,lng… risponde con la pioggia del radar della Protezione Civile
// (immagine più recente, mm/ora) in quei punti: la Home la usa per dire «Piove su N pareti».
// Il sito non può chiederla direttamente al radar, che non lo permette ai browser (CORS).
// Istruzioni per metterlo in funzione: LEGGIMI.md (stessa cartella).
//
// Variabili (Cloudflare → Worker → Settings → Variables):
//   REPO            es. "utente/arrampicare-monti-martani"
//   ALLOWED_ORIGIN  es. "https://utente.github.io" (indirizzo del sito, senza percorso)
//   GITHUB_TOKEN    (come «Secret») token GitHub con permessi Issues e Contents su quel repository

const TYPES = {
  chiodi: 'Chiodi o soste',
  roccia: 'Roccia instabile',
  sentiero: 'Sentiero o parcheggio',
  errore: 'Errore nella scheda',
  condizioni: 'Condizioni',
  altro: 'Altro',
};
const LABEL = 'segnalazione';
const BRANCH = 'segnalazioni';
const MAX_PHOTOS = 3;
const MAX_PHOTO_CHARS = 1_400_000;   // ~1 MB di JPEG in base64
const MAX_BODY = 5_000_000;
const RATE = { max: 6, windowMs: 10 * 60 * 1000 };
const OBS_STATES = ['asciutta', 'umida', 'bagnata', 'colate'];
const OBS_ROCKS = ['calcare', 'conglomerato', 'arenaria', 'granito', 'gneiss', 'basalto', 'quarzite'];
const OBS_MAX_DAYS = 15;             // data scelta da chi risponde: fino a 15 giorni prima
const seen = new Map();              // limite per indirizzo, per istanza (indicativo)

const json = (data, status, cors) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors },
});

function corsFor(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return {
    ok,
    headers: ok ? {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    } : {},
  };
}

function limited(ip) {
  const now = Date.now();
  const list = (seen.get(ip) || []).filter(t => now - t < RATE.windowMs);
  if (list.length >= RATE.max) { seen.set(ip, list); return true; }
  list.push(now);
  seen.set(ip, list);
  if (seen.size > 5000) seen.clear();
  return false;
}

const str = (v, max) => (typeof v === 'string' ? v : '').trim().slice(0, max);

/** Controlla i dati del modulo; restituisce { error } oppure { report } */
export function validate(body, allowedOrigins = []) {
  if (!body || typeof body !== 'object' || body.v !== 1) return { error: 'formato' };
  const route = str(body.route, 80);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(route)) return { error: 'via' };
  const type = Object.hasOwn(TYPES, body.type) ? body.type : 'altro';
  const text = str(body.text, 2000);
  if (text.length < 5) return { error: 'testo' };
  const photos = Array.isArray(body.photos) ? body.photos : [];
  if (photos.length > MAX_PHOTOS) return { error: 'foto' };
  for (const p of photos) {
    if (typeof p !== 'string' || p.length > MAX_PHOTO_CHARS || !/^[A-Za-z0-9+/]+=*$/.test(p)) return { error: 'foto' };
    if (!p.startsWith('/9j/')) return { error: 'foto' };   // JPEG
  }
  let page = str(body.page, 300);
  try {
    const u = new URL(page);
    if (allowedOrigins.length && !allowedOrigins.includes(u.origin)) page = '';
  } catch { page = ''; }
  return {
    report: {
      route, type, text, photos, page,
      routeName: str(body.routeName, 120) || route,
      where: str(body.where, 120),
      name: str(body.name, 60),
      // Permesso di usare le foto nella guida (casella del modulo, facoltativa)
      photoOk: body.photoOk === true && photos.length > 0,
    },
  };
}

const num = (v, min, max, d = 1) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(max, Math.max(min, v)) * 10 ** d) / 10 ** d : null);
const pick = (v, list) => (list.includes(v) ? v : null);

/** Controlla una risposta «Com'era la roccia?»; restituisce { error } oppure { obs } (la riga dell'archivio) */
export function validateObs(body, now = new Date()) {
  if (!body || typeof body !== 'object' || body.v !== 1 || body.kind !== 'roccia') return { error: 'formato' };
  const route = str(body.route, 80);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(route)) return { error: 'via' };
  const o = body.obs && typeof body.obs === 'object' ? body.obs : {};
  if (!OBS_STATES.includes(o.state)) return { error: 'stato' };
  const day = str(o.day, 10);
  const time = str(o.time, 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: 'data' };
  const t = Date.parse(`${day}T12:00:00Z`);
  // il giorno in Italia può essere già «domani» rispetto all'ora UTC: un giorno di margine
  if (isNaN(t) || t > now.getTime() + 36 * 3600000 || t < now.getTime() - OBS_MAX_DAYS * 86400000) return { error: 'data' };
  const p = o.pred && typeof o.pred === 'object' ? o.pred : null;
  const pred = p && pick(p.verdict, ['perfect', 'ok', 'no']) ? {
    verdict: p.verdict,
    kind: pick(p.kind, ['top', 'ok', 'hum', 'wet', 'hot', 'cold', 'wind']),
    wetState: pick(p.wetState, ['asciutta', 'umida', 'bagnata']),
    score: num(p.score, 0, 100, 0), grip: num(p.grip, 0, 100, 0),
    rockT: num(p.rockT, -40, 80), T: num(p.T, -40, 50), RH: num(p.RH, 0, 100, 0), wind: num(p.wind, 0, 300, 0),
    rain24: num(p.rain24, 0, 1000), rain72: num(p.rain72, 0, 3000),
    raining: p.raining === true, seep: p.seep === true, factor: num(p.factor, 1, 3),
  } : null;
  return {
    obs: {
      v: 1,
      received: now.toISOString(),
      route,
      routeName: str(body.routeName, 120) || route,
      where: str(body.where, 120),
      day, time, state: o.state,
      note: str(o.note, 300).replace(/[<>]/g, ''),
      rock: pick(o.rock, OBS_ROCKS) || '',
      alt: num(o.alt, -500, 9000, 0),
      az: num(o.az, 0, 360, 0),
      tilt: num(o.tilt, 0, 180, 0),
      pred,
    },
  };
}

// Testo di chi scrive: niente menzioni (@nome), riferimenti (#12) né HTML
const safe = s => s.replace(/[<>]/g, c => (c === '<' ? '‹' : '›')).replace(/@/g, '@​').replace(/#(\d)/g, '#​$1');
const quote = s => safe(s).split('\n').map(l => `> ${l}`).join('\n');

/** Testo della issue: leggibile su GitHub, con i dati per l'editor in un commento nascosto */
export function issueBody(report, photoPaths, repo, at = new Date()) {
  const raw = p => `https://raw.githubusercontent.com/${repo}/${BRANCH}/${p}`;
  const meta = { v: 1, route: report.route, type: report.type, where: report.where, name: report.name, photos: photoPaths, photoOk: !!report.photoOk && photoPaths.length > 0, at: at.toISOString() };
  const lines = [
    `**Via:** ${safe(report.routeName)} (\`${report.route}\`)`,
    `**Tipo:** ${TYPES[report.type]}`,
    report.where ? `**Dove:** ${safe(report.where)}` : null,
    report.name ? `**Da:** ${safe(report.name)}` : null,
    report.page ? `**Scheda:** ${report.page}` : null,
    photoPaths.length ? `**Foto nella guida:** ${meta.photoOk ? 'sì, chi le ha inviate dà il permesso' : 'no, servono solo a capire il problema'}` : null,
    '',
    quote(report.text),
    ...photoPaths.map((p, i) => `\n![Foto ${i + 1}](${raw(p)})`),
    '',
    '_Arrivata dal modulo «Segnala un problema» della guida. Gestiscila dall\'editor, scheda «Segnalazioni»._',
    '',
    `<!-- segnalazione ${JSON.stringify(meta).replace(/--/g, '\\u002d\\u002d')} -->`,
  ];
  return lines.filter(l => l !== null).join('\n');
}

async function gh(env, path, init = {}) {
  const res = await fetch(`https://api.github.com/repos/${env.REPO}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'guida-segnalazioni',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  return res;
}

async function ensureBranch(env) {
  const ref = await gh(env, `/git/ref/heads/${BRANCH}`);
  if (ref.ok) return;
  const repo = await (await gh(env, '')).json();
  const base = await (await gh(env, `/git/ref/heads/${repo.default_branch}`)).json();
  const made = await gh(env, '/git/refs', { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${BRANCH}`, sha: base.object.sha }) });
  if (!made.ok && made.status !== 422) throw new Error(`ramo: ${made.status}`);
}

async function savePhotos(env, report, at) {
  if (!report.photos.length) return [];
  await ensureBranch(env);
  const stamp = at.toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const rand = Math.random().toString(36).slice(2, 7);
  const paths = [];
  for (const [i, b64] of report.photos.entries()) {
    const path = `foto/${stamp}-${report.route}-${rand}-${i + 1}.jpg`;
    const res = await gh(env, `/contents/${path}`, {
      method: 'PUT',
      body: JSON.stringify({ message: `Foto segnalazione: ${report.route}`, content: b64, branch: BRANCH }),
    });
    if (res.ok) paths.push(path);
  }
  return paths;
}

async function ensureLabel(env) {
  const res = await gh(env, `/labels/${LABEL}`);
  if (res.ok) return;
  await gh(env, '/labels', { method: 'POST', body: JSON.stringify({ name: LABEL, color: 'ea580c', description: 'Segnalazione dal modulo della guida' }) });
}

const b64encode = text => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const b64decode = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));

/** Aggiunge una riga all'archivio delle risposte sulla roccia (riprova se due arrivano insieme) */
async function appendObs(env, obs) {
  await ensureBranch(env);
  const path = `roccia/osservazioni-${obs.day.slice(0, 4)}.jsonl`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const cur = await gh(env, `/contents/${path}?ref=${BRANCH}`);
    let text = '', sha;
    if (cur.ok) {
      const j = await cur.json();
      sha = j.sha;
      // oltre 1 MB GitHub non manda il contenuto: meglio fermarsi che riscrivere il file vuoto
      if (j.size > 0 && !j.content) throw new Error('archivio troppo grande');
      text = j.content ? b64decode(j.content) : '';
    } else if (cur.status !== 404) throw new Error(`archivio: ${cur.status}`);
    if (text && !text.endsWith('\n')) text += '\n';
    const res = await gh(env, `/contents/${path}`, {
      method: 'PUT',
      body: JSON.stringify({ message: `Roccia osservata: ${obs.route} ${obs.day}`, content: b64encode(text + JSON.stringify(obs) + '\n'), branch: BRANCH, ...(sha ? { sha } : {}) }),
    });
    if (res.ok) return;
    if (res.status !== 409 && res.status !== 422) throw new Error(`archivio: ${res.status}`);
  }
  throw new Error('archivio occupato');
}

// ---------- Radar ----------
const RADAR_WMS = 'https://radar-geowebcache.protezionecivile.it/service/wms';
const RADAR_MAX_POINTS = 12;
const RADAR_BOX = { s: 35, n: 48, w: 6, e: 19.5 };   // il radar copre solo l'Italia
const RADAR_DELAY_MIN = 10;                          // l'immagine esce qualche minuto dopo
const RADAR_TRIES = 5;                               // immagini da provare all'indietro (5 minuti l'una)
const RADAR_CACHE_MS = 4 * 60 * 1000;
const radarCache = new Map();                        // per istanza: stessi punti → stessa risposta per 4 minuti

/** «42.6008,12.6273;42.61,12.59» → [[42.601, 12.627], …] (3 decimali, ~100 m) oppure null */
export function parseRadarPoints(q) {
  const parts = String(q || '').split(';').filter(Boolean);
  if (!parts.length || parts.length > RADAR_MAX_POINTS) return null;
  const out = [];
  for (const part of parts) {
    const m = part.match(/^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,2}(?:\.\d+)?)$/);
    if (!m) return null;
    const lat = Math.round(Number(m[1]) * 1000) / 1000;
    const lng = Math.round(Number(m[2]) * 1000) / 1000;
    if (lat < RADAR_BOX.s || lat > RADAR_BOX.n || lng < RADAR_BOX.w || lng > RADAR_BOX.e) return null;
    out.push([lat, lng]);
  }
  return out;
}

/** Istante dell'ultima immagine che dovrebbe già esserci (multiplo di 5 minuti) */
export function radarFrame(now = Date.now(), back = 0) {
  const t = now - RADAR_DELAY_MIN * 60000;
  return t - (t % 300000) - back * 300000;
}

export function radarInfoUrl(lat, lng, t) {
  const d = 0.01;
  const p = new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.1.1', REQUEST: 'GetFeatureInfo',
    LAYERS: 'radar:sri', QUERY_LAYERS: 'radar:sri', SRS: 'EPSG:4326',
    BBOX: [lng - d, lat - d, lng + d, lat + d].map(v => v.toFixed(4)).join(','),
    WIDTH: '21', HEIGHT: '21', X: '10', Y: '10', INFO_FORMAT: 'application/json',
    TIME: new Date(t).toISOString().replace('.000Z', 'Z'),
  });
  return `${RADAR_WMS}?${p}`;
}

/** Risposta del radar → mm/ora, null (fuori copertura) o undefined (immagine non ancora uscita) */
export function radarInfoValue(data) {
  const f = data?.features;
  if (!Array.isArray(f) || !f.length) return undefined;
  const raw = Object.values(f[0]?.properties || {})[0];
  const v = raw === null || raw === '' ? NaN : Number(raw);
  return Number.isFinite(v) && v >= 0 && v < 500 ? Math.round(v * 10) / 10 : null;
}

async function radarAsk(fetcher, lat, lng, t) {
  const res = await fetcher(radarInfoUrl(lat, lng, t), { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`radar ${res.status}`);
  return radarInfoValue(await res.json());
}

/** { t: ISO dell'immagine, mm: [mm/ora per punto, null se non c'è il dato] } */
export async function radarNow(points, now = Date.now(), fetcher = fetch) {
  for (let back = 0; back < RADAR_TRIES; back++) {
    const t = radarFrame(now, back);
    const first = await radarAsk(fetcher, points[0][0], points[0][1], t);
    if (first === undefined) continue;   // immagine non ancora uscita: si prova la precedente
    const rest = await Promise.all(points.slice(1).map(([la, lo]) => radarAsk(fetcher, la, lo, t).then(v => v ?? null, () => null)));
    return { t: new Date(t).toISOString().replace('.000Z', 'Z'), mm: [first, ...rest] };
  }
  return null;
}

async function radarResponse(request, cors, fetcher = fetch) {
  const headers = { ...cors.headers, 'Cache-Control': 'public, max-age=240' };
  const points = parseRadarPoints(new URL(request.url).searchParams.get('p'));
  if (!points) return json({ error: 'punti' }, 400, headers);
  const key = points.map(p => p.join(',')).join(';');
  const hit = radarCache.get(key);
  if (hit && Date.now() - hit.at < RADAR_CACHE_MS) return json(hit.data, 200, headers);
  try {
    const data = await radarNow(points, Date.now(), fetcher);
    if (!data) return json({ error: 'radar non disponibile' }, 503, headers);
    if (radarCache.size > 200) radarCache.clear();
    radarCache.set(key, { at: Date.now(), data });
    return json(data, 200, headers);
  } catch {
    return json({ error: 'radar non raggiungibile' }, 502, headers);
  }
}

export default {
  async fetch(request, env) {
    const cors = corsFor(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: cors.ok ? 204 : 403, headers: cors.headers });
    if (request.method === 'GET' && new URL(request.url).pathname.replace(/\/+$/, '') === '/radar') return radarResponse(request, cors);
    if (request.method === 'GET') return new Response('Servizio segnalazioni attivo.', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    if (request.method !== 'POST') return json({ error: 'metodo' }, 405, cors.headers);
    if (!cors.ok) return json({ error: 'origine' }, 403, cors.headers);
    if (!env.GITHUB_TOKEN || !env.REPO) return json({ error: 'configurazione' }, 500, cors.headers);
    if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY) return json({ error: 'troppo grande' }, 413, cors.headers);

    let body;
    try {
      const text = await request.text();
      if (text.length > MAX_BODY) return json({ error: 'troppo grande' }, 413, cors.headers);
      body = JSON.parse(text);
    } catch { return json({ error: 'formato' }, 400, cors.headers); }

    // Campo trappola compilato: è un programma automatico. Si risponde «ok» e si scarta.
    if (body && typeof body.sito === 'string' && body.sito.trim()) return json({ ok: true }, 200, cors.headers);

    const ip = request.headers.get('CF-Connecting-IP') || 'sconosciuto';
    if (limited(ip)) return json({ error: 'troppe segnalazioni, riprova più tardi' }, 429, cors.headers);

    if (body && body.kind === 'roccia') {
      const { error, obs } = validateObs(body);
      if (error) return json({ error }, 400, cors.headers);
      try {
        await appendObs(env, obs);
        return json({ ok: true }, 201, cors.headers);
      } catch {
        return json({ error: 'servizio non raggiungibile' }, 502, cors.headers);
      }
    }

    const origins = String(env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
    const { error, report } = validate(body, origins);
    if (error) return json({ error }, 400, cors.headers);

    try {
      const at = new Date();
      const photos = await savePhotos(env, report, at);
      await ensureLabel(env);
      const res = await gh(env, '/issues', {
        method: 'POST',
        body: JSON.stringify({
          title: `${report.routeName.slice(0, 80)} · ${TYPES[report.type]}`,
          body: issueBody(report, photos, env.REPO, at),
          labels: [LABEL],
        }),
      });
      if (!res.ok) return json({ error: `github ${res.status}` }, 502, cors.headers);
      return json({ ok: true }, 201, cors.headers);
    } catch {
      return json({ error: 'servizio non raggiungibile' }, 502, cors.headers);
    }
  },
};
