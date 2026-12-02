# UI audit — Matchup (Matchup.jsx, MatchupResultModal.jsx, LiveBadge.jsx, PlayoffBracket.jsx)

Read-only code audit against the `pwhl-ui-design` skill, 2026-12-01, commit `17e7136`. Line numbers are as of that commit. Not checked in a browser unless stated. Plan and priorities: [../README.md](../README.md).

## Inventory

| # | Name | file:line | Shows | Primary action | Pattern |
|---|---|---|---|---|---|
| 1 | No league | Matchup.jsx:590-602 | Pulsing trophy emoji, "No Active League", a paragraph | none (the text points to the wrong place) | Lifecycle "No league" → **EmptyState** + Get Started |
| 2 | First load | Matchup.jsx:604-612 | "Syncing Matchup Data..." | none | **Skeleton** for the scoreboard and lineups |
| 3 | Header | Matchup.jsx:770-783 | "Week N Matchup", date range, LiveBadge, a 10 px "Updating" spinner | none | Screen title + **LiveBadge** + quiet "Updating" |
| 4 | Waiting for teams | Matchup.jsx:790-832 | Count of teams, invite code, Copy (uses `alert`), LM Toolset / "Waiting for members" | Share code | Lifecycle "Waiting for teams" → **InviteCode** (123 456, copy + share) |
| 5 | Draft not scheduled | Matchup.jsx:835-872 | Title, an explainer, Draft Lobby (test mode only), Edit Draft Settings / "Waiting for Commissioner" | Schedule draft (commissioner) | Lifecycle "Draft not scheduled" → **EmptyState** |
| 6 | Draft scheduled | Matchup.jsx:875-915 | Date, d/h/m/s countdown on a dark panel, Draft Lobby, LM Settings | Draft details | Lifecycle "Draft scheduled" → **Countdown** card |
| 7 | Draft starts soon (< 1 h) | Matchup.jsx:918-939 | Hex-navy card, violet gradient pulsing "ENTER DRAFT" | Go to draft (it opens the modal, not the draft room) | **Ink hero** + Countdown |
| 8 | Draft live | Matchup.jsx:942-963 | Emerald pulsing card and button | Go to draft room | **Ink hero** with live dot |
| 9 | Draft lobby modal | Matchup.jsx:968-1084 | Draft type, pick time, countdown, draft order, enter button, simulation fast-start | Go to draft | **Sheet** (bottom sheet on mobile) |
| 10 | Off week | Matchup.jsx:1087-1098 | Hex-navy card, moon, a paragraph | none | **EmptyState** ("Off week" + next matchup date) |
| 11 | Blurred "shadow" matchup before the draft | Matchup.jsx:1100 | Fake scoreboard and lineups at 45% opacity, blurred | none | Delete. The lifecycle card is the screen. |
| 12 | Scoreboard | Matchup.jsx:1104-1153 | Initials avatars, names, "You/Opponent", scores, a fake "Proj Weekly", my record only, a "Win Probability" bar | none | **Scoreboard** (Ink, Volt for the leader) |
| 13 | Day picker | Matchup.jsx:1155-1184 | Prev Day / "Matchup Day" + date / Next Day | Change day | **DayPicker** (strip for the week, today selected) |
| 14 | Lineup comparison | Matchup.jsx:1186-1280 | Header "{word} Athletes · POS · {word} Athletes", rows with name, game, stat line, pts, slot key (F1, BN), "Empty Slot" | Open player card | **PlayerRow** (compact) in a 2-column **LineupCompare**, with a My team / Opponent toggle on mobile |
| 15 | PWHL games panel | Matchup.jsx:1282-1368 | Venue, status, team names, score | none | **GameCard** + the LiveBadge states |
| 16 | Player card | Matchup.jsx:1374-1376 | PlayerCardModal | none | existing |
| 17 | Week result modal | MatchupResultModal.jsx:1-148 | Badge, icon, title, 2-decimal box score, a pep-talk paragraph, "Confirm & Continue" | Dismiss | **Sheet**, and a peak moment for a win (**CelebrationCard**, Ink + Volt) |
| 18 | LiveBadge | LiveBadge.jsx:1-26 | LIVE · updated / Final (unofficial) / Final | none | **LiveBadge** (this is the shared one; fix it here) |
| 19 | Playoff bracket | PlayoffBracket.jsx:1-105 | Before playoffs: rule text + current top N. During: rounds, matchups, byes, champion card | none | Standings/playoffs pattern; champion = **CelebrationCard** |

