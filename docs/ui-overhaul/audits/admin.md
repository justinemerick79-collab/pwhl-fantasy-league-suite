# UI audit — Admin console and Data Hub (AdminPanel.jsx, DataHub.jsx)

Read-only code audit against the `pwhl-ui-design` skill, 2026-12-01, commit `17e7136`. Line numbers are as of that commit. Not checked in a browser unless stated. Plan and priorities: [../README.md](../README.md).

# Admin Console audit: AdminPanel.jsx and DataHub.jsx

I read every line of both files, the skill and its 4 references, the gating in `src/App.jsx`, the matching classes in `src/index.css`, and the `users` / `app_settings` / `admin_settings` rules in `firestore.rules`. I edited nothing.

## Can a manager reach these screens?

**No.**
- `AdminPanel` renders only when `isAdminView` is true (`App.jsx:642`).
- `isAdminView` turns on in two places only:
  - the account-menu button, shown only when `isAdmin` (`App.jsx:528-535`);
  - the `/admin-console` URL, and only if `isAdmin` (`App.jsx:221-226`). Otherwise it sends the user away.
- `DataHub` is imported only by `AdminPanel` (`AdminPanel.jsx:5`, used at `:561`).
- The rules also protect the data. Only an admin may read the `users` list or change a role, and only an admin may write `app_settings` or `admin_settings`.

Two small edge cases, neither a leak:
- Nothing sets `isAdminView` back to false if `isAdmin` becomes false during a session. A demoted admin would keep the console on screen, but every read and write would fail under the rules.
- A cold load of `/admin-console` can run before `isAdmin` resolves. It then redirects the admin away. That is an admin inconvenience only.

**Result: no P1 for reachability.**

## Inventory

| Section | file:line | What it does | Primary action | Admin only |
|---|---|---|---|---|
| Loading state | AdminPanel 255-261 | Plain text "Loading Admin Panel..." | none | yes |
| Header + error banner | AdminPanel 266-275 | Title, explainer line, load error | none | yes |
| Main tabs | AdminPanel 278-291 | System Controls / PWHL Data Hub | switch tab | yes |
| Data Pipeline card | AdminPanel 299-343 | Season select, server sync, log | Run Sync | yes |
| Active Season card | AdminPanel 346-377 | Sets `app_settings/active_season` for the whole app | Apply Season | yes |
| Simulation Mode card | AdminPanel 380-411 | Creates an 8-team sandbox league, then reloads the page | Start Sandbox League | yes |
| Time Machine card | AdminPanel 414-455 | Shows the real and simulated date; sets the **global** simulated clock | Jump | yes |
| Pre-Season Projections card | AdminPanel 458-500 | Season select, generate projections, sync outside stats, log | Generate Projections | yes |
| User Access table | AdminPanel 505-555 | Lists users and roles; promote or demote | Promote/Demote | yes |
| Box score detail | DataHub 8-219 | Skater and goalie box score inside an expanded game row | none | yes |
| Data Hub header | DataHub 814-835 | Title, explainer line, season select | change season | yes |
| Data Hub tabs | DataHub 838-857 | 6 tabs with emoji and counts | switch tab | yes |
| Players tab | DataHub 866-913 (tables 651-800) | Filters plus skater (17 columns) and goalie (11 columns) tables | filter | yes |
| Teams tab | DataHub 916-956 | Logo, city, name, division, doc id | none | yes |
| Schedule tab | DataHub 959-1017 | Game list; tap a row to expand the box score | expand row | yes |
| Top Scorers tab | DataHub 1020-1077 | Feed scoring leaders | filter | yes |
| Projections tab | DataHub 1080-1154 | Projected points and VORP | filter | yes |
| Seasons tab | DataHub 1157-1194 | Season ids, dates, week count | none | yes |
| Error state | DataHub 802-809 | Replaces the whole hub with an error card | none | yes |

## Findings

