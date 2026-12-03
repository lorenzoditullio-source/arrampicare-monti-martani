// Aspetto della guida scelto nell'editor (Personalizza la guida): colore principale e barra in alto.
// Il colore principale sostituisce l'arancio in tutto il sito: le classi orange-* di Tailwind
// leggono le variabili --acc-50 … --acc-950 (vedi tailwind.config.cjs e global.css).

/** Tavolozze (le stesse di Tailwind): nome → { 50: "#…", …, 950: "#…" } */
export const ACCENTS = {
  arancio: { label: 'Arancio', shades: { 50: '#fff7ed', 100: '#ffedd5', 200: '#fed7aa', 300: '#fdba74', 400: '#fb923c', 500: '#f97316', 600: '#ea580c', 700: '#c2410c', 800: '#9a3412', 900: '#7c2d12', 950: '#431407' } },
  verde: { label: 'Verde', shades: { 50: '#f0fdf4', 100: '#dcfce7', 200: '#bbf7d0', 300: '#86efac', 400: '#4ade80', 500: '#22c55e', 600: '#16a34a', 700: '#15803d', 800: '#166534', 900: '#14532d', 950: '#052e16' } },
  blu: { label: 'Blu', shades: { 50: '#eff6ff', 100: '#dbeafe', 200: '#bfdbfe', 300: '#93c5fd', 400: '#60a5fa', 500: '#3b82f6', 600: '#2563eb', 700: '#1d4ed8', 800: '#1e40af', 900: '#1e3a8a', 950: '#172554' } },
  rosso: { label: 'Rosso', shades: { 50: '#fef2f2', 100: '#fee2e2', 200: '#fecaca', 300: '#fca5a5', 400: '#f87171', 500: '#ef4444', 600: '#dc2626', 700: '#b91c1c', 800: '#991b1b', 900: '#7f1d1d', 950: '#450a0a' } },
  viola: { label: 'Viola', shades: { 50: '#f5f3ff', 100: '#ede9fe', 200: '#ddd6fe', 300: '#c4b5fd', 400: '#a78bfa', 500: '#8b5cf6', 600: '#7c3aed', 700: '#6d28d9', 800: '#5b21b6', 900: '#4c1d95', 950: '#2e1065' } },
  ottanio: { label: 'Ottanio', shades: { 50: '#f0fdfa', 100: '#ccfbf1', 200: '#99f6e4', 300: '#5eead4', 400: '#2dd4bf', 500: '#14b8a6', 600: '#0d9488', 700: '#0f766e', 800: '#115e59', 900: '#134e4a', 950: '#042f2e' } },
};
export const ACCENT_NAMES = Object.keys(ACCENTS);
export const DEFAULT_ACCENT = 'arancio';

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(' ');

/** Variabili CSS del colore principale, es. "--acc-50: 255 247 237; …" */
export function accentVars(name) {
  const a = ACCENTS[name] || ACCENTS[DEFAULT_ACCENT];
  return Object.entries(a.shades).map(([k, v]) => `--acc-${k}: ${rgb(v)}`).join('; ');
}

/** Colore della barra in alto (anche barra del telefono e sfondo dell'app) */
export const HEADER_COLORS = { scuro: '#1c1917', chiaro: '#ffffff' };

/** Nome dell'app sul telefono: quello scelto o "Guida <titolo breve>" */
export const appNameOf = g => (g.appName || '').trim() || `Guida ${g.shortTitle}`;
