import { StatusPill } from './ui/StatusPill';

/**
 * Status of today's fantasy points: LIVE · updated 8:42 PM / Final (unofficial) / Final.
 * `liveDay` is the value of useLiveDay(); nothing renders without it.
 */
export default function LiveBadge({ liveDay }) {
  if (!liveDay?.status) return null;
  if (liveDay.status === 'live') {
    const time = liveDay.updatedAt ? liveDay.updatedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null;
    return <StatusPill tone="live">LIVE{time ? ` · updated ${time}` : ''}</StatusPill>;
  }
  if (liveDay.status === 'final') return <StatusPill tone="warning">Final (unofficial)</StatusPill>;
  if (liveDay.status === 'official') return <StatusPill tone="neutral">Final</StatusPill>;
  return null;
}
