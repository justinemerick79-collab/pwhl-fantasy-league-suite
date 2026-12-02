# UI audit — League: standings, transactions, settings, LM Toolset (League.jsx, StatCorrectionsFeed.jsx)

Read-only code audit against the `pwhl-ui-design` skill, 2026-12-01, commit `17e7136`. Line numbers are as of that commit. Not checked in a browser unless stated. Plan and priorities: [../README.md](../README.md).

## League.jsx and StatCorrectionsFeed.jsx: UI audit

**Scope:** `/Users/justinemerick/Projects/src/components/League.jsx` (1688 lines) and `/Users/justinemerick/Projects/src/components/StatCorrectionsFeed.jsx` (82 lines). I read every line of both, plus the `League` routing in `src/App.jsx`. I edited no files.

**League.jsx counts:**

| Measure | Count |
|---|---|
| Text under 12 px | 82 |
| `font-black` | 95 |
| `gray-*` | 89 |
| `indigo-*` | 96 |
| `rose`, `violet`, `purple` | 24 |
| `rounded-[32px]` or `rounded-2xl` | 30 |
| `aria-` | 1 |
| `alert()` / `confirm()` | 29 (listed in LG-04) |

## Inventory

| Screen / section | file:line | Shows | Primary action | Pattern |
|---|---|---|---|---|
| No league | League.jsx:230-242 | Trophy emoji that pulses, title, a paragraph | None (a dead end) | League lifecycle: "No league" → Get Started |
| Loading | 244-252 | "Loading League Hub..." on the full screen | — | Feedback: skeleton. Do not replace the full screen on each refetch |
| Not found | 254-260 | "League Not Found". A network error also lands here, because the catch at 219 only logs | — | Feedback: error card with Retry |
| League header (all sub-tabs) | 455-483 | League name, explainer line by tab, raw `status` pill | — | Screen title only |
| **Standings**: leaderboard | 489-543 | Rank, two-letter avatar, team, W-L-T, PTS, YOU chip | View | Standings table. **New shared: `StandingsTable`** |
| Standings: bracket | 545 | `PlayoffBracket` | — | Standings and playoffs (other auditor's file) |
| **Transactions**: stat corrections | 552; StatCorrectionsFeed.jsx:38-81 | Corrections for rostered players, 14 days | — | Live state → corrections. Move to the end of the tab, or hide when empty |
| Transactions: action bar | 555-570 | Title, explainer, "Propose Trade" | Propose trade | Sticky bottom primary "Trade" on mobile |
| Waiver order | 575-626 | Ranked team cards with ordinal text | — | Compact ranked list (`RankedTeamRow`) |
| My pending claims | 629-690 | Claim cards: Add/Drop text, Cancel Claim | Cancel claim | Transactions → `PlayerRow` + ConfirmSheet. Show the real process time |
| Trades: incoming | 703-770 | "Offer from X", comma name lists, Accept/Reject | Accept / Reject | **New shared: `TradeCard`** (You give / You get with player rows) |
| Trades: under review | 773-845 | A ⇄ B, review pill, veto bar, Veto button | Veto | `TradeCard` + veto meter. Show the review end time |
| Trades: outgoing | 848-888 | "Sent to X", Cancel text link | Cancel | `TradeCard` + ConfirmSheet |
| **Settings** (`initialTab="schedule"`; App passes 'schedule' for 'settings', App.jsx:675) | 898-962 | My team name form, plus read-only rules as Label: value rows | Save team | `FormField` + `SettingsList`. Scoring is not shown to managers at all |
| **LM Toolset**: league name | 972-996 | Input and Save, inline status. This is the only correct feedback in the file | Save | `FormField` (already the model) |
| LM Toolset: rules form | 999-1263 | Matchup length, playoff teams, 7 roster inputs, 9 skater + 5 goalie scoring inputs, trade review/veto | Save rules | `FormField` + `Stepper` / number field. Group into sections, one sticky Save |
| Draft scheduler | 1266-1315 | datetime input → "Lock Rules & Schedule Draft"; when set: date and Unschedule | Schedule draft | League lifecycle "Set your draft time" + ConfirmSheet |
| Draft order | 1318-1365 | Ordered list by uid, LM/Member, Randomize | Shuffle | Ranked list |
| Draft started banner | 1368-1378 | Green card and paragraph | — | Delete. Show lock state on the fields instead |
| Invite code | 1385-1403 | Code (unformatted), Copy | Copy / share | Lifecycle "Waiting for teams": `123 456` + Copy + Share. **New shared: `InviteCodeCard`** |
| League teams tracker | 1406-1437 | Emoji avatar, name, "Joined:", "Commish/Team N", open slots | — | Compact list + "3 of 4 teams" |
| Recruitment warning | 1440-1451 | Duplicate count and paragraph | — | Delete; the tracker header carries it |
| Danger zone | 1456-1466 | Red card, paragraph, Delete League | Delete | Destructive ConfirmSheet |
| Propose trade modal | 1473-1617 | Partner select, send and receive checkbox lists, overage drops | Send | **New: `TradeBuilder`** in a bottom `Sheet` |
| Accept-with-drops modal | 1620-1684 | Paragraph, checkbox list of own roster | Confirm | `Sheet` + `PlayerRow` select, with "Drop 1 more" counter |

**Sub-tab navigation at 375 px.** League.jsx has no sub-tab nav of its own; App.jsx routes to it.

- **Standings and Transactions** are the 4th and 5th items of the App top bar (App.jsx:567). That bar uses `justify-center` together with `overflow-x-auto`. At 375 px this clips the start of the row and you cannot scroll back to it. It also uses `px-5` per tab, so "Transactions" sits off-screen.
- **Settings** is reached only by a 32 px gear icon (App.jsx:505-511). It has a `title` but no `aria-label`.
- **No way back.** On `settings` and `manager` the tab bar is hidden (App.jsx:566), so neither screen has a back control.
- **LM Toolset** can be reached only from Matchup buttons (Matchup.jsx:821/860/907) or the URL. Settings has no link to it.
- **Verdict:** the navigation does not work at 375 px. Fix it in the App shell (bottom tab bar: League → segmented `Standings · Moves · Settings`, plus "LM Toolset" for the commissioner).

## Findings

| ID | file:line | Element | Problem | Rule | Fix | Size | Pri |
|---|---|---|---|---|---|---|---|
| LG-01 | App.jsx:566-567, 505; League.jsx (none) | League sub-tab nav | Clipped tab bar at 375; settings and manager have no back control; no way into LM Toolset from League | 11, mobile §Navigation | One `SegmentedControl` at the top of League (Standings · Moves · Settings · LM Toolset if commissioner), and bottom tab bar in the shell | M | P1 |
| LG-02 | 1266-1451 (mobile order) | LM Toolset layout | On mobile the invite code, which is the one thing a pending league needs, comes after a form about 1,800 px long | Process 1, lifecycle table | Order by stage: pending → invite card + teams first; full → schedule draft first; rules form last, collapsed | M | P1 |
| LG-03 | 726-764 | Incoming trade Accept/Reject | One tap on a 9 px, ~24 px-tall button accepts or rejects a trade, with no confirm | 2, 7, Transactions | Accept → ConfirmSheet with the trade summary; Reject → ConfirmSheet "Reject trade"; both buttons `min-h-[44px] text-sm` | M | P1 |
| LG-04 | 92, 96, 118, 126, 336, 340, 349, 352, 358, 362, 386, 428, 432, 440, 444, 450, 662, 740, 743, 755, 758, 825, 828, 831, 869, 872, 1395, 1668, 1673 | 29 `alert` / `confirm` calls | Browser dialogs; long or Firebase-raw text (`err.message`) | 7 | See the replacement map below this table | L | P1 |
| LG-05 | 1165 | Goalie scoring heading | Shows the literal placeholder "[Goalie] Goalie Scoring Rules" | Minimal copy | "Goalies" (`text-lg font-semibold`) | S | P1 |
| LG-06 | 479-481 | Status pill | Shows the raw value `pending` / `active_full` / `active`; colour from `isPending` can disagree | 10, 12 | Map: "Open" (amber) / "Drafting" / "In season" (emerald), or delete; lifecycle cards already say it | S | P1 |
| LG-07 | 132-224, 337, 359, 387, 429, 664, 741… | Refetch after every action | `setLoading(true)` swaps the whole screen to "Loading League Hub...", loses scroll; reads **all** `pwhl_players` (every season) on each load | Feedback "Long job", CLAUDE.md stamp pattern | Keep content on refetch (derive a quiet "Updating" from a stamp); load only the league season's players (flag to tech-lead) | M | P1 |
| LG-08 | 219-223, 254-259 | Load failure | A network error shows "League Not Found" with no retry | Feedback "Action failed" | Error card: "Could not load league." + Retry | S | P1 |
| LG-09 | 230-242 | No-league state | Dead end: paragraph, pulsing emoji, no action | Minimal copy, lifecycle | "Join or start a league" + `Get Started` button; drop `animate-pulse` | S | P1 |
| LG-10 | 1047-1182, 1197, 1214, 915, 1015, 1028, 1276, 1487 | Form labels | 8–10 px uppercase `font-black` `gray-400` labels (fail AA) | 1, 3, 5, a11y | `FormField` label `text-xs font-semibold text-slate-600`, normal case | M | P1 |
| LG-11 | 923, 984, 1020, 1033, 1055-1182, 1204, 1224, 1282, 1494 | Inputs and selects | `text-xs` → iOS zooms on focus; `py-2` gives a ~34 px height | mobile §Forms, 2 | `text-base min-h-[44px]`; one `.input-field` class | M | P1 |
| LG-12 | 1150-1182 | Scoring inputs | `type="number"` has no `inputMode`. The iOS decimal pad has no minus key, so GA `-2` cannot be typed | mobile §Forms | `inputMode="decimal"` + a ± toggle (or `type="text" inputMode="text"` with validation) for negative stats | S | P1 |
| LG-13 | 1474-1617 | Propose trade modal | Centred modal, not a sheet. Nested `max-h-36` scroll lists inside a scrolling modal. Checkbox rows ~16 px tall. X has no `aria-label`. No Escape or backdrop close. No point totals | mobile §Modals, 2, 9, Transactions | `TradeBuilder` in bottom `Sheet`: Partner → "You give" / "You get" `PlayerRow` select lists (44 px rows) → totals → sticky "Send trade" | L | P1 |
| LG-14 | 1620-1684 | Accept-with-drops modal | Does not say how many to drop. Confirm stays enabled at 0 picks. Lists players you are trading away. `disabled={tradeSubmitting}` is never set, so you can submit twice | Feedback, Transactions | Title "Drop 1 player"; counter; exclude `receiverSends`; disable until the count is met; own submitting flag | M | P1 |
| LG-15 | 660-670, 865-877, 835 | Cancel claim, Cancel trade, Veto buttons | ~14–24 px targets, 9 px text; cancel trade has no confirm; the cancel-claim await has no try/catch (an unhandled rejection) | 2, 7 | 44 px secondary buttons; ConfirmSheet with the name in the button; catch → inline error | S | P1 |
| LG-16 | 1268-1293 | Schedule draft form | Shown when the league is not full, with "capacity is fully met!", then errors on submit | Minimal copy, "disabled state with a reason" | Disable "Schedule draft" with the line "3 of 4 teams joined" | S | P1 |
| LG-17 | 504-537 | Standings table | `px-6` cells plus `flex` on a `<td>` breaks table layout. Header 9 px. Rank `w-16`. Team truncated at 140 px. YOU chip 8 px. No my-row highlight. No playoff line. `currentUser.uid` used without a guard | 1, 11, Standings | `StandingsTable`: `px-3` cells, `tabular-nums`, sticky team column, `bg-[#EEEDFF]`-token row for my team, rule under the last playoff seed | M | P1 |
| LG-18 | 233, 521, 526, 534, 565, 599, 619, 905, 930, 984-989, 1135, 1191, 1258, 1269-1363, 1387-1409, 1478, 1494, 1519, 1610, 1677 | Brand colour | 96 `indigo-*` uses, plus an `indigo→violet` gradient (1289) | Brand tokens | Ultramarine tokens: `.btn-primary`, `bg-[var(--brand-primary-tint)]`, `text-[var(--brand-primary-hover)]` | M | P2 |
| LG-19 | 667, 678, 723, 812, 816, 835, 875, 881, 995, 1165, 1273 | One-off hues | `rose-*`, `purple-*`, `violet` | Status colours | `red-*` for drop/danger/error; goalie heading neutral | S | P2 |
| LG-20 | 1033-1449 (89 uses) | Neutrals | `gray-*`, plus the non-existent `border-gray-150` (1339) | 3 | `slate-*`; `border-[var(--border-primary)]` | S | P2 |
| LG-21 | 95 uses: 473, 495, 519-534, 557-565, 612, 718, 909, 945-957, 1270-1449, 1603-1677; SCF:41, 63, 72 | Weight | `font-black uppercase tracking-widest` on buttons, labels, names | 5 | Title `font-bold`; rows `font-semibold`; buttons `font-semibold` normal case | M | P2 |
| LG-22 | 1269, 1295, 1318, 1369, 1386, 1406, 1441, 1033, 1258-1360 | Radius / shadow | `rounded-[32px]`, `rounded-2xl` on cards and inputs; border **and** shadow on every card; `shadow-inner` inputs; `py-4.5` and `shadow-xs` are not Tailwind CDN classes | Tokens §radius/shadow | Cards `rounded-xl` border only; inputs `rounded-lg` | S | P2 |
| LG-23 | 1135, 1192, 1297, 1310, 1323, 1327, 1349, 1362, 1371, 1408, 1443, 440 | Emoji as icons/text | ⛸️ 🔄 ⚡ 🔓 🔒 👑 🔀 👥 🔴 | 10, a11y | lucide icons with words (Lock + "Locked") or delete | S | P2 |
| LG-24 | 1401-1403, 1391 | Invite code | Not formatted `123 456`; no share; `select-none` on the page root (468) blocks a manual copy | Lifecycle | `InviteCodeCard`: `text-4xl tabular-nums`, Copy (label flips to "Copied"), Share via `navigator.share`; remove `select-none` | S | P2 |
| LG-25 | 902-958 | Settings tab | Avatar state (`teamAvatarInput`) has no picker, but the tracker shows the emoji. Scoring rules are hidden from managers. Label: value rows read like a form | Who we design for (new managers) | Read-only scoring table (stat · pts) for every manager; delete the avatar or add a picker | M | P2 |
| LG-26 | 1034-1038 | Playoff teams select | Offers 8 in a 4- or 6-team league | Default values | Options ≤ `maxTeams` | S | P2 |
| LG-27 | 1249 | "Email All Managers When Trade Accepted" | I found no email sender for this setting; the toggle may promise something that does not happen | Honesty, minimal copy | Hide until it exists (confirm with tech-lead) | S | P2 |
| LG-28 | 1458, 443 | Delete league | The copy says it wipes rosters, but the code deletes only the league doc (subcollections orphaned) | Errors truthful | Destructive ConfirmSheet with the league name typed; flag the deletion scope to tech-lead | M | P2 |
| LG-29 | 1336-1345 | Draft order | Keyed by uid; fallback shows "Owner (abc123)" | Player-row / never show ids | Show team name, else "Open slot" | S | P2 |
| LG-30 | 652, 675 | Claim card | Shows a team id as `teamCode`; no process time | Transactions | `PlayerRow` with `PwhlTeamLabel`; "Processes {time}" from the claim doc | S | P2 |
| LG-31 | 785-845 | Under review | No end time, though `tradeReviewHours` exists; "Team A"/"Team B" fallbacks | Transactions | "Review ends Sat 7:00 PM"; fallback "Team" | S | P2 |
| LG-32 | 552 | Stat corrections placement | First block on Transactions, above trades waiting for you | Process 1 | Order: incoming trades → my claims → outgoing → under review → waiver order → corrections | S | P2 |
| LG-33 | 614 | Waiver ordinal | "21th" bug, and the line is redundant with "#N" | Minimal copy | Delete the line | S | P3 |
| LG-34 | 468 | Root | `min-h-screen` | mobile §Safe areas | `min-h-[100dvh]` | S | P3 |
| LG-35 | 815-818 | Veto bar | Inline `style` width (OK when dynamic), but the colour is the only signal | 10 | Keep the "1 of 3 vetoes" text next to it (already present); `role="progressbar"` + aria values | S | P3 |
| SC-01 | SCF:39-46 | Corrections header | 10 px explainer paragraph; amber warning icon on a neutral feed | 1, Minimal copy | Title "Stat corrections" only; info button for the definition; slate icon | S | P2 |
| SC-02 | SCF:29, 48-49 | Loading / empty | Shows "No stat corrections." while loading and on error; `slate-400` italic fails AA | States | Skeleton while loading; hide the card when empty (or "None in 14 days", `slate-500`) | S | P2 |
| SC-03 | SCF:72-74 | Point change | `toFixed(2)`, ASCII minus, "pts" suffix, `font-black` | Numbers | 1 decimal, sign always, true minus `−`, `tabular-nums font-semibold` | S | P2 |
| SC-04 | SCF:59, 40, 54, 61 | Row | Date hardcoded `en-US` (French); `px-5` is off-grid; no position chip | French, spacing | `toLocaleDateString(undefined, …)`; `px-4`; `PlayerRow` compact | S | P3 |

**Replacement map for the 29 dialogs (LG-04)**

| Line(s) | Today | Replace with |
|---|---|---|
| 92 | Randomize success | Toast "Draft order shuffled" |
| 96 | Randomize failure | Inline error under the button: "Could not shuffle. Try again." |
| 118 | Trade sent | Toast "Trade sent to {team}" |
| 126 | Trade error | Inline error in the sheet footer |
| 336 | Rules saved | Toast "Rules saved" |
| 340 | Rules save failure | Inline error above Save: "Could not save rules. Try again." |
| 349 | "Already started" message | Delete. Hide the button instead |
| 352 | Unschedule confirm | ConfirmSheet "Unschedule draft?" / "Rules unlock." / buttons "Unschedule", "Cancel" |
| 358 | Unscheduled | Toast "Draft unscheduled" |
| 362 | Unschedule failure | Inline error |
| 386 | Draft scheduled | Toast "Draft set for Sat, Dec 6, 7:00 PM" |
| 428 | Team saved | Inline "Saved", same as the league name pattern |
| 432 | Team save failure | Inline field error |
| 440 | Delete league confirm | Destructive ConfirmSheet, button "Delete {league}" |
| 444 | League deleted | Toast "League deleted" |
| 450 | Delete failure | Inline error in the sheet |
| 662 | Cancel claim confirm | ConfirmSheet "Cancel claim for {name}?" |
| 740, 1668 | Trade accepted | Toast "Trade accepted" |
| 743, 758, 831, 872 | Trade action errors | Inline error on the trade card |
| 755 | Trade rejected | Toast "Trade rejected" |
| 825 | Veto confirm | ConfirmSheet "Veto this trade?", body "{n+1} of {t} votes", button "Veto" |
| 828 | Veto counted | Toast "Veto counted" |
| 869 | Trade cancelled | Toast "Trade cancelled" |
| 1395 | Code copied | Button label "Copied" for 2 s (no toast) |
| 1673 | Accept-with-drops error | Inline error in the sheet |

## Copy to cut or rewrite

| file:line | Current | New (or delete) |
|---|---|---|
| 236-238 | "No Active League" + "Unlock your command center! Select or join a league to view schedules, standings, and playoff brackets." | "Join or start a league"; paragraph deleted |
| 248 | "Loading League Hub..." | Skeleton (no text) |
| 257 | "League Not Found" | "Could not load league." + Retry |
| 456-465 | All five `tabSub` explainer lines ("Manage weekly standings…", "Track leaderboard rankings…", "Track dynamic rolling waiver priority…", "Customize your team profile…", "Commissioner controls…") | Delete |
| 496 | "Leaderboard Rankings" | "Standings" |
| 498 | "{n} Teams Active" | Delete |
| 505-508 | "Rank / Team / Record / Points" | "# / Team / W-L-T / PTS" |
| 514 | "Standings loading or empty." | Skeleton; empty: "No teams yet" |
| 527 | "YOU" | Keep the word, at `text-xs`, plus a row highlight |
| 558 | "League Transactions Central" | Delete (the tab name says it) |
| 560 | "Submit waiver claims, propose trades with rival owners, and track rolling waiver priority." | Delete |
| 567 | "Propose Trade" | "Trade" |
| 579 / 580 | "Rolling Waiver Order" / "Priority Rank" | "Waiver order" / delete |
| 589 | "No waiver order initialized." | Hide the section |
| 614 | "Highest Priority (#1 Waiver Claim)" / "Nth in Order" | Delete |
| 619 | "YOUR RANK" | Row highlight only (or "You") |
| 632 / 635 | "My Pending Claims" / "{n} Active" | "My claims" / count chip |
| 645 | "No active waiver claims submitted." | "No claims" |
| 658 | "WAIVER CLAIM" | Delete (the section title says it) |
| 669 | "Cancel Claim" | "Cancel" |
| 675 | "Add: {name} ({pos} • {team})" | `PlayerRow` with a + icon and "Add" |
| 679 | "Drop: {name}" | `PlayerRow` with "Drop" |
| 682 | "Drop: None (Free Roster Space)" | Delete |
| 696 / 698 | "Trade Central" / "Proposals" | "Trades" / delete |
| 704 | "Incoming Proposals" | "For you" |
| 708 | "No incoming trade offers." | Hide the group when empty |
| 719 | "Offer from {team}" / fallback "Rival Team" | "From {team}" / "Team" |
| 722-723 | "You Receive:" / "You Send:" | "You get" / "You give" columns |
| 740 | "Trade Accepted!" | "Trade accepted" |
| 755 | "Trade Rejected." | "Trade rejected" |
| 775 | "Trades Under Review" | "In review" |
| 782 | "No trades currently in review." | Hide |
| 799 | "Review Active" | "Ends {time}" |
| 811 | "Veto Progress" | Delete |
| 812 | "{n} / {t} Vetoes" | "{n} of {t} vetoes" |
| 825 | "Cast a veto vote against this trade? ({n}/{t} votes will be logged)" | "Veto this trade?" |
| 828 | "Veto vote logged successfully." | "Veto counted" |
| 837 | "Veto This Trade" / "Veto Voted" | "Veto" / "Vetoed" |
| 849 | "Outgoing Proposals" | "Sent" |
| 853 | "No outgoing trade offers pending." | Hide |
| 864 | "Sent to {team}" | "To {team}" |
| 869 | "Trade Proposal Cancelled." | "Trade cancelled" |
| 909-910 | "My Team Settings" + "Customize your roster identity & team profile." | "My team"; second line deleted |
| 922 | Placeholder "Enter team name" | Delete (the label says it) |
| 932 | "Save Team Profile" / "Saving team profile..." | "Save" / spinner |
| 940 | "League Rules Settings" | "Rules" |
| 944-957 | "Match-up Duration … Week(s)" / "Playoff Entrants … Teams" / "Draft Schedule Date … Not Scheduled" / "Recruitment Limit … Franchises" | "Matchup length · 1 week" / "Playoff teams · 4" / "Draft · Sat, Dec 6, 7:00 PM" or "Not set" / "Teams · 6" |
| 975 | "All managers see this name. You can change it at any time." | Delete |
| 1001-1002 | "Define League Configurations" + "Define schedule limits and precise skater/goalie scoring points weights." | "Rules"; second line deleted |
| 1008 | "Scoring, schedule, and playoff settings are fully locked because a draft date is scheduled. Unschedule the draft below to edit rules." | Lock icon + "Locked: draft is scheduled" |
| 1015, 944 | "Match-up Duration" | "Matchup length" |
| 1022-1023 | "1 Week Matchups" / "2 Weeks Matchups" | "1 week" / "2 weeks" |
| 1028, 948 | "Playoff Entrants" | "Playoff teams" |
| 1035-1037 | "4 Teams Playoff" | "4" |
| 1044 | "Roster Sheet Size" | "Roster" |
| 1047-1119 | "Forwards Starters / Forwards Max / … / Bench Size" | Grid with rows F/D/G and columns "Starters" "Max", plus "Bench" |
| 1135 | "⛸️ Skater Scoring Rules" | "Skaters" |
| 1146 | "Def. Pts" | "D points" (with info button) |
| 1165 | "[Goalie] Goalie Scoring Rules" | "Goalies" |
| 1192 | "🔄 Trade Review & Veto Rules" | "Trades" |
| 1198 | "Trade Review Duration" | "Review period" |
| 1206 / 1208 | "Instant (No Review Window)" / "48 Hours (Standard Default)" | "None" / "48 hours" |
| 1215 | "Veto Threshold (Votes Needed)" | "Vetoes to block" |
| 1238 | "Enable Manager Trade Veto System" | "Allow vetoes" |
| 1249 | "Email All Managers When Trade Accepted" | Delete until built |
| 1260 | "Save Scoring & Roster Rules" / "Saving configurations..." | "Save rules" / spinner |
| 1270 | "Schedule Draft Event" | "Draft time" |
| 1271 | "Your league capacity is fully met! Schedule a draft date to lock settings and prepare the draft arena." | Delete; one helper line: "Rules lock when you set it." |
| 1276 | "Draft Date & Time" | "Date and time" |
| 1291 | "Lock Rules & Schedule Draft" / "Locking configurations..." | "Set draft" / spinner |
| 372 | "The draft cannot be scheduled until all spots in the league are filled." | Disabled button + "3 of 4 teams joined" |
| 376 | "Please select a draft date." | "Pick a date and time." |
| 1300-1302 | "Draft Scheduled & Locked" + "Scheduled on: {date}" | "Draft" + date as the value |
| 1310 | "🔓 Unschedule Draft & Unlock Rules" | "Unschedule" |
| 1320 | "Draft Selection Sequence" | "Draft order" |
| 1323 / 1327 | "🔒 Locked" / "🔓 Unlocked" | Lock icon + "Locked" / delete |
| 1332 | "Teams are slotted into the draft order as they join. The commissioner can randomize the order until the draft is scheduled." | Delete |
| 1345 | "Owner ({uid})" | "Open slot" |
| 1349 | "👑 LM" / "Member" | "Commissioner" chip / delete |
| 1362 | "🔀 Randomize Draft Order" / "Shuffling..." | "Shuffle" / spinner |
| 1373-1376 | "Draft Started / Finished" + "Draft has commenced! …permanently locked." | Delete |
| 1387 | "Recruitment Key" | "Invite code" |
| 1388 | "Share this key with league invitees so they can join a team sheet." | Delete |
| 1395 | "Recruitment Key copied successfully!" | Button label "Copied" |
| 1408 | "👥 League Roster Tracker" | "Teams" |
| 1409 | "{n} / {max}" | "{n} of {max}" |
| 1420 | "Joined: {date}" | Delete |
| 1424 | "Commish" / "Team {n}" | "Commissioner" / delete |
| 1432-1433 | "Waiting for owner..." / "Open Slot" | "Open slot" (one label) |
| 1445-1448 | "Recruitment In Progress" + paragraph | Delete |
| 1457-1458 | "Danger Zone" + "Permanently destroy this league document…" | "Delete league" row; the detail goes in the ConfirmSheet |
| 440 | "🔴 DANGER ZONE: Are you absolutely sure…irreversible." | Sheet: "Delete {league}?" / "All teams and rosters are removed. This cannot be undone." |
| 358 | "Draft successfully unscheduled. Roster and Scoring settings are now unlocked!" | "Draft unscheduled" |
| 386 | "Draft scheduled successfully! Scoring and Schedule settings are now locked." | "Draft set for {date}" |
| 336 / 340 | "League configurations updated successfully!" / "Failed to update league rules." | "Rules saved" / "Could not save rules. Try again." |
| 92 / 96 | "Draft order randomized successfully!" / "Failed to randomize draft order: {err}" | "Draft order shuffled" / "Could not shuffle. Try again." |
| 428 / 432 | "Team profile updated successfully!" / "Failed to update team profile." | "Saved" / "Could not save. Try again." |
| 1478 | "Propose Trade Deal" | "Trade" |
| 1487 | "Select Partner Team" | "With" |
| 1496 | "-- Choose Target Team --" | "Choose team" |
| 1505 / 1531 | "Players You Send" / "Players You Receive" | "You give" / "You get" |
| 1570 | "Roster Overage: Select {n} player(s) to drop upon trade execution." | "Drop {n} to make room" |
| 1590, 1648 | "(Can't Drop)" | Lock icon + "Can't drop" at `text-xs` |
| 1612 | "Send Proposal" / "Submitting..." | "Send trade" / spinner |
| 1624-1627 | "Mandatory Roster Drop Selection" + "Accepting this trade gives your team net extra players…" | "Drop {n} to accept" |
| 1668 | "Trade Accepted with designated drop players!" | "Trade accepted" |
| 1679 | "Confirm Acceptance" | "Accept" |
| SCF:42 | "Stat Corrections" | "Stat corrections" |
| SCF:44-46 | "Changes the league made to stats after a game ended, for players on teams in this league (last 14 days)." | Delete (info button) |
| SCF:49 | "No stat corrections." | Hide the card, or "None in 14 days" |
| SCF:73 | "+0.50 pts" | "+0.5" |

## Shared components this area needs

- **Toast** and **ConfirmSheet** (blocking: needed for all 29 dialogs). ConfirmSheet needs a destructive variant, with an optional "type the name" field for Delete league.
- **Sheet** (bottom on mobile, centred on desktop, Escape and backdrop close, focus trap, labelled X). Used by the trade builder, accept-with-drops and confirms.
- **PlayerRow** (compact, plus a selectable variant with a checkbox and a 44 px row). Used by claims, trade cards, the trade builder, drop pickers and corrections.
- **StandingsTable**: my-row highlight, playoff line, sticky team column, `tabular-nums`. It also serves Matchup and PlayoffBracket seeds.
- **SegmentedControl**: League sub-nav (Standings · Moves · Settings · LM Toolset).
- **FormField** (label, 16 px input, hint, inline error) and **NumberField / Stepper** (`inputMode="decimal"`, ± toggle for negative scoring).
- **Unique to League:**
  - `TradeCard` (give/get columns, status, review end, veto meter)
  - `TradeBuilder`
  - `InviteCodeCard` (`123 456`, Copy, Share)
  - `LeagueStageCard` (lifecycle: waiting for teams, set draft time, scheduled countdown)
  - `ScoringTable` (read-only for managers, editable for the commissioner)
  - `RankedTeamRow` (waiver order, draft order, teams tracker; one row shape for all three)

**For tech-lead, outside UI scope:**
- Each load reads all of `pwhl_players` (League.jsx:204).
- Delete league removes only the league doc (League.jsx:443).
- The accept-with-drops sheet is disabled by a `tradeSubmitting` flag that is never set (League.jsx:1676).
- The cancel-claim await has no catch (League.jsx:663).
- I found no code that sends the "Email all managers" notification (League.jsx:1249).