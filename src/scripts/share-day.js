// Giornata condivisa con i compagni (pagina «Le mie salite», components/ShareDay.astro):
//  - «Manda ai compagni» in un luogo del Diario: un messaggio con il link della giornata, dal
//    menu del telefono (WhatsApp…) o copiato negli appunti sul computer;
//  - chi apre il link (…/salite/#giornata=…) o lo incolla sotto il Diario sceglie chi è fra i
//    compagni e aggiunge al suo diario le vie salite anche lui, con data e compagni.
// Niente account né server: la giornata viaggia dentro il link (lib/share-day.js).
import { progress, showToast, copyToClipboard, loadStored, storeJSON, BASE, isIOS, isStandalone } from './app.js';
import { backCloses } from './back-close.js';
import { storeKey } from '../lib/store.js';
import { buildDiary, longDay, onDay, cleanName, nameKey, partnersText } from '../lib/ascents.js';
import {
  SHARE_KEY, decodeDay, dayCodeFrom, dayLink, dayFromGroup, shareText, companionsFor, importPlan, importChanges,
} from '../lib/share-day.js';

// Il nome di chi usa la guida: lo vedono i compagni nei link che manda
const MY_NAME = storeKey('mio_nome');
const myName = () => cleanName(loadStored(MY_NAME, ''));

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const lowerFirst = s => s.charAt(0).toLocaleLowerCase('it') + s.slice(1);
// Indirizzo completo di «Le mie salite»: il link porta lì anche se si manda da un'altra pagina
const pageUrl = () => new URL(`${BASE}salite/`, location.origin).href;

function gradeHtml(grade, band) {
  if (!grade) return '';
  const cls = band ? `band-badge band-${band}` : 'bg-stone-100 text-stone-600';
  return `<span class="shrink-0 inline-flex items-center font-mono text-xs font-bold px-2 py-0.5 rounded-md whitespace-nowrap ${cls}">${esc(grade)}</span>`;
}

// Finestra dal basso: si chiude con ✕, con «indietro» e toccando lo sfondo scuro
function sheet(dialog, onClose) {
  const back = backCloses(() => dialog.close());
  dialog.addEventListener('close', () => { back.closed(); onClose?.(); });
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  return () => { dialog.showModal(); back.opened(); };
}

// --- Manda la giornata -------------------------------------------------------------
function initSend(climbs) {
  const box = document.getElementById('diario');
  const dialog = document.getElementById('share-day-sheet');
  if (!box || !dialog || typeof dialog.showModal !== 'function') return;
  const $ = sel => dialog.querySelector(sel);
  const subject = $('[data-share-subject]');
  const nameInput = $('#share-name');
  const preview = $('[data-share-preview]');
  const send = $('[data-share-send]');
  let state = null;

  // Sul telefono si apre il menu «Condividi» (WhatsApp, Telegram, mail…); sul computer si copia
  let canShare = false;
  try { canShare = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches; } catch { /* no */ }
  $('[data-share-send-label]').textContent = canShare ? 'Manda il link' : 'Copia il messaggio';
  $('[data-share-icon="share"]').hidden = !canShare;
  $('[data-share-icon="copy"]').hidden = canShare;
  $('[data-share-hint]').textContent = canShare
    ? 'Si apre il menu del telefono: scegli WhatsApp, anche il gruppo della cordata. Niente account: la giornata viaggia dentro il link.'
    : 'Il messaggio con il link si copia: incollalo in WhatsApp, in una mail o dove vuoi. Niente account: la giornata viaggia dentro il link.';

  const open = sheet(dialog, () => {
    const opener = state?.opener;
    state = null;
    if (opener?.isConnected && (!document.activeElement || document.activeElement === document.body)) opener.focus({ preventScroll: true });
  });
  dialog.querySelectorAll('[data-share-close]').forEach(b => b.addEventListener('click', () => dialog.close()));

  const currentDay = () => dayFromGroup(state.date, state.group, nameInput.value);
  const saveName = () => storeJSON(MY_NAME, cleanName(nameInput.value));
  nameInput.addEventListener('change', saveName);
  nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); nameInput.blur(); } });

  box.addEventListener('click', e => {
    const btn = e.target.closest('[data-share-day]');
    if (!btn) return;
    const day = buildDiary(climbs, progress.completed, progress.ascents).days.find(d => d.date === btn.dataset.shareDay);
    const group = day?.groups.find(g => g.key === btn.dataset.shareGroup);
    if (!group) return;
    state = { date: day.date, group, opener: btn };
    nameInput.value = myName();
    const d = currentDay();
    subject.textContent = [d.place, lowerFirst(longDay(d.date)), count(d.routes.length, 'via', 'vie')].filter(Boolean).join(' · ');
    // Il link vero è lungo: nell'anteprima se ne vede solo l'inizio
    preview.innerHTML = `${esc(shareText(d))}<span class="share-link">…${esc(BASE)}salite/#${SHARE_KEY}=…</span>`;
    open();
  });

  send.addEventListener('click', async () => {
    if (!state) return;
    saveName();
    const day = currentDay();
    const text = `${shareText(day)}\n${dayLink(pageUrl(), day)}`;
    if (canShare) {
      try {
        // Il link sta nel testo: alcune app (WhatsApp su iPhone) perdono il testo se arriva a parte
        await navigator.share({ title: 'La nostra giornata', text });
        dialog.close();
        return;
      } catch (e) {
        if (e?.name === 'AbortError') return; // menu chiuso senza scegliere
      }
    }
    copyToClipboard(text, 'Messaggio copiato: incollalo dove vuoi ✓');
    dialog.close();
  });
}

