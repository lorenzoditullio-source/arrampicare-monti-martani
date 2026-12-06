// Anteprima di schede e capitoli prima della pubblicazione.
// Riproduce l'impaginazione delle pagine del sito (src/pages/via/[id].astro,
// src/pages/introduzione.astro) con gli stessi stili.
import { beautyValue, starsText } from '../../lib/route-info.js';
import { useEffect, useState } from 'preact/hooks';
import { marked } from 'marked';
import { Button, Icon, icons, Segmented } from './ui.jsx';
import { PhotoThumb } from './PhotoPicker.jsx';
import { SketchPreview } from './RouteEditor.jsx';
import { gradeColors } from './RoutesList.jsx';
import { photoName } from '../lib/content.js';
import { cragStats, cragLength } from '../../lib/crag.js';
import { GradeChart, GradeRange } from './GradeChart.jsx';
import { sketchParts, sketchStyleOf, partHasDrawing } from '../../lib/sketch.js';
import { legendItems } from '../../lib/sketch-render.js';

function PreviewDialog({ title, onClose, children }) {
  const [width, setWidth] = useState('phone');
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div role="dialog" aria-modal="true" aria-label={title} class="fixed inset-0 z-[1200] bg-stone-950/80 flex flex-col">
      <div class="bg-stone-900 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3" style="padding-top: calc(12px + env(safe-area-inset-top))">
        <div>
          <div class="text-[11px] font-bold uppercase tracking-wider text-orange-300">Anteprima — non ancora pubblicata</div>
          <div class="text-sm font-extrabold">{title}</div>
        </div>
        <div class="flex items-center gap-2">
          <div class="hidden sm:block w-56"><Segmented label="Larghezza" value={width} onChange={setWidth} options={[{ value: 'phone', label: 'Telefono' }, { value: 'desktop', label: 'Computer' }]} /></div>
          <Button variant="outline" onClick={onClose}><Icon d={icons.x} size={16} />Chiudi</Button>
        </div>
      </div>
      <div class="flex-1 overflow-auto bg-stone-700 p-3 sm:p-6">
        <div class={`mx-auto bg-stone-50 rounded-2xl overflow-hidden shadow-2xl ${width === 'phone' ? 'max-w-[400px]' : 'max-w-6xl'}`}>
          <div class="bg-stone-900 text-white px-4 h-12 flex items-center text-xs font-extrabold">Anteprima della guida</div>
          <div class={width === 'phone' ? 'preview-phone' : ''}>{children(width)}</div>
        </div>
      </div>
    </div>
  );
}

const Badge = ({ grade, children }) => (
  <span class={`font-mono text-xs font-extrabold px-2.5 py-0.5 rounded-lg border ${gradeColors(grade)}`}>{children}</span>
);

