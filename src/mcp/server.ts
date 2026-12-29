import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  createThumbnailBase64,
  writeAnnotatedArtifacts,
} from '../annotator/render-annotated.js';
import { BrowserManager } from '../capture/browser.js';
import { diffUrlAgainstBaseline } from '../core/diff.js';
import { inspectHtml, inspectUrl } from '../core/inspector.js';
import { VIEWPORT_PRESETS } from '../core/viewports.js';
import { getRegisteredDetectors } from '../detectors/index.js';
import {
  DetectorNameSchema,
  LintProfileSchema,
  TOOL_VERSION,
} from '../schemas/report.schema.js';
import type { EyeproofReport } from '../types/report.js';

function defaultMcpOutDir(): string {
  return path.join(os.tmpdir(), `eyeproof-${randomUUID().slice(0, 8)}`);
}

type ToolContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: 'image/png' };

async function buildToolResponse(
  report: EyeproofReport,
  includeThumbnails: boolean,
): Promise<{ content: ToolContentBlock[] }> {
  const content: ToolContentBlock[] = [
    {
      type: 'text',
      text: JSON.stringify(report, null, 2),
    },
  ];

  if (includeThumbnails) {
    for (const vp of report.viewports) {
      if (!vp.annotatedPath || vp.defectCount === 0) continue;
      try {
        const buf = await readFile(vp.annotatedPath);
        const base64 = await createThumbnailBase64(buf, 800);
        content.push({
          type: 'image',
          data: base64,
          mimeType: 'image/png',
        });
      } catch {
        // Ignore thumbnail read errors; JSON report still contains path
      }
    }
  }

  return { content };
}

