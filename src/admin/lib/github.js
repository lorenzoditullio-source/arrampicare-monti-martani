// Client minimo per l'API REST di GitHub (lettura file, commit, stato pubblicazione).
const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const b64FromText = text => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

export function createGitHub({ token, owner, repo, branch = 'main' }) {
  const base = `${API}/repos/${owner}/${repo}`;
  // Scadenza della chiave, comunicata da GitHub in ogni risposta (se il browser può leggerla)
  let tokenExpiration = null;

  async function request(path, { method = 'GET', body, accept = 'application/vnd.github+json', raw = false } = {}) {
    const res = await fetch(path.startsWith('http') ? path : `${base}${path}`, {
      method,
      headers: {
        Accept: accept,
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    const exp = res.headers.get('github-authentication-token-expiration');
    if (exp) {
      const t = Date.parse(exp.replace(' UTC', 'Z').replace(' ', 'T'));
      if (!isNaN(t)) tokenExpiration = new Date(t);
    }
    if (!res.ok) {
      let msg = `GitHub ha risposto ${res.status}`;
      try { const j = await res.json(); if (j.message) msg += `: ${j.message}`; } catch { /* corpo non JSON */ }
      if (res.status === 401) msg = 'La chiave GitHub non è valida o è scaduta: aggiornala nelle impostazioni dell\'editor.';
      if (res.status === 403 && /rate limit/i.test(msg)) msg = 'Troppe richieste a GitHub: riprova tra qualche minuto.';
      throw new GitHubError(msg, res.status);
    }
    if (raw === 'blob') return res.blob();
    if (raw) return res.text();
    return res.status === 204 ? null : res.json();
  }

  async function commitOn(target, changes, message, expected = new Map(), written = null) {
    const ref = await request(`/git/ref/heads/${encodeURIComponent(target)}`);
    const parentSha = ref.object.sha;
    const parent = await request(`/git/commits/${parentSha}`);

    if (expected.size) {
      const t = await request(`/git/trees/${parentSha}?recursive=1`);
      const current = new Map(t.tree.filter(e => e.type === 'blob').map(e => [e.path, e.sha]));
      for (const [path, sha] of expected) {
        if ((current.get(path) || null) !== (sha || null)) {
          throw new GitHubError(`Il file ${path} è stato modificato da un'altra parte dopo che l'hai aperto. Ricarica l'editor per vedere la versione aggiornata.`, 409);
        }
      }
    }

    const entries = [];
    for (const c of changes) {
      if (c.delete) {
        entries.push({ path: c.path, mode: '100644', type: 'blob', sha: null });
      } else {
        const blob = await request('/git/blobs', {
          method: 'POST',
          body: { content: c.base64 ?? b64FromText(c.text), encoding: 'base64' },
        });
        entries.push({ path: c.path, mode: '100644', type: 'blob', sha: blob.sha });
      }
    }
    const tree = await request('/git/trees', { method: 'POST', body: { base_tree: parent.tree.sha, tree: entries } });
    const commit = await request('/git/commits', { method: 'POST', body: { message, tree: tree.sha, parents: [parentSha] } });
    try {
      await request(`/git/refs/heads/${encodeURIComponent(target)}`, { method: 'PATCH', body: { sha: commit.sha, force: false } });
    } catch (e) {
      if (e.status === 422) throw new GitHubError('Qualcun altro ha salvato nello stesso momento: riprova a salvare.', 409);
      throw e;
    }
    if (written) for (const e of entries) written.set(e.path, e.sha);
    return commit.sha;
  }

  return {
    owner, repo, branch,
    get tokenExpiration() { return tokenExpiration; },

    /** Verifica la chiave e restituisce i permessi sul repository. */
    async checkAccess() {
      const r = await request('');
      return { canWrite: !!(r.permissions && r.permissions.push), private: r.private, defaultBranch: r.default_branch };
    },

    /** Elenco completo dei file del ramo con il loro sha. */
    async tree() {
      const ref = await request(`/git/ref/heads/${branch}`);
      const commitSha = ref.object.sha;
      const t = await request(`/git/trees/${commitSha}?recursive=1`);
      const files = new Map();
      for (const e of t.tree) if (e.type === 'blob') files.set(e.path, e.sha);
      return { commitSha, files };
    },

    async readText(path) {
      return request(`/contents/${encodeURI(path)}?ref=${branch}`, { accept: 'application/vnd.github.raw', raw: true });
    },

    /** Contenuto di un file a una certa versione (sha del commit). */
    async readTextAt(path, ref) {
      return request(`/contents/${encodeURI(path)}?ref=${encodeURIComponent(ref)}`, { accept: 'application/vnd.github.raw', raw: true });
    },

    /** Versioni di un file, dalla più recente: [{ sha, message, date, author }] */
    async fileHistory(path, perPage = 30) {
      const list = await request(`/commits?sha=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}&per_page=${perPage}`);
      return list.map(c => ({
        sha: c.sha,
        message: (c.commit.message || '').split('\n')[0],
        date: c.commit.author?.date || c.commit.committer?.date,
        author: c.author?.login || c.commit.author?.name || '',
      }));
    },

    async readBlob(path) {
      return request(`/contents/${encodeURI(path)}?ref=${branch}`, { accept: 'application/vnd.github.raw', raw: 'blob' });
    },

    /** Un file come blob da un altro ramo (es. le foto delle segnalazioni) */
    async readBlobAt(path, ref) {
      return request(`/contents/${encodeURI(path)}?ref=${encodeURIComponent(ref)}`, { accept: 'application/vnd.github.raw', raw: 'blob' });
    },

    /**
     * Cancella dei file da un altro ramo con un solo commit (le foto delle segnalazioni).
     * Quelli già spariti si saltano; restituisce quanti ne ha cancellati.
     */
    async deleteFilesOn(ref, paths, message) {
      const head = await request(`/git/ref/heads/${encodeURIComponent(ref)}`);
      const t = await request(`/git/trees/${head.object.sha}?recursive=1`);
      const present = new Set(t.tree.filter(e => e.type === 'blob').map(e => e.path));
      const gone = paths.filter(p => present.has(p));
      if (!gone.length) return 0;
      await commitOn(ref, gone.map(path => ({ path, delete: true })), message);
      return gone.length;
    },

    /**
     * Un solo commit con più file.
     * changes: [{ path, text }] | [{ path, base64 }] | [{ path, delete: true }]
     * expected: Map(path → sha letto all'apertura) per non sovrascrivere modifiche fatte altrove.
     * written: Map facoltativa che riceve lo SHA scritto per ogni file (null se cancellato).
     */
    commit(changes, message, expected = new Map(), written = null) {
      return commitOn(branch, changes, message, expected, written);
    },


    /** Nomi dei file di una cartella in un altro ramo ([] se la cartella non c'è) */
    async listDirAt(path, ref) {
      try {
        const list = await request(`/contents/${encodeURI(path)}?ref=${encodeURIComponent(ref)}`);
        return Array.isArray(list) ? list.filter(e => e.type === 'file').map(e => e.name) : [];
      } catch (e) {
        if (e.status === 404) return [];
        throw e;
      }
    },

    /** Un solo commit su un altro ramo (l'archivio delle risposte sulla roccia) */
    commitTo(ref, changes, message) {
      return commitOn(ref, changes, message);
    },

    /** Issue aperte con un'etichetta (le segnalazioni dal modulo della guida), dalla più recente */
    async listIssues(label, state = 'open') {
      const list = await request(`/issues?labels=${encodeURIComponent(label)}&state=${state}&per_page=100&sort=created&direction=desc`);
      return list.filter(i => !i.pull_request);
    },

    /** Chiude una issue, con un commento facoltativo */
    async closeIssue(number, comment = '') {
      if (comment) await request(`/issues/${number}/comments`, { method: 'POST', body: { body: comment } });
      return request(`/issues/${number}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'completed' } });
    },

    /** Stato della pubblicazione (GitHub Actions) per un commit. */
    async publishStatus(sha) {
      const r = await request(`/actions/runs?head_sha=${sha}&per_page=5`);
      const run = (r.workflow_runs || [])[0];
      if (!run) return { state: 'queued' };
      if (run.status !== 'completed') return { state: 'running', url: run.html_url };
      if (run.conclusion === 'success') return { state: 'success', url: run.html_url };
      if (run.conclusion === 'cancelled' || run.conclusion === 'skipped') {
        // Sostituita da un salvataggio successivo: conta lo stato della pubblicazione più recente
        const latest = await request(`/actions/runs?branch=${encodeURIComponent(branch)}&event=push&per_page=1`);
        const last = (latest.workflow_runs || [])[0];
        if (last && last.head_sha !== sha) {
          if (last.status !== 'completed') return { state: 'running', url: last.html_url, superseded: true };
          return { state: last.conclusion === 'success' ? 'success' : 'failure', url: last.html_url, superseded: true };
        }
      }
      return { state: 'failure', url: run.html_url };
    },
  };
}
