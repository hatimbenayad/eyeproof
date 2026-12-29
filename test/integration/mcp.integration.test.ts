import { existsSync } from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { validateReport } from '../../src/schemas/report.schema.js';
import { type FixtureServer, startFixtureServer } from '../fixtures/server.js';

const CLI_BIN = path.resolve(process.cwd(), 'dist/cli/index.js');

describe('eyeproof MCP Server (stdio E2E)', () => {
  let server: FixtureServer;
  let client: Client;
  let transport: StdioClientTransport;

  beforeAll(async () => {
    server = await startFixtureServer();
    transport = new StdioClientTransport({
      command: process.execPath,
      args: [CLI_BIN, 'mcp'],
    });
    client = new Client(
      { name: 'eyeproof-test-client', version: '0.1.0' },
      { capabilities: {} },
    );
    await client.connect(transport);
  });

  afterAll(async () => {
    await client.close();
    await server.close();
  });

  it('registers compare_baseline, inspect_url, inspect_html, and list_detectors tools with accurate annotations', async () => {
    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name).sort();
    expect(names).toEqual([
      'compare_baseline',
      'inspect_html',
      'inspect_url',
      'list_detectors',
    ]);

    const byName = new Map(listed.tools.map((t) => [t.name, t]));
    expect(byName.get('list_detectors')?.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(byName.get('inspect_url')?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
    expect(byName.get('inspect_html')?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
    expect(byName.get('compare_baseline')?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    });
  });

  it('returns detector catalog from list_detectors', async () => {
    const res = await client.callTool({
      name: 'list_detectors',
      arguments: {},
    });
    const content = res.content as Array<{ type: string; text?: string }>;
    const payload = JSON.parse(content[0]?.text ?? '{}') as {
      detectors: Array<{ name: string }>;
      viewports: Record<string, unknown>;
    };
    expect(payload.detectors).toHaveLength(5);
    expect(Object.keys(payload.viewports)).toEqual([
      'mobile',
      'tablet',
      'desktop',
    ]);
  });

  it('inspect_url returns validated JSON report, annotated PNG path, and base64 thumbnail', async () => {
    const res = await client.callTool({
      name: 'inspect_url',
      arguments: {
        url: server.urlFor('bug-rendered-contrast.html'),
        viewports: ['desktop'],
        detectors: ['rendered-contrast'],
        includeThumbnails: true,
        settleMs: 50,
      },
    });

    const content = res.content as Array<{
      type: string;
      text?: string;
      data?: string;
      mimeType?: string;
    }>;

    const textPart = content.find((c) => c.type === 'text');
    expect(textPart?.text).toBeDefined();
    const report = validateReport(JSON.parse(textPart!.text!));
    expect(report.summary.errors).toBeGreaterThanOrEqual(3);

    const annotatedPath = report.viewports[0]?.annotatedPath;
    expect(annotatedPath).toBeDefined();
    expect(existsSync(annotatedPath!)).toBe(true);

    const imgPart = content.find((c) => c.type === 'image');
    expect(imgPart).toBeDefined();
    expect(imgPart?.mimeType).toBe('image/png');
    expect((imgPart?.data ?? '').length).toBeGreaterThan(100);
  });

  it('inspect_html executes a full broken -> fixed agent verification loop', async () => {
    const brokenRes = await client.callTool({
      name: 'inspect_html',
      arguments: {
        html: '<div id="clip" style="width:80px;white-space:nowrap;overflow:hidden;font-size:16px">Very Long Unwrapped Button Text</div>',
        viewports: ['desktop'],
        detectors: ['text-clipping'],
      },
    });
    const brokenContent = brokenRes.content as Array<{
      type: string;
      text?: string;
    }>;
    const brokenReport = validateReport(
      JSON.parse(brokenContent[0]?.text ?? '{}'),
    );
    expect(brokenReport.summary.totalDefects).toBe(1);
    expect(brokenReport.defects[0]?.selector).toBe('#clip');

    const fixedRes = await client.callTool({
      name: 'inspect_html',
      arguments: {
        html: '<div id="clip" style="max-width:100%;font-size:16px">Very Long Unwrapped Button Text</div>',
        viewports: ['desktop'],
        detectors: ['text-clipping'],
      },
    });
    const fixedContent = fixedRes.content as Array<{
      type: string;
      text?: string;
    }>;
    const fixedReport = validateReport(
      JSON.parse(fixedContent[0]?.text ?? '{}'),
    );
    expect(fixedReport.summary.totalDefects).toBe(0);
    expect(fixedReport.summary.passed).toBe(true);
  });
});
