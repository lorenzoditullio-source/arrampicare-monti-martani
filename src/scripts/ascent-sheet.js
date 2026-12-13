// Data, compagni e ruolo delle vie salite:
//  - la finestra «Quando e con chi?» (components/AscentSheet.astro). Si apre con l'evento
//    «ascent-edit» (editAscent in app.js, ad esempio dal messaggio dopo la spunta) o toccando
//    un elemento [data-ascent-edit="id"] (una via) o [data-ascent-edit-day="id id …"]
//    (tutte le vie salite in una falesia in una giornata);
//  - le righe che le mostrano: nella scheda di una via lunga («Salita sabato 12 dicembre»),
//    sotto le vie di una falesia («salita oggi») e sopra il loro elenco («Oggi qui: 3 vie»).
import { progress, showToast } from './app.js';
import { backCloses } from './back-close.js';
import {
  localDay, addDays, isDay, longDay, onDay, ofDay, rolesFor, roleText, cleanName, nameKey,
  partnersText, partnersShort, samePartners, recentPartners, sameDayAtCrag, cragOf, MAX_PARTNERS,
} from '../lib/ascents.js';

const SVG = {
  x: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  plus: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
};

// --- Nome, grado e luogo di una via ---------------------------------------------
// In «Le mie salite» c'è l'elenco completo (#climbs-data); nelle altre pagine i dati sono
// sugli elementi della via: [data-toggle-completed] o [data-climb-id], con data-climb-name,
// data-climb-grade e data-climb-place (o data-name e data-grade delle righe di una falesia,
// con il luogo su un contenitore [data-climb-place]).
let listed = null;
function climbsList() {
  if (!listed) {
    try { listed = JSON.parse(document.getElementById('climbs-data')?.textContent || '[]'); } catch { listed = []; }
  }
  return listed;
}
export function climbInfo(id) {
  const fromList = climbsList().find(c => c.id === id);
  if (fromList) return fromList;
  for (const el of document.querySelectorAll('[data-climb-id], [data-toggle-completed]')) {
    if ((el.dataset.climbId || el.dataset.toggleCompleted) !== id) continue;
    const name = el.dataset.climbName || el.dataset.name;
    if (!name) continue;
    return {
      id, name,
      grade: el.dataset.climbGrade || el.dataset.grade || '',
      place: el.dataset.climbPlace || el.closest('[data-climb-place]')?.dataset.climbPlace || '',
    };
  }
  return { id, name: '', grade: '', place: '' };
}
const climbName = id => climbInfo(id).name || 'via senza nome';