| ID | file:line | Element | Problem | Rule | Fix (1 line) | Size | Priority |
|---|---|---|---|---|---|---|---|
| AD-01 | AdminPanel 70,72,143,155,174,182,191,201,203,226,242,248 | 12 `alert()` | Browser dialogs. No `confirm()` in either file. | 7 | Success → Toast. Failure → the card's inline log. "Select a date" → disabled button. | M | P2 |
| AD-02 | AdminPanel 189-208, 446-453 | Time Machine "Jump" | One tap sets the **global** clock, with no confirm. Every league without its own simulation falls back to this clock (CLAUDE.md priority 2). | fantasy-patterns → Feedback | Add a ConfirmSheet: "Set clock for all leagues to Dec 6?" | S | P2 |
| AD-03 | AdminPanel 59-77, 368-374 | Apply Season | Changes the active season for the whole app, with no confirm | Feedback | ConfirmSheet naming the season | S | P2 |
| AD-04 | AdminPanel 135-145, 533-539 | Promote/Demote | A role change with no confirm; padding is 6px 14px, so the target is about 30 px tall | 2, Feedback | ConfirmSheet "Make x@y an admin?"; remove the inline padding | S | P2 |
| AD-05 | AdminPanel: 57 inline styles at 257, 272, 278, 299-305, 308-311, 329-340, 346-356, 357-360, 380-389, 395-399, 407, 414-428, 438-448, 458-467, 472, 496, 505-509, 525, 536, 548 | Card shells | The same card header (h3 + p + emoji) is repeated 5 times in inline styles | 4 | Extract `AdminCard` (title, action row, log slot) using Tailwind and the tokens | M | P3 |
| AD-06 | AdminPanel 272, 407, 496 | Status boxes | Hard-coded `rgba(...)`. Line 496 uses `rgba(74,85,104)`, the old slate accent, not Ultramarine. | 4, tokens | Shared `InlineAlert` with red/emerald/slate status classes | S | P3 |
| AD-07 | AdminPanel 283, 289, 305, 352, 386, 403, 420 | Emoji icons | Emoji instead of lucide icons. They look different on each platform and screen readers announce them. | tokens, 9 | Use lucide icons or remove them | S | P3 |
| AD-08 | AdminPanel 393-399 | Sandbox button | `--accent-action` (emerald, which means success/live) used as a button fill | status colours | Use plain `btn-primary` | S | P3 |
| AD-09 | AdminPanel 485-492 | Projections action row | 3 controls in one row; the help text is only in a hover `title` | 8 | Stack the controls; put "Sync outside stats" first as step 1, with the order shown by layout | S | P3 |
| AD-10 | AdminPanel 532 | Super-admin check | Owner email hard-coded in JSX | maintainability | Read the flag from `AuthContext` | S | P3 |
| AD-11 | index.css `.admin-grid` (used at AdminPanel 296) | Grid | `minmax(340px,1fr)` inside 24 px side padding leaves 327 px at a 375 px width, so the page scrolls sideways | 11 | `minmax(min(340px,100%),1fr)` | S | P3 |
| AD-12 | AdminPanel 525-529 | Role badge | `.toUpperCase()` on the role; the email cell has no truncation | 12 | Show "Admin" / "Manager"; add `truncate` | S | P3 |
| DH-01 | DataHub 878, 1033, 1093 vs 578, 589, 598 | Team filter | **Likely broken.** Options use `t.id`, the doc id `<season>_<team>`. Rows compare against the bare `current_team_id` / `team_id` / `teamId`. Choosing a team probably empties every table. Not tested live. | function | Use `t.team_id` as the option value | S | P2 |
| DH-02 | DataHub 1179 | Seasons "Calendar Weeks" | Reads `calendarWeeks`, which nothing writes (the field is `weeks`), so it always shows "Auto-Generated" | function | Read `s.weeks?.length` | S | P2 |
| DH-03 | DataHub 802-809 | Error state | Replaces the whole hub, including the season select, so the admin cannot switch season to recover | Feedback | Inline error card under the header, with Retry | S | P2 |
| DH-04 | DataHub 974-976 | Schedule rows | A `<tr onClick>` cannot be reached by keyboard and has no expanded state | 9 | Put a `<button aria-expanded>` in the first cell | S | P3 |
| DH-05 | DataHub 980-981 | Game status badge | Live = amber and Final = green. Tokens say Live = emerald and Final = slate. "Final (unofficial)" is missing. | status colours | Reuse `LiveBadge` | S | P3 |
| DH-06 | DataHub 153, 703, 778, 1127 | Position badges | Four different colour schemes for F/D/G (feed text, primary, warning, neutral) | position colours | Shared `PositionChip` | S | P3 |
| DH-07 | DataHub 707, 780, 1062, 1131, 1134 | Points/wins cells | Emerald (success) used as emphasis; `fontWeight 800`; hex fallback `#10B981` for an undefined `--accent-success` | 4, 5, status | Points in `font-semibold tabular-nums` with the text colour; VORP in signed green/red | S | P3 |
| DH-08 | DataHub: 80 inline styles; tables at 120-216, 685-701 and 760-776 (duplicated), 868/1022/1082 (3 identical filter bars), 894/905, 933-943, 976-1010, 1039/1105 | Layout | The avatar, team cell and filter bar are copy-pasted 2-3 times in inline styles | 4 | Extract `PlayerCell`, `TeamCell` (reuse `PwhlTeamLabel` + logo), `FilterBar` | M | P3 |
| DH-09 | DataHub 125-210, 651-800, 1039-1152 | Wide tables | No `overflow-x-auto` (`.data-table-wrapper` uses `overflow:hidden`), no sticky player column, no `tabular-nums` | 11, numbers | Add scroll plus `sticky left-0 bg-white` on the name column | S | P3 |
| DH-10 | DataHub 824, 879, 883, 1033, 1093, 1097 | Selects | Fixed pixel widths (220/180/160/200 px); placeholder-only search; text 14.4 px, which makes iOS zoom | 9, forms | `w-full sm:w-48`, an `aria-label` on each, `text-base` | S | P3 |
| DH-11 | DataHub 840-856 | Tab labels | Emoji plus counts; the long labels go past 375 px | 12 | Short words, no emoji: Players · Teams · Schedule · Leaders · Projections · Seasons | S | P3 |
| DH-12 | DataHub 1137-1139, 1183-1187 | Status columns | "Computed" is on every row, so it says nothing. "Active View / Archived" only repeats the select and suggests a season is archived. | minimal copy | Delete the projection Status column; show "Viewing" or nothing | S | P3 |
| DH-13 | DataHub 291 | Default season | Hard-coded `'2025-26'` default; ignores `app_settings/active_season` | function | Default to `activeSeasonId` from TimeTravel | S | P3 |
| DH-14 | DataHub 1132, 1135 | Number format | `toFixed(2)` for points | numbers | 1 decimal (2 is acceptable in admin, but be consistent) | S | P3 |

