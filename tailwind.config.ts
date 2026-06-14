import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-dm-sans)", "DM Sans", "sans-serif"]
      },
      colors: {
        border: "hsl(var(--border))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        brand: {
          green: "var(--brand-green)",
          "green-soft": "var(--brand-green-soft)",
          "green-dark": "var(--brand-green-dark)"
        },
        sidebar: {
          bg: "var(--sidebar-bg)",
          active: "var(--sidebar-item-active)",
          text: "var(--sidebar-text)",
          muted: "var(--sidebar-text-muted)"
        }
      },
      borderRadius: {
        card: "14px",
        control: "10px"
      },
      boxShadow: {
        soft: "0 8px 24px rgba(15, 23, 42, 0.06)",
        card: "0 1px 2px rgba(0, 0, 0, 0.05)"
      }
    }
  },
  plugins: []
};

export default config;
