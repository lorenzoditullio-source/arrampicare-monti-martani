// Elenco di vie e falesie con ricerca e filtri.
import { useState } from 'preact/hooks';
import { HiddenBadge, Icon, icons, LinkButton } from './ui.jsx';
import { gradeInfo } from '../../lib/crag.js';
import { completeness } from '../../lib/completeness.js';

export function gradeColors(grade) {
  const g = (grade || '').toLowerCase();
  if (g.startsWith('7') || g.startsWith('8') || g.includes('td')) return 'bg-rose-50 text-rose-700 border-rose-200';
  if (g.startsWith('6b') || g.startsWith('6c') || g.includes('vi')) return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-emerald-50 text-emerald-700 border-emerald-200';
}

export function RoutesList({ store }) {
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [sector, setSector] = useState('all');
  const [order, setOrder] = useState('guida');
  // «Nascoste»: solo le schede fuori dalla guida (si combina con gli altri filtri)
  const [onlyHidden, setOnlyHidden] = useState(false);
  const hiddenCount = store.vie.filter(r => r.data.hidden === true).length;
  const hiddenOnly = onlyHidden && hiddenCount > 0;
  const sectorName = Object.fromEntries(store.settori.map(s => [s.id, s.data.shortName]));

  const score = new Map(store.vie.map(r => [r.id, completeness(r.data)]));
  const rows = store.vie.filter(r =>
    (!hiddenOnly || r.data.hidden === true) &&
    (type === 'all' || r.data.type === type) &&
    (sector === 'all' || r.data.sector === sector) &&
    (!q.trim() || `${r.data.name} ${r.data.sectorLabel} ${gradeInfo(r.data).label}`.toLowerCase().includes(q.trim().toLowerCase())),
  );
  // «Meno complete prima»: le schede a cui manca di più (a parità, ordine della guida)
  if (order === 'complete') rows.sort((a, b) => score.get(a.id).done - score.get(b.id).done);

  return (
    <div class="max-w-6xl">
      <div class="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <h1 class="text-2xl sm:text-3xl font-extrabold tracking-tight">Vie e falesie</h1>
          <p class="text-sm text-stone-500 mt-1">
            {store.vie.length} schede{hiddenCount > 0 && <> · <strong class="text-stone-800">{hiddenCount === 1 ? '1 nascosta' : `${hiddenCount} nascoste`}</strong></>} · ordinate come nella guida
          </p>
        </div>
        <LinkButton href="#/vie/nuova" variant="primary"><Icon d={icons.plus} size={16} stroke={2.6} />Nuova via o falesia</LinkButton>
      </div>

      <div class="flex flex-wrap gap-2.5 items-center mb-4">
        <label class="relative flex-1 min-w-[220px]">
          <span class="sr-only">Cerca per nome</span>
          <input type="search" placeholder="Cerca per nome, settore o grado…" value={q} onInput={e => setQ(e.currentTarget.value)} class="w-full rounded-xl border border-stone-300 bg-white pl-10 pr-3 py-2.5 min-h-[44px] text-[15px] focus:outline-none focus:border-orange-600" />
          <span class="absolute left-3.5 top-3.5 text-stone-500"><Icon d={icons.search} size={16} /></span>
        </label>
        <div role="group" aria-label="Tipo" class="flex gap-1.5">
          {[['all', 'Tutte'], ['multipitch', 'Multipitch'], ['falesia', 'Falesie']].map(([k, l]) => (
            <button type="button" aria-pressed={type === k} onClick={() => setType(k)} class={`min-h-[44px] px-3.5 rounded-xl text-sm font-bold border ${type === k ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-700 border-stone-300'}`}>{l}</button>
          ))}
        </div>
        {hiddenCount > 0 && (
          <button type="button" data-filter-hidden aria-pressed={hiddenOnly} onClick={() => setOnlyHidden(!hiddenOnly)} class={`min-h-[44px] px-3.5 rounded-xl text-sm font-bold border inline-flex items-center gap-1.5 ${hiddenOnly ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-700 border-stone-300'}`}>
            <Icon d={icons.eyeOff} size={16} />Nascoste ({hiddenCount})
          </button>
        )}
        <label>
          <span class="sr-only">Settore</span>
          <select value={sector} onChange={e => setSector(e.currentTarget.value)} class="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold">
            <option value="all">Tutti i settori</option>
            {store.settori.map(s => <option value={s.id}>{s.data.code}. {s.data.shortName}</option>)}
          </select>
        </label>
        <label>
          <span class="sr-only">Ordine</span>
          <select data-routes-order value={order} onChange={e => setOrder(e.currentTarget.value)} class="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold">
            <option value="guida">Ordine della guida</option>
            <option value="complete">Meno complete prima</option>
          </select>
        </label>
      </div>

      <div class="bg-white border border-stone-200 rounded-2xl overflow-hidden">
        <div class="hidden md:grid grid-cols-[64px_minmax(0,3fr)_minmax(0,2fr)_80px_100px_70px_76px_24px] gap-3 px-4 py-3 text-[11px] font-bold tracking-wider uppercase text-stone-500 bg-stone-50 border-b border-stone-200">
          <span>Ordine</span><span>Nome</span><span>Settore</span><span>Grado</span><span>Tipo</span><span>Tiri</span><span>Completa</span><span />
        </div>
        {rows.map(r => {
          const d = r.data;
          const crag = d.type === 'falesia';
          return (
            <a href={`#/vie/${encodeURIComponent(r.id)}`} data-route-row={r.id} class={`grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[64px_minmax(0,3fr)_minmax(0,2fr)_80px_100px_70px_76px_24px] gap-x-3 gap-y-1 items-center px-4 py-3 border-b border-stone-100 text-stone-900 no-underline hover:bg-orange-50/40 ${d.hidden === true ? 'bg-stone-50' : ''}`}>
              <span class="hidden md:block font-mono text-xs text-stone-500">{d.ordine}</span>
              <span class="flex items-center gap-2 min-w-0"><span class="font-bold truncate">{d.name}</span>{d.hidden === true && <HiddenBadge />}</span>
              <span class="hidden md:block text-sm text-stone-600 truncate">{sectorName[d.sector] || d.sector}</span>
              <span><span class={`font-mono text-xs font-bold px-2 py-0.5 rounded-lg border whitespace-nowrap ${crag ? 'bg-stone-50 text-stone-800 border-stone-200' : gradeColors(d.gradeMax)}`}>{gradeInfo(d).label}</span></span>
              <span class="hidden md:block"><span class={`text-xs font-bold px-2 py-0.5 rounded-lg ${crag ? 'bg-blue-50 text-blue-700' : 'bg-orange-50 text-orange-800'}`}>{crag ? 'Falesia' : 'Multipitch'}</span></span>
              <span class="hidden md:block text-sm text-stone-600">{crag ? `${(d.cragRoutes || []).length} vie` : (d.pitches || []).length}</span>
              <span class="hidden md:block"><Score c={score.get(r.id)} /></span>
              <span class="hidden md:block text-stone-400"><Icon d={icons.chevron} size={16} /></span>
              <span class="md:hidden col-span-2 text-xs text-stone-500">{sectorName[d.sector]} · {crag ? 'Falesia' : `${(d.pitches || []).length} tiri`} · <Score c={score.get(r.id)} /></span>
            </a>
          );
        })}
        {rows.length === 0 && <p class="p-8 text-center text-sm text-stone-500">Nessuna scheda trovata.</p>}
      </div>
      {hiddenCount > 0 && (
        <p class="mt-3 text-xs text-stone-500 flex items-start gap-1.5">
          <Icon d={icons.eyeOff} size={14} class="shrink-0 mt-px" />
          Le schede nascoste sono salvate ma non compaiono nella guida: si pubblicano dalla scheda, con «Pubblica nella guida».
        </p>
      )}
    </div>
  );
}

function Score({ c }) {
  const full = c.done === c.total;
  return (
    <span data-score title={full ? 'Scheda completa' : `Manca: ${c.missing.map(m => m.label.toLowerCase()).join(', ')}`} class={`text-xs font-bold whitespace-nowrap ${full ? 'text-emerald-700' : c.done < c.total / 2 ? 'text-rose-700' : 'text-amber-700'}`}>
      {full ? '✓ ' : ''}{c.done}/{c.total}
    </span>
  );
}
