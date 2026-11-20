import type { Config } from "tailwindcss";

export default {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        ws: {
          blue: "#004E91",
          deep: "#003366",
          mid: "#0066B3",
          tint: "#DCEBFA",
          tint2: "#CFE6FF",
          bg: "#F6F8FB",
          red: "#E83848",
          muted: "#5B6B7C",
          border: "#E3E8EF",
        },
      },
      fontFamily: {
        sans: ['"DM Sans"', "system-ui", "sans-serif"],
        display: ['"Space Grotesk"', '"DM Sans"', "sans-serif"],
      },
      boxShadow: {
        soft: "0 1px 2px rgba(15,28,46,0.04), 0 8px 24px rgba(15,28,46,0.06)",
      },
    },
  },
  plugins: [],
} satisfies Config;
