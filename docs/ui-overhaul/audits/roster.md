# UI audit — Roster and player card (Roster.jsx, PlayerCardModal.jsx, PwhlTeamLabel.jsx)

Read-only code audit against the `pwhl-ui-design` skill, 2026-12-01, commit `17e7136`. Line numbers are as of that commit. Not checked in a browser unless stated. Plan and priorities: [../README.md](../README.md).

## Inventory

Counts in scope: Roster.jsx has 26 text sizes under 12 px, 26 `font-black`, 11 `indigo`, 10 `alert()` and 0 `aria-*`. PlayerCardModal.jsx has 45 text sizes under 12 px, 66 `font-black`, 110 `gray-*`, 10 `indigo` and 0 `aria-*`. PwhlTeamLabel.jsx has 2 text sizes under 12 px.

| Name | file:lines | Shows | Primary action | Pattern |
|---|---|---|---|---|
| Roster: no-league state | Roster.jsx:371-383 | Pulsing circle with the literal word "skating", a title and a paragraph | None (no button) | Lifecycle empty state "Join or start a league" + Get Started |
| Roster: loading | 385-393 | "Loading Roster Data..." text | — | Skeleton player rows (new: `SkeletonRows`) |
| Roster: no-team state | 395-405 | 🏒 emoji, title, paragraph | None | Empty state: title + ≤10-word helper |
| Roster header | 850-857 | Team name, explainer line, LiveBadge | — | Screen title + LiveBadge (Live game state) |
| Week/day strip | 860-916 | Week arrows, "Week N Days", 7 day buttons, today dot | Pick a day | New shared component: `DayPicker` (shared with Matchup) |
| Read-only banner | 918-928 | Amber lock, title and sentence | — | Roster: "Past days are read-only and look it" |
| Day reload | 930-933 | Text "Syncing Daily Lineup..." in place of the tables | — | Live state: quiet "Updating" indicator derived from a stamp |
| Starters table | 626-719 | `<table min-w-[600px]>` with Slot / Player / Team / Daily Pts / Action, drag rows, Bench button, LOCKED, CAN'T CUT | Move a player | Player row (default density), grouped by slot. New shared: `LineupSlotRow`, `MoveSheet` |
| Bench table | 721-846 | Same table; Activate button or "Swap with..." `<select>`; drop zone | Start a player | Player row + `MoveSheet` |
| Move handlers | 443-624 | Activate, swap, bench and drag-drop logic, with 10 `alert()` | — | Feedback: Toast + inline error |
| PlayerCardModal: loading / error | PlayerCardModal.jsx:227-266 | Spinner card, error card with only Close | — | Bottom sheet + skeleton; error card with Retry |
| PlayerCardModal header | 277-345 | Gradient per team (guessed team colours), logo watermark, jersey watermark, photo, name, team chip, position chip, CAN'T CUT, Propose Trade | Trade (when owned by another team) | Sheet header on Ink, `PositionChip`, `PwhlTeamLabel dark` |
| Bio grid | 350-389 | 7 Label:value tiles, "N/A" fallbacks, Status pill | — | One meta line + availability pill |
| Draft info | 392-420 | Emoji heading, 4 tiles | — | One meta line |
| Season Summary | 423-502 | 6-7 bordered stat tiles + Fantasy Points tile | — | New shared component: `StatStrip`, with PTS as the large value |
| Game history | 505-552 | 5-column table at 10.5 px | — | `StatTable` or two-line rows |
| Footer | 556-563 | Close button | — | Contextual actions (Move / Add / Drop / Trade) or delete |
| PwhlTeamLabel | PwhlTeamLabel.jsx:6-16 | Team code, or dashed FA chip with a `title` tooltip | — | Player row second line; add logo support |

## Findings