## Findings

| ID | file:line | Element | Problem | Rule | Fix | Size | Pri |
|---|---|---|---|---|---|---|---|
| MU-01 | Matchup.jsx:324-338 | Opponent fallback | With no matchup doc for my team (bye with an odd team count, first week of a 2-week playoff round, eliminated, pre-season week), `oppTeam` takes **any other team** and the screen shows a fake head-to-head with that team's points. | Patterns: Matchup; data honesty | When `myTeamMatchup` is null, show a state: "Bye week" / "Eliminated" / "Season starts {date}". Never pick a stand-in opponent. | M | P1 |
| MU-02 | Matchup.jsx:1116,1138 | "Proj Weekly" | The number is `score × 1.15`, an invented projection. | Patterns: Matchup (projected final); TEAM_RULES evidence | Delete it until real projections exist, then show it as `text-xs` under the score. | S | P1 |
| MU-03 | Matchup.jsx:631-636,1143-1152 | Win Probability | This is a share of current points (5–95%), not a probability. It also uses inline-style hex borders and slate bars. | Data honesty; rule 4 | Delete it. If a real model comes later, use a Volt bar on Ink. | S | P1 |
| MU-04 | Matchup.jsx:773 | Title "Week {currentWeek}" | It uses `leagueData.currentWeek`. The data and day picker use `resolvedCurrentWeek`, so the title is wrong when you move to another week. | Correctness | Use `resolvedCurrentWeek`. Title "Week 5". | S | P1 |
| MU-05 | MatchupResultModal call Matchup.jsx:1383 | Result modal opponent | It passes **this week's** opponent (`resolvedOppTeam`) with **last week's** matchup, so the names can be wrong. | Correctness | Find the opponent from `completedMatchup.homeTeamId/awayTeamId`. | S | P1 |
| MU-06 | Matchup.jsx:790-799,616,627 | Waiting-for-teams card | `leagueData.members.length` throws when only the legacy `userIds` field exists (pending + `!isFull`). | Correctness / error state | Use `(members ?? userIds ?? []).length`. | S | P1 |
| MU-07 | Matchup.jsx:811 | Copy invite | `alert("Invite Code copied successfully!")`. The clipboard promise is not awaited. There is no share. | Rule 7; Native: share sheet | Show a toast "Copied". Add a Share button (`navigator.share`). Show the code as `123 456`. | M | P1 |
| MU-08 | Matchup.jsx:1087-1100 | Pre-draft shadow sheet + off week | Before the draft, a blurred fake matchup ("Waiting for Opponent", 0.0) sits under the lifecycle card. Screen readers still read it. The off-week check runs before the draft too. | Minimal; Patterns: lifecycle | Before the draft, render only the lifecycle card. Check off week only after the draft. | S | P1 |
| MU-09 | Matchup.jsx:1104-1141 | Scoreboard at 375 px | `p-8` + 80 px avatars + `text-4xl` in 40% columns leaves ~110 px for each side. It is white, not Ink. The leader is not marked. No `tabular-nums` or `font-sports`. Not sticky. The middle pill shows only **my** record. | Patterns: Matchup 1; tokens: Ink, Volt; rule 6 | Build a shared **Scoreboard**: Ink, `p-4`, logo/initials 40 px, `font-sports text-5xl font-black tabular-nums`, leader in Volt, each team's record under its name, sticky and compact when scrolled, `aria-live="polite"` on the scores. | L | P1 |
| MU-10 | Matchup.jsx:1155-1184 | Day picker | "Prev Day" / "Next Day" text buttons (`px-5`) + a long weekday in a `p-3` card: ~350 px of content in ~319 px, so it overflows or squashes at 375. 10 px font-black labels. | Rule 11; Patterns: Matchup 2 | **DayPicker**: a strip of the 7 week days (`Mon 1` … with today marked), scrolling inside itself, plus chevron buttons with `aria-label="Previous week"` / `"Next week"`, 44 px. | M | P1 |
| MU-11 | Matchup.jsx:1186-1270 | Lineup rows at 375 px | Each side is ~45% of ~280 px. The name, game line, stat line and points stack in 4 lines of 10–12 px text. The name is a `<span onClick>`: not a button, no keyboard, a small target, a hover colour. Images are hidden on mobile but still loaded. | Rules 1, 2, 8, 9; Patterns: PlayerRow | Whole row = `<button>` → PlayerCardModal. Compact **PlayerRow**: position chip, name (truncate), team + game on line 2, points on the right in `tabular-nums font-semibold`. On mobile: a My team / Opponent toggle, or keep 2 columns with points only. | L | P1 |
| MU-12 | Matchup.jsx:1243-1246 | Slot label | Shows the raw key `F1`, `D2`, `BN`. | Patterns: Roster slots; position colours | Show the **PositionChip** `F`/`D`/`G` with the token colours. Put "Bench" as a group header, not on each row. | S | P2 |
| MU-13 | Matchup.jsx:1235,1260 | Row points | "12.0 pts" in indigo, font-black, under 3 other lines. The value is not right-aligned. | Rule 6; Numbers | Right column, `text-sm font-semibold tabular-nums`, no "pts" on each row. | S | P2 |
| MU-14 | Matchup.jsx:16-43,1230-1234 | Stat line | "1 G \| 2 A \| 3 SOG" in emerald 10 px. Emerald means live/gain, not stats. | Status colours; rule 1 | `text-xs text-slate-500`, "1G 2A 3SOG" separated by a middle dot. | S | P2 |
| MU-15 | Matchup.jsx:1309-1341 | Game status | Status `3` shows a **green pulsing dot** with "FINAL (unofficial)". That contradicts LiveBadge (amber). Final is "FINAL" in slate-400, which fails AA. Every label here is 10 px. | Patterns: Live game state; rule 10 | Move to a shared **GameStatus** using the LiveBadge states: `LIVE · P2 12:34` (emerald + dot), `Final (unofficial)` (amber), `Final` (slate-600), `7:00 PM`. | M | P1 |
| MU-16 | Matchup.jsx:1282-1298 | Games panel title/empty/loading | Titled "PWHL Games Today" but shows the selected day. While games load (`pwhlGames.length === 0`) it renders an empty card. | Patterns: states | Title "Games" + short date. Show a skeleton while loading. Empty = "No games". | S | P2 |
| MU-17 | Matchup.jsx:1344-1361 | Game team names | Full team names in 40% columns wrap on 375 px. No logos. Home is shown first, against the convention. | Rule 11; tokens: logos | Team code + 20 px logo. Away on the left, home on the right, or stacked rows with the score on the right. | M | P2 |
| MU-18 | Matchup.jsx:919,943,1088 | Hex backgrounds | `bg-[#0F172A]`, `rounded-[28px]`/`[32px]` | Rule 4; radius tokens | Ink token `bg-[var(--brand-ink)]`, `rounded-2xl`. | S | P2 |
| MU-19 | Matchup.jsx:770,1148,1320 (+1149-1150) | Inline `style` | Inline `style={{ borderColor: 'var(--border-primary)' }}` | Rule 4 | Use `border-[var(--border-primary)]`. Keep inline `width` only for the dynamic bar, if one remains. | S | P3 |
| MU-20 | Matchup.jsx (72×), PlayoffBracket.jsx:43,70,100 | indigo | 75 indigo uses, plus `violet` (934), `teal` (958) and gradients | Tokens: brand; banned colours | Ultramarine tokens. No gradients. | M | P2 |
| MU-21 | Matchup.jsx (29×), LiveBadge.jsx:10,20,23, PlayoffBracket.jsx:43,61,70, MatchupResultModal.jsx:111 | Text under 12 px | 36 instances of `text-[9px]`/`[10px]` | Rule 1 | `text-xs` minimum. Delete the label where the value explains itself. | M | P1 |
| MU-22 | Matchup.jsx (61×), PlayoffBracket.jsx (6×) | font-black | Buttons, labels, names, chips all in `font-black uppercase tracking-widest` | Rule 5 | `font-black` only on scoreboard numbers and the countdown. Buttons `font-semibold`, sentence case. | M | P2 |
| MU-23 | Matchup.jsx:596-607 | gray | `text-gray-900/500/400` | Rule 3 | slate. The loading text goes away (MU-28). | S | P3 |
| MU-24 | Matchup.jsx:980-985; MatchupResultModal.jsx:73-78 | Close buttons | 32 px and 20 px targets, `&times;`, no `aria-label`, no Escape key. The lobby modal has no backdrop close. | Rules 2, 9; Sheets | Shared **Sheet** with an X, 44 px target, `aria-label="Close"`, Escape and backdrop close, focus trap. | M | P1 |
| MU-25 | Matchup.jsx:813,1163,1180,808-816 | Small buttons | Copy `px-3 py-1.5` with a 10 px label (~28 px tall). Draft-order number box 20 px. | Rule 2 | `min-h-[44px]`, `.btn-secondary`. | S | P1 |
| MU-26 | Matchup.jsx:934,958 | `py-4.5` | Not a Tailwind class, so no vertical padding is applied. The buttons also pulse forever and have shadow glows. | Tokens; reduced motion | `.btn-primary min-h-[44px]`, no pulse; `motion-safe:` on any animation. | S | P2 |
| MU-27 | Matchup.jsx:593,839,895,921,945,1008,1090; LiveBadge.jsx:12 | Pulse/ping | 9 decorative pulses (emoji, calendar, seconds chip, moon) and the live ping without `motion-safe:` | Accessibility: reduced motion; Taste: calm | Keep only the live dot, with `motion-safe:animate-ping`. | S | P3 |
| MU-28 | Matchup.jsx:604-612 | Loading | A full-screen pulsing uppercase string | Patterns: no full-screen spinner | Scoreboard + 6 row skeletons. | S | P2 |
| MU-29 | Matchup.jsx:355-367,499-501,1061-1063 | Error states | Every failure only goes to `console.error`. A failed team load shows "My Team" vs "Waiting for Opponent". The simulation fast-start fails silently. | Feedback pattern | Inline error card "Couldn't load matchup" + Retry. | M | P1 |
| MU-30 | Matchup.jsx:1016-1031 | Draft order | Falls back to `Owner (${uid.slice(0,6)})`, which shows a part of the uid. "LM"/"Member" chips. | UI words; privacy of ids | Fallback "Team {n}". Only "Commissioner" on that row. | S | P2 |
| MU-31 | Matchup.jsx:968-970 | Lobby modal | Centred, `backdrop-blur-md` (glass), 85vh | Sheets; Taste: no glass | Bottom sheet on mobile, `max-h-[90dvh]`. | M | P2 |
| MU-32 | Matchup.jsx:932-937,899-904 | Draft entry path | "ENTER DRAFT" opens the lobby modal, so it takes two taps to reach the draft room. "Draft Lobby" and "LM Settings" share the same visual weight. | One primary action | Within an hour of the draft: go straight to `draft_room`. Otherwise "Details" as a text button; Settings only as a secondary for the commissioner. | S | P2 |
| MU-33 | Matchup.jsx:890-896,1002-1010 | Countdown at 375 px | "COUNTDOWN:" + 4 chips + `p-3` ≈ 310 px in a ~295 px card, so it overflows. The countdown is written twice (card + modal). | Rule 11 | Shared **Countdown**: `font-sports text-4xl tabular-nums` "2d 04:12:09", no label. | M | P1 |
| MU-34 | Matchup.jsx:1104-1278 | Season between weeks | No state for "drafted, season not started". It shows 0.0 vs 0.0 and `weekDateRange` falls back to **2024** dates (243-267). | Patterns: lifecycle "Season between weeks" | Show "Season starts Mon, Dec 8" + next opponent + View roster. Never show the 2024 fallback. | M | P1 |
| MU-35 | MatchupResultModal.jsx:105,121; PlayoffBracket.jsx:20 | Points format | `toFixed(2)`. The bracket score is not `tabular-nums`. The bracket shows '-' for no score. | Numbers | `toFixed(1)`, `tabular-nums`, an en dash "–". `Number(x ?? 0)` to guard a missing score. | S | P2 |
| MU-36 | MatchupResultModal.jsx:18-59,139-143 | Win is not a peak | A win, loss and tie all look the same (white card, slate button). The modal is not a sheet. | Taste: celebrate peaks; brand | Win: Ink card, Volt score, trophy. Loss/tie: plain white. Button "Done" (`.btn-primary`). | M | P2 |
| MU-37 | LiveBadge.jsx:10,20,23 | Tooltips | The meaning is only in `title` (hover). The text names "LeagueStat". It uses `en-US` time. | Rule 8; minimal copy | Remove `title`. Optional info button → sheet: "Points can change until Final." `toLocaleTimeString([], …)`. | S | P2 |
| MU-38 | Matchup.jsx:775 | LiveBadge placement | The badge shows **today's** status even when you look at another day. | Correctness | Render it only when the selected day = today. For past days show "Final" from the day doc. | S | P2 |
| MU-39 | PlayoffBracket.jsx:18,79-80 | Winner signal | The winner is shown only by weight, the loser only by grey. | Rule 10 | Add a check icon or "W" before the winner's score. | S | P3 |
| MU-40 | PlayoffBracket.jsx:58-64 | Champion card | Amber (the warning colour) for the season's top peak | Tokens: amber = warning; Volt = champion | Ink card, Volt trophy and name, final score. | S | P2 |
| MU-41 | PlayoffBracket.jsx:45-47 | Current playoff position | My team is not highlighted. There is no playoff line. | Patterns: Standings | Brand tint row for my team. Pass `myTeamId`. | S | P3 |
| MU-42 | PlayoffBracket.jsx:98 | Layout coupling | The component sets `lg:col-span-5` itself. | Reuse | The parent sets the grid span. Use `.glass-panel p-4 md:p-6`. | S | P3 |
| MU-43 | Matchup.jsx:1108,1130; MatchupResultModal.jsx:100-117 | Team avatar | Two-letter initials in large boxes, done 3 different ways | Shared component | **TeamAvatar** (initials 32/40 px, brand tint for my team). | S | P3 |
| MU-44 | Matchup.jsx:1213,1304,254 | Locale | `en-US` hardcoded | French | `toLocale*([], …)`. | S | P3 |