// --- Finestra «Quando e con chi?» ------------------------------------------------
function initSheet() {
  const dialog = document.getElementById('ascent-sheet');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  const $ = sel => dialog.querySelector(sel);
  const form = $('[data-ascent-form]');
  const subject = $('[data-ascent-subject]');
  const dateInput = $('#ascent-date');
  const dateError = $('[data-ascent-date-error]');
  const dayButtons = [...dialog.querySelectorAll('[data-ascent-set-day]')];
  const roleBox = $('[data-ascent-role-box]');
  const roleButtons = [...dialog.querySelectorAll('[data-ascent-role]')];
  const chips = $('[data-ascent-chips]');
  const input = $('#ascent-partner');
  const suggest = $('[data-ascent-suggest]');
  const mixed = $('[data-ascent-mixed]');
  const groupBox = $('[data-ascent-group-box]');
  const groupCheck = $('[data-ascent-group]');

  // Cosa si sta modificando: una via (single), con le altre vie salite lo stesso giorno
  // nella stessa falesia (others); oppure tutte le vie di una giornata in falesia (ids)
  let state = null;
  let partners = [];
  let role = '';

  const back = backCloses(() => dialog.close());
  dialog.addEventListener('close', () => {
    back.closed();
    const opener = state?.opener;
    state = null;
    // Chi usa la tastiera torna dove era (anche se il pulsante del messaggio è sparito)
    if (opener?.isConnected && (!document.activeElement || document.activeElement === document.body)) opener.focus({ preventScroll: true });
  });
  dialog.querySelectorAll('[data-ascent-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
  // Tocco sullo sfondo scuro, fuori dalla finestra: come «Annulla»
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });

  // Data
  const renderDays = () => {
    const today = localDay();
    dayButtons.forEach(b => b.setAttribute('aria-pressed', String(dateInput.value === addDays(today, Number(b.dataset.ascentSetDay)))));
  };
  const setError = text => {
    dateError.textContent = text;
    dateError.hidden = !text;
    dateInput.setAttribute('aria-invalid', String(!!text));
  };
  dayButtons.forEach(b => b.addEventListener('click', () => {
    dateInput.value = addDays(localDay(), Number(b.dataset.ascentSetDay));
    setError('');
    renderDays();
  }));
  dateInput.addEventListener('input', () => { setError(''); renderDays(); });
  dateInput.addEventListener('change', renderDays);

  // Ruolo: si sceglie con un tocco, un secondo tocco lo toglie
  const renderRole = () => roleButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ascentRole === role)));
  roleButtons.forEach(b => b.addEventListener('click', () => {
    role = role === b.dataset.ascentRole ? '' : b.dataset.ascentRole;
    renderRole();
  }));

  // Compagni: un'etichetta per nome, più i nomi già usati da toccare
  const addName = raw => {
    const name = cleanName(raw);
    if (!name || partners.length >= MAX_PARTNERS || partners.some(p => nameKey(p) === nameKey(name))) return false;
    partners.push(name);
    return true;
  };
  const addTyped = () => {
    const before = partners.length;
    input.value.split(',').forEach(addName);
    input.value = '';
    if (partners.length !== before) renderPartners(); else renderSuggestions();
  };
  const usedKeyboard = el => { try { return el.matches(':focus-visible'); } catch { return false; } };

  function renderPartners() {
    chips.querySelectorAll('.ascent-chip').forEach(c => c.remove());
    for (const name of partners) {
      const chip = document.createElement('span');
      chip.className = 'ascent-chip';
      const label = document.createElement('span');
      label.textContent = name;
      const x = document.createElement('button');
      x.type = 'button';
      x.innerHTML = SVG.x;
      x.setAttribute('aria-label', `Togli ${name}`);
      x.addEventListener('click', () => {
        const keyboard = usedKeyboard(x);
        partners = partners.filter(p => p !== name);
        renderPartners();
        if (keyboard) input.focus();
      });
      chip.append(label, x);
      chips.insertBefore(chip, input);
    }
    const full = partners.length >= MAX_PARTNERS;
    input.disabled = full;
    input.placeholder = full ? `Al massimo ${MAX_PARTNERS} compagni` : partners.length ? 'Aggiungi un nome…' : 'Scrivi un nome…';
    renderSuggestions();
  }

  function renderSuggestions() {
    suggest.querySelectorAll('button').forEach(b => b.remove());
    const typed = nameKey(input.value);
    const names = partners.length >= MAX_PARTNERS ? [] : recentPartners(progress.ascents, partners)
      .filter(n => !typed || nameKey(n).startsWith(typed) || nameKey(n).includes(` ${typed}`))
      .slice(0, 6);
    suggest.hidden = names.length === 0;
    for (const name of names) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ascent-suggest';
      b.innerHTML = SVG.plus;
      b.append(name);
      b.setAttribute('aria-label', `Aggiungi ${name}`);
      b.addEventListener('click', () => {
        const keyboard = usedKeyboard(b);
        addName(name);
        input.value = '';
        renderPartners();
        if (keyboard) input.focus();
      });
      suggest.append(b);
    }
  }

  input.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Enter') {
      // Con un nome scritto, Invio lo aggiunge; a campo vuoto salva
      if (input.value.trim()) { e.preventDefault(); addTyped(); }
    } else if (e.key === ',') {
      e.preventDefault();
      addTyped();
    } else if (e.key === 'Backspace' && !input.value && partners.length) {
      e.preventDefault();
      partners.pop();
      renderPartners();
    }
  });
  // Tastiere dei telefoni: la virgola arriva come testo
  input.addEventListener('input', () => {
    if (!input.value.includes(',')) return renderSuggestions();
    const pieces = input.value.split(',');
    const rest = pieces.pop();
    pieces.forEach(addName);
    input.value = rest.trimStart();
    renderPartners();
  });
  chips.addEventListener('click', e => { if (e.target === chips) input.focus(); });

  // --- Apertura ---------------------------------------------------------------
  function open({ id, ids, group = false, opener = null }) {
    const dayMode = Array.isArray(ids);
    const targets = (dayMode ? ids : [id]).filter(x => typeof x === 'string' && progress.isCompleted(x));
    if (!targets.length) return;
    // Una sola via nella giornata: è come aprirla da sola
    if (dayMode && targets.length === 1) return open({ id: targets[0], opener });
    const today = localDay();
    const first = progress.ascentOf(targets[0]);
    let others = [];
    if (dayMode) {
      const place = climbInfo(targets[0]).place;
      subject.textContent = `${place ? `${place} · ` : ''}${targets.length} vie ${ofDay(first.date, today)}: ${partnersText(targets.map(climbName))}`;
      const all = targets.map(t => progress.ascentOf(t).partners);
      const same = all.every(p => samePartners(p, all[0]));
      partners = [];
      all.flat().forEach(addName);
      mixed.textContent = `Ora i compagni non sono gli stessi per tutte le vie: salvando, questi valgono per tutte e ${targets.length}.`;
      mixed.hidden = same;
      role = '';
    } else {
      const info = climbInfo(targets[0]);
      subject.textContent = [info.name, info.grade, info.place].filter(Boolean).join(' · ');
      partners = [...first.partners];
      role = first.role;
      mixed.hidden = true;
      others = first.date ? sameDayAtCrag(progress.ascents, targets[0], first.date).filter(o => progress.isCompleted(o)) : [];
    }
    state = { single: dayMode ? null : targets[0], ids: targets, others, opener };

    dateInput.value = first.date;
    dateInput.max = today;
    setError('');
    renderDays();

    // Ruolo: per la via sola. In falesia (un tiro) niente comando alternato.
    roleBox.hidden = dayMode;
    const allowed = new Set(rolesFor(cragOf(targets[0]) ? 'falesia' : 'via').map(r => r.key));
    roleButtons.forEach(b => { b.hidden = !allowed.has(b.dataset.ascentRole); });
    if (!allowed.has(role)) role = '';
    renderRole();

    // «Stessa data e compagni per le altre vie di oggi qui»
    groupBox.hidden = others.length === 0;
    groupCheck.checked = others.length > 0 && group;
    if (others.length) {
      const when = ofDay(first.date, today);
      $('[data-ascent-group-title]').textContent = others.length === 1
        ? `Stessa data e compagni per l’altra via ${when} qui`
        : `Stessa data e compagni per le altre ${others.length} vie ${when} qui`;
      $('[data-ascent-group-names]').textContent = partnersText(others.map(climbName));
    }

    input.value = '';
    renderPartners();
    if (!dialog.open) {
      dialog.showModal();
      back.opened();
    }
    dialog.scrollTop = 0;
  }

  // --- Salvataggio ------------------------------------------------------------
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!state) return;
    addTyped();
    const date = dateInput.value;
    const today = localDay();
    const error = dateInput.validity.badInput || (date && (!isDay(date) || date < '1900-01-01')) ? 'Questa data non va bene: correggila o cancellala.'
      : date > today ? 'La data non può essere nel futuro.' : '';
    setError(error);
    if (error) { dateInput.focus(); return; }
    const { single } = state;
    const ids = single ? [single, ...(groupCheck.checked ? state.others : [])] : state.ids;
    const changes = {};
    for (const id of ids) {
      changes[id] = { date, partners: [...partners], role: id === single ? role : progress.ascentOf(id).role };
    }
    progress.setAscents(changes);
    const n = ids.length;
    dialog.close();
    showToast(single
      ? (n > 1 ? `Salvato, anche per ${n === 2 ? 'l’altra via' : `le altre ${n - 1} vie`} ✓` : 'Salvato ✓')
      : `Salvato per le ${n} vie ✓`);
  });

  document.addEventListener('ascent-edit', e => open(e.detail || {}));
  document.addEventListener('click', e => {
    const t = e.target instanceof Element ? e.target.closest('[data-ascent-edit], [data-ascent-edit-day]') : null;
    if (!t) return;
    e.preventDefault();
    if (t.hasAttribute('data-ascent-edit-day')) open({ ids: t.dataset.ascentEditDay.split(' ').filter(Boolean), opener: t });
    else open({ id: t.dataset.ascentEdit, group: t.dataset.ascentGroup === 'true', opener: t });
  });
}