| ID | file:line | Element | Problem | Rule | Fix | Size | Pri |
|---|---|---|---|---|---|---|---|
| RO-01 | Roster.jsx:658-661, 727-728, 767-770, 537-624 | Lineup moves | Drag-and-drop is the only way to move a starter to another slot or swap two starters. HTML drag does not work on iPhone. | 8 | Add a Move button + `MoveSheet` on every row (design below). Keep drag only for `pointer:fine`. | L | P1 |
| RO-02 | 637, 730 | Both tables | `min-w-[600px]` puts the Bench / Activate / Swap control off-screen at 375 px. The main action is hidden behind a sideways scroll, and no column is sticky. | 11, mobile §Layout | Replace the tables with a list of `LineupSlotRow` (chip · name / team + status · pts · Move). No table on mobile. | L | P1 |
| RO-03 | 459, 472, 486, 493, 510, 530, 569, 578, 586, 618 | Move feedback | 10 `alert()` calls; 5 show the raw `err.message` | 7 | Use a Toast for success and an inline row error for failure. Invalid targets are not offered, so the position alerts go away. | M | P1 |
| RO-04 | 374-376 | No-league icon | The word "skating" shows as text in a pulsing circle (broken emoji or icon) | taste, motion | Delete the circle. Use title + Get Started button. | S | P1 |
| RO-05 | 378, 400 | Empty-state text | `text-gray-505` and `text-gray-550` are not real Tailwind classes, so the colour silently falls back | 3 | `text-slate-500` (then cut the copy, see table) | S | P1 |
| RO-06 | 930-933, 248, 369 | Day reload | `lineupLoading` replaces both tables with a 40vh text block on every day change **and** on every `liveVersion` bump during live games. The lineup blinks out every few minutes. | Live state pattern; CLAUDE.md mirroring | Keep the rows on screen. Show a small "Updating" indicator derived from a loaded-key stamp, and skeleton rows only on the first load. | M | P1 |
| RO-07 | 669-685 | Empty starter slot | "Empty Slot" is italic `slate-400` (fails AA) and has no action | Roster pattern; contrast | Row reads "Empty F slot" with a "Start" button (opens `MoveSheet` filtered to bench F players), or an "Add" link to Players when the bench has none | M | P1 |
| RO-08 | 671, 778 | Player name tap | `<div onClick>`: not focusable, no role, and the target is about 20 px tall | 2, 9 | Make the name block a `<button>` that fills the row height (≥ 56 px) and opens PlayerCardModal; keep it separate from the Move button | S | P1 |
| RO-09 | 700-706, 803-809, 811-831, 862-886 | Bench / Activate / Swap select / Week buttons | `py-1.5` at 10 px gives about 28 px height. A select below 16 px makes iOS zoom the page. | 2, mobile §Forms | `min-h-[44px]`, `text-sm font-semibold`. Delete the `<select>` (replaced by `MoveSheet`). | S | P1 |
| RO-10 | 673, 708-710, 780, 835-837 | Lock | Lock icon with no aria-label and no reason; "LOCKED" text is 10 px `slate-400`; the time is not shown | 10, Roster pattern | Show the lock icon + "Locked" (`text-xs amber-700`) in place of Move. In the sheet: "Locked — game started 7:00 PM". | S | P1 |
| RO-11 | 935 | Pending league | `blur-[1.5px] opacity-45` makes the roster unreadable | Roster pattern ("locked rows stay readable") | Remove the blur and opacity. Hide the Move buttons and show the banner only. | S | P2 |
| RO-12 | 412-416 | `isPending` | `!leagueData.draftDate` marks a league as pending even after it is drafted, if it has no draftDate. The banner copy then says the wrong thing. | States | Use `status` or draft state only (for tech-lead) | S | P2 |
| RO-13 | 213-222 | Week dates | Without a season week map, the days fall back to a 2024-01-01 epoch, so the day strip shows wrong dates | CLAUDE.md week boundaries | Show the empty state "No schedule yet" instead of invented days | S | P2 |
| RO-14 | 640-644, 673-675, 680, 690, 703, 709, 733-737, 782, 787, 792, 806, 820, 836, 869, 873, 883, 903, 923 | Tiny text + `font-black uppercase tracking-widest` | 26 text sizes under 12 px, including 8 px CAN'T CUT badges | 1, 5 | Labels `text-xs font-semibold`; buttons `text-sm font-semibold`, normal case | M | P2 |
| RO-15 | 672, 694-696, 779, 795-797, 806, 820, 869, 883 | indigo | 11 `indigo` uses | tokens Brand | Ultramarine: `bg-[var(--brand-primary)]`, hover `--brand-primary-hover` | S | P2 |
| RO-16 | 897-910 | Selected day | `bg-slate-700` is not the brand colour. The today dot is colour only, and the day buttons have no `aria-pressed`. | 10, tokens | Selected day: Ultramarine. Today: the word "Today" in place of the weekday. Add `aria-current="date"`. | S | P2 |
| RO-17 | 889-897 | Day strip at 375 | 7 × 72 px + gaps ≈ 560 px, so only about 4 days show and the selected day is not scrolled into view | 11 | Use `grid-cols-7` with 44 px cells (weekday initial + date). This fits 343 px with no scroll. | S | P2 |
| RO-18 | 694-696, 795-797 | Points | Left-aligned, no `tabular-nums`, `font-sports` | tokens §Numbers | `tabular-nums text-right font-semibold`, 1 decimal (kept) | S | P2 |
| RO-19 | 663-666, 772-775 | Slot / Pos | Plain "F1" or "F" text, not a chip | Player row | `PositionChip` (F/D/G token colours). Drop the slot number. | S | P2 |
| RO-20 | 688-692, 791-793 | Team column | A separate column; the className overrides with a `font-black` 10 px chip | Player row | Put the team on the second line through `PwhlTeamLabel` (no override) · game status | S | P2 |
| RO-21 | 18-52, 298-306, 351, 680, 787 | Stats line | 10 px uppercase phrases ("1 GOAL, 2 ASSISTS"); before a game it says "No Game Today", not the opponent and time | Player row | Before the game: "vs BOS 7:00 PM". During/after: "1 G · 2 A · +1 · 3 SOG". No game: "No game". | M | P2 |
| RO-22 | 444, 466, 524 | Saving | `isUpdating` disables every button with no visible feedback | Feedback "Long job" | Spinner on the row being moved; the other rows stay usable | S | P2 |
| RO-23 | 130-136, 156-158, 235-237, 357-358 | Errors | Load failures only reach `console.error`; the screen shows blank or stale data | States | Inline error card "Couldn't load lineup" + Retry | M | P2 |
| RO-24 | 850 | Header | Inline `style={{ borderColor }}` | 4 | `border-[var(--border-primary)]`, or delete the border | S | P3 |
| RO-25 | 674, 781 | CAN'T CUT | Uses the word "cut"; the project word is Drop | 12 | Badge "Can't drop", `text-xs` amber, Shield icon `aria-hidden` | S | P3 |
| RO-26 | 703, 711 | Bench hover | `hover:rose-*` (rose is banned) | tokens | Delete; Bench becomes a choice in `MoveSheet` | S | P3 |
| RO-27 | 231 | Day label | `'en-US'` hardcoded | French | `toLocaleDateString(undefined, …)` | S | P3 |
| RO-28 | 636, 726 | Cards | `rounded-2xl` + border + shadow-sm | tokens radius/shadow | `rounded-xl` with a border and no shadow | S | P3 |
| RO-29 | 849 | Root | `select-none` blocks text selection on the whole screen | a11y | Put it only on the day strip | S | P3 |
| PC-01 | PlayerCardModal.jsx:229-274 | Modal shell | Centred modal with `pt-24` and `max-h-[78vh]`, not a bottom sheet. No `role="dialog"`, `aria-modal`, Escape, focus trap or Android back. | mobile §Modals, a11y | Shared `Sheet` component (bottom sheet on mobile, centred on desktop) | M | P1 |
| PC-02 | 290-295 | Close X | 32 px, no `aria-label` | 2, 9 | 44 px hit area, `aria-label="Close"` | S | P1 |
| PC-03 | 331, 120-123, 186-196 | Propose Trade | Players passes `owner.status`, but `loadData` replaces `owner` with `{label,color}`. The Trade button disappears once the card loads. | Function / broken | Keep `owner.status` when merging (for tech-lead). Button: brand colour, `min-h-[44px]`, "Trade", placed in the footer. | S | P1 |
| PC-04 | 16-33, 278, 310 | Team gradients | Guessed team colours (purple, rose, teal, blue, indigo), glow shadows; SEA and VAN fall to the indigo default | tokens "do not take PWHL team colours", no glow | Ink header for every player; team identity comes from the 24 px logo next to the code | S | P2 |
| PC-05 | 352-375, 399-415, 437-497, 519-523 | Labels | 8 px and 7.5 px `font-black gray-400` labels (45 text sizes under 12 px). `gray-400` fails AA. | 1, 3, 5 | `text-xs font-semibold text-slate-500`; values `text-sm font-semibold` | M | P2 |
| PC-06 | full file | gray | 110 `gray-*` uses mixed with `slate` | 3 | All `slate` | S | P2 |
| PC-07 | 494-498 | Fantasy Points tile | The value is `text-sm` and the label is 7.5 px; PTS is not the hero | 6 | PTS large (`font-sports text-4xl font-black tabular-nums`) in the header, beside the name | S | P2 |
| PC-08 | 436-491 | Stat tiles | 7 bordered boxes in `grid-cols-3`, which leaves an orphan row; labels mix full words and abbreviations; goalies have no SV% or GAA | taste "fewer boxes", tokens §Numbers | `StatStrip`: one row, no boxes. Skaters: GP G A +/- SOG BLK HIT. Goalies: GP W OTL GA SV% GAA SO. | M | P2 |
| PC-09 | 515-549 | History table | `overflow-hidden` + 5 columns at 375 px; the stats cell wraps to 3 lines; the date is raw | 11, tokens dates | Two-line row: "Sat, Dec 6 · vs BOS · W 3-2" / "1 G · 1 A · +1 · 3 SOG", with points on the right in `tabular-nums` | M | P2 |
| PC-10 | 350-389 | Bio grid | Label:value pairs with "N/A" everywhere; Jersey and Position repeat the header | Minimal copy | One meta line, missing fields left out: "#29 · Shoots L · 5'7" · Toronto, ON" | S | P2 |
| PC-11 | 244-266 | Error | Raw message, only a Close button | Feedback | "Couldn't load player" + Retry + Close | S | P2 |
| PC-12 | 128, 151-180 | Season points | Scoring is rebuilt by hand in the component with its own defaults, so the number can differ from `services/scoring.js` | Consistency | Use `src/services/scoring.js` (for tech-lead) | S | P2 |
| PC-13 | 298-302, 281-287 | Watermarks | Jersey `text-5xl font-black` at white/10 and a logo watermark: decoration only. The logo alt text is read aloud. | 5, taste | Delete both, or give the logo `alt=""` | S | P3 |
| PC-14 | 234, 251, 310, 313 | Radius | `rounded-[32px]`, `rounded-3xl` | tokens radius | `rounded-2xl` sheet; avatar `rounded-full` | S | P3 |
| PC-15 | 320-325 | Team/pos chips | Repeat the PwhlTeamLabel logic inline; 10 px | 12 | `<PwhlTeamLabel dark />` + `<PositionChip />` | S | P3 |
| PC-16 | 384 | Free Agent pill | Emerald means live/success | tokens status | Brand tint pill "Free agent"; your team: Ultramarine | S | P3 |
| PC-17 | 326, Roster.jsx:423-425 | CAN'T CUT | Roster never sets `isUndroppable` on the player it passes in, so the card never shows it from Roster | Consistency | Pass `isUndroppable` from Roster | S | P3 |
| PC-18 | 270 | Backdrop | `backdrop-blur-md`, while the loading and error states use `bg-black/60` | taste (no glass) | `bg-[var(--brand-ink)]/60`, no blur | S | P3 |
| PT-01 | PwhlTeamLabel.jsx:6, 10 | Text size | Default and FA text are 10 px | 1 | `text-xs` | S | P2 |
| PT-02 | 10 | FA tooltip | `title` does not show on touch; screen readers read only "FA" | 9, 10 | `aria-label="No PWHL team"`; keep `title` for desktop | S | P2 |
| PT-03 | 7-15 | className | FA ignores `className`, so in one column an FA chip and a team chip have different size and weight | 12 | Use one chip base for both (`text-xs font-semibold rounded-md px-1.5`); FA adds the dashed border | S | P3 |
| PT-04 | 15 | No logo | Tokens ask for a 20-24 px logo next to the code | tokens team logos | Optional `logo` prop, `<img alt="" class="w-5 h-5">` | S | P3 |

