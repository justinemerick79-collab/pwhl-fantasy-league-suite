# UI audit — App shell, landing, sign-in, Get Started (App.jsx, AuthModal.jsx, GetStarted.jsx, index.html, index.css, main.jsx)

Read-only code audit against the `pwhl-ui-design` skill, 2026-12-01, commit `17e7136`. Line numbers are as of that commit. Not checked in a browser unless stated. Plan and priorities: [../README.md](../README.md).

Shell UI audit: App.jsx, AuthModal.jsx, GetStarted.jsx, index.html, index.css and main.jsx. All read in full; no files changed.

**Two bugs to fix before any restyle:**
- **Sign-in card has no padding.** `src/components/AuthModal.jsx:53` uses `p-6.5` and `:58` uses `top-4.5 right-4.5`. Tailwind v3 from the CDN has no 4.5 or 6.5 step, so the card renders with no padding and the close X is not placed in the corner.
- **Top bar overflows at 375 px.** `src/App.jsx:434–563` adds up to about 476 px: `px-6` + logo and two-line wordmark + league switcher (`max-w-[160px]` with no `min-w-0`) + settings + avatar. `body { overflow-x:hidden }` (`src/index.css:39`) hides the overflow, so the avatar or switcher is cut off. It does not scroll.

## Inventory

| Screen / section | file:line | Shows | Primary action | Pattern to use |
|---|---|---|---|---|
| Simulation bar (admin) | App.jsx:391–431 | Sim label, season, simulated date, +1 Day / Skip to Week End / Sync Stats / Deactivate | +1 Day | "Admin and simulation UI" (may stay dense, must not wrap badly on mobile). Needs ConfirmSheet + Toast |
| Top bar: brand | App.jsx:434–452 | "PW" square, "PWHL Fantasy", "League Suite" | Go home | New shared component needed: AppHeader (mark only, Open decision 4) |
| League switcher | App.jsx:454–499 | League name, menu of leagues, "Create or Join a League", "League Selector" | Change league | New shared component needed: Sheet / Menu (bottom sheet on mobile) |
| Settings icon | App.jsx:504–512 | Gear opens League → settings | Open League settings | Folds into bottom TabBar "League" / "More" |
| Account menu | App.jsx:513–553 | Email, Admin Console, Usage data on/off, Sign Out | Sign out | Sheet / Menu; Toggle row; later "Delete account" (Apple 5.1.1(v)) |
| Log in (header, signed out) | App.jsx:554–561 | Button | Log in | Button (primary) |
| Tab bar | App.jsx:565–590 | Matchup, Roster, Players, Standings, Transactions (top, scrolls sideways) | Switch tab | mobile-and-native §Navigation: bottom TabBar, Matchup · Roster · Players · League · More |
| Signed-out landing | App.jsx:592–639 | Eyebrow, H1, hero paragraph, 2 buttons, 3 feature blurbs | Create account | Minimal copy: logo + ≤1 line + buttons. Splash/Landing (unique) |
| Admin view | App.jsx:642 | AdminPanel | n/a | Out of scope |
| Leagues loading | App.jsx:647–648 | "Loading leagues..." pulsing text | none | Shared LoadingState / skeleton |
| Get Started | App.jsx:645–656 + GetStarted.jsx:93–174 | Title, subtitle, Back link, Join card (code input), Create card (team count) | Join (code) / Create | "League lifecycle → No league": title "Join or start a league", one screen, Join primary |
| League routing | App.jsx:659–681 | Tab content in `main` | n/a | Shell container; needs safe-area bottom padding for TabBar |
| Auth modal | AuthModal.jsx:47–133 | Shield icon, title, error, email, password, submit, OR, Google, mode toggle | Sign in / Sign up | Sheet (bottom sheet on mobile) + Button; room for Sign in with Apple |
| Init error card | main.jsx:48–61 | Red card, "App Initialization Failed", raw message, stack trace | none | Shared ErrorState (title, ≤12 words, Reload) |
| Page document | index.html:1–14 | viewport, title, Tailwind CDN, favicon | n/a | mobile §Safe areas |
| Tokens + classes | index.css:1–382 | `:root` tokens, btn, input, modal, table, badge, tabs | n/a | design-tokens.md |

