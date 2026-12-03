/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{astro,html,js,jsx,ts,md}'],
  theme: {
    extend: {
      // Colore principale della guida (scelto nell'editor): le classi orange-* leggono le
      // variabili --acc-* (valori in global.css e, per la tavolozza scelta, in Base.astro)
      colors: {
        orange: Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map(k => [k, `rgb(var(--acc-${k}) / <alpha-value>)`])),
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        // Caratteri a spaziatura fissa di sistema: un file in meno da scaricare
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', '"Liberation Mono"', 'monospace'],
      },
      boxShadow: {
        '2xs': '0 1px rgb(0 0 0 / 0.05)',
        xs: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
      },
      backdropBlur: { xs: '4px' },
    },
  },
  plugins: [],
};
