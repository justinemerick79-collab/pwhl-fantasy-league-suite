import { Loader2 } from 'lucide-react';

// Buttons for every screen (pwhl-ui-design skill: 44 px targets, 14 px text, verbs of 1–2 words).
// Use one `primary` per screen; everything else is `secondary` or `ghost`.

const VARIANTS = {
  primary: 'bg-[var(--brand-primary)] text-white enabled:hover:bg-[var(--brand-primary-hover)]',
  secondary: 'bg-white text-[var(--text-primary)] border border-[var(--border-primary)] enabled:hover:bg-[var(--bg-surface-alt)]',
  ghost: 'bg-transparent text-[var(--brand-primary-hover)] enabled:hover:bg-[var(--brand-primary-tint)]',
  danger: 'bg-red-600 text-white enabled:hover:bg-red-700',
};

const SIZES = {
  md: 'min-h-[44px] px-4 text-sm',
  lg: 'min-h-[48px] px-5 text-base',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  fullWidth = false,
  disabled,
  type = 'button',
  className = '',
  children,
  ...rest
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors
        active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer
        ${VARIANTS[variant]} ${SIZES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

// Icon-only button: always 44 × 44 and always labelled for screen readers.
export function IconButton({ label, className = '', children, type = 'button', ...rest }) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center w-11 h-11 rounded-lg text-slate-500
        hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
