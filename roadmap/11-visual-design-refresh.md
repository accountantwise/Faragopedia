# 11 — Visual Design Refresh + Unread Dots & "Unread" Filter

| Field | Value |
| --- | --- |
| Priority | P1 for part A (unread dots + filter, small and asked for by name); P2 for the rest |
| Effort | S for part A; M for parts B–D (2–3 sessions, done one view at a time) |
| Dependencies | None for part A. Parts B–D stand alone but should land **before** or **with** 10, because 10's focus rings, icon-button labels and empty states should be built on the new components rather than retrofitted |
| Repo | `Faragopedia-Sales` |
| Branches touched | `feature/unread-dots` (part A), then `feature/design-foundations`, then one `feature/restyle-<view>` per view |
| Review status | **DONE.** Part A shipped 2026-11-30 (PR #58). Part B shipped 2026-11-30 (PR #59, ADR 0013). Part C.1 shipped 2026-11-30 (PR #60). C.2 shipped 2026-11-30 (PR #61). C.3 shipped 2026-11-30 (PR #62). C.4 shipped 2026-11-30 (PR #63). C.5 shipped 2026-11-30 (PR #64). C.6 shipped 2026-11-30 (PR #65). C.7 shipped 2026-11-30 (PR #66). C.8 shipped 2026-11-30 (PR #67). C.9 shipped 2026-11-30 (PR #68). Part D (CI guard) shipped 2026-11-30 (PR #69). Code anchors checked against `main` at `79b36e7`. |

## Goal

The app works, but it still looks like a first pass. It was built quickly with Sonnet, so every component picked its own font weight, corner radius, button style and icon size. The aim is to make it look and feel like the top productivity tools (Linear, Notion, Outline, Height, Things) **without changing the colour scheme**. The blues, greys and dark mode we have stay as they are. What changes is typography, spacing, buttons, badges, icons and the sidebar.

The one feature request in here: **a dot next to unread pages**, so they're easy to spot while scrolling, and a **filter that shows only unread pages**.

## Verified current state

- **No typeface is chosen.** `tailwind.config.js` has `theme.extend: {}`, and nothing in `index.html` or `index.css` loads a font, so every machine shows its own system font (Segoe on Windows, SF on Mac, DejaVu or Cantarell on Linux). This is the biggest single reason it looks "default".
- **Heavy and inconsistent weights.** There are 52 uses of `font-bold` and 43 of `font-semibold`. Bold is used for buttons, chips, the selected sidebar item, frontmatter values and headings alike, so nothing stands out. The best apps use mostly regular and medium weights, keeping semibold for headings.
- **Four corner radii and no button component.** There are 188 `<button>`s, each styled inline, using `rounded-md` (23), `rounded-lg` (94), `rounded-xl` (30) and `rounded-2xl` (21). Primary buttons alone come in several heights and paddings (compare `MoveDialog.tsx:53`, `SourcesView.tsx:489` and `SourcesView.tsx:869`).
- **Shouty labels.** 23 places use `uppercase tracking-wider` or `tracking-widest`, often at `text-[10px]` with `font-bold`: sidebar section headers, entity-type chips, "N Selected", Settings headings. Modern apps use sentence-case, muted, medium-weight labels.
- **Icons are inconsistent.** `lucide-react` is pinned at `^0.363.0` (early 2024). Sizes are spread across `w-3`, `w-3.5`, `w-4`, `w-5` and `w-6` with no rule, and page rows use a 40%-opacity `FileText` icon (`WikiView.tsx`, page tree) that adds clutter without information.
- **Unread is shown only by bold text.** In the page tree, an unread page gets `font-semibold text-gray-900` (`WikiView.tsx` ~1383) against `text-gray-700` for read pages. That difference is hard to see while scrolling. Section headers show a count badge (~1310), and the homepage shows "· N unread" (~1804) and an Unread column, but there's no way to list just the unread pages.
- **Read state is shared.** It lives in `backend/wiki/.page-metadata.json` as `{read, read_at}` per page (spec: `docs/superpowers/specs/2026-05-12-unread-indicators-design.md`). Pages become unread when ingest or lint **creates or changes** them, so "unread" means "new or updated", not only "new". There's no record of *when* a page became unread or *why*.

## Design

### A. Unread dots and the "Unread" filter (ship first)

**Dots**
- An 8px dot in the existing accent blue (`bg-blue-500`, `dark:bg-blue-400`) sits in a fixed-width slot at the **left** of every unread page row. The slot is reserved even when there's no dot, so titles don't shift. This replaces the faint `FileText` icon in the page tree. Keep the semibold title as well, since dot plus weight is the Mail/Slack pattern.
- Apply the same dot to the search/tag result list and the section rows in the homepage table.
- Give the dot `aria-label="Unread"` (or visually hidden text), so screen readers don't rely on colour alone.
- The section-header count badges stay, restyled to the new badge style (part C).

**Filter**
- Add a toggle at the top of the page tree: **"Unread · N"** (hidden when N = 0). Turning it on swaps the tree for a **flat list of unread pages across all sections**, newest first, each showing its section name and a "New" or "Updated" label. Turning it off brings the tree back exactly as it was.
- A **"Mark all as read"** action sits in the filter header, with confirmation if N > 20.
- The homepage's "· N unread" becomes a link that opens the filter.
- Opening a page from the filter marks it read (existing behaviour) but **leaves it in the list until the filter is closed or refreshed**, so the list doesn't jump under your mouse. That's how Gmail's unread view and Linear's inbox behave.

**Small backend change** (in `wiki_manager.py`, alongside `_mark_pages_unread`):
- Extend each metadata entry to `{read, read_at, changed_at, change: "created" | "updated"}`. Set `changed_at` and `change` in `_mark_pages_unread` (ingest and lint already know whether they created or rewrote a file). Missing fields count as `updated` with `changed_at = null`, sorted last, so old metadata files still load.
- Add `POST /pages/mark-all-read`.
- Tests: created vs updated tagging, old-format metadata loads, mark-all-read.

**Naming decision for Nick:** the button could say **"New pages"** (friendlier, as Nick suggested) or **"Unread"** (accurate, since lint *updates* also show up). Recommendation: label it **"Unread"** and show "New"/"Updated" per row, so a lint touch-up doesn't look like a new company. Alternatively, keep "New pages" and give it a sub-toggle for updates.

**Later, with auth (03):** read state is shared by everyone today. Once there are logins it should become per-user (a `page_reads` table), because one person opening a page shouldn't clear it for the rest. Note this in 03; don't build it now.

### B. Design foundations (tokens, type, components)

**Typography**
- Adopt **Inter** (variable), self-hosted through `@fontsource-variable/inter`. It's free, needs no Google Fonts call, and keeps the CSP simple. Inter is the default for this class of app (Linear, Notion's UI, GitHub, Figma, Vercel). Enable `cv11` and `ss01`, plus `tabular-nums` for counts.
- Use **Inter for the UI and for page prose.** Optionally try a reading face for wiki page bodies later; don't do it in this pass.
- Define one type scale in `tailwind.config.js`: 12 / 13 / 14 / 16 / 20 / 24px, with matching line heights. The UI base is 14px (`text-sm`) and wiki prose is 15–16px.
- Weight rules: 400 for body, **500 for buttons, nav and labels**, 600 for headings and the page title. `font-bold` appears **only** in rendered markdown where authors used `**bold**`.
- Labels are sentence case, 12–13px, weight 500, muted grey. **Drop `uppercase tracking-widest`** everywhere except perhaps a single tiny overline style, if one is wanted at all.

