# Mobile web and native (iOS / Android)

The plan (owner: `mobile-lead`) is one code base wrapped with **Capacitor** for the App Store and Google Play before
the 2027-28 season. Every screen built now ships inside that native app. Design for that today.

## Layout

- **Base width 375 px** (iPhone SE). Check 390 × 844 (current iPhone) and 412 × 915 (common Android). Use the
  preview tools' `resize_window` with the `mobile` preset.
- No sideways page scroll. Wide tables scroll inside `.data-table-wrapper` with `overflow-x-auto`; the player
  column is `sticky left-0 bg-white`.
- Page padding `px-4`. Content max width on desktop stays at the shell's `max-w`.
- Long names truncate (`truncate`, `min-w-0` on the flex child). Test with "Marie-Philip Poulin" and a 30-character team name.

## Navigation

- Today the 5 tabs are a top bar that scrolls sideways. On mobile, the target is a **bottom tab bar**:
  Matchup · Roster · Players · League · More. Icons (lucide-react) **with** labels, 12 px text, ≥ 44 px tall,
  active tab in the brand colour.
- This is one shell change in `src/App.jsx` (`currentTab`). Do it as its own PR; do not add a second nav.
- Back: inside a tab, a detail view (player card, trade) needs a visible back or close control at the top left /
  top right. Android also has a system back — modals and sheets must close on it (native build).

## Thumb zone and touch

- Primary action in the bottom third on mobile: a sticky bottom bar (`fixed bottom-0 inset-x-0`, safe-area padding)
  for Draft, Save lineup, Send trade, Claim.
- Targets ≥ 44 × 44 px (Apple) — Android asks 48 dp; use 48 px when space allows. 8 px between neighbours.
- No hover-only UI. `hover:` styles are fine as an extra; the action must also show and work on tap.
- No drag-only UI. HTML5 `draggable` does not fire on iOS Safari or in an iOS web view (Roster uses it today).
- Press feedback: `active:scale-[0.98]` or a background change — the existing `.btn-*` classes do this.

## Safe areas and the viewport

Not handled today. Needed for notched iPhones and for the native build:

1. `index.html` viewport: `width=device-width, initial-scale=1, viewport-fit=cover`.
2. Fixed top and bottom bars pad with `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)`,
   e.g. `pb-[env(safe-area-inset-bottom)]`.
3. Use `min-h-[100dvh]`, not `min-h-screen` / `100vh`, for full-height screens (mobile browser bars change height).

## Forms and keyboard

- Input text 16 px (`text-base`), or iOS zooms in on focus.
- Correct keyboard: invite code `inputMode="numeric" autoComplete="one-time-code"` (GetStarted already sets numeric);
  email `type="email" autoComplete="email"`; search `type="search" enterKeyHint="search"`.
- The sticky bottom action must not hide behind the keyboard; the focused field must stay visible.

## Modals and sheets

- On mobile, a modal is a **bottom sheet**: full width, `rounded-t-2xl`, drag handle, max height 90 dvh, scrolls
  inside, closes on backdrop tap and Escape. On desktop, a centred `.modal-content`.
- One sheet at a time. Do not open a modal from a modal.

## Native constraints (Capacitor) — design for them now

| Constraint | What it means for UI |
|---|---|
| No browser popups | Google sign-in via `signInWithPopup` fails in the iOS web view. Sign-in UI must allow a redirect / native flow. |
| Sign in with Apple required (Apple 4.8) | The sign-in screen needs room for an Apple button, same size and rank as Google. |
| Account deletion in app (Apple 5.1.1(v)) | Settings needs a "Delete account" item — a destructive confirm sheet. |
| Push notifications | Design the permission ask in context ("Get told when it is your pick"), never on first launch. |
| Offline | Show cached data with a "Last updated 8:42 PM · offline" line; disable actions that need the server and say why. |
| Share sheet | Invite code sharing uses `navigator.share` on web, the native share on device. |
| Haptics | Light tap on your draft pick and on lineup save, nothing else. |
| Platform look | Keep one app look on both platforms. Follow each platform only for system pieces: back gesture, share sheet, date pickers, permission prompts. |
| Tailwind | Built with the app since 2026-12-05 (no CDN script). Write class names out in full; a name put together at run time is not built. |

## Accessibility (WCAG 2.2 AA)

- Contrast 4.5:1 for text, 3:1 for large text and controls. `slate-400` on white fails for body text — use `slate-500` or darker.
- Every icon-only button: `aria-label`. Every input: a `<label>`. Live score changes: `aria-live="polite"` on the score only.
- Focus is visible (`focus-visible:ring-2`). Sheets trap focus and return it when closed.
- Respect `prefers-reduced-motion`: no pulsing, scaling or confetti when it is set (`motion-safe:` prefix).
- Dynamic type: layouts must survive 200% text zoom without overlap.

## English and French

Canada is a core market. Leave room for French text about 30% longer: no fixed-width buttons, no labels that only
fit in English. Test a button with "Soumettre l'échange" in place of "Send trade". Numbers and dates go through
`toLocaleString` / `toLocaleDateString` so French formats come for free later.
