# UI audit — Players and Draft room (Players.jsx, DraftRoom.jsx)

Read-only code audit against the `pwhl-ui-design` skill, 2026-12-01, commit `17e7136`. Line numbers are as of that commit. Not checked in a browser unless stated. Plan and priorities: [../README.md](../README.md).

## Inventory

Measured in scope: **Players.jsx** has 36 text sizes under 12 px, 36 `font-black`, 6 `gray-*`, 33 `indigo`, 0 `aria-*` and 4 `alert()`. **DraftRoom.jsx** has 45 text sizes under 12 px, 72 `font-black`, 139 `gray-*`, 76 `indigo`/`violet`, 11 `rounded-[32px]`/`[28px]`/`3xl`, 0 `aria-*` and 5 `alert()`.

### Players.jsx — `/Users/justinemerick/Projects/src/components/Players.jsx`
| Section | Lines | Shows | Primary action | Pattern |
|---|---|---|---|---|
| No-league empty state | 249–261 | 🔍 emoji, "No Active League", explainer | none | League lifecycle: "Join or start a league" + Get Started |
| Loading | 263–271 | Full-screen "Syncing scouts database..." | — | Skeleton player rows, needs a shared `Skeleton` |
| Header | 509–515 | Title + subtitle | — | Screen title only |
| Locked banner | 517–526 | Lock icon + title + sentence | — | Disabled state with a reason, one line |
| Stat view toggle (preseason) | 528–544 | Projections / Last Season | switch view | `SegmentedControl` |
| Filter card | 546–608 | Search + 3 selects (Availability, Position, PWHL Team) | filter | `SearchField` + position `SegmentedControl` + `FilterSheet` |
| Empty result | 611–615 | "No athletes matching…" | none | Empty state: title + "Clear filters" |
| Player table | 617–846 | 13 columns, `min-w-[800px]` | tap name → card; Add/Claim/Trade | Player row (default density) on mobile; `StatTable` with a sticky player column on desktop |
| Add / Claim dialog | 849–934 | Centred modal, drop select, notes | Confirm Add / Submit Claim | `Sheet` (confirm sheet), with the player name in the button |
| Player card | 936–940 | Shared `PlayerCardModal` | — | already shared (good) |

### DraftRoom.jsx — `/Users/justinemerick/Projects/src/components/DraftRoom.jsx`
| Section | Lines | Shows | Primary action | Pattern |
|---|---|---|---|---|
| Team branding helper | 75–85 | PWHL team gradients (green, purple, sky, blue) | — | Delete; use the team logo only |
| Loading | 468–476 | "Connecting to Arena Draft Feed..." | — | Skeleton |
| Pre-draft lobby | 554–632 | Back button, timer icon, title, explainer, countdown, draft order, sim "Start Draft Instantly" | wait | Lifecycle "Draft scheduled": countdown, then the order |
| Post-draft recap | 634–749 | Title, explainer, Round Grid / By Team toggle, picks table, team cards | none (missing) | Recap + one CTA "Set lineup" |
| On-the-clock banner | 754–797 | Title, round/pick/team, timer, Leave Lobby, Auto-Draft toggle | (Draft is far away in the table) | **New shared `OnTheClockBanner`** |
| Sub-tabs | 805–819 | Draft Queue / Roster Sheet | switch | `SegmentedControl` |
| Draft order ("Queue") | 821–875 | Order list, last pick, Clock / Waiting | tap team → roster | `DraftOrderList` (new) |
| Roster sheet | 877–968 | Team select + slot list F1…BN4 | — | Roster slots + `RosterNeeds` (`F 4/6 · D 2/4 · G 0/2`) |
| Available players | 971–1164 | Toggle, search, position filter, 21-column table `min-w-[1100px]` | Draft | Player row (card density) + `PositionChip` + sticky Draft bar |
| Commissioner tools | 1166–1181 | Title, explainer, Force Auto-Pick | force pick | Overflow menu + `ConfirmSheet` |
| Pick log | 1183–1203 | "Live Selection Log" | — | Compact list, newest first |
| Inline player card modal | 1210–1391 | Duplicate of `PlayerCardModal` with team-colour gradients | Draft {name} | Use the shared `PlayerCardModal` with a `draftAction` slot |
| **Missing** | — | No player queue, no roster-needs summary, no auto-pick warning or notice, no "You drafted X" moment | — | `DraftQueue`, `RosterNeeds`, `Toast`, `PickConfirmation` |

