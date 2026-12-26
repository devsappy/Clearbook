import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["'Plus Jakarta Sans'", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 4px)",
        sm: "calc(var(--radius) - 8px)",
      },
      spacing: {
        '4.5': '1.125rem',
      },
      boxShadow: {
        menu: "var(--ds-shadow-menu)",
        "focus-ring": "var(--ds-focus-ring)",
        "border-small": "var(--ds-shadow-border-small)",
      },
      keyframes: {
        "fade-spin": {
          "0%": { opacity: "1" },
          "100%": { opacity: "0.15" },
        },
      },
      animation: {
        "fade-spin": "fade-spin 1.2s linear infinite",
      },
      colors: {
        "context-card-border": "var(--context-card-border)",
        "contrast-fg": "var(--ds-contrast-fg)",
        "geist-background": "var(--geist-background)",
        "background-100": "var(--ds-background-100)",
        "gray-1000": "var(--ds-gray-1000)",
        "gray-1000-h": "var(--ds-gray-1000-h)",
        "gray-alpha-200": "var(--ds-gray-alpha-200)",
        "gray-alpha-400": "var(--ds-gray-alpha-400)",
        "ds-red-800": "var(--ds-red-800)",
        "ds-red-900": "var(--ds-red-900)",
        "ds-blue-700": "var(--ds-blue-700)",
        "ds-amber-800": "var(--ds-amber-800)",
        "ds-amber-850": "var(--ds-amber-850)",
        "ds-gray-100": "var(--ds-gray-100)",
        "ds-gray-400": "var(--ds-gray-400)",
        "ds-gray-700": "var(--ds-gray-700)",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        chart: {
          1: "hsl(var(--chart-1))",
          2: "hsl(var(--chart-2))",
          3: "hsl(var(--chart-3))",
          4: "hsl(var(--chart-4))",
          5: "hsl(var(--chart-5))",
        },
        forest: {
          deep: "#025033",
          dark: "#00432C",
          emerald: "#05572F",
          muted: "#3A8067",
          soft: "#CAE4D8",
          pale: "#E6F7EF",
          offwhite: "#FAFCF9",
          purewhite: "#FFFFFF",
          lightgrey: "#E5EAE7",
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
