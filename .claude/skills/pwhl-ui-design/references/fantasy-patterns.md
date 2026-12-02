# Fantasy patterns

One way to show each thing. Reuse the component when it exists; build it once when it does not, then add it here.

## UI words

| Use | Do not use |
|---|---|
| Manager | Owner, user, GM |
| Player | Athlete, skater (except in goalie/skater stat context) |
| League · Commissioner | Group · Admin, LM (except the "LM Toolset" screen name) |
| Points (PTS) | Score, FP, fantasy points (in labels) |
| Lineup · Starters · Bench | Active roster, reserve |
| Add · Drop · Claim · Trade | Pick up, release, waiver request |
| Free agent | FA (in sentences). "FA" is fine on a chip |
| Final (unofficial) · Final | Preliminary, confirmed |

## Player row — the most used element in the app

Used in Roster, Players, Draft room, Matchup, trade and waiver lists. One shape, three densities.

```
[F] Sarah Fillier        NY  ·  vs BOS 7 PM        12.5
    pos  name (semibold)  team  next game / status   points (right, tabular)
```

- Left: position chip (`F` / `D` / `G`). Then name, `text-sm font-semibold`, truncates with ellipsis — never wraps
  to 3 lines.
- Second line or inline: PWHL team via `PwhlTeamLabel` (dashed **FA** chip when she has no PWHL team) and game status.
- Right: the value that matters on this screen (points today, projected points, ADP in the draft) —
  `tabular-nums font-semibold`.
- Tap the row → `PlayerCardModal`. Tap the action button (Add / Drop / Draft / Move) → that action. The two
  targets must not overlap, and the action button is ≥ 44 px.
- Injury or status (when the data has it): a small `red`/`amber` badge after the name (`IR`, `DTD`), with the word, not only a colour.
- **PWHL "FA" vs fantasy "Free agent":** the PWHL team FA is the dashed grey chip (`PwhlTeamLabel`). The league
  availability is a filled pill. Keep them visibly different (CLAUDE.md → Season player universe).
- A rostered player with no doc in the season list still shows (name from any season, else "Player {id}").
  Never drop the row.

Densities: **compact** (tables on desktop, 40 px rows), **default** (lists, 56 px rows), **card** (draft room
"best available" on mobile).

## Live game state

One component: `LiveBadge`. Four states, one meaning each, all with words:

| State | Look | Words |
|---|---|---|
| Pre-game | none, or game time in the row | `7:00 PM` |
| Live | emerald pill + pulsing dot | `LIVE · updated 8:42 PM` |
| Final, not confirmed | amber pill | `Final (unofficial)` |
| Official | slate pill | `Final` |

- Points shown during play are provisional. Do not celebrate a win until the week is settled.
- A stat correction shows in `StatCorrectionsFeed` with the point change (`+1.0` / `−2.0`) and the game.
- Live data reloads from `useLiveDay(date).version`. Show a quiet "Updating" indicator derived from a stamp, never
  a full-screen spinner (CLAUDE.md → Mirroring Firestore data into state).

## Matchup (the home screen in-season)

First thing seen: **the score.** My team left, opponent right, two big numbers, who leads.

1. Scoreboard: team names, records (`5-2-1`), points `text-4xl font-black tabular-nums`, the leader's number in
   the brand colour; projected final below in `text-xs`.
2. Day picker for the week (horizontal, today selected, scrolls inside itself).
3. Side-by-side lineups by slot: F, F, F, D, D, G… each row a compact player row with today's points.
4. "PWHL games today" panel with status, score, period, clock (`useLiveGames`).

Mobile: scoreboard stays at the top (sticky, compact once scrolled). Lineups become two narrow columns or a
my-team / their-team toggle — never a sideways-scrolling page.

## Roster and lineup

- Slots grouped Starters (by position) then Bench. Each slot shows the slot position even when empty ("Empty F slot — Add a player").
- **Moving a player:** tap the player → tap the slot (or a "Move" sheet listing valid slots). Drag can stay as an
  extra on desktop. HTML drag-and-drop does not work on iPhone.
