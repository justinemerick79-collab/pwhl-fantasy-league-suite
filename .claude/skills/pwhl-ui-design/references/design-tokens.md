# Design tokens

Source of truth today: the `:root` variables and component classes in `src/index.css`.
Tailwind 3.4 is built with the app (`tailwind.config.js`, default theme, no `@apply` so far; 2026-12-05).
So a token is either a CSS variable used through a class in `index.css`, or one fixed Tailwind class named below.

## Colour

### Brand (**approved by the CEO, 2026-12-01**; in `src/index.css`)

Idea: **"rink at night"** — a deep ink navy, one electric ultramarine for actions, and a volt highlight used
only on ink. Light mode only (CEO 2026-11-30: no dark mode for now).

| Name | Hex | Token | Use for | Never |
|---|---|---|---|---|
| **Ink** | `#0B1026` | `--brand-ink` | Hero surfaces: matchup scoreboard, "you are on the clock", champion card, splash screen. Main text colour | Large page backgrounds (that is dark mode) |
| **Ultramarine** | `#3D2EFF` | `--brand-primary` | Primary buttons, active tab, links, selected state, "your team" | Status meaning (live, error) |
| Ultramarine dark | `#2F1FD6` | `--brand-primary-hover` | Hover/pressed, brand text on tints | |
| Ultramarine tint | `#EEEDFF` | `--brand-primary-tint` | Selected row, "your team" row, F chip | |
| **Volt** | `#D4FF3A` | `--brand-highlight` | On Ink only: the leading score, progress bar, your pick, clinched, champion | Text or fill on white (contrast 1.2:1) |
| **Ice** | `#F6F7FB` | `--bg-app` | Page background (replaces warm `#FAFAF8`) | |

Ultramarine scale (Tailwind-style stops, for tints and hovers):
50 `#EEEDFF` · 100 `#DCD9FF` · 200 `#BCB5FF` · 300 `#8F84FF` · 400 `#6B5CFF` · **600 `#3D2EFF`** · 700 `#2F1FD6` · 800 `#2418A8` · 900 `#1B1478` · 950 `#120E4D`.

Measured contrast (WCAG): white on Ultramarine **6.9:1** · white on Ultramarine dark 9.2:1 · Ultramarine dark on
tint 8.0:1 · Volt on Ink **16.3:1** · white on Ink 18.8:1 · `slate-400` on Ink 7.3:1 · Ink on Ice 17.6:1.
All pass AA for body text.

Why these: none of them is a PWHL team colour or the PWHL's own purple, and the brand blue does not collide with
the status colours (emerald, amber, red), so "blue = action, green = live" stays clear. It replaces two brand
colours in use today (slate `#4A5568` in CSS, `indigo` in 269 class uses) with one.

### Base (in `src/index.css`; "Today" = before 2026-12-01)

| Token | Today | New | Tailwind to use | Use for |
|---|---|---|---|---|
| `--bg-app` | `#FAFAF8` | `#F6F7FB` | `bg-[var(--bg-app)]` | Page background |
| `--bg-surface` | `#FFFFFF` | `#FFFFFF` | `bg-white` | Cards, sheets, nav |
| `--bg-surface-alt` | `#F5F5F3` | `#EEF0F5` | `bg-[var(--bg-surface-alt)]` | Table heads, segmented control track |
| `--text-primary` | `#1A1A1A` | `#0B1026` | `text-[var(--text-primary)]` | Titles, values |
| `--text-secondary` | `#6B7280` | `#64748B` | `text-slate-500` | Support text, labels |
| `--text-tertiary` | `#9CA3AF` | `#94A3B8` | `text-slate-400` | Placeholder, disabled only. **Fails AA on white (2.6:1)** |
| `--border-primary` | `#E5E5E3` | `#E6E8F0` | `border-[var(--border-primary)]` | Card and input borders |
| `--border-subtle` | `#F0F0EE` | `#EEF0F5` | `border-[var(--border-subtle)]` | Row dividers |
| `--accent-primary` | `#4A5568` | `#3D2EFF` | `bg-[var(--accent-primary)]` | `.btn-primary`; same as `--brand-primary` |
| `--accent-action` | `#059669` | same | `emerald-600` | Success, LIVE, positive point change |
| `--accent-warning` | `#D97706` | same | `amber-600` | Final (unofficial), locked, waiver pending |
| `--accent-danger` | `#DC2626` | same | `red-600` | Errors, drop, negative change, destructive actions |

The neutrals move from warm grey to cool `slate`, so they match the blue brand and the `slate` rule.

Use `var(--…)` through the arbitrary-value class (`bg-[var(--bg-app)]`). This replaces inline
`style={{ … '#E5E5E3' }}` objects (34 hardcoded hex values in JSX today; see the audit).

### Status colours — one meaning each

| Meaning | Text | Background | Border |
|---|---|---|---|
| Live / success / gain | `emerald-700` | `emerald-50` | `emerald-200` |
| Provisional / locked / pending / warning | `amber-700` | `amber-50` | `amber-200` |
| Error / loss / drop / danger | `red-700` | `red-50` | `red-200` |
| Neutral / official / info | `slate-600` | `slate-50` | `slate-200` |
| Brand (your team, selected, CTA) | `#2F1FD6` | `#EEEDFF` | `#DCD9FF` |

Do not use `rose`, `violet`, `purple`, `sky`, `blue`, `green` or `indigo` for new work. `indigo` becomes
Ultramarine; the others are one-offs today.

### Position colours (F / D / G) — approved with the brand, 2026-12-01

Positions are always exactly `F`, `D`, `G` (`normalizePosition`). Show them as a small chip with the letter;
the letter carries the meaning, the colour helps scanning.

