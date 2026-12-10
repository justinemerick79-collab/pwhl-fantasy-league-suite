# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

**Jailbreak Fantasy Hockey** — fantasy hockey for the PWHL. A React + Vite SPA on Firebase (Firestore, Auth,
Cloud Functions, Hosting). Firebase project: `pwhl-fantasy-mobile-26`. Live at https://pwhl-fantasy-mobile-26.web.app.

**Naming (CEO, 2026-12-01).** The app was renamed from "PWHL Fantasy" to **Jailbreak Fantasy Hockey** (short:
**Jailbreak**). Use that name for the product everywhere. "PWHL" now means only the real league — its players,
teams, games and data feed — so do not rename `pwhl_*` collections, `pwhlService`, `PwhlTeamLabel` or similar.
Infrastructure names keep the old name and cannot simply change: the Firebase project id, the Hosting URL, the
GitHub repository `pwhl-fantasy-league-suite`, the IndexedDB names in `src/main.jsx`, and the Drive root folder.
Logo and icons live in `public/brand/` (plus `public/apple-touch-icon.png`); the source art is the CEO's upload.

## AI team

The business runs with a team of Claude Code agents (`.claude/agents/`) and procedures (`.claude/skills/`:
`/ceo-brief`, `/write-prd`, `/score-backlog`, `/triage-bugs`, `/triage-support`, `/scale-review`). The `customer-support` agent
triages the support inbox and suggestions and drafts replies (it never sends them). Their shared limits, launch
gates, evidence levels and priority method are in `.claude/team/TEAM_RULES.md`; read it before acting as one
of them. Business documents live in Google Drive (`.claude/team/DRIVE_MAP.md`); work items live in GitHub
Issues. Write for the CEO with `.claude/team/WRITING_STANDARD.md` (ASD-STE100 based).

## Commands

```bash
npm run dev        # Vite dev server — REQUIRED for any live PWHL API work (see API proxy below)
npm run build      # Vite build to dist/
npm run lint       # eslint (6 findings, all accepted — see Linting below)

node check-pwhl-feed.js   # upstream PWHL feed health check — read-only, no emulator needed
```

Deploys (Firebase CLI is authenticated; `pwhl-fantasy-mobile-26` is the active project, set via local
CLI state because `.firebaserc` has an empty `projects` map):

```bash
npm run build && firebase deploy --only hosting   # hosting serves dist/, so ALWAYS build first
firebase deploy --only functions
firebase deploy --only firestore:rules
```

### Integration tests

There is no test runner and no `npm test`. The root `test-*.js` and `verify-test-league.js` files are
standalone end-to-end scripts that drive the **Firebase emulator**. Run one at a time:

```bash
firebase emulators:start --only functions,firestore,auth   # separate terminal
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npx tsx test-bot-draft.js
```

**The Firestore and Auth emulators need a Java runtime.** macOS ships only a `/usr/bin/java` stub, so
without a real JDK every one of these tests fails at startup with "Unable to locate a Java Runtime". There
is no Homebrew or usable `sudo` on this machine, so Temurin 21 is installed user-locally at
`~/.local/java/jdk-21.0.13+9` with `java` symlinked into `~/.npm-global/bin` (already on PATH). The
Functions emulator alone does not need Java, and is still useful on its own: it reports which trigger type
each function registers as.

**Pass the emulator host env vars explicitly.** The scripts seed fixtures with the Admin SDK, which talks to
**production** when `FIRESTORE_EMULATOR_HOST` is unset. `test-bot-draft.js` refuses to run without it;
the other scripts do not yet have that guard.

#### Fixture setup goes through the Admin SDK, not the client SDK

`firestore.rules` is strict on purpose: a user may only create their *own* `users/{uid}` document and only
with `role: 'user'`, and only an existing admin may update one. Test fixtures need the opposite — writing
another user's document (the bot) and granting `role: 'admin'` — so client-SDK seeding gets
`PERMISSION_DENIED` at the first write.

**Do not relax `firestore.rules` to make a test pass.** Permitting that seeding would let any user
self-promote to admin and write other users' documents. Seed with the Admin SDK instead, which bypasses
rules by design; rules are exercised by the app, not by fixture setup. `test-bot-draft.js` shows the shape:
client SDK for authentication (to obtain a real uid), Admin SDK for all Firestore setup, assertions and
teardown, behind a small shim so the call sites still read like the modular client API.

All five scripts now seed this way via `test-support.js`, and all five **refuse to run** unless both
`FIRESTORE_EMULATOR_HOST` and `FIREBASE_AUTH_EMULATOR_HOST` are set. That guard matters:
`test-daily-lineups.js` previously connected no emulator at all, so running it created a real Auth user and
wrote and deleted documents in **production**. It now also wires `src/firebase.js`'s client instances to the
emulator, since `leagueService` writes through those and the web SDK ignores the env var.

Current state when run against the emulator with the repo's own rules:

| Script | Result |
|---|---|
| `test-time-machine.js` | **passes** |
| `verify-test-league.js` | **passes** (all 4 assertions) |
| `test-daily-lineups.js` | **passes** |
| `test-matchup-resolution.js` | **passes** |
| `test-bot-draft.js` | **passes** |
| `test-draft-roster-needs.js` | **passes** |
| `test-admin-callables.js` | **passes** |
| `test-league-schedule.js` | **passes** |
| `test-season-weeks.js` | **passes** (reads the live feed; writes only to the emulator, then removes what it wrote) |
| `test-server-transactions.js` | **passes** |
| `test-playoffs.js` | **passes** |
| `test-live-scoring.js` | **passes** (replays `test-fixtures/gamesummary-358-final.json` through a stubbed fetch) |
| `test-data-sync.js` | **passes** (calls `runDataSync` as an admin for season 10; live feed in, emulator out) |
| `test-player-universe.js` | **passes** (stubbed feed) |
| `test-season-pool.js` | **passes** (one fallback rule client + server; bot drafts only the league's season; picks store real position) |
| `test-beta-rehearsal.js` | **passes** — one private league start to finish through the real code (see below) |
| `test-draft-rankings.js` | **passes** |
| `test-external-sources.js` | **passes** (saved pages in `test-fixtures/external/`; no network) |
| `test-projections.js` | **passes** |
| `test-league-rules.js` | **passes** (league read/write rules as real users; create/join/delete callables; old letter codes) |
| `test-league-manager.js` | **passes** (team slots, removing a team, playoff size, rule limits, bracket preview parity) |
| `test-live-scores.js` | **passes** — `--only firestore,auth` is enough (calls the module directly) |
| `test-home-cards.js` | **passes** — pure logic, no emulator: `npx tsx test-home-cards.js` |
| `test-team-logos.js` | **passes** — needs the Storage emulator too: `--only functions,firestore,auth,storage`; SafeSearch stubbed, no network |
| `test-news.js` | **passes** — saved feeds in `test-fixtures/news/`, no network (small pictures through a stand-in); `--only firestore,auth` |
| `test-public-home.js` | **passes** — what signed-out visitors may read (rules, REST, no token); `--only firestore,auth` |
| `test-pwhl-schedule.js` | **passes** — pure logic, no emulator: `npx tsx test-pwhl-schedule.js` |
| `test-league-value.js` | **passes** — pure logic, no emulator: `npx tsx test-league-value.js` |
| `test-name-safety.js` | **passes** — name filter, renames, create/join names, owner names, name reports, rescan, hidden teams, trade-offer limit; `--only firestore,auth` |
| `test-draft-queue.js` | **passes** — queue-aware auto-pick (server/browser parity, callables, trigger); `--only functions,firestore,auth` |
| `test-customer-support.js` | **passes** — support requests, support tier, suggestions (duplicates, votes, merge, remove), matcher parity; `--only functions,firestore,auth` |
| `test-player-season-stats.js` | **passes** — server season records = the old browser totals and last-5 games (3 games from the 358 fixture), cutoff, dirty mark + rebuild, rules; `--only firestore,auth`, no network |
| `test-home-snapshot.js` | **passes** — pure logic, no emulator: `npx tsx test-home-snapshot.js` (Home kept on the device) |
| `test-matchup-periods.js` | **passes** — pure logic, no emulator: `npx tsx test-matchup-periods.js` (week builder on 3 real seasons, schedule plan, screen helpers) |
| `test-schedule-periods.js` | **passes** — a two-week Week 1 through the real settlement job, live score, rebuild and freeze; `--only functions,firestore,auth` |
| `test-pwhl-team-logos.js` | **passes** — small PWHL logo copies (stubbed fetch, no network); `--only firestore,auth,storage` |
| `test-client-errors.js` | **passes** — app error reports: pure, `npx tsx test-client-errors.js`; under `emulators:exec --only functions` it also posts one real report |
| `test-game-tray.js` | **passes** — pure, `npx tsx test-game-tray.js`: browser box-score points = server (358 fixture), scoring stat line, live tag, game tray team lists |

All thirty-eight pass. Tests that run the real sync must wait for the background `onGameSummaryWritten` writes to
stop before cleanup (see `test-season-weeks.js`), or leftover players leak into later tests (`test-bot-draft.js`). `test-admin-callables.js` also needs the Functions emulator on port 5001, so start all three
emulators — or run any of these via `firebase emulators:exec --only functions,firestore,auth "npx tsx <script>"`,
which starts the emulators, sets both env vars, runs the script and shuts down.

Admin-only callables check the caller with `requireAdmin(request, action)` at the top of `functions/index.js`.
Call it first, **outside** any `try` whose `catch` rewraps errors (as `generateSeasonProjections`' does), or the
caller sees `internal` instead of `permission-denied`. Any new admin callable belongs in that test's `ADMIN_ONLY` list.

### Seeing a screen signed in: emulator dev mode

The dev server normally talks to **production**, so signed-in screens could not be checked locally. Instead:

```bash
firebase emulators:start --only functions,firestore,auth,storage  # terminal 1 (storage: team logos)
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npx tsx scripts/seedDevLeague.js draft
npm run dev   # then open http://localhost:5173/?emulator and log in with the test account in scripts/seedDevLeague.js
```

`?emulator` (localhost only, `src/firebase.js`; Firestore port from `VITE_FIRESTORE_EMULATOR_PORT` when 8080 is taken) connects Auth, Firestore, Functions **and** Storage to the local emulators and
sticks in `localStorage` until `?emulator=off`. `scripts/seedDevLeague.js` builds a made-up season (96 invented
players, 4 PWHL teams), test users and a 4-team league; stage `draft` leaves it mid-draft with the test manager on the
clock and a 1-hour pick clock; stage `season` completes the draft (the server builds the schedule), saves lineups,
plays week 1 to official and leaves week 2's Wednesday games LIVE with the global simulation clock on that day. Stage `admin`
makes the test account an admin (to open the Admin console) and `user` turns it back; neither touches league data. The emulator has no projections, so draft values show "—". The older `?useEmulator`
flag connects only Functions (production data) and is kept for back-compat. The UI kit gallery is at `/?kit`.

### Week boundaries come from the season document

The game loop resolves weeks from `pwhl_seasons/{season_id}.weeks` (`getWeekBounds` in `functions/index.js`).
When that array is missing, the league is **skipped with an error** naming the season:

```
[Game Loop] League <id> skipped: season <n> has no `weeks` array (pwhl_seasons/<n>).
Run the season sync so generateWeeksList() populates it.
```

It used to fall back to a hardcoded epoch (`baseTime = 2024-01-01`) and derive fixed 7-day blocks, so a
season without its week map produced confidently wrong dates — matchups settling on the wrong days, or never
— with nothing logged. `getWeekBounds` now returns `null` rather than inventing boundaries, and each call
site skips instead of guessing. Week boundaries are data; do not reintroduce a default.

That silent fallback is what broke `test-matchup-resolution.js`: it never seeded the season, so Week 1
resolved to 2024-01-01 → 2024-01-08, placing its 2024-01-02 warp *inside* Week 1 instead of past it.
**Any fixture that exercises the game loop must seed `pwhl_seasons/{id}.weeks`.**

**The daily server sync builds the week map.** `syncDailyData` writes each recent season's feed row and its
`weeks` to `pwhl_seasons/{id}` using `functions/seasonWeeks.js#buildSeasonWeeks`. Before this, only the
dev-server admin sync wrote it. Weeks run Monday 00:00 → Sunday 23:59:59.999 **Pacific**; week 1 contains the
season's `start_date`; games are placed by their `date_played` **string**, never `new Date('YYYY-MM-DD')` (that
is midnight UTC, 4 pm Sunday Pacific, and used to move every Monday game into the previous week). An empty
schedule never replaces an existing week map. The client's `generateWeeksList()` in `pwhlService.js` is a copy of
the same rules for the admin sync — **keep the two in step**; `test-season-weeks.js` fails if they differ.

The simulation schedules the first 14 *game* weeks of its season (skipping off weeks), so with real season data
its weeks are not 1–14; `verify-test-league.js` derives its expectation the same way.

### Real leagues get their schedule when the draft completes

`functions/schedule.js` builds the regular-season schedule. `onDraftWritten` calls `generateLeagueSchedule` when
`fantasy_leagues/{id}/draft/state` changes to `status: 'completed'` — both the client (human last pick) and the
server (bot last pick) make that write, so the one transition covers both. Simulation leagues are skipped; they
still build their own schedule in `initializeTestEnvironment`.

- Plans **matchup periods** (next section), using only periods whose first puck drop is **after** the draft, and sets
  `currentWeek` to the first calendar week of the first. Settlement starts from `currentWeek`, so without this a league
  drafted mid-season would settle its past weeks with no games. (Before 2026-12-05 the test was "the calendar week
  starts after the draft", so the Saturday 2026-12-05 opener counted for no league.)
- Reserves the last `ceil(log2(playoffTeams)) × playoffDuration` periods for playoffs, recorded in
  `league.schedule.playoffWeeks` and `periods[].playoff` (see Playoffs below).
- Circle-method round-robin, repeated with home/away swapped on each pass. Odd team counts give one bye a week
  (no matchup document). `matchupDuration: 2` keeps the same pairs for 2 weeks, but each week still settles on its
  own — `finalizeLeagueWeek` is per week.
- Idempotent: does nothing if the league already has any matchup. Team order is sorted, so a retry is identical.
- No week map → skipped with a logged error, the same rule as `getWeekBounds`.

### Matchup periods: a short week joins its neighbour

CEO, 2026-12-05 ("Week 1 should be 12/5 through 12/13; breaks need not be in the schedule"). Modelled on ESPN and
Yahoo, which extend a matchup around a short opening week and the NHL All-Star / Olympic breaks.
`functions/matchupPeriods.js#buildMatchupPeriods(seasonWeeks)` (pure) turns the calendar week map into the weeks a
league plays. `pwhl_seasons/{S}.weeks` itself is unchanged (calendar weeks, now also `gameDays` and `firstGameAt`,
in both copies of the builder).

- **Short** game week: fewer than 3 game days, or fewer than half the median week's games, or the season's first game
  week starting on a Friday–Sunday. It joins the touching game week (no off week between) with fewer game days; tie →
  the next. At most 2 calendar weeks a period. Breaks are never bridged (a stub before a break joins the week before)
  and a zero-game week is never a period. The first period starts on its first game day. Real results (test fixture
  `test-fixtures/season-week-maps.json`): 2026-27 → `1+2` (Dec 5–13), nothing else; 2025-26 → `1+2`, `10+11` (the
  stub before the Olympic break); 2024-25 → `1+2`, `18+19`, `22+23`.
- **Storage:** a period's matchups are stored under its **last** calendar week with `roundWeeks` + `roundStart` (only
  when it covers 2 weeks) and `leagueWeek` (the number shown) — the shape of a multi-week playoff round, so
  `finalizeLeagueWeek` (regular matchups now also score from `roundStart`), `liveMatchupScores` and `ensureWeekOfficial`
  (each calendar week still settles in turn) need no other change. `league.schedule.periods`
  `[{ n, weeks, start, end, playoff, extended, reason }]` and `schedule.draftedAt` are stored for the screens and for
  rebuilds. Playoff rounds take `duration` periods (`playoffs.roundWeeks(…, playoffPeriods)`).
- **Screens** read only the stored periods (`src/services/leaguePeriods.js`; no browser copy of the rule): Matchup
  (header "Week N", date range, a 9-day day strip, arrows step by period, result popup), Schedule, Roster's week label,
  Home card, the stage line, the bracket. Leagues scheduled before 2026-12-05 number their scheduled weeks from 1.
- **The schedule follows the feed until play starts:** after each sync writes a regular season's week map,
  `schedule.js#refreshSeasonSchedules` rebuilds every non-simulation league of that season whose periods changed —
  same rules, same draft time — **only while none of its matchups is settled**; then the schedule is frozen and a change
  is only logged. The callers (`syncDailyData`, `runDataSync`) then recompute the rebuilt leagues' live scores from
  the first period's start to today. Leagues created before this change are rebuilt by the first sync after deploy.
  It reads the season's leagues with two `==` queries (text and number `season_id`), not one `in`: with `in`,
  `test-season-weeks.js` stalled the emulator at clean-up every run (cause not found; `main` passed every run).
- **Deploy order:** functions, then hosting. The screens fall back to calendar numbering for a league with no periods.
- Live scores now count through the end of the matchup's own week (its last), not the changed day's week: the 1 am
  re-write of an early day used to cut a multi-week matchup's running score back.

### Live scoring and the official switch

`functions/liveStats.js` (plan: Drive, folder 05, "Plan — Live Scoring, Nightly Official Stats, Stat Corrections").
One parser and scoring formula, `functions/boxScore.js#normalizeBoxScore` / `pointsForGame`, serve live scoring,
the official switch, settlement **and** the simulation (`calculatePlayerStatsFromSummary` is now a wrapper; a
parity run over 10 real games showed 0 differences). Server game days are **Pacific** (`functions/dates.js`).

| When (Pacific) | Job | Does |
|---|---|---|
| every 5 min | `liveGamePoller` → `runLivePoll` | Reads `live_state/current`; on a day without games it stops there. From 30 min before puck drop it fetches each game until Final, then at +15/+30/+60/+120 min (`POST_GAME_CHECK_MIN`), and rebuilds the day's points when stats **or status** change |
| 1:00 am | `reconcileFinalStatsScheduled` | Re-checks every game of the last 3 days; marks stable finals `official`; logs corrections |
| 3:00 am | `syncDailyData` | Schedule + week maps; rebuilds yesterday from box scores (old summary path if a day has none); re-plans today |
| 4:00 am | `planGameDayScheduled` | Writes `live_state/current` from `pwhl_games where date_played == today` |
| hourly | `settleMatchupWeeksScheduled` | Settles a week only when every game in `weeks[].games` is `official` (`ensureWeekOfficial` re-checks now); after 24 h it settles anyway and writes an `unconfirmed_settlement` notice |

- `game_box_scores/{gameId}` status: `live` → `final` (status 4 seen) → `official` (final, `meta.final == "1"`, and
  unchanged for 30 min **or** `last_modified` 12+ h old). A change after Final writes `stat_corrections` entries;
  a change after official reopens the game to `final` (`afterOfficial: true` on the entry).
- Goalie W/L/OTL/SO count only at status 4 (preseason games can show a practice OT/shootout before Final).
- **Live matchup scores** (`functions/liveMatchupScores.js`, trigger `onDailyGameStatsWritten`): every write to
  `daily_game_stats/{date}` writes `liveScore { home, away, through, updatedAt }` on the in-season matchups that day
  belongs to (playoff rounds via `roundWeeks`), using `calculateTeamWeekScore` — settlement's function — from the
  week (or `roundStart`) through the later of the league's today and the changed day, capped at the week end. Day
  points are read once per run; a day with no doc counts 0 (the "calculate on the fly" fallback must not run every 5
  min). Completed matchups and unchanged scores are not written. Home cards read it. The Matchup screen's own sum is
  `src/services/matchupScore.js` (browser copy: the day's lineup, else the last saved one, else the default lineup —
  keep in step); `test-live-scores.js` checks server, settlement and screen give the same score.
- **A player scores only in a slot of her own position** (F1… forward, D1… defence, G1… goalie):
  `dailyGameStats.eligibleLineup` in settlement and live scores, the same check in `matchupScore.js`. Since
  2026-12-04 the `saveLineup` callable refuses a wrong-position starter too (see "Lineup saves run on the server");
  settlement keeps its own check for lineups saved before that. A player with no position data still counts.
  Before 2026-12-02 settlement counted any player in any slot, so a hand-made write could start two goalies.
- `pwhl_game_summaries` is written only when a game becomes official — that write fires the heavy
  `onGameSummaryWritten` season-totals rebuild, which must not run every 5 minutes.
- Day status in `daily_game_stats/{date}`: `live` / `final` / `official`. The old `preliminary` value is gone.
- **In the app:** `src/hooks/useLiveStats.js` — `useLiveDay(date)` listens to `daily_game_stats/{date}`; Matchup
  (today) and Roster (the viewed day) add its `version` to their data-loading effect, so each server update reloads
  the data once; `LiveBadge` shows LIVE · updated / Final (unofficial) / Final. `useLiveGames()` feeds the "PWHL
  Games Today" panel (status, score, period, clock from `live_state/current`). `StatCorrectionsFeed` (League →
  Transactions) lists corrections for rostered players with the point change from `src/services/scoring.js`, a
  client copy of `boxScore.js` scoring that `test-live-scoring.js` checks for parity.
