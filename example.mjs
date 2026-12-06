export const exampleTargets = {
  accounts: 0.75, catalog: 1, checkout: 0.8, delivery: 0.8, exports: 1,
  'image-worker': 1.25, inbox: 1.25, router: 1.4,
};

// Deterministic example data so a fresh clone works without a separate download.
export function exampleUsage() {
  const services = [
    'accounts', 'catalog', 'checkout', 'delivery', 'exports', 'image-worker', 'inbox', 'router',
  ];
  return Array.from({ length: 30 }, (_, day) => services.map((service, index) => {
    const date = `2026-09-${String(day + 1).padStart(2, '0')}`;
    const requests = 35_000 + index * 12_000 + ((day * 1_093 + index * 4_013) % 21_000);
    const errorPercent = 0.25 + index * 0.11 + Math.sin(day * 0.6 + index) * 0.13;
    const spikes = index === 1 && day > 20 ? (day - 20) * 0.37 : 0;
    return {
      date, service, region: index % 3 === 0 ? 'ap-south-1' : 'eu-west-1', requests,
      errors: Math.round(requests * (errorPercent + spikes) / 100),
      p95_ms: 92 + index * 21 + day % 10,
      cost_usd: Math.round((requests / 1300 + index * 5) * 100) / 100,
    };
  })).flat();
}