export async function startMcpServer(): Promise<void> {
  const browserManager = new BrowserManager({ idleTimeoutMs: 60_000 });

  const server = new McpServer({
    name: 'eyeproof',
    version: TOOL_VERSION,
  });

  server.registerTool(
    'list_detectors',
    {
      description:
        'List all available eyeproof deterministic visual bug detectors and default viewport presets.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    () => {
      const detectors = getRegisteredDetectors().map((d) => ({
        name: d.name,
        description: d.description,
      }));
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                version: TOOL_VERSION,
                detectors,
                viewports: VIEWPORT_PRESETS,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerTool(
    'inspect_url',
    {
      description:
        'Inspect a live localhost or HTTP/HTTPS URL across viewports using 100% local deterministic visual detectors and generate annotated PNG screenshots.',
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      inputSchema: {
        url: z.string().url().describe('Target http:// or https:// URL to inspect'),
        viewports: z
          .array(z.string())
          .optional()
          .describe('Viewport presets (mobile, tablet, desktop) or WxH sizes'),
        detectors: z
          .array(DetectorNameSchema)
          .optional()
          .describe('Optional subset of detectors to run'),
        outDir: z
          .string()
          .optional()
          .describe('Directory for annotated PNGs (defaults to an OS temp directory)'),
        fullPage: z.boolean().optional().describe('Capture full scrollable height (default true)'),
        scrollSweep: z
          .boolean()
          .optional()
          .describe('Scroll through page to trigger scroll-reveal animations before capture'),
        profile: LintProfileSchema.optional().describe(
          'Linting profile: strict | balanced | creative',
        ),
        settleMs: z.number().int().min(0).optional().describe('Post-load settle delay in ms'),
        timeoutMs: z.number().int().min(100).optional().describe('Navigation timeout in ms'),
        ignoreSelectors: z.array(z.string()).optional().describe('CSS selectors to ignore'),
        includeThumbnails: z
          .boolean()
          .optional()
          .describe('Include base64 PNG thumbnails of failing viewports'),
      },
    },
    async (args) => {
      const outDir = args.outDir ? path.resolve(args.outDir) : defaultMcpOutDir();
      const report = await inspectUrl(args.url, {
        browserManager,
        viewports: args.viewports,
        detectors: args.detectors,
        fullPage: args.fullPage,
        scrollSweep: args.scrollSweep,
        profile: args.profile,
        settleMs: args.settleMs,
        timeoutMs: args.timeoutMs,
        ignoreSelectors: args.ignoreSelectors,
        onArtifacts: async (captures, defects) => {
          return await writeAnnotatedArtifacts(captures, defects, outDir);
        },
      });
      return await buildToolResponse(report, args.includeThumbnails ?? false);
    },
  );

  server.registerTool(
    'inspect_html',
    {
      description:
        'Inspect raw HTML (and optional CSS) in headless Chromium via an ephemeral local server without needing a running dev server.',
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      inputSchema: {
        html: z.string().min(1).describe('HTML document or fragment to inspect'),
        css: z.string().optional().describe('Optional CSS stylesheet injected into <style>'),
        viewports: z
          .array(z.string())
          .optional()
          .describe('Viewport presets (mobile, tablet, desktop) or WxH sizes'),
        detectors: z
          .array(DetectorNameSchema)
          .optional()
          .describe('Optional subset of detectors to run'),
        outDir: z
          .string()
          .optional()
          .describe('Directory for annotated PNGs (defaults to an OS temp directory)'),
        fullPage: z.boolean().optional().describe('Capture full scrollable height (default true)'),
        includeThumbnails: z
          .boolean()
          .optional()
          .describe('Include base64 PNG thumbnails of failing viewports'),
        ignoreSelectors: z.array(z.string()).optional().describe('CSS selectors to ignore'),
      },
    },
    async (args) => {
      const outDir = args.outDir ? path.resolve(args.outDir) : defaultMcpOutDir();
      const report = await inspectHtml(args.html, {
        css: args.css,
        browserManager,
        viewports: args.viewports,
        detectors: args.detectors,
        fullPage: args.fullPage,
        ignoreSelectors: args.ignoreSelectors,
        onArtifacts: async (captures, defects) => {
          return await writeAnnotatedArtifacts(captures, defects, outDir);
        },
      });
      return await buildToolResponse(report, args.includeThumbnails ?? false);
    },
  );

  server.registerTool(
    'compare_baseline',
    {
      description:
        'Compare live URL screenshots against local baseline PNGs (or capture/update baselines) to catch visual regressions.',
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
      inputSchema: {
        url: z.string().url().describe('Target http:// or https:// URL'),
        baselineDir: z.string().min(1).describe('Directory storing <viewport>.png baseline files'),
        outDir: z.string().optional().describe('Directory for visual diff PNGs'),
        viewports: z.array(z.string()).optional().describe('Viewport presets or WxH sizes'),
        maxDiffPercent: z.number().min(0).max(100).optional().describe('Max allowed changed pixel percentage (default 0.5)'),
        updateBaseline: z.boolean().optional().describe('Write/overwrite baseline PNGs from current capture'),
        scrollSweep: z.boolean().optional().describe('Scroll through page before capture'),
        settleMs: z.number().int().min(0).optional().describe('Post-load settle delay in ms'),
      },
    },
    async (args) => {
      const outDir = args.outDir ? path.resolve(args.outDir) : defaultMcpOutDir();
      const report = await diffUrlAgainstBaseline(args.url, {
        browserManager,
        baselineDir: args.baselineDir,
        outDir,
        viewports: args.viewports,
        maxDiffPercent: args.maxDiffPercent,
        updateBaseline: args.updateBaseline,
        scrollSweep: args.scrollSweep,
        settleMs: args.settleMs,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(report, null, 2) }],
      };
    },
  );

  const shutdown = async (): Promise<void> => {
    await browserManager.close();
  };

  process.once('SIGINT', () => {
    void shutdown().finally(() => process.exit(0));
  });
  process.once('SIGTERM', () => {
    void shutdown().finally(() => process.exit(0));
  });

  const transport = new StdioServerTransport();
  transport.onclose = () => {
    void shutdown();
  };

  await server.connect(transport);
}