**Colour stays, but becomes named tokens.** Map today's exact values to semantic names in the Tailwind config (`accent` = `blue-600`, `surface`, `surface-muted`, `border`, `text`, `text-muted`, `danger`, …, each with its dark-mode value). Nothing visibly changes colour. What changes is that components reference *roles*, so the next tweak is one edit, not 94.

**Shape and depth**
- Two radii: **6px** for controls (buttons, inputs, chips, list rows) and **10px** for surfaces (cards, dialogs, drawers, popovers). Retire `rounded-2xl` and `rounded-xl` on controls.
- Borders: 1px hairlines in `border` (gray-200 / gray-800). Prefer border plus subtle background over shadow.
- Shadows: none on flat UI, a soft `shadow-sm` on popovers and menus, one larger shadow for dialogs. Today's `shadow-sm` on primary buttons goes.
- Spacing: a 4px grid. Sidebar rows are 32px tall and list rows 36–40px, with consistent horizontal padding (12px).

**Shared components** (new `src/components/ui/`, small and hand-written, with no UI library unless 10 picks Radix for dialogs):
- `Button`: variants `primary` | `secondary` | `ghost` | `danger`, sizes `sm` (28px) | `md` (32px) | `lg` (40px, mobile action bars). Weight 500, 6px radius, built-in `loading` state (the existing `Loader2` idiom), built-in focus ring. This replaces the inline-styled buttons.
- `IconButton`: square, ghost by default, **`label` prop required**, which renders both `aria-label` and a tooltip. This fixes most of 10's "20+ unlabeled icon buttons" as a side effect.
- `Badge`: `neutral` | `accent` | `success` | `warning` | `danger`, 12px, weight 500, sentence case, 6px radius. This replaces the 10px uppercase chips, entity-type tags, ingested/pending pills and unread counts.
- `Input` / `Select` / `Checkbox`: one height (32px), one border, one focus style.
- `Tooltip`: CSS-only to start.
- Focus ring: a single `ring-2 ring-accent/40 ring-offset-1` utility used by everything above.

