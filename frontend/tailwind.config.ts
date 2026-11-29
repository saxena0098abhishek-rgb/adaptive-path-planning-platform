import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        surface: {
          900: "#0A1320",
          800: "#111E30",
          700: "#16263C",
        },
        accent: {
          500: "#0ea5a4",
          400: "#2dd4bf",
        },
        warning: "#f59e0b",
        danger: "#ef4444",
      },
      boxShadow: {
        panel: "0 8px 30px rgba(0,0,0,0.25)",
      },
      fontFamily: {
        sans: ["'Manrope'", "'Segoe UI'", "sans-serif"],
        display: ["'Space Grotesk'", "'Segoe UI'", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
