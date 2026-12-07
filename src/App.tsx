import { useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ui';
import { apiStatus, fetchUsage, type ApiMode, type UsageToday } from './lib/api';
import { href, useRoute, type Route } from './state/router';
import { DemoProvider, useDemo } from './state/store';
import { AccountView } from './views/AccountView';
import { ClaimView } from './views/ClaimView';
import { HomeView } from './views/HomeView';
import { NotFoundView } from './views/NotFoundView';
import { RecapView } from './views/RecapView';

// All views ship in one bundle on purpose: once the page has loaded, the app keeps
// working with the network off (lazy-loaded chunks would fail to fetch offline).

function routeKey(r: Route): string {
  return JSON.stringify(r);
}

function View({ route }: { route: Route }) {
  switch (route.name) {
    case 'home':
      return <HomeView />;
    case 'account':
      return <AccountView id={route.id} />;
    case 'claim':
      return <ClaimView id={route.id} findingId={route.findingId} />;
    case 'recap':
      return <RecapView id={route.id} />;
    case 'notfound':
      return <NotFoundView />;
  }
}

const TITLES: Record<Route['name'], string> = {
  home: 'Accounts',
  account: 'Account',
  claim: 'Claim packet',
  recap: 'Weekly recap',
  notfound: 'Not found',
};

function ModeBadge({ mode }: { mode: ApiMode }) {
  if (mode === 'checking') return <span className="pill pill-neutral">Checking backend…</span>;
  if (mode === 'connected')
    return (
      <span className="pill pill-ok pill-mode" data-testid="mode-badge">
        <span className="dot" aria-hidden="true" />
        Worker connected
      </span>
    );
  return (
    <span className="pill pill-neutral" data-testid="mode-badge" title="Running fully in your browser. Drafts use the built-in templates.">
      Local mode
    </span>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  const toggle = () => {
    const next = !dark;
    setDark(next);
    if (next) document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    try {
      localStorage.setItem('tp-theme', next ? 'dark' : 'light');
    } catch {
      // storage unavailable (private mode): the toggle still works for this visit
    }
  };
  return (
    <button type="button" className="btn btn-sm btn-ghost" aria-pressed={dark} onClick={toggle}>
      {dark ? 'Light' : 'Dark'}
    </button>
  );
}

function Shell() {
  const route = useRoute();
  const { reset } = useDemo();
  const [mode, setMode] = useState<ApiMode>('checking');
  const [usage, setUsage] = useState<UsageToday | null>(null);

  useEffect(() => {
    let live = true;
    void apiStatus().then((m) => {
      if (!live) return;
      setMode(m);
      if (m === 'connected') void fetchUsage().then((u) => live && setUsage(u));
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    document.title = `${TITLES[route.name]} · Turnover Pulse`;
  }, [route]);

  return (
    <>
      <a className="skip-link" href="#main" onClick={(e) => {
        e.preventDefault();
        document.getElementById('main')?.focus();
      }}>
        Skip to content
      </a>
      <header className="topbar">
        <div className="shell">
          <a className="brand" href={href({ name: 'home' })}>
            <span className="brand-mark" aria-hidden="true">
              T
            </span>
            Turnover Pulse
          </a>
          <span className="concept-tag">Customer-success console · unofficial concept</span>
          <span className="topbar-spacer" />
          <ModeBadge mode={mode} />
          <ThemeToggle />
          <button type="button" className="btn btn-sm" onClick={reset}>
            Reset demo
          </button>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <div className="shell">
          <ErrorBoundary name={route.name} resetKey={routeKey(route)}>
            <View route={route} />
          </ErrorBoundary>
        </div>
      </main>
      <footer className="site">
        <div className="shell">
          <span data-testid="disclaimer">Unofficial concept built on RapidEye’s public API docs. All accounts and data are synthetic.</span>
          <span className="mono">
            {usage ? `AI usage today: ${usage.calls}/${usage.cap} (${usage.llm} LLM, ${usage.fallbacks} template)` : mode === 'connected' ? 'AI usage today: —' : 'Drafts: built-in templates'}
          </span>
        </div>
      </footer>
    </>
  );
}

export function App() {
  return (
    <DemoProvider>
      <Shell />
    </DemoProvider>
  );
}
