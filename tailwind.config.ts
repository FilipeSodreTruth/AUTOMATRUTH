import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "Inter", "sans-serif"],
        serif: ["var(--font-serif)", "Georgia", "serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"]
      },
      colors: {
        border: "hsl(var(--border))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        bg: "var(--bg)",
        panel: "var(--panel)",
        "panel-inset": "var(--panel-inset)",
        line: "var(--line)",
        accent: "var(--accent)",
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
        card: "18px",
        control: "14px"
      },
      boxShadow: {
        soft: "var(--shadow-soft)",
        lift: "var(--shadow-lift)",
        card: "var(--shadow-soft)"
      }
    }
  },
  plugins: []
};

export default config;
