// Versioni precedenti di un file (da GitHub) con ripristino nel modulo.
import { useState } from 'preact/hooks';
import { Button, Icon, icons, Section, Spinner } from './ui.jsx';

const fmt = iso => {
  try {
    return new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch { return iso; }
};

/**
 * gh: client GitHub · path: file · onRestore(text, version)
 * describe(oldText) → elenco dei campi diversi dalla versione nel modulo (facoltativo)
 */
export function HistoryPanel({ gh, path, onRestore, describe }) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const [diffs, setDiffs] = useState({});

  async function load() {
    setOpen(true);
    if (versions) return;
    try {
      setVersions(await gh.fileHistory(path));
    } catch (e) {
      setError(e.message || String(e));
    }
  }

  async function compare(v) {
    if (!describe) return;
    setBusy(v.sha);
    try {
      const text = await gh.readTextAt(path, v.sha);
      setDiffs(d => ({ ...d, [v.sha]: describe(text) }));
    } catch (e) {
      setDiffs(d => ({ ...d, [v.sha]: [`Impossibile leggere la versione: ${e.message}`] }));
    }
    setBusy(null);
  }

  async function restore(v) {
    setBusy(v.sha);
    try {
      const text = await gh.readTextAt(path, v.sha);
      onRestore(text, v);
    } catch (e) {
      setError(e.message || String(e));
    }
    setBusy(null);
  }

  return (
    <Section
      title="Versioni precedenti"
      actions={!open && <Button onClick={load}><Icon d={icons.book} size={16} />Mostra la cronologia</Button>}
    >
      {!open && <p class="text-sm text-stone-500">Ogni salvataggio resta su GitHub: puoi rivedere una versione precedente e ripristinarla.</p>}
      {open && !versions && !error && <Spinner label="Carico le versioni…" />}
      {error && <p role="alert" class="text-sm text-rose-800">{error}</p>}
      {versions && versions.length === 0 && <p class="text-sm text-stone-500">Nessuna versione precedente.</p>}
      {versions && versions.length > 0 && (
        <ol class="flex flex-col divide-y divide-stone-100">
          {versions.map((v, i) => (
            <li class="py-3 flex flex-col gap-2">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-sm font-bold text-stone-900">{v.message || 'Modifica'}</div>
                  <div class="text-xs text-stone-500">{fmt(v.date)}{v.author && ` · ${v.author}`} · <span class="font-mono">{v.sha.slice(0, 7)}</span></div>
                </div>
                {i === 0
                  ? <span class="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1">Versione pubblicata</span>
                  : (
                    <div class="flex flex-wrap gap-2">
                      {describe && <Button onClick={() => compare(v)} disabled={busy === v.sha}>Cosa cambia</Button>}
                      <Button variant="soft" onClick={() => restore(v)} disabled={busy === v.sha}>{busy === v.sha ? 'Carico…' : 'Ripristina nel modulo'}</Button>
                    </div>
                  )}
              </div>
              {diffs[v.sha] && (
                <div class="text-[13px] rounded-xl bg-stone-50 border border-stone-200 px-3 py-2 text-stone-700">
                  {diffs[v.sha].length ? <>Rispetto al modulo cambiano: <strong>{diffs[v.sha].join(', ')}</strong></> : 'Identica a quanto è ora nel modulo.'}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

/** Nomi leggibili dei campi delle schede, per il riepilogo delle differenze. */
export const ROUTE_FIELD_LABELS = {
  name: 'nome', type: 'tipo', sector: 'settore', sectorLabel: 'etichetta del settore', openers: 'apritori',
  gradeMax: 'grado max', gradeObbl: 'grado obbligatorio', difficultyLevel: 'difficoltà', length: 'sviluppo',
  pitchesCount: 'numero di tiri', protectionType: 'chiodatura', protectionCategory: 'protezione', exposure: 'esposizione',
  climbTime: 'tempo di salita', descentTime: 'tempo di discesa', season: 'stagione', altitude: 'quota',
  gear: 'materiale', gps: 'coordinate GPS', photo: 'foto principale', gallery: 'galleria', summary: 'descrizione',
  approach: 'avvicinamento', descent: 'discesa', pitches: 'tiri', cragRoutes: 'vie della falesia', cragSectors: 'settori della falesia',
  svgPath: 'soste dello schizzo', route: 'tracciato', sketchPhoto: 'foto dello schizzo', sketchParts: 'schizzo', sketchStyle: 'aspetto dello schizzo',
  ordine: 'posizione', alerts: 'avvisi', parking: 'parcheggio', approachTrack: 'sentiero di accesso', descentTrack: 'sentiero di discesa', approachTime: 'tempo di avvicinamento', approachGain: 'dislivello',
  overallGrade: 'difficoltà complessiva', commitment: 'impegno', boltScale: 'scala della chiodatura', beauty: 'bellezza',
  wallHeight: 'dislivello della via', firstAscentYear: 'anno di apertura', rope: 'corda', belays: 'soste', rock: 'roccia', inclination: 'inclinazione', horizon: 'orizzonte per il sole',
  retreat: 'via di fuga', checkedOn: 'data di verifica',
};

export function changedFields(oldData, newData, labels) {
  const keys = new Set([...Object.keys(oldData || {}), ...Object.keys(newData || {})]);
  const norm = v => JSON.stringify(v ?? null);
  return [...keys].filter(k => norm(oldData?.[k]) !== norm(newData?.[k])).map(k => labels[k] || k);
}
