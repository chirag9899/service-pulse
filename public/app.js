const get = (id) => document.getElementById(id);
const write = (id, text) => { get(id).textContent = text; };
const numbers = new Intl.NumberFormat('en-US');
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const dates = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dateRanges = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const number = (value) => numbers.format(value);
const currency = (value) => value === null ? '—' : dollars.format(value);
const rate = (value) => value === null ? '—' : `${value.toFixed(2)}%`;
const shortDate = (value) => dates.format(new Date(value));
const formatRange = ({ from, to }) => dateRanges.formatRange(new Date(from), new Date(to));
const controls = ['service', 'from', 'to', 'apply', 'toggle-dates'].map(get);
const dateToggle = get('toggle-dates');
const canvas = get('chart');
const daySelect = get('chart-day');
const tooltip = get('chart-tooltip');
const plot = { left: 44, right: 13, top: 12, bottom: 28 };
let current;
let pending;
let hoveredIndex = null;

function cell(row, value, tag = 'td') {
  const element = document.createElement(tag);
  if (value instanceof Node) element.append(value);
  else element.textContent = value;
  row.append(element);
  return element;
}

async function focusService(name, target = get('service')) {
  const params = new URLSearchParams({ ...current.filters, service: name });
  if (await load(params)) target.focus();
}

function draw() {
  if (!current) return;
  const context = canvas.getContext('2d');
  const { width, height } = canvas.getBoundingClientRect();
  if (!context || !width || !height) return;

  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  context.scale(scale, scale);

  const values = current.series.map(({ errorRate }) => errorRate);
  const max = Math.max(0, ...values.filter((value) => value !== null));
  const step = Math.ceil(max * 4 / 3) / 4 || 0.25;
  const { left, top } = plot;
  const right = width - plot.right;
  const bottom = height - plot.bottom;
  const x = (index) => values.length === 1 ? (left + right) / 2
    : left + (right - left) * index / (values.length - 1);
  const y = (value) => bottom - value / (step * 3) * (bottom - top);

  if (current.filters.service && current.comparison) {
    const halfDay = (right - left) / (2 * (values.length - 1));
    const { prior, latest } = current.comparison;
    for (const [interval, color] of [[prior, '#eef2f9'], [latest, '#e1f1e7']]) {
      const first = current.series.findIndex(({ date }) => date === interval.from);
      const last = current.series.findIndex(({ date }) => date === interval.to);
      const start = Math.max(left, x(first) - halfDay);
      const end = Math.min(right, x(last) + halfDay);
      context.fillStyle = color;
      context.fillRect(start, top, end - start, bottom - top);
    }
  }

  context.font = `500 12px ${getComputedStyle(canvas).fontFamily}`;
  context.textBaseline = 'middle';
  for (let level = 0; level <= 3; level++) {
    const gridY = y(level * step);
    context.strokeStyle = '#e0e8df';
    context.beginPath();
    context.moveTo(left, gridY);
    context.lineTo(right, gridY);
    context.stroke();
    context.fillStyle = '#50635a';
    context.textAlign = 'right';
    context.fillText(`${Number((level * step).toFixed(2))}%`, left - 7, gridY);
  }

  const initial = 0;
  const last = values.length - 1;
  const middle = Math.floor(last / 2);
  const ticks = new Set([initial, ...(last > 2 ? [middle] : []), last]);
  for (const index of ticks) {
    context.fillStyle = '#50635a';
    context.textAlign = ticks.size === 1 ? 'center' : index === initial ? 'left' : index === last ? 'right' : 'center';
    context.fillText(shortDate(current.series[index].date), x(index), height - 10);
  }

  const segments = [];
  let segment = [];
  values.forEach((value, index) => {
    if (value !== null) segment.push([x(index), y(value)]);
    else if (segment.length) {
      segments.push(segment);
      segment = [];
    }
  });
  if (segment.length) segments.push(segment);

  const gradient = context.createLinearGradient(0, top, 0, bottom);
  gradient.addColorStop(0, '#23765d36');
  gradient.addColorStop(1, '#23765d04');
  for (const points of segments) {
    const [start, end] = [points[0], points.at(-1)];
    context.beginPath();
    context.moveTo(...start);
    for (const point of points.slice(1)) context.lineTo(...point);
    context.lineTo(end[0], bottom);
    context.lineTo(start[0], bottom);
    context.closePath();
    context.fillStyle = gradient;
    context.fill();

    context.beginPath();
    context.moveTo(...start);
    for (const point of points.slice(1)) context.lineTo(...point);
    context.strokeStyle = '#1b7056';
    context.lineWidth = 2.5;
    context.lineJoin = 'round';
    context.stroke();
  }

  const selected = hoveredIndex ?? daySelect.selectedIndex;
  const value = values[selected];
  context.beginPath();
  context.moveTo(x(selected), top);
  context.lineTo(x(selected), bottom);
  context.strokeStyle = '#709388';
  context.lineWidth = 1;
  context.stroke();
  if (value === null) return;
  context.beginPath();
  context.arc(x(selected), y(value), 4, 0, Math.PI * 2);
  context.fillStyle = '#1b7056';
  context.fill();
  context.strokeStyle = '#fff';
  context.stroke();
}

