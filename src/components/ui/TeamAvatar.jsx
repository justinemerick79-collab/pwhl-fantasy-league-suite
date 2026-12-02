import { useState } from 'react';
import { initials } from './format';
import { LOGO_COLORS, LOGO_ICONS, DEFAULT_LOGO_COLOR } from './teamLogoPresets';

const SIZES = {
  sm: { box: 'w-8 h-8 text-xs', icon: 'w-4 h-4' },
  md: { box: 'w-10 h-10 text-sm', icon: 'w-5 h-5' },
  lg: { box: 'w-16 h-16 text-xl', icon: 'w-8 h-8' },
  xl: { box: 'w-24 h-24 text-3xl', icon: 'w-12 h-12' },
};

/**
 * Fantasy team avatar, one component for every screen. Shows the team's logo (`team.logo`: a built-in icon or an
 * image in our bucket, see functions/teamLogos.js), else two-letter initials. An image that fails to load falls back
 * to initials. `mine` = the manager's own team (brand ring / tint).
 */
export function TeamAvatar({ name, logo, size = 'md', mine = false, className = '' }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const dims = SIZES[size] || SIZES.md;
  const ring = mine ? 'ring-2 ring-[var(--brand-primary)] ring-offset-1' : '';
  const base = `inline-flex items-center justify-center shrink-0 rounded-full overflow-hidden ${dims.box} ${className}`;

  if (logo?.type === 'image' && logo.url && failedUrl !== logo.url) {
    return (
      <span aria-hidden="true" className={`${base} ${ring} bg-slate-100 border border-slate-200`}>
        <img
          src={logo.url}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailedUrl(logo.url)}
          className="w-full h-full object-cover"
        />
      </span>
    );
  }

  const Icon = logo?.type === 'preset' ? LOGO_ICONS[logo.id] : null;
  if (Icon) {
    const color = LOGO_COLORS[logo.color] || LOGO_COLORS[DEFAULT_LOGO_COLOR];
    return (
      <span aria-hidden="true" className={`${base} ${ring} ${color.className}`}>
        <Icon className={dims.icon} strokeWidth={2.25} />
      </span>
    );
  }

  const tone = mine
    ? 'bg-[var(--brand-primary-tint)] text-[var(--brand-primary-hover)] border-[var(--brand-primary-border)]'
    : 'bg-slate-100 text-slate-600 border-slate-200';
  return (
    <span aria-hidden="true" className={`${base} border font-semibold ${tone}`}>
      {initials(name)}
    </span>
  );
}
