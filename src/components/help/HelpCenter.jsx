import { useEffect, useMemo, useState } from 'react';
import {
  Rocket, Users, ListOrdered, ClipboardList, Trophy, ArrowLeftRight, Repeat, Medal, Shield, UserCircle, HelpCircle,
  BookOpen, ChevronRight, MessageCircle, Lightbulb, ThumbsUp, ThumbsDown, Info,
} from 'lucide-react';
import { Breadcrumbs } from '../ui/Breadcrumbs';
import { SearchField } from '../ui/Form';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/States';
import { track } from '../../services/analytics';
import { HELP_SECTIONS, POPULAR, findArticle, findSection, helpPath, searchHelp } from './helpContent';

// Help centre, "Fantasy Hockey 101" (CEO, 2026-12-04): /help (home: search, sections, popular questions),
// /help/<section> and /help/<section>/<article>. Public — signed-out visitors can read it (it answers "I can't sign
// in"). Breadcrumbs lead back to the help home; the Jailbreak logo in the header still goes to the app's Home.
// Contact support and Suggestions show only when signed in.

const ICONS = { Rocket, Users, ListOrdered, ClipboardList, Trophy, ArrowLeftRight, Repeat, Medal, Shield, UserCircle, HelpCircle, BookOpen };

const linkRow = `w-full min-h-[52px] flex items-center gap-3 px-4 py-3 text-left hover:bg-[var(--bg-surface-alt)] cursor-pointer`;

/** A link that keeps a real href (new tab works) but navigates in-app on a plain click. */
function HelpLink({ to, onNavigate, className, children }) {
  return (
    <a
      href={helpPath(to)}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onNavigate(to);
      }}
      className={className}
    >
      {children}
    </a>
  );
}

function Block({ block, onNavigate }) {
  if (typeof block === 'string') return <p className="text-[15px] leading-relaxed text-[var(--text-primary)]">{block}</p>;
  if (block.h) return <h3 className="text-base font-semibold text-[var(--text-primary)] pt-2">{block.h}</h3>;
  if (block.list) {
    return (
      <ul className="list-disc pl-5 flex flex-col gap-1.5 text-[15px] leading-relaxed text-[var(--text-primary)]">
        {block.list.map(item => <li key={item}>{item}</li>)}
      </ul>
    );
  }
  if (block.steps) {
    return (
      <ol className="flex flex-col gap-2.5">
        {block.steps.map((item, i) => (
          <li key={item} className="flex gap-3 text-[15px] leading-relaxed text-[var(--text-primary)]">
            <span className="shrink-0 w-6 h-6 rounded-full bg-[var(--brand-primary-tint)] text-[var(--brand-primary-hover)] text-xs font-bold flex items-center justify-center mt-0.5">{i + 1}</span>
            <span>{item}</span>
          </li>
        ))}
      </ol>
    );
  }
  if (block.tip) {
    return (
      <p className="flex gap-2.5 rounded-lg bg-[var(--brand-primary-tint)] px-3.5 py-3 text-sm text-[var(--text-primary)]">
        <Info className="w-4 h-4 mt-0.5 shrink-0 text-[var(--brand-primary-hover)]" aria-hidden="true" />
        <span>{block.tip}</span>
      </p>
    );
  }
  if (block.terms) {
    return (
      <dl className="rounded-lg border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
        {block.terms.map(([term, meaning]) => (
          <div key={term} className="flex flex-col sm:flex-row sm:gap-4 px-3.5 py-2.5">
            <dt className="sm:w-44 shrink-0 text-sm font-semibold text-[var(--text-primary)]">{term}</dt>
            <dd className="text-sm text-[var(--text-secondary)]">{meaning}</dd>
          </div>
        ))}
      </dl>
    );
  }
  if (block.see) {
    const links = block.see.map(([s, a]) => ({ s, a, article: findArticle(s, a) })).filter(l => l.article);
    if (!links.length) return null;
    return (
      <div className="flex flex-col gap-1 pt-2">
        <h3 className="text-sm font-semibold text-[var(--text-secondary)]">See also</h3>
        {links.map(l => (
          <HelpLink key={`${l.s}/${l.a}`} to={{ section: l.s, article: l.a }} onNavigate={onNavigate}
            className="inline-flex items-center min-h-[44px] text-sm font-medium text-[var(--brand-primary-hover)] hover:underline">
            {l.article.title}
          </HelpLink>
        ))}
      </div>
    );
  }
  return null;
}

