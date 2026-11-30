// Bozze automatiche: le modifiche non ancora salvate restano sul dispositivo,
// così non si perdono se il browser si chiude o il telefono si blocca.
import { useEffect, useRef } from 'preact/hooks';

const PREFIX = 'martani_draft:';

export function loadDraft(key) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearDraft(key) {
  try { localStorage.removeItem(PREFIX + key); } catch { /* storage non disponibile */ }
}

/** Salva `value` (con un breve ritardo) finché `active` è vero. */
export function useAutosave(key, value, active) {
  const timer = useRef(null);
  useEffect(() => {
    if (!active) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      try {
        localStorage.setItem(PREFIX + key, JSON.stringify({ value, savedAt: new Date().toISOString() }));
      } catch { /* storage pieno o non disponibile: si continua senza bozza */ }
    }, 600);
    return () => clearTimeout(timer.current);
  }, [key, JSON.stringify(value), active]);
}

/** Bozza da proporre all'apertura: solo se diversa da quanto è già pubblicato. */
export function pendingDraft(key, current) {
  const d = loadDraft(key);
  if (!d) return null;
  if (JSON.stringify(d.value) === JSON.stringify(current)) { clearDraft(key); return null; }
  return d;
}
