import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserManager } from '../../src/capture/browser.js';
import { inspectUrl } from '../../src/core/inspector.js';
import { type FixtureServer, startFixtureServer } from '../fixtures/server.js';

describe('Bolt 7 — Creative & Scroll-Animated Websites (SPEC.md §9)', () => {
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

  it('reveals below-the-fold IntersectionObserver contrast bugs when scrollSweep is enabled', async () => {
    const withoutSweep = await inspectUrl(
      server.urlFor('bug-creative-scroll.html'),
      {
        browserManager,
        viewports: ['desktop'],
        detectors: ['rendered-contrast'],
        scrollSweep: false,
        settleMs: 50,
      },
    );
    expect(
      withoutSweep.defects.some((d) => d.selector === '#below-fold-faint-copy'),
    ).toBe(false);

    const withSweep = await inspectUrl(
      server.urlFor('bug-creative-scroll.html'),
      {
        browserManager,
        viewports: ['desktop'],
        detectors: ['rendered-contrast'],
        scrollSweep: true,
        settleMs: 50,
      },
    );
    expect(
      withSweep.defects.some((d) => d.selector === '#below-fold-faint-copy'),
    ).toBe(true);
    // mix-blend-mode: difference white text on dark hero canvas stays readable via Otsu split
    expect(
      withSweep.defects.some((d) => d.selector === '#editorial-display'),
    ).toBe(false);
  });

  it('excludes full-bleed <canvas> background layers and supports creative profile for editorial display overlaps', async () => {
    const creative = await inspectUrl(
      server.urlFor('bug-creative-scroll.html'),
      {
        browserManager,
        viewports: ['desktop'],
        detectors: ['element-overlap'],
        profile: 'creative',
        settleMs: 50,
      },
    );
    expect(creative.defects).toEqual([]);
  });
});