## Copy to cut or rewrite

| file:line | Current | New (or delete) |
|---|---|---|
| Matchup.jsx:596 | No Active League | Join or start a league |
| Matchup.jsx:598 | Unlock your team command center! Create or join a fantasy league in the League tab to view live weekly matchups. | delete; add button "Get started" |
| Matchup.jsx:608 | Syncing Matchup Data... | delete (skeleton) |
| Matchup.jsx:773 | Week {n} Matchup | Week {n} |
| Matchup.jsx:780 | Updating | Updating (12 px, sentence case) |
| Matchup.jsx:797 | Waiting for League to Fill | Waiting for teams |
| Matchup.jsx:799 | Franchise Recruitment: 3 of 4 teams joined | 3 of 4 teams |
| Matchup.jsx:806 | Invite Code: | Invite code (small label above the number) |
| Matchup.jsx:811 | Invite Code copied successfully! | toast "Copied" |
| Matchup.jsx:815 | Copy | Copy (+ a "Share" button) |
| Matchup.jsx:824 | LM Toolset | delete (the commissioner reaches it from League) |
| Matchup.jsx:828 | Waiting for members | delete |
| Matchup.jsx:842 | Draft Not Scheduled | Set your draft time (commissioner) / The commissioner will set the draft (others) |
| Matchup.jsx:844 | League is full and locked! The League Manager must schedule the draft in the LM Toolset. | delete |
| Matchup.jsx:856 | Draft Lobby | Draft (admin simulation only) |
| Matchup.jsx:863 | Edit Draft Settings | Schedule draft |
| Matchup.jsx:868 | Waiting for Commissioner | delete |
| Matchup.jsx:882 | Draft Scheduled | Draft |
| Matchup.jsx:884 | Lobby opens: 12/6/26, 7:00 PM | Sat, Dec 6 · 7:00 PM |
| Matchup.jsx:891 | Countdown: | delete |
| Matchup.jsx:903 | Draft Lobby | Details |
| Matchup.jsx:910 | LM Settings | Settings |
| Matchup.jsx:925 | Draft is Imminent! | Draft starts soon |
| Matchup.jsx:927 | Lobby opens in: 12m 3s / Draft lobby is now OPEN! | {countdown} / Draft room open |
| Matchup.jsx:936 | ENTER DRAFT | Go to draft |
| Matchup.jsx:949 | Draft is LIVE! | Draft live |
| Matchup.jsx:951 | The league draft is actively in progress. Re-enter now to make your picks! | delete |
| Matchup.jsx:960 | ENTER DRAFT ROOM | Go to draft |
| Matchup.jsx:976 | Pre-Draft Lobby | delete |
| Matchup.jsx:978 | Draft Chamber | Draft |
| Matchup.jsx:992-993 | Draft Type / LIVE SNAKE DRAFT | Snake (one chip, no label) |
| Matchup.jsx:996-997 | Time Per Pick / 60 SECONDS | 60 s per pick |
| Matchup.jsx:1003 | Time Remaining | delete (the countdown explains itself) |
| Matchup.jsx:1014 | Locked Snake Draft Order | Draft order |
| Matchup.jsx:1025 | Owner ({uid}) | Team {n} |
| Matchup.jsx:1029 | LM / Member | Commissioner / delete |
| Matchup.jsx:1046-1049 | Enter Draft Room / View Draft Recap / Enter Live Draft / Start & Enter Draft Room | Go to draft / Draft results / Go to draft / Start draft |
| Matchup.jsx:1075 | Draft Lobby opens 1 hour prior to scheduled date | Opens 1 hour before the draft |
| Matchup.jsx:1093-1095 | Off Week / No PWHL games are scheduled for this week. No matchups will occur, so sit back, relax, and rest your roster! | Off week / delete (optional line: "Next matchup Mon, Dec 15") |
| Matchup.jsx:321,325 | My Team, 🏒 / Waiting for Opponent, 🥅 | delete (state per MU-01) |
| Matchup.jsx:1112,1134 | You / Opponent | delete (my side is marked by the brand colour + position) |
| Matchup.jsx:1116,1138 | Proj Weekly: … | delete (MU-02) |
| Matchup.jsx:1122 | VS | delete or "–" |
| Matchup.jsx:1145-1146 | Win Probability / {n}% {word} | delete (MU-03) |
| Matchup.jsx:1165,1182 | Prev Day / Next Day | icons only, `aria-label` |
| Matchup.jsx:1168 | Matchup Day | delete |
| Matchup.jsx:1170 | Wednesday, Dec 3 / Loading... | Wed, Dec 3 / skeleton |
| Matchup.jsx:1189,1191 | {word} Athletes | delete (the columns sit under the scoreboard names) |
| Matchup.jsx:1190 | POS | delete (the chip explains itself) |
| Matchup.jsx:1216 | No Game Today | No game |
| Matchup.jsx:1235,1260 | 12.0 pts | 12.0 |
| Matchup.jsx:1239,1267 | Empty Slot | Empty |
| Matchup.jsx:1276 | No active rosters. Comparisons will sync post-draft. | No lineups yet |
| Matchup.jsx:1284 | PWHL Games Today | Games |
| Matchup.jsx:1297 | No PWHL games scheduled for this day. | No games |
| Matchup.jsx:1323 | TBA Location / venue | delete (venue is noise on a phone) |
| Matchup.jsx:1331,1335 | FINAL (unofficial) / FINAL | Final (unofficial) / Final |
| Matchup.jsx:1346,1360 | Home / Away | team code |
| MatchupResultModal.jsx:22,32,42 | Matchup Won / Matchup Loss / It's a Tie | Win / Loss / Tie |
| MatchupResultModal.jsx:25,35,45,55 | four pep-talk paragraphs | delete |
| MatchupResultModal.jsx:83 | Week {n} Result | Week {n} |
| MatchupResultModal.jsx:111 | VS | delete or "–" |
| MatchupResultModal.jsx:128-129 | Roster Rest Active / No Matchups Scheduled | delete both (title "Bye week" is enough) |
| MatchupResultModal.jsx:143 | Confirm & Continue | Done |
| LiveBadge.jsx:10,20,23 | `title` texts naming LeagueStat | delete (optional info sheet: "Points can change until Final.") |
| LiveBadge.jsx:15 | LIVE · updated 8:42 PM | keep |
| PlayoffBracket.jsx:33 | No playoffs this season ({reason}) | No playoffs (map the reason code to words or drop it) |
| PlayoffBracket.jsx:36 | The playoff schedule is set when the draft completes. | Set after the draft |
| PlayoffBracket.jsx:40 | Top {n} teams qualify. Playoffs begin in week {w}. | Top {n} · from week {w} |
| PlayoffBracket.jsx:43 | Current playoff position | If the season ended today |
| PlayoffBracket.jsx:10 | Championship Final | Final |
| PlayoffBracket.jsx:61 | League Champion | Champion |
| PlayoffBracket.jsx:74 | Set when the previous round ends. | TBD |
| PlayoffBracket.jsx:86 | #{seed} {name} — bye | #{seed} {name} · Bye |
| PlayoffBracket.jsx:100 | Playoff Bracket | Playoffs |