### Tap-to-move design (replaces drag, RO-01/02/07/09)

Each row is `LineupSlotRow`, at least 56 px tall: `[F] Name (truncate) / NY · vs BOS 7:00 PM` · points · **Move** button (44×44, ArrowUpDown icon, `aria-label="Move Sarah Fillier"`). Locked rows show the lock icon and "Locked" in place of Move.

- A bench player with an empty slot of her position gets a one-tap **Start** button in place of Move.
- Tap Move to open `MoveSheet`. Title: "Move Sarah Fillier". Options are only valid places: each starter slot of her position, showing the player in it and that player's points ("Swap with Jess Jones"), or "Empty" for an empty slot. The sheet adds "Bench" if she is a starter.
- A locked option stays visible but disabled, with the reason "Locked — game started 7:00 PM".
- Tap an option to save at once. A spinner shows on that row. Then a Toast says "Moved to starters" with Undo. A failure shows an inline row error.
- Drag stays only for `(pointer: fine)`.

## Copy to cut or rewrite

| file:line | Current | New |
|---|---|---|
| Roster.jsx:375 | "skating" | delete |
| 377 | "No Active League" | "Join or start a league" + Get Started button |
| 379 | "Unlock your roster deck! Join a league to start drafting or managing your active athletes." | delete |
| 389 | "Loading Roster Data..." | skeleton rows, no text |
| 399 | "No Team Found" | "No team in this league" |
| 401 | "You are a member of this league but do not own a team sheet. Please contact the commissioner to configure your rosters." | "Ask the commissioner to add your team." |
| 853 | "My Team Roster" (fallback) | "My team" |
| 855 | "Manage daily starting lineups and lock in active players." | delete (keep LiveBadge) |
| 871 / 885 | "Week" (with chevron) | icon only + `aria-label="Previous week"` / `"Next week"` |
| 874 | "Week {n} Days" | "Week {n}" |
| 922 / 924 | "Lineup is read-only" / "This date is in the past and cannot be edited." | "Past day — view only" |
| 924 | "Roster is locked until the draft starts." | "Locked until the draft" |
| 932 | "Syncing Daily Lineup..." | "Updating" (small indicator) |
| 937 | "Active Starters for {YYYY-MM-DD}" | "Starters" |
| 640 / 733 | "Slot" / "Pos" | delete (chip shows it) |
| 643 / 736 | "Daily Pts" | "PTS" |
| 644 / 737 | "Action" | delete (`sr-only`) |
| 676 / 783 | "CAN'T CUT" | "Can't drop" |
| 685 | "Empty Slot" | "Empty F slot" + Start |
| 705 | "Bench" | in `MoveSheet`: "Bench" |
| 709 / 836 | "LOCKED" | "Locked" |
| 744 | "No players on the bench." | "Bench empty" |
| 808 | "Activate" | "Start" |
| 822 | "Swap with..." | delete (`MoveSheet`) |
| 300 | "No stats obtained" | "—" |
| 302 | "Did Not Play / No Stats" | "DNP" |
| 305 | "No Game Today" | "No game" |
| 351 | "Not in this season's player list" | delete (team chip FA says enough) |
| 459 | "No empty active slots for position {pos}." | delete (only valid options are offered) |
| 486 / 569 / 578 | "Cannot place non-Forward {name} in slot F3." | delete (never offered) |
| 493 / 586 | "Cannot swap: …game has already started." | "Locked — game started 7:00 PM" (disabled option) |
| 472 / 510 / 530 / 618 | `err.message` | "Lineup not saved. Try again." |
| PlayerCardModal.jsx:83 | "Athlete profile not found." | "Player not found." |
| 238 | "Loading Athlete Profile..." | skeleton, no text |
| 255 | "Failed to Load Profile" | "Couldn't load player" + Retry |
| 120 | "Your Team" | "Your team" |
| 339 | "Propose Trade" | "Trade" |
| 328 | "CAN'T CUT" | "Can't drop" |
| 352-387 | "Jersey", "Position", "Shoots", "Hometown", "Height", "Birthdate", "Status", "N/A" | one meta line; delete labels and "N/A" |
| 395 | "🎓 PWHL Draft Information" | "Draft" (or the meta line "2024 · Rd 1, Pick 3") |
| 399-413 | "Draft Year", "Selection", "Round X, Pick Y", "Drafted By", "Former Team" | "2024 · Rd 1, Pick 3 · NY · Wisconsin" |
| 424 | "Season Summary" | "Season" |
| 442 / 454 / 458 / 469 / 473 / 485 / 489 | "Wins", "Saves", "Shutouts", "Goals", "Assists", "Blocks", "Hits" | W, SV, SO, G, A, BLK, HIT |
| 495 / 497 | "Fantasy Points" / "fpts" | "PTS" / delete |
| 506 | "Recent Game History (Last 5 Games)" | "Last 5 games" |
| 512 | "No recent games played." | "No games yet" |
| 522 / 523 | "Game Stats" / "FPTS" | delete / "PTS" |
| 538 | "Wins: 1, OTL: 0, Saves: 30, GA: 2" | "W · 30 SV · 2 GA" |
| 561 | "Close" (footer) | delete; X closes, footer holds actions |
| PwhlTeamLabel.jsx:10 | title "No PWHL team" | keep, and add as `aria-label` |