/** Signed in: Contact support and Suggestions. Signed out: a line to sign in (contact is for signed-in users). */
function StillNeedHelp({ signedIn, onContact, onSuggestions, onSignIn }) {
  return (
    <section aria-label="Still need help?" className="rounded-xl border border-[var(--border-primary)] bg-white p-4 flex flex-col gap-3">
      <h2 className="text-base font-semibold text-[var(--text-primary)]">Still need help?</h2>
      {signedIn ? (
        <div className="flex flex-col sm:flex-row gap-2">
          <Button variant="primary" onClick={onContact} className="sm:flex-1">
            <MessageCircle className="w-4 h-4" aria-hidden="true" /> Contact support
          </Button>
          <Button onClick={onSuggestions} className="sm:flex-1">
            <Lightbulb className="w-4 h-4" aria-hidden="true" /> Suggest an idea
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-[var(--text-secondary)]">Sign in to contact our support team.</p>
          <Button onClick={onSignIn} className="self-start">Sign in</Button>
        </div>
      )}
    </section>
  );
}

function Helpful({ articleId }) {
  const [answer, setAnswer] = useState(null);
  const vote = (helpful) => {
    setAnswer(helpful);
    track('help_article_feedback', { article_id: articleId, helpful });
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-4" aria-live="polite">
      {answer === null ? (
        <>
          <span className="text-sm text-[var(--text-secondary)] mr-1">Was this helpful?</span>
          <Button variant="secondary" onClick={() => vote(true)}><ThumbsUp className="w-4 h-4" aria-hidden="true" /> Yes</Button>
          <Button variant="secondary" onClick={() => vote(false)}><ThumbsDown className="w-4 h-4" aria-hidden="true" /> No</Button>
        </>
      ) : (
        <span className="text-sm text-[var(--text-secondary)]">{answer ? 'Thanks for telling us.' : 'Thanks. Contact support and we will help.'}</span>
      )}
    </div>
  );
}

function SectionIcon({ name, className }) {
  const Icon = ICONS[name] || HelpCircle;
  return <Icon className={className} aria-hidden="true" />;
}