## Copy to cut or rewrite

| file:line | Current | New (or delete) |
|---|---|---|
| AdminPanel 258 | Loading Admin Panel... | Loading… |
| AdminPanel 268 | Manage application settings, run data pipelines, warp simulation time… | delete |
| AdminPanel 124 | Failed to load Admin Panel: Firestore connection timed out. Please perform a hard refresh (Cmd+Shift+R or Ctrl+F5). | Connection timed out. Hard-refresh the page. |
| AdminPanel 126 | Failed to fetch data. Ensure you have admin privileges. Error: … | Could not load users. Check admin access. |
| AdminPanel 283 / 289 | ⚙️ System Controls / 📊 PWHL Data Hub | Controls / Data |
| AdminPanel 303 | Sync PWHL Seasons, Teams, Rosters, and Stats into Firebase. | delete |
| AdminPanel 341 | No sync log recorded for this session. | No runs yet |
| AdminPanel 325 | Run Sync | Sync |
| AdminPanel 350 | Define the active season for the entire fantasy application. | Used by all leagues. |
| AdminPanel 356 | Target Season | Season |
| AdminPanel 373 | Apply Season | Apply |
| AdminPanel 384 | Provision a isolated 8-team sandbox league environment. | delete (also has a grammar error) |
| AdminPanel 389-391 | Provisions 7 bot managers, pre-calculates 28 H2H weekly matchups… | delete |
| AdminPanel 403 | Start Sandbox League ⚡ | Start sandbox |
| AdminPanel 418 | Warp the system's simulated clock date. | Global clock (legacy). |
| AdminPanel 425 / 429 | Real Today: / Simulated Date: | Today / Simulated |
| AdminPanel 452 | Warping... | Saving… |
| AdminPanel 462 | Compute VORP rankings and fantasy point projections. | delete |
| AdminPanel 483 | Generate Projections | Generate |
| AdminPanel 491 | Sync outside stats | Sync outside stats (keep; put it first) |
| AdminPanel 508-509 | User Access Management / Manage roles and administrator permissions. | Users / delete |
| AdminPanel 511 | {n} Users Registered | {n} users |
| AdminPanel 517-519 | User Email / Current Role / Actions | Email / Role / (empty) |
| AdminPanel 538 | Demote to User / Promote to Admin | Remove admin / Make admin |
| AdminPanel 549 | No registered users found. | No users |
| AdminPanel 155, 174, 201, 242 (alerts) | "…Successfully!" multi-line dialogs | Toast: "Sync done" / "Sandbox ready" / "Clock set to Dec 6" / "Projections saved" |
| DataHub 14-15 | Game Has Not Started / Player stats will appear here live once the game begins. | Not started / delete |
| DataHub 270, 298, 494 | Failed to fetch …: + err.message | Could not load data. Retry. (keep the raw error in the console) |
| DataHub 805 | Error Loading Data Hub | Could not load data |
| DataHub 816-817 | PWHL Data Hub / Official stats, game logs, and fantasy projections for the PWHL. | delete both (the tab already names it) |
| DataHub 821 | Season: | delete (use `aria-label`) |
| DataHub 861 | Loading PWHL Data Hub... | Loading… |
| DataHub 874 / 1028 / 1088 | Search player name... / Search player... / Search projected player... | Search players |
| DataHub 724 / 793 | No skaters match your current filters. / No goalies… | No matches |
| DataHub 949 | No teams found for this season. Run Sync from Admin Controls. | No teams. Run Sync. |
| DataHub 996 | Loading Box Score Details... | Loading… |
| DataHub 1008-1010 | 📅 / No Game Schedule Found / The official game schedule… has not been published… | No schedule yet |
| DataHub 1069 | No stats record found. | No stats |
| DataHub 1146 | No projections generated yet for Season {id}. Run "Generate Projections" in Admin Controls! | No projections. Run Generate. |
| DataHub 1113-1114 | Projected FPTS / VORP Score | Proj PTS / VORP |
| DataHub 1179 | Auto-Generated | — (after the DH-02 fix) |

