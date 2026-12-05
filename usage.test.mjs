import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDashboard } from './server.mjs';
import { prepareUsage, reportUsage } from './usage.mjs';

const base = {
  date: '2026-10-01', service: 'Edge', region: 'east',
  requests: 200, errors: 4, p95_ms: 120, cost_usd: 30,
};

test('cleans the feed and keeps usable metrics from a partially broken row', () => {
  const data = prepareUsage([
    base, { ...base }, { ...base, requests: 300 },
    { ...base, date: '2026-10-03', service: ' edge ', p95_ms: null, cost_usd: -45, requests: 100, errors: 5 },
    { ...base, date: '2026-10-04', requests: 2, errors: 3 },
  ]);
  const report = reportUsage(data, { ...data.dates, service: 'edge' });

  assert.deepEqual(data.services, ['edge']);
  assert.deepEqual(data.quality, {
    input: 5, duplicates: 1, conflicts: 1, normalizedServices: 2,
    missingLatency: 1, excludedCosts: 1, rejected: 1,
  });
  assert.deepEqual(report.summary, {
    requests: 300, errors: 9, errorRate: 3, cost: 30, costRecords: 1,
  });
  assert.equal(report.services[0].medianP95, 120);
  assert.equal(report.series[1].errorRate, null);
  assert.equal(report.services[0].days, 2);
  assert.equal(report.services[0].expectedDays, 3);
});

test('compares consecutive weeks and uses request-weighted rates', () => {
  const data = prepareUsage(Array.from({ length: 14 }, (_, index) => ({
    ...base, date: `2026-10-${String(index + 1).padStart(2, '0')}`,
    requests: index < 7 ? 100 : 200, errors: index < 7 ? 1 : 6,
  })));
  const report = reportUsage(data, { ...data.dates, service: '' });
  assert.equal(report.alert.name, 'edge');
  assert.deepEqual(report.alert.change, { before: 1, after: 3, delta: 2 });
  assert.ok(Math.abs(report.summary.errorRate - 100 * 49 / 2100) < 1e-10);
  assert.equal(reportUsage(data, { from: '2026-10-02', to: data.dates.to, service: '' }).alert, null);
});

test('serves the dashboard and filters API results', async (context) => {
  const records = [base, { ...base, service: 'batch', date: '2026-10-02' }];
  const server = createDashboard(records, 'example');
  await new Promise((ready, fail) => server.once('error', fail).listen(0, '127.0.0.1', ready));
  context.after(() => new Promise((done) => server.close(done)));
  const url = `http://127.0.0.1:${server.address().port}`;

  const home = await fetch(url);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Service overview/);
  const usage = await fetch(`${url}/api/usage?service=batch&from=2026-10-02&to=2026-10-02`);
  const report = await usage.json();
  assert.equal(usage.status, 200);
  assert.equal(report.records.length, 1);
  assert.equal(report.records[0].service, 'batch');
  assert.equal((await fetch(`${url}/api/usage?from=2026-10-31`)).status, 400);
  assert.equal((await fetch(`${url}/service-usage.json`)).status, 404);
});
