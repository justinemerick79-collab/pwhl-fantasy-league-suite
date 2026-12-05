import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { ExternalLink, Newspaper } from 'lucide-react';
import { db } from '../../firebase.js';
import { Skeleton } from '../ui/States';
import { track } from '../../services/analytics';

// PWHL news under the league cards (CEO, 2026-12-02). Articles come from news_items, written every 30 minutes by
// functions/news.js (headline, link, source, date, image; no article text). A row opens the publisher's page in a
// new tab. News is real-world, so times use the real clock, not the simulated date.
// Nothing shows when there is no news (or it can't load): Home is still complete without it.

const SHOW = 15;

function ago(ms, now) {
  const min = Math.max(0, Math.round((now - ms) / 60000));
  if (min < 60) return `${Math.max(1, min)}m`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const isHttps = (u) => { try { return new URL(u).protocol === 'https:'; } catch (e) { return false; } };

function Thumb({ url }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed || !isHttps(url)) {
    return (
      <span className="w-20 h-14 shrink-0 rounded-lg bg-[var(--bg-surface-alt)] flex items-center justify-center" aria-hidden="true">
        <Newspaper className="w-5 h-5 text-slate-400" />
      </span>
    );
  }
  return (
    <img
      src={url}
      alt=""
      width={80}
      height={56}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-20 h-14 shrink-0 rounded-lg object-cover bg-[var(--bg-surface-alt)]"
    />
  );
}

export default function NewsSection() {
  // undefined = loading, [] = none (or failed). `at` = when the list arrived, for "2h ago" (render stays pure).
  const [news, setNews] = useState(undefined);
  const items = news?.items;

  useEffect(() => onSnapshot(
    query(collection(db, 'news_items'), orderBy('publishedAt', 'desc'), limit(SHOW)),
    (snap) => setNews({ at: Date.now(), items: snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(i => isHttps(i.url)) }),
    (err) => { console.error('News listener failed:', err); setNews({ at: 0, items: [] }); },
  ), []);

  if (items !== undefined && items.length === 0) return null;
  const now = news?.at;

  return (
    <section aria-labelledby="home-news" className="flex flex-col gap-2">
      <h2 id="home-news" className="text-base font-semibold text-[var(--text-primary)]">News</h2>
      {items === undefined ? (
        <div className="flex flex-col gap-3" role="status" aria-label="Loading news">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : (
        <ul className="rounded-xl border border-[var(--border-primary)] bg-white divide-y divide-[var(--border-subtle)]">
          {items.map((item, i) => (
            <li key={item.id}>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => track('news_open', { article_id: item.id, source: item.source, position: i + 1 })}
                className="flex items-center gap-3 px-3 py-3 min-h-[72px] hover:bg-[var(--bg-surface-alt)] first:rounded-t-xl last:rounded-b-xl"
              >
                {/* The server's small copy (functions/news.js), else the original until one is made. */}
                <Thumb url={isHttps(item.thumbUrl) ? item.thumbUrl : item.imageUrl} />
                <span className="flex-1 min-w-0 flex flex-col gap-1">
                  <span className="text-sm font-semibold leading-snug text-[var(--text-primary)] line-clamp-2">{item.title}</span>
                  <span className="text-xs text-[var(--text-secondary)] flex items-center gap-1">
                    {item.sourceName}
                    {item.publishedAt?.toMillis && <> · {ago(item.publishedAt.toMillis(), now)}</>}
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