## Findings

| ID | file:line | Element | Problem | Rule | Fix | Size | Pri |
|---|---|---|---|---|---|---|---|
| SH-01 | AuthModal.jsx:53, 58 | Auth card padding, close X | `p-6.5`, `top-4.5`, `right-4.5` do not exist in Tailwind v3, so there is no padding and the X is not in the corner | tokens §Spacing | `p-6` and `top-2 right-2`, with the X as a 44 px button | S | P1 |
| SH-02 | App.jsx:434–563 | Top nav | About 476 px wide at 375; the end is clipped; `px-6` | 11, mobile §Layout | `px-4`; drop the "League Suite" line; wordmark `hidden sm:block`; switcher `min-w-0 flex-1`; gear moves to TabBar | M | P1 |
| SH-03 | App.jsx:566–590 | Tab bar | Top bar with sideways scroll. `justify-center` inside `overflow-x-auto` makes the first tabs unreachable once they overflow (5 tabs × `px-5` ≈ 470 px) | mobile §Navigation, 11 | Bottom TabBar `fixed bottom-0 inset-x-0`: Matchup · Roster · Players · League · More, icons + 12 px labels, ≥44 px, safe-area padding | L | P1 |
| SH-04 | App.jsx:566 | Tab bar hidden on settings/manager/draft_room | Leaves no visible way back except the logo | mobile §Navigation (back control) | Keep the TabBar on every league screen; draft room gets a visible back/close | S | P1 |
| SH-05 | index.html:6 | viewport | No `viewport-fit=cover`; no safe-area handling anywhere | mobile §Safe areas | `width=device-width, initial-scale=1, viewport-fit=cover`; nav `pt-[env(safe-area-inset-top)]`; TabBar `pb-[env(safe-area-inset-bottom)]` | S | P1 |
| SH-06 | index.css:38; App.jsx:389, 646 | Full-height layouts | `min-height:100vh`, `min-h-screen`, `min-h-[80vh]` | mobile §Safe areas 3 | `min-h-[100dvh]` | S | P2 |
| SH-07 | index.css:139; AuthModal.jsx:81–98; GetStarted.jsx:90 | Inputs | 14.4 px / 14 px text, so iOS zooms on focus | mobile §Forms | `.input-field` font-size 16px; GetStarted `fieldClass` `text-base` | S | P1 |
| SH-08 | AuthModal.jsx:81–98 | Email, password | Placeholder only, no visible label; no `autoComplete` | 9, mobile §Forms | `<label>` Email / Password; `autoComplete="email"` and `current-password` / `new-password` | S | P2 |
| SH-09 | AuthModal.jsx:57–62 | Close X | Icon-only; no `aria-label`; 20 px target | 2, 9 | `aria-label="Close"`, `p-3` (44 px) | S | P1 |
| SH-10 | App.jsx:505–511 | Settings gear | 32 px; uses `title` and no `aria-label`; `text-slate-400` icon | 2, 9 | Move to TabBar; if it stays: `w-11 h-11`, `aria-label="League settings"` | S | P2 |
| SH-11 | App.jsx:515–520 | Avatar button | 32 px; no `aria-label`; `aria-expanded` missing | 2, 9 | `w-11 h-11`, `aria-label="Account"`, `aria-haspopup`, `aria-expanded` | S | P1 |
| SH-12 | App.jsx:457–463, 469–495, 529–549 | Switcher button and all menu items (7) | `py-1.5`/`py-2` + `text-xs` gives about 28–32 px rows | 2 | Menu rows `min-h-[44px] text-sm`; switcher `min-h-[44px]` | S | P1 |
| SH-13 | App.jsx:465, 522 | Both dropdown menus | No outside-tap or Escape close; absolute menus on mobile; both can be open together | mobile §Modals | Shared Sheet (bottom sheet <md, popover ≥md) with backdrop and Escape; one at a time | M | P2 |
| SH-14 | App.jsx:413–428 | 4 sim buttons | `text-[10px]`, `py-1.5` (about 26 px); 4 buttons + 2 text blocks wrap to 3 rows at 375 | 1, 2 (admin may stay dense, but must be usable) | `text-xs min-h-[44px]`; on mobile, 2 icon buttons + an overflow menu | M | P3 |
| SH-15 | App.jsx:100, 145, 160, 168, 180, 187, 262, 306 (8 `alert`) + 152 (`confirm`) | Feedback | Browser dialogs | 7 | Toast for success (160, 180); inline error banner for failures; ConfirmSheet "Deactivate simulation" for 152; timeout (262, 306) becomes an ErrorState card with Retry | M | P1 |
| SH-16 | App.jsx:198 | Timeout message | 41 words, developer text with key shortcuts, shown to managers | Minimal copy (errors ≤12 words) | "Can't reach the server. Reload to try again." + Reload button | S | P1 |
| SH-17 | App.jsx:389, 392, 426, 434, 441, 459, 466, 467, 479, 488, 517, 523, 524, 557, 567, 582, 608, 614 (17 `style={{}}`); GetStarted.jsx:111, 128, 138, 145, 157, 167 (6, 4 hex `#E5E5E3`, 2 hex `#4A5568`) | Inline styles / hex | Rule 4. The `#4A5568` buttons are the **old slate brand**, so Join/Create are not Ultramarine | 4, Brand | Use `bg-[var(--bg-app)]` / `border-[var(--border-primary)]` / `.btn-primary`; Join and Create get `.btn-primary` | M | P1 (GetStarted buttons) / P2 (rest) |
| SH-18 | AuthModal.jsx:104 | Submit button | `bg-slate-700`, not the brand | Brand | `.btn-primary w-full min-h-[44px]` | S | P1 |
| SH-19 | App.jsx:531 | Admin Console active state | `bg-slate-700` selected state | Brand (selected = Ultramarine tint) | `bg-[var(--brand-primary-tint)] text-[var(--brand-primary-hover)]` | S | P3 |
| SH-20 | App.jsx:472, 507 | Selected league row, active gear | Slate selected state, not brand | Brand | Selected row uses brand tint + check in `--brand-primary` | S | P2 |
| SH-21 | App.jsx:581 | Tab labels | Inactive `text-slate-400` fails AA (2.6:1); `hover:` only | Accessibility contrast | Inactive `text-slate-500`, active `text-[var(--brand-primary)]` | S | P2 |
| SH-22 | App.jsx:394, 448, 467, 524 / 596, 625, 630, 635 / AuthModal.jsx:112 / GetStarted.jsx:89 | Text <12 px (9 uses + `labelClass`) | `text-[9px]`, `text-[10px]`, `text-[11px]` | 1 | `text-xs`, or delete (most are deleted copy below) | S | P1 |
| SH-23 | App.jsx:459 | Switcher hover | `hover:bg-gray-50`: the only `gray` in scope | 3 | `hover:bg-slate-50` | S | P3 |
| SH-24 | GetStarted.jsx:91 | Error box | `rose-*` is a one-off hue | Status colours | `text-red-700 bg-red-50 border-red-200` | S | P2 |
| SH-25 | App.jsx:441; AuthModal.jsx:65–67 | Brand mark | "PW" in a square uses `font-black` (allowed only for scores and titles); generic Shield icon on auth | 5, Open decision 4 | One shared AppMark (Ink square, Volt/white mark) in nav, auth sheet and splash; until decided, `font-bold` | S | P2 |
| SH-26 | App.jsx:599; GetStarted.jsx:96 | Titles | `font-extrabold`, `text-3xl`/`text-4xl sm:text-5xl` are off-scale | Type table (screen title `text-2xl font-bold`) | `font-sports text-2xl font-bold` | S | P3 |
| SH-27 | App.jsx:621–637 | Landing feature row | 3 columns + `gap-12` overflow at 375; `text-slate-400` icons; marketing | Minimal copy, 11 | Delete the block | S | P1 |
| SH-28 | App.jsx:605–618 | Landing buttons | `text-xs`, `py-3` (about 40 px), side by side; secondary is "Create Account" (3 words in total width) | 2, one primary in thumb zone | Stack full-width at bottom: primary "Sign up", secondary "Log in", `min-h-[48px] text-sm` | S | P1 |
| SH-29 | App.jsx:554–561 | Header "Log in" on landing | Duplicates the landing button | One primary action | Hide the header button when the landing shows | S | P3 |
| SH-30 | App.jsx:648 | Leagues loading | 12 px pulsing text; ignores `prefers-reduced-motion` | States, mobile §Accessibility | Skeleton of the Get Started card or a spinner, with `motion-safe:` | S | P2 |
| SH-31 | App.jsx:303–307 | League load error | Non-timeout errors are only logged, so the screen falls through to Get Started as if the user had no league | States (error) | Store the error; show ErrorState "Couldn't load your leagues" + Retry | M | P1 |
| SH-32 | App.jsx:31, 267, 300 | "Select League" placeholder | Shows in the switcher before the name loads | States | Show a skeleton chip while loading | S | P3 |
| SH-33 | GetStarted.jsx:109–172 | Join + Create cards | Two equal cards at `p-8`; `md:grid-cols-2`; Join and Create have equal weight; `text-xs` buttons, `py-3` | One primary action, mobile §Thumb zone, 2 | Join card first (primary); Create as a secondary section/link below; buttons `.btn-primary w-full min-h-[48px] text-sm`; card `p-4 md:p-6` | M | P1 |
| SH-34 | GetStarted.jsx:118–128 | Invite code input | `autoComplete="off"`; no grouped display; `tracking-[0.4em]` is off-token | mobile §Forms, Lifecycle (code shown `123 456`) | `autoComplete="one-time-code"`, `pattern="[0-9]*"`, `text-2xl tabular-nums` | S | P2 |
| SH-35 | GetStarted.jsx:152–160 | Team count `<select>` | Native select, 14 px; a 4-option choice hidden in a dropdown | Taste (default value, obvious UI) | Segmented control 4 · 6 · 8 · 10 (`.tabs-navigation`), 44 px segments | S | P2 |
| SH-36 | GetStarted.jsx:63, 82; AuthModal.jsx:30, 42 | Errors | Raw `err.message` falls through (Firebase codes such as "Firebase: Error (auth/invalid-credential)") | Minimal copy (errors: no Firebase codes) | Map auth codes: invalid-credential → "Wrong email or password."; email-already-in-use → "Email already has an account. Log in."; weak-password → "Use 6 or more characters."; popup-closed → silent; default "Couldn't sign in. Try again." | M | P1 |
| SH-37 | AuthModal.jsx:39 / AuthContext | Google sign-in | `signInWithPopup` fails in an iOS web view; no room for Apple | mobile §Native constraints | Plan a redirect flow; put the provider buttons in a stack with a slot for "Sign in with Apple" | M | P2 (P1 for native) |
| SH-38 | AuthModal.jsx:48–55 | Modal shell | Centred modal at all widths; `backdrop-blur-md` (glass look); no Escape close; no focus trap; no `role="dialog"`/`aria-modal`/`aria-labelledby` | mobile §Modals, Taste (no glass) | Shared Sheet: bottom sheet <md, `rounded-t-2xl`, Escape, focus trap, plain `bg-slate-900/50` | M | P2 |
| SH-39 | AuthModal.jsx:101–122 | Submit, Google | `py-2.5 text-xs` (about 36 px) | 2 | `min-h-[48px] text-sm` | S | P1 |
| SH-40 | AuthModal.jsx:116–122 | Google button | No Google "G" mark (brand guidelines expect it); `disabled` has no visual state | Platform pieces | Add the G mark; `disabled:opacity-50` | S | P3 |
| SH-41 | AuthModal.jsx:105, 18–33 | Loading | Label does not change during submit | States (long job) | Spinner + disabled; label "Signing in…" | S | P3 |
| SH-42 | AuthModal.jsx | Password reset | No "Forgot password" path | States (error recovery) | Text button "Forgot password?" (sends a reset email, then toast) | M | P2 |
| SH-43 | main.jsx:53–59 | Init error card | Hardcoded hex inline styles; shows the stack trace to managers; `err.message` goes into `innerHTML` unescaped; no recovery action | 4, Minimal copy, States | Static card: "App didn't load" + "Reload" button; stack only in console (or behind `?debug`); use `textContent` | S | P2 |
| SH-44 | index.html:7 | `<title>` | "PWHL Fantasy League Suite" | Minimal copy | "PWHL Fantasy" | S | P3 |
| SH-45 | public/favicon.svg, index.html:5 | Favicon | Stock Vite purple lightning logo | Brand / Open decision 4 | Temporary Ink square with a white mark until the app mark is decided; add `apple-touch-icon` and `theme-color` `#0B1026` | S | P2 |
| SH-46 | index.html:8 | Tailwind CDN | Unpinned `cdn.tailwindcss.com` (prints a production warning; the version can change) | mobile §Native constraints | Pin `@3.4.x` now; a build step is needed for native | S | P2 |
| SH-47 | index.css:61–106 | `.btn-primary`, `.btn-secondary` | About 37 px tall; 13.6 px font is off-scale; 10 px radius is off-token | 2, Type, Radius | `min-height:44px; font-size:0.875rem; border-radius:8px`; add `:focus-visible` ring and `:disabled` style | S | P1 |
| SH-48 | index.css (global) | Focus | No `:focus-visible` style anywhere; `.input-field:focus` removes the outline | mobile §Accessibility | Global `:focus-visible { outline:2px solid var(--brand-primary); outline-offset:2px }` | S | P2 |
| SH-49 | index.css:177–194 | Animations | No `prefers-reduced-motion` handling | mobile §Accessibility | `@media (prefers-reduced-motion: reduce)` turns off animations | S | P3 |
| SH-50 | index.css:336–349 | `.badge-success/-warning/-danger` | Text in `#059669`/`#D97706` on a 10% tint is about 3.4 / 2.9:1, under AA; the status table says `-700` on `-50` | Status colours | success `#047857` on `#ECFDF5`; warning `#B45309` on `#FFFBEB`; danger `#B91C1C` on `#FEF2F2` | S | P2 |
| SH-51 | index.css:1 | Fonts | Loads Oswald (unused rule) + Inter 300/800 + Outfit 500/600/800/900 | Type ("Oswald adds nothing") | Load Inter 400–700 and Outfit 600/700/900 only; drop Oswald from `.font-sports` fallback | S | P3 |
| SH-52 | index.css:57–59, 306–308 | `.glass-panel:hover`, table row hover | Hover-only feedback (decorative); harmless but sticky on touch | 8 | Wrap in `@media (hover:hover)` | S | P3 |
| SH-53 | index.css:121–130 | `.modal-content` | Centred card, 32 px padding at every width; not a bottom sheet | mobile §Modals | `@media (max-width:767px)`: bottom-anchored, `border-radius:16px 16px 0 0`, `max-height:90dvh`, `padding:16px` + safe-area | M | P2 |
| SH-54 | App.jsx:660 | `main` | `py-8` and no bottom padding for a future TabBar | mobile §Thumb zone | `pt-4 pb-[calc(64px+env(safe-area-inset-bottom))] md:py-8` | S | P2 |
| SH-55 | App.jsx:542 | Usage data row | "Label: On" text toggle, with the explanation only in a hover `title` | 8, 9 | Switch control `role="switch" aria-checked`, label "Share usage data" | S | P3 |
| SH-56 | App.jsx:437–440 | Home link | Clickable `div`: not focusable, no role | 9 (keyboard) | `<button aria-label="Home">` | S | P2 |
| SH-57 | App.jsx:406–408 | Sim date | `dateStyle:'full'` ("Wednesday, December 3, 2025") plus a "Simulated:" label | tokens §Dates, Minimal copy | `Wed, Dec 3` with a calendar icon, no label | S | P3 |

