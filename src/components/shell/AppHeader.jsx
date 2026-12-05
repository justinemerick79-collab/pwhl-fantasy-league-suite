import { ChevronDown } from 'lucide-react';

// Top bar: logo (Home), league switcher (not on Home), account button (all widths); "Sign in" there when signed out.
// 56 px tall, below the iPhone status bar / notch.
export default function AppHeader({ onHome, leagueName, onOpenLeagues, onOpenAccount, accountInitial, showLeague, signedIn, onSignIn }) {
  return (
    <header className="sticky top-0 z-40 bg-white border-b border-[var(--border-primary)] pt-[env(safe-area-inset-top)] select-none">
      <div className="max-w-6xl mx-auto h-14 px-4 flex items-center gap-3">
        <button
          type="button"
          onClick={onHome}
          aria-label="Jailbreak Fantasy Hockey, home"
          className="flex items-center gap-2 min-h-[44px] shrink-0 cursor-pointer"
        >
          <img src="/brand/jailbreak-logo-144.webp" alt="" width="48" height="32" className="h-8 w-auto" />
          <span className="hidden sm:inline font-sports font-bold text-base tracking-tight text-[var(--text-primary)]">
            Jailbreak
          </span>
        </button>

        {showLeague && (
          <button
            type="button"
            onClick={onOpenLeagues}
            aria-haspopup="dialog"
            aria-label={`League: ${leagueName}. Switch league`}
            className="flex-1 md:flex-none min-w-0 min-h-[44px] flex items-center gap-1.5 px-3 rounded-lg
              text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-alt)] cursor-pointer"
          >
            <span className="truncate">{leagueName}</span>
            <ChevronDown className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />
          </button>
        )}

        {!signedIn && onSignIn && (
          <button
            type="button"
            onClick={onSignIn}
            className="ml-auto shrink-0 min-h-[44px] px-4 rounded-lg text-sm font-semibold
              text-[var(--brand-primary-hover)] hover:bg-[var(--bg-surface-alt)] cursor-pointer"
          >
            Sign in
          </button>
        )}

        {signedIn && (
          <button
            type="button"
            onClick={onOpenAccount}
            aria-haspopup="dialog"
            aria-label="Account"
            className="inline-flex ml-auto shrink-0 w-11 h-11 items-center justify-center rounded-full
              bg-[var(--brand-primary-tint)] text-[var(--brand-primary-hover)] text-sm font-semibold cursor-pointer"
          >
            {accountInitial}
          </button>
        )}
      </div>
    </header>
  );
}
