// Diario di «Le mie salite»: le salite per giornata (dalla più recente) e per luogo, con
// compagni e ruolo in cordata. Si tocca una via per cambiarli (finestra «Quando e con chi?»,
// scripts/ascent-sheet.js). In fondo il PDF del diario (lib/diary-pdf.js): sul telefono si
// apre il menu per salvarlo, stamparlo o mandarlo; sul computer si scarica.
import { progress, showToast, BASE } from './app.js';
import { buildDiary, longDay, localDay, addDays, partnersText, roleText } from '../lib/ascents.js';
import { diaryPdf, diaryPdfName, climbDetails } from '../lib/diary-pdf.js';

// Diario chiuso: le giornate più recenti e qualche via senza data; il resto con «Mostra tutto»
const DAYS_SHOWN = 4;
const UNDATED_SHOWN = 3;

const ICON = {
  check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  pin: '<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  people: '<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></svg>',
  chevron: '<svg class="w-4 h-4 shrink-0 text-stone-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>',
  send: '<svg class="w-[17px] h-[17px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/></svg>',
  card: '<svg class="w-[17px] h-[17px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L6 21"/></svg>',
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function gradeHtml(climb) {
  if (!climb.grade) return '';
  const cls = climb.band ? `band-badge band-${climb.band}` : 'bg-stone-100 text-stone-600';
  return `<span class="shrink-0 inline-flex items-center gap-1 font-mono text-xs font-bold px-2 py-0.5 rounded-md whitespace-nowrap ${cls}">${climb.band ? '<span class="w-1.5 h-1.5 rounded-full band-dot" aria-hidden="true"></span>' : ''}${esc(climb.grade)}</span>`;
}

// Una via del diario: tutta la riga apre la finestra per cambiarne data, compagni e ruolo
function rowHtml({ climb, ascent }, withPartners) {
  const sub = [
    climb.kind === 'via' ? `via lunga${climb.pitches ? ` · ${count(climb.pitches, 'tiro', 'tiri')}` : ''}` : '',
    withPartners && ascent.partners.length ? `con ${partnersText(ascent.partners)}` : '',
    roleText(ascent.role),
  ].filter(Boolean).join(' · ');
  return `<button type="button" data-ascent-edit="${esc(climb.id)}" class="diary-row">
    <span class="diary-check">${ICON.check}</span>
    <span class="flex-1 min-w-0 flex flex-col">
      <span class="text-sm font-bold text-stone-900">${esc(climb.name)}</span>
      ${sub ? `<span class="text-xs text-stone-600">${esc(sub)}</span>` : ''}
    </span>
    ${gradeHtml(climb)}
    ${ICON.chevron}
  </button>`;
}

// «Cartolina»: la scheda della falesia (o della via lunga, se è una sola) apre la finestra
// della cartolina di quel giorno (scripts/postcard.js)
function cardHref(group, date) {
  const first = group.items[0]?.climb;
  if (!first) return '';
  if (first.kind === 'falesia') return `${BASE}via/${encodeURIComponent(group.key)}/?cartolina=${date}`;
  return group.items.length === 1 ? `${BASE}via/${encodeURIComponent(first.id)}/?cartolina=${date}` : '';
}

// Un luogo della giornata, con i compagni se sono gli stessi per tutte le sue vie.
// «Manda ai compagni»: il link della giornata (scripts/share-day.js)
function groupHtml(group, date) {
  const ids = group.items.map(it => it.climb.id);
  const card = cardHref(group, date);
  let who = '';
  if (group.partners?.length) {
    who = `<p class="diary-who">${ICON.people}<span>con ${esc(partnersText(group.partners))}</span></p>`;
  } else if (group.partners) {
    const target = ids.length > 1 ? `data-ascent-edit-day="${esc(ids.join(' '))}"` : `data-ascent-edit="${esc(ids[0])}"`;
    who = `<button type="button" ${target} class="diary-add">${ICON.people}<span>Aggiungi compagni</span></button>`;
  }
  const place = `<p class="diary-place">${ICON.pin}<span>${esc(group.place || 'Altro')}</span></p>`;
  return `<div class="diary-group">
    ${card ? `<div class="diary-head">${place}<a href="${esc(card)}" data-diary-card class="diary-card">${ICON.card}<span>Cartolina</span></a></div>` : place}
    ${who}
    <div class="diary-rows">${group.items.map(it => rowHtml(it, group.partners === null)).join('')}</div>
    <div class="diary-actions">
      <button type="button" data-share-day="${esc(date)}" data-share-group="${esc(group.key)}" class="diary-share">${ICON.send}<span>Manda ai compagni</span></button>
    </div>
  </div>`;
}

function dayHtml(day, today) {
  const n = day.groups.reduce((s, g) => s + g.items.length, 0);
  const when = day.date === today ? 'oggi · ' : day.date === addDays(today, -1) ? 'ieri · ' : '';
  return `<div class="flex flex-col gap-2.5">
    <div class="flex items-baseline justify-between gap-2">
      <h3 class="text-[15px] font-extrabold text-stone-900">${esc(longDay(day.date, today))}</h3>
      <span class="shrink-0 text-xs text-stone-600">${when}${count(n, 'via', 'vie')}</span>
    </div>
    ${day.groups.map(g => groupHtml(g, day.date)).join('')}
  </div>`;
}

function undatedHtml(all, shown) {
  return `<div class="flex flex-col gap-2">
    <div class="flex items-baseline justify-between gap-2">
      <h3 class="text-[15px] font-extrabold text-stone-600">Senza data</h3>
      <span class="shrink-0 text-xs text-stone-600">${count(all.length, 'via', 'vie')}</span>
    </div>
    <p class="text-xs text-stone-600 leading-relaxed">Vie segnate senza data, ad esempio prima di questa novità.</p>
    ${shown.map(({ climb, ascent }) => {
      const sub = [climbDetails(climb), ascent.partners.length ? `con ${partnersText(ascent.partners)}` : '', roleText(ascent.role)].filter(Boolean).join(' · ');
      return `<button type="button" data-ascent-edit="${esc(climb.id)}" class="diary-undated">
        <span class="diary-check">${ICON.check}</span>
        <span class="flex-1 min-w-0 flex flex-col">
          <span class="text-sm font-bold text-stone-900">${esc(climb.name)}</span>
          <span class="text-xs text-stone-600">${esc(sub)}</span>
        </span>
        <span class="diary-add-pill">Aggiungi data</span>
      </button>`;
    }).join('')}
  </div>`;
}

// Colore principale della guida, per il titolo nel PDF
function accentHex() {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--acc-700').trim().split(/\s+/).map(Number);
    if (v.length === 3 && v.every(n => n >= 0 && n <= 255)) return `#${v.map(n => n.toString(16).padStart(2, '0')).join('')}`;
  } catch { /* colore di riserva */ }
  return '#c2410c';
}

