import { useId } from 'react';
import { Search, X } from 'lucide-react';
import { InlineError } from './States';
import { inputClass } from './styles';

// Form controls. Inputs are 16 px (no iOS zoom) and 44 px tall; every field has a visible label.

/** Label + input + optional hint (≤ 10 words) or error. Extra props go to the <input>. */
export function TextField({ label, hint, error, className = '', inputClassName = '', id, ...inputProps }) {
  const autoId = useId();
  const fieldId = id || autoId;
  const hintId = `${fieldId}-hint`;
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {label && <label htmlFor={fieldId} className="text-sm font-medium text-[var(--text-primary)]">{label}</label>}
      <input
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? hintId : undefined}
        className={`${inputClass} ${error ? 'border-red-500' : ''} ${inputClassName}`}
        {...inputProps}
      />
      {error
        ? <InlineError><span id={hintId}>{error}</span></InlineError>
        : hint && <p id={hintId} className="text-xs text-[var(--text-secondary)]">{hint}</p>}
    </div>
  );
}

/** Search box: search keyboard, clear button, labelled for screen readers. */
export function SearchField({ value, onChange, label = 'Search', placeholder = 'Search', className = '' }) {
  return (
    <div className={`relative ${className}`}>
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" aria-hidden="true" />
      <input
        type="search"
        enterKeyHint="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass} pl-9 pr-11 [&::-webkit-search-cancel-button]:hidden`}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange('')}
          className="absolute right-0 top-0 w-11 h-11 inline-flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

/** On/off setting as a full-width 44 px row: label left, switch right. */
export function Switch({ checked, onChange, label, disabled = false, className = '' }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`w-full min-h-[44px] flex items-center justify-between gap-3 text-left text-sm font-medium
        text-[var(--text-primary)] disabled:opacity-50 cursor-pointer ${className}`}
    >
      <span>{label}</span>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-6 w-10 shrink-0 rounded-full transition-colors
          ${checked ? 'bg-[var(--brand-primary)]' : 'bg-slate-300'}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform
          ${checked ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
      </span>
    </button>
  );
}

/** 2–5 mutually exclusive choices (filters, sub-tabs, small numeric choices). */
export function SegmentedControl({ options, value, onChange, label, fullWidth = false, className = '' }) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`${fullWidth ? 'flex' : 'inline-flex'} gap-1 rounded-lg bg-[var(--bg-surface-alt)] p-1 ${className}`}
    >
      {options.map(opt => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={selected}
            aria-label={opt.ariaLabel}
            onClick={() => onChange(opt.value)}
            className={`${fullWidth ? 'flex-1 min-w-0 px-2' : 'px-3'} min-h-[44px] rounded-md text-sm font-semibold whitespace-nowrap
              transition-colors cursor-pointer
              ${selected
                ? 'bg-white text-[var(--brand-primary-hover)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/** Label + multi-line text box. Shows "n / max" under it when `maxLength` is set. Extra props go to the <textarea>. */
export function TextArea({ label, hint, error, className = '', id, rows = 5, value = '', maxLength, ...rest }) {
  const autoId = useId();
  const fieldId = id || autoId;
  const hintId = `${fieldId}-hint`;
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {label && <label htmlFor={fieldId} className="text-sm font-medium text-[var(--text-primary)]">{label}</label>}
      <textarea
        id={fieldId}
        rows={rows}
        value={value}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        aria-describedby={hintId}
        className={`${inputClass} py-2.5 leading-snug resize-y ${error ? 'border-red-500' : ''}`}
        {...rest}
      />
      <div id={hintId} className="flex items-start justify-between gap-3">
        {error ? <InlineError>{error}</InlineError> : <p className="text-xs text-[var(--text-secondary)]">{hint}</p>}
        {maxLength && <span className="shrink-0 text-xs tabular-nums text-[var(--text-secondary)]">{value.length} / {maxLength}</span>}
      </div>
    </div>
  );
}

/** Label + native select (the phone's own picker). `options`: [{ value, label }]. */
export function SelectField({ label, options, value, onChange, placeholder, className = '', id }) {
  const autoId = useId();
  const fieldId = id || autoId;
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {label && <label htmlFor={fieldId} className="text-sm font-medium text-[var(--text-primary)]">{label}</label>}
      <select id={fieldId} value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} cursor-pointer`}>
        {placeholder && <option value="" disabled>{placeholder}</option>}
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}
