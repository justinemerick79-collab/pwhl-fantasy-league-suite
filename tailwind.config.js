// Tailwind, built with the app (mobile speed plan B2, 2026-12-05). Before, the Play CDN script compiled the classes in
// the browser on every page load. Same version (3.4.17) and the default theme, as the CDN used no config.
// Only classes written out in full in these files are built: never assemble a class name from pieces at run time.
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: { extend: {} },
  plugins: [],
};