## Shared components this area needs

- **Scoreboard** (Ink, Volt leader, records, sticky compact mode, `aria-live`). It is reused by MatchupResultModal (the final score) and the PlayoffBracket matchup cards in a small size.
- **DayPicker**: a 7-day week strip, today marked, week chevrons. Roster's day selector should use the same one.
- **PlayerRow** (compact density) + **PositionChip** (F/D/G token colours) + `PwhlTeamLabel`. **LineupCompare** (2 columns / toggle) is specific to Matchup.
- **LiveBadge** (fix it in place) + **GameStatus** (the same 4 states for one game, with period/clock) + **GameCard** for the games panel.
- **EmptyState** (title ≤ 5 words + one action): no league, waiting for teams, draft not set, off week, bye, eliminated, season not started, no games.
- **InviteCode** (`123 456`, Copy + Share, toast). GetStarted and League settings use it too.
- **Countdown** (one copy for the card and the lobby; DraftRoom can reuse it).
- **Sheet** (bottom sheet on mobile, Escape and backdrop close, focus trap) for the lobby and the result modal.
- **Toast** (replaces the `alert` at 811).
- **ErrorCard** with Retry; **Skeleton** rows.
- **TeamAvatar** (initials or logo).
- **CelebrationCard** (Ink + Volt) for a weekly win and the champion. It is specific to this area and Standings.
- **DraftStatusCard** (the lifecycle stages 4–8 as one component with a `stage` prop). It is specific to Matchup, and the Draft room entry can share it.

Files: /Users/justinemerick/Projects/src/components/Matchup.jsx, /Users/justinemerick/Projects/src/components/MatchupResultModal.jsx, /Users/justinemerick/Projects/src/components/LiveBadge.jsx, /Users/justinemerick/Projects/src/components/PlayoffBracket.jsx. Standard: /Users/justinemerick/Projects/.claude/skills/pwhl-ui-design/SKILL.md and references/. I read the code only. I did not view it in a browser, so the 375 px overflow claims (MU-10, MU-33) are estimates from the padding and widths and need a check in the preview tools.