- **Open (Step 0):** whether LeagueStat's box score changes during play is being measured on games 363/364. If it
  does not, only the fetch layer changes (Firebase goals for live G/A/+/-).

### Playoffs

**Size (CEO, 2026-12-02):** no playoffs (`playoffTeams: 0`) or 2 to **8** teams, so at most 3 rounds (2 = 1 round,
3–4 = 2, 5–8 = 3). `MAX_PLAYOFF_TEAMS` and `bracketSize` in `playoffs.js` cap any stored value; `schedule.js` reserves
weeks with the same rule. With 0, the season ends after the last regular week (`playoffs.status: 'none'`,
`reason: 'off'`, stage `complete`). The LM chooses in LM Tools → Playoffs (`league/PlayoffSettingsCard.jsx`), with a bracket preview
from `src/services/playoffBracket.js#previewBracket`. That file is a browser copy of `roundCount`/`pairRound`, so keep the two in step;
`test-league-manager.js` checks that the first round matches. `?? 4`, never `|| 4`, when reading `playoffTeams`: 0 is a real value.

`functions/playoffs.js#afterWeekSettled` runs at the end of `finalizeLeagueWeek` — the one settlement path for
real leagues (weekly scheduler) and per-league simulations. The legacy global simulation
(`onSimulationStateWritten`) has its own settlement code and gets no playoffs.

- After the last `schedule.regularSeasonWeeks` week settles: seed the top `scheduleSettings.playoffTeams` by win %
  (tie = half a win), then points, then id — the Standings table sorts the same way. Non-power-of-two brackets
  give the top seeds a round-1 bye; every round the best remaining seed plays the worst.
- Playoff matchups are ordinary matchup docs with `isPlayoff: true`, `round`, `homeSeed`/`awaySeed`, stored under the
  round's **last** week (`roundStart` covers multi-week rounds). `finalizeLeagueWeek` scores them over the round,
  breaks a tie by seed, and **never** touches team W/L/T or points.
- State lives in `league.playoffs` (`seeds`, `alive`, `byes`, `round`, `totalRounds`, `status`, `championTeamId`).
  Every step re-reads it inside a transaction, so running it twice does nothing.
- Simulation leagues get `schedule.playoffWeeks` = the 2 game weeks after their 14 regular weeks, when the season's
  week map is long enough; otherwise the simulated season ends after week 14.
- `src/components/PlayoffBracket.jsx` displays it on the Standings tab.

### The daily_lineups date comparison

**History:** since 2026-12-04 `daily_lineups` is server-only (`allow write: if false`); the date check below now
lives in `functions/lineups.js` with `rosterActions.leagueNow`. The rule text is kept here for the reason it exists.

`daily_lineups/{date}` document ids are date-only (`YYYY-MM-DD`), but `current_simulated_date` may carry a
time — `getSimulatedDate()` in `TimeTravelContext` explicitly accepts both forms. The rule compared the two
as plain strings, and `"2023-12-28" >= "2023-12-28T12:00:00-08:00"` is **false**, because the shorter
date-only id sorts before the same date with a time suffix. A timestamped clock therefore blocked *every*
lineup save for the current day, silently.

The rule now compares `current_simulated_date[0:10]`. The security property is unchanged and still tested:
`test-daily-lineups.js` STEP 3 confirms past-date edits are still rejected.

**Which clock** (`rosterActions.leagueNow`, used by `saveLineup`; the rule `lineupDateOpen` until it was removed): the league's own
`simulatedDate` when `isSimulation`, else the global `current_simulated_date` **only while `testModeActive` is
true**, else today in Pacific time (UTC−8 all year, so summer time keeps yesterday open one extra hour and never
shuts today early). Before, the rule used the global date whenever the document existed, even with test mode
off: a stale future date refused every real save, and a stale past date opened past days. A league
`simulatedDate` that is a bare date is 08:00 Pacific (before 2026-12-04 `leagueNow` read it as midnight UTC, the
previous evening in Pacific). `test-daily-lineups.js` STEPS 9–10 check all three through the callable.

**Keep comparing dates to dates.** If another rule ever compares a document-id date against a stored
timestamp, slice it the same way.

### Roster loads only what it shows; lineups carry forward

Phase 1 of the speed plan (Drive, folder 05, "Plan — App Speed, Freshness and Scale", 2026-12-04).

