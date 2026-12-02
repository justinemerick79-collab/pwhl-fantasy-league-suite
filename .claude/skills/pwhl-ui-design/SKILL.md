---
name: pwhl-ui-design
description: Design, build or review Jailbreak Fantasy Hockey screens and components so they look professional and consistent on a phone first — mobile web now, iOS and Android (Capacitor) later. Use for any change to JSX or CSS in src/, a new screen, a redesign, a UI or accessibility review, an empty/loading/error state, or when someone says a screen "looks bad", "feels cluttered" or "doesn't work on my phone". Covers Jailbreak Fantasy Hockey's design tokens, its fantasy-hockey patterns (matchup, roster, draft room, live scoring, waivers, trades) and the native-app constraints.
---

# Jailbreak Fantasy Hockey UI design

Started from the open `mobile-app-ui-design` skill (ceorkm, 2026-10). This version keeps its general rules and
adds the rules of this app: its tokens, its screens, its users and its path to the app stores.

Read `CLAUDE.md` (UI, linting, and "Mirroring Firestore data into state") before you change code.
The `ux-designer` agent owns the design system. The `mobile-lead` agent owns native constraints.

## Who we design for

- **Managers new to fantasy sports.** Many are PWHL fans first. Explain every fantasy word the first time it shows.
- **Expert managers.** They want dense stats and few taps. Give them density in tables, not on every screen.
- **On a phone, at the rink or on the couch, often during a game.** One hand. Glance, act, put the phone away.

The app is a **sports product**, not a finance dashboard. It must feel fast, confident and a little loud at the
right moments (a win, a draft pick, a champion), and calm everywhere else.

## Reference files — read the one you need

| File | Read it when |
|---|---|
| `references/design-tokens.md` | You choose a colour, text size, weight, spacing, radius, shadow or component class |
| `references/fantasy-patterns.md` | You build or change a player row, matchup, roster, draft room, live status, standings, transactions, or an empty state |
| `references/mobile-and-native.md` | Always for layout work. Covers 375 px, thumb zone, safe areas, touch, Capacitor, accessibility, French |
| `references/current-state-audit.md` | You plan a clean-up, or want to know whether a screen is better or worse than the baseline |

## The kit — use it, don't rebuild it

Components live in `src/components/ui/` (Button, IconButton, Sheet, ConfirmSheet, TextField, SearchField, Switch,
SegmentedControl, InviteCodeInput, PlayerRow, StatTable, PositionChip, StatusPill, TeamAvatar, DayPicker, Countdown,
ErrorState, EmptyState, InlineError, Skeleton, SkeletonRows, UpdatingIndicator), `src/components/PwhlTeamLabel.jsx`,
and the app shell in `src/components/shell/` (header, bottom tab bar, sheets). Feedback: `useToast()` /
`useConfirm()` from `src/contexts/FeedbackContext.jsx`. See them all with `npm run dev` → **http://localhost:5173/?kit**
(dev only; not in production builds). A pattern the kit lacks gets added to the kit first, then used.

## Process

1. **Name the job.** Write one sentence: "On this screen the manager wants to ___." Name the one thing they must see first.
2. **Find the pattern.** Look in `fantasy-patterns.md`. Reuse the pattern. Do not invent a second player row.
3. **Lay out at 375 × 667 first** (iPhone SE). Then check 390 × 844 and 1280 wide.
4. **Apply the tokens.** Use only the values in `design-tokens.md`. A value not in the file is a decision for the `ux-designer`.
5. **Design all states:** loading, empty, error, partial (some data), success, read-only, locked.
6. **Check the gates below.** Then look at it in the browser: `npm run dev` and the preview tools, at mobile width.
7. **Run `npm run lint`.** The gate is 7 accepted findings. Any new one is yours.

## Rules that are never optional

These are the rules a review fails on. Each one maps to a real problem in the audit.