**Icons**
- Upgrade `lucide-react` to current (this is planned work under the Dependabot policy) and keep Lucide. It's the same family Linear-style apps use, so there's no need to switch.
- Two sizes: **16px** inline and in buttons, **20px** in the main nav. Use 14px only inside badges. Stroke width 1.75 throughout (set once via a wrapper or `LucideProvider`-style default).
- Icons take the text colour of their context (`currentColor`), never their own opacity hacks.
- Optional: per-entity-type icons in the tree (Clients → `Building2`, People → `User`, Productions → `Clapperboard`…), configurable in the schema. Only worth it if the tree still feels bare after the dot change.

**Motion**
- 120–150ms ease-out on hover/background/colour; 180ms on drawers and dialogs. Respect `prefers-reduced-motion`.

### C. Restyle pass, one view at a time

Apply B view by view, each as its own small PR with before/after screenshots in light and dark mode:

1. **App shell + sidebar**: the top bar (wiki name/logo, workspace switcher), nav items with 20px icons, the active item as a soft accent background with weight 500 (not bold blue), `aria-current` (from 10).
2. **Wiki page tree**: section headers become sentence-case muted labels with a count `Badge`; 32px rows; the unread dot slot from A; hover actions as `IconButton`s.
3. **Wiki page view**: page header (title 24px/600, a meta line with type `Badge`, tags, "Information correct as of"), a **logo slot** ready for Simon's feedback item 1 (logos), a 70ch reading width, a tuned `@tailwindcss/typography` theme (heading sizes, link colour = accent, quieter blockquotes and tables), the frontmatter panel as a clean two-column key/value list in regular weight (not bold blue).
4. **Sources**: list rows, status `Badge`s, the bulk-action bar as `Button`s.
5. **Chat panel**: message bubbles, input, citation styling (ready for 09).
6. **Link View, Lint, Archive**: headers, cards, badges.
7. **Dialogs and the Settings drawer**: a consistent dialog shell (title, body, right-aligned footer buttons), Settings section headings in sentence case.
8. **Homepage**: hero, disclaimer, section stats table, quick-action cards.
9. **Setup wizard**, last because it's rarely seen.

### D. Guardrails

- **No colour changes.** Every restyle PR shows before/after screenshots; if a colour visibly shifts, that's a bug.
- After the sweep, add a grep check in CI (or a simple script): no `font-bold` outside markdown rendering, no `rounded-2xl`/`rounded-xl` on buttons, no `text-[10px]`, no raw `<button className=` in views (use `Button`/`IconButton`).
- Keep a tiny `/dev/ui` route or Storybook-free gallery page (dev builds only) that renders every `ui/` component in light and dark mode, so the next change is checked in one place.

## Implementation plan

1. **Part A backend**: extend page metadata with `change` and `changed_at`; add `POST /pages/mark-all-read`; tests first. (*S*)
2. **Part A frontend**: the unread dot in the tree, search results and homepage; the "Unread · N" toggle with a flat list, New/Updated labels and mark-all-read; homepage link into the filter. Screenshot before/after. *Can ship on its own as soon as it's done.*
3. **Foundations**: Inter via fontsource; type scale, radii and semantic colour tokens in `tailwind.config.js`; `ui/` components (`Button`, `IconButton`, `Badge`, `Input`, `Tooltip`); Lucide upgrade and icon defaults; the dev-only gallery. Write an ADR (`docs/decisions/0013-design-system-foundations.md`) recording Inter, the token names, the radii and "no UI library".
4. **Restyle pass**: work through C.1–C.9, one PR each, light and dark screenshots, no behaviour changes. A good order is shell → tree → page view (the most-seen screens first), then the rest.
5. **Guardrail script** in CI (D).
6. **Verify** with webapp-testing at desktop and phone widths, in light and dark mode. Do a quick side-by-side with Linear or Outline screenshots as a sanity check on density and weight, not to copy them.

## Acceptance criteria

- Every unread page shows a dot that's visible while scrolling quickly, in light and dark mode, and screen readers announce "Unread".
- "Unread · N" shows a flat, newest-first list of unread pages labelled New/Updated. Opening one doesn't make the list jump, and "Mark all as read" clears it.
- The whole UI renders in Inter on Windows, Mac and Linux.
- `font-bold` appears only in rendered markdown; there are no uppercase-tracked labels; controls use one radius and surfaces another.
- Every button in the app is a `Button` or `IconButton`; every `IconButton` has an accessible name and a tooltip.
- Icons are 16px or 20px with one stroke width.
- Side-by-side screenshots show **no colour changes** versus today.

## Out of scope

- A colour palette change. Explicitly not wanted.
- A new logo or brand identity. Simon's company *logos on pages* (feedback item 1) just gets a slot in the page header here; fetching the logos is its own piece of work.
- Command palette, shortcuts, onboarding tour, empty states and modal focus traps → 10 (built on these components).
- Per-user read state → 03/04.
- Swapping the markdown editor → 06/07.
