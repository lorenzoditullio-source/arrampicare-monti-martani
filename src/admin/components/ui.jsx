// Componenti di base dell'editor (stile coerente con la guida)
import { useId, useRef, useState } from 'preact/hooks';

const inputCls = 'w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-[15px] text-stone-900 min-h-[44px] focus:outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-200 disabled:bg-stone-100';

export function Field({ label, required, hint, children, class: cls = '' }) {
  return (
    <label class={`flex flex-col gap-1.5 ${cls}`}>
      <span class="text-[13px] font-bold text-stone-700">
        {label}{required && <span class="text-rose-700"> *</span>}
      </span>
      {children}
      {hint && <span class="text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

export function TextInput({ value, onInput, mono, ...rest }) {
  return (
    <input
      type="text"
      class={`${inputCls} ${mono ? 'font-mono font-semibold' : ''}`}
      value={value ?? ''}
      onInput={e => onInput(e.currentTarget.value)}
      {...rest}
    />
  );
}

/** Numero decimale: accetta virgola o punto; restituisce number o undefined.
 *  Mentre si scrive il campo tiene il testo così com'è («42.», «42.60»): si sostituisce
 *  solo quando il valore arriva cambiato da fuori (es. un punto scelto sulla mappa). */
export function NumberInput({ value, onChange, step = 'any', ...rest }) {
  const [text, setText] = useState(value ?? '');
  const sent = useRef(value); // ultimo valore mandato con onChange
  const shown = value !== sent.current && parseNumberText(text) !== value ? (value ?? '') : text;
  return (
    <input
      type="text"
      inputMode="decimal"
      class={`${inputCls} font-mono`}
      value={shown}
      onInput={e => {
        const t = e.currentTarget.value;
        setText(t);
        const v = parseNumberText(t);
        sent.current = v;
        onChange(v);
      }}
      data-step={step}
      {...rest}
    />
  );
}

/** Testo di un campo numerico → number, undefined se vuoto, il testo se non è un numero. */
export function parseNumberText(t) {
  const raw = String(t ?? '').replace(',', '.').trim();
  if (raw === '') return undefined;
  const n = Number(raw);
  return isNaN(n) ? raw : n;
}

export function TextArea({ value, onInput, rows = 3, ...rest }) {
  return (
    <textarea
      class={`${inputCls} leading-relaxed resize-y`}
      rows={rows}
      value={value ?? ''}
      onInput={e => onInput(e.currentTarget.value)}
      {...rest}
    />
  );
}

export function Select({ value, onChange, options, ...rest }) {
  return (
    <select class={inputCls} value={value ?? ''} onChange={e => onChange(e.currentTarget.value)} {...rest}>
      {options.map(o => <option value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Segmented({ value, onChange, options, label }) {
  return (
    <div role="group" aria-label={label} class="grid rounded-xl border border-stone-300 overflow-hidden bg-white" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(o => {
        const on = o.value === value;
        return (
          <button
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            class={`min-h-[44px] px-3 text-sm font-bold transition ${on ? 'bg-stone-900 text-white' : 'bg-white text-stone-700 hover:bg-stone-100'}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

const btnBase = 'inline-flex items-center justify-center gap-2 rounded-xl px-4 min-h-[44px] text-sm font-bold transition disabled:opacity-50 disabled:cursor-not-allowed';
const variants = {
  primary: 'bg-orange-700 hover:bg-orange-800 text-white',
  dark: 'bg-stone-900 hover:bg-stone-800 text-white',
  soft: 'bg-orange-50 hover:bg-orange-100 text-orange-800 border border-orange-200',
  outline: 'bg-white hover:bg-stone-100 text-stone-700 border border-stone-300',
  danger: 'bg-white hover:bg-rose-50 text-rose-700 border border-rose-200',
  blue: 'bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200',
};

export function Button({ variant = 'outline', class: cls = '', type = 'button', ...rest }) {
  return <button type={type} class={`${btnBase} ${variants[variant]} ${cls}`} {...rest} />;
}

export function LinkButton({ variant = 'outline', class: cls = '', ...rest }) {
  return <a class={`${btnBase} ${variants[variant]} no-underline ${cls}`} {...rest} />;
}

export function Section({ title, actions, children, class: cls = '', anchor }) {
  const id = useId();
  return (
    <section id={anchor} aria-labelledby={id} class={`scroll-mt-20 bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 ${cls}`}>
      {(title || actions) && (
        <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
          {title && <h2 id={id} class="text-base font-extrabold">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function ErrorList({ errors, title = 'Da correggere prima di salvare' }) {
  if (!errors || !errors.length) return null;
  return (
    <div role="alert" class="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
      <div class="font-extrabold mb-1">{title}</div>
      <ul class="list-disc pl-5 space-y-0.5">{errors.map(e => <li>{e}</li>)}</ul>
    </div>
  );
}

export function Icon({ d, size = 18, stroke = 2.2, class: cls = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={stroke} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class={cls}>
      <path d={d} />
    </svg>
  );
}

export const icons = {
  route: 'M3 20l6-12 4 7 3-4 5 9z',
  pin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  book: 'M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2zM8 7h6M8 11h6',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  photo: 'M3 5h18v14H3zM21 16l-5-5-8 8M9 11.8a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6z',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v5M12 16h.01',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 14.6H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10.3 5V5a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M18 13l-6 6-6-6',
  back: 'M15 6l-6 6 6 6',
  chevron: 'M9 6l6 6-6 6',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  upload: 'M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  locate: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M2 12h3M19 12h3',
  check: 'M5 13l4 4L19 7',
  x: 'M6 6l12 12M18 6L6 18',
  pencil: 'M3 21l3.5-1 11-11-2.5-2.5-11 11zM14 6l2.5 2.5',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  external: 'M14 4h6v6M20 4l-10 10M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  menu: 'M4 6h16M4 12h16M4 18h16',
  inbox: 'M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v6H3v-6z',
  eye: 'M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeOff: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c5 0 9 4.5 10 7a13 13 0 0 1-3 4.1M6.6 6.6C4.4 8 2.8 10.1 2 12c1 2.5 5 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
};

/** Etichetta scura «Nascosta» delle schede fuori dalla guida */
export function HiddenBadge({ class: cls = '' }) {
  return (
    <span data-hidden-badge class={`inline-flex items-center gap-1 shrink-0 rounded-lg bg-stone-800 text-white text-[11px] font-bold leading-none px-1.5 py-1 ${cls}`}>
      <Icon d={icons.eyeOff} size={12} stroke={2.4} />Nascosta
    </span>
  );
}

/** Lista ripetibile con aggiungi / riordina / elimina. */
export function Repeater({ items, onChange, renderItem, newItem, addLabel = 'Aggiungi', itemLabel = i => `Elemento ${i + 1}`, empty }) {
  const move = (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const next = items.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div class="flex flex-col gap-2.5">
      {items.length === 0 && empty && <p class="text-sm text-stone-500">{empty}</p>}
      {items.map((item, i) => (
        <div class="flex gap-2 items-start rounded-2xl border border-stone-200 bg-stone-50 p-3">
          <div class="flex-1 min-w-0">
            {renderItem(item, next => onChange(items.map((x, k) => (k === i ? next : x))), i)}
          </div>
          <div class="flex flex-col gap-1.5 shrink-0">
            <button type="button" aria-label={`Sposta su: ${itemLabel(i)}`} disabled={i === 0} onClick={() => move(i, -1)} class="w-10 h-10 rounded-xl border border-stone-200 bg-white text-stone-600 disabled:opacity-30 flex items-center justify-center"><Icon d={icons.up} size={15} /></button>
            <button type="button" aria-label={`Sposta giù: ${itemLabel(i)}`} disabled={i === items.length - 1} onClick={() => move(i, 1)} class="w-10 h-10 rounded-xl border border-stone-200 bg-white text-stone-600 disabled:opacity-30 flex items-center justify-center"><Icon d={icons.down} size={15} /></button>
            <button type="button" aria-label={`Elimina: ${itemLabel(i)}`} onClick={() => onChange(items.filter((_, k) => k !== i))} class="w-10 h-10 rounded-xl border border-rose-200 bg-white text-rose-700 flex items-center justify-center"><Icon d={icons.trash} size={15} /></button>
          </div>
        </div>
      ))}
      <Button variant="soft" onClick={() => onChange(items.concat([newItem(items.length)]))}>
        <Icon d={icons.plus} size={16} />{addLabel}
      </Button>
    </div>
  );
}

export function Spinner({ label = 'Caricamento…' }) {
  return (
    <div class="flex items-center gap-3 text-sm text-stone-600" role="status">
      <span class="w-5 h-5 rounded-full border-2 border-stone-300 border-t-orange-600 animate-spin" />
      {label}
    </div>
  );
}

/** Barra di salvataggio fissa in basso, solo sugli schermi piccoli. */
export function MobileSaveBar({ onSave, busy, label = 'Salva e pubblica', disabled = false, variant = 'primary' }) {
  return (
    <div class="lg:hidden fixed bottom-0 left-0 right-0 z-[1050] bg-white/95 backdrop-blur border-t border-stone-200 px-4 pt-3" style="padding-bottom: calc(12px + env(safe-area-inset-bottom))">
      <Button variant={variant} class="w-full min-h-[50px] text-base" onClick={onSave} disabled={!!busy || disabled}>{busy || label}</Button>
    </div>
  );
}

/** Avviso di bozza non salvata trovata sul dispositivo. */
export function DraftBanner({ draft, onResume, onDiscard }) {
  if (!draft) return null;
  const when = new Date(draft.savedAt).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <div role="status" class="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950 flex flex-wrap items-center justify-between gap-3">
      <span><strong>C'è una bozza non salvata</strong> su questo dispositivo ({when}).</span>
      <span class="flex gap-2">
        <Button variant="blue" onClick={onResume}>Riprendi la bozza</Button>
        <Button onClick={onDiscard}>Elimina</Button>
      </span>
    </div>
  );
}
