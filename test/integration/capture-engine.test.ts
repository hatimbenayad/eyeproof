import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserManager } from '../../src/capture/browser.js';
import { captureViewports } from '../../src/capture/page-capture.js';
import { DEFAULT_VIEWPORTS, parseViewports } from '../../src/core/viewports.js';
import { type FixtureServer, startFixtureServer } from '../fixtures/server.js';

describe('Playwright Capture Engine & DOM Extractor', () => {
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

  it('captures clean-control.html across mobile, tablet, and desktop in parallel with accurate DOM & pixel surfaces', async () => {
    const viewports = parseViewports(DEFAULT_VIEWPORTS);
    const start = performance.now();
    const browser = await browserManager.getBrowser();
    const captures = await captureViewports(
      browser,
      server.urlFor('clean-control.html'),
      viewports,
      {
        fullPage: true,
        settleMs: 100,
        timeoutMs: 15000,
        ignoreSelectors: ['footer.unused-selector', '.brand-mark'],
      },
    );
    const elapsedMs = performance.now() - start;

    expect(captures).toHaveLength(3);
    expect(elapsedMs).toBeLessThan(6000);

    const byName = new Map(captures.map((c) => [c.viewport.name, c]));

    const mobile = byName.get('mobile')!;
    const tablet = byName.get('tablet')!;
    const desktop = byName.get('desktop')!;

    // Verify 1:1 CSS pixel alignment on decoded RGBA PixelSurfaces
    expect(mobile.surface.width).toBe(390);
    expect(tablet.surface.width).toBe(768);
    expect(desktop.surface.width).toBe(1440);
    expect(desktop.surface.data.length).toBe(
      desktop.surface.width * desktop.surface.height * 4,
    );
    expect(desktop.fullHeight).toBe(desktop.surface.height);

    // Verify DOM snapshot metadata on desktop
    const { snapshot } = desktop;
    expect(snapshot.viewportWidth).toBe(1440);
    expect(snapshot.documentClientWidth).toBe(1440);
    expect(snapshot.elements.length).toBeGreaterThan(20);

    // 1. .sr-only skip link detected
    const srLink = snapshot.elements.find((el) =>
      el.directText.includes('Skip to main content'),
    );
    expect(srLink).toBeDefined();
    expect(srLink?.isSrOnly).toBe(true);

    // 2. Hero H1 extracted with tightened textRects & computed styles
    const heroH1 = snapshot.elements.find((el) => el.tagName === 'h1');
    expect(heroH1).toBeDefined();
    expect(heroH1?.isVisible).toBe(true);
    expect(heroH1?.textRects.length).toBeGreaterThan(0);
    expect(heroH1?.style.fontSize).toBe(32);

    // 3. Disabled button flagged
    const disabledBtn = snapshot.elements.find((el) =>
      el.directText.includes('Enterprise Cloud'),
    );
    expect(disabledBtn).toBeDefined();
    expect(disabledBtn?.isDisabled).toBe(true);

    // 4. data-eyeproof-ignore & ignoreSelectors respected
    const brandMark = snapshot.elements.find((el) =>
      el.directText.includes('ACME BRAND WORDMARK'),
    );
    expect(brandMark).toBeDefined();
    expect(brandMark?.ignoredDetectors).toContain('rendered-contrast');
    expect(brandMark?.ignoredDetectors).toContain('all');

    // 5. Image natural dimensions extracted accurately
    const avatarImg = snapshot.elements.find(
      (el) => el.tagName === 'img' && el.image?.currentSrc.includes('avatar.png'),
    );
    expect(avatarImg?.image?.complete).toBe(true);
    expect(avatarImg?.image?.naturalWidth).toBe(200);
    expect(avatarImg?.image?.naturalHeight).toBe(200);

    const bannerImg = snapshot.elements.find(
      (el) => el.tagName === 'img' && el.image?.currentSrc.includes('banner.png'),
    );
    expect(bannerImg?.image?.naturalWidth).toBe(800);
    expect(bannerImg?.image?.naturalHeight).toBe(200);
  });

  it('extracts broken image metadata cleanly without hanging on 404 images', async () => {
    const viewports = parseViewports('desktop');
    const browser = await browserManager.getBrowser();
    const captures = await captureViewports(
      browser,
      server.urlFor('bug-image-integrity.html'),
      viewports,
      { fullPage: true, settleMs: 100, timeoutMs: 15000 },
    );

    const broken = captures[0]!.snapshot.elements.find(
      (el) => el.selector === '#bug-img-broken',
    );
    expect(broken).toBeDefined();
    expect(broken?.image?.naturalWidth).toBe(0);
  });
});
