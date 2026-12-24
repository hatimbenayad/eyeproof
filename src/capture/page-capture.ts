import type { Browser } from 'playwright';
import { decodePngToSurface } from '../pixel/codec.js';
import type { PixelSurface } from '../types/pixel.js';
import type { ViewportSpec } from '../types/report.js';
import type { DomSnapshot } from '../types/snapshot.js';
import { extractDomSnapshot } from './dom-extractor.js';

export const MAX_CAPTURE_HEIGHT = 8000;

export interface CaptureOptions {
  fullPage?: boolean | undefined;
  scrollSweep?: boolean | undefined;
  settleMs?: number | undefined;
  timeoutMs?: number | undefined;
  ignoreSelectors?: readonly string[] | undefined;
  maxHeight?: number | undefined;
}

export interface ViewportCapture {
  readonly viewport: ViewportSpec;
  readonly snapshot: DomSnapshot;
  readonly screenshotPng: Buffer;
  readonly surface: PixelSurface;
  readonly fullHeight: number;
  readonly durationMs: number;
}

async function captureSingleViewport(
  browser: Browser,
  url: string,
  viewport: ViewportSpec,
  options: CaptureOptions,
): Promise<ViewportCapture> {
  const start = performance.now();
  const fullPage = options.fullPage ?? true;
  const settleMs = options.settleMs ?? 150;
  const timeoutMs = options.timeoutMs ?? 15000;
  const maxHeight = options.maxHeight ?? MAX_CAPTURE_HEIGHT;
  const ignoreSelectors = options.ignoreSelectors ?? [];

  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    isMobile: viewport.isMobile,
    reducedMotion: 'reduce',
  });

  try {
    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);

    await page.goto(url, {
      waitUntil: 'load',
      timeout: timeoutMs,
    });

    // Wait for web fonts and visible image decode (bounded so broken images never hang)
    await page.evaluate(async () => {
      try {
        await Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 1500)),
        ]);
      } catch {
        // Ignore font readiness errors
      }

      const imgs = Array.from(document.querySelectorAll('img'));
      if (imgs.length > 0) {
        const decodePromises = imgs.map((img) => {
          if (img.complete) return Promise.resolve();
          return new Promise<void>((resolve) => {
            const done = () => {
              resolve();
            };
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
          });
        });
        await Promise.race([
          Promise.all(decodePromises),
          new Promise((resolve) => setTimeout(resolve, 1500)),
        ]);
      }

      // Two animation frames for final layout/paint flush
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      });
    });

    if (options.scrollSweep) {
      const stepPx = Math.max(200, Math.round(viewport.height * 0.75));
      await page.evaluate(
        async ({ step, cap }) => {
          const total = Math.min(
            Math.max(
              document.documentElement.scrollHeight,
              document.body.scrollHeight,
            ),
            cap,
          );
          for (let y = step; y <= total; y += step) {
            window.scrollTo(0, y);
            await new Promise<void>((resolve) => {
              requestAnimationFrame(() => {
                setTimeout(resolve, 60);
              });
            });
          }
          window.scrollTo(0, 0);
        },
        { step: stepPx, cap: maxHeight },
      );
    }

    if (settleMs > 0) {
      await page.waitForTimeout(settleMs);
    }

    // Ensure scroll is at (0, 0) for deterministic fixed-element & document coordinate alignment
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });

    const snapshot = await extractDomSnapshot(page, ignoreSelectors);

    const targetHeight = fullPage
      ? Math.max(
          viewport.height,
          Math.min(Math.ceil(snapshot.documentScrollHeight), maxHeight),
        )
      : viewport.height;

    const screenshotPng = fullPage
      ? await page.screenshot({
          type: 'png',
          fullPage: true,
          clip: {
            x: 0,
            y: 0,
            width: viewport.width,
            height: targetHeight,
          },
          animations: 'disabled',
        })
      : await page.screenshot({
          type: 'png',
          fullPage: false,
          animations: 'disabled',
        });

    const surface = await decodePngToSurface(screenshotPng);
    const durationMs = Math.round(performance.now() - start);

    return {
      viewport,
      snapshot,
      screenshotPng,
      surface,
      fullHeight: surface.height,
      durationMs,
    };
  } finally {
    await context.close();
  }
}

/**
 * Captures all requested viewports concurrently using isolated contexts on a shared Chromium browser.
 */
export async function captureViewports(
  browser: Browser,
  url: string,
  viewports: readonly ViewportSpec[],
  options: CaptureOptions = {},
): Promise<ViewportCapture[]> {
  return await Promise.all(
    viewports.map((vp) => captureSingleViewport(browser, url, vp, options)),
  );
}