## Findings

| ID | file:line | Element | Problem | Rule | Fix | Size | Pri |
|---|---|---|---|---|---|---|---|
| PL-01 | Players 388–389 | Last Season view | Looks up `s.player_id`, but the entries store `playerId`, and it uses `match` where `match.stats` is needed. Every player shows 0 in Last Season | States / looks broken | `find(s => s.playerId === pIdStr)?.stats \|\| {}` (send to qa-lead) | S | P1 |
| PL-02 | Players 197–210, 263 | Whole page | `transactionLoading` is in the effect deps, so each add or claim swaps the whole screen to the loading text and unmounts the dialog in the middle of the save | §Feedback: "rest of screen works" | Remove `transactionLoading` from the deps; refetch after success only; show a spinner in the button | S | P1 |
| PL-03 | Players 273–277 | `isPending` | `!leagueData.draftDate` makes adds look locked forever in a league that drafted with no draft date (DraftRoom 175 allows that) | States: locked must be true | Base it on draft `status === 'completed'` / league `status` (needs a check) | S | P1 |
| PL-04 | Players 546–608 | Filter card | `p-5` card, 4 stacked full-width controls at 375 px, about 300 px of filters before the first player | 11, one-hand | Search on one row; position chips (All/F/D/G) on the next; Availability + Team in a "Filters" sheet with a count badge | M | P1 |
| PL-05 | Players 617–846 | Player table | `min-w-[800px]`, no sticky player column; the Add button is at the far right, so on a phone you must scroll sideways to add | 11, player row | Mobile: player-row list (chip, name, team, PTS, Add). Desktop: table with `sticky left-0 bg-white` name cell | L | P1 |
| PL-06 | Players 770–801, 805 | Stat cells, PTS cell | `text-slate-300` on white (~1.5:1). PTS is `indigo-400` on an indigo/10 tint. Status pill `amber-400` on amber/10. "CAN'T CUT" is `amber-300`. These are dark-theme leftovers | contrast AA | Stats `text-slate-700 tabular-nums text-right`; PTS `font-semibold text-[var(--text-primary)]`; pills per the status table (`amber-700`/`amber-50`) | S | P1 |
| PL-07 | Players 553–558 | Search input | `text-xs` makes iOS zoom; no label; `type="text"` | mobile §Forms, 9 | `text-base type="search" enterKeyHint="search" aria-label="Search players"` | S | P1 |
| PL-08 | Players 812–837, 919–929, 531–541, 566–606 | Add/Claim/Trade buttons, toggle, selects, dialog buttons | `py-1.5` + 9–10 px text gives targets of about 26–36 px | 2, 1 | `min-h-[44px] text-sm font-semibold` (`.btn-primary`/`.btn-secondary`) | S | P1 |
| PL-09 | Players 304, 319, 328, 335 | `alert()` ×4 | Browser dialogs | 7 | 304 delete (button already disabled); 319/328 → `Toast`; 335 → inline error in the sheet | M | P1 |
| PL-10 | Players 860–934 | Add dialog | Centred modal, no Escape or backdrop close, no `role="dialog"`/focus trap; drop `select` is `text-xs` (iOS zoom) | mobile §Sheets | Shared `Sheet` (bottom on mobile); drop picker as a radio list of player rows | M | P1 |
| PL-11 | Players 721–726 | Player name | `<span onClick>`: no keyboard access, target about 16 px tall | 2, 9 | Make the row (minus the action cell) a `<button>` that opens the card | S | P2 |
| PL-12 | Players 622–689 | Sort headers | `th onClick`, no button, no `aria-sort`; the 8 px arrow is `indigo-400` | 1, 9 | `<button>` in the `th`, `aria-sort`, 12 px slate-700 arrow | S | P2 |
| PL-13 | Players 646–681, 409–415 | Combined columns "G/W", "A/OTL", "+/- / GA", "SOG/SV", "Blk/SO" | Skater and goalie stats share columns: confusing for new managers and noisy | 12, minimal copy | The column set follows the position filter (skaters: G A +/- SOG BLK HIT; G: W OTL GA SV SO); "All" shows GP + PTS | M | P2 |
| PL-14 | Players 282–288, 758–766, 834 | Colour use | "Your Team" is indigo; the Trade button is emerald (emerald means live/success); `gray-*` on rostered pills | status colours, 3 | "Mine" uses the brand tint; Trade uses `.btn-secondary`; slate for rostered | S | P2 |
| PL-15 | Players 745–748 | Pos column | Plain text, no chip | position colours | `PositionChip` inside the player cell; drop the separate column | S | P2 |
| PL-16 | Players 382–440, 693 | List size | Renders the whole season pool (about 345 rows) at once; key uses `idx` | perf on phone | Show the first 50 + "Show more"; key = `player.id` | S | P2 |
| PL-17 | Players 182–186, 90–93 | Error state | A failed read shows "No athletes matching…" (wrong message) | 5 states | Error card "Couldn't load players" + Retry | S | P2 |
| PL-18 | Players 510, 252, 255–266 | Inline style, gray, emoji | `style={{borderColor}}`; `gray-*`; 🔍 + `animate-pulse` | 4, 3, motion | `border-[var(--border-primary)]`; slate; delete the emoji | S | P3 |
| PL-19 | Players 532–540 | Selected toggle | `bg-slate-700`, not the brand | tokens | `.tabs-navigation` / `.tab-btn`, active = Ultramarine | S | P2 |
| PL-20 | Players 36 tiny / 36 black (e.g. 550, 569, 624–689, 729, 735, 759, 814, 862–928) | Labels, heads, pills, buttons | 8–10 px `font-black uppercase tracking-wider` everywhere | 1, 5 | Labels and heads `text-xs font-semibold`; buttons `text-sm font-semibold`, sentence case | M | P2 |
| DR-01 | DraftRoom 800–803, 971 | Mobile order | On mobile the sidebar (order/roster) renders **before** the player list, so the manager on the clock scrolls past 8–12 teams to reach players | One-hand, primary action | Mobile: player list first; Order / Roster / Log as a `SegmentedControl` (or sheet) | M | P1 |
| DR-02 | DraftRoom 1021–1157 | Available table | `min-w-[1100px]`, 21 columns; the Draft button is the last column, so you must scroll sideways to draft. Sticky `left-8` name assumes the # column is 32 px wide (overlap); sticky cells have no z-index on rows | 11 | Mobile: card-density player rows (chip, name, team, proj PTS, Draft); desktop table with a sticky name and the column set chosen by position | L | P1 |
| DR-03 | DraftRoom 754–797 | On-the-clock banner | Your turn: violet gradient, `animate-pulse` on the whole banner, spinning ⚡, 🚨. Not your turn: "Draft Lobby Active", which hides who is picking. No Draft button in the thumb zone | Draft room, brand, motion | `OnTheClockBanner`: Ink bg, Volt timer, "You're up" / "{Team} is picking"; sticky bottom "Draft {name}" bar when it is your pick; `motion-safe:` only | M | P1 |
| DR-04 | DraftRoom 773–776 | Timer | `{n}s` label "Time Left"; no colour change near 0; no `aria-live`; no warning before auto-pick | Draft room: auto-pick | `0:42` tabular; amber ≤ 15 s, red ≤ 5 s; "Auto-pick in 0:10" when it is your pick; `aria-live="polite"` at 10 s | S | P1 |
| DR-05 | DraftRoom 580–581 | Lobby countdown | Shows raw seconds (a draft a day away reads "86400s") | Numbers §Time | `2d 4h` / `3:12:05`, plus the local draft time "Sat, Dec 6 · 7:00 PM" | S | P1 |
| DR-06 | DraftRoom 183–185, 468 | Load error | A failed league read leaves `loading` true, so "Connecting to Arena Draft Feed…" shows forever | 5 states | Error card "Couldn't load the draft" + Retry; skeleton while loading | S | P1 |
| DR-07 | DraftRoom 413, 433, 443, 459, 462 | `alert()` ×5 | Browser dialogs | 7 | 413/433 delete (button disabled with reason); 443/462 → error `Toast`; 459 → `Toast` "Auto-picked {name}" | M | P1 |
| DR-08 | DraftRoom 997–1003, 885–889 | Search + roster select | `text-xs` (iOS zoom), fixed `w-44`, no label or `aria-label`, `type="text"` | 9, mobile §Forms | `SearchField` full width, `text-base`, `type="search"`; the select gets a label | S | P1 |
| DR-09 | DraftRoom 1006–1015, 982–993, 780–794, 655–666, 807–818, 1278–1283 | Pos filter, toggles, Leave / Auto-draft, recap toggle, sub-tabs, ✕ close | Targets about 24–36 px; the ✕ (32 px) has no `aria-label` | 2, 9 | `min-h-[44px]`; ✕ gets `aria-label="Close"` + a 44 px hit area | S | P1 |
| DR-10 | DraftRoom 1146–1153 | Disabled Draft buttons | When it is not your pick every row shows a grey "Draft" with no reason; "Limit" and "Ineligible" are unclear | Disabled state with reason | Hide row buttons when it is not your pick (the banner says who is picking); otherwise "F full" / "Need G" | S | P2 |
| DR-11 | — (missing) | Roster needs | Needs are never shown; the reason exists only inside a disabled modal button (1368) | Draft room: needs | `RosterNeeds` strip under the banner: `F 4/6 · D 2/4 · G 0/2`, the unmet position in amber | M | P1 |
| DR-12 | — (missing) | Queue | The audit scope expects a queue; none exists. "Draft Queue" (811) is actually the draft **order** | 12 | Rename to "Order"; build `DraftQueue` (star a player; auto-pick takes from the queue first; needs matching server logic) as a separate PRD | L | P2 |
| DR-13 | — (missing) | Pick moment | No "You drafted X" confirmation; no "Auto-picked for you" notice; no haptic hook | Draft room peak | `PickConfirmation` (≤ 1 s scale-in on Ink, Volt accent) + `Toast` for auto-picks | M | P2 |
| DR-14 | DraftRoom 1210–1391, 75–85 | Inline player card | Duplicates `PlayerCardModal`; PWHL team colour gradients (not allowed for the app brand; banned hues); 8–10 px stat labels; emoji headers | Patterns: reuse; tokens | Use the shared `PlayerCardModal` with a `primaryAction` prop; delete `getTeamBranding` | M | P2 |
| DR-15 | DraftRoom 698, 1072, 1271 | Position chips | G amber, D emerald, F indigo, so they clash with status colours | Position colours | `PositionChip`: F `#2F1FD6`/`#EEEDFF`, D cyan-700/`#ECFEFF`, G fuchsia-700/`#FDF4FF` via tokens | S | P2 |
| DR-16 | DraftRoom 1100, 1086 | Numbers | Projected 0 shows "-" (falsy check); +/- unsigned; stat cells not `tabular-nums text-right` | Numbers | `fpts.toFixed(1)` always; signed +/-; `tabular-nums text-right` | S | P2 |
| DR-17 | DraftRoom 837, 865, 571–583, 567, 755–757 | Motion | `animate-pulse` on the active order row, the lobby icon, the countdown and the banner; `animate-ping` dot; spinning emoji | motion, calm | One `motion-safe:` pulse on the LIVE-style dot only | S | P2 |
| DR-18 | DraftRoom 695 | Recap player name | `hover:underline cursor-pointer` with no handler: looks like a link but does nothing | 8 | Open the player card, or style it as plain text | S | P2 |
| DR-19 | DraftRoom 634–749 | Recap | No next step after the draft; the 6-column table has no `min-w`/sticky column at 375 px; Round + Pick columns are redundant | One primary action, 11 | Primary "Set lineup" → `setCurrentTab('roster')`; columns Pick · Team · Player (chip+team) | M | P2 |
| DR-20 | DraftRoom 1167–1180 | Commissioner force-pick | Irreversible with no confirmation; large card for a rare action | 7, §Feedback | Overflow menu item "Auto-pick for {team}" → `ConfirmSheet` | S | P2 |
| DR-21 | DraftRoom 490, 600, 687, 892 | Fallback names | "Owner (abc123)" / "Player ID (x)" | UI words, CLAUDE.md | "Team {n}" / "Player {id}" | S | P3 |
| DR-22 | DraftRoom 139 gray, 76 indigo/violet, 11 big radii, `border-gray-150` (not a real class) | Tokens | Whole file off-token | 3, tokens | gray→slate; indigo/violet→Ultramarine tokens; radii `rounded-xl`/`2xl`; `border-[var(--border-subtle)]` | M | P2 |
| DR-23 | DraftRoom 45 tiny / 72 black (e.g. 583, 590, 676, 725, 776–811, 853–867, 984–1024, 1185, 1297–1364) | Labels, buttons | 8–10 px `font-black uppercase tracking-widest` | 1, 5 | `text-xs font-semibold` heads; `text-sm font-semibold` buttons; `font-black` only on the timer/countdown | M | P2 |
| DR-24 | DraftRoom 589–590 | `<label>` misuse | `label` used as a heading with no control | 9 | `<h2 className="text-xs font-semibold">` | S | P3 |
| DR-25 | DraftRoom 1186 | Pick log | `max-h-[140px]` inner scroll (a scroll trap on a phone) | 11 | Last 5 picks + "All picks" sheet | S | P3 |

