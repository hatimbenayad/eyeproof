import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BrowserManager } from '../capture/browser.js';
import { captureViewports } from '../capture/page-capture.js';
import { decodePngToSurface } from '../pixel/codec.js';
import { compareSurfaces } from '../pixel/diff.js';
import { TOOL_VERSION } from '../schemas/report.schema.js';
import { DEFAULT_VIEWPORTS, parseViewports } from './viewports.js';

export type ViewportDiffStatus =
  | 'passed'
  | 'failed'
  | 'updated'
  | 'missing-baseline';

export interface ViewportDiffResult {
  readonly name: string;
  readonly status: ViewportDiffStatus;
  readonly width: number;
  readonly height: number;
  readonly changedPixels: number;
  readonly totalPixels: number;
  readonly diffPercent: number;
  readonly dimensionMismatch: boolean;
  readonly baselinePath: string;
  readonly diffPath?: string | undefined;
}

export interface DiffReport {
  readonly toolVersion: string;
  readonly url: string;
  readonly timestamp: string;
  readonly durationMs: number;
  readonly maxDiffPercent: number;
  readonly passed: boolean;
  readonly viewports: ViewportDiffResult[];
}

export interface DiffOptions {
  readonly baselineDir: string;
  readonly outDir?: string | undefined;
  readonly viewports?: string | readonly string[] | undefined;
  readonly maxDiffPercent?: number | undefined;
  readonly channelTolerance?: number | undefined;
  readonly updateBaseline?: boolean | undefined;
  readonly fullPage?: boolean | undefined;
  readonly scrollSweep?: boolean | undefined;
  readonly settleMs?: number | undefined;
  readonly timeoutMs?: number | undefined;
  readonly browserManager?: BrowserManager | undefined;
}

export async function diffUrlAgainstBaseline(
  url: string,
  options: DiffOptions,
): Promise<DiffReport> {
  const startedAt = performance.now();
  const viewports = parseViewports(options.viewports ?? DEFAULT_VIEWPORTS);
  const baselineDir = path.resolve(options.baselineDir);
  const outDir = path.resolve(options.outDir ?? './eyeproof-diff');
  const maxDiffPercent = options.maxDiffPercent ?? 0.5;
  const updateBaseline = options.updateBaseline ?? false;

  const ownsBrowser = !options.browserManager;
  const manager = options.browserManager ?? new BrowserManager();

  try {
    const browser = await manager.getBrowser();
    const captures = await captureViewports(browser, url, viewports, {
      fullPage: options.fullPage,
      scrollSweep: options.scrollSweep,
      settleMs: options.settleMs,
      timeoutMs: options.timeoutMs,
    });

    if (updateBaseline) {
      await mkdir(baselineDir, { recursive: true });
    }

    const results: ViewportDiffResult[] = [];

    for (const capture of captures) {
      const baselinePath = path.join(baselineDir, `${capture.viewport.name}.png`);

      if (updateBaseline) {
        await writeFile(baselinePath, capture.screenshotPng);
        results.push({
          name: capture.viewport.name,
          status: 'updated',
          width: capture.surface.width,
          height: capture.surface.height,
          changedPixels: 0,
          totalPixels: capture.surface.width * capture.surface.height,
          diffPercent: 0,
          dimensionMismatch: false,
          baselinePath,
        });
        continue;
      }

      if (!existsSync(baselinePath)) {
        results.push({
          name: capture.viewport.name,
          status: 'missing-baseline',
          width: capture.surface.width,
          height: capture.surface.height,
          changedPixels: capture.surface.width * capture.surface.height,
          totalPixels: capture.surface.width * capture.surface.height,
          diffPercent: 100,
          dimensionMismatch: true,
          baselinePath,
        });
        continue;
      }

      const baselineBuf = await readFile(baselinePath);
      const baselineSurface = await decodePngToSurface(baselineBuf);
      const cmp = await compareSurfaces(baselineSurface, capture.surface, {
        channelTolerance: options.channelTolerance,
        maxDiffPercent,
      });

      let diffPath: string | undefined;
      if (cmp.diffPng) {
        await mkdir(outDir, { recursive: true });
        diffPath = path.join(outDir, `${capture.viewport.name}-diff.png`);
        await writeFile(diffPath, cmp.diffPng);
      }

      results.push({
        name: capture.viewport.name,
        status: cmp.passed ? 'passed' : 'failed',
        width: cmp.width,
        height: cmp.height,
        changedPixels: cmp.changedPixels,
        totalPixels: cmp.totalPixels,
        diffPercent: cmp.diffPercent,
        dimensionMismatch: cmp.dimensionMismatch,
        baselinePath,
        ...(diffPath ? { diffPath } : {}),
      });
    }

    const passed = results.every(
      (r) => r.status === 'passed' || r.status === 'updated',
    );

    return {
      toolVersion: TOOL_VERSION,
      url,
      timestamp: new Date().toISOString(),
      durationMs: Math.round(performance.now() - startedAt),
      maxDiffPercent,
      passed,
      viewports: results,
    };
  } finally {
    if (ownsBrowser) {
      await manager.close();
    } else {
      manager.touchIdleTimer();
    }
  }
}
