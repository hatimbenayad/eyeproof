import { BrowserManager } from '../capture/browser.js';
import { withEphemeralHtmlServer } from '../capture/html-server.js';
import {
  type ViewportCapture,
  captureViewports,
} from '../capture/page-capture.js';
import { runDetectors } from '../detectors/index.js';
import {
  DETECTOR_NAMES,
  SCHEMA_VERSION,
  TOOL_VERSION,
  validateReport,
} from '../schemas/report.schema.js';
import type {
  Defect,
  DetectorName,
  EyeproofReport,
  FailOnLevel,
  LintProfile,
  ViewportResult,
} from '../types/report.js';
import { DEFAULT_VIEWPORTS, parseViewports } from './viewports.js';
import { type RuleSeverity, applyRuleOverrides } from './config.js';

export interface InspectOptions {
  viewports?: string | readonly string[] | undefined;
  detectors?: readonly DetectorName[] | undefined;
  failOn?: FailOnLevel | undefined;
  profile?: LintProfile | undefined;
  fullPage?: boolean | undefined;
  scrollSweep?: boolean | undefined;
  settleMs?: number | undefined;
  timeoutMs?: number | undefined;
  ignoreSelectors?: readonly string[] | undefined;
  rules?: Partial<Record<DetectorName, RuleSeverity>> | undefined;
  browserManager?: BrowserManager | undefined;
  /**
   * Optional hook invoked after detection with raw captures and defects
   * (used by Bolt 5 annotator to write annotated PNGs & populate annotatedPath).
   */
  onArtifacts?:
    | ((
        captures: readonly ViewportCapture[],
        defects: readonly Defect[],
      ) => Promise<ReadonlyMap<string, string>>)
    | undefined;
}

export interface InspectHtmlOptions extends InspectOptions {
  css?: string | undefined;
}

export function evaluatePassed(
  errors: number,
  warnings: number,
  failOn: FailOnLevel,
): boolean {
  if (failOn === 'none') return true;
  if (failOn === 'warning') return errors === 0 && warnings === 0;
  return errors === 0;
}

export async function inspectUrl(
  url: string,
  options: InspectOptions = {},
): Promise<EyeproofReport> {
  const startedAt = performance.now();
  const viewports = parseViewports(options.viewports ?? DEFAULT_VIEWPORTS);
  const detectors = options.detectors ?? DETECTOR_NAMES;
  const failOn: FailOnLevel = options.failOn ?? 'error';

  const ownsBrowser = !options.browserManager;
  const manager = options.browserManager ?? new BrowserManager();

  try {
    const browser = await manager.getBrowser();
    const captures = await captureViewports(browser, url, viewports, {
      fullPage: options.fullPage,
      scrollSweep: options.scrollSweep,
      settleMs: options.settleMs,
      timeoutMs: options.timeoutMs,
      ignoreSelectors: options.ignoreSelectors,
    });

    const rawDefects = runDetectors(
      captures,
      detectors,
      options.profile ?? 'balanced',
    );
    const defects = applyRuleOverrides(rawDefects, options.rules);
    const annotatedPaths = options.onArtifacts
      ? await options.onArtifacts(captures, defects)
      : new Map<string, string>();

    const byDetector: Record<DetectorName, number> = {
      'horizontal-overflow': 0,
      'element-overlap': 0,
      'image-integrity': 0,
      'text-clipping': 0,
      'rendered-contrast': 0,
    };
    const byViewport: Record<string, number> = {};
    for (const vp of viewports) {
      byViewport[vp.name] = 0;
    }

    let errors = 0;
    let warnings = 0;
    for (const d of defects) {
      byDetector[d.detector] += 1;
      byViewport[d.viewport] = (byViewport[d.viewport] ?? 0) + 1;
      if (d.severity === 'error') errors++;
      else warnings++;
    }

    const viewportResults: ViewportResult[] = captures.map((c) => {
      const vpDefects = defects.filter((d) => d.viewport === c.viewport.name);
      const vpErrors = vpDefects.filter((d) => d.severity === 'error').length;
      const vpWarnings = vpDefects.length - vpErrors;
      const annotatedPath = annotatedPaths.get(c.viewport.name);
      return {
        name: c.viewport.name,
        width: c.viewport.width,
        height: c.viewport.height,
        fullHeight: c.fullHeight,
        durationMs: c.durationMs,
        defectCount: vpDefects.length,
        errorCount: vpErrors,
        warningCount: vpWarnings,
        ...(annotatedPath ? { annotatedPath } : {}),
      };
    });

    const report: EyeproofReport = {
      schemaVersion: SCHEMA_VERSION,
      toolVersion: TOOL_VERSION,
      url,
      timestamp: new Date().toISOString(),
      durationMs: Math.round(performance.now() - startedAt),
      failOn,
      summary: {
        totalDefects: defects.length,
        errors,
        warnings,
        passed: evaluatePassed(errors, warnings, failOn),
        byDetector,
        byViewport,
      },
      viewports: viewportResults,
      defects,
    };

    return validateReport(report);
  } finally {
    if (ownsBrowser) {
      await manager.close();
    } else {
      manager.touchIdleTimer();
    }
  }
}

export async function inspectHtml(
  html: string,
  options: InspectHtmlOptions = {},
): Promise<EyeproofReport> {
  return await withEphemeralHtmlServer(html, options.css, async (url) => {
    return await inspectUrl(url, options);
  });
}