| Position | Text | Background | Contrast |
|---|---|---|---|
| F | `#2F1FD6` (Ultramarine dark) | `#EEEDFF` | 8.0:1 |
| D | `#0E7490` (cyan-700) | `#ECFEFF` | 5.2:1 |
| G | `#A21CAF` (fuchsia-700) | `#FDF4FF` | 5.9:1 |

### PWHL team colours and logos

`pwhl_teams` docs carry `team_logo_url`. Show the logo at 20–24 px next to the team code where space allows.
Do not take PWHL team colours or marks for the app's own brand — the app is not affiliated with the PWHL.
Use team logos only to identify a real team. (Ask `growth-monetization` before any wider use of PWHL marks.)

## Logo

Files: `public/brand/jailbreak-logo.png` (480 px wide, transparent), `public/brand/icon-512.png`,
`public/brand/favicon-32.png` / `favicon-64.png`, `public/apple-touch-icon.png` (180 px). Its colours are the brand
colours: Ultramarine figure and net, Ink stick and net mesh, Volt puck.

- Place it on white or Ice. It has white cut-lines, so it does not work on Ink or a photo.
- Minimum height 32 px (header). Landing: 224–256 px wide. Sign-in sheet: 56 px tall.
- Decorative next to the name, so `alt=""`; where it stands alone, `alt="Jailbreak Fantasy Hockey"`.
- Do not recolour, crop the figure, or add effects. A simplified mark for very small sizes (16 px) does not exist yet.

## Type

Fonts are loaded in `src/index.css`: **Inter** (UI) and **Outfit** (`.font-sports`, display). Oswald was removed on 2026-12-01.

| Role | Class | Size | Weight |
|---|---|---|---|
| Score / big stat | `font-sports text-4xl tabular-nums` (`text-5xl` for the matchup score only) | 36–48 | `font-black` |
| Screen title | `font-sports text-2xl` | 24 | `font-bold` |
| Section title | `text-lg` | 18 | `font-semibold` |
| Body, rows, buttons | `text-sm` (`text-base` for inputs — stops iOS zoom) | 14 / 16 | `font-medium` / `font-semibold` |
| Labels, meta, table head | `text-xs` | 12 | `font-semibold`, uppercase allowed with `tracking-wide` |

That is **5 sizes**. The floor is `text-xs` (12 px). Inputs are 16 px (`text-base`): smaller text makes iOS Safari zoom
the page when the field gets focus.

Uppercase is for short labels (≤ 2 words) and table heads only. Never for a sentence or a button of more than 2 words.

## Numbers

| What | Format |
|---|---|
| Fantasy points | 1 decimal: `42.5`. Use 2 decimals nowhere in the manager UI (the code mixes `toFixed(1)` and `toFixed(2)` today) |
| Point change | Sign always: `+3.0`, `−1.5` (true minus sign), coloured gain/loss **and** signed |
| Record | `W-L-T` → `5-2-1` |
| Stats (G, A, +/-, SOG) | Whole numbers; `+/-` with sign |
| Goalie SV% | `.912` (3 decimals, no leading 0); GAA 2 decimals |
| Time | Local, short: `7:00 PM`. Game days are Pacific on the server — label the zone when it matters |
| Dates | `Sat, Dec 6`. Full date only in headers |

All number columns: `tabular-nums text-right`.

## Spacing, radius, shadow

- **Spacing:** Tailwind steps 1, 2, 3, 4, 6, 8, 12, 16 (4–64 px). Page side padding `px-4` on mobile, `px-6` from `md`.
  Card padding `p-4` mobile, `p-6` desktop. Do not use 5, 7, 9, 10, 11.
- **Radius:** controls and chips `rounded-lg` (8); cards `rounded-xl` (12); sheets and modals `rounded-2xl` (16);
  pills and avatars `rounded-full`. No `rounded-[32px]`, `rounded-[28px]`, `rounded-3xl`.
- **Shadow:** none on cards (they have a border). `shadow-sm` on a raised control; `shadow-lg` on menus, sheets
  and toasts only.

## Component classes in `src/index.css`

Prefer these over long class strings. If you need a variant, add it in `index.css` and list it here.

| Class | Use |
|---|---|
| `.btn-primary`, `.btn-secondary` | Buttons. Add `min-h-[44px]` until the class has it |
| `.input-field` | Text inputs (raise its font to 16 px when you next touch it) |
| `.glass-panel` | Card. (Name is legacy: it is a plain white card, not glass) |
| `.data-table`, `.data-table-wrapper` | Tables |
| `.badge` + `-neutral/-primary/-success/-warning/-danger` | Status pills |
| `.tabs-navigation`, `.tab-btn` | Segmented control |
| `.modal-overlay`, `.modal-content` | Modal (becomes a bottom sheet on mobile — see `mobile-and-native.md`) |
| `.font-sports` | Display font |
| `.animate-fade-in`, `.animate-scale-up` | Enter motion |

`src/App.css` is the stock Vite template and is not used for the app. Do not add to it.

## Open decisions (CEO / ux-designer)

Record the answer here when made. Until then, do not change these across the app in a feature PR.

1. **Brand colours.** **Decided (CEO, 2026-12-01):** Ink / Ultramarine / Volt / Ice, see Brand. Do not add
   another brand or accent colour without a new CEO decision.
2. **Position chip colours.** **Decided (CEO, 2026-12-01)** with the brand, see Position colours.
3. **Dark mode.** **Decided (CEO, 2026-11-30): no dark mode for now.** Do not add `dark:` classes. Keep every colour
   in a `:root` variable so dark mode stays a one-file change if it comes back.
4. **App name and mark.** **Decided (CEO, 2026-12-01):** the app is **Jailbreak Fantasy Hockey** (short: Jailbreak),
   with the skater-and-net logo. See Logo below.
