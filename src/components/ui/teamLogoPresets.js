// Built-in team logos: 12 icons (lucide, ISC licence, already in the app) × 6 colours. Stored on the team as
// { type: 'preset', id, color }; nothing to upload or host. An unknown id or colour falls back to initials / ink.
import { Anchor, Bird, Crown, Flame, Ghost, Mountain, Rocket, Shield, Snowflake, Star, Target, Zap } from 'lucide-react';

export const LOGO_ICONS = {
  shield: Shield,
  flame: Flame,
  zap: Zap,
  star: Star,
  crown: Crown,
  snowflake: Snowflake,
  mountain: Mountain,
  anchor: Anchor,
  bird: Bird,
  rocket: Rocket,
  target: Target,
  ghost: Ghost,
};

// Background + icon colour. Volt appears only on Ink (brand rule).
export const LOGO_COLORS = {
  ink: { className: 'bg-[#0B1026] text-[#D4FF3A]', label: 'Ink' },
  ultramarine: { className: 'bg-[#3D2EFF] text-white', label: 'Ultramarine' },
  red: { className: 'bg-red-600 text-white', label: 'Red' },
  green: { className: 'bg-emerald-600 text-white', label: 'Green' },
  sky: { className: 'bg-sky-600 text-white', label: 'Sky' },
  gold: { className: 'bg-amber-400 text-[#0B1026]', label: 'Gold' },
};

export const DEFAULT_LOGO_COLOR = 'ink';
