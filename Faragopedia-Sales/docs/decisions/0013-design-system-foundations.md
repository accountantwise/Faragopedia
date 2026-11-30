# ADR-0013: Design system foundations (Inter, colour roles, shared components)

> **Status:** Accepted
> **Date:** 2026-11-30
> **Decided by:** Nick + Claude

## Context

Roadmap 11 (`roadmap/11-visual-design-refresh.md` at the repo root) found the UI
looks unfinished next to the productivity tools it competes with (Linear,
Notion, Outline). Nick likes the current colours and wants them kept. The causes
were typography, weight, shape and component consistency:

- No typeface was set, so each OS showed its own system font.
- 52 `font-bold` and 43 `font-semibold`, four corner radii on controls, 188
  buttons each styled inline, 23 uppercase tracked labels.
- `lucide-react` 0.363 (early 2024) at five icon sizes and the default 2px stroke.

## Decision

- **Font: Inter (variable), self-hosted** via `@fontsource-variable/inter`
  (pinned 5.3.0). No Google Fonts request, so the CSP needs no change
  (`font-src 'self'`). Browsers fetch only the unicode-range subsets a page
  uses (~48 KB for Latin). Features `cv11` and `ss01` are on globally.
- **Colour roles, same colours.** `tailwind.config.js` defines `accent`,
  `surface`, `line`, `fg`, `danger` (with variants) as CSS variables set in
  `src/index.css` for light and `.dark`. Every value is the exact Tailwind shade
  in use today; dark `accent-soft` is today's `blue-900/30` pre-blended over
  `gray-900`. Adopting a role must not change what anyone sees.
- **Shape.** Two radii: `rounded-control` (6px) for buttons, inputs, chips and
  rows; `rounded-surface` (10px) for cards, dialogs, drawers and popovers.
- **Type scale.** Tailwind's 12/14/16/20/24px plus `text-ui` (13px/18px).
  Weights: 400 body, 500 controls and labels, 600 headings. Bold only where an
  author wrote it in markdown. Labels are sentence case (no `uppercase
  tracking-widest`).
- **Shared components, hand-written, no UI library**, in
  `src/components/ui/`: `Button` (primary/secondary/ghost/danger; sm 28px,
  md 32px, lg 40px; `loading`), `IconButton` (`label` is required and becomes
  the `aria-label` and tooltip), `Badge`, `Input`/`Select`/`Checkbox`,
  CSS-only `Tooltip`, and a shared `.focus-ring`. Roadmap 10 may still pick
  Radix or native `<dialog>` for modals; that is separate.
- **Icons:** `lucide-react` pinned at 1.73.0 (no renames affected us). A
  `LucideProvider` in `main.tsx` sets stroke width 1.75 for every icon. Sizes:
  16px (`w-4 h-4`) inline and in buttons, 20px in the main nav.
- **Dev gallery:** on the Vite dev server, `/?ui` renders every shared
  component in light and dark. The check is `import.meta.env.DEV`, so it is
  not in the production bundle.
- **Motion:** default transition 150ms; `prefers-reduced-motion` turns
  transitions and animations off.
- **Guard (added with roadmap 11 part D):** `npm run check:ui`
  (`frontend/scripts/check-ui.mjs`) runs in CI before the build. It fails on
  `font-bold`, tiny arbitrary text sizes (`text-[8px]`–`text-[11px]`), and,
  outside `components/ui/`, a raw `<button>` without `focus-ring` or with
  `rounded-xl`/`2xl`. Raw buttons are still allowed for rows, chips and cards
  that `Button`/`IconButton` don't fit; they just need a visible keyboard
  focus. A deliberate exception takes a `ui-guard-ignore` comment with a reason.

## Consequences

- This PR changes what users see in two ways only: the font becomes Inter
  everywhere, and icon strokes are slightly lighter. Views adopt the new
  components one at a time (roadmap 11 part C), each with before/after
  screenshots in light and dark.
- New code should use `ui/` components and colour roles rather than raw
  `bg-blue-600` / `text-gray-500` and inline button styles.
- The Lucide and Inter pins are deliberate. Dependabot proposes updates;
  Lucide releases almost daily, so take them in batches.
- Once part C is done, a CI grep check (roadmap 11 part D) will stop
  regressions: no `font-bold` outside markdown, no `text-[10px]`, no raw
  `<button className=` in views.
