# UI overhaul — inventory and working list

**Goal:** every screen clean, minimal and consistent, phone first (most managers are on mobile), and ready to wrap
as iOS/Android apps. Standard: the `pwhl-ui-design` skill (`.claude/skills/pwhl-ui-design/`), including the
minimal-copy rule (CEO, 2026-12-01).

**Source:** six read-only code audits, 2026-12-01, commit `17e7136`. Full findings with file:line, fix and size:

| Area | Audit | Findings | P1 |
|---|---|---|---|
| App shell, landing, sign-in, Get Started | [audits/shell.md](audits/shell.md) | 57 (SH) | 21 |
| Matchup, result modal, live badge, playoff bracket | [audits/matchup.md](audits/matchup.md) | 44 (MU) | 18 |
| Roster, player card, team label | [audits/roster.md](audits/roster.md) | 51 (RO, PC, PT) | 13 |
| Players, Draft room | [audits/players-draft.md](audits/players-draft.md) | 45 (PL, DR) | 20 |
| League: standings, moves, settings, LM Toolset | [audits/league.md](audits/league.md) | 39 (LG, SC) | 17 |
| Admin console, Data Hub (admin only) | [audits/admin.md](audits/admin.md) | 26 (AD, DH) | 0 |
| **Total** | | **262** | **89** |

P1 = blocks mobile use or looks broken on first view · P2 = inconsistency or clutter · P3 = polish.
Each work package below lists the finding IDs it closes. Tick the box when merged.

---

## How the app is built after the overhaul

One component kit, used by every screen. Today each screen hand-rolls its own buttons, modals, chips, player rows
and empty states (3 different position-chip schemes, 2 copies of the player card, 70+ browser dialogs).

### Foundation — `src/index.css`, `index.html`

Tokens are already in place (brand approved 2026-12-01). Fix the base classes so every screen inherits the fixes:
`.btn-*` 44 px / 14 px / 8 px radius / focus ring · `.input-field` 16 px · global `:focus-visible` ·
`prefers-reduced-motion` · badge text at `-700` on `-50` · `.modal-content` becomes a bottom sheet under 768 px ·
`viewport-fit=cover` + safe areas · `100dvh` · trim fonts · pin Tailwind CDN · favicon/theme colour.

### Kit — `src/components/ui/` (build once, then use everywhere)

| Component | Replaces / used by |
|---|---|
| `Button`, `IconButton` | Every button; 44 px min, loading spinner, `aria-label` required on icon-only |
| `Sheet` | Every modal: auth, player card, add/claim, trade builder, draft lobby, result, menus. Bottom sheet on mobile, centred on desktop, Escape/backdrop/back close, focus trap |
| `ConfirmSheet` | Every `confirm()` and every unconfirmed destructive/app-wide action (drop, reject/cancel trade, veto, delete league, global clock, role change) |
| `Toast` (+ provider, Undo) | Every success `alert()` |
| `InlineError`, `ErrorState` (Retry) | Every failure `alert()` and every console-only load error |
| `EmptyState` | Title ≤ 5 words + one action. No league, waiting for teams, off week, bye, no games, no claims… |
| `Skeleton`, `UpdatingIndicator` | Every full-screen "Syncing…/Loading…" text; live reloads keep content on screen |
| `FormField`, `NumberField`, `SearchField`, `Switch`, `SegmentedControl` | All forms, filters, toggles, sub-navigation |
| `PositionChip`, `StatusPill`, `PwhlTeamLabel` (+ logo), `TeamAvatar` | Every F/D/G chip, status pill, team code, initials box |
| `PlayerRow` (compact / default / card, selectable, action slot) | Roster, Matchup, Players, Draft room, trades, claims, drop pickers, corrections |
| `StatTable` | Wide stat tables: own scroll, sticky player column, `tabular-nums`, sortable `aria-sort` heads, column set by skater/goalie |
| `Countdown`, `DayPicker` | Draft countdowns (3 copies today); Matchup + Roster day selection |

### Shell and domain components

