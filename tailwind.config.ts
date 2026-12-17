import type { Config } from "tailwindcss";
import palette from "./lib/theme-palette.json";

// Every colour is a CSS variable (app/theme-palette.css) so light and dark themes share the same class names.
const variable = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: ["selector", '[data-theme="dark"]'],
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ...palette,
        navy: { 950: variable("navy-950"), 900: variable("navy-900"), 800: variable("navy-800") },
        brand: { 50: variable("brand-50"), 100: variable("brand-100"), 500: variable("brand-500"), 600: variable("brand-600") },
        surface: variable("surface"),
        page: variable("page"),
        // Fixed dark navy for text and fills that must stay dark in both themes (e.g. on orange).
        ink: "#07112f",
      },
      borderColor: { DEFAULT: variable("slate-200") },
      boxShadow: { soft: "0 12px 32px rgba(10, 23, 67, 0.08)" },
      borderRadius: { xl2: "1.25rem" },
      // Inter at 900 is heavy enough to blur at small sizes; 800 keeps headings strong but readable.
      fontWeight: { black: "800" },
      fontFamily: { sans: ["var(--font-inter)", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "sans-serif"] }
    }
  },
  plugins: []
} satisfies Config;
