import defaultTheme from 'tailwindcss/defaultTheme';

/**
 * Design tokens (roadmap 11, ADR 0013). Colours are named roles mapped to the exact
 * Tailwind shades the app already uses, so adopting a token never changes a colour.
 * The light/dark values live as CSS variables in src/index.css.
 */
const role = (name) => `rgb(var(--color-${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', ...defaultTheme.fontFamily.sans],
      },
      fontSize: {
        // Between text-xs (12px) and text-sm (14px): dense UI labels and list meta.
        ui: ['13px', { lineHeight: '18px' }],
      },
      borderRadius: {
        control: '6px',  // buttons, inputs, chips, list rows
        surface: '10px', // cards, dialogs, drawers, popovers
      },
      colors: {
        accent: {
          DEFAULT: role('accent'),       // blue-600 / blue-600
          hover: role('accent-hover'),   // blue-500 / blue-500
          soft: role('accent-soft'),     // blue-50  / blue-900 at 30% over gray-900
          fg: role('accent-fg'),         // blue-700 / blue-300: accent text on soft backgrounds
        },
        surface: {
          DEFAULT: role('surface'),      // white   / gray-900
          muted: role('surface-muted'),  // gray-50 / gray-800
          raised: role('surface-raised'),// white   / gray-800 (popovers, dialogs)
        },
        line: role('line'),              // gray-200 / gray-700 (borders)
        fg: {
          DEFAULT: role('fg'),           // gray-900 / gray-100
          muted: role('fg-muted'),       // gray-500 / gray-400
          subtle: role('fg-subtle'),     // gray-400 / gray-500
        },
        danger: {
          DEFAULT: role('danger'),       // red-600 / red-600
          hover: role('danger-hover'),   // red-500 / red-500
          fg: role('danger-fg'),         // red-600 / red-400
        },
      },
      transitionDuration: {
        DEFAULT: '150ms',
      },
    },
  },
  plugins: [
    require('@tailwindcss/typography'),
  ],
}
