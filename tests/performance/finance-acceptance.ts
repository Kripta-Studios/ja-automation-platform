/**
 * Run with pnpm bench:finance. Defaults: 50 projects, 20,000 approved entries,
 * 20 sequential samples per distribution. R4_PERF_PROJECTS/ENTRIES/SAMPLES can
 * reduce the synthetic dataset for a smoke run; fewer than 20 samples do not certify p95.
 * R4_PERF_SNAPSHOT plus R4_PERF_PROJECT/FROM/TO tests a private copy of an existing
 * SQLite snapshot. Choose a real, ready hours-invoice preview in that copy.
 */
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { financeAcceptanceDataset, positiveInteger } from './finance-dataset.ts';

const flags = { homeBaseline: false, previewBaseline: false };
function installBaselines() {
  // Paired measurements use the identical load/GET route and dataset. Switch off only
  // the incremental R4 calculation in the baseline, leaving all older work intact.
  vi.doMock('$lib/server/finance-engine-api', async (original) => {
    const api = await original<typeof import('$lib/server/finance-engine-api')>();
    return {
      ...api,
      moneyFinanceSummary: (...args: Parameters<typeof api.moneyFinanceSummary>) =>
        flags.homeBaseline ? undefined : api.moneyFinanceSummary(...args),
    };
  });
  vi.doMock('$lib/server/invoice-profit', async (original) => {
    const api = await original<typeof import('$lib/server/invoice-profit')>();
    return {
      ...api,
      quickInvoiceProfit: (...args: Parameters<typeof api.quickInvoiceProfit>) =>
        flags.previewBaseline ? undefined : api.quickInvoiceProfit(...args),
    };
  });
}

let dataset: Awaited<ReturnType<typeof financeAcceptanceDataset>>;
const samples = positiveInteger('R4_PERF_SAMPLES', 20);
const certifying =
  samples >= 20 &&
  Boolean(
    process.env.R4_PERF_SNAPSHOT ||
    (positiveInteger('R4_PERF_PROJECTS', 50) >= 50 &&
      positiveInteger('R4_PERF_ENTRIES', 20000) >= 20000),
  );
beforeAll(async () => {
  if (!process.env.R4_PERF_SNAPSHOT) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-30T16:00:00Z'));
  }
  dataset = await financeAcceptanceDataset();
}, 600_000);
afterAll(() => {
  try {
    dataset?.close();
  } finally {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  }
});

async function routes() {
  const [home, finance, breakdown, lines, preview] = await Promise.all([
    import('../../apps/portal/src/routes/app/+page.server'),
    import('../../apps/portal/src/routes/app/[section]/section-load'),
    import('../../apps/portal/src/routes/app/api/finance/breakdown/+server'),
    import('../../apps/portal/src/routes/app/api/finance/lines/+server'),
    import('../../apps/portal/src/routes/app/api/billing/quick-invoice/+server'),
  ]);
  const event = (path: string) =>
    ({
      locals: dataset.locals,
      url: new URL(path, 'http://bench.local'),
      params: { section: 'finance' },
    }) as never;
  const json = async (response: Response | Promise<Response>) => {
    const value = await response;
    const body = await value.json();
    if (value.status !== 200)
      throw new Error(
        'Benchmark request returned ' + value.status + ' ' + JSON.stringify(body).slice(0, 200),
      );
    return body;
  };
  const reportEnd = process.env.R4_PERF_SNAPSHOT ? dataset.end : '2026-11-30';
  const filter = 'period=custom&from=' + dataset.start + '&to=' + reportEnd + '&currency=EUR';
  return {
    money: async () => {
      const result = await finance.sectionLoad(event('/app/finance?period=this_year'));
      return (result as unknown as { financeSummary: unknown }).financeSummary;
    },
    breakdown: () => json(breakdown.GET(event('/app/api/finance/breakdown?by=worker&' + filter))),
    lines: () =>
      json(
        lines.GET(
          event('/app/api/finance/lines?projectId=' + dataset.projectId + '&limit=50&' + filter),
        ),
      ),
    home: async () => {
      const result = await home.load(event('/app'));
      return (result as unknown as { financeMonth: unknown }).financeMonth;
    },
    preview: async () => {
      const result = await json(
        preview.GET(
          event(
            '/app/api/billing/quick-invoice?projectId=' +
              dataset.projectId +
              '&periodStart=' +
              dataset.start +
              '&periodEnd=' +
              dataset.end,
          ),
        ),
      );
      if (!flags.previewBaseline && !result.preview.profit)
        throw new Error(
          'Choose a ready invoice period with priced sources: state=' +
            result.preview.state +
            ' sources=' +
            result.preview.sourceCount +
            ' attention=' +
            result.preview.attention.map((item: { kind: string }) => item.kind).join(','),
        );
      return result.preview.profit;
    },
  };
}
async function timed(run: () => Promise<unknown>) {
  const before = performance.now();
  const result = await run();
  const elapsed = performance.now() - before;
  return { elapsed, result };
}
function p95(times: number[]) {
  return times.toSorted((a, b) => a - b)[Math.ceil(times.length * 0.95) - 1]!;
}

