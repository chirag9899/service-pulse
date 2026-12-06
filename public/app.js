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
const controls = ['service', 'from', 'to', 'apply'].map(get);
let current;
let pending;

function cell(row, value, tag = 'td') {
  const element = document.createElement(tag);
  if (value instanceof Node) element.append(value);
  else element.textContent = value;
  row.append(element);
  return element;
}

function focusService(name) {
  get('service').value = name;
  get('service').focus();
  get('filters').requestSubmit();
}

function draw() {
  if (!current) return;
  const canvas = get('chart');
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
  const left = 44;
  const right = width - 13;
  const top = 12;
  const bottom = height - 28;
  const x = (index) => values.length === 1 ? (left + right) / 2
    : left + (right - left) * index / (values.length - 1);
  const y = (value) => bottom - value / (step * 3) * (bottom - top);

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

    context.beginPath();
    context.arc(...end, 4, 0, Math.PI * 2);
    context.fillStyle = '#1b7056';
    context.fill();
    context.lineWidth = 1.5;
    context.strokeStyle = '#fff';
    context.stroke();
  }
}

function showResults(data) {
  const { summary, services, series, alert, filters, quality } = data;
  const { from, to, service } = filters;
  const range = dateRanges.formatRange(new Date(from), new Date(to));
  write('period', `${range} · ${service || 'All services'}`);
  write('requests', number(summary.requests));
  const reporting = services.filter((item) => item.days > 0).length;
  write('requests-note', `${number(reporting)} reporting ${reporting === 1 ? 'service' : 'services'} · ${series.length} ${series.length === 1 ? 'day' : 'days'}`);
  write('rate', rate(summary.errorRate));
  write('errors-note', `${number(summary.errors)} failed requests`);
  write('cost', currency(summary.cost));
  const unavailableCosts = data.records.length - summary.costRecords;
  write('cost-note', unavailableCosts
    ? `${unavailableCosts} ${unavailableCosts === 1 ? 'record' : 'records'} without usable cost`
    : `${number(summary.costRecords)} daily cost records`);

  const reported = series.filter((point) => point.errorRate !== null);
  const peak = reported.reduce((highest, point) => !highest || point.errorRate > highest.errorRate ? point : highest, null);
  write('trend-note', peak ? `Peak of ${rate(peak.errorRate)} on ${shortDate(peak.date)}` : 'No request volume in the selected range.');

  get('signal').classList.toggle('warning', Boolean(alert));
  get('investigate').hidden = !alert || Boolean(service);
  if (alert) {
    write('signal-title', alert.name);
    write('signal-value', `+${alert.change.delta.toFixed(2)} pp`);
    write('signal-note', `The error rate rose from ${rate(alert.change.before)} to ${rate(alert.change.after)}.`);
  } else {
    const comparison = services.some((item) => item.change !== null);
    write('signal-title', comparison ? 'No material increase' : 'More data needed');
    write('signal-value', '');
    write('signal-note', comparison
      ? 'No comparable service rose by at least 0.20 percentage points.'
      : 'Select at least 14 days. Each week needs five reported days per service.');
  }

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
    cell(row, number(item.errors));
    cell(row, number(item.requests));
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
  get('dashboard').hidden = false;
  write('status', `Dashboard updated. ${reporting} reporting services. ${get('trend-note').textContent}`);
  draw();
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
    if (pending !== request) return;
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
  } catch (error) {
    if (request.signal.aborted) return;
    write('notice', error.message || 'The dashboard could not load.');
    get('notice').hidden = false;
    write('status', 'The dashboard could not update.');
  }
}

get('filters').addEventListener('submit', (event) => {
  event.preventDefault();
  load(new URLSearchParams(new FormData(event.currentTarget)));
});
get('service').addEventListener('change', () => get('filters').requestSubmit());
get('investigate').addEventListener('click', () => {
  if (current.alert) focusService(current.alert.name);
});
new ResizeObserver(draw).observe(get('chart').parentElement);
load();
