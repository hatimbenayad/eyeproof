import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserManager } from '../../src/capture/browser.js';
import { captureViewports } from '../../src/capture/page-capture.js';
import { DEFAULT_VIEWPORTS, parseViewports } from '../../src/core/viewports.js';
import { runDetectors } from '../../src/detectors/index.js';
import type { DetectorName } from '../../src/types/report.js';
import { type FixtureServer, startFixtureServer } from '../fixtures/server.js';

const GEOMETRIC_DETECTORS: readonly DetectorName[] = [
  'horizontal-overflow',
  'element-overlap',
  'image-integrity',
];

describe('Geometric Detectors — Synthetic Fixture Verification', () => {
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

  it('produces 0 false positives on clean-control.html across mobile, tablet, and desktop', async () => {
    const browser = await browserManager.getBrowser();
    const viewports = parseViewports(DEFAULT_VIEWPORTS);
    const captures = await captureViewports(
      browser,
      server.urlFor('clean-control.html'),
      viewports,
      { fullPage: true, settleMs: 100 },
    );

    const defects = runDetectors(captures, GEOMETRIC_DETECTORS);
    expect(defects).toEqual([]);
  });

  it('achieves 100% recall and 0 false positives on bug-horizontal-overflow.html', async () => {
    const browser = await browserManager.getBrowser();
    const viewports = parseViewports(DEFAULT_VIEWPORTS);
    const captures = await captureViewports(
      browser,
      server.urlFor('bug-horizontal-overflow.html'),
      viewports,
      { fullPage: true, settleMs: 100 },
    );

    const defects = runDetectors(captures, ['horizontal-overflow']);

    const mobileSelectors = defects
      .filter((d) => d.viewport === 'mobile')
      .map((d) => d.selector);
    const tabletSelectors = defects
      .filter((d) => d.viewport === 'tablet')
      .map((d) => d.selector);
    const desktopSelectors = defects
      .filter((d) => d.viewport === 'desktop')
      .map((d) => d.selector);

    expect(mobileSelectors).toContain('#bug-overflow-card');
    expect(mobileSelectors).toContain('#bug-overflow-banner');
    expect(tabletSelectors).toContain('#bug-overflow-card');
    expect(tabletSelectors).toContain('#bug-overflow-banner');
    expect(desktopSelectors).toContain('#bug-overflow-banner');
    expect(desktopSelectors).not.toContain('#bug-overflow-card');

    // Verify safe elements are never flagged
    const allSelectors = defects.map((d) => d.selector).join(' ');
    expect(allSelectors).not.toContain('safe-wide-table');
    expect(allSelectors).not.toContain('safe-clipped-blob');
  });

  it('achieves 100% recall and 0 false positives on bug-element-overlap.html', async () => {
    const browser = await browserManager.getBrowser();
    const viewports = parseViewports('desktop');
    const captures = await captureViewports(
      browser,
      server.urlFor('bug-element-overlap.html'),
      viewports,
      { fullPage: true, settleMs: 100 },
    );

    const defects = runDetectors(captures, ['element-overlap']);

    const pairs = defects.map((d) =>
      [d.selector, d.secondarySelector ?? ''].sort().join(' <-> '),
    );

    expect(pairs).toContain('#bug-covered-heading <-> #bug-fixed-header');
    expect(pairs).toContain('#bug-btn-left <-> #bug-btn-right');
    expect(pairs).toContain('#bug-text-base <-> #bug-text-collider');

    // Verify safe watermark, corner badge, and floating dialog are excluded
    const joined = pairs.join(' ');
    expect(joined).not.toContain('safe-watermark');
    expect(joined).not.toContain('safe-badge');
    expect(joined).not.toContain('safe-dialog');
  });

  it('achieves 100% recall and 0 false positives on bug-image-integrity.html', async () => {
    const browser = await browserManager.getBrowser();
    const viewports = parseViewports('desktop');
    const captures = await captureViewports(
      browser,
      server.urlFor('bug-image-integrity.html'),
      viewports,
      { fullPage: true, settleMs: 100 },
    );

    const defects = runDetectors(captures, ['image-integrity']);
    const bySelector = new Map(defects.map((d) => [d.selector, d]));

    expect(bySelector.get('#bug-img-broken')?.severity).toBe('error');
    expect(bySelector.get('#bug-img-broken')?.metrics.kind).toBe('broken');

    expect(bySelector.get('#bug-img-squashed')?.severity).toBe('error');
    expect(bySelector.get('#bug-img-squashed')?.metrics.kind).toBe('distorted');

    expect(bySelector.get('#bug-img-stretched')?.severity).toBe('warning');
    expect(bySelector.get('#bug-img-stretched')?.metrics.kind).toBe('distorted');

    // Exactly 3 planted bugs; 0 false positives on cover/contain/natural/tracker
    expect(defects).toHaveLength(3);
  });
});