| Component | Where |
|---|---|
| `AppHeader`, `TabBar` (bottom: Matchup · Roster · Players · League · More) | `App.jsx` |
| `Scoreboard` (Ink, Volt leader, sticky compact), `LineupCompare`, `GameCard` + `GameStatus` | Matchup, result modal, bracket |
| `LeagueStageCard` (waiting for teams → set draft → scheduled → draft live → season starts) | Matchup, LM Toolset |
| `InviteCode` (`123 456`, Copy, Share) + `InviteCodeInput` | Matchup, LM Toolset, Get Started |
| `LineupSlotRow` + `MoveSheet` (tap to move; drag only on desktop) | Roster |
| `StatStrip`, `GameLogRow` | Player card |
| `OnTheClockBanner`, `RosterNeeds`, `DraftOrderList`, `PickConfirmation` | Draft room |
| `StandingsTable`, `RankedTeamRow`, `TradeCard`, `TradeBuilder`, `ScoringTable` | League |
| `CelebrationCard` (Ink + Volt) | Weekly win, champion |
| `AdminCard` | Admin console only |

---

## Working list

Order matters: packages 1–3 unblock everything after them. Packages 4–9 can then run in parallel, one screen each.
Every package: follow the skill, paste its PR checklist, check at 375 px in the browser, keep lint at 7.

### 0 · Correctness bugs (do first; not design work) — [#72](https://github.com/justinemerick79-collab/pwhl-fantasy-league-suite/issues/72)

Found during the audit. These give managers wrong information or break flows, whatever the styling.

- [x] **MU-01** Matchup shows **any other team** as your opponent when you have no matchup (bye, eliminated, pre-season). Confirmed in code.
- [x] **MU-02 / MU-03** "Proj Weekly" (`score × 1.15`) and "Win Probability" (a share of points) were invented numbers. **Removed** (CEO, 2026-12-01).
- [x] **MU-04** Week title uses `currentWeek`, not the week being viewed.
- [x] **MU-05** Result modal pairs last week's score with this week's opponent.
- [x] **MU-06** Waiting-for-teams card crashes on leagues with only legacy `userIds`.
- [x] **MU-34 / RO-13** Missing week map falls back to 2024 dates (CLAUDE.md: week boundaries are data — never default).
- [x] **MU-38** Live badge shows today's status on other days.
- [x] **PC-03** Player card's Trade button never appears (`owner.status` dropped on load).
- [x] **PL-01** Players "Last season" view shows 0 for everyone (looks up `player_id`; stored as `playerId`). Confirmed.
- [x] **PL-02** Each add/claim unmounts the whole Players screen mid-save (`transactionLoading` in effect deps). Confirmed.
- [x] **PL-03 / RO-12** "Pending" derived from missing `draftDate` can lock adds after a completed draft.
- [x] **RO-06** Roster blanks out on every live update (every few minutes during games).
- [x] **DR-06** Draft room load failure = endless "Connecting…" screen.
- [x] **SH-31 / LG-08** League load errors show "Get Started" / "League Not Found" instead of an error.
- [x] **LG-14** Accept-with-drops can be submitted twice (its disabled flag is never set). Confirmed.
- [x] **LG-15** Cancel-claim has no error handling.
- [x] **LG-26** Playoff-teams select offers 8 in a 4-team league.
- [x] **LG-05** LM Toolset shows the placeholder heading "[Goalie] Goalie Scoring Rules".
- [x] **SH-01, MU-26, LG-22, RO-05** Non-existent Tailwind classes (`p-6.5`, `py-4.5`, `text-gray-505`, `border-gray-150`): the sign-in card has no padding. Confirmed.
- [x] **DH-01 / DH-02** Data Hub team filter likely empties tables; week count always "Auto-Generated" (admin).
- [ ] For tech-lead (not UI): League reads **all** `pwhl_players` each load (LG-07); Delete league leaves subcollections (LG-28); "Email all managers" toggle has no sender (LG-27); player card recomputes scoring by hand (PC-12).

