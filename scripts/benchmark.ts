import { BrowserManager, inspectUrl } from '../dist/index.js';
import { FIXTURE_FILES, startFixtureServer } from '../test/fixtures/server.js';

async function main(): Promise<void> {
  const server = await startFixtureServer();
  const browserManager = new BrowserManager();
  const totalStart = performance.now();
  let peakRssBytes = process.memoryUsage().rss;

  try {
    const rows: Array<{
      fixture: string;
      durationMs: number;
      errors: number;
      warnings: number;
      rssMb: number;
    }> = [];

    for (const file of FIXTURE_FILES) {
      const report = await inspectUrl(server.urlFor(file), {
        browserManager,
        viewports: ['mobile', 'tablet', 'desktop'],
        settleMs: 100,
      });

      const rss = process.memoryUsage().rss;
      if (rss > peakRssBytes) peakRssBytes = rss;

      rows.push({
        fixture: file,
        durationMs: report.durationMs,
        errors: report.summary.errors,
        warnings: report.summary.warnings,
        rssMb: Math.round((rss / (1024 * 1024)) * 10) / 10,
      });
    }

    const totalMs = Math.round(performance.now() - totalStart);
    const peakRssMb = Math.round((peakRssBytes / (1024 * 1024)) * 10) / 10;

    console.log('\neyeproof v0.1.0 — Synthetic Fixture Suite Benchmark (3 viewports × 5 detectors)\n');
    console.table(rows);
    console.log(`Total suite runtime : ${totalMs} ms`);
    console.log(`Peak Node.js RSS    : ${peakRssMb} MB`);
  } finally {
    await browserManager.close();
    await server.close();
  }
}

await main();
