import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserManager } from '../../src/capture/browser.js';
import { diffUrlAgainstBaseline } from '../../src/core/diff.js';
import { type FixtureServer, startFixtureServer } from '../fixtures/server.js';

describe('Visual Regression Diff Mode (SPEC.md §11)', () => {
  let server: FixtureServer;
  let browserManager: BrowserManager;
  let tmpDir: string;

  beforeAll(async () => {
    server = await startFixtureServer();
    browserManager = new BrowserManager();
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'eyeproof-diff-test-'));
  });

  afterAll(async () => {
    await browserManager.close();
    await server.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('captures baseline with updateBaseline=true, passes on identical page, and fails on changed page', async () => {
    const baselineDir = path.join(tmpDir, 'baseline');
    const outDir = path.join(tmpDir, 'out');

    // 1. Create baseline
    const created = await diffUrlAgainstBaseline(
      server.urlFor('clean-control.html'),
      {
        browserManager,
        baselineDir,
        outDir,
        viewports: ['desktop'],
        updateBaseline: true,
        settleMs: 50,
      },
    );
    expect(created.passed).toBe(true);
    expect(created.viewports[0]?.status).toBe('updated');
    expect(existsSync(path.join(baselineDir, 'desktop.png'))).toBe(true);

    // 2. Compare identical page -> pass with 0% diff
    const same = await diffUrlAgainstBaseline(
      server.urlFor('clean-control.html'),
      {
        browserManager,
        baselineDir,
        outDir,
        viewports: ['desktop'],
        settleMs: 50,
      },
    );
    expect(same.passed).toBe(true);
    expect(same.viewports[0]?.status).toBe('passed');
    expect(same.viewports[0]?.diffPercent).toBe(0);

    // 3. Compare different page against baseline -> fail and write diff PNG
    const changed = await diffUrlAgainstBaseline(
      server.urlFor('bug-rendered-contrast.html'),
      {
        browserManager,
        baselineDir,
        outDir,
        viewports: ['desktop'],
        settleMs: 50,
      },
    );
    expect(changed.passed).toBe(false);
    expect(changed.viewports[0]?.status).toBe('failed');
    expect((changed.viewports[0]?.diffPercent ?? 0) > 1).toBe(true);
    expect(changed.viewports[0]?.diffPath).toBeDefined();
    expect(existsSync(changed.viewports[0]!.diffPath!)).toBe(true);
  });
});