- **Roster** no longer uses `DataContext.loadSeasonData`. It reads the league, the team, the season's week map and
  PWHL teams (once per season), the docs of the team's players (`<season>_<id>`, cached across days; any season's doc
  if missing, shown as team FA), the day's games (`date_played` range query) and the lineup — about 25 docs instead of
  about 1,000. The day's points come from the `useLiveDay` listener's `doc` (`services/dayPoints.js`, shared with
  `statsEngine`), so live updates need no reload. A day after "today" shows no points (a simulation's later days exist).
  A day with no `daily_game_stats` doc shows 0 points; Roster no longer falls back to the legacy recompute.
- **The lineup shown is the lineup that scores:** `getDailyLineup` returns the day's lineup, else the last saved before
  it (`where('date','<',day)`, the server's query), else the `activePlayers` default; then removes players no longer
  on the team, benches a starter in a slot of another position, and benches every unplaced team player. It writes
  nothing (`source`: `day` | `previous` | `default`). Before, a day with no doc showed the draft default, so a move
  "vanished" the next day, and a lineup holding a dropped player could not be saved.
- **Saves** read only the day's games (it used to read every `pwhl_games` doc of every season). Roster moves are
  **optimistic**: the screen changes at once and goes back with a toast if the save fails. Since Phase 2 the save
  runs on the server (next section).
- **Retries** (`services/retry.js#withRetry`): the league list, seasons, season data and Roster's reads try 3 times
  (12 s each, 30 s for a season download). The league list used to stop after 5 s with no retry, so Home stayed empty.
- **No placeholder season**: `TimeTravelContext` exposes `activeSeasonReady`; Players, Matchup and Roster wait for it
  (or the league's own `season_id`) instead of downloading season `'5'` first. A season never asked for counts as
  loading, so a screen does not flash "no players".

### Phase 2: server lineup saves, season file, live Roster, smaller first load

Speed plan Phase 2 (CEO, 2026-12-04: PWHL reference data may be public; lineup saves on one small warm server).

- **Lineup saves run on the server.** `saveDailyLineup` calls the `saveLineup` callable (`functions/lineups.js`):
  owner only, today or later (`leagueNow`), every player on the team, each starter in a slot of her position, starter
  limits, and on today no player whose slot changes may have a started game. The lineup it compares with is the one
  that scores — `resolveLineup` there is a copy of `leagueService.resolveLineup`, **keep the two in step**.
  `firestore.rules` makes `daily_lineups` read-only for members; `test-league-rules.js` §6 and
  `test-daily-lineups.js` (needs the Functions emulator) check it. Error texts map in `services/userErrors.js`.
- **The warm server:** `minInstances: 1`, `cpu: "gcf_gen1"`, 256 MiB, `concurrency: 1` (a CPU below 1 cannot serve
  more). About $2.70 a month idle. One instance serves one save at a time; saves at the same moment start more
  instances, which can cold-start. If that shows in `lineup_save` timings, move to the default CPU with concurrency
  80 (about $8 a month).
- **Season file** (`functions/seasonBundle.js`, `src/services/seasonBundle.js`): `/bundles/season/<S>` (Hosting
  rewrite to the `seasonBundle` function, before the `**` rewrite in `firebase.json`) is a Firestore bundle with named
  queries `season-<S>-players|teams|games|projections` — keep the names in step on both sides. The URL carries
  `?v=<pwhl_seasons/{S}.dataVersion>`, which the sync (`dataSync.syncSeason`) and each projections run write, so a
  change gives the file a new URL and the CDN and browser keep each version a day. Without `v` (the seasons list not
  loaded yet) the CDN keeps it 30 min, the browser 5 min; `loadSeasonData` waits up to 3 s for the seasons list so it
  almost always has the version. A new writer of season data must also bump `dataVersion`. `DataContext.loadSeasonData` loads it (`loadBundle` → `namedQuery` → `getDocsFromCache`) and
  falls back to the old direct reads on any failure. A bundle skips security rules, so it may hold **only public
  data**. The player list follows the season fallback rule (`X-Resolved-Season`, `X-Fallback-Season` headers).
  Under `npm run dev` without the emulator it is fetched from the production Hosting URL; in `?emulator` mode from the
  Functions emulator. Live game status inside the file can be a day old; live points and scores do not use it.
- **Roster listens** to the league and team docs (`onSnapshot`, stamped with the league/team they belong to), so a
  draft completing, a trade or a waiver shows without a reload. After the day load it also listens to the viewed day's
  `daily_lineups` doc and cleans it with `leagueService.lineupFromDayDoc` (no reads), so a move made on another device
  shows at once; the screen's own optimistic lineup wins while its save is in flight. A day with no doc of its own
  (it shows the last saved lineup) is not listened to. The day load is keyed by strings
  (`leagueDayKey`, `teamDayKey`), so a listener update that changes nothing roster-related does not reload the day.
- **Screens load on demand:** `App.jsx` loads Matchup, Roster, Players, League, DraftRoom, AdminPanel, HelpCenter and
  Suggestions with `React.lazy`, and fetches the league screens' code at idle time once a league is active. The app code
  downloaded first fell from about 630 KB to about 265 KB (index + App; Firebase is a further ~430 KB either way).
- **Timings** (`services/perf.js#timeTrace`, Firebase Performance Monitoring): `roster_ready`, `matchup_ready`,
  `lineup_save` (`result`), `league_list` (`count`). The SDK loads only when the first timing ends; nothing on localhost or when
  the manager opted out of usage data. Attributes carry ids and counts only.
- **Deploy order:** functions → hosting → rules. Rules last: an old browser still writing `daily_lineups` directly
  keeps working until the new page is out.

### Mobile speed quick wins (A1–A3, 2026-12-05)

From the mobile performance review (CEO, 2026-12-05). B1 (server-made player records) is in its own section below; B3
(Home kept on the device) is below; B2 (Tailwind built with the app) is in "UI"; C1 (Matchup slimmed), C2 (Moves and Activity) and C3 (small team logos) are below.

- **One season download for stats** (`services/seasonBoxScores.js#loadSeasonBoxScores`): the season's `pwhl_games` and
  `pwhl_game_summaries`, shared for 2 minutes, one season kept, box scores cut to lineups, goalies and scoring plays.
  `fetchAggregatedStats` and `fetchPlayerGameHistory` both read it. The player card used to download both lists twice
  per tap (≈15 MB at season end) with a 5 s limit; Players read them again on every open. Do not add another direct
  read of `pwhl_game_summaries` for a whole season in the browser.
- **Player card** runs its reads at the same time and shows the header before the stats (`player_card_ready` timing).
- **Startup:** `main.jsx` imports the providers and App at the same time. `AuthProvider` shows the app once the account
  is known and loads the role after (a cold `/admin-console` still waits for it). `index.html` holds a plain-CSS splash
  (`jb-splash-*` classes), painted before any script; `ui/AppSplash.jsx` is the same splash while the account is
  restored. Tailwind is a normal CSS file since B2 (no script), so nothing runs before the app script.
- **Home kept on the device (B3)** (`services/homeSnapshot.js`): the league list and what each Home card showed are
  saved in `localStorage` (`jb_home_<uid>`, one key per account, ≤ 1 MB, ignored after 14 days, removed on sign-out)
  and shown at once on the next visit; each live result replaces its part and is saved again. Timestamps are stored
  as `{ __ts }` and come back as Firestore Timestamps. The week map is saved without its game lists. It is only the
  first paint, never a source of truth: nothing reads it outside Home.
- **Empty cache answers are not "nothing there".** When the server is slow, `getDocs` answers from the local cache,
  which on Safari/iPhone is in memory and empty. The league list therefore uses `getDocsFromServer` (before, a weak
  connection showed "no leagues" and cleared the active league), and the Home card listeners skip an empty
  cache-only snapshot. A failed list read keeps the saved list on screen.
- **Matchup reads only what it shows (C1)** (`services/matchupData.js`): the two teams' player docs (`<season>_<id>`,
  any season's doc if missing → team FA; ids from both rosters and both teams' lineups; cached per season), the season's
  PWHL teams once, the viewed day's games (`date_played` range), and each team's lineups for the viewed week (by doc
  id) plus the last one saved before it (`date` field, as settlement — Firestore cannot read doc ids newest first).
  Before, it waited for the whole season file (every player, projection and game) and read every lineup of the
  season. Player objects come from `DataContext.toSeasonPlayer`, the one mapping both use. A side-by-side run of the
  old and new screen over 14 days of a seeded league showed identical text (scores, lineups, game lines, games).
- **Images:** the header and sign-in logo are `public/brand/jailbreak-logo-144.webp` / `-360.webp` (the PNG stays as source
  art). News pictures get a 240×168 WebP copy (see "Home news").
- **Moves and Activity read a page, not the whole season (C2, 2026-12-08).** Moves (`League.jsx`) reads only trades
  with `status` `pending` or `accepted` (open offers and trades in review); ended trades are in Activity, and processed
  waiver claims are deleted by the server. Activity (`league/ActivityView.jsx`) reads the newest 50 entries
  (`orderBy('at','desc')`, `limit`) and "Show more" reads the next 50 with `startAfter`. Before, Moves read every trade of
  the season and Activity the newest 200 on each visit.
- **Small PWHL team logos (C3, 2026-12-08)** (`functions/pwhlTeamLogos.js#refreshTeamLogos`): after each sync writes
  `pwhl_teams`, one 160×160 WebP per distinct `team_logo_url` is stored at `pwhl-team-logos/<sha1 of URL>.webp` (token
  URL, works signed out) and the team doc gets `logo_small_url` + `logo_small_from` (the feed URL it was made from; a new
  URL makes a new copy; another season's team with the same URL reuses it). The 12 feed logos are 860 KB; the copies
  96 KB. Screens read a team logo only through `src/services/pwhlTeamLogo.js#pwhlTeamLogo` (copy, else the feed URL) —
  never `team_logo_url` directly. A failed copy is logged and tried next sync; it never fails the sync. In the
  emulator without the Storage emulator the step is skipped. `test-pwhl-team-logos.js` covers it.

### Server-made player season stats (B1, 2026-12-05)

`functions/playerSeasonStats.js` builds two read models from `pwhl_games` + `pwhl_game_summaries`, so the player card
and Players no longer download the whole season (A1's `loadSeasonBoxScores`, ≈7 MB at season end):

- `pwhl_player_seasons/{S}_{id}`: `{ season_id, player_id, games: [{ gameId, date, dateWithDay, home, own, opp,
  ownGoals, oppGoals, otOrSo, skater?, goalie? }] }` — one small read for the card (totals and "Last 5 games").
- `pwhl_season_stats/{S}`: `{ skaters, goalies, gameCount }` in `fetchAggregatedStats`' shape — one read for Players.
- **When it is rebuilt:** `onGameSummaryWritten` marks the season (`pwhl_seasons/{S}.statsDirtyAt`);
  `seasonStatsScheduled` (every 10 min) rebuilds a marked season once and stamps `statsBuiltAt`. A summary is written
  only when a game becomes official, so the records lag official stats by at most 10 min. Admin callable
  `rebuildSeasonStats` builds one season now. A player with no game left loses her record.
- **Unplayed games:** production holds a box score for every scheduled game (the old browser sync downloaded them all);
  an unplayed game's lists no players, adds nothing and is not counted in `gameCount` (since 2026-12-08; before, the
  log said "180 games" with 6 played). The live poller replaces it with the real one when the game turns official.
- **Browser** (`src/services/playerSeasonStats.js`): the card adds up the games dated on or before the **Pacific** day
  of the simulated date (`totalsFromGames`, `historyFromGames`), so simulations work from the same record. Players uses
  `statsEngine.fetchSeasonStats` — the season doc, except in a simulation (the old cutoff path). With no build yet
  (`statsBuiltAt` missing), both use the old path. The line and total rules are a copy of the server's and of the old
  browser code: **keep the three in step**; `test-player-season-stats.js` compares them. The server leaves out a goalie
  who dressed but never played; the old code kept an all-zero row, which every screen shows the same as no row.
- Rules: signed-in read, server-only write (both collections).
- **First deploy:** functions → rules → hosting, then run `rebuildSeasonStats` for the active season (Admin callable)
  or wait for the next official game. Until then the screens use the old path.

### Auto-draft must never stall

Every automatic pick (bot, auto-draft, run-out clock, force pick) is chosen on the server by
`functions/draftChoice.js#chooseDraftPick`, mirrored in `src/services/draftChoice.js` for the room's "Next auto-pick"
line. **Keep the two in step** (`test-draft-queue.js` runs both).

Roster limits were originally only a *veto*: candidates that would breach a position maximum, or leave a
starter minimum unreachable, were filtered out, and whatever scored highest among the survivors was taken.
Nothing ever *preferred* a needed position. Late in a draft that veto can reject every single candidate —
most easily when a position the bot still needs has been drained from the pool — and the engine then
returned without picking, freezing the draft for every team with that bot on the clock.

Selection now works in tiers, strictest first, and the last tier takes any undrafted player
(one rule in `functions/draftChoice.js#chooseDraftPick`, browser copy `src/services/draftChoice.js`):

1. position maximums respected **and** all starter minimums still reachable
2. position maximums only
3. anything undrafted

Within the chosen tier, when `picksRemaining <= totalNeeded` there is no slack left, so the pick is
restricted to positions still short of their starter minimum — deliberately taking a lower-ranked player to
keep the roster completable. **Then the manager's queue:** the first queued player among those candidates wins;
with none, the best value. So a queue cannot break the roster (see "Draft room" below). Falling past tier 1 logs a
warning naming the counts and limits.

**A stalled draft is worse than an imperfect roster.** Do not reintroduce a path that returns without
picking while undrafted players remain.

Position counts come from matching roster ids against `pwhl_players`, where doc ids are
`<seasonId>_<playerId>` while rosters store the bare player id — so match on `player_id` first. An
unresolved player used to be silently counted as a forward, skewing the very counts the veto depended on;
it is now logged.

`test-draft-roster-needs.js` covers both halves: a bot that needs a position no longer in the pool must
still pick, and a bot with no slack must take a needed position over a far higher-scoring one; plus the queue
(scenarios C and D). `test-draft-queue.js` checks the two copies agree.

### Bot draft ranking

Bots and auto-picks (`handleDraftStateChange`, `submitDraftPick` auto-picks, both via `functions/draftPool.js`; the
browser's "Next auto-pick" via `draftChoice.getTopAvailablePlayer`) rank by **draft value**:
projected fantasy points for the league's season under the **league's own scoring**
(`functions/draftRanking.js`, browser copy `src/services/scoring.js#projectedPoints` — keep in step;
`test-draft-rankings.js` checks they agree). Data, best first: `pwhl_projections/{S}/player_projections`
→ the player's previous regular season (`pwhl_player_stats`) → an inline `points` field (only the built-in dev pool
and test fixtures) → 0. Until 2026-11-28 both read a `stats` field real player docs do not have, so every player
scored 0 and bots drafted alphabetically.

- The season and draft values load **before** the draft transaction. The season safety net can write the league
  doc; doing that (or long reads) inside the transaction failed the pick with "Transaction is invalid or closed".
- **Projections must exist for the season** (Admin Console → Generate projections) or rookies rank last.
- Goalies can still lead the board under the default scoring — a deliberate decision. When scoring is rebalanced,
  `EXPECTED_TOP_PICK` in `test-bot-draft.js` is the single value to update.

### Projections and outside data

`generateSeasonProjections` (admin) runs `functions/projections/run.js`: load → link players to outside data →
learn → project → write. There is **one engine, on the server**; the old browser copy
(`generateSeasonProjectionsClient`) is deleted, so a failure shows its error instead of writing different numbers.

- **Outside data** (`functions/external/`): `runExternalSync` (admin callable, Admin Console → "Sync outside stats",
  scope `all`) and `externalSyncScheduled` (Mondays 2 am Pacific, Oct–Mar, season in progress) write season totals to
  `external_player_seasons` and a per-page summary to `external_sources`. Sources: College Hockey Inc. (NCAA D-I,
  2021-22 on), Olympedia (2022, 2026 Olympics, 10 s crawl delay), swehockey (SDHL). A page that parses to under half
  its previous row count is **not written** (layout change guard). Elite Prospects is not used: its terms ban fantasy use.
- **Draft order**: `functions/data/drafts/{year}.json`, built from Wikipedia by `node scripts/buildDraftFiles.js <year>`
  (the PWHL feed's `draftinfo` is empty for every player). Rebuild each June after the draft.
- **Women's Worlds**: hand-entered `functions/data/worlds/*.json` (IIHF blocks automated access); none yet.
- **Matching** (`functions/external/match.js`): name + birthdate-age check + "no college season after PWHL debut",
  ties broken by the draft file's former team, then position. A draft pick whose name matches nobody links to the one
  rookie with that last name and position (the feed lists the 2026 1st overall pick as "KK Harvey", every other source as
  "Caroline Harvey"), and the draft-list name is then also used to find her outside rows. Ambiguous names are reported, not guessed. Manual fixes go
  in `functions/data/playerLinks.json` (always wins). Links are written to `player_links/{pid}`.
- **Model** (`functions/projections/model.js`): conversion factors per source × F/D × stat = pooled PWHL rate ÷ pooled
  source rate over players seen in both (college/SDHL → next PWHL season; Olympics → same season), shrunk toward a prior
  (K = 8 pairs). Rookie priors by draft-pick band (1–6, 7–12, 13–24, 25+, undrafted) from the 2024-25 on rookie
  classes (2023-24 is excluded: its "rookies" were established pros). Stored in `pwhl_projection_models/{S}`.
- **Playing time** (`functions/projections/playingTime.js`) is projected apart from the rate (season total = rate ×
  games). Goalies: a depth chart per PWHL team — the average share of team games by depth rank is learned from past
  seasons (`model.goalieDepth`, about 73 / 29 / 3 %); each team's goalies are ordered by recent share of team games
  (DECAY^lag over the last 3 seasons) and get half their rank's share and half their proportional share, so a tandem
  splits starts and goalies with no PWHL games split evenly. A goalie with no PWHL team plays 0 games. Before
  2026-12-02 every camp goalie counted as 6 games, so starters lost starts (Frankel 15.6 of 30).
  Skaters (`skaterGames`): availability = her share of team games in recent seasons, regressed (K = 1 season)
  toward the learned share for veterans or for rookies by draft band (`model.skaterAvailability`). Each PWHL team
  dresses the learned number of forwards and defenders a game (about 12.4 F and 6.2 D); when a camp holds more,
  games go 75 % best-first (by projected points a game) and 25 % as an even cut. No team once rosters are out →
  0 games. Before 2026-12-02 every skater, camp invitees too, got all 30 games. Projections also store
  `projectedFPPPerGame` (the rate alone), so a player projected to few games still has a per-game value.
- **Engine** (`functions/projections/engine.js`): per stat, a weighted mean of PWHL seasons (GP × 0.65^lag), outside
  seasons (GP × reliability × 0.65^lag; last two only) and the prior. The prior's weight is **per stat**
  (`model.statPriorGames`, Marcel-style): K = mean GP × (1 − r) / r from the season-to-season correlation r of each
  stat (shots and blocks ~6 games, goals ~16, plus/minus ~90), clamped 4–150; 8 games for every stat while there are
  fewer than 40 season pairs. A veteran's prior is the veteran average scaled by (her ice time a game ÷ average)^1.5
  for goals, assists, PPP and shots (`TOI_PRIOR`): she regresses toward players with her role, not the league
  average. Both were chosen on the backtest; rescaling old seasons to the league's current rates (2023-24 recorded
  fewer blocks and hits) was tried and made 2025-26 worse, so it is not used.
  **Phase 2 (2026-12-02):** a veteran's goal rate = projected shots × her PWHL shooting % regressed toward her prior's
  with 150 shots of prior (`shootingAdjust`; rookies not, their shooting would be all prior). Skaters' rates get **no**
  age multiplier (no age curve beat none on the backtest); goalies keep the steps (×1.05 under 24, ×0.97 from 29),
  and the steps still order the skater roster fill (`FILL_AGE`: without them games-played error rose). Tried and not
  used: a power-play role adjustment by team PP strength (no PP time in the feed; no line moved), an ice-time-scaled
  prior shooting %, and fitted age curves. The CEO accepted one gate exception for this change: top-30 forward bias
  +0.037 → +0.039 (2024-25) and −0.120 → −0.128 (2025-26). Same output fields as before, plus
  `evidence`, `rookie`, `priorBand`. Projection docs for players outside the season's pool are deleted on each run.
  A `draft`-source player (drafted, on no roster) projects to **0 games, 0.00 points** once any camp roster exists
  (`notOnRoster: true`); the run summary's `draftedNotOnRoster` says whether outside data shows her playing elsewhere
  that season (NCAA/SDHL) or nowhere (retired or unsigned).
- **Seasons the feed does not list** (e.g. "2027 Playoffs", written by the old browser sync) are removed by the sync
  with their projections, unless games, players or a fantasy league use them (`dataSync.js#removeSeasonsNotInFeed`).
- The Admin Console's projections dropdown starts on the active season.
- **Backtest scoreboard** (CEO, 2026-12-02): every model change must leave no line of the scoreboard worse.
  `firebase emulators:exec --only functions,firestore,auth "npx tsx scripts/backtestProjections.js --load --save
  scratch/backtest --seasons 5,8,11"` loads the live feeds once and saves each season's inputs; after that
  `npx tsx scripts/backtestProjections.js --from scratch/backtest` runs in seconds with no emulator. It projects 2024-25
  and 2025-26 from earlier data only and scores them (`functions/projections/scoreboard.js`): skater per-game and
  season-total MAE/RMSE/Spearman, top-30 forward bias, games-played error for the whole pool, goalie games and totals —
  for the final-roster pool and for a **camp** pool (players on their preseason teams, as before the opener). It
  compares with `functions/projections/scoreboard-baseline.json` and exits 1 if any line is worse. A PR that improves
  the model updates the baseline with `--update-baseline --note "<what changed>"`.
- The new collections are admin-read only in `firestore.rules`; managers see nothing new (CEO, 2026-11-28).
- **League VORP** (`src/services/leagueValue.js`, CEO 2026-12-02): the Players screen (projections view: Rank and VORP
  columns) and the Draft room rank by value over replacement **in the manager's league**: its scoring, roster slots and
  team count. Replacement at a position = the best player beyond teams × (starters + bench shared in proportion to
  starters); 8 teams with the default roster → the 66th F, 45th D, 12th G. The engine's stored `vorpScore`/`overallRank`
  (fixed sizes 37 F / 25 D / 7 G) are kept for the Data Hub only. Bots still draft by projected points, not VORP
  (CEO, 2026-11-28, confirmed 2026-12-02). Every stats view also shows PTS/G, so a projection and a past
  season compare fairly when their games differ.

### Provider nesting is load-order-sensitive

`src/main.jsx` does two things before React mounts, and both matter:

1. **Clears the local Firestore cache only when the mode changes** (production ↔ emulator; key
   `jb_firestore_cache_mode`). The hardcoded IndexedDB names contain `pwhl-fantasy-mobile-26`; if the project ID
   ever changes, update that list. Until 2026-12-04 it deleted the cache on **every** load, so every visit read
   everything again.
2. **Dynamically imports** the providers and `App` only after that cleanup, so nothing touches Firestore early.

`src/firebase.js` turns on Firestore's **persistent multi-tab cache** in production (`persistentLocalCache` +
`persistentMultipleTabManager`) and a **memory cache** in `?emulator` mode, under Node, and on **Safari and every
iPhone/iPad browser** (`src/cachePolicy.js#keepCacheOnDisk`; CEO report 2026-12-04: on iPhone Safari Roster's reads
hung behind WebKit's IndexedDB after a reload and took several reloads to load). On those browsers the cache-mode
key ends in `:memory`, so the old IndexedDB cache is deleted once; each deletion gives up after 1.5 s so a stuck
IndexedDB never stops the app from starting: the emulator uses the
same project id, so its data must never land in the production cache. The emulator decision is made before
`initializeFirestore`, because the cache type depends on it.

The nesting order is required: `AuthProvider` → `TimeTravelProvider` → `DataProvider` → `App`.
`TimeTravelProvider` resolves the active league/season that `DataProvider` then loads data for.

Init failures are caught and rendered as a raw HTML error card into `#root` — if the app shows a red
"App Initialization Failed" panel, the stack trace is already on screen.

### Simulation / "time travel" is the core cross-cutting concern

Almost every date in the app is a *simulated* date, not `Date.now()`. `TimeTravelContext.getSimulatedDate()`
resolves in strict priority order:

1. **Per-league** simulation — `fantasy_leagues/{id}.isSimulation` + `.simulatedDate` (current architecture)
2. **Global** simulation — `admin_settings/simulation_state.testModeActive` + `.current_simulated_date` (legacy, kept for back-compat)
3. Real `new Date()`

Bare `YYYY-MM-DD` strings are deliberately parsed as `T08:00:00-08:00` to avoid UTC midnight drift.
**When adding date logic, call `getSimulatedDate()` — never `new Date()` directly.** Both legacy and
per-league paths must keep working.

The clock listeners (`app_settings/active_season`, `simulation_state`, the active league's simulation fields) and `DataContext`'s season list
restart when the signed-in user changes. The rules refuse them while signed out, and a failed listener never retries, so before 2026-12-02 a login
kept the real date until a reload (no simulation bar; Matchup showed the wrong week).
The browser never writes `app_settings/active_season` (only the Admin console does). Until 2026-12-08 the listener wrote a
default (season `'5'`) whenever the doc was missing: for a manager the rules refused it, the listener saw "missing" again
and retried without end (~490 refused writes in the emulator); for an admin a cache-only "missing" answer could have reset
the real season. A missing doc now only logs an error, and only when the server says so.

**Waivers and accepted trades are processed on the server**, never in the browser (`functions/transactions.js`).
`processTransactionsScheduled` runs every 15 minutes for all `active`/`active_full` leagues, using each league's
`getSystemDate`; `onLeagueSimulatedDateWritten` also runs it when a simulation's date moves; `onTradeWritten`
processes an `accepted_immediate` trade at once. Each waiver run reads everything before writing and tracks rosters
in memory (the old client version failed when two waivers expired together and kept only one of a team's wins);
each trade is re-read inside its own transaction and processed only if still waiting. Claims, drops and trade
responses are submitted through server callables too (see "Roster actions run on the server").

Services that need simulation state outside React re-read it from Firestore via their own local
`checkIsSimulation()` helpers (in `statsEngine.js` and `pwhlService.js`), which read
`localStorage.pwhl_active_league`. That key is the bridge between the React context and the service layer.

### League lifecycle and the beta rehearsal

`leagueService.createLeague` / `joinLeague` are the **only** create and join paths (`src/components/GetStarted.jsx`
calls them — the inline Get Started screen; there are no create/join popups). A
league stores its PWHL season as `season_id` (the app's active season, `app_settings/active_season`) — every
server job keys off it. Before 2026-11-28 creation never stored it, so a real league drafted and then got no
schedule; `functions/leagueSeason.js#resolveLeagueSeasonId` is the server safety net (adopts the active season,
saves it, warns — never a hardcoded default). `waiverOrder` holds **team** ids, and each joining team is appended.
**Both run on the server** — the `createLeague` / `joinLeague` callables in `functions/leagueMembership.js`;
the `leagueService` functions are thin wrappers. They must: `firestore.rules` lets only a league's members read it,
so a non-member cannot find a league by invite code from the browser, and the browser may no longer write league
or team documents it does not own (see "League security rules" below).
Invite codes are **6 digits** (`crypto.randomInt`), checked unique before use.
Leagues created before 2026-11-30 keep 6-character letter+digit codes; `normalizeInviteCode` (strip spaces/dashes,
upper-case; one copy each side) lets both kinds join. A join whose code matches two leagues is refused, not guessed.
Get Started creates a league with only a team count and a default name ("<first name>'s League"); after Create the app
opens **LM Tools** (`manager`; CEO, 2026-12-04), where the commissioner renames it and sets it up. A join opens the
league's first tab. With no season passed, the server uses `app_settings/active_season`
(never `TimeTravelContext.activeSeasonId`, which is a placeholder `'5'` until its listener loads); a passed season
must exist in `pwhl_seasons`.

### League manager tools

`functions/leagueManager.js`, callables `setLeagueTeamCount`, `removeLeagueTeam`, `setPlayoffTeams` (commissioner or
admin). They are shown in LM Tools (`league/ToolsView.jsx` Teams card, `PlayoffSettingsCard`).

- **Team slots:** 4–12, never fewer than the teams already joined. Lowering the slots also lowers a playoff size that no
  longer fits. **Remove a team** deletes the team doc and takes its manager out of `members`/`userIds`, `waiverOrder` and
  `draftOrder`. The commissioner's own team can't be removed, and the person can rejoin with the invite code.
  Both work only before the draft is **scheduled** ("Unschedule the draft to change teams"), never once it starts.
- **Playoff teams:** can change until the draft completes (the schedule reserves playoff weeks then).
- **Rules form:** saves `scheduleSettings.matchupDuration` by dot path, so it never overwrites `playoffTeams`.
  `firestore.rules#validLeagueLimits` also refuses a direct commissioner write of slots outside 4–12, or of playoff
  teams other than 0 or 2–8.
- **Joining** appends to an existing `draftOrder`; before 2026-12-02 a shuffle before the league filled left later
  joiners out of it.

### League stages drive the screens

`src/services/leagueStage.js#getLeagueStage(league, { now, seasonWeeks })` → `filling` · `unscheduled` · `scheduled` ·
`lobby` (draft within the hour) · `drafting` · `preseason` (drafted, first scheduled week not started) · `in_season` ·
`complete` (playoffs done). It is built on `leagueStatus.js` and needs no extra reads. Use it instead of new local checks.

- The first tab keeps the key `matchup` but reads **Draft** in pre-draft stages and **Matchup** after (CEO, 2026-12-01).
  Pre-draft it shows the Draft home (`matchup/DraftHome.jsx`: invite card for every member, joined teams, the
  commissioner's draft-time form via `leagueService.scheduleLeagueDraft`, countdown, "Go to draft").
- The League tab opens on **League info** at every stage (CEO, 2026-12-01). An icon bar (`shell/LeagueNav.jsx`, pages from
  `navigation.js#leaguePages`) switches between **Info · Schedule · Standings · Moves · Activity · Draft recap · LM Tools**;
  it scrolls sideways on a phone. Before the draft: Info (with the invite code and joined teams), Draft recap once the
  draft starts, and LM Tools. LM Tools (tab key `manager`) is the commissioner's only. Moves (`transactions`) is the trade
  center and waiver claims; Activity is the history log. Old tab names `settings`, `teams`, `league_menu` open League info.
- **Activity** reads `fantasy_leagues/{id}/activity`, written only by the server inside the transaction that moves the
  players (`functions/activityLog.js`: add/drop in `submitAddDrop`, waiver awards and processed trades in
  `transactions.js`). Draft picks are not logged there; Draft recap reads `draft/state`. A new roster-changing path must
  log too.
- Roster before and during the draft (CEO, 2026-12-03): the Starters and Bench slot tables with every slot blank (slot
  label, dashed placeholder, no player, nothing to tap) under one note, "Your roster opens after the draft", with the draft
  time (or "Draft in progress"). Picks do not show there until the draft completes. In preseason it opens on week 1's
  first game day.
- App keeps a live listener on the active league doc, so stage changes (draft completes) reach the shell at once.
  `DraftBanner` shows "You're up in the draft" on other tabs while a draft runs.
- **Home** (`/`, `home/Home.jsx`; CEO, 2026-12-02): the landing page for **everyone**. Signed out it is the only screen (besides the public help centre, `/help`):
  a top card (logo, "Fantasy hockey for the PWHL.", Create account, Sign in), "Sign in" in the header where the avatar
  goes, then the public schedule and news. Any other path (`/suggestions` too) redirects to `/` while signed out; `/help…` stays. The auth sheet says
  **Sign in** / **Create account** (never "Log in" / "Sign up"). Signed in, login lands here, and so does every screen while the
  account has no league. Bottom bar: Matchup · Roster · Players · League, shown **only on a league's screens**, never on
  Home; there is no Home tab — the logo is the way Home (CEO, 2026-12-03). The account sheet ("More") is the
  header avatar at every width. The header league switcher is hidden on Home. A
  league chosen on Home becomes active and opens on its first tab. Other paths (`/roster` …) still open directly.
  Cards (`home/LeagueCard.jsx`): one per league, **one page at a time** (scroll-snap, full width; CEO 2026-12-03), live
  draft first, then the active league; "Join or start a league" is the last page, reached by a swipe, or alone when
  there is no league. Page dots below (`PageDots` in `Home.jsx`): the page in view is a wider pill, the last dot is a
  "+", and each dot is a 44 px button that scrolls to its page (desktop has no swipe). What a card shows
  per stage is `services/homeCard.js#homeCardState` (pure; `test-home-cards.js`): filling (invite code), draft time,
  countdown, Go to draft, week 1 opponent, this week's matchup, bye, PWHL off week, playoff round or bye, eliminated,
  champion / final place. Matchup is greyed with the reason when there is no matchup. Each card listens to its league,
  teams, three weeks of matchups (playoff rounds are stored under their last week), the season's week map and, while
  drafting, the draft state (`home/useLeagueCard.js`). Scores: settled `homeScore`/`awayScore`, else `liveScore`
  (below), with a LIVE badge while today's `daily_game_stats` status is `live`. News below the cards: see "Home news".
  The card row is `relative` on purpose: the Countdown's `sr-only` text is absolutely positioned and otherwise
  escapes the row's overflow clip, which made the whole page scroll sideways.
- Default league on first load: a live draft first, then the league this account last opened
  (`jb_last_league_<uid>`), then the newest. `pwhl_active_league` stays as the services' bridge key.
- Seed each stage locally: `scripts/seedDevLeague.js filling | unscheduled | scheduled | draft | preseason | season`.

### Matchup lineups side by side

CEO, 2026-12-09 (ESPN style). `matchup/LineupCompare.jsx` is one table at every width, with no tabs on a phone: my player ·
my points · slot · their points · their player, so each slot's two players share a row. Starters, then a **Daily total**
row (starters only, as the score counts), then the bench (`BE`). Phones show short names (`matchupFormat.js#shortName`,
"B. Beaulieu"; the full name stays for screen readers) and put the team code at the start of the second line; from 640 px
the full name and the team code sit on the first line. A live game's tag is `compact` there: the dot and "P2 12:34" on a
phone (the word LIVE is screen-reader only), the full "LIVE · P2 12:34" from 640 px. Tap a name → player card.

### Draft room: lobby, one device, queue

CEO, 2026-12-03. Plan: side-session notes `draft-room-plan.md`.

- **Entry:** Home card, Draft home and Matchup open `draft_room` in stages `lobby` and `drafting`. In the lobby the whole
  room is open (players, queue, order) under a countdown banner (`OnTheClockBanner` `lobbyClock`), so managers queue
  before pick 1. When the time comes, any member's room calls the `startDueDraft` callable (`functions/draftRoom.js`;
  any member, only once `draftDate` has passed by `leagueNow`, does nothing if the draft exists). Before, only the
  commissioner's browser could create `draft/state`, so a draft did not start while the commissioner was away.
  `scripts/seedDevLeague.js lobby [minutes]` seeds it (default 30).
- **One device per manager** (`fantasy_leagues/{id}/draft_presence/{uid}` `{ sessionId, active, heartbeatAt, claimedAt }`;
  `src/services/draftPresence.js` + `src/hooks/useDraftPresence.js`). The tab's session id lives in `sessionStorage`
  (a reload keeps it; a duplicated tab is told on a `BroadcastChannel` and takes a new one). Entry reads the doc: another
  session, `active`, heartbeat newer than 75 s → "Switch devices?" ("Switch here" / "Not now" → Home). Claim and release
  are transactions; the 15 s heartbeat updates only `heartbeatAt`, so a tab that lost the room cannot take it back.
  Each tab listens to its doc (server snapshots only — the cache can hold the pre-claim doc) and goes Home with a toast
  when the session id is not its own. A closed tab stops beating, so it never blocks entry after 75 s (`pagehide` also
  releases, best effort). The stale limit is over a minute because browsers slow background timers to ~1/min.
  Heartbeats are compared with the device clock; a device clock more than a minute wrong can miss or invent a prompt.
- **Queue** (`fantasy_leagues/{id}/draft_queues/{uid}` `{ playerIds, updatedAt }`, ≤ 100, private; `src/hooks/useDraftQueue.js`):
  star on each player row (`PlayerRow lead`), a **Queue** view (phone: segmented control; desktop: the side column's
  default) with `draft/QueueList.jsx` — drag the handle (pointer events, so it works on iPhone), arrow keys on the
  handle, or the up/down buttons; × removes. On your turn a "Draft {name}" button takes the first draftable queued
  player. "Next auto-pick" shows what an automatic pick would take now (browser copy of the rule).
- **Drafted players leave every queue on the server:** `onDraftWritten` → `draftRoom.removeDraftedFromQueues` compares
  before/after picks (covers manual, auto and bot picks). The browser also hides drafted ids at once.
- **Auto-pick:** a manager on auto-draft is picked for by the server trigger (like a bot, after 3 s), so auto-draft
  works with every browser closed. A run-out clock still needs a browser (no scheduler): the picker's own room asks at
  0 s, other rooms 3 s later. Both use the queue (rule above).
- Rules: own uid only, members only, fixed keys; `test-league-rules.js` §7b checks them and `startDueDraft`.
- **Pick strip** (`draft/PickStrip.jsx`, CEO 2026-12-04, ESPN style): under the clock banner, one square per pick of the
  whole snake (roster size × teams): round · pick, team, owner name, then the player once drafted. On open it centres the
  pick on the clock (pick 1 in the lobby) and follows the clock smoothly, except for 8 s after the manager scrolls it.
  Owner per pick: `picks[i].userId`, else `draftRules.snakePickOwner`. It is `memo`'d and fed stable props (`NO_PICKS`),
  so the room's once-a-second clock render does not redraw it.

### League security rules

`firestore.rules`, `fantasy_leagues/**` (since 2026-11-30; before, any signed-in user could read and write every
league). `test-league-rules.js` checks each line below as real signed-in users.

- **Read:** members (`members`, falling back to legacy `userIds`) and admins only — the league and everything under it.
  The league list query must stay `where('members', 'array-contains', uid)`; the rule is written to match it.
- **League doc:** created only by the server. The commissioner may change anything except `inviteCode`, `season_id`,
  `createdAt` and `name` (`setLeagueName`, name filter). Other members cannot change it.
- **Teams:** created only by the server. The owner may change only `avatar` and a preset `logo` (the name goes through
  `setTeamName`); the commissioner and
  admins may edit any team (commissioner power, as on other fantasy sites).
- **Daily lineups:** members read; **server only** writes (`saveLineup` callable, since 2026-12-04).
- **draft:** commissioner (start/restart); any member through `startDueDraft`. **draft_presence, draft_queues:** each
  manager their own doc only. **matchups, waivers, waiver_claims, trades, activity:** server only.
- **Delete:** through the `deleteLeague` callable (`functions/leagueMembership.js`, commissioner or admin), which
  recursively deletes every subcollection. A browser `deleteDoc` on the league removed only the league doc and orphaned
  teams, lineups, matchups, draft, waivers, claims and trades.
- A new client write under `fantasy_leagues` must fit one of these rules, or go through a callable. Add a check to
  `test-league-rules.js` for it.

### Roster actions run on the server

`functions/rosterActions.js` — callables `submitDraftPick`, `toggleAutoDraftStatus`, `submitAddDrop`,
`submitWaiverClaim`, `cancelWaiverClaim`, `submitTradeProposal`, `respondToTrade`, `vetoTrade`, `cancelTradeProposal`,
`moveRosterPlayer`. The `leagueService` functions of the same names are thin wrappers (same signatures, same error
messages). The server always acts as `request.auth.uid`; a `userId` argument is checked against the signed-in user in
the browser and otherwise ignored.

- **Draft picks:** a manual pick only on your own turn. An auto-pick (`isAutoPick`) may come from any member once the
  clock has run out or the team on the clock is on auto-draft, and from the commissioner/admin any time (force pick).
  The pick always goes to the team on the clock. **The server chooses an auto-pick's player** (since 2026-12-03; the
  browser's id is ignored): other managers cannot read the picker's private queue. It loads the pool and values with
  `functions/draftPool.js` (shared with the bot engine) and returns `{ playerId }`. `expectedPickIndex` turns a late
  duplicate call into "That pick was already made." A manual pick is checked by the server (undrafted, exists,
  position limits).
- A player who exists in no `pwhl_players` doc is refused (draft and add). Positions come from the league season's
  `<season>_<player>` doc, then any season's — `moveRosterPlayer` used to read the bare id, find nothing, and treat
  every player as a forward.
- "Now" for waiver deadlines and trade dates is the per-league simulation date, else the global one (a bare date is
  08:00 Pacific, as in the browser), else the clock (`rosterActions.leagueNow`).
- A new client write under `fantasy_leagues` must fit one of these rules, or go through a callable. Add a check to
  `test-league-rules.js` for it.

`initializeDraft` takes "who is a bot" from the league's **team** docs (`isBot`). It must not read other managers'
`users/{uid}` docs inside its transaction: the rules allow only the owner or an admin, so a non-admin commissioner
could not start the draft (simulations hid it — the admin was always commissioner).

`test-beta-rehearsal.js` runs one 4-team league through the real code: admin sync builds the universe → create →
3 joins (+ a refused 5th) → 60-pick snake draft as signed-in users against the rules → schedule trigger → lineup →
live game day → official switch → add/drop + waiver claim → immediate trade (trigger) → the real hourly settlement
job → playoffs → champion. It uses a test season set in the past with the global simulation clock placed before
it, so the draft is "pre-season" and settlement acts on ended weeks. **Run it before every beta-facing release.**

### Season player universe (who "exists" in a season)

`functions/playerUniverse.js`, built by `dataSync.js` on every sync for each **regular** season S. It writes
`pwhl_players/{S}_{playerId}` for the union below, so the app, the draft room, the bot engine and projections read
one complete list. The 2026-27 regular rosters were **empty** six days before the opener; the paired preseason
(345 players, incl. the 73 "Draftee" rookies) was the only source.

| Source (first match wins) | PWHL team (`current_team_id`, `team_id`, …) |
|---|---|
| `roster` — on S's regular roster | S team |
| `preseason` — on the paired preseason P only (P = the preseason starting latest before S: 11↔10, 8↔7, 5↔4, 1↔2) | P team while S has **0 final games**; after that **none (shows "FA")** |
| `game` — in a season-S box score only | team of the latest game |
| `retained` — was in S's feed, now in none | none (FA); **docs are never deleted** |
| `fantasy_roster` — on a fantasy roster of an S league, no S doc | none (FA); bio from the player's latest doc in any season |
| `draft` — picked in the draft just before S (`functions/data/drafts`), on no roster | none (FA); bio from the feed's `searchplayers`, else the draft file (id `draft-<year>-<pick>`). CEO 2026-11-29: a draftee "is part of the season" even if she retired or never reported |

- Copied rows carry only `BIO_FIELDS` — never stats. Team fields are always written explicitly (null for FA),
  because `DataContext` spreads the raw doc last and a stale `team_id` would otherwise win.
- Each doc has `universe { source, onRegularRoster, pwhlTeamId, lastSeenInFeedAt }`; `pwhl_seasons/{S}.universe`
  holds the counts. Camp invitees are included, with no label (CEO, 2026-11-28).
- UI: a player with no PWHL team shows team **FA** via `PwhlTeamLabel` (dashed grey chip). The league's fantasy
  availability "FA" stays a filled colour pill — same letters, visibly different.
- Safeguard in the app: Roster and Matchup never drop a rostered player with no doc in the season list; they show
  the name from any season's doc (else "Player {id}"), the slot's position, and team FA.

### DataContext "universe resolver" fallback

`DataContext.loadSeasonData(seasonId)` caches per-season players/teams/projections/games. Its non-obvious
behavior: **if the requested season has no players yet** (an upcoming season), it falls back to the most
recent prior *regular* season (`playoff === '0' && career === '1'`) and returns `resolvedSeasonId` plus
`isFallbackUniverse: true`. Consumers should respect those fields rather than assuming they got the season
they asked for.

**That rule exists once on each side.** Client: `resolveUniverseSeason(seasonId, seasons, hasPlayers)` in
`src/services/pwhlService.js` → `{ seasonId, isFallback }`, used by `DataContext`, `fetchDraftEligiblePlayers`
and `DataHub`. Server: the same function in `functions/universeSeason.js`, plus
`loadSeasonPlayerPool(db, seasonId)`, used by `generateSeasonProjections` and the bot draft engine. **Keep the two in
step** — `test-season-pool.js` runs both over the same cases. Do not write another inline copy.

Every reader uses **one season's pool**, never all of `pwhl_players`:

- The bot draft engine (`handleDraftStateChange`) reads only the league's season — `league.season_id`, or
  `app_settings/active_season` for leagues made by `createLeague`, which stores none — through that fallback. It
  dedupes by `player_id` and records the bare `player_id` in picks and rosters, never the `<season>_<player>` doc id.
- `submitDraftPick` reads the `<season>_<player>` doc for the league's season (then any season's doc by `player_id`)
  for the pick's position, and stores it on the pick as `position`. The fixed id ranges (8–11 D, 12–14 G) apply only to
  the engine's built-in `pwhl_N` scouting pool, used when a season pool is empty.

It intentionally keeps parallel `useRef` mirrors (`cacheRef`, `loadingStatesRef`) alongside React state —
the refs provide synchronous dedupe to prevent concurrent duplicate loads and render loops. Keep both in sync.

### Three-tier stats pipeline

Fantasy points can be computed three ways, in descending order of preference. `src/services/statsEngine.js`:

1. **`fetchDailyPlayerPointsFromSnapshot()`** — *primary.* Reads pre-computed points from the
   `daily_game_stats` collection written by Cloud Functions. Falls back to tier 2 when snapshots are absent
   (migration, or dates predating the pipeline).
2. **`fetchDailyPlayerPointsForWeek()`** — legacy client-side recompute of per-day points from raw game summaries.
3. **`fetchAggregatedStats(seasonId, cutoffDate, startDate)`** — cumulative season totals aggregated from raw
   `pwhl_game_summaries`, bounded by the simulation cutoff. Used for season-to-date views.

`fetchWeeklyPlayerPoints()` is the week-bounded variant. All of these clamp their end bound to
`min(weekEnd, simulatedDate)`.

Scoring is driven by a per-league scoring matrix (separate skater and goalie matrices), not hardcoded values.

Raw PWHL (HockeyTech) summary shape, which the aggregation code depends on:
- Skaters: `summary.home_team_lineup.players[]` / `summary.visitor_team_lineup.players[]`
- Goalies: `summary.goalies.home[]` / `summary.goalies.visitor[]` (`seconds` = TOI)
- Assists and PP/SH assists are **derived from `summary.goals[]`**, not present on the skater records

### Cloud Functions (`functions/`, Node 20)

Still on `firebase-functions` v4 with a mix of v1 (`functions.pubsub`, `functions.https.onCall`) and
v2 (`onDocumentWritten`) APIs. `functions/index.js` is ~3400 lines.

- `syncDailyData`, `settleMatchupWeeksScheduled` — scheduled pubsub jobs
- `liveGamePoller` (`livePoller.js`) — polls the HockeyTech feed during live games
- `onGameSummaryWritten` — writes `daily_game_stats` snapshots when a summary lands
- `onSimulationStateWritten`, `onLeagueSimulatedDateWritten` — drive the simulation game loop: advancing a
  clock resolves matchups, advances `currentWeek`, and updates team records
- `initializeTestEnvironment`, `deactivateSimulation`, `triggerSimulationDailySync`, `getSimulatedTime` — callable admin/sim controls
- `generateSeasonProjections` — callable projections generator

`dailyGameStats.js` holds the snapshot logic (`snapshotDailyGameStats`, `readDailyPoints`,
`calculateTeamWeekScore`, `getTeamActiveLineup`, `getLockedPlayerIds`). `utils.js#getSystemDate(leagueId)` is
the server-side counterpart to `getSimulatedDate()`.

### PWHL API access differs between client and server

- **Data sync runs on the server.** `functions/dataSync.js#runSync` syncs seasons, teams, rosters (`pwhl_players`),
  schedule, week maps, missing game summaries (capped per run — each write fires `onGameSummaryWritten`) and player
  stats. The nightly `syncDailyData` runs it for recent seasons; the Admin Panel **Sync** button calls the
  admin-only `runDataSync` callable, so it works on the deployed site. The old browser sync (`runFullSync`,
  `syncSeasons` … `syncPlayerStats`) is deleted — it re-downloaded every summary (it compared `status_value`,
  which is text like "Final", to `'4'`) and wrote a hard-coded `UPCOMING_SEASONS` list over the feed's real season
  dates (preseason 2026-06-01 instead of 2026-10-01).
- **Client** (`src/services/pwhlService.js`): `BASE_URL = '/api/pwhl/index.php'` is proxied to
  `lscluster.hockeytech.com` by the **Vite dev server only**; on Hosting these calls return the SPA's HTML. The
  remaining client feed calls (`fetchGameSummary` for the Data Hub viewer, player history) therefore only work under
  `npm run dev`.
- **Server** (`functions/hockeytech.js`, used by every function): uses the absolute `https://lscluster.hockeytech.com/feed/index.php` and works anywhere.

The feed sometimes wraps responses in a JSONP callback; `fetchFromApi` strips it with a regex before parsing.

#### Checking the feed is still intact

`node check-pwhl-feed.js` hits every endpoint this project consumes (`seasons`, `schedule`,
`teamsbyseason`, `roster`, `statviewtype` for both skaters and goalies, and `gc/gamesummary`) and asserts the
response shapes the ingestion actually depends on. It reads nothing from Firestore and needs no emulator, so
it is safe to run any time; it exits non-zero on failure, so it also works as a pre-deploy gate.

The point is the `gamesummary` check: it confirms `home_team_lineup.players[]`, `goalies.home[]`, the
`goals[]` array and the per-skater scoring fields are all still present. Those are what `statsEngine`
aggregates fantasy points from, and an upstream rename there would surface as quietly missing points rather
than an error.

**Season selection matters when reading the output.** Roster, stats and summaries only exist once a season is
under way, so checking them against an upcoming season reports empty data as though the feed were broken. The
script therefore runs structural checks against the newest season, data checks against the most recent season
that has *started*, and walks back through seasons until it finds a genuinely completed game for the summary
check. Empty `statviewtype` results are normal in pre-season and are not treated as failures.

### Firestore data model

PWHL reference data (read-mostly, synced from the feed): `pwhl_seasons`, `pwhl_teams`, `pwhl_players`,
`pwhl_games`, `pwhl_game_summaries`, `pwhl_player_stats`, `pwhl_season_player_stats`, `pwhl_projections/{seasonId}/player_projections`.

Computed: `daily_game_stats`, `pwhl_player_seasons`, `pwhl_season_stats`.

Fantasy: `fantasy_leagues/{leagueId}` with subcollections `teams/{teamId}` (and nested
`daily_lineups/{date}`), `matchups`, `draft`, `draft_presence`, `draft_queues`, `waivers`, `waiver_claims`, `trades`, `activity`.

Settings: `app_settings/active_season`, `admin_settings/simulation_state`. Users: `users/{uid}`.

**`leagues/` and `fantasy_leagues/` both exist in `firestore.rules`.** `fantasy_leagues` is current;
`leagues` is legacy. Write new code against `fantasy_leagues`.

### Service layer

`src/services/leagueService.js` (~1800 lines) is the transactional core — league/draft lifecycle, add/drop,
waivers, trades, roster moves, and daily lineups. Prefer its exported functions over writing Firestore
directly from components; several operations span multiple documents.

Date helpers live here too: `getLocalDateStr()` and `getPSTDateStr()`. **League days are PST-based** —
use `getPSTDateStr()` for anything keyed by game day (notably `daily_lineups/{date}` doc IDs).

### UI

`src/App.jsx` is the shell and does its own tab routing from a `currentTab` string synced to the URL — there
is no router. Valid tabs: `home` (the base URL `/`; `/help…` and `/suggestions` are `sitePage`s, see "Customer support"), `matchup`, `roster`, `players`, `draft_room`, plus the League tabs in
`shell/navigation.js#LEAGUE_TABS`, which all render `League` with a different `initialTab`. Styling is **Tailwind 3.4.17, built with the app**
(B2, 2026-12-05: `tailwind.config.js`, `postcss.config.js`, `src/tailwind.css` imported after `index.css`). Default theme,
no `@apply` so far. Only classes written out in full in `index.html` or `src/**/*.{js,jsx}` are built: never put a class
name together from pieces at run time (`bg-${color}-500`), or it will have no style. Before, the Play CDN script compiled
classes in the browser on every load.

### Player headshots

Players and Roster rows show the feed's `player_image` (`https://assets.leaguestat.com/pwhl/240x240/<id>.jpg`, stored
on `pwhl_players` by the sync) through `ui/PlayerHeadshot.jsx`: https only, lazy, initials when missing or broken
(CEO, 2026-12-03). `PlayerRow` takes `image` ('' = initials) and `lead`, an action left of the headshot — on Players
the "+" (Add / Claim) once the league has drafted; `StatTable` has the same as `renderLead`.

### Roster slot pills and the move tray

CEO, 2026-12-03, ESPN-style. Each Roster row starts with a slot pill (`roster/SlotPill.jsx`): F / D / G for a starter
slot, **BE** for the bench. Today and later: a pill button that opens the move tray; a locked player (game started
or final) gets a greyed pill with a lock, and a tap toasts the reason; past days show the label as plain text. The tray
(`roster/MoveSheet.jsx`) puts the player being moved on top (Ink pill), then every place she can go as a row with its
own pill — tap that pill to move. A starter: bench players of her position (swap) and an open bench spot. A bench
player: the starter slots of her position, empty or filled. An empty slot's pill lists the bench players who fit.
All moves still go through `movePlayer` / `handleMoveToBench` / `handleSwapFromSelect`. Never word an option
"Swap with <name>".

### Team logos

Plan: CEO, 2026-12-01. The manager edits the team name and logo from **Roster → pencil** (`roster/EditTeamSheet.jsx`).
League info no longer has a My team form. The logo is one field on the team doc:
`null` (initials) · `{ type: 'preset', id, color }` · `{ type: 'image', url, path, source: 'upload' | 'link' }`.

- **Presets**: 12 lucide icons × 6 colours (`ui/teamLogoPresets.js`). Nothing is stored except the id and colour.
- **Only the server stores an image** (safety checks, CEO 2026-12-04; PRD in Drive `02 Product Specs`, issues #124–#128).
  Uploads: the browser crops and resizes to 256×256 (`services/teamLogo.js`; files of 10 MB or less) and sends the
  bytes to the `uploadTeamLogo` callable. Web links: `importTeamLogo` fetches the image — never hot-linked; https only,
  refuses private and loopback addresses (each redirect checked again), stops at 5 MB or 8 s. Both then run
  `saveCheckedLogo`: re-encode to our own 256×256 WebP (sharp) → **image safety check** → store under
  `team-logos/{uid}/…` → set `team.logo`.
- **Image safety check** (`checkImageSafety`): Cloud Vision SafeSearch over REST with the Functions service account
  (the Cloud Vision API must be enabled in the project). Refuses adult, violence or medical at LIKELY or higher, racy
  only at VERY_LIKELY (`BLOCK_AT`; racy limit awaits the CEO, #128). A refused image is **never stored**; one
  `logo_rejections` doc records uid, league, team, source, ratings and a SHA-256 — no image, no URL. **Fail closed:**
  if Vision errors, has no token or takes over 5 s, the image is refused ("Try again later"). Never add a path that
  stores a logo without this check. The Functions emulator has no Vision access, so there the check is skipped with
  a warning; `test-team-logos.js` stubs Vision's answers through the real parser instead.
- **Rescan** (`rescanTeamLogos`, admin; Admin console → Team names and logos → "Check logos"; issue #126): runs the check
  once over every stored image logo. Run it **once after the first deploy of the check** — logos saved before
  2026-12-04 never had one. Refused → logo `null`, file deleted, `logo_rejections` (`source: 'rescan'`). A logo whose
  check fails is left and counted "not checked"; run again. A second run changes nothing.
- **Reports** (issue #127; Apple App Review 1.2 needs a way to report): League info → "Report or hide"
  (`league/ReportSheet.jsx`, see "Names, reports and hiding") → `reportTeamLogo` (members only; not your own team;
  icons and initials can't be reported). One `logo_reports` doc per logo file, `reporters` uids + `reportCount`, a
  member counts once; a new reporter opens a kept report again. Admin console → Logo reports
  (`admin/LogoReportsCard.jsx`, open reports, live) → `resolveLogoReport` (admin): **Reset** sets the logo to `null` only
  if the team still shows the reported file, **Keep** closes it. `logo_reports` is admin read, server write.
  Blocking an abusive user (also Apple 1.2) is not built yet.
- **Attempt limit**: 10 logo attempts (uploads and links together) per user per hour, in `logo_attempts/{uid}`,
  counted before the fetch and the check.
- **Cleanup**: `onTeamLogoChanged` deletes the old file when the logo changes or the team is deleted. This
  includes `deleteLeague`'s recursive delete, so the bucket holds one file per team.
- **Rules**:
  - `storage.rules`: signed-in users may read `team-logos/`; **nobody writes from the browser** (since 2026-12-04;
    before, a manager uploaded straight to their own folder, so no check could run before the league saw the image).
  - `firestore.rules#validLogo`: the browser may set only `null` or a preset. An `image` logo is set by the server.
    A team name must be 1–30 characters. `logo_rejections` and `logo_reports` are admin read; `logo_attempts` has no rule (server only).
  - The commissioner and admins can still change any team, for example to reset an offensive logo.
- **Display**: `ui/TeamAvatar` takes `logo` on every screen; an image that fails to load shows initials. A new
  screen with a team avatar must pass `logo`.
- **Limits**: keep `MAX_STORED_BYTES` (functions) and `MAX_LOGO_STORED_BYTES` (browser) in step.
- **Deploy order** for a change here: functions → hosting → rules, or uploads fail in between.

### Names, reports and hiding (issue #130)

CEO, 2026-12-04. Apple App Review 1.2 (filter, report, block) for the parts of the app other members see.

- **Names are saved only by the server**, after the name filter `functions/nameSafety.js#nameProblem`: callables
  `setTeamName` (owner, commissioner, admin; 1–30) and `setLeagueName` (commissioner, admin; 1–60) in
  `functions/teamNames.js`. `firestore.rules` refuses a browser write of `teamName` or the league `name`.
  `createLeague` / `joinLeague` run the same filter and quietly use the default ("My PWHL League", "My Team").
- **The filter**: `functions/data/blockedNames.json` (English and French). `anywhere` terms match inside the name
  after lower case, accents removed, digit/symbol swaps and spacing removed; `word` terms match whole words only.
  Contact details (email, link, 7+ digits) are refused too. **Never move a short word to `anywhere`**: "pute" is in
  "computer", "nique" in "unique", "rape" in "grape". `test-name-safety.js` holds the normal names that must pass
  (all PWHL teams, "Scunthorpe", "Penalty Kill") — add one there with every list change.
- **Report** (League info → "Report or hide", `league/ReportSheet.jsx`): a team's name, its logo, or the league's name
  (not your own). `name_reports` (one doc per name, like `logo_reports`); Admin console → Name reports → Reset (default
  name "Team N" = place among the league's teams by id, or "My PWHL League") or Keep. "Check names"
  (`rescanNames`, admin) resets names saved before the filter; run it once after the first deploy. It runs a
  **preview** first (`{ preview: true }`, writes nothing), shows old → new names in the log, and resets only after a
  confirm. Each reset keeps the old name in `name_resets` (admin read, server write), to undo a wrong reset by hand.
- **Hide** a team for yourself: `fantasy_leagues/{id}/hidden_teams/{uid}` `{ teamIds, updatedAt }` (own doc, members,
  ≤ 20). `hooks/useHiddenTeams.js#useMaskedTeams` shows a hidden team as "Team N" with initials on League, Matchup,
  Draft room, Players and the Home card. Ids, owners and rosters are unchanged — mask for display only, never write a
  masked team back. A new screen that lists teams should use `useMaskedTeams`.
- **Trade-offer limit**: `MAX_TRADE_OFFERS_PER_DAY` (5) to the same team in 24 real hours (`trades.createdAt`),
  in `submitTradeProposal`.
- Not built: leaving a league (there is no leave path at any stage; the commissioner can remove a team before the
  draft is scheduled), and published contact details for reports (growth-monetization).

### Team owner names

CEO, 2026-12-04. Every manager gives a **first and last name** to create or join a league (Get Started, "Your name";
prefilled from the last names used on this device, else the account's display name). `createLeague` / `joinLeague`
refuse without them (`functions/teamNames.js#cleanOwnerName`) and store `ownerFirstName` / `ownerLastName` on the team.
**No backfill**: older teams have none until the commissioner enters one in LM Tools → Teams → pencil
(`league/OwnerNameSheet.jsx` → `setTeamOwnerName`, commissioner or admin). `firestore.rules#validTeamProfile` refuses a
browser write of either field.

- Personal names use `nameSafety.personNameProblem`, not the team-name filter: letters (any alphabet), spaces, `-`, `'`,
  `.` only; blocked terms match **whole words** only, with `REAL_NAMES` allowed ("Dick", "Dyke"). The team-name filter
  refuses real names such as "Dick" and "Shitara".
- Shown with `services/ownerName.js#ownerFullName` under the team name: Roster header, League info teams, Standings,
  Matchup scoreboard, team roster tray, LM Tools teams, Draft room order list and pick strip. Not yet on the Home card,
  Schedule, Moves or Activity. A hidden team (`maskTeams`) shows no owner name.
- Deploy order: **hosting first, then functions** — an old browser calling the new `joinLeague` without names is refused.

### Customer support, help centre and suggestions

CEO, 2026-12-04. Content structure from ESPN, Yahoo, Sleeper, Fleaflicker and CBS help centres (research 2026-12-04).

- **Help centre, "Fantasy Hockey 101"** (`help/HelpCenter.jsx`, content `help/helpContent.js`): `/help`, `/help/<section>`,
  `/help/<section>/<article>`. **Public** (it answers "I can't sign in"). Search, topics, popular questions, "Was this
  helpful?" (analytics only), "More in …", breadcrumbs (`ui/Breadcrumbs.jsx`) back to the help home; the logo still goes
  Home. Static content, no Firestore reads. **Every rule in an article must match the code** — change the article with
  the rule (default scoring, roster slots, 48 h waivers, trade review, playoff sizes are all written there).
- **Routing:** `App.jsx#parseSitePath` → `sitePage` (`help` | `suggestions`), outside any league: no tab bar, no league
  switcher. Signed out, `/help…` stays and `/suggestions` goes to `/`. A cold load of `/admin-console` opens the console
  (the URL-sync effect runs before the parser, so `isAdminView` starts from the URL).
- **Contact support** (`support/ContactSupportSheet.jsx`): a tray, signed in only, from the account sheet, Home's footer
  and the help pages. Topic (8 categories, `SUPPORT_CATEGORIES` — one copy each side) + message (10–2000) →
  `submitSupportRequest` (5 an hour, `support_limits/{uid}`). Stores uid, email, page, active league, user agent.
  "Your messages" lists the manager's own requests and the staff reply (rules: own uid only).
- **Admin console → Customer Support** (`admin/SupportRequests.jsx`, `admin/SuggestionsAdmin.jsx`): Requests (Open,
  oldest first / Resolved, newest 50; filter by topic) → Resolve with an optional reply the manager sees, or Reopen.
  The workflow is deliberately simple (open → resolved); extend it there.
- **Suggestions** (`/suggestions`, `suggestions/Suggestions.jsx`; UserVoice model): every signed-in user sees the board,
  votes (one per idea, can be taken back) and posts ideas (8–90 title, ≤ 1000 details, 5 a day, the author's vote
  included, author never shown). Text goes through `nameSafety.textProblem` (word by word — never squash a sentence;
  links and contact details refused). Votes: `suggestions/{id}/votes/{uid}` (server only) + `suggestion_votes/{uid}`
  `{ ids }` (own read) so the board needs one read for "my votes".
- **Duplicates ("bundling")**: `functions/suggestionMatch.js` (browser copy `src/services/suggestionMatch.js` — keep in
  step, `test-customer-support.js` compares them): stop words, hockey synonyms (goaltender → goalie, "on the clock" →
  pick), simple stems, title overlap blended with details. ≥ 0.3 shows "Similar ideas — vote instead?" while typing;
  ≥ 0.5 makes `submitSuggestion` answer `{ duplicates }` instead of posting, unless `force` ("Post mine anyway").
  Staff see "likely duplicate" flags and **merge** (`mergeSuggestion`): the duplicate becomes `merged` (hidden), its
  voters join the kept idea once each, the kept idea lists the merged titles. Staff also set status (Open, Under review,
  Planned, In progress, Done, Not planned) and a public response, or **remove** (text blanked; original kept in
  `suggestion_removals`, staff read). Add a synonym to both copies when a real duplicate slips through.
- **AI team:** `.claude/agents/customer-support.md`, `/triage-support`, read-only report `scripts/supportInbox.js`
  (prints uids, never emails; `--prod` needs Application Default Credentials).
- Not built: email or push notice to staff when a request arrives, comments on ideas, reporting an idea (staff remove),
  and an AI first-reply.

### Home PWHL schedule

`home/ScheduleSection.jsx` (CEO, 2026-12-02), between the league cards and News, public. Rules in
`src/services/pwhlSchedule.js` (pure; `test-pwhl-schedule.js`): `pwhl_games` from today (Pacific) on, today's finished
games kept until the day ends, ordered by start time (`GameDateISO8601`, shown in the viewer's time zone), 12 at most,
TBD dates left out. Status follows Matchup: `'2'` live, `'3'` final (unofficial), `'4'` final; today's score, period and
clock come from `live_state/current` (only when its `date` is the game's day). A card opens the tray (`home/GameSheet.jsx`):
teams, time or score, venue, broadcasters, tickets and calendar links (https only, new tab), and for a started game
shots, goals and goalies from `game_box_scores/{id}` (`boxSummary`). **Goals** (2026-12-08, ESPN style): one row per goal,
grouped by period — time, team, scorer, PPG/SHG/ENG/PS, the score after it (away–home), assists below
(`pwhlSchedule.js#goalTimeline`). The live poller stores `goals` (`boxScore.js#scoringPlays`; not in the stat hash) on every
poll; a box score saved before that has none and shows the old scorer list. It uses the real clock, never the simulated date.

**Tabs and Matchup (CEO, 2026-12-09).** A started game's tray has tabs under the score: **Gamecast** (shots, goal rows,
goalies, venue, tickets) · **<away>** · **<home>**. A team tab lists that side's goalie(s) who played, then every skater in
the lineup, with the stats that score and their fantasy points, best first (`pwhlSchedule.js#teamFantasyRows`). Points use
the league's scoring when the tray is opened from Matchup (`scoringSettings` prop), else the default; the box score's
position gives the defence bonus. `scoring.js#boxPlayerPoints` is a browser copy of `boxScore.js` scoreSkater/scoreGoalie —
**keep in step** (`test-game-tray.js` compares them). Matchup's games list opens the same tray (`GameCard` is a button);
the card's state wins over the feed's, so a simulation never shows a later game's result.

**Live player rows (CEO, 2026-12-09).** On Roster and Matchup, a player whose game is live (status `'2'` in
`live_state/current`, for that day only: `pwhlSchedule.js#liveGameTag`) shows "LIVE · P2 12:34" (`ui/LiveGameTag.jsx`)
on the second line and her stats on a third line (`PlayerRow` `detail`), so a phone does not cut them off. Every day's
stat line on both screens is `scoring.js#scoringStatLine`: only the stats the league scores (PPP and SHP included; PIM
never by default). Matchup's old line read `shotsOnGoal`/`blockedShots`, keys `daily_game_stats` does not have, so it
never showed shots or blocks.

**Public reads** (`firestore.rules`, `test-public-home.js`): signed out, a visitor may `get` single docs from
`pwhl_games`, `pwhl_teams`, `live_state`, `game_box_scores`, `news_items`, and `list` only `pwhl_games` and
`news_items` with a limit of 50 or less. Everything else (players, seasons, leagues, users) still needs sign-in.
A new signed-out read must fit these rules; keep the limit on every list query.

### Home news

`functions/news.js` (CEO, 2026-12-02). `newsSyncScheduled` (every 30 min) and the admin `runNewsSync` callable (Admin Console → News → Refresh news) read RSS
feeds and write `news_items/{id}` (id = sha1 of the link): title, link, source, date, image — **never article text**.
Sources: The IX Sports' PWHL feed (all items) and Daily Faceoff's main feed (only items matching `PWHL_RE`: the league or
a team name — add a new team there). The PWHL site has no RSS; Google News is not used.

- A link must be https on the source's own host; an image must be https on its image hosts, else none. Titles are plain text.
- **Small pictures** (2026-12-05): each article's image is fetched once (redirects refused, 15 MB, 8 s), re-encoded to a
  240×168 WebP and stored at `news-thumbs/{id}.webp` with a download token (works signed out; no Storage rule needed).
  Fields `thumbUrl`, `thumbPath`, `thumbFrom` (the original it was made from). Feed articles first, then kept articles
  that left their feed (newest first). At most 20 a run; a failure is tried
  next run, and the app shows the original meanwhile. A pruned item's file is deleted. Daily Faceoff's feed gives
  only its 2560 px photo (~470 KB) for an 80×56 row.
- A feed that fails or parses to nothing keeps its old items; status per source in `news_sources/{key}` (admin read).
- Pruned to 30 days and the newest 60. `news_items` is public (single items, lists of 50 at most), written only by the server.
- `home/NewsSection.jsx` lists the newest 15 under the league cards; each row opens the article in a new tab
  (`noopener noreferrer`). With no news, the section is hidden. Times use the real clock (news is real-world).

### Error reporting (issue #19)

CEO, 2026-12-08. App and server errors both go to **Google Cloud Error Reporting** (Cloud console → Error Reporting,
project `pwhl-fantasy-mobile-26`), which groups them, counts affected users and sends the project's error emails.

- **App:** `src/services/errorReporting.js`. `main.jsx` installs it before any other app code: uncaught errors
  (`window.onerror`) and unhandled promise rejections. `components/ErrorBoundary.jsx` catches a render error, reports it
  with the component stack and shows "Something went wrong" + Retry (a reload; after a deploy, a stale screen chunk is the
  usual cause). One boundary wraps the providers (`main.jsx`); each screen area in `App.jsx` has its own, reset by
  `errorScreen` (and the league id), so the header still works and another screen recovers. `App.jsx` sets the context
  (`setErrorContext`: uid, screen, league id). The start-up failure card reports too.
- **What a report holds:** error name, message, stack, component stack, source, screen, league id, uid, page path (no
  query), user agent, app version (`VITE_APP_VERSION`, the git commit, `-dirty` for a build with uncommitted changes;
  `vite.config.js`). **Ids only**; the server replaces emails in error text with `[email]` and strips query strings from
  stack URLs. The uid is what the browser says, not checked.
- **Limits:** the browser sends at most 10 reports a page load, the same error once, and ignores extension errors,
  ResizeObserver notices and cross-origin "Script error.". The reporter imports no Firebase code, so it works when the
  app's own code failed to load. On localhost nothing is sent; `?emulator` mode sends to the Functions emulator;
  `?errorDebug` logs `[error-report]` to the console instead.
- **Server:** `reportClientError` (`functions/clientErrors.js`, HTTP, Hosting rewrite `/api/client-error` before the `**`
  rewrite). Open to signed-out visitors; body ≤ 16 KB, fields cut to fixed sizes, 20 reports a minute per address per
  instance, `maxInstances: 3`, always answers 204. It writes one Cloud Logging entry with the `ReportedErrorEvent` type
  and `serviceContext.service = 'web-app'` through `logger.write` — **not** `logger.error`, which appends the server's
  own stack to the message and spoils the grouping. Nothing is stored in Firestore.
- **Functions' own errors** (thrown, or logged with a stack) reach Error Reporting without any code.
- **Stacks are minified** in production (`index-XXXX.js:1:2345`): the screen, the component stack and the message are
  the clues. No source maps are published.
- **Alerts to the CEO** are a console setting, not code: Error Reporting → Configure notifications → an email channel.
- Deploy order: functions, then hosting (the rewrite needs the function).

### Product analytics

`src/services/analytics.js` wraps Firebase Analytics (GA4). Call `track(name, params)`; it never throws, does
nothing when Analytics is not enabled or the manager opted out (account menu → "Usage data"), and on localhost
only logs `[analytics] …` to the console unless `?analyticsDebug` is in the URL. **Params carry ids only — never
names, emails or free text.** Events: `sign_up`, `login`, `league_create`, `league_join`, `draft_pick`,
`lineup_change`, `add_drop`, `waiver_claim`, `trade_propose`, `trade_accept`/`trade_reject`, `matchup_view`, and on Home
`home_view` (`league_count`, once per visit after the list loads), `home_card_tap` (`league_id`, `target` = the tab
opened, `join_or_create`, `create_account` or `sign_in`, `stage`), `news_open` (`article_id`, `source`, `position`) and
`schedule_game_open` (`game_id`, `state`). `home_view` also carries `signed_in`.
Support and help: `support_request` (`category`), `suggestion_post`, `suggestion_vote` / `suggestion_unvote`
(`suggestion_id`), `suggestion_new_open`, `help_article_view`, `help_article_feedback` (`article_id`, `helpful`).
Service-level events are logged in `leagueService.js` after the write succeeds, so every screen that calls the
service is covered. As of 2026-11-28 Google Analytics is **not yet enabled** for the project (no `measurementId`);
events queue locally and are dropped until it is.

## Conventions and gotchas

- **`season_id` is stored inconsistently as both string and number.** Every query uses
  `where('season_id', 'in', [String(id), Number(id)])`. Follow that pattern or you will silently get zero results.
- **Positions are normalized to exactly `F` / `D` / `G`.** `normalizePosition()` is duplicated in **five**
  places — `src/contexts/DataContext.jsx`, `src/services/statsEngine.js`, `src/services/pwhlService.js`,
  `functions/dailyGameStats.js`, and `functions/index.js:1882`. Change all of them together. Note
  `functions/index.js` *also* imports the `dailyGameStats` copy as `normPos` (line 6) while defining its own,
  so check which one a given call site uses.
- **Player IDs are strings.** Sources vary between `player_id` and `id`; normalize with `String()` and dedupe
  (duplicate player records exist — hence `scripts/mergeDuplicates.js`).
- Roles (`users/{uid}.role`): `user`, `support`, `admin`. `support` (CEO, 2026-12-04) opens the Admin console with only
  **Data** and **Customer Support**; `AuthContext` exposes `role` and `isStaff` (admin or support). The same check is
  `firestore.rules#isSupportStaff` and `functions/support.js#requireStaff` — keep the three in step. Admins set roles in
  Admin console → Users.
- Admin access: `AuthContext` grants admin to the hardcoded email `justinemerick79@gmail.com`, otherwise
  checks `users/{uid}.role === 'admin'`.
- The Firebase web config in `src/firebase.js` is intentionally committed — those are public client
  identifiers; access control lives in `firestore.rules`.

### Linting

`eslint.config.js` defines four environments; match new files to the right one:

| Pattern | Environment |
|---|---|
| `src/**/*.{js,jsx}` | browser globals, ESM, JSX, React hooks + refresh rules |
| `src/contexts/**` | as above, but `react-refresh/only-export-components` off (see below) |
| `*.js` (root), `scripts/**/*.js` | Node globals, ESM — run under `npx tsx` / `node` |
| `functions/**/*.js`, `**/*.cjs` | Node globals, **CommonJS** |
| `dist`, `dist-ssr`, `scratch`, `node_modules` | ignored |

Getting this wrong is what previously made lint unusable: browser globals were applied to every file, so the
Node scripts produced a flood of spurious `'process' is not defined`. `no-unused-vars` is tuned project-wide
to allow an unused `catch (e)` binding and `_`-prefixed parameters.

**`npm run lint` reports 6 findings, down from 415, and all 6 are accepted (below). Treat lint as a clean
gate: any new finding is yours.** Every other rule is at zero, and several mean a real bug if they fire —
`no-undef` (a `ReferenceError` waiting to happen), `react-hooks/rules-of-hooks` (hook-order corruption),
`react-hooks/refs` (impure render), `react-hooks/immutability` (use before declaration),
`react-hooks/exhaustive-deps` (stale closure).

**The 6 `set-state-in-effect` findings are accepted, not outstanding.** They are all the fetch-in-effect
pattern — setting a loading flag before an `await`, or calling a function that does. The rule's prescribed
fix is to stop fetching in effects, which needs a data-fetching library (TanStack Query/SWR) or React 19
`use()` + Suspense; there is no local edit that satisfies it. Do not scatter `eslint-disable` lines to
lower the number, and do not "fix" one of these in isolation. If a fetching library is ever adopted, these
are the call sites to migrate: `App.jsx`, `Matchup.jsx` (2), `Players.jsx` (2),
`PlayerCardModal.jsx`. (Roster's left the list when it moved to listeners, 2026-12-04.)

**Do not grow this list.** A refresh indicator was briefly added to Matchup as a flag set inside its effect,
taking the count to 9; it was reworked into derived state instead (see below) to keep the gate at 8 (now 6). When new
work seems to need a loading flag in an effect, derive it from a stamp rather than adding to this group.

`react-refresh/only-export-components` is switched off for `src/contexts/**`. Those files pair a provider
component with its consumer hook, which is the standard context idiom; the rule only affects Fast Refresh
ergonomics in dev. Satisfying it properly would mean splitting each context into three files (context
object / provider / hook) and updating 14 import sites.

### Keeping exhaustive-deps at zero

Effects that call a function defined in the component body need that function wrapped in `useCallback`,
otherwise listing it as a dep re-runs the effect every render. `App.jsx`, `DraftRoom.jsx`, `League.jsx` and
`Players.jsx` all follow this shape now.

Two things that bit during that work, worth repeating:

- **Let the rule report the closure set.** Wrap a new callback with `[]` first and read what the rule says
  is missing, rather than inferring it. That caught `getTopAvailablePlayer` reading `activeSeasonId`, which
  its own comment implied it did not.
- **Order matters once a function becomes a `useCallback`.** A `const` cannot be referenced above its
  declaration, so `handleSetActiveLeague` had to move above `fetchUserLeagues`. A hoisted `function`
  declaration hides this until you convert it.

Before adding a dep, check it cannot loop: either the effect never writes that value, or a guard stops the
second pass. `Matchup.jsx`'s date-sync effect depends on `selectedMatchupDate`, which it sets — the
`lastSimDateStrRef` / `lastLeagueIdRef` guards are what make that safe, so do not remove them.

### Mirroring Firestore data into state

Several screens have the same latent bug shape: state fetched for league A is still in state when
`activeLeagueId` has already become B, so the UI serves the previous league's data until the new read
lands — and if the new read finds nothing, it serves it indefinitely. `TimeTravelContext` (and, until its removal on 2026-11-30, `LeagueHub`) stamps the
fetched data with the league it came from and derive the exposed values, discarding anything that does not
match the active league; copy that shape rather than resetting state in a guard clause.

Two things that shape carries with it (see `LeagueHub.jsx` in git history before 2026-11-30): write **every** field on each fetch
(assigning only when found is what let a stale value persist indefinitely), and stamp the attempt in the
`catch` too — otherwise a derived "still loading" flag never clears. Clearing stale data also means a
selected-but-unloaded league needs its own loading state, distinct from "nothing selected".

Prefer deriving over mirroring: `Matchup.jsx`'s `seasonWeeks` is a `useMemo` over the season doc, not an
effect that copies into state. The same stamp trick also covers "is this view refreshing?": `Matchup.jsx`
builds a `matchupDataKey` from league + date + week, the fetch stamps `loadedMatchupKey` in its `finally`
(after the awaits, so it is not a synchronous setState in the effect body), and the indicator is derived as
`loadedMatchupKey !== matchupDataKey`. Stamping in `finally` matters: on `catch` alone a failed load would
leave the indicator spinning forever. Similarly `Players.jsx` derives `effectiveStatViewMode` during render
instead of correcting `statViewMode` in an effect.

When a component needs to bail out early, the guard must sit **below every hook call**, with the effect
itself bailing internally. `PlayerCardModal.jsx` is the worked example of this shape.

**`no-undef` in `src/` indicates a real `ReferenceError`, not lint noise.** Treat any occurrence as a bug.

All known cases are fixed: three missing imports (`useMemo`, `updateDoc`,
`generateSeasonProjectionsClient`), and `League.jsx`'s propose-trade modal, where the JSX referenced a
non-existent `submittingTrade` (the state is `tradeSubmitting`) and called a `handleProposeTrade` that was
never written.

### Scripts

`scripts/importDraftData.js` and `scripts/mergeDuplicates.js` are one-off maintenance scripts.
`scripts/wipeLeagues.js` is an abandoned 12-line stub — it has no logic and carries a stale Firebase config
from a different project (messagingSenderId `148303038668`, not this project's `502197146749`); it does
nothing if run, and is a deletion candidate. `functions/testDates.js` and `functions/checkRosterDateBug.js` are date-bug investigation scratch,
not part of the deployed bundle. `scratch/` is gitignored.
