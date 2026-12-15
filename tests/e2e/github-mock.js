// API GitHub simulata per i test dell'editor: nessuna chiamata reale a GitHub.
// Parte dai file attuali del repository e tiene in memoria commit, alberi e blob.
import { fileURLToPath } from 'node:url'; // percorso giusto anche con spazi o accenti
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const TEST_TOKEN = 'github_pat_TEST';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const sha1 = buf => createHash('sha1').update(buf).digest('hex');

function readDir(dir) {
  const out = new Map();
  for (const f of readdirSync(join(ROOT, dir))) {
    const full = join(ROOT, dir, f);
    if (statSync(full).isFile()) out.set(`${dir}/${f}`, readFileSync(full));
  }
  return out;
}

export function createGitHubMock() {
  const initial = new Map();
  for (const d of ['vie', 'capitoli', 'settori', 'punti', 'guida']) for (const [k, v] of readDir(`src/content/${d}`)) initial.set(k, v);
  for (const [k, v] of readDir('src/assets/foto')) initial.set(k, v);

  const commits = new Map([['c0', { files: initial, parent: null, message: 'Stato iniziale', date: '2026-01-01T10:00:00Z' }]]);
  const trees = new Map();
  const blobs = new Map();
  let head = 'c0';
  let counter = 1;
  const date = () => new Date(Date.UTC(2026, 0, 1, 10, counter)).toISOString();

  const cancelled = new Set();
  // Rami diversi da main (es. «segnalazioni» con le foto): nome → commit
  const branches = new Map();
  const state = {
    /** Se true, la pubblicazione del prossimo commit risulterà annullata (sostituita) */
    cancelNextCommit: false,
    /** Scadenza della chiave comunicata nelle risposte (stringa come quella di GitHub) */
    tokenExpiration: null,
    /** Issue del repository (segnalazioni): { number, title, body, labels, state, created_at, comments: [] } */
    issues: [],
    get head() { return head; },
    /** Crea un altro ramo con questi file: { percorso: Buffer } */
    seedBranch(name, files) {
      const id = `c${counter++}`;
      commits.set(id, { files: new Map(Object.entries(files)), parent: null, message: `Ramo ${name}`, date: date() });
      branches.set(name, id);
    },
    /** File presenti su un altro ramo */
    branchFiles(name) { return [...commits.get(branches.get(name)).files.keys()]; },
    /** Testo di un file su un altro ramo (null se non c'è) */
    branchText(name, path) { return commits.get(branches.get(name)).files.get(path)?.toString('utf8') ?? null; },
    /** File presenti su main che iniziano con un percorso (es. 'tracce/') */
    paths(prefix = '') { return [...commits.get(head).files.keys()].filter(p => p.startsWith(prefix)); },
    file(path, ref = head) { const b = commits.get(ref).files.get(path); return b ? b.toString('utf8') : null; },
    buffer(path) { return commits.get(head).files.get(path) || null; },
    messages() { const out = []; for (let c = head; c; c = commits.get(c).parent) out.unshift(commits.get(c).message); return out.slice(1); },
    count() { return state.messages().length; },
    /** Simula una modifica fatta da qualcun altro direttamente su GitHub. */
    externalEdit(path, text, message = 'Modifica esterna') {
      const files = new Map(commits.get(head).files);
      files.set(path, Buffer.from(text));
      const id = `c${counter++}`;
      commits.set(id, { files, parent: head, message, date: date() });
      head = id;
    },
  };

  async function handle(route) {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    const p = url.pathname.replace(/^\/repos\/[^/]+\/[^/]+/, '');
    const cors = {
      'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*',
      'access-control-expose-headers': 'github-authentication-token-expiration',
      ...(state.tokenExpiration ? { 'github-authentication-token-expiration': state.tokenExpiration } : {}),
    };
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (req.headers()['authorization'] !== `Bearer ${TEST_TOKEN}`) return json({ message: 'Bad credentials' }, 401);

    let m;
    if (method === 'GET' && p === '') return json({ permissions: { push: true }, private: false, default_branch: 'main' });
    if (method === 'GET' && p === '/git/ref/heads/main') return json({ object: { sha: head } });
    if (method === 'GET' && (m = /^\/git\/ref\/heads\/(.+)$/.exec(p))) {
      const b = branches.get(decodeURIComponent(m[1]));
      return b ? json({ object: { sha: b } }) : json({ message: 'Not Found' }, 404);
    }
    if (method === 'GET' && (m = /^\/git\/trees\/(.+)$/.exec(p))) {
      return json({ tree: [...commits.get(m[1]).files].map(([path, b]) => ({ path, type: 'blob', sha: sha1(b) })) });
    }
    if (method === 'GET' && (m = /^\/git\/commits\/(.+)$/.exec(p))) return json({ tree: { sha: `t-${m[1]}` } });
    if (method === 'GET' && (m = /^\/contents\/(.+)$/.exec(p))) {
      const ref = url.searchParams.get('ref');
      const at = commits.has(ref) ? ref : branches.get(ref) || head;
      const file = commits.get(at).files.get(decodeURI(m[1]));
      if (!file) {
        // una cartella: l'elenco dei file che contiene
        const dir = `${decodeURI(m[1]).replace(/\/$/, '')}/`;
        const names = [...commits.get(at).files.keys()].filter(k => k.startsWith(dir) && !k.slice(dir.length).includes('/'));
        if (names.length) return json(names.map(k => ({ name: k.slice(dir.length), path: k, type: 'file' })));
        return json({ message: 'Not Found' }, 404);
      }
      return route.fulfill({ status: 200, headers: cors, body: file });
    }
    if (method === 'GET' && p === '/commits') {
      const path = url.searchParams.get('path');
      const out = [];
      for (let c = head; c; c = commits.get(c).parent) {
        const cur = commits.get(c);
        const prev = cur.parent ? commits.get(cur.parent).files.get(path) : undefined;
        const now = cur.files.get(path);
        const changed = cur.parent === null ? !!now : (now ? !prev || !now.equals(prev) : !!prev);
        if (changed) out.push({ sha: c, commit: { message: cur.message, author: { name: 'Test', date: cur.date } }, author: { login: 'editor-test' } });
      }
      return json(out);
    }
    if (method === 'POST' && p === '/git/blobs') {
      const b = Buffer.from(JSON.parse(req.postData()).content, 'base64');
      blobs.set(sha1(b), b);
      return json({ sha: sha1(b) });
    }
    if (method === 'POST' && p === '/git/trees') {
      const body = JSON.parse(req.postData());
      const files = new Map(commits.get(body.base_tree.replace(/^t-/, '')).files);
      for (const e of body.tree) { if (e.sha === null) files.delete(e.path); else files.set(e.path, blobs.get(e.sha)); }
      const id = `tree${counter++}`;
      trees.set(id, files);
      return json({ sha: id });
    }
    if (method === 'POST' && p === '/git/commits') {
      const body = JSON.parse(req.postData());
      const id = `c${counter++}`;
      commits.set(id, { files: trees.get(body.tree), parent: body.parents[0], message: body.message, date: date(), pending: true });
      if (state.cancelNextCommit) { cancelled.add(id); state.cancelNextCommit = false; }
      return json({ sha: id });
    }
    if (method === 'PATCH' && p === '/git/refs/heads/main') {
      const body = JSON.parse(req.postData());
      const c = commits.get(body.sha);
      if (!c || c.parent !== head) return json({ message: 'Update is not a fast forward' }, 422);
      head = body.sha;
      return json({ object: { sha: head } });
    }
    if (method === 'PATCH' && (m = /^\/git\/refs\/heads\/(.+)$/.exec(p)) && branches.has(decodeURIComponent(m[1]))) {
      const name = decodeURIComponent(m[1]);
      const body = JSON.parse(req.postData());
      const c = commits.get(body.sha);
      if (!c || c.parent !== branches.get(name)) return json({ message: 'Update is not a fast forward' }, 422);
      c.pending = false;
      branches.set(name, body.sha);
      return json({ object: { sha: body.sha } });
    }
    if (method === 'GET' && p === '/issues') {
      const label = url.searchParams.get('labels');
      const want = url.searchParams.get('state') || 'open';
      return json(state.issues.filter(i => i.state === want && (!label || i.labels.includes(label)))
        .map(i => ({ ...i, html_url: `https://github.com/esempio/issues/${i.number}`, labels: i.labels.map(name => ({ name })) })));
    }
    if (method === 'POST' && (m = /^\/issues\/(\d+)\/comments$/.exec(p))) {
      const issue = state.issues.find(i => i.number === Number(m[1]));
      if (!issue) return json({ message: 'Not Found' }, 404);
      issue.comments.push(JSON.parse(req.postData()).body);
      return json({ id: issue.comments.length }, 201);
    }
    if (method === 'PATCH' && (m = /^\/issues\/(\d+)$/.exec(p))) {
      const issue = state.issues.find(i => i.number === Number(m[1]));
      if (!issue) return json({ message: 'Not Found' }, 404);
      Object.assign(issue, { state: JSON.parse(req.postData()).state });
      return json(issue);
    }
    if (method === 'GET' && p === '/actions/runs') {
      const sha = url.searchParams.get('head_sha') || head;
      const conclusion = cancelled.has(sha) ? 'cancelled' : 'success';
      return json({ workflow_runs: [{ head_sha: sha, status: 'completed', conclusion, html_url: `https://github.com/esempio/actions/runs/${sha}` }] });
    }
    return json({ message: `Non simulato: ${method} ${p}` }, 404);
  }

  // Indirizzi raw.githubusercontent.com/<utente>/<repo>/<ramo>/<percorso> (foto delle segnalazioni)
  async function raw(route) {
    const [, , , ref, ...rest] = new URL(route.request().url()).pathname.split('/');
    const id = branches.get(ref) || (ref === 'main' ? head : null);
    const file = id && commits.get(id).files.get(decodeURIComponent(rest.join('/')));
    if (!file) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: 'image/jpeg', headers: { 'access-control-allow-origin': '*' }, body: file });
  }

  return { handle, raw, state };
}

/** Collega il GitHub simulato e blocca i tasselli delle mappe (nessuna rete nei test). */
export async function useMockedServices(context, mock) {
  await context.route('https://api.github.com/**', mock.handle);
  await context.route('https://raw.githubusercontent.com/**', mock.raw);
  // Il file di accesso vero del sito non viene usato: ogni test parte dalla configurazione
  await context.route('**/admin/accesso.json', r => r.fulfill({ status: 404, body: '' }));
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com/, r => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: Buffer.alloc(0) }));
}
