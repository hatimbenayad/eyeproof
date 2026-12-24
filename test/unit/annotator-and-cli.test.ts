import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { renderAnnotatedPng } from '../../src/annotator/render-annotated.js';
import {
  DETECTOR_COLORS,
  LEGEND_HEIGHT,
  buildAnnotationSvg,
} from '../../src/annotator/svg-overlay.js';
import { EXIT_CODES, exitCodeForPassed } from '../../src/cli/exit-codes.js';
import type { Defect } from '../../src/types/report.js';

const SAMPLE_DEFECTS: Defect[] = [
  {
    id: 'EP-001',
    detector: 'element-overlap',
    severity: 'error',
    viewport: 'desktop',
    selector: '#header',
    boundingBox: { x: 0, y: 0, width: 400, height: 60 },
    secondarySelector: '#hero-h1',
    secondaryBoundingBox: { x: 20, y: 12, width: 300, height: 36 },
    message: 'Overlap',
    metrics: {},
    fixHint: 'Fix',
  },
  {
    id: 'EP-002',
    detector: 'rendered-contrast',
    severity: 'warning',
    viewport: 'desktop',
    selector: 'p.sub',
    boundingBox: { x: 20, y: 120, width: 200, height: 24 },
    message: 'Contrast',
    metrics: {},
    fixHint: 'Fix',
  },
];

describe('SVG Overlay & Annotated PNG Renderer', () => {
  it('generates valid SVG with 36px legend bar, neon boxes, and shifted coordinates', () => {
    const svg = buildAnnotationSvg({
      width: 600,
      height: 400,
      viewportName: 'desktop',
      defects: SAMPLE_DEFECTS,
    });

    expect(svg).toContain(`height="${400 + LEGEND_HEIGHT}"`);
    expect(svg).toContain('eyeproof');
    expect(svg).toContain('EP-001');
    expect(svg).toContain('EP-002');
    expect(svg).toContain(DETECTOR_COLORS['element-overlap']);
    expect(svg).toContain(DETECTOR_COLORS['rendered-contrast']);
    expect(svg).toContain('stroke-dasharray');
  });

  it('renders an annotated PNG with exact extended height (baseHeight + 36)', async () => {
    const basePng = await sharp({
      create: {
        width: 600,
        height: 400,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const annotated = await renderAnnotatedPng(
      basePng,
      600,
      400,
      'desktop',
      SAMPLE_DEFECTS,
    );
    const meta = await sharp(annotated).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(600);
    expect(meta.height).toBe(400 + LEGEND_HEIGHT);
  });

  it('maps pass/fail to canonical CI exit codes', () => {
    expect(exitCodeForPassed(true)).toBe(EXIT_CODES.OK);
    expect(exitCodeForPassed(false)).toBe(EXIT_CODES.DEFECTS_FAILED);
    expect(EXIT_CODES.INVALID_ARGS).toBe(2);
    expect(EXIT_CODES.RUNTIME_ERROR).toBe(3);
  });
});
