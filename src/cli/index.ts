#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Command } from 'commander';
import { writeAnnotatedArtifacts } from '../annotator/render-annotated.js';
import { inspectUrl } from '../core/inspector.js';
import { DEFAULT_VIEWPORTS, parseViewports } from '../core/viewports.js';
import { startMcpServer } from '../mcp/server.js';
import {
  DETECTOR_NAMES,
  DetectorNameSchema,
  FailOnLevelSchema,
  LintProfileSchema,
  TOOL_VERSION,
} from '../schemas/report.schema.js';
import type { DetectorName, FailOnLevel, LintProfile } from '../types/report.js';
import { EXIT_CODES, exitCodeForPassed } from './exit-codes.js';
import { formatHumanReport } from './format.js';

interface InspectCliOptions {
  viewports: string;
  detectors?: string;
  json: boolean;
  out: string;
  artifacts: boolean;
  alwaysAnnotate: boolean;
  failOn: string;
  profile: string;
  scrollSweep: boolean;
  timeout: string;
  settleMs: string;
  fullPage: boolean;
  ignore?: string;
}

function validateUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid URL "${raw}". Expected http:// or https:// URL.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Unsupported URL protocol "${parsed.protocol}". Expected http:// or https://.`,
    );
  }
  return parsed.toString();
}

function parseDetectorsFlag(raw?: string): readonly DetectorName[] {
  if (!raw) return DETECTOR_NAMES;
  const tokens = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (tokens.length === 0) {
    throw new Error('At least one detector must be specified.');
  }
  return tokens.map((t) => {
    const parsed = DetectorNameSchema.safeParse(t);
    if (!parsed.success) {
      throw new Error(
        `Unknown detector "${t}". Valid detectors: ${DETECTOR_NAMES.join(', ')}.`,
      );
    }
    return parsed.data;
  });
}

function parsePositiveInt(raw: string, flagName: string, min = 0): number {
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < min) {
    throw new Error(`Invalid value "${raw}" for ${flagName}.`);
  }
  return n;
}

const program = new Command();

program
  .name('eyeproof')
  .description(
    '100% local, zero-API-key deterministic visual UI linter and MCP server for localhost web apps',
  )
  .version(TOOL_VERSION, '-v, --version');

program
  .command('mcp')
  .description('Start the eyeproof MCP server over stdio transport')
  .action(async () => {
    try {
      await startMcpServer();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`eyeproof mcp error: ${msg}\n`);
      process.exitCode = EXIT_CODES.RUNTIME_ERROR;
    }
  });

program
  .argument('<url>', 'Target URL to inspect (e.g. http://localhost:3000)')
  .option(
    '--viewports <list>',
    'Comma-separated presets (mobile,tablet,desktop) or WxH sizes',
    DEFAULT_VIEWPORTS.join(','),
  )
  .option(
    '--detectors <list>',
    `Comma-separated subset of detectors (${DETECTOR_NAMES.join(',')})`,
  )
  .option('--json', 'Emit strict JSON report to stdout', false)
  .option(
    '--out <dir>',
    'Output directory for report.json and annotated PNGs',
    './eyeproof-report',
  )
  .option('--no-artifacts', 'Skip writing report.json and annotated PNGs')
  .option(
    '--always-annotate',
    'Write annotated PNGs even for passing viewports',
    false,
  )
  .option('--fail-on <level>', 'Exit 1 threshold: error | warning | none', 'error')
  .option('--profile <name>', 'Linting profile: strict | balanced | creative', 'balanced')
  .option('--scroll-sweep', 'Scroll through page to trigger scroll-reveal animations before capture', false)
  .option('--timeout <ms>', 'Navigation timeout per viewport in ms', '15000')
  .option('--settle-ms <ms>', 'Post-load settle delay in ms', '150')
  .option('--full-page', 'Capture full scrollable height (capped at 8000px)', true)
  .option('--no-full-page', 'Capture viewport fold only')
  .option('--ignore <selectors>', 'Comma-separated CSS selectors to ignore')
  .action(async (rawUrl: string, opts: InspectCliOptions) => {
    let url: string;
    let detectors: readonly DetectorName[];
    let failOn: FailOnLevel;
    let profile: LintProfile;
    let timeoutMs: number;
    let settleMs: number;
    let ignoreSelectors: string[];

    try {
      url = validateUrl(rawUrl);
      parseViewports(opts.viewports);
      detectors = parseDetectorsFlag(opts.detectors);
      const failOnParsed = FailOnLevelSchema.safeParse(opts.failOn);
      if (!failOnParsed.success) {
        throw new Error(
          `Invalid --fail-on "${opts.failOn}". Expected error, warning, or none.`,
        );
      }
      failOn = failOnParsed.data;
      const profileParsed = LintProfileSchema.safeParse(opts.profile);
      if (!profileParsed.success) {
        throw new Error(
          `Invalid --profile "${opts.profile}". Expected strict, balanced, or creative.`,
        );
      }
      profile = profileParsed.data;
      timeoutMs = parsePositiveInt(opts.timeout, '--timeout', 100);
      settleMs = parsePositiveInt(opts.settleMs, '--settle-ms', 0);
      ignoreSelectors = opts.ignore
        ? opts.ignore
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`eyeproof argument error: ${msg}\n`);
      process.exitCode = EXIT_CODES.INVALID_ARGS;
      return;
    }

    try {
      const outDir = path.resolve(opts.out);
      const report = await inspectUrl(url, {
        viewports: opts.viewports,
        detectors,
        failOn,
        profile,
        fullPage: opts.fullPage,
        scrollSweep: opts.scrollSweep,
        timeoutMs,
        settleMs,
        ignoreSelectors,
        onArtifacts: opts.artifacts
          ? async (captures, defects) => {
              return await writeAnnotatedArtifacts(captures, defects, outDir, {
                alwaysAnnotate: opts.alwaysAnnotate,
              });
            }
          : undefined,
      });

      if (opts.artifacts) {
        await mkdir(outDir, { recursive: true });
        await writeFile(
          path.join(outDir, 'report.json'),
          `${JSON.stringify(report, null, 2)}\n`,
          'utf8',
        );
      }

      if (opts.json) {
        process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      } else {
        process.stdout.write(formatHumanReport(report));
      }

      process.exitCode = exitCodeForPassed(report.summary.passed);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`eyeproof runtime error: ${msg}\n`);
      process.exitCode = EXIT_CODES.RUNTIME_ERROR;
    }
  });

program.exitOverride((err) => {
  if (err.code === 'commander.helpDisplayed' || err.code === 'commander.version') {
    process.exitCode = EXIT_CODES.OK;
    return;
  }
  process.exitCode = EXIT_CODES.INVALID_ARGS;
});

await program.parseAsync(process.argv);
