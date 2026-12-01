/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        ipl: { blue: '#0E1A3B', gold: '#FFD700', red: '#CE1126', green: '#0B8043' },
      },
    },
  },
  plugins: [],
}
