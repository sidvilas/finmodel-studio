/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: { 950: '#07142a', 900: '#0b1f3a', 800: '#12305a', 700: '#1c437a' },
        gold: { 400: '#e0b94a', 500: '#c9a227', 600: '#a8841b' },
        slate2: '#475569',
      },
      fontFamily: { sans: ['Inter', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'] },
    },
  },
  plugins: [],
};
