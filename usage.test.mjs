import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import hostedUsage from './api/usage.mjs';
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
  assert.deepEqual(report.comparison, {
    prior: { from: '2026-10-01', to: '2026-10-07' },
    latest: { from: '2026-10-08', to: '2026-10-14' },
  });
  assert.deepEqual(report.alert.change, { before: 1, after: 3, delta: 2, excessErrors: 28 });
  assert.ok(Math.abs(report.summary.errorRate - 100 * 49 / 2100) < 1e-10);
  assert.equal(reportUsage(data, { from: '2026-10-02', to: data.dates.to, service: '' }).alert, null);
});

test('ranks alerts by target breach and skips low-traffic comparisons', () => {
  const daily = Array.from({ length: 14 }, (_, index) => {
    const date = `2026-10-${String(index + 1).padStart(2, '0')}`;
    return [
      { ...base, date, requests: 1_000, errors: index < 7 ? 10 : 40 },
      { ...base, date, service: 'worker', requests: 1_000, errors: index < 7 ? 10 : 30 },
      { ...base, date, service: 'in-budget', requests: 1_000, errors: index < 7 ? 10 : 70 },
      { ...base, date, service: 'quiet', requests: 2, errors: index < 7 ? 0 : 1 },
    ];
  }).flat();

  const data = prepareUsage(daily, { ' Edge ': 3.75, worker: 1.5, 'in-budget': 10 });
  const report = reportUsage(data, { ...data.dates, service: '' });
  assert.equal(report.alert.name, 'worker');
  assert.equal(report.alert.target, 1.5);
  assert.equal(report.services.find(({ name }) => name === 'quiet').change, null);
  assert.equal(reportUsage(data, { ...data.dates, service: 'in-budget' }).alert, null);
  assert.throws(() => prepareUsage(daily, { edge: '1.5%' }), /percentage/);
});

test('distinguishes a missing report from a reported day with zero requests', () => {
  const data = prepareUsage([
    { ...base, requests: 0, errors: 0 },
    { ...base, date: '2026-10-03' },
  ]);
  const { series } = reportUsage(data, { ...data.dates, service: 'edge' });
  assert.deepEqual(series.map(({ points, requests, errorRate }) => [points, requests, errorRate]), [
    [1, 0, null], [0, 0, null], [1, 200, 2],
  ]);
  assert.deepEqual(series.map(({ missingServices }) => missingServices), [[], ['edge'], []]);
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
  const overview = await (await fetch(`${url}/api/usage`)).json();
  assert.deepEqual(overview.series.map(({ missingServices }) => missingServices), [['batch'], ['edge']]);
  assert.equal((await fetch(`${url}/api/usage?from=2026-10-31`)).status, 400);
  assert.equal((await fetch(`${url}/service-usage.json`)).status, 404);
});

test('serves synthetic data through the hosted API entry point', async (context) => {
  const server = createServer(hostedUsage);
  await new Promise((ready, fail) => server.once('error', fail).listen(0, '127.0.0.1', ready));
  context.after(() => new Promise((done) => server.close(done)));
  const url = `http://127.0.0.1:${server.address().port}/api/usage?service=catalog`;
  const result = await fetch(url);
  assert.equal(result.status, 200);
  const report = await result.json();
  assert.equal(report.source, 'example');
  assert.equal(report.filters.service, 'catalog');
  assert.equal(report.records.length, 30);
  assert.equal(report.alert.name, 'catalog');
});
