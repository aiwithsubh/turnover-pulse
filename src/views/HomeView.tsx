import { useMemo } from 'react';
import { Sparkline } from '../components/charts';
import { ScorePill } from '../components/ui';
import { alertsForAccount } from '../lib/alerts';
import { damageDollarsAtRisk, inspectionsLast24h } from '../lib/analytics';
import { healthScore, scoreSparkline } from '../lib/score';
import { href } from '../state/router';
import { useDemo } from '../state/store';

export function HomeView() {
  const { ds } = useDemo();
  const rows = useMemo(
    () =>
      ds.accounts
        .map((a) => {
          const h = healthScore(ds, a.id);
          const alerts = alertsForAccount(ds, a.id);
          return { account: a, health: h, alerts, spark: scoreSparkline(ds, a.id) };
        })
        .sort((x, y) => x.health.score - y.health.score),
    [ds],
  );
  const atRisk = rows.filter((r) => r.health.status === 'at_risk').length;
  const openAlerts = rows.reduce((s, r) => s + r.alerts.length, 0);
  const dollars = damageDollarsAtRisk(ds);
  const last24 = inspectionsLast24h(ds);
  const today = new Date(ds.now).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <>
      <div className="page-head">
        <div>
          <span className="label">Morning check · {today}</span>
          <h1>
            {ds.accounts.length} accounts. {atRisk} at risk, {openAlerts} things to fix.
          </h1>
          <p>Sorted by health, lowest first. Each score covers the last 14 days of turnovers, recordings, checklists and findings.</p>
        </div>
      </div>

      <section className="grid grid-kpi" aria-label="Summary">
        <div className="card kpi">
          <div className="kpi-label">Accounts at risk</div>
          <div className="kpi-value" data-testid="kpi-at-risk">
            {atRisk}
          </div>
          <div className="kpi-note">health score under 60</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">Open alerts</div>
          <div className="kpi-value" data-testid="kpi-alerts">
            {openAlerts}
          </div>
          <div className="kpi-note">across all accounts</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">Damage $ in claim window</div>
          <div className="kpi-value" data-testid="kpi-dollars">
            ${dollars.toLocaleString('en-US')}
          </div>
          <div className="kpi-note">new, unclaimed damage, ≤ 14 days old</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">Inspections, last 24h</div>
          <div className="kpi-value" data-testid="kpi-24h">
            {last24}
          </div>
          <div className="kpi-note">all accounts</div>
        </div>
      </section>

      <section className="card section" aria-labelledby="acc-title" style={{ padding: 0 }}>
        <div className="card-head" style={{ padding: '22px 24px 0' }}>
          <div>
            <span className="label">Book of business</span>
            <h2 id="acc-title">Accounts</h2>
          </div>
          <span className="card-sub">Open an account to see why, and the drafted fix</span>
        </div>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Accounts table">
          <table className="accounts-table" data-testid="accounts-table">
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col">PMS</th>
                <th scope="col">Tier</th>
                <th scope="col" className="num">
                  Homes
                </th>
                <th scope="col">Health</th>
                <th scope="col">14-day trend</th>
                <th scope="col">Top alert</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ account, health, alerts, spark }) => (
                <tr key={account.id} className="clickable" data-account={account.id}>
                  <td>
                    <a className="row-link" href={href({ name: 'account', id: account.id })}>
                      {account.name}
                    </a>
                  </td>
                  <td data-label="PMS">{account.pms}</td>
                  <td data-label="Tier">{account.tier}</td>
                  <td className="num mono" data-label="Homes">
                    {account.homeCount}
                  </td>
                  <td data-label="Health">
                    <ScorePill score={health.score} />
                  </td>
                  <td data-label="Trend">
                    <Sparkline values={spark} label={`${account.name} health`} />
                  </td>
                  <td className="top-alert" data-label="Top alert">
                    {alerts[0] ? alerts[0].title : <span className="muted">No open alerts</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
