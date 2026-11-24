/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ['"Inter Variable"', "Inter", "system-ui", "sans-serif"] },
      colors: {
        night: { 950: "#05070d", 900: "#0a0f1c", 800: "#111a2e", 700: "#1b2742" },
        glow: { teal: "#2ec4c9", violet: "#8f7cff", magenta: "#ff5fc8" },
        warn: { 400: "#ffb347", 300: "#ffcd85" },
      },
      boxShadow: { glass: "0 8px 32px rgba(0,0,0,0.45)" },
      backdropBlur: { xs: "2px" },
    },
  },
  plugins: [],
};