it('measures Money, breakdown, lines, Home and invoice preview with real request handlers', async () => {
  console.log(
    'Dataset:',
    dataset.label,
    'samples:',
    samples,
    certifying ? 'acceptance' : 'smoke only',
  );
  for (const [name, warmLimit, coldLimit, byteLimit] of [
    ['money', 300, 1500, 20000],
    ['breakdown', 200, 800, 100000],
    ['lines', 150, 500, 60000],
  ] as const) {
    const warm: number[] = [],
      cold: number[] = [];
    let maxBytes = 0;
    for (let i = 0; i < samples; i++) {
      vi.resetModules(); // fresh server module caches; SQLite OS page cache is not flushed
      const handlers = await routes();
      const first = await timed(handlers[name]);
      cold.push(first.elapsed);
      const next = await timed(handlers[name]);
      warm.push(next.elapsed);
      expect(next.result).toBeTruthy();
      maxBytes = Math.max(maxBytes, Buffer.byteLength(JSON.stringify(next.result)));
    }
    const result = { coldP95: p95(cold), warmP95: p95(warm), maxBytes };
    console.log(name, JSON.stringify(result));
    if (certifying) {
      expect.soft(result.coldP95, name + ' cold p95 ms').toBeLessThanOrEqual(coldLimit);
      expect.soft(result.warmP95, name + ' warm p95 ms').toBeLessThanOrEqual(warmLimit);
    }
    expect.soft(maxBytes, name + ' payload bytes').toBeLessThanOrEqual(byteLimit);
  }
  vi.resetModules();
  installBaselines();
  // Resolve both A/B adapters before concurrent imports of route modules.
  await import('$lib/server/finance-engine-api');
  await import('$lib/server/invoice-profit');
  const pairedRoutes = await routes();
  for (const [name, flag, limit] of [
    ['home', 'homeBaseline', 0],
    ['preview', 'previewBaseline', 50],
  ] as const) {
    const before: number[] = [];
    const after: number[] = [];
    await pairedRoutes[name](); // warm the normal route before both legs
    for (let i = 0; i < samples; i++) {
      for (const baseline of i % 2 === 0 ? [true, false] : [false, true]) {
        flags[flag] = baseline;
        const obs = await timed(pairedRoutes[name]);
        if (baseline) {
          expect(obs.result).toBeUndefined();
          before.push(obs.elapsed);
        } else {
          expect(obs.result).toHaveProperty(name === 'preview' ? 'profitMinor' : 'currencies');
          after.push(obs.elapsed);
        }
      }
    }
    flags[flag] = false;
    const paired = after.map((time, index) => time - before[index]!).sort((a, b) => a - b);
    console.log(
      name,
      JSON.stringify({
        baselineP95: p95(before),
        currentP95: p95(after),
        deltaMs: p95(after) - p95(before),
        medianPairedDeltaMs: paired[Math.floor((paired.length - 1) / 2)],
        p95PairedDeltaMs: p95(paired),
      }),
    );
    if (certifying)
      expect
        .soft(p95(after) - p95(before), name + ' incremental warm p95 ms')
        .toBeLessThanOrEqual(limit);
  }
}, 7_200_000);
