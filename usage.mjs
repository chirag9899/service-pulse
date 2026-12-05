const day = 86_400_000;
const metricNames = ['requests', 'errors', 'p95_ms', 'cost_usd'];

export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function shiftDate(date, days) {
  return new Date(Date.parse(date) + days * day).toISOString().slice(0, 10);
}

function validCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function prepareUsage(input) {
  if (!Array.isArray(input)) throw new TypeError('The dataset must contain an array of usage records.');

  const quality = {
    input: input.length, duplicates: 0, conflicts: 0, normalizedServices: 0,
    missingLatency: 0, excludedCosts: 0, rejected: 0,
  };
  const unique = new Map();
  for (const item of input) {
    const service = typeof item?.service === 'string' ? item.service.trim().toLowerCase() : '';
    const region = typeof item?.region === 'string' ? item.region.trim().toLowerCase() : '';
    if (!isDate(item?.date) || !service || !region || !validCount(item.requests)
      || !validCount(item.errors) || item.errors > item.requests) {
      quality.rejected++;
      continue;
    }

    const key = JSON.stringify([item.date, service, region]);
    const originalMetrics = metricNames.map((name) => item[name]);
    const existing = unique.get(key);
    if (existing) {
      if (originalMetrics.every((value, index) => value === existing.originalMetrics[index])) {
        quality.duplicates++;
      } else {
        quality.conflicts++;
      }
      continue;
    }

    const p95_ms = Number.isFinite(item.p95_ms) && item.p95_ms >= 0 ? item.p95_ms : null;
    const cost = Number.isFinite(item.cost_usd) && item.cost_usd >= 0 ? item.cost_usd : null;
    if (item.service !== service) quality.normalizedServices++;
    if (p95_ms === null) quality.missingLatency++;
    if (cost === null) quality.excludedCosts++;
    unique.set(key, {
      originalMetrics,
      record: {
        date: item.date, service, region, requests: item.requests, errors: item.errors,
        p95_ms, cost_usd: cost === null ? null : Math.round(cost * 100) / 100,
      },
    });
  }

  const records = [...unique.values()].map(({ record }) => record)
    .sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service)
      || a.region.localeCompare(b.region));
  const services = [...new Set(records.map((row) => row.service))].sort();
  const dates = { from: records.at(0)?.date ?? null, to: records.at(-1)?.date ?? null };
  return { records, services, dates, quality };
}

function tally(records) {
  let requests = 0;
  let errors = 0;
  let costCents = 0;
  let costRecords = 0;
  for (const row of records) {
    requests += row.requests;
    errors += row.errors;
    if (row.cost_usd !== null) {
      costCents += Math.round(row.cost_usd * 100);
      costRecords++;
    }
  }
  return {
    requests, errors, errorRate: requests ? errors / requests * 100 : null,
    cost: costRecords ? costCents / 100 : null, costRecords,
  };
}

function median(values) {
  const sorted = values.filter((value) => value !== null).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function compareWeeks(records, end) {
  const recentFrom = shiftDate(end, -6);
  const earlierFrom = shiftDate(end, -13);
  const earlier = records.filter(({ date }) => date >= earlierFrom && date < recentFrom);
  const recent = records.filter(({ date }) => date >= recentFrom && date <= end);
  if ([earlier, recent].some((window) => new Set(window.map((row) => row.date)).size < 5)) return null;
  const before = tally(earlier);
  const after = tally(recent);
  if (before.errorRate === null || after.errorRate === null) return null;
  return { before: before.errorRate, after: after.errorRate, delta: after.errorRate - before.errorRate };
}

export function reportUsage(dataset, filters) {
  const { from, to, service } = filters;
  const records = dataset.records.filter((row) => row.date >= from && row.date <= to
    && (!service || row.service === service));
  const dayCount = Math.round((Date.parse(to) - Date.parse(from)) / day) + 1;
  const series = Array.from({ length: dayCount }, (_, index) => {
    const date = shiftDate(from, index);
    const daily = records.filter((row) => row.date === date);
    return { date, points: daily.length, ...tally(daily) };
  });
  const names = service ? [service] : dataset.services;
  const services = names.map((name) => {
    const rows = records.filter((row) => row.service === name);
    return {
      name, ...tally(rows), medianP95: median(rows.map((row) => row.p95_ms)),
      days: new Set(rows.map((row) => row.date)).size, expectedDays: dayCount,
      change: dayCount >= 14 ? compareWeeks(rows, to) : null,
    };
  }).sort((a, b) => b.errors - a.errors || a.name.localeCompare(b.name));

  const alert = services.filter((item) => item.change && item.change.delta >= 0.2)
    .sort((a, b) => b.change.delta - a.change.delta)[0] ?? null;
  return { filters, records, services, series, summary: tally(records), alert };
}