### 1 · Foundation (S, one PR) — [#73](https://github.com/justinemerick79-collab/pwhl-fantasy-league-suite/issues/73)

- [x] `index.css` base-class fixes listed above — SH-47, SH-48, SH-49, SH-50, SH-51, SH-52, SH-53, SH-07
- [x] `index.html`: `viewport-fit=cover`, title "PWHL Fantasy", pin Tailwind, `theme-color`, temporary favicon — SH-05, SH-44, SH-45, SH-46
- [x] `100dvh` everywhere — SH-06, LG-34

### 2 · Kit, part 1: feedback (M) — unblocks removing all 70 `alert()`/`confirm()` — [#74](https://github.com/justinemerick79-collab/pwhl-fantasy-league-suite/issues/74)

- [x] `Sheet`, `ConfirmSheet`, `Toast`, `InlineError`/`ErrorState`, `EmptyState`, `Skeleton`, `UpdatingIndicator`, `Button`
- [x] All 71 `alert()`/`confirm()` replaced (toasts, confirm sheets; 5 new confirms: reject trade, cancel trade, and 3 admin-wide actions).

### 3 · Kit, part 2 + shell (L) — the change every manager sees first — [#75](https://github.com/justinemerick79-collab/pwhl-fantasy-league-suite/issues/75)

- [x] Kit: `PlayerRow`, `PositionChip`, `PwhlTeamLabel` v2, `SegmentedControl`, `FormField`, `SearchField`, `Switch`, `DayPicker`, `Countdown`, `TeamAvatar`
- [x] `AppHeader` that fits 375 px + bottom `TabBar` with safe areas; League sub-nav as a `SegmentedControl` (Standings · Moves · Settings · LM Toolset) — SH-02, SH-03, SH-04, SH-10–SH-13, SH-54, LG-01
- [x] Landing: Ink splash, mark, ≤ 1 line, stacked Sign up / Log in — SH-27, SH-28, SH-29 + copy
- [x] Sign-in sheet: labels, 16 px, autocomplete, mapped errors, forgot password, room for Apple — SH-08, SH-09, SH-18, SH-36–SH-42
- [x] Get Started: Join first, Create second, 6-digit code input, team-count segmented control — SH-33–SH-35, SH-24
- [x] Simulation bar compact (admin) — SH-14, SH-15

### 4 · Matchup — the in-season home screen (L) — [#76](https://github.com/justinemerick79-collab/pwhl-fantasy-league-suite/issues/76)

- [x] `LeagueStageCard` for every pre-season stage; no blurred fake matchup — MU-07, MU-08, MU-30–MU-33
- [x] `Scoreboard` (Ink/Volt, records) — MU-09, MU-43 (not sticky: needs JS, left out)
- [x] `DayPicker` + `LineupCompare` with compact `PlayerRow` — MU-10–MU-14
- [x] Games panel with `GameStatus` matching the live badge — MU-15–MU-17
- [x] Result modal as a peak (win = Ink/Volt), bracket champion card — MU-35, MU-36, MU-39–MU-41
- [x] Tokens, tiny text, weights, motion, errors — MU-18–MU-29, MU-37, MU-42, MU-44

### 5 · Roster + player card (L) — [#77](https://github.com/justinemerick79-collab/pwhl-fantasy-league-suite/issues/77)

- [x] **Tap to move**: `LineupSlotRow` + `MoveSheet`, drag kept for desktop only — RO-01, RO-02, RO-07–RO-10 (design in the roster audit)
- [x] Rows stay on screen during live updates; day strip fits 7 days — RO-06, RO-16, RO-17, RO-22, RO-23
- [x] Player card on `Sheet`, Ink header, `StatStrip`, two-line game log, one meta line — PC-01–PC-18, PT-01–PT-04
- [x] Remaining tokens/copy — RO-11, RO-14, RO-15, RO-18–RO-21, RO-24–RO-29

### 6 · Draft room (L) — the first peak; needed before beta leagues draft — [#78](https://github.com/justinemerick79-collab/pwhl-fantasy-league-suite/issues/78)