## Shared components needed

All of these are on the manager-screen roadmap already, so admin work should wait for them rather than create its own copies.

1. **Toast**: replaces the success alerts.
2. **ConfirmSheet**: for clock, season and role changes.
3. **InlineAlert** (error/success/info, plus a `pre` log variant): replaces 5 hand-rolled status boxes.
4. **PositionChip**: used in 4 places in DataHub.
5. **LiveBadge**: reuse it for game status.
6. **PwhlTeamLabel** with logo, as a `TeamCell`.
7. **PlayerCell**: avatar or initial plus name, truncating.
8. **FilterBar**: search, team and position, labelled.
9. **StatTable** wrapper: inner scroll, sticky first column, `tabular-nums`.
10. **AdminCard**: title plus one-line hint, action row, log slot. Admin only, built from tokens.

## Recommendation

Do not fully refactor now. These screens are admin-only and the audit already puts them last. Do it in two steps.

**Step 1, now (small):**
- Fix the two data bugs: DH-01, the team filter, which is probably broken; and DH-02, the week count that is always wrong.
- Add confirms for the three app-wide actions (AD-02/03/04). The global clock change has the biggest effect.
- Replace the 12 `alert()` calls once Toast and ConfirmSheet exist.
- Swap the hard-coded `rgba`/hex colours and the emerald misuse for tokens.
- Remove the emoji and cut the copy above.

**Step 2, later:** convert the 137 inline styles by extracting `AdminCard`, `PlayerCell`, `TeamCell`, `FilterBar` and `StatTable`. About half of DataHub's 80 inline styles are three copy-pasted blocks, so extraction removes them, not line-by-line edits. Do it after the manager screens have built the shared pieces, so the admin console uses them rather than creating a second set.

Nothing in these files currently leaks into manager screens. The 10 px uppercase / `font-black` look the skill warns about is not used here; the problem is inline styles and copy volume.

Files: `/Users/justinemerick/Projects/src/components/AdminPanel.jsx`, `/Users/justinemerick/Projects/src/components/DataHub.jsx`, `/Users/justinemerick/Projects/src/App.jsx` (lines 205-241, 528-535, 642), `/Users/justinemerick/Projects/src/index.css` (`.admin-grid`, `.data-table-wrapper`).