function partialCoverage(day) {
  const missing = day.missingServices?.length ?? 0;
  if (day.points && missing) {
    return `${current.services.length - missing} of ${current.services.length} services reported`;
  }
  return '';
}

function showDay() {
  const day = current.series[daySelect.selectedIndex];
  const reported = day.points > 0;
  get('day-metrics').hidden = !reported;
  get('day-no-data').hidden = reported;
  write('day-requests', number(day.requests));
  write('day-errors', number(day.errors));
  write('day-rate', rate(day.errorRate));
  const coverage = partialCoverage(day);
  write('day-coverage', coverage ? `${coverage}. No report from ${day.missingServices.join(', ')}.` : '');
  draw();
}

function chartIndex(event) {
  const bounds = canvas.getBoundingClientRect();
  const x = event.clientX - bounds.left - plot.left;
  const width = bounds.width - plot.left - plot.right;
  if (!current || x < 0 || x > width) return null;
  return Math.round(x / width * (current.series.length - 1));
}

function showHover(index) {
  if (index === hoveredIndex) return;
  hoveredIndex = index;
  tooltip.hidden = index === null;
  if (index !== null) {
    const day = current.series[index];
    write('tooltip-date', dateRanges.format(new Date(day.date)));
    const description = day.requests ? `${rate(day.errorRate)} error rate` : 'Zero requests';
    write('tooltip-rate', day.points ? description : 'No data reported');
    write('tooltip-traffic', day.requests ? `${number(day.requests)} requests · ${number(day.errors)} failures` : '');
    write('tooltip-coverage', partialCoverage(day));

    const width = canvas.getBoundingClientRect().width;
    const fraction = current.series.length === 1 ? 0.5 : index / (current.series.length - 1);
    const x = plot.left + fraction * (width - plot.left - plot.right);
    const offset = x + tooltip.offsetWidth + 14 > width ? x - tooltip.offsetWidth - 10 : x + 10;
    tooltip.style.left = `${Math.max(4, offset)}px`;
  }
  draw();
}

function prepareInspection({ series, filters, comparison }) {
  hoveredIndex = null;
  tooltip.hidden = true;
  const selectedDay = daySelect.value;
  const options = document.createDocumentFragment();
  for (const day of series) {
    const label = dateRanges.format(new Date(day.date));
    options.append(new Option(day.points ? label : `${label} · No data`, day.date));
  }
  daySelect.replaceChildren(options);
  daySelect.value = series.some(({ date }) => date === selectedDay) ? selectedDay : filters.to;

  const showWeeks = Boolean(filters.service && comparison);
  get('comparison-periods').hidden = !showWeeks;
  if (showWeeks) {
    write('prior-interval', formatRange(comparison.prior));
    write('latest-interval', formatRange(comparison.latest));
  }
}