- [x] Player list first on mobile; `PlayerRow` card density with Draft in reach; no 1100 px table — DR-01, DR-02, DR-10
- [x] `OnTheClockBanner` (Ink, Volt timer, "You're up" / "{Team} is picking", sticky Draft bar, auto-pick warning) — DR-03, DR-04, DR-05
- [x] `RosterNeeds`, pick toast + vibration, auto-pick toast — DR-11, DR-13 (a scale-in `PickConfirmation` moment is not built)
- [x] Reuse the shared player card; delete team-colour gradients — DR-14, DR-15
- [x] Recap with "Set lineup" — DR-18, DR-19; commissioner force-pick behind ConfirmSheet — DR-20
- [x] Tokens/copy/alerts — DR-07–DR-09, DR-16, DR-17, DR-21–DR-25
- [ ] Draft **queue** (DR-12) is a new feature: needs a PRD and server support — not in this overhaul

### 7 · Players (M) — [#79](https://github.com/justinemerick79-collab/pwhl-fantasy-league-suite/issues/79)

- [x] Search + position chips + `FilterSheet`; list of `PlayerRow` on mobile, `StatTable` on desktop — PL-04, PL-05, PL-11–PL-13, PL-15, PL-16
- [x] Add/claim in a `Sheet` with drop picker as player rows; toasts — PL-08–PL-10
- [x] Contrast, colour, tokens, copy — PL-06, PL-07, PL-14, PL-17–PL-20

### 8 · League (L) — [#80](https://github.com/justinemerick79-collab/pwhl-fantasy-league-suite/issues/80)

- [x] LM Toolset ordered by stage (invite first while filling), rules form grouped, 16 px inputs, negative scoring input — LG-02, LG-10–LG-12, LG-16, LG-24, LG-25
- [x] `TradeCard` + `TradeBuilder` sheet; confirm accept/reject/cancel/veto — LG-03, LG-13–LG-15, LG-31
- [x] `StandingsTable` with my row + playoff line — LG-17
- [x] Moves tab order; claims as player rows; corrections feed — LG-30, LG-32, SC-01–SC-04
- [x] Replace 29 dialogs (LG-04), tokens, emoji, copy — LG-06, LG-07, LG-09, LG-18–LG-23, LG-29, LG-33, LG-35 (LG-27 email toggle left as is: CEO decision pending)

### 9 · Admin console + Data Hub (M, last) — [#81](https://github.com/justinemerick79-collab/pwhl-fantasy-league-suite/issues/81)

- [x] Step 1: confirms on global clock / active season / role change; alerts → toasts; tokens; copy — AD-01–AD-04, AD-06–AD-08, AD-11, DH-03, DH-05–DH-07, DH-11–DH-14
- [x] Step 2 (later): extract `AdminCard`, `StatTable`, `FilterBar`, remove ~137 inline styles — AD-05, DH-08–DH-10

### Done when — met 2026-12-01 (see `current-state-audit.md` → After the overhaul)

`current-state-audit.md` re-measure, on manager screens: 0 text under 12 px · 0 `alert()`/`confirm()` · 0 `gray-*` ·
0 `indigo-*` · 0 hex in JSX · every icon button labelled · every screen checked at 375 px with the PR checklist.

---

## Decisions for the CEO

| # | Decision | Recommendation |
|---|---|---|
| 1 | Remove "Proj Weekly" and "Win Probability" from Matchup (they are invented numbers) | **Decided (CEO, 2026-12-01): removed.** Bring back only from real projections |
| 2 | Hide the "Email all managers when trade accepted" setting (nothing sends it) | **Hide** until built |
| 3 | App mark (Open decision 4) — blocks the splash, favicon and app icon | Decide before package 3 ships |
| 4 | Bottom tabs: Matchup · Roster · Players · League · More | Approve as the mobile navigation |
| 5 | Draft queue (star players, auto-pick from queue) | New PRD after the overhaul |