## Copy to cut or rewrite

| file:line | Current | New |
|---|---|---|
| App.jsx:396 | "League Simulation" / "Simulation Active" | "Simulation" |
| App.jsx:399 | "Season: {name}" | "{name}" |
| App.jsx:406/408 | "Simulated: …" / "Today: …" | date only, `Wed, Dec 3` |
| App.jsx:415/419/423/427 | "Advancing..." "Skipping..." "Syncing..." "Deactivating..." | spinner in the button, label unchanged |
| App.jsx:419 | "Skip to Week End" | "End week" |
| App.jsx:423 | "Sync Stats" | "Sync" |
| App.jsx:448–450 | "League Suite" | delete |
| App.jsx:467 | "My Leagues" | delete (the list explains itself) |
| App.jsx:485 | "Create or Join a League" | "Add league" |
| App.jsx:494 | "League Selector" | delete (duplicates "Add league") |
| App.jsx:508 | title "League Settings" | aria-label "League settings" |
| App.jsx:524–525 | "Signed in as" + email | email only |
| App.jsx:540 | title "Anonymous usage data helps us improve the app. No names or emails are sent." | delete; the switch label "Share usage data" is enough (policy link if legal requires) |
| App.jsx:542 | "Usage data: On/Off" | "Share usage data" + switch |
| App.jsx:549 | "Sign Out" | "Sign out" |
| App.jsx:596–598 | "Professional Fantasy Sports Platform" | delete |
| App.jsx:600 | "PWHL Fantasy League Suite" | "PWHL Fantasy" (or the mark only) |
| App.jsx:602–604 | "The premier fantasy hockey platform … compete head-to-head." | delete (at most "Fantasy hockey for the PWHL.") |
| App.jsx:616 | "Create Account" | "Sign up" |
| App.jsx:621–637 | "Live Matchups / Head-to-head weekly / League Standings / Playoff bracket system / Player Scouting / Full PWHL stat database" | delete all |
| App.jsx:648 | "Loading leagues..." | skeleton, no text |
| App.jsx:679 | comment only | n/a |
| App.jsx:100 / 145 | "Failed to advance simulated date: …" / "Failed to skip to end of week: …" | "Couldn't change the date. Try again." |
| App.jsx:152 | "Are you sure you want to deactivate simulation mode? This will delete all generated bot users, remove the simulation league, and reset the simulated date." | Sheet title "End simulation?", line "Deletes bots and the test league.", button "End simulation" |
| App.jsx:160 | "Simulation deactivated successfully! Cleaned up sandbox environment." | toast "Simulation ended" |
| App.jsx:168 | "Simulation Deactivation Failed:\n…" | "Couldn't end the simulation. Try again." |
| App.jsx:180 | "Successfully sync'd game stats for date: …" | toast "Stats synced · Dec 3" |
| App.jsx:187 | "Simulation Sync Failed:\n…" | "Sync failed. Try again." |
| App.jsx:198 | "Firebase connection timed out. If you recently … Ctrl+F5 …" | "Can't reach the server. Reload to try again." |
| AuthModal.jsx:69 | "Sign In" / "Create Account" | "Log in" / "Sign up" (match the landing buttons; one word for each action everywhere) |
| AuthModal.jsx:83 | placeholder "Email Address" | label "Email", no placeholder |
| AuthModal.jsx:94 | placeholder "Password" | label "Password" |
| AuthModal.jsx:106 | "Sign In" / "Sign Up" | "Log in" / "Sign up" |
| AuthModal.jsx:112 | "OR" | "or" at `text-xs` |
| AuthModal.jsx:121 | "Sign in with Google" | "Continue with Google" (works for both modes) |
| AuthModal.jsx:129 | "Don't have an account? Sign Up" / "Already registered? Sign In" | "New here? Sign up" / "Have an account? Log in" |
| AuthModal.jsx:30/42 | "Failed to authenticate" / "Failed to sign in with Google" | "Couldn't sign in. Try again." |
| GetStarted.jsx:96 | "Get Started" | "Join or start a league" |
| GetStarted.jsx:97 | "Join a league with an invite code, or create a new league." | delete |
| GetStarted.jsx:104 | "Back to my league" | back arrow icon button, aria-label "Back" |
| GetStarted.jsx:114 | "Join a League" | delete (the label "Invite code" + button "Join" is enough) |
| GetStarted.jsx:115 | "Type the invite code from your commissioner." | delete |
| GetStarted.jsx:117 | "Invite code" | keep, sentence case `text-xs` |
| GetStarted.jsx:140 | "Join League" / "Joining…" | "Join" / spinner |
| GetStarted.jsx:148 | "Create a League" | "Start a league" (section title) |
| GetStarted.jsx:149 | "You are the commissioner. Change the name and rules later in LM Toolset." | delete |
| GetStarted.jsx:151 | "Number of teams" | "Teams" |
| GetStarted.jsx:159 | "{n} teams" | "{n}" (segmented control) |
| GetStarted.jsx:169 | "Create League" / "Creating…" | "Create" / spinner |
| GetStarted.jsx:18 | "No league uses this code. Check the code and try again." | "No league has this code." |
| GetStarted.jsx:19 | "This league is full. No more teams can join." | "This league is full." |
| GetStarted.jsx:20 | "You are already in this league." | keep |
| GetStarted.jsx:63 / 82 | "Could not join the league. Try again." / "Could not create the league. Try again." | "Couldn't join. Try again." / "Couldn't create. Try again." |
| GetStarted.jsx:30 | default "My PWHL League" | keep (data, not UI copy) |
| main.jsx:55–57 | "App Initialization Failed" + "Error: {message}" + stack | "App didn't load" + Reload button; stack in console only |
| index.html:7 | "PWHL Fantasy League Suite" | "PWHL Fantasy" |

