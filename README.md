# Service Pulse

An operations dashboard that helps an on-call lead see which service to investigate, then filter down to its traffic, reliability, and spend.

## Run it

With Node.js 18 or newer, run the following from the repository root.

```sh
node server.mjs
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). A fresh clone runs immediately with deterministic synthetic data. To use a private dataset outside the checkout, run `node server.mjs /path/to/service-usage.json`. You can also place it beside the server as `service-usage.json`, which Git ignores. Set `PORT` to use a different port.

Run the tests with `node --test`.

To try the example, choose **Investigate catalog**. Compare the shaded weeks, then hover over September 24 or choose it with **Inspect day**.

## Vercel

Run `npx vercel --prod` from a clean checkout to deploy the demo. Vercel serves the dashboard from `public` and runs `/api/usage` as a Node.js function with the built-in synthetic data.

## Reading the dashboard

- The three headline metrics are total requests, request-weighted error rate, and reported spend. Error rate divides total failed requests by total requests.
- The service table ranks by failed requests. Typical p95 is the median of available daily p95 values, a descriptive latency measure for these daily aggregates.
- The attention panel compares the last seven days of the selected interval with the prior seven. A service needs at least five reported days and 500 requests in each week, plus an increase of at least 0.20 percentage points. If a service has a configured target, its latest rate must also exceed that target. Alerts rank by distance above the target, or by the size of the increase for services without a target.
- Estimated extra failures are the latest week's observed failures minus the expected failures at that week's request volume and the prior week's error rate. The dashboard rounds the estimate to a whole request.
- **Investigate** opens the flagged service's trend and highlights both comparison weeks. Hover over the trend to preview a day, or click the trend or use **Inspect day** to keep that day's request count, failure count, and error rate in view. If only some services reported, the day inspector names the missing services. Days without a report show a no-data message. Days that reported zero traffic show zero requests and an unavailable error rate.
- Changing the service updates the dashboard immediately. Use **Apply dates** to change the date range. On phones, open **Dates** to reveal the date controls. `GET /api/usage?service=checkout&from=2026-09-17&to=2026-09-30` is an example API call for the built-in dataset. Each query parameter is optional.

## Alert targets

The synthetic dataset includes sample targets. For your own dataset, save a JSON object keyed by service name outside the checkout. Values are percentages, so `1.5` means a 1.5% error-rate target.

```json
{"checkout": 1.5, "router": 2}
```

```sh
USAGE_TARGETS_FILE=/path/to/targets.json node server.mjs /path/to/service-usage.json
```

## Data handling

The JSON input is an array of records with `date` (`YYYY-MM-DD`), `service`, `region`, `requests`, `errors`, `p95_ms`, and `cost_usd` fields. The server trims and lowercases service and region names, then deduplicates on date, service, and region. It keeps the first valid record when a duplicate key has conflicting metrics and counts the conflict separately from exact duplicates.

The server skips rows with invalid keys or impossible request and error counts. Missing or invalid latency and cost values are excluded from those metrics while the row still contributes its request and error counts. Negative spend is treated as unavailable because the feed provides no way to distinguish a credit from a bad value. Coverage shows how many days each service reported, and the trend leaves a gap on days with no error rate to plot.

## What I would change

I would replay the alert logic against a longer history with known incidents. That would let me tune each service's target and the minimum request count based on which alerts an on-call lead would have acted on.
