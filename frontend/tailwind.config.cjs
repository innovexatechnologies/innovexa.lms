/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        innovexa: {
          navy: '#07182b',
          blue: '#1769d2',
          teal: '#13b8a6',
        },
      },
    },
  },
  plugins: [],
}
