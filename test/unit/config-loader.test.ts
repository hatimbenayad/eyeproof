import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyRuleOverrides,
  loadEyeproofConfig,
} from '../../src/core/config.js';
import type { Defect } from '../../src/types/report.js';

describe('eyeproof.config.json loader & rule overrides', () => {
  let tmpDir: string;

  beforeAll(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'eyeproof-config-test-'));
  });

  afterAll(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns null when no eyeproof.config.json exists in cwd', () => {
    expect(loadEyeproofConfig(tmpDir)).toBeNull();
  });

  it('auto-discovers and validates eyeproof.config.json', () => {
    const cfgPath = path.join(tmpDir, 'eyeproof.config.json');
    writeFileSync(
      cfgPath,
      JSON.stringify({
        profile: 'creative',
        scrollSweep: true,
        ignoreSelectors: ['.marquee', '#cookie-banner'],
        rules: {
          'element-overlap': 'warning',
          'text-clipping': 'off',
        },
      }),
      'utf8',
    );

    const loaded = loadEyeproofConfig(tmpDir);
    expect(loaded).not.toBeNull();
    expect(loaded?.profile).toBe('creative');
    expect(loaded?.scrollSweep).toBe(true);
    expect(loaded?.ignoreSelectors).toEqual(['.marquee', '#cookie-banner']);
    expect(loaded?.rules?.['text-clipping']).toBe('off');
  });

  it('throws on invalid config schema or missing explicit --config path', () => {
    const badPath = path.join(tmpDir, 'bad.config.json');
    writeFileSync(badPath, JSON.stringify({ profile: 'ultra-mega' }), 'utf8');
    expect(() => loadEyeproofConfig(tmpDir, badPath)).toThrow();
    expect(() =>
      loadEyeproofConfig(tmpDir, path.join(tmpDir, 'missing.json')),
    ).toThrow(/not found/i);
  });

  it('applies rule severity overrides (off drops defects, warning/error remaps severity)', () => {
    const sample: Defect[] = [
      {
        id: 'EP-001',
        detector: 'element-overlap',
        severity: 'error',
        viewport: 'desktop',
        selector: '#a',
        boundingBox: { x: 0, y: 0, width: 100, height: 40 },
        message: 'overlap',
        metrics: {},
        fixHint: 'fix',
      },
      {
        id: 'EP-002',
        detector: 'text-clipping',
        severity: 'error',
        viewport: 'desktop',
        selector: '#b',
        boundingBox: { x: 0, y: 50, width: 100, height: 40 },
        message: 'clip',
        metrics: {},
        fixHint: 'fix',
      },
    ];

    const adjusted = applyRuleOverrides(sample, {
      'element-overlap': 'warning',
      'text-clipping': 'off',
    });

    expect(adjusted).toHaveLength(1);
    expect(adjusted[0]?.detector).toBe('element-overlap');
    expect(adjusted[0]?.severity).toBe('warning');
  });
});
