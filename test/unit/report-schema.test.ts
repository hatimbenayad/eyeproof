import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DETECTOR_NAMES,
  DefectSchema,
  EyeproofReportSchema,
  validateReport,
} from '../../src/schemas/report.schema.js';
import type { EyeproofReport } from '../../src/types/report.js';

function makeValidReport(): EyeproofReport {
  return {
    schemaVersion: '0.1.0',
    toolVersion: '0.1.0',
    url: 'http://127.0.0.1:4173/clean-control.html',
    timestamp: '2026-12-24T03:00:00.000Z',
    durationMs: 1420,
    failOn: 'error',
    summary: {
      totalDefects: 1,
      errors: 1,
      warnings: 0,
      passed: false,
      byDetector: {
        'horizontal-overflow': 0,
        'element-overlap': 0,
        'image-integrity': 0,
        'text-clipping': 0,
        'rendered-contrast': 1,
      },
      byViewport: {
        mobile: 0,
        tablet: 0,
        desktop: 1,
      },
    },
    viewports: [
      {
        name: 'desktop',
        width: 1440,
        height: 900,
        fullHeight: 1200,
        durationMs: 410,
        defectCount: 1,
        errorCount: 1,
        warningCount: 0,
        annotatedPath: './eyeproof-report/desktop-annotated.png',
      },
    ],
    defects: [
      {
        id: 'EP-001',
        detector: 'rendered-contrast',
        severity: 'error',
        viewport: 'desktop',
        selector: 'main > section.hero > p.subtitle',
        boundingBox: { x: 120, y: 240, width: 320, height: 24 },
        message: 'Rendered contrast 1.98:1 is below WCAG AA 4.5:1.',
        metrics: {
          contrastRatio: 1.98,
          requiredRatio: 4.5,
          isLargeText: false,
          fontSize: 16,
          fgSampleHex: '#b8b8b8',
          bgSampleHex: '#ffffff',
        },
        fixHint:
          'Increase text contrast from 1.98:1 to >= 4.5:1 by darkening the text color or adding a background scrim.',
      },
    ],
  };
}

describe('EyeproofReportSchema', () => {
  it('accepts a valid EyeproofReport conforming to SPEC.md §5', () => {
    const report = makeValidReport();
    const parsed = validateReport(report);
    expect(parsed.schemaVersion).toBe('0.1.0');
    expect(parsed.defects).toHaveLength(1);
    expect(parsed.defects[0]?.id).toBe('EP-001');
  });

  it('exposes all 5 canonical detector names', () => {
    expect(DETECTOR_NAMES).toEqual([
      'horizontal-overflow',
      'element-overlap',
      'image-integrity',
      'text-clipping',
      'rendered-contrast',
    ]);
  });

  it('rejects unknown detector names and severities', () => {
    const base = makeValidReport().defects[0]!;
    expect(
      DefectSchema.safeParse({ ...base, detector: 'unknown-detector' }).success,
    ).toBe(false);
    expect(
      DefectSchema.safeParse({ ...base, severity: 'critical' }).success,
    ).toBe(false);
  });

  it('rejects negative bounding box dimensions and unknown extra keys', () => {
    const base = makeValidReport().defects[0]!;
    expect(
      DefectSchema.safeParse({
        ...base,
        boundingBox: { x: 0, y: 0, width: -10, height: 20 },
      }).success,
    ).toBe(false);

    expect(
      DefectSchema.safeParse({
        ...base,
        unexpectedField: true,
      }).success,
    ).toBe(false);

    expect(
      EyeproofReportSchema.safeParse({
        ...makeValidReport(),
        extraTopLevel: 'nope',
      }).success,
    ).toBe(false);
  });

  it('rejects empty selector or fixHint', () => {
    const base = makeValidReport().defects[0]!;
    expect(DefectSchema.safeParse({ ...base, selector: '' }).success).toBe(
      false,
    );
    expect(DefectSchema.safeParse({ ...base, fixHint: '' }).success).toBe(
      false,
    );
  });

  it('ships a generated JSON Schema file at docs/specs/report.schema.json', () => {
    const schemaPath = path.resolve(
      process.cwd(),
      'docs/specs/report.schema.json',
    );
    const raw = readFileSync(schemaPath, 'utf8');
    const json = JSON.parse(raw) as {
      $schema?: string;
      type?: string;
      required?: string[];
      properties?: Record<string, unknown>;
    };
    expect(json.$schema).toContain('2020-12');
    expect(json.type).toBe('object');
    expect(json.required).toEqual(
      expect.arrayContaining([
        'schemaVersion',
        'toolVersion',
        'url',
        'timestamp',
        'durationMs',
        'failOn',
        'summary',
        'viewports',
        'defects',
      ]),
    );
  });
});
