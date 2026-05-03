import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        abyss: "#040404",
        ember: "#ff274b",
        slag: "#1a1a1a",
      },
      boxShadow: {
        ember: "0 0 40px rgba(255, 39, 75, 0.3)",
      },
      animation: {
        "pulse-red": "pulse-red 1.3s ease-in-out infinite",
        glitch: "glitch 3s linear infinite",
        "scan-line": "scan-line 10s linear infinite",
      },
      keyframes: {
        "pulse-red": {
          "0%, 100%": {
            boxShadow: "0 0 0 rgba(255, 39, 75, 0.2), 0 0 40px rgba(255, 39, 75, 0.18)",
            transform: "scale(1)",
          },
          "50%": {
            boxShadow: "0 0 0 12px rgba(255, 39, 75, 0), 0 0 60px rgba(255, 39, 75, 0.4)",
            transform: "scale(1.03)",
          },
        },
        glitch: {
          "0%, 100%": {
            textShadow: "-2px 0 rgba(255, 39, 75, 0.65), 2px 0 rgba(111, 240, 255, 0.35)",
          },
          "33%": {
            textShadow: "2px 0 rgba(255, 39, 75, 0.45), -1px 0 rgba(111, 240, 255, 0.6)",
          },
          "66%": {
            textShadow: "-1px 0 rgba(255, 39, 75, 0.55), 3px 0 rgba(111, 240, 255, 0.4)",
          },
        },
        "scan-line": {
          "0%": { transform: "translateY(-100%)" },
          "100%": { transform: "translateY(100vh)" },
        },
      },
    },
  },
  plugins: [],
};

export default config;
