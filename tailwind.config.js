/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src-ui/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        minecraft: ['"Minecraft"', "sans-serif"],
        minecrafter: ['"Minecrafter"', '"Minecraft"', "sans-serif"],
        mono: ['"JetBrains Mono"', "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
};
