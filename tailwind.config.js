/** @type {import('tailwindcss').Config} */
export default {
  // Scan tooltip source so JIT only generates classes we use
  content: ['./src/content/tooltip.ts'],
  // Prefix every class with hmx- to avoid conflicts with PocketBase's CSS
  prefix: 'hmx-',
  // Disable preflight (base reset) — we don't want to reset the host page
  corePlugins: {
    preflight: false,
  },
  theme: {
    extend: {},
  },
  plugins: [],
};
