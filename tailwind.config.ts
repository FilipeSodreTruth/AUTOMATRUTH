import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-dm-sans)", "DM Sans", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"]
      },
      colors: {
        border: "hsl(var(--border))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        bg: "var(--bg)",
        panel: "var(--panel)",
        line: "var(--line)",
        neon: "var(--neon)",
        "green-text": "var(--green-text)",
        ink: "var(--ink)",
        muted: "var(--muted)",
        ok: "var(--ok)", warn: "var(--warn)", info: "var(--info)", danger: "var(--danger)",
        sidebar: {
          bg: "var(--sidebar-bg)",
          active: "var(--sidebar-item-active)",
          text: "var(--sidebar-text)",
          muted: "var(--sidebar-muted)"
        }
      },
      borderRadius: {
        card: "14px",
        control: "10px"
      },
      boxShadow: {
        soft: "0 8px 24px rgba(0,0,0,.25)",
        card: "0 1px 2px rgba(0,0,0,.3)"
      }
    }
  },
  plugins: []
};

export default config;
