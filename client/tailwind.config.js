/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        // Matches the Nexus logo's palette: deep navy base, vivid blue,
        // cyan accent — replaces the old flat green.
        brand: {
          50: "#eef4ff",
          100: "#dbe7ff",
          200: "#b8d0ff",
          300: "#8ab0ff",
          400: "#5586ff",
          500: "#2f62ff",
          600: "#1f47e0",
          700: "#1a39b3",
          800: "#172f8c",
          900: "#0a1454",
        },
        accent: {
          400: "#22d3ee",
          500: "#06b6d4",
        },
        navy: {
          900: "#0a1454",
          950: "#060c33",
        },
      },
      backgroundImage: {
        "brand-gradient": "linear-gradient(135deg, #0a1454 0%, #1a39b3 45%, #2f62ff 75%, #22d3ee 100%)",
        "brand-gradient-soft": "linear-gradient(135deg, #1a39b3 0%, #2f62ff 100%)",
      },
    },
  },
  plugins: [],
};
