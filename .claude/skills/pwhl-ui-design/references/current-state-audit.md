# Current-state audit

Baseline measured **2026-11-30** on `src/App.jsx` + `src/components/*.jsx` (branch `fix/league-security-rules`).
Re-run the command below after a clean-up and update this table, so progress is a number.

| Measure | Baseline | Target | Rule |
|---|---|---|---|
| Text under 12 px (`text-[7.5px]`…`text-[11px]`, `text-[10.5px]`) | **287** uses | 0 in manager screens | 1 |
| `text-xs` (12 px) uses | 235 | — (floor size, fine) | |
| `font-black` | **366** | scoreboard + titles only | 5 |
| Neutral scales | `slate` 655 · `gray` 352 (bg/text/border) | `slate` only | 3 |
| `indigo` (de facto brand) vs CSS `--accent-primary` slate | 269 (bg/text/border/ring) | one decided brand colour | Open decision 1 |
| One-off hues (rose, violet, purple, blue, teal, sky, green) | 61 | 0 | tokens |
| Inline `style={{` | 168 (AdminPanel 57, DataHub 80, App 17) | manager screens 0 | 4 |
| Hardcoded hex in JSX | 34 | 0 | 4 |
| `alert(` / `confirm(` | 70 (League 29, AdminPanel 12, Roster 10, App 9) | 0 | 7 |
| `rounded-[32px]` / `rounded-[28px]` / `rounded-3xl` | 25 | 0 | tokens |
| `aria-*` attributes | 5 | every icon button and live region | 9 |
| `dark:` classes | 0 | 0 — no dark mode for now (CEO, 2026-11-30) | |
| Safe-area handling | none; viewport lacks `viewport-fit=cover` | done | mobile §Safe areas |
| Drag-only interactions | Roster lineup moves (`draggable`) | tap alternative | 8 |
| Points decimals | `toFixed(1)` ×16, `toFixed(2)` ×6 | 1 decimal | tokens §Numbers |

## After the overhaul (2026-12-01, packages #72–#81)

Measured with the command below over `src/App.jsx` and every `src/components/**` file.

| Measure | Baseline | After | Note |
|---|---|---|---|
| Text under 12 px | 287 | **0** | |
| `font-black` | 366 | **6** | score / countdown numbers only |
| `gray-*` | 352 | **2** | both on the "Email all managers" trade toggle (CEO decision pending) |
| `indigo-*` | 269 | **1** | same toggle |
| Inline `style={{` | 168 | **1** | veto bar width (dynamic) |
| Hex in JSX | 34 | **4** | Google "G" logo colours (brand-required) |
| `alert(` / `confirm(` | 70 | **0** | toasts and confirm sheets (`useToast` / `useConfirm`) |
| `aria-*` attributes | 5 | **168** | |
| Drag-only interactions | Roster | **0** | tap-to-move; drag kept for mouse users |
| Safe areas / viewport-fit | none | **done** | |

## Worst screens first (suggested order, before the overhaul)

1. **`App.jsx` shell** — top nav to bottom tab bar, safe areas, tokens. Every screen benefits.
2. **Shared `Toast` + `ConfirmSheet`** — unblocks removing `alert()` everywhere.
3. **`Matchup.jsx`** — the home screen in season; heaviest 8–10 px and `font-black`.
4. **`Roster.jsx`** — tap-to-move lineup (drag fails on iPhone).
5. **`DraftRoom.jsx`** — the first peak; "you are on the clock" on mobile.
6. **`League.jsx`** — most `alert()` calls (29); trades and waivers.
7. `Players.jsx`, `PlayerCardModal.jsx`.
8. `AdminPanel.jsx`, `DataHub.jsx` — admin only, last.

## Re-measure

```bash
bash -c 'F=(src/App.jsx src/components/*.jsx src/components/*/*.jsx)
echo "tiny text:  $(grep -ohE "text-\[(7\.5|8|9|10|10\.5|11)px\]" "${F[@]}" | wc -l)"
echo "font-black: $(grep -oh "font-black" "${F[@]}" | wc -l)"
echo "gray-*:     $(grep -ohE "\b(bg|text|border)-gray-[0-9]+" "${F[@]}" | wc -l)"
echo "indigo-*:   $(grep -ohE "\b(bg|text|border|ring)-indigo-[0-9]+" "${F[@]}" | wc -l)"
echo "style={{:   $(grep -oh "style={{" "${F[@]}" | wc -l)"
echo "hex in JSX: $(grep -ohE "#[0-9a-fA-F]{6}\b" "${F[@]}" | wc -l)"
echo "alert/conf: $(grep -ohE "\b(alert|confirm)\(" "${F[@]}" | wc -l)"
echo "aria-*:     $(grep -ohE "aria-[a-z]+" "${F[@]}" | wc -l)"'
```