// --- Righe nelle pagine ----------------------------------------------------------
function whoText(a) {
  return [a.partners.length ? `con ${partnersShort(a.partners)}` : '', roleText(a.role)].filter(Boolean).join(' · ');
}

function renderLines() {
  const today = localDay();

  // Scheda di una via lunga, sotto i pulsanti
  document.querySelectorAll('[data-ascent-card]').forEach(card => {
    const id = card.dataset.ascentCard;
    card.hidden = !progress.isCompleted(id);
    if (card.hidden) return;
    const a = progress.ascentOf(id);
    const longText = a.date ? longDay(a.date, today) : '';
    card.querySelector('[data-ascent-card-date]').textContent = a.date
      ? `Salita ${a.date === today ? 'oggi, ' : ''}${longText[0].toLowerCase()}${longText.slice(1)}`
      : 'Salita, senza data';
    const who = whoText(a);
    const whoEl = card.querySelector('[data-ascent-card-who]');
    whoEl.querySelector('[data-ascent-card-who-text]').textContent = who || (a.date ? 'Aggiungi compagni' : 'Aggiungi data e compagni');
    whoEl.classList.toggle('text-orange-700', !who);
    whoEl.classList.toggle('text-stone-700', !!who);
  });

  // Vie di una falesia: «salita oggi», «salita il 29 nov»
  document.querySelectorAll('[data-ascent-line]').forEach(line => {
    const id = line.dataset.ascentLine;
    const a = progress.isCompleted(id) ? progress.ascentOf(id) : null;
    line.hidden = !a?.date;
    if (line.hidden) return;
    line.querySelector('[data-ascent-line-text]').textContent = `salita ${onDay(a.date, today)}`;
    line.setAttribute('aria-label', `Salita ${onDay(a.date, today)}${a.partners.length ? `, con ${partnersText(a.partners)}` : ''}: cambia data e compagni`);
  });

  // Sopra l'elenco della falesia: «Oggi qui: 3 vie salite» (o «Ieri qui»)
  document.querySelectorAll('[data-crag-day]').forEach(box => {
    const ids = box.dataset.cragDay.split(' ').filter(id => progress.isCompleted(id));
    const yesterday = addDays(today, -1);
    const day = [today, yesterday].find(d => ids.some(id => progress.ascentOf(id).date === d));
    box.hidden = !day;
    if (!day) return;
    const dayIds = ids.filter(id => progress.ascentOf(id).date === day);
    const list = dayIds.map(id => progress.ascentOf(id).partners);
    const same = list.every(p => samePartners(p, list[0]));
    box.querySelector('[data-ascent-edit-day]').dataset.ascentEditDay = dayIds.join(' ');
    // «Crea la cartolina della giornata» (scripts/postcard.js)
    const card = box.querySelector('[data-card-open]');
    if (card) card.dataset.cardDate = day;
    box.querySelector('[data-crag-day-text]').textContent = `${day === today ? 'Oggi' : 'Ieri'} qui: ${dayIds.length} ${dayIds.length === 1 ? 'via salita' : 'vie salite'}`;
    const who = box.querySelector('[data-crag-day-who]');
    const none = list.every(p => !p.length);
    who.querySelector('[data-crag-day-who-text]').textContent = none ? 'Aggiungi compagni' : same ? `con ${partnersShort(list[0])}` : 'Compagni diversi da via a via';
    who.classList.toggle('text-orange-700', none);
    who.classList.toggle('text-stone-700', !none);
  });
}

initSheet();
renderLines();
document.addEventListener('progress-changed', renderLines);
// Pagina rimasta aperta da ieri: «oggi» diventa «ieri»
document.addEventListener('visibilitychange', () => { if (!document.hidden) renderLines(); });
