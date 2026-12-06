import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { exampleTargets, exampleUsage } from './example.mjs';
import { isDate, prepareUsage, reportUsage } from './usage.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
]);

async function loadInput(path) {
  const file = path ? resolve(path) : new URL('./service-usage.json', import.meta.url);
  try {
    return { input: JSON.parse(await readFile(file, 'utf8')), source: 'supplied' };
  } catch (error) {
    if (path || error.code !== 'ENOENT') throw error;
    return { input: exampleUsage(), source: 'example' };
  }
}

export function createHandler(input, source, targets = source === 'example' ? exampleTargets : {}) {
  const dataset = prepareUsage(input, targets);
  if (!dataset.dates.from) throw new Error('The dataset has no usable records.');

  return async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'");
    const json = (code, payload) => {
      response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify(payload));
    };

    try {
      if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET');
        return json(405, { error: 'Use GET to request dashboard data.' });
      }

      const url = new URL(request.url, 'http://localhost');
      if (url.pathname === '/api/usage') {
        const from = url.searchParams.get('from') ?? dataset.dates.from;
        const to = url.searchParams.get('to') ?? dataset.dates.to;
        const service = url.searchParams.get('service') ?? '';
        if (!isDate(from) || !isDate(to) || from > to
          || from < dataset.dates.from || to > dataset.dates.to) {
          return json(400, { error: 'Choose a valid date range within the dataset.' });
        }
        if (service && !dataset.services.includes(service)) {
          return json(400, { error: 'Choose a service in the dataset.' });
        }

        return json(200, {
          source, dates: dataset.dates, serviceOptions: dataset.services,
          quality: dataset.quality, ...reportUsage(dataset, { from, to, service }),
        });
      }

      if (!assets.has(url.pathname)) return json(404, { error: 'Page not found.' });
      const [filename, type] = assets.get(url.pathname);
      const body = await readFile(new URL(`./public/${filename}`, import.meta.url));
      response.writeHead(200, { 'Content-Type': type });
      response.end(body);
    } catch (error) {
      console.error(error);
      json(500, { error: 'The dashboard could not load. Check the server log.' });
    }
  };
}

export function createDashboard(input, source, targets) {
  return createServer(createHandler(input, source, targets));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const { input, source } = await loadInput(process.argv[2]);
    const targetsFile = process.env.USAGE_TARGETS_FILE;
    const targets = targetsFile ? JSON.parse(await readFile(targetsFile, 'utf8')) : undefined;
    const hostname = '127.0.0.1';
    const port = Number(process.env.PORT ?? 3000);
    const server = createDashboard(input, source, targets);
    await new Promise((ready, fail) => server.once('error', fail).listen(port, hostname, ready));
    console.log(`Service usage dashboard at http://${hostname}:${server.address().port} (${source} data)`);
  } catch (error) {
    console.error(`Could not start the dashboard. ${error.message}`);
    process.exitCode = 1;
  }
}