- **Locked players** (game started): lock icon **plus** text in the sheet: "Locked — her game started at 7:00 PM".
  Locked rows stay readable, not greyed to unreadable.
- Changes save per day (`daily_lineups/{date}`, Pacific). Show the day being edited at the top. Past days are read-only and look it.

## Draft room — the first big peak

- **On the clock** banner: who picks, pick number, round, timer. When it is **you**, make it unmistakable
  (brand colour, larger, a short vibration on native) and put the Draft button in the thumb zone.
- Best available list: player rows ranked by draft value, position filter as a segmented control (All / F / D / G).
- My roster needs: show counts against minimums (`F 4/6 · D 2/4 · G 0/2`) so a new manager sees what to draft.
- After **your** pick: a short confirmation moment (player card scales in, "You drafted Sarah Fillier"), then back
  to the board. Keep it under one second; the draft must not wait for an animation.
- Auto-pick happens when the timer runs out — say so before it happens, and say "Auto-picked for you" after.

## Standings and playoffs

- Table: rank, team, `W-L-T`, PTS, sorted as the server seeds (win %, then points). My team row highlighted.
- Playoff line drawn under the last playoff seed. Clinched / eliminated as a word badge.
- `PlayoffBracket` on the Standings tab. Champion: the last peak of the season — trophy, team name, final score.

## Transactions — add, drop, waivers, trades

- Every one of these is processed **on the server**. The UI submits and then shows the real state:
  "Claim submitted — processes when the waiver period ends" / "Trade sent — waiting for Alex".
  Give the real time when the data has it; never invent one.
- Destructive actions (drop, reject trade, cancel claim) use the confirm sheet, with the player name in the button:
  "Drop Sarah Fillier".
- Trade screen: two columns "You give" / "You get", point totals at the bottom, one primary "Send trade" button.

## League lifecycle screens (empty states)

The stage comes from `src/services/leagueStage.js#getLeagueStage` — never a new local check. Pre-draft, the first tab
reads **Draft** (Draft home); after the draft it reads **Matchup**. See CLAUDE.md → League stages drive the screens.

Each stage needs one clear message and one action. These screens are many managers' first view.

| Stage | Title | Primary action |
|---|---|---|
| No league | "Join or start a league" | Get Started (join by code / create) |
| Waiting for teams | "Waiting for league to fill — 3 of 4 teams" | Share invite code (copy + native share sheet) |
| Draft not scheduled | "Set your draft time" (commissioner) / "The commissioner will set the draft" (others) | Schedule draft / none |
| Draft scheduled | Countdown | Go to draft room (when open) |
| Season between weeks | Next matchup + when it starts | View roster |

Invite codes are 6 digits. Show them as `123 456` in large `tabular-nums`; copy the bare digits.

## Feedback: replace `alert()` and `confirm()`

| Need | Pattern |
|---|---|
| Action worked | Toast at the top (below the safe area; never covers a sheet or bottom bar), 3 s, with Undo when possible |
| Field is wrong | Inline message under the field, red, with how to fix it |
| Action failed | Inline error card in place of the content, with Retry. Say what failed in plain words, not the Firebase code |
| Are you sure? | Bottom sheet on mobile / small modal on desktop. Title = the action, body = what changes, buttons = "Drop Sarah Fillier" + "Cancel" |
| Long job | Button shows a spinner and stays disabled; the rest of the screen works |

Use the kit (built 2026-12-01, #74): `useToast()` / `useConfirm()` from `src/contexts/FeedbackContext.jsx`;
`Sheet`, `ConfirmSheet` (`src/components/ui/Sheet.jsx`); `Button`, `IconButton`; `ErrorState`, `EmptyState`,
`InlineError`, `Skeleton`, `SkeletonRows`, `UpdatingIndicator` (`src/components/ui/States.jsx`). Show server errors
through `userErrorMessage(err, fallback)` (`src/services/userErrors.js`): known reasons get short text, never ids.

## Admin and simulation UI

The simulation bar (`+1 Day`, `Skip to Week End`, `Sync Stats`) and the Admin Console are for the admin only.
They may stay dense and desktop-first. Do not let their look (10 px uppercase, `font-black`) spread into manager screens.