export function initDiary(climbs) {
  const box = document.getElementById('diario');
  if (!box) return;
  const list = box.querySelector('[data-diary-list]');
  const empty = box.querySelector('[data-diary-empty]');
  const summary = box.querySelector('[data-diary-summary]');
  const more = box.querySelector('[data-diary-more]');
  const actions = box.querySelector('[data-diary-actions]');
  let expanded = false;

  function render() {
    const today = localDay();
    const d = buildDiary(climbs, progress.completed, progress.ascents);
    const days = expanded ? d.days : d.days.slice(0, DAYS_SHOWN);
    const undated = expanded ? d.undated : d.undated.slice(0, UNDATED_SHOWN);
    const hidden = d.days.length - days.length + d.undated.length - undated.length;
    list.innerHTML = [
      ...days.map(day => dayHtml(day, today)),
      undated.length ? undatedHtml(d.undated, undated) : '',
    ].filter(Boolean).join('<div class="h-px bg-stone-200" aria-hidden="true"></div>');
    list.hidden = d.count === 0;
    empty.hidden = d.count > 0;
    summary.textContent = d.days.length ? count(d.days.length, 'giornata', 'giornate') : d.count ? count(d.count, 'via', 'vie') : '';
    more.hidden = !expanded && hidden === 0;
    more.textContent = expanded ? 'Mostra meno' : 'Mostra tutto il diario';
    more.setAttribute('aria-expanded', String(expanded));
    actions.hidden = d.count === 0;
  }

  more.addEventListener('click', () => {
    expanded = !expanded;
    render();
    if (!expanded && box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start' });
  });
  document.addEventListener('progress-changed', render);
  // Pagina rimasta aperta da ieri: «oggi» diventa «ieri»
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  render();
  initPdf(box, climbs);
}

// --- PDF del diario ------------------------------------------------------------------

// Logo della guida per il PDF, preparato in anticipo: al tocco il PDF deve crearsi subito
// (il menu «Condividi» del telefono si apre solo subito dopo il tocco). L'icona dell'app
// si disegna su fondo bianco, con gli angoli arrotondati, e diventa un JPEG.
async function prepareLogo(src, size = 300) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  const r = size * 0.22;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.arcTo(size, 0, size, size, r);
  ctx.arcTo(size, size, 0, size, r);
  ctx.arcTo(0, size, 0, 0, r);
  ctx.arcTo(0, 0, size, 0, r);
  ctx.closePath();
  ctx.clip();
  // L'immagine riempie il quadrato, come nelle icone dell'app
  const scale = Math.max(size / img.naturalWidth, size / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  if (!blob) throw new Error('JPEG non disponibile');
  return { width: size, height: size, jpeg: new Uint8Array(await blob.arrayBuffer()) };
}

function initPdf(box, climbs) {
  const btn = box.querySelector('[data-diary-pdf]');
  const hint = box.querySelector('[data-diary-pdf-hint]');
  if (!btn) return;
  // Il logo si prepara quando il telefono è libero; se non si riesce, il PDF esce senza
  let logo = null;
  const logoSrc = box.dataset.pdfLogo;
  if (logoSrc) {
    const start = () => prepareLogo(logoSrc)
      .then(l => { logo = l; btn.dataset.logoReady = ''; })
      .catch(e => console.warn('Logo del PDF non disponibile', e));
    if ('requestIdleCallback' in window) requestIdleCallback(start, { timeout: 2000 });
    else setTimeout(start, 300);
  }
  // Telefono con il menu «Condividi» per i file: lo si apre subito dopo il tocco
  let share = false;
  try {
    share = matchMedia('(pointer: coarse)').matches
      && !!navigator.canShare?.({ files: [new File(['%PDF'], 'diario.pdf', { type: 'application/pdf' })] });
  } catch { /* non supportato */ }
  if (share && hint) hint.textContent = 'Si apre il menu del telefono: lo salvi, lo stampi o lo mandi.';

  btn.addEventListener('click', async () => {
    const now = new Date();
    const name = diaryPdfName(now);
    let file;
    try {
      const bytes = diaryPdf({ title: box.dataset.guideTitle, climbs, completed: progress.completed, ascents: progress.ascents, now, accent: accentHex(), logo });
      file = new File([bytes], name, { type: 'application/pdf' });
    } catch (e) {
      console.error(e);
      showToast('Non sono riuscito a creare il PDF');
      return;
    }
    if (share) {
      try {
        await navigator.share({ files: [file], title: 'Diario delle salite' });
        return;
      } catch (e) {
        if (e?.name === 'AbortError') return; // menu chiuso senza scegliere
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    showToast(`PDF salvato: ${name}`);
  });
}