export function RoutePreviewDialog({ gh, data: r, onClose }) {
  const crag = r.type === 'falesia';
  const facts = crag
    ? [[cragStats(r.cragRoutes) ? 'Vie' : 'Sviluppo', cragLength(r.cragRoutes || [], r.length)], ['Esposizione', r.exposure], ['Stagione', r.season], ['Quota / Avv.', r.altitude]]
    : [['Sviluppo', r.length], ['Esposizione', r.exposure], ['Tempo Salita', r.climbTime], ['Discesa', r.descentTime]];
  const hasGps = typeof r.gps?.lat === 'number' && typeof r.gps?.lng === 'number';
  const [openPitch, setOpenPitch] = useState(0);

  return (
    <PreviewDialog title={r.name || 'Senza nome'} onClose={onClose}>
      {width => {
        const wide = width === 'desktop';
        return (
          <div class="px-4 pt-4 pb-10">
            <div class="bg-white rounded-3xl p-5 sm:p-6 border border-stone-200 mb-5">
              <div class="flex flex-wrap items-center gap-2 mb-2">
                <span class="text-[11px] font-bold uppercase tracking-wider text-orange-700 bg-orange-50 px-2.5 py-0.5 rounded-lg">{r.sectorLabel}</span>
                {crag
                  ? !cragStats(r.cragRoutes) && <Badge grade="">{r.gradeMax || 'N.D.'}</Badge>
                  : <Badge grade={r.gradeMax}>Max {r.gradeMax}{r.gradeObbl && ` (${r.gradeObbl} obbl.)`}</Badge>}
                {!crag && r.overallGrade && <Badge grade={r.overallGrade}>{r.overallGrade}</Badge>}
                {beautyValue(r.beauty) > 0 && <span class="text-amber-500 text-sm" aria-label={`Bellezza ${beautyValue(r.beauty)} su 5`}>{starsText(r.beauty)}</span>}
              </div>
              <h1 class="text-xl sm:text-2xl font-extrabold tracking-tight mb-1">{r.name}</h1>
              {crag && cragStats(r.cragRoutes) && <div class="my-2"><GradeRange stats={cragStats(r.cragRoutes)} /></div>}
              {r.openers && <p class="text-xs text-stone-500 mb-3">Apritori / Attrezzatori: <strong class="text-stone-700">{r.openers}</strong></p>}
              {r.summary && <p class="text-sm text-stone-700 leading-relaxed mb-4">{r.summary}</p>}
              <dl class={`grid gap-2.5 text-xs ${wide ? 'grid-cols-4' : 'grid-cols-2'}`}>
                {facts.map(([l, v]) => (
                  <div class="bg-stone-50 p-3 rounded-2xl border border-stone-200/70">
                    <dt class="text-[10px] font-bold uppercase text-stone-400">{l}</dt>
                    <dd class="font-extrabold text-stone-900 mt-0.5">{v || '—'}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div class={`grid gap-5 ${wide ? 'grid-cols-12' : 'grid-cols-1'}`}>
              <div class={`space-y-4 ${wide ? 'col-span-5' : ''}`}>
                {(r.photo || (r.gallery || []).length > 0) && (
                  <div class="bg-white rounded-3xl p-3 border border-stone-200">
                    {r.photo && <PhotoThumb gh={gh} name={photoName(r.photo.src)} size="large" class="w-full h-auto rounded-2xl" />}
                    {r.photo?.caption && <p class="text-[11px] text-stone-500 mt-2 px-1">{r.photo.caption}</p>}
                    {(r.gallery || []).length > 0 && (
                      <div class="mt-3 pt-3 border-t border-stone-100 grid grid-cols-2 gap-2">
                        {r.gallery.map(g => (
                          <div class="bg-stone-50 rounded-xl p-1.5 border border-stone-200">
                            <PhotoThumb gh={gh} name={photoName(g.src)} class="w-full h-24 object-cover rounded-lg" />
                            <p class="text-[10px] text-stone-500 mt-1 line-clamp-2">{g.caption}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {!crag && sketchParts(r).some(partHasDrawing) && (
                  <div class="bg-stone-900 text-white rounded-3xl p-4">
                    <div class="flex items-center justify-between mb-2">
                      <span class="text-xs font-bold text-orange-400">Schizzo della via</span>
                      <span class="text-[10px] text-stone-400">Tocca una sosta per aprire il tiro</span>
                    </div>
                    <div class="flex flex-col gap-3">
                      {sketchParts(r).map((p, k) => partHasDrawing(p) && (
                        <div>
                          {sketchParts(r).length > 1 && <div class="text-[11px] font-bold text-stone-300 mb-1">{p.label || `Parte ${k + 1}`}</div>}
                          <SketchPreview gh={gh} data={r} part={k} class="rounded-2xl border border-stone-700" />
                        </div>
                      ))}
                    </div>
                    <ul class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-stone-300">
                      {legendItems(sketchParts(r), sketchStyleOf(r)).map(it => <li class="inline-flex items-center gap-1.5"><span class="inline-flex" dangerouslySetInnerHTML={{ __html: it.svg }} />{it.label}</li>)}
                    </ul>
                  </div>
                )}
                <div class="bg-white rounded-3xl p-5 border border-stone-200 space-y-3.5 text-sm">
                  <div>
                    <div class="text-[11px] font-bold uppercase text-stone-400 mb-1">🥾 Avvicinamento</div>
                    <p class="text-stone-700 leading-relaxed">{r.approach}</p>
                    {(hasGps || r.gps?.note) && (
                      <div class="mt-2 flex items-center justify-between gap-2 bg-stone-50 px-3 py-2 rounded-xl border border-stone-200/80">
                        <span class="font-mono text-[11px] text-stone-700 min-w-0">
                          {hasGps && <span class="font-bold">{r.gps.lat.toFixed(4)}, {r.gps.lng.toFixed(4)}</span>}
                          {r.gps?.note && <span class="block font-sans text-stone-500 truncate">{r.gps.note}</span>}
                        </span>
                        {hasGps && <span class="shrink-0 text-[11px] font-bold"><span class="text-orange-700">Copia</span> <span class="text-blue-700 ml-2">Naviga ↗</span></span>}
                      </div>
                    )}
                  </div>
                  <div class="pt-3 border-t border-stone-100">
                    <div class="text-[11px] font-bold uppercase text-stone-400 mb-1">🧗 Chiodatura e Materiale</div>
                    <p class="text-stone-700">{[r.protectionType, r.gear].filter(Boolean).join(' — ')}</p>
                  </div>
                  <div class="pt-3 border-t border-stone-100">
                    <div class="text-[11px] font-bold uppercase text-stone-400 mb-1">⬇️ Discesa / Calata</div>
                    <p class="text-stone-700 leading-relaxed">{r.descent}</p>
                  </div>
                </div>
              </div>

              <div class={wide ? 'col-span-7' : ''}>
                {crag ? (
                  <div class="bg-white rounded-3xl p-5 border border-stone-200">
                    {cragStats(r.cragRoutes) && (
                      <div class="mb-5 pb-4 border-b border-stone-100">
                        <h2 class="text-base font-extrabold mb-2">Vie per grado</h2>
                        <GradeChart cragRoutes={r.cragRoutes} />
                      </div>
                    )}
                    <h2 class="text-base font-extrabold mb-3">Elenco Vie della Falesia ({(r.cragRoutes || []).length})</h2>
                    <table class="w-full text-left text-xs">
                      <thead><tr class="border-b border-stone-200 text-[10px] font-bold uppercase text-stone-400"><th class="py-2 pr-2">Via</th><th class="py-2 px-2">Grado</th><th class="py-2 px-2">Metri</th><th class="py-2 pl-2 text-right">Bellezza</th></tr></thead>
                      <tbody class="divide-y divide-stone-100">
                        {(r.cragRoutes || []).map(c => (
                          <tr>
                            <td class="py-2.5 pr-2"><div class="font-bold">{c.name}</div>{c.sectorTag && <div class="text-[10px] text-stone-400">{c.sectorTag}</div>}</td>
                            <td class="py-2.5 px-2"><span class={`font-mono font-bold px-2 py-0.5 rounded border ${gradeColors(c.grade)}`}>{c.grade}</span></td>
                            <td class="py-2.5 px-2 text-stone-500">{c.meters || '-'}</td>
                            <td class="py-2.5 pl-2 text-right font-mono text-amber-600 font-bold">{c.stars}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div class="space-y-2.5">
                    <h2 class="text-base font-extrabold">Relazione Tiro per Tiro ({(r.pitches || []).length})</h2>
                    {(r.pitches || []).map((p, i) => (
                      <div class="bg-white rounded-2xl border border-stone-200 overflow-hidden">
                        <button type="button" onClick={() => setOpenPitch(openPitch === i ? -1 : i)} class="w-full p-3.5 flex items-center justify-between gap-2 text-left">
                          <span class="flex items-center gap-2.5">
                            <span class="w-6 h-6 rounded-lg border border-stone-300" />
                            <span class="font-extrabold text-sm">{p.num}</span>
                            <Badge grade={p.grade}>{p.grade}</Badge>
                            <span class="text-xs font-semibold text-stone-500">{p.length}</span>
                          </span>
                          <span class="text-xs text-stone-400">{openPitch === i ? '▲' : '▼'}</span>
                        </button>
                        {openPitch === i && (
                          <div class="px-4 pb-4 pt-1 border-t border-stone-100 text-sm text-stone-700 leading-relaxed">
                            {p.bolts && <div class="text-[11px] font-semibold text-stone-400 mb-1">Protezioni: {p.bolts}</div>}
                            <p>{p.desc}</p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      }}
    </PreviewDialog>
  );
}

/** Rimuove script, iframe e attributi di evento dall'HTML generato dal Markdown. */
function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  doc.querySelectorAll('script,iframe,object,embed,style').forEach(n => n.remove());
  doc.querySelectorAll('*').forEach(el => {
    [...el.attributes].forEach(a => {
      if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name);
    });
  });
  return doc.body.firstChild.innerHTML;
}

export function ChapterPreviewDialog({ gh, data, body, onClose }) {
  const html = sanitize(marked.parse(body || '', { async: false, gfm: true }));
  return (
    <PreviewDialog title={data.title || 'Capitolo'} onClose={onClose}>
      {() => (
        <div class="px-4 pt-5 pb-10">
          <article class="bg-white rounded-3xl p-5 sm:p-6 border border-stone-200">
            <div class="flex items-start gap-3 mb-3">
              <span class="w-10 h-10 rounded-2xl bg-orange-50 border border-orange-200 flex items-center justify-center text-lg shrink-0" aria-hidden="true">{data.icon}</span>
              <div>
                <h2 class="text-base sm:text-lg font-extrabold leading-snug">{data.title}</h2>
                <p class="text-xs text-stone-500">{data.subtitle}</p>
              </div>
            </div>
            <div class="chapter-preview space-y-3 text-sm text-stone-700 leading-relaxed" dangerouslySetInnerHTML={{ __html: html }} />
            {(data.images || []).filter(i => i.src).length > 0 && (
              <div class="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {data.images.filter(i => i.src).map(img => (
                  <figure class="bg-stone-50 rounded-2xl p-2 border border-stone-200">
                    <PhotoThumb gh={gh} name={photoName(img.src)} size="large" class="w-full h-44 object-contain rounded-xl bg-white" />
                    <figcaption class="text-[11px] text-stone-500 mt-1.5 px-1">{img.caption}</figcaption>
                  </figure>
                ))}
              </div>
            )}
          </article>
          <style>{`.chapter-preview a{color:#c2410c;font-weight:600;text-decoration:underline}.chapter-preview ul{list-style:disc;padding-left:1.25rem}.chapter-preview ol{list-style:decimal;padding-left:1.25rem}.chapter-preview strong{color:#1c1917}`}</style>
        </div>
      )}
    </PreviewDialog>
  );
}
