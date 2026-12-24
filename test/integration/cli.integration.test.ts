import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LEGEND_HEIGHT } from '../../src/annotator/svg-overlay.js';
import { validateReport } from '../../src/schemas/report.schema.js';
import { type FixtureServer, startFixtureServer } from '../fixtures/server.js';

const CLI_BIN = path.resolve(process.cwd(), 'dist/cli/index.js');

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

function runCli(args: string[]): Promise<CliResult> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CLI_BIN, ...args],
      { timeout: 30000 },
      (error, stdout, stderr) => {
        const code =
          error && typeof error.code === 'number' ? error.code : error ? 1 : 0;
        resolve({ code, stdout, stderr });
      },
    );
  });
}

describe('eyeproof CLI end-to-end', () => {
  let server: FixtureServer;
  let tempOutDir: string;

  beforeAll(async () => {
    server = await startFixtureServer();
    tempOutDir = mkdtempSync(path.join(os.tmpdir(), 'eyeproof-cli-test-'));
  });

  afterAll(async () => {
    await server.close();
    rmSync(tempOutDir, { recursive: true, force: true });
  });

  it('exits 0 and emits pure valid JSON on clean-control.html', async () => {
    const res = await runCli([
      server.urlFor('clean-control.html'),
      '--viewports',
      'desktop',
      '--json',
      '--no-artifacts',
      '--settle-ms',
      '50',
    ]);

    expect(res.code).toBe(0);
    const report = validateReport(JSON.parse(res.stdout));
    expect(report.summary.totalDefects).toBe(0);
    expect(report.summary.passed).toBe(true);
  });

  it('exits 1 on broken fixture, writes report.json and annotated PNG, and respects --fail-on none', async () => {
    const outDir = path.join(tempOutDir, 'contrast-run');
    const res = await runCli([
      server.urlFor('bug-rendered-contrast.html'),
      '--viewports',
      'desktop',
      '--detectors',
      'rendered-contrast',
      '--json',
      '--out',
      outDir,
      '--settle-ms',
      '50',
    ]);

    expect(res.code).toBe(1);
    const report = validateReport(JSON.parse(res.stdout));
    expect(report.summary.errors).toBeGreaterThanOrEqual(3);
    expect(report.summary.passed).toBe(false);

    const reportJsonPath = path.join(outDir, 'report.json');
    expect(existsSync(reportJsonPath)).toBe(true);
    const diskReport = validateReport(
      JSON.parse(readFileSync(reportJsonPath, 'utf8')),
    );
    expect(diskReport.summary.totalDefects).toBe(report.summary.totalDefects);

    const annotatedPath = report.viewports[0]?.annotatedPath;
    expect(annotatedPath).toBeDefined();
    expect(existsSync(annotatedPath!)).toBe(true);
    const meta = await sharp(annotatedPath).metadata();
    expect(meta.width).toBe(1440);
    expect(meta.height).toBe((report.viewports[0]?.fullHeight ?? 0) + LEGEND_HEIGHT);

    // --fail-on none returns exit code 0 even with errors
    const passRes = await runCli([
      server.urlFor('bug-rendered-contrast.html'),
      '--viewports',
      'desktop',
      '--detectors',
      'rendered-contrast',
      '--fail-on',
      'none',
      '--no-artifacts',
      '--json',
      '--settle-ms',
      '50',
    ]);
    expect(passRes.code).toBe(0);
  });

  it('exits 2 on invalid URL or invalid CLI flags', async () => {
    const res = await runCli(['not-a-valid-url']);
    expect(res.code).toBe(2);
  });
});
