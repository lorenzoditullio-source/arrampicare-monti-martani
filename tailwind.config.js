/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './edit.html', './assets/js/**/*.js'],
  theme: {
    extend: {
      boxShadow: {
        '2xs': '0 1px rgb(0 0 0 / 0.05)',
        xs: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
      },
      backdropBlur: {
        xs: '4px',
      },
    },
  },
  plugins: [],
};
