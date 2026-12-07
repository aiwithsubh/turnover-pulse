import { useMemo } from 'react';
import { AlertCard } from '../components/AlertCard';
import { CoverageChart, ScoreBars } from '../components/charts';
import { Delta, EmptyState, ScorePill } from '../components/ui';
import { WebhookPanel } from '../components/WebhookPanel';
import { alertsForAccount, RULES } from '../lib/alerts';
import { baselineCoverage, cleanerStats, coverageSeries, homeFailures } from '../lib/analytics';
import { healthScore } from '../lib/score';
import { href } from '../state/router';
import { useDemo } from '../state/store';
import { NotFoundView } from './NotFoundView';

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

export function AccountView({ id }: { id: string }) {
  const { ds, deltas } = useDemo();
  const account = ds.accounts.find((a) => a.id === id);
  const data = useMemo(() => {
    if (!account) return null;
    return {
      health: healthScore(ds, id),
      alerts: alertsForAccount(ds, id),
      coverage: coverageSeries(ds, id, 30),
      homes: homeFailures(ds, id, 30).filter((h) => h.failed > 0),
      cleaners: cleanerStats(ds, id, 30),
      baseline: baselineCoverage(ds, id),
    };
  }, [ds, id, account]);

  if (!account || !data) return <NotFoundView what={`Account “${id}”`} />;
  const { health, alerts, coverage, homes, cleaners, baseline } = data;
  const delta = deltas[id];

  return (
    <>
      <nav className="crumbs" aria-label="Breadcrumb">
        <a href={href({ name: 'home' })}>← All accounts</a>
      </nav>
      <div className="page-head">
        <div>
          <span className="label">
            {account.pms} · {account.tier} tier · {account.homeCount} homes
          </span>
          <h1>{account.name}</h1>
          <p>
            {baseline.baselined} of {account.homeCount} homes have a baseline. Ops lead: {account.opsLead.name}.
          </p>
        </div>
        <div className="big-score" data-testid="account-score" data-score={health.score.toFixed(4)}>
          <span className="num">{health.score.toFixed(1)}</span>
          <div className="stack" style={{ gap: 6 }}>
            <ScorePill score={health.score} />
            {delta ? <Delta before={delta.before} after={delta.after} /> : null}
          </div>
        </div>
      </div>

      <div className="grid grid-2">
        <section className="card" aria-labelledby="sb-title">
          <div className="card-head">
            <h2 id="sb-title">Score breakdown</h2>
            <span className="card-sub">last 14 days</span>
          </div>
          <ScoreBars parts={health.parts} />
        </section>
        <section className="card" aria-labelledby="cov-title">
          <div className="card-head">
            <h2 id="cov-title">Inspection coverage</h2>
            <span className="card-sub">daily, last 30 days</span>
          </div>
          <CoverageChart points={coverage} threshold={RULES.coverage.threshold} />
        </section>
      </div>

      <div className="grid grid-2 section" style={{ alignItems: 'start' }}>
        <section className="card" aria-labelledby="al-title">
          <div className="card-head">
            <h2 id="al-title">Alerts</h2>
            <span className="card-sub">{alerts.length} open</span>
          </div>
          {alerts.length === 0 ? (
            <EmptyState title="No open alerts">Nothing needs action on this account today.</EmptyState>
          ) : (
            <div data-testid="alert-list">
              {alerts.map((a) => (
                <AlertCard key={a.id} alert={a} />
              ))}
            </div>
          )}
        </section>
        <WebhookPanel accountId={id} accountName={account.name} />
      </div>

      <div className="grid grid-2 section" style={{ alignItems: 'start' }}>
        <section className="card" aria-labelledby="hf-title" style={{ padding: 0 }}>
          <div className="card-head" style={{ padding: '22px 24px 0' }}>
            <h2 id="hf-title">Homes with failed recordings</h2>
            <span className="card-sub">last 30 days</span>
          </div>
          {homes.length === 0 ? (
            <EmptyState title="No failed recordings">Every recording in the last 30 days went through.</EmptyState>
          ) : (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Homes with failed recordings table">
              <table data-testid="home-failures">
                <thead>
                  <tr>
                    <th scope="col">Home</th>
                    <th scope="col" className="num">
                      Inspections
                    </th>
                    <th scope="col" className="num">
                      Failed
                    </th>
                    <th scope="col" className="num">
                      Too short
                    </th>
                    <th scope="col">Recorded by</th>
                  </tr>
                </thead>
                <tbody>
                  {homes.slice(0, 10).map((h) => (
                    <tr key={h.propertyId}>
                      <td>{h.name}</td>
                      <td className="num mono">{h.inspections}</td>
                      <td className="num mono">
                        {h.failed} <span className="muted">({pct(h.failRate)})</span>
                      </td>
                      <td className="num mono">{h.tooShort}</td>
                      <td className="muted">{h.cleaners.join(', ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className="card" aria-labelledby="cl-title" style={{ padding: 0 }}>
          <div className="card-head" style={{ padding: '22px 24px 0' }}>
            <h2 id="cl-title">Cleaners</h2>
            <span className="card-sub">last 30 days, highest failure rate first</span>
          </div>
          {cleaners.length === 0 ? (
            <EmptyState title="No cleaner activity yet" />
          ) : (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Cleaners table">
              <table data-testid="cleaner-table">
                <thead>
                  <tr>
                    <th scope="col">Cleaner</th>
                    <th scope="col">Lang.</th>
                    <th scope="col" className="num">
                      Inspections
                    </th>
                    <th scope="col" className="num">
                      Failure rate
                    </th>
                    <th scope="col" className="num">
                      Checklist misses
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {cleaners.slice(0, 10).map((c) => (
                    <tr key={c.cleanerId}>
                      <td>{c.name}</td>
                      <td>{c.language === 'es' ? 'ES' : 'EN'}</td>
                      <td className="num mono">{c.inspections}</td>
                      <td className="num mono">{pct(c.failRate)}</td>
                      <td className="num mono">{c.checklistMisses}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <p className="section">
        <a className="btn" href={href({ name: 'recap', id })}>
          Open weekly owner recap →
        </a>
      </p>
    </>
  );
}