## Copy to cut or rewrite

| file:line | Current | New (or delete) |
|---|---|---|
| Players 253 | 🔍 | delete |
| Players 255 | No Active League | Join or start a league (+ Get Started button) |
| Players 257 | Start scouting! Select an active league dashboard first to view the PWHL player database. | delete |
| Players 267 | Syncing scouts database... | delete (skeleton) |
| Players 514 | Scout stats, filter positions, and manage roster acquisitions. | delete |
| Players 522–523 | Acquisitions Locked / Player pool acquisitions will unlock once the draft completes. | Adds open after the draft (one line, lock icon) |
| Players 550 / 555 | Search Athlete / Type athlete name... | delete label (aria-label "Search players") / Search players |
| Players 565, 580, 596 | Availability / Role/Position / PWHL Team | delete (controls explain themselves; in the sheet: Availability, Team) |
| Players 571–574 | All Players / Free Agents & Waivers / Rostered (Other) / My Roster | All / Available / Taken / Mine |
| Players 586–590 | All Roles / Skaters Only / Forwards / Defense / Goalies | All · Skaters · F · D · G (chips) |
| Players 602 | All Teams | All teams |
| Players 614 | No athletes matching scouting criteria found. | No players found + "Clear filters" |
| Players 640 / 689 | Status / Action | delete headers (pill and button explain themselves) |
| Players 687 | FPTS | PTS |
| Players 730 | CAN'T CUT | Can't drop |
| Players 736 | VORP Rank #{n} | #{n} (in a Rank column) |
| Players 285 | Your Team | Mine |
| Players 826 | Acquire | Add |
| Players 863 | Waiver Claim Proposal / Free Agency Acquisition | Claim {name} / Add {name} |
| Players 870 | WAIVER CLAIM / ACQUIRE | delete |
| Players 879 | Roster Full (x/x): Mandatory drop selection required. | Roster full. Choose a player to drop. |
| Players 885–886 | Designated Drop Player / * REQUIRED | Drop |
| Players 895 | -- Select player to drop -- / No Player (Add Only) | Choose a player / No one |
| Players 901 | Drop: {name} (UNDROPPABLE) | {name} · Can't drop |
| Players 908 | Waiver claim will be processed daily at simulation rollover. | Processes when the waiver period ends. |
| Players 909 | Note: Dropped athletes will be placed on waivers for 48 hours. | Dropped players go on waivers for 48 h. (check the league setting) |
| Players 928 | Executing... / Submit Claim / Confirm Add | spinner / Claim {name} / Add {name} |
| Players 304 | Your roster is full (…). You must select a player to drop… | delete (disabled button covers it) |
| Players 319 | Waiver Claim Submitted! Claim for X will be processed upon waiver expiration. | Toast: Claim sent for {name} |
| Players 328 | Free Agency Acquisition Successful! Added X. | Toast: {name} added |
| Players 335 | Transaction rejected. | Couldn't add {name}. Try again. |
| DR 472 | Connecting to Arena Draft Feed... | delete (skeleton) |
| DR 563, 645 | ← Back to Matchups | ← Matchup (icon + aria-label) |
| DR 572 | Draft Lobby is Open! | Draft starts in |
| DR 574–575 | The snake draft will commence automatically once the scheduled start time is reached. | delete |
| DR 584 | Commencing In | delete (title says it) |
| DR 590 | Snake Draft Order | Draft order |
| DR 604 | 👑 LM / Member | Commissioner / delete |
| DR 627 | ⚡ Start Draft Instantly | Start now |
| DR 648 | Draft Summary & Recap | Draft results |
| DR 650 | Review the picks that structured this season's roster sheets. | delete |
| DR 659 / 665 | Round Grid / By Team | By round / By team |
| DR 679 / 680 | Fantasy Team / Drafted Player | Team / Player |
| DR 725 | Slot #{n} | #{n} |
| DR 762 | 🚨 YOU ARE ON THE CLOCK! / Draft Lobby Active | You're up / {Team} is picking |
| DR 765 | Round X \| Pick #Y Overall \| Team On Clock: Z | Rd X · Pick Y |
| DR 776 | Time Left | delete |
| DR 784 | Leave Lobby | delete (tab bar leaves) or "Leave" |
| DR 793 | Auto-Draft: ON / OFF | Auto-pick (switch) |
| DR 811 / 817 | Draft Queue / Roster Sheet | Order / Roster |
| DR 824 | Draft Pick Sequence | delete |
| DR 858 | Picked: {name} ({pos}) | chip + {name} |
| DR 867 | Clock / Waiting | On the clock / delete |
| DR 882–883 | Roster Command Sheet / Review positional slots during the draft. | delete / delete |
| DR 954 | Open Position | Empty |
| DR 977 | Available Player Universe | delete (or "Players") |
| DR 986 / 992 | 📊 Projections / 📋 Last Season | Projected / Last season |
| DR 999 | Search player name... | Search players |
| DR 1007 | ALL | All |
| DR 1047 | FPTS | PTS |
| DR 1048 | Action | delete |
| DR 1054 | No available players match query. | No players found |
| DR 1153 | Limit / Ineligible | {pos} full / Need {pos} |
| DR 1170–1171 | LM Commissioner Tools / Force-pick for current manager on the clock or automatically trigger picks to test sandbox flow. | Commissioner / delete |
| DR 1178 | Force Auto-Pick for turn | Auto-pick for {team} |
| DR 1185 | Live Selection Log | Picks |
| DR 1188 | No selections made yet. | No picks yet |
| DR 1194–1196 | Round X, Pick Y … selected … | {Y}. {Team} · {name} |
| DR 1313 | 📊 Projected Stats / 📋 Last Season Stats | Projected / Last season |
| DR 1360 | Already Drafted | Drafted |
| DR 1364 | Position Limit Reached ({pos}) | {pos} full |
| DR 1368 | Starter Required (F: x, D: y, G: z) | Need {pos} first |
| DR 1383 | ⏳ Submitting... / ⚡ Draft {name} / Not Your Turn | spinner / Draft {name} / Not your pick |
| DR 413 | It is not your turn to pick! | delete |
| DR 433 | Draft Pick Failed: Roster limit exceeded… | delete (button disabled) |
| DR 443 / 462 | Draft Pick Failed: {err} / Force Pick Failed: {err} | Toast: Pick failed. Try again. |
| DR 459 | Forced pick of X for team. | Toast: Auto-picked {name} for {team} |