function showResults(data) {
  const { summary, services, series, alert, alertRules, filters, quality } = data;
  const { service } = filters;
  write('period', `${formatRange(filters)} · ${service || 'All services'}`);
  write('requests', data.records.length ? number(summary.requests) : '—');
  const reporting = services.filter((item) => item.days > 0).length;
  write('requests-note', reporting
    ? `${number(reporting)} reporting ${reporting === 1 ? 'service' : 'services'} · ${series.length} ${series.length === 1 ? 'day' : 'days'}`
    : 'No reports in this selection');
  write('rate', rate(summary.errorRate));
  write('errors-note', reporting ? `${number(summary.errors)} failed requests` : 'No error counts reported');
  write('cost', currency(summary.cost));
  const unavailableCosts = data.records.length - summary.costRecords;
  const costNote = unavailableCosts
    ? `${unavailableCosts} ${unavailableCosts === 1 ? 'record' : 'records'} without usable cost`
    : `${number(summary.costRecords)} daily cost records`;
  write('cost-note', reporting ? costNote : 'No costs reported');

  const reported = series.filter((point) => point.errorRate !== null);
  const peak = reported.reduce((highest, point) => !highest || point.errorRate > highest.errorRate ? point : highest, null);
  const emptyTrend = reporting ? 'No requests in the selected range.' : 'No data reported in the selected range.';
  write('trend-note', peak ? `Peak of ${rate(peak.errorRate)} on ${shortDate(peak.date)}` : emptyTrend);

  get('signal').classList.toggle('warning', Boolean(alert));
  get('investigate').hidden = !alert || Boolean(service);
  get('signal-rates').hidden = !alert;
  const excessErrors = alert?.change.excessErrors;
  get('signal-impact').hidden = !Number.isFinite(excessErrors);
  if (alert) {
    write('signal-title', alert.name);
    write('signal-value', `+${alert.change.delta.toFixed(2)} pp`);
    write('signal-prior', rate(alert.change.before));
    write('signal-latest', rate(alert.change.after));
    if (Number.isFinite(excessErrors)) write('signal-excess', number(excessErrors));
    write('signal-note', '');
    write('investigate', `Investigate ${alert.name}`);
  } else {
    const comparison = services.some((item) => item.change !== null);
    write('signal-title', comparison ? 'No alert' : 'More data needed');
    write('signal-value', '');
    write('signal-note', comparison
      ? 'No service met the alert criteria in this range.'
      : `Select at least 14 days. Each week needs ${alertRules.minimumDays} reported days and ${number(alertRules.minimumRequests)} requests per service.`);
  }
  const target = (alert ?? (service ? services[0] : null))?.target ?? null;
  write('signal-target', target === null ? '' : `Error-rate target ${rate(target)}`);

  const table = document.createDocumentFragment();
  for (const item of services) {
    const row = document.createElement('tr');
    const link = document.createElement('button');
    link.type = 'button';
    link.className = 'service-link';
    link.textContent = item.name;
    link.addEventListener('click', () => focusService(item.name));
    cell(row, service ? item.name : link, 'th').scope = 'row';
    cell(row, rate(item.errorRate));
    cell(row, item.days ? number(item.errors) : '—');
    cell(row, item.days ? number(item.requests) : '—');
    cell(row, item.medianP95 === null ? '—' : `${number(item.medianP95)} ms`);
    cell(row, currency(item.cost));
    const coverage = cell(row, `${item.days} / ${item.expectedDays}`);
    coverage.classList.toggle('incomplete', item.days < item.expectedDays);
    table.append(row);
  }
  get('rows').replaceChildren(table);

  const gaps = services.reduce((total, item) => total + item.expectedDays - item.days, 0);
  const explanations = [
    `${number(quality.input)} input records across the full dataset.`,
    quality.duplicates && `${quality.duplicates} exact duplicate rows collapsed.`,
    quality.conflicts && `${quality.conflicts} conflicting duplicate rows skipped. The first record was kept.`,
    quality.normalizedServices && `${quality.normalizedServices} service names normalized.`,
    quality.missingLatency && `${quality.missingLatency} unavailable p95 values omitted from latency calculations.`,
    quality.excludedCosts && `${quality.excludedCosts} invalid cost values omitted from spend.`,
    quality.rejected && `${quality.rejected} malformed records skipped.`,
    gaps && `${gaps} service-days have no report in this selection.`,
  ].filter(Boolean).map((message) => {
    const li = document.createElement('li');
    li.textContent = message;
    return li;
  });
  get('quality-list').replaceChildren(...explanations);
  prepareInspection(data);
  get('dashboard').hidden = false;
  write('status', `Dashboard updated. ${reporting} reporting services. ${get('trend-note').textContent}`);
  showDay();
}

async function load(params = new URLSearchParams()) {
  pending?.abort();
  const request = new AbortController();
  pending = request;
  get('notice').hidden = true;
  try {
    const response = await fetch(`/api/usage?${params}`, { signal: request.signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    if (pending !== request) return false;
    if (!current) {
      for (const name of data.serviceOptions) get('service').add(new Option(name, name));
      for (const field of [get('from'), get('to')]) {
        field.min = data.dates.from;
        field.max = data.dates.to;
      }
      if (data.source === 'example') {
        write('source', 'Example data');
        get('source').hidden = false;
      }
      for (const control of controls) control.disabled = false;
    }
    current = data;
    get('from').value = data.filters.from;
    get('to').value = data.filters.to;
    get('service').value = data.filters.service;
    showResults(data);
    return true;
  } catch (error) {
    if (request.signal.aborted) return false;
    write('notice', error.message || 'The dashboard could not load.');
    get('notice').hidden = false;
    write('status', 'The dashboard could not update.');
    return false;
  }
}

function loadFilters() {
  return load(new URLSearchParams(new FormData(get('filters'))));
}

get('filters').addEventListener('submit', async (event) => {
  event.preventDefault();
  const applied = await loadFilters();
  if (applied && dateToggle.getClientRects().length && dateToggle.getAttribute('aria-expanded') === 'true') {
    dateToggle.setAttribute('aria-expanded', 'false');
    dateToggle.focus();
  }
});
dateToggle.addEventListener('click', () => {
  const expanded = dateToggle.getAttribute('aria-expanded') === 'true';
  dateToggle.setAttribute('aria-expanded', String(!expanded));
});
get('service').addEventListener('change', (event) => focusService(event.currentTarget.value));
get('investigate').addEventListener('click', () => {
  if (current.alert) focusService(current.alert.name, get('trend-title'));
});
daySelect.addEventListener('change', showDay);
canvas.addEventListener('pointermove', (event) => {
  if (event.pointerType !== 'touch') showHover(chartIndex(event));
});
canvas.addEventListener('pointerleave', () => showHover(null));
canvas.addEventListener('click', (event) => {
  const index = chartIndex(event);
  if (index === null) return;
  daySelect.selectedIndex = index;
  showDay();
});
new ResizeObserver(draw).observe(canvas.parentElement);
load();
