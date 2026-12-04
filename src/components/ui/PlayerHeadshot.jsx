import { useState } from 'react';

// Player headshot from the PWHL feed (`player_image`, CEO 2026-12-03). A round photo; initials on a quiet circle when
// the player has no image, the URL is not https, or the image fails to load. Decorative: the name is next to it.

const SIZES = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
};

function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function PlayerHeadshot({ src, name, size = 'md', className = '' }) {
  const [failedSrc, setFailedSrc] = useState(null);
  const dims = SIZES[size] || SIZES.md;
  const usable = typeof src === 'string' && src.startsWith('https://') && failedSrc !== src;

  if (!usable) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex items-center justify-center shrink-0 rounded-full bg-slate-100 font-semibold text-slate-500 ${dims} ${className}`}
      >
        {initialsOf(name)}
      </span>
    );
  }
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
      className={`shrink-0 rounded-full object-cover object-top bg-slate-100 ${dims} ${className}`}
    />
  );
}
