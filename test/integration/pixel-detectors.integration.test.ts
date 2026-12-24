import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserManager } from '../../src/capture/browser.js';
import { inspectHtml, inspectUrl } from '../../src/core/inspector.js';
import { validateReport } from '../../src/schemas/report.schema.js';
import { type FixtureServer, startFixtureServer } from '../fixtures/server.js';

describe('Pixel/CV Detectors & Core Inspector — Synthetic Fixture Verification', () => {
  let server: FixtureServer;
  let browserManager: BrowserManager;

  beforeAll(async () => {
    server = await startFixtureServer();
    browserManager = new BrowserManager();
  });

  afterAll(async () => {
    await browserManager.close();
    await server.close();
  });

  it('produces 0 false positives across ALL 5 detectors on clean-control.html (mobile, tablet, desktop)', async () => {
    const report = await inspectUrl(server.urlFor('clean-control.html'), {
      browserManager,
      viewports: ['mobile', 'tablet', 'desktop'],
      settleMs: 100,
    });

    const validated = validateReport(report);
    expect(validated.summary.totalDefects).toBe(0);
    expect(validated.summary.passed).toBe(true);
    expect(validated.viewports).toHaveLength(3);
  });

  it('achieves 100% recall and 0 false positives on bug-text-clipping.html', async () => {
    const report = await inspectUrl(server.urlFor('bug-text-clipping.html'), {
      browserManager,
      viewports: ['desktop'],
      detectors: ['text-clipping'],
      settleMs: 100,
    });

    const bySelector = new Map(report.defects.map((d) => [d.selector, d]));

    expect(bySelector.has('#bug-clip-vertical')).toBe(true);
    expect(bySelector.get('#bug-clip-vertical')?.severity).toBe('error');

    expect(bySelector.has('#bug-clip-horizontal')).toBe(true);
    expect(bySelector.get('#bug-clip-horizontal')?.severity).toBe('error');

    // Safe controls must not trigger
    expect(bySelector.has('#safe-ellipsis')).toBe(false);
    expect(bySelector.has('#safe-line-clamp')).toBe(false);
    expect(bySelector.has('#safe-scrollable')).toBe(false);
    expect(report.defects).toHaveLength(2);
  });

  it('achieves 100% recall and 0 false positives on bug-rendered-contrast.html', async () => {
    const report = await inspectUrl(server.urlFor('bug-rendered-contrast.html'), {
      browserManager,
      viewports: ['desktop'],
      detectors: ['rendered-contrast'],
      settleMs: 100,
    });

    const bySelector = new Map(report.defects.map((d) => [d.selector, d]));

    expect(bySelector.has('#bug-contrast-gray')).toBe(true);
    expect(Number(bySelector.get('#bug-contrast-gray')?.metrics.contrastRatio)).toBeLessThan(2.5);

    expect(bySelector.has('#bug-contrast-hero-text')).toBe(true);
    expect(bySelector.get('#bug-contrast-hero-text')?.severity).toBe('error');

    expect(bySelector.has('#bug-contrast-gradient')).toBe(true);
    expect(bySelector.get('#bug-contrast-gradient')?.severity).toBe('error');

    // Safe controls must not trigger
    expect(bySelector.has('#safe-contrast-scrim')).toBe(false);
    expect(bySelector.has('#safe-contrast-body')).toBe(false);
    expect(bySelector.has('#safe-contrast-large')).toBe(false);
    expect(bySelector.has('#safe-disabled-btn')).toBe(false);
    expect(report.defects).toHaveLength(3);
  });

  it('supports inline HTML inspection via inspectHtml() for agent fix-verify loops', async () => {
    const broken = await inspectHtml(
      '<p id="faint" style="color:#cccccc;background:#ffffff;padding:16px;font-size:16px">Unreadable</p>',
      { browserManager, viewports: ['desktop'], detectors: ['rendered-contrast'], settleMs: 50 },
    );
    expect(broken.summary.totalDefects).toBe(1);
    expect(broken.defects[0]?.selector).toBe('#faint');

    const fixed = await inspectHtml(
      '<p id="faint" style="color:#1e293b;background:#ffffff;padding:16px;font-size:16px">Readable</p>',
      { browserManager, viewports: ['desktop'], detectors: ['rendered-contrast'], settleMs: 50 },
    );
    expect(fixed.summary.totalDefects).toBe(0);
    expect(fixed.summary.passed).toBe(true);
  });
});
