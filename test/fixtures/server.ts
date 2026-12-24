import { readFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES_DIR = path.dirname(fileURLToPath(import.meta.url));

export const FIXTURE_FILES = [
  'clean-control.html',
  'bug-horizontal-overflow.html',
  'bug-element-overlap.html',
  'bug-image-integrity.html',
  'bug-text-clipping.html',
  'bug-rendered-contrast.html',
] as const;

export type FixtureFile = (typeof FIXTURE_FILES)[number];

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

export interface FixtureServer {
  readonly baseUrl: string;
  readonly port: number;
  urlFor(relativePath: string): string;
  close(): Promise<void>;
}

export async function startFixtureServer(
  rootDir: string = FIXTURES_DIR,
): Promise<FixtureServer> {
  const resolvedRoot = path.resolve(rootDir);

  const server = http.createServer((req, res) => {
    void (async () => {
      try {
        const requestUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
        const safeRel = path
          .normalize(decodeURIComponent(requestUrl.pathname))
          .replace(/^([\\/])+/, '');
        const targetPath = path.resolve(
          resolvedRoot,
          safeRel || 'clean-control.html',
        );

        // Prevent path traversal outside rootDir
        if (
          targetPath !== resolvedRoot &&
          !targetPath.startsWith(`${resolvedRoot}${path.sep}`)
        ) {
          res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }

        const data = await readFile(targetPath);
        const ext = path.extname(targetPath).toLowerCase();
        const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
        res.writeHead(200, {
          'content-type': contentType,
          'cache-control': 'no-store',
        });
        res.end(data);
      } catch {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
      }
    })();
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });

  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    port: addr.port,
    urlFor(relativePath: string): string {
      const cleaned = relativePath.replace(/^\/+/, '');
      return `${baseUrl}/${cleaned}`;
    },
    close(): Promise<void> {
      return new Promise((resolve, reject) => {
        server.close((err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        });
      });
    },
  };
}