## Shared components this area needs

- **PlayerRow / LineupSlotRow**: chip · name + team/status line · points · action button. Used by Roster, Matchup and Players.
- **PositionChip**: F/D/G with the approved colours. Replaces "F1", "Pos" text and the card's chip.
- **PwhlTeamLabel** (extend): `text-xs`, one chip base, `aria-label`, optional logo.
- **Sheet**: bottom sheet on mobile, centred on desktop. Has role dialog, Escape, focus trap and back-close. Base for PlayerCardModal and MoveSheet.
- **MoveSheet** (Roster only): valid slots, current occupant, locked reasons.
- **Toast** (with Undo) and an **InlineError** card with Retry.
- **DayPicker**: 7-column week grid with prev/next week, today label and the selected day in brand colour. Shared with Matchup.
- **StatStrip** and a compact **GameLogRow** (or **StatTable** with a sticky first column) for the player card.
- **SkeletonRows** and a quiet **UpdatingIndicator** (stamp-derived) for the live reloads.
- **EmptyState**: title (5 words or fewer) + one action.

Files: /Users/justinemerick/Projects/src/components/Roster.jsx, /Users/justinemerick/Projects/src/components/PlayerCardModal.jsx, /Users/justinemerick/Projects/src/components/PwhlTeamLabel.jsx