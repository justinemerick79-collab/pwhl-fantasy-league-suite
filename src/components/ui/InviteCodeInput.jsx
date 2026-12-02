import { inputClass } from './styles';

const INVITE_CODE_LENGTH = 6;

// Same rule as leagueService.normalizeInviteCode: strip spaces/dashes (anything not a letter or digit), upper-case.
// Letters stay: leagues made before 2026-11-30 have 6-character letter+digit codes.
function normalize(raw) {
  return String(raw || '').replace(/[^0-9a-z]/gi, '').toUpperCase().slice(0, INVITE_CODE_LENGTH);
}

// A digit code shows as "123 456"; a letter code shows as typed.
function display(code) {
  return /^\d{4,}$/.test(code) ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

/**
 * Invite code field. `value` is the normalized code (no spaces); `onChange` gets the normalized code.
 * Extra props (id, aria-*) go to the <input>.
 */
export default function InviteCodeInput({ value, onChange, invalid = false, className = '', ...rest }) {
  const allDigits = /^\d*$/.test(value);
  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="one-time-code"
      autoCapitalize="characters"
      spellCheck={false}
      pattern={allDigits ? '[0-9 ]*' : undefined}
      maxLength={INVITE_CODE_LENGTH + 3}
      placeholder="123 456"
      value={display(value)}
      onChange={(e) => onChange(normalize(e.target.value))}
      aria-invalid={invalid || undefined}
      className={`${inputClass} min-h-[56px] text-2xl font-semibold tabular-nums tracking-wide text-center
        placeholder:text-slate-300 ${invalid ? 'border-red-500' : ''} ${className}`}
      {...rest}
    />
  );
}