## Shared components this area needs

Build these once, in `src/components/ui/`:
- **TabBar** (bottom on mobile, top or side ≥md): Matchup · Roster · Players · League · More. It replaces both the top tab bar and the header gear.
- **AppHeader**: mark + league switcher + account. It is about 56 px, uses safe-area top padding and fits 375 px.
- **Sheet**: bottom sheet on mobile, popover/modal on desktop. It closes on backdrop tap and Escape, traps focus, and allows one at a time. Used by the league switcher, account menu and auth.
- **ConfirmSheet** (sim Deactivate) and **Toast** (sim success, usage-data change, password reset sent).
- **Button**: primary / secondary / text / danger, ≥44 px, loading spinner. Fix `.btn-*` in index.css to back it.
- **TextField** (visible label, 16 px, inline error) and **SegmentedControl** (team count; reuse `.tabs-navigation`).
- **ErrorState** (title + Retry/Reload: league-load failure, timeout, init failure) and **LoadingState** / skeleton (leagues loading).
- **Switch** (usage data; later notification settings).
- **AppMark**: one brand mark for header, auth, splash, favicon (blocked on Open decision 4).

Unique to this area:
- **Landing/Splash**: Ink background, mark, at most one line, stacked Sign up / Log in in the thumb zone. Ink is approved for the splash screen.
- **InviteCodeInput**: 6 digits, shown as `123 456`, numeric keypad, `one-time-code`.
- **SimulationBar**: admin only. It may stay dense, but needs a compact mobile form and Toast/ConfirmSheet in place of the 8 alerts and 1 confirm.

Suggested order: fix SH-01, SH-05, SH-07 and SH-47 first (small, P1). Then SH-02 + SH-03 as the one shell PR (AppHeader + TabBar). Then Toast/ConfirmSheet for SH-15. Then the GetStarted, AuthModal and landing copy cuts.