// --- Chi riceve ----------------------------------------------------------------------
function initReceive(climbs) {
  const dialog = document.getElementById('day-in-sheet');
  if (!dialog || typeof dialog.showModal !== 'function') return null;
  const $ = sel => dialog.querySelector(sel);
  const form = $('[data-day-in-form]');
  const title = $('#day-in-title');
  const subject = $('[data-day-in-subject]');
  const whoBox = $('[data-day-in-who-box]');
  const who = $('[data-day-in-who]');
  const companions = $('[data-day-in-companions]');
  const routes = $('[data-day-in-routes]');
  const addBtn = $('[data-day-in-add]');
  const iosBox = $('[data-day-in-ios]');
  const byId = new Map(climbs.map(c => [c.id, c]));
  const known = new Set(byId.keys());
  const NOBODY = '\u0000';
  // day: la giornata ricevuta; me: chi è fra i compagni (NOBODY = nessuno di questi);
  // plan: le vie rispetto al diario; code: il codice, per copiare il link
  let state = null;

  const open = sheet(dialog, () => { state = null; });
  dialog.querySelectorAll('[data-day-in-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
  $('[data-day-in-copy]').addEventListener('click', () => {
    if (state) copyToClipboard(`${pageUrl()}#${SHARE_KEY}=${state.code}`, 'Link copiato: incollalo nell’app ✓');
  });

  // Chi sono: un nome fra i compagni della giornata, oppure «nessuno di questi»
  const meName = () => (state.me && state.me !== NOBODY ? state.me : '');
  const needWho = () => state.day.partners.length > 0 && !state.me;
  const picked = () => [...routes.querySelectorAll('input[type=checkbox]:checked:not(:disabled)')].map(i => i.value);
  const fills = () => state.plan.filter(r => r.state === 'same' && r.fill).map(r => r.id);

  function renderWho() {
    who.innerHTML = [...state.day.partners.map(n => [n, n]), [NOBODY, 'Nessuno di questi']].map(([key, label]) =>
      `<button type="button" class="share-who" data-who="${esc(key)}" aria-pressed="${state.me === key}">${esc(label)}</button>`).join('');
    const list = companionsFor(state.day, meName());
    companions.classList.remove('is-error');
    companions.textContent = needWho()
      ? 'Tocca il tuo nome: gli altri diventano i tuoi compagni.'
      : list.length ? `Nel tuo diario: con ${partnersText(list)}.` : 'Nel tuo diario: senza compagni.';
  }
  who.addEventListener('click', e => {
    const b = e.target.closest('[data-who]');
    if (!b || !state) return;
    state.me = b.dataset.who;
    renderWho();
    renderAdd();
  });

  function noteOf(r) {
    if (r.state === 'missing') return 'Non c’è in questa guida: forse va aggiornata.';
    if (r.state === 'same') return r.fill ? 'Già nel diario quel giorno: aggiungo i compagni.' : 'Già nel diario quel giorno.';
    if (r.state === 'other') return r.date ? `Già nel diario ${onDay(r.date)}: se la spunti, passa a questa giornata.` : 'Già nel diario senza data: prende la data di questa giornata.';
    return '';
  }
  function renderRoutes() {
    routes.innerHTML = state.plan.map(r => {
      const c = byId.get(r.id);
      const off = r.state === 'same' || r.state === 'missing';
      // Spuntate in partenza: le vie nuove e quelle già nel diario ma senza data
      const checked = r.state === 'new' || r.state === 'same' || (r.state === 'other' && !r.date);
      const note = noteOf(r);
      return `<label class="share-route${off ? ' is-off' : ''}">
        <input type="checkbox" value="${esc(r.id)}"${checked ? ' checked' : ''}${off ? ' disabled' : ''} class="share-check">
        <span class="flex-1 min-w-0 flex flex-col">
          <span class="share-route-name">${esc(c?.name || r.name)}</span>
          ${note ? `<span class="share-route-note">${esc(note)}</span>` : ''}
        </span>
        ${gradeHtml(c?.grade || r.grade, c?.band)}
      </label>`;
    }).join('');
  }
  routes.addEventListener('change', renderAdd);

  function renderAdd() {
    const n = picked().length;
    const f = fills().length;
    addBtn.disabled = n === 0 && f === 0;
    addBtn.textContent = n > 0 ? `Aggiungi ${count(n, 'via', 'vie')} al diario`
      : f > 0 ? 'Aggiungi i compagni' : 'Niente da aggiungere';
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!state) return;
    if (needWho()) {
      companions.textContent = 'Prima tocca il tuo nome qui sopra (o «Nessuno di questi»).';
      companions.classList.add('is-error');
      who.querySelector('button')?.focus();
      return;
    }
    const ids = picked();
    const fill = fills();
    if (!ids.length && !fill.length) return;
    for (const id of ids) if (!progress.completed.includes(id)) progress.completed.push(id);
    progress.setAscents(importChanges(state.day, [...ids, ...fill], { ascents: progress.ascents, me: meName() }));
    // Il nome scelto diventa il tuo, se non l'avevi ancora scritto
    if (meName() && !myName()) storeJSON(MY_NAME, meName());
    dialog.close();
    showToast(ids.length
      ? `${ids.length === 1 ? 'Una via aggiunta' : `${ids.length} vie aggiunte`} al diario ✓`
      : `Compagni aggiunti a ${count(fill.length, 'via', 'vie')} ✓`);
    document.getElementById('diario')?.scrollIntoView({ block: 'start' });
  });

  /** Apre la giornata di un codice; false se il codice è rotto */
  return function receive(code) {
    const day = decodeDay(code);
    if (!day) return false;
    const mine = nameKey(myName());
    const match = mine ? day.partners.find(p => nameKey(p) === mine) : null;
    state = {
      day, code,
      me: match || (day.partners.length === 1 ? day.partners[0] : ''),
      plan: importPlan(day, { known, completed: progress.completed, ascents: progress.ascents }),
    };
    title.textContent = day.from ? `${day.from} ti ha mandato una giornata` : 'Un compagno ti ha mandato una giornata';
    subject.textContent = [day.place, lowerFirst(longDay(day.date))].filter(Boolean).join(' · ');
    whoBox.hidden = day.partners.length === 0;
    renderWho();
    renderRoutes();
    renderAdd();
    // iPhone: le salite dell'app sulla schermata Home sono separate da quelle di Safari
    iosBox.hidden = !(isIOS() && !isStandalone());
    if (dialog.open) dialog.close();
    open();
    // Si parte dal titolo (non dal ✕): chi usa un lettore di schermo sente chi manda cosa
    title.focus({ preventScroll: true });
    return true;
  };
}

// --- Link incollato sotto il Diario --------------------------------------------------
function initPaste(receive) {
  const box = document.querySelector('[data-day-paste]');
  if (!box) return;
  const openBtn = box.querySelector('[data-day-paste-open]');
  const form = box.querySelector('[data-day-paste-box]');
  const input = box.querySelector('[data-day-paste-input]');
  const error = box.querySelector('[data-day-paste-error]');

  const tryText = (text, quiet = false) => {
    const code = dayCodeFrom(text);
    if (code && receive(code)) {
      input.value = '';
      error.hidden = true;
      return true;
    }
    if (!quiet) {
      error.textContent = code ? 'Il link è incompleto: chiedi di rimandarlo.' : 'Questo non è il link di una giornata.';
      error.hidden = false;
    }
    return false;
  };
  const showForm = () => {
    form.hidden = false;
    input.focus();
  };

  openBtn.addEventListener('click', async () => {
    // Prima si prova a leggere gli appunti (il telefono chiede il permesso); altrimenti un campo
    try {
      const text = await navigator.clipboard.readText();
      if (tryText(text, true)) return;
    } catch { /* appunti non leggibili */ }
    showForm();
  });
  input.addEventListener('input', () => { error.hidden = true; if (dayCodeFrom(input.value)) tryText(input.value); });
  form.addEventListener('submit', e => { e.preventDefault(); tryText(input.value); });
}

export function initShareDay(climbs) {
  initSend(climbs);
  const receive = initReceive(climbs);
  if (!receive) return;
  initPaste(receive);
  // Link aperto: si toglie il codice dall'indirizzo (ricaricando la pagina non si riapre)
  const fromAddress = () => {
    const code = dayCodeFrom(location.hash);
    if (!code) return;
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch { /* no */ }
    if (!receive(code)) showToast('Il link della giornata è incompleto: chiedi di rimandarlo');
  };
  fromAddress();
  // Un altro link aperto con la pagina già aperta (app installata)
  window.addEventListener('hashchange', fromAddress);
}
