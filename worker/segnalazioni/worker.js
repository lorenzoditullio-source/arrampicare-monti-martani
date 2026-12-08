// Servizio delle segnalazioni della guida (Cloudflare Worker).
// Riceve il modulo «Segnala un problema» della scheda e apre una issue su GitHub con
// l'etichetta «segnalazione»; le foto vanno nel ramo «segnalazioni» (non pubblica il sito).
// L'editor (/admin/, scheda «Segnalazioni») legge queste issue.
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
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

export default {
  async fetch(request, env) {
    const cors = corsFor(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: cors.ok ? 204 : 403, headers: cors.headers });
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