1. **Text is 12 px or larger.** No `text-[8px]`, `text-[9px]`, `text-[10px]` or `text-[11px]` in new or changed code. Tiny uppercase labels are the biggest reason the app looks cramped on a phone.
2. **Touch targets are 44 × 44 px or larger.** A small icon gets padding or a larger hit area, not a larger icon.
3. **One neutral scale: `slate`.** Do not add `gray-*`. Change `gray` to `slate` in lines you touch.
4. **No hardcoded hex in JSX.** No `style={{ backgroundColor: '#4A5568' }}`. Use a token class (see `design-tokens.md`).
5. **Weights: `font-medium`, `font-semibold`, `font-bold`.** `font-black` is for scoreboard numbers and the screen title only. Do not set a whole button or label in `font-black uppercase tracking-widest`.
6. **The value beats the label.** "42.5" is large; "PTS" is small and quiet. Never the opposite.
7. **No `alert()` or `confirm()`.** Use an inline message, a toast, or a confirm sheet (`fantasy-patterns.md` → Feedback). Browser dialogs look broken in a native app.
8. **Every action works by tap.** No hover-only controls. No drag as the only way (HTML drag-and-drop does not work on iPhone). Drag can be an extra.
9. **Every icon-only button has `aria-label`.** Every input has a visible label.
10. **Colour never carries meaning alone.** LIVE has a dot **and** the word. A locked player has the lock icon **and** a reason.
11. **Fit 375 px with no sideways page scroll.** A wide stats table scrolls inside its own container, with the player column sticky.
12. **Say it the same way everywhere.** Use the project words (`TEAM_RULES.md` §7) and the UI words in `fantasy-patterns.md`.

## Minimal copy (CEO, 2026-12-01)

The design must make use obvious. Words are the last resort, not the first.

- **No marketing or explainer text in the app.** No taglines, eyebrow labels ("Professional Fantasy Sports
  Platform"), hero paragraphs, or "This screen lets you…" sentences. The landing screen is the logo, one line at most, and the buttons.
- **No body paragraphs.** An empty state is a title (≤ 5 words) and one action. A helper line only when the
  action is not clear without it, ≤ 10 words.
- **Labels only where needed.** A number in a scoreboard needs no "Score:" label. A column of numbers needs its
  header. An icon that is not universal (lock, live dot, trade arrows) needs its word or an `aria-label` + tooltip.
- **No "Label: value" pairs** when the value explains itself (a date, a team name, a record `5-2-1`).
- **Buttons are verbs, 1–2 words:** Draft, Add, Drop, Save, Trade, Join. Not "Click here to join a league".
- **Errors and confirms:** say what happened and what to do, ≤ 12 words. No Firebase codes, no apologies.
- **Explain fantasy terms once, on demand:** a small info button or the first-time empty state — not permanent text.
- Before adding a sentence, try: a better layout, an icon with label, a default value, or a disabled state with a reason.

## Taste rules (from the original skill, adjusted)

- **Hierarchy by size, weight and colour — not by more boxes.** Remove a border before you add one.
- **Spacing on the 4/8 grid** (Tailwind 1, 2, 3, 4, 6, 8, 12…). Related items close; groups twice as far apart.
- **One primary action per screen**, in the thumb zone on mobile. Everything else is secondary or a text button.
- **Soft, few shadows.** Cards use a border or a shadow, not both.
- **Celebrate the peaks** — your draft pick, a weekly win, clinching playoffs, the championship. Keep the rest quiet. No sparkles on a settings page.
- **Do not copy** finance or crypto looks (glassmorphism, neon, glow). The original skill suggests them; they do not fit here.
- **Numbers in tables use `tabular-nums`** so columns line up.

## Definition of done (paste into the PR)

```
UI checklist — pwhl-ui-design
[ ] Checked at 375 px, 390 px and desktop in the browser (screenshot attached)
[ ] No text under 12 px; no new gray-*, hex in JSX, alert() or confirm()
[ ] Touch targets ≥ 44 px; every action works by tap
[ ] Loading, empty, error and read-only states shown
[ ] Icon buttons labelled; contrast AA; colour not the only signal
[ ] Fits with 30% longer text (French)
[ ] No marketing, explainer or body paragraphs; labels only where needed
[ ] npm run lint still at 7
```

## When you are not sure

Do not invent a new token, colour or pattern in a feature PR. Make it with the closest existing one, and write
the gap in the PR. The `ux-designer` decides; open brand questions go to the CEO (`design-tokens.md` → Open decisions).