## Shared components this area needs

- **`PlayerRow`** (compact/default/card): Players list on mobile, Draft room best available, draft roster, the drop picker in the Add sheet. It needs an action slot (Add/Claim/Trade/Draft) that is separate from the row's tap target.
- **`PositionChip`** (F/D/G approved colours): replaces 3 different chip implementations here.
- **`PwhlTeamLabel`**: already exists; use it in DraftRoom too (1079, 704 render raw codes and logos).
- **`SegmentedControl`**: Projections/Last season, position All/F/D/G, Order/Roster/Picks, By round/By team.
- **`SearchField`**: 16 px, `type="search"`, aria-label, clear button.
- **`FilterSheet`**: Availability + PWHL team on Players.
- **`StatTable`**: sticky player column, sortable `<button>` heads with `aria-sort`, `tabular-nums`, a column set chosen by skater or goalie.
- **`Sheet` / `ConfirmSheet`**: the Add/Claim flow, commissioner force-pick, the player card on mobile.
- **`Toast`**: replaces all 9 alerts in scope; also used for the "Auto-picked for you" notice.
- **`Skeleton`**, **`ErrorState`** (with Retry), **`EmptyState`** (title + one action).
- **`PlayerCardModal`**: DraftRoom must reuse it (it needs a `primaryAction` prop) instead of its own 180-line copy.
- Unique to the draft room: **`OnTheClockBanner`** (Ink/Volt, timer, auto-pick warning, sticky Draft bar), **`DraftCountdown`** (d/h/m formatting), **`RosterNeeds`** (`F 4/6 · D 2/4 · G 0/2`), **`DraftOrderList`** (with "Your pick in N"), **`PickConfirmation`**, and later **`DraftQueue`**, which needs a PRD and server support because auto-pick logic is mirrored server-side.

Three items are logic bugs, not styling. Send them to qa-lead or tech-lead: PL-01 (Last Season shows all zeros), PL-02 (the screen unmounts during a transaction) and PL-03 (adds can stay locked after a draft with no `draftDate`). DR-06 (a load failure gives an endless loading screen) is the same kind.