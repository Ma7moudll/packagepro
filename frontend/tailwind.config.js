/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ["class"],
  content: [
    './pages/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './app/**/*.{ts,tsx}',
    './src/**/*.{ts,tsx}',
  ],
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      colors: {
        // PackagePro brand palette remapped over legacy scales so every
        // page/portal/editor surface adopts the identity at once.
        slate: {50:"#F7F5EF",100:"#EFECE3",200:"#D6D0C2",300:"#D8C5A5",400:"#4A5A62",500:"#4A5A62",600:"#29343A",700:"#29343A",800:"#142D3B",900:"#142D3B",950:"#142D3B"},
        gray: {50:"#F7F5EF",100:"#EFECE3",200:"#D6D0C2",300:"#D8C5A5",400:"#4A5A62",500:"#4A5A62",600:"#29343A",700:"#29343A",800:"#142D3B",900:"#142D3B",950:"#142D3B"},
        zinc: {50:"#F7F5EF",100:"#EFECE3",200:"#D6D0C2",300:"#D8C5A5",400:"#4A5A62",500:"#4A5A62",600:"#29343A",700:"#29343A",800:"#142D3B",900:"#142D3B",950:"#142D3B"},
        neutral: {50:"#F7F5EF",100:"#EFECE3",200:"#D6D0C2",300:"#D8C5A5",400:"#4A5A62",500:"#4A5A62",600:"#29343A",700:"#29343A",800:"#142D3B",900:"#142D3B",950:"#142D3B"},
        stone: {50:"#F7F5EF",100:"#EFECE3",200:"#D6D0C2",300:"#D8C5A5",400:"#4A5A62",500:"#4A5A62",600:"#29343A",700:"#29343A",800:"#142D3B",900:"#142D3B",950:"#142D3B"},
        blue: {50:"#DDF1E9",100:"#DDF1E9",200:"#DDF1E9",300:"#D8C5A5",400:"#087F68",500:"#087F68",600:"#087F68",700:"#055E4D",800:"#055E4D",900:"#142D3B",950:"#142D3B"},
        purple: {50:"#DDF1E9",100:"#DDF1E9",200:"#DDF1E9",300:"#D8C5A5",400:"#087F68",500:"#087F68",600:"#087F68",700:"#055E4D",800:"#055E4D",900:"#142D3B",950:"#142D3B"},
        indigo: {50:"#DDF1E9",100:"#DDF1E9",200:"#DDF1E9",300:"#D8C5A5",400:"#087F68",500:"#087F68",600:"#087F68",700:"#055E4D",800:"#055E4D",900:"#142D3B",950:"#142D3B"},
        violet: {50:"#DDF1E9",100:"#DDF1E9",200:"#DDF1E9",300:"#D8C5A5",400:"#087F68",500:"#087F68",600:"#087F68",700:"#055E4D",800:"#055E4D",900:"#142D3B",950:"#142D3B"},
        sky: {50:"#DDF1E9",100:"#DDF1E9",200:"#DDF1E9",300:"#D8C5A5",400:"#087F68",500:"#087F68",600:"#087F68",700:"#055E4D",800:"#055E4D",900:"#142D3B",950:"#142D3B"},
        cyan: {50:"#DDF1E9",100:"#DDF1E9",200:"#DDF1E9",300:"#D8C5A5",400:"#087F68",500:"#087F68",600:"#087F68",700:"#055E4D",800:"#055E4D",900:"#142D3B",950:"#142D3B"},
        teal: {50:"#DDF1E9",100:"#DDF1E9",200:"#DDF1E9",300:"#D8C5A5",400:"#087F68",500:"#087F68",600:"#087F68",700:"#055E4D",800:"#055E4D",900:"#142D3B",950:"#142D3B"},
        emerald: {50:"#DDF1E9",100:"#DDF1E9",200:"#DDF1E9",300:"#D8C5A5",400:"#087F68",500:"#087F68",600:"#087F68",700:"#055E4D",800:"#055E4D",900:"#142D3B",950:"#142D3B"},
        green: {50:"#DDF1E9",100:"#DDF1E9",200:"#DDF1E9",300:"#D8C5A5",400:"#087F68",500:"#087F68",600:"#087F68",700:"#055E4D",800:"#055E4D",900:"#142D3B",950:"#142D3B"},
        lime: {50:"#DDF1E9",100:"#DDF1E9",200:"#DDF1E9",300:"#D8C5A5",400:"#087F68",500:"#087F68",600:"#087F68",700:"#055E4D",800:"#055E4D",900:"#142D3B",950:"#142D3B"},
        pink: {50:"#DDF1E9",100:"#DDF1E9",200:"#DDF1E9",300:"#D8C5A5",400:"#087F68",500:"#087F68",600:"#087F68",700:"#055E4D",800:"#055E4D",900:"#142D3B",950:"#142D3B"},
        fuchsia: {50:"#DDF1E9",100:"#DDF1E9",200:"#DDF1E9",300:"#D8C5A5",400:"#087F68",500:"#087F68",600:"#087F68",700:"#055E4D",800:"#055E4D",900:"#142D3B",950:"#142D3B"},
        amber: {50:"#F7F5EF",100:"#EFECE3",200:"#D8C5A5",300:"#D8C5A5",400:"#D8C5A5",500:"#D8C5A5",600:"#29343A",700:"#29343A",800:"#142D3B",900:"#142D3B",950:"#142D3B"},
        yellow: {50:"#F7F5EF",100:"#EFECE3",200:"#D8C5A5",300:"#D8C5A5",400:"#D8C5A5",500:"#D8C5A5",600:"#29343A",700:"#29343A",800:"#142D3B",900:"#142D3B",950:"#142D3B"},
        orange: {50:"#F7F5EF",100:"#EFECE3",200:"#D8C5A5",300:"#D8C5A5",400:"#D8C5A5",500:"#D8C5A5",600:"#29343A",700:"#29343A",800:"#142D3B",900:"#142D3B",950:"#142D3B"},
        red: {50:"#F7F5EF",100:"#EFECE3",200:"#D8C5A5",300:"#D8C5A5",400:"#B91C1C",500:"#B91C1C",600:"#B91C1C",700:"#B91C1C",800:"#B91C1C",900:"#142D3B",950:"#142D3B"},
        rose: {50:"#F7F5EF",100:"#EFECE3",200:"#D8C5A5",300:"#D8C5A5",400:"#B91C1C",500:"#B91C1C",600:"#B91C1C",700:"#B91C1C",800:"#B91C1C",900:"#142D3B",950:"#142D3B"},
        black: "#142D3B",
        brand: {green:"#087F68",dark:"#055E4D",navy:"#142D3B",ivory:"#F7F5EF",kraft:"#D8C5A5",mint:"#DDF1E9",charcoal:"#29343A",muted:"#4A5A62",border:"#D6D0C2"},
        sidebar: {DEFAULT:"var(--sidebar-background)",foreground:"var(--sidebar-foreground)",primary:"var(--sidebar-primary)","primary-foreground":"var(--sidebar-primary-foreground)",accent:"var(--sidebar-accent)","accent-foreground":"var(--sidebar-accent-foreground)",border:"var(--sidebar-border)",ring:"var(--sidebar-ring)"},

        border: "var(--border)",
        input: "var(--input)",
        ring: "var(--ring)",
        background: "var(--background)",
        foreground: "var(--foreground)",
        primary: {
          DEFAULT: "var(--primary)",
          foreground: "var(--primary-foreground)",
        },
        secondary: {
          DEFAULT: "var(--secondary)",
          foreground: "var(--secondary-foreground)",
        },
        destructive: {
          DEFAULT: "var(--destructive)",
          foreground: "var(--destructive-foreground)",
        },
        muted: {
          DEFAULT: "var(--muted)",
          foreground: "var(--muted-foreground)",
        },
        accent: {
          DEFAULT: "var(--accent)",
          foreground: "var(--accent-foreground)",
        },
        popover: {
          DEFAULT: "var(--popover)",
          foreground: "var(--popover-foreground)",
        },
        card: {
          DEFAULT: "var(--card)",
          foreground: "var(--card-foreground)",
        },
      },
      borderRadius: { sm: "4px", md: "8px", lg: "12px", xl: "12px", "2xl": "12px", "3xl": "12px" },
      fontFamily: { sans: ["var(--font-inter)","var(--font-plex-arabic)","sans-serif"], display: ["var(--font-manrope)","var(--font-alexandria)","var(--font-plex-arabic)","sans-serif"], mono: ["var(--font-jetbrains)","monospace"] },
      boxShadow: { brand: "0 18px 45px -18px rgba(20,45,59,.28)", card: "0 10px 30px -14px rgba(20,45,59,.22)" },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
}
