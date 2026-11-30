// Gradi di una falesia nell'editor: intervallo calcolato e grafico "Vie per grado",
// come sulla scheda del sito.
import { cragStats } from '../../lib/crag.js';

const BAND_BG = { facile: '#dcfce7', medio: '#fef3c7', impegnativo: '#dbeafe', difficile: '#fee2e2' };
const BAND_FG = { facile: '#14532d', medio: '#713f12', impegnativo: '#1e3a8a', difficile: '#7f1d1d' };

export function GradeChip({ grade, band }) {
  return (
    <span class="inline-flex items-center gap-1.5 font-mono text-sm font-extrabold px-2.5 py-0.5 rounded-lg" style={{ background: BAND_BG[band.key], color: BAND_FG[band.key] }}>
      <span class="w-2 h-2 rounded-full" style={{ background: band.color }} aria-hidden="true" />{grade}
    </span>
  );
}

export function GradeRange({ stats }) {
  return (
    <div class="flex flex-wrap items-center gap-2" data-grade-range>
      <GradeChip grade={stats.easiest.grade} band={stats.easiest.band} />
      {stats.easiest.index !== stats.hardest.index && <>
        <span class="text-stone-400 font-bold" aria-label="fino a">→</span>
        <GradeChip grade={stats.hardest.grade} band={stats.hardest.band} />
      </>}
    </div>
  );
}

export function GradeChart({ cragRoutes, height = 120 }) {
  const stats = cragStats(cragRoutes);
  if (!stats) return null;
  const max = Math.max(...stats.bars.map(b => b.count));
  return (
    <div>
      <ul class="flex flex-wrap gap-x-4 gap-y-1 mb-2 text-xs text-stone-700">
        {stats.bands.map(b => (
          <li class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-sm" style={{ background: b.color }} aria-hidden="true" />{b.label} <strong>{b.count}</strong></li>
        ))}
      </ul>
      <div role="img" aria-label={stats.bars.filter(b => b.count).map(b => `${b.grade}: ${b.count}`).join(', ')} class="flex items-end gap-0.5 border-b border-stone-300" style={{ height: `${height + 22}px` }}>
        {stats.bars.map(b => (
          <div class="flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-0.5" title={`${b.label ?? b.grade}: ${b.count}`}>
            <span class="text-[10px] font-bold text-stone-700">{b.count || ''}</span>
            <span class="w-full rounded-t" style={{ height: `${b.count ? Math.max(5, Math.round((b.count / max) * height)) : 2}px`, background: b.count ? b.band.color : '#d6d3d1' }} />
          </div>
        ))}
      </div>
      <div class="flex gap-0.5 mt-1" aria-hidden="true">
        {stats.bars.map(b => <span class="flex-1 min-w-0 text-center font-mono text-[9px] font-semibold text-stone-600 whitespace-nowrap">{b.grade}</span>)}
      </div>
    </div>
  );
}
