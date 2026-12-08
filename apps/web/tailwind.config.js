/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        mt5: {
          dark: '#0a0a0b',
          panel: '#171718',
          panel2: '#1f1f20',
          border: '#3a3a3c',
          text: '#e6e6e6',
          muted: '#8a8a8f',
          accent: '#ff9d00',
          buy: '#17b07a',
          sell: '#e5484d',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [
    require('@tailwindcss/forms'),
  ],
}
