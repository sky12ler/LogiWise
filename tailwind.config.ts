import type { Config } from "tailwindcss";

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: { 950: "#07112f", 900: "#0b1743", 800: "#16265c" },
        brand: { 50: "#fff4ed", 100: "#ffe5d4", 500: "#ff6417", 600: "#ee4e00" }
      },
      boxShadow: { soft: "0 12px 32px rgba(10, 23, 67, 0.08)" },
      borderRadius: { xl2: "1.25rem" }
    }
  },
  plugins: []
} satisfies Config;
