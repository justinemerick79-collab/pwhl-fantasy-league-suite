import { Trophy } from 'lucide-react';

// The season's peaks: a weekly win and the champion. Ink card, Volt trophy and name (Volt only on Ink).
export default function CelebrationCard({ title, name, children, className = '' }) {
  return (
    <section className={`rounded-2xl bg-[var(--brand-ink)] text-white p-4 md:p-6 text-center ${className}`}>
      <Trophy className="w-8 h-8 mx-auto text-[var(--brand-highlight)]" aria-hidden="true" />
      <h2 className="font-sports text-2xl font-bold mt-2">{title}</h2>
      {name && <p className="text-lg font-semibold text-[var(--brand-highlight)] truncate mt-1">{name}</p>}
      {children}
    </section>
  );
}