export default function HelpCenter({ route, onNavigate, signedIn, onContact, onSuggestions, onSignIn }) {
  const [query, setQuery] = useState('');
  const section = route.section ? findSection(route.section) : null;
  const article = section && route.article ? findArticle(section.id, route.article) : null;
  const notFound = (route.section && !section) || (route.article && !article);
  const results = useMemo(() => (query.trim().length >= 2 ? searchHelp(query) : null), [query]);

  // A new page starts at the top, with focus on its heading for screen readers.
  const pageKey = `${route.section || ''}/${route.article || ''}`;
  useEffect(() => {
    window.scrollTo({ top: 0 });
    document.getElementById('help-heading')?.focus({ preventScroll: true });
    if (route.article) track('help_article_view', { article_id: route.article, section_id: route.section });
  }, [pageKey, route.article, route.section]);

  const go = (to) => { setQuery(''); onNavigate(to); };
  const crumbs = [{ label: 'Help', href: helpPath(), onClick: () => go({}) }];
  if (section) crumbs.push({ label: section.title, href: helpPath({ section: section.id }), onClick: () => go({ section: section.id }) });
  if (article) crumbs.push({ label: article.title });
  // The help home is the only crumb on the home page, and the current page there.
  const showCrumbs = Boolean(section || notFound);

  const needHelp = <StillNeedHelp signedIn={signedIn} onContact={onContact} onSuggestions={onSuggestions} onSignIn={onSignIn} />;

  if (notFound) {
    return (
      <div className="flex flex-col gap-4">
        <Breadcrumbs items={[crumbs[0], { label: 'Not found' }]} />
        <EmptyState title="We couldn't find that page" action={<Button onClick={() => go({})}>Go to Help</Button>} />
      </div>
    );
  }

  if (article) {
    const others = section.articles.filter(a => a.id !== article.id);
    return (
      <article className="flex flex-col gap-5">
        <Breadcrumbs items={crumbs} />
        <h1 id="help-heading" tabIndex={-1} className="font-sports text-2xl font-bold tracking-tight text-[var(--text-primary)] outline-none">{article.title}</h1>
        <div className="flex flex-col gap-4">
          {article.body.map((b, i) => <Block key={i} block={b} onNavigate={go} />)}
        </div>
        <Helpful key={article.id} articleId={article.id} />
        {others.length > 0 && (
          <nav aria-label={`More in ${section.title}`} className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-secondary)]">More in {section.title}</h2>
            <ul className="rounded-xl border border-[var(--border-subtle)] bg-white divide-y divide-[var(--border-subtle)] overflow-hidden">
              {others.map(a => (
                <li key={a.id}>
                  <HelpLink to={{ section: section.id, article: a.id }} onNavigate={go} className={linkRow}>
                    <span className="flex-1 text-sm font-medium text-[var(--text-primary)]">{a.title}</span>
                    <ChevronRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  </HelpLink>
                </li>
              ))}
            </ul>
          </nav>
        )}
        {needHelp}
      </article>
    );
  }

  if (section) {
    return (
      <div className="flex flex-col gap-5">
        <Breadcrumbs items={crumbs} />
        <div className="flex items-center gap-3">
          <span className="w-11 h-11 shrink-0 rounded-xl bg-[var(--brand-primary-tint)] text-[var(--brand-primary-hover)] flex items-center justify-center">
            <SectionIcon name={section.icon} className="w-5 h-5" />
          </span>
          <div className="flex flex-col">
            <h1 id="help-heading" tabIndex={-1} className="font-sports text-2xl font-bold tracking-tight text-[var(--text-primary)] outline-none">{section.title}</h1>
            <p className="text-sm text-[var(--text-secondary)]">{section.summary}</p>
          </div>
        </div>
        <ul className="rounded-xl border border-[var(--border-subtle)] bg-white divide-y divide-[var(--border-subtle)] overflow-hidden">
          {section.articles.map(a => (
            <li key={a.id}>
              <HelpLink to={{ section: section.id, article: a.id }} onNavigate={go} className={linkRow}>
                <span className="flex-1 text-sm font-medium text-[var(--text-primary)]">{a.title}</span>
                <ChevronRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
              </HelpLink>
            </li>
          ))}
        </ul>
        {needHelp}
      </div>
    );
  }

  // Help home
  return (
    <div className="flex flex-col gap-6">
      {showCrumbs && <Breadcrumbs items={crumbs} />}
      <header className="flex flex-col gap-1.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-primary-hover)]">Help centre</p>
        <h1 id="help-heading" tabIndex={-1} className="font-sports text-3xl font-bold tracking-tight text-[var(--text-primary)] outline-none">Fantasy Hockey 101</h1>
        <p className="text-sm text-[var(--text-secondary)]">How to play Jailbreak, and answers to common questions.</p>
      </header>

      <SearchField value={query} onChange={setQuery} label="Search help" placeholder="Search help, for example “waivers”" />

      {results ? (
        <section aria-label="Search results" className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-[var(--text-secondary)]">
            {results.length ? `${results.length} ${results.length === 1 ? 'result' : 'results'}` : 'No results'}
          </h2>
          {results.length > 0 && (
            <ul className="rounded-xl border border-[var(--border-subtle)] bg-white divide-y divide-[var(--border-subtle)] overflow-hidden">
              {results.map(({ section: s, article: a }) => (
                <li key={`${s.id}/${a.id}`}>
                  <HelpLink to={{ section: s.id, article: a.id }} onNavigate={go} className={linkRow}>
                    <span className="flex-1 flex flex-col">
                      <span className="text-sm font-medium text-[var(--text-primary)]">{a.title}</span>
                      <span className="text-xs text-[var(--text-secondary)]">{s.title}</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  </HelpLink>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <>
          <section aria-labelledby="help-topics" className="flex flex-col gap-3">
            <h2 id="help-topics" className="text-base font-semibold text-[var(--text-primary)]">Topics</h2>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {HELP_SECTIONS.map(s => (
                <li key={s.id}>
                  <HelpLink to={{ section: s.id }} onNavigate={go}
                    className="h-full flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-white p-3.5 hover:border-[var(--brand-primary)] cursor-pointer">
                    <span className="w-10 h-10 shrink-0 rounded-lg bg-[var(--brand-primary-tint)] text-[var(--brand-primary-hover)] flex items-center justify-center">
                      <SectionIcon name={s.icon} className="w-5 h-5" />
                    </span>
                    <span className="flex flex-col gap-0.5 min-w-0">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">{s.title}</span>
                      <span className="text-xs text-[var(--text-secondary)]">{s.summary}</span>
                    </span>
                  </HelpLink>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="help-popular" className="flex flex-col gap-3">
            <h2 id="help-popular" className="text-base font-semibold text-[var(--text-primary)]">Popular questions</h2>
            <ul className="rounded-xl border border-[var(--border-subtle)] bg-white divide-y divide-[var(--border-subtle)] overflow-hidden">
              {POPULAR.map(({ section: s, article: a }) => (
                <li key={`${s.id}/${a.id}`}>
                  <HelpLink to={{ section: s.id, article: a.id }} onNavigate={go} className={linkRow}>
                    <span className="flex-1 text-sm font-medium text-[var(--text-primary)]">{a.title}</span>
                    <ChevronRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  </HelpLink>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      {needHelp}
    </div>
  );
}
