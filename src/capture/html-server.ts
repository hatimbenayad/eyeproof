import http from 'node:http';
import type { AddressInfo } from 'node:net';

function buildHtmlDocument(html: string, css?: string): string {
  const styleTag = css ? `<style>${css}</style>` : '';
  const hasHtmlShell = /<!doctype\s+html|<html[\s>]/i.test(html);

  if (!hasHtmlShell) {
    return [
      '<!doctype html>',
      '<html lang="en">',
      '<head>',
      '<meta charset="utf-8" />',
      '<meta name="viewport" content="width=device-width, initial-scale=1" />',
      styleTag,
      '</head>',
      '<body>',
      html,
      '</body>',
      '</html>',
    ].join('\n');
  }

  if (!styleTag) {
    return html;
  }

  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${styleTag}</head>`);
  }

  if (/<body[\s>]/i.test(html)) {
    return html.replace(/<body([\s>])/i, `<head>${styleTag}</head><body$1`);
  }

  return `${styleTag}\n${html}`;
}

/**
 * Serves raw HTML (and optional CSS) on an ephemeral 127.0.0.1 HTTP server
 * for the duration of `fn`, guaranteeing clean shutdown in `finally`.
 */
export async function withEphemeralHtmlServer<T>(
  html: string,
  css: string | undefined,
  fn: (url: string) => Promise<T>,
): Promise<T> {
  const documentBody = buildHtmlDocument(html, css);

  const server = http.createServer((_req, res) => {
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    });
    res.end(documentBody);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });

  const addr = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${addr.port}/`;

  try {
    return await fn(url);
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  }
}
