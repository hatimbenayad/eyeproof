import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FIXTURE_FILES,
  type FixtureServer,
  startFixtureServer,
} from '../fixtures/server.js';

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('Local Fixture HTTP Server', () => {
  let server: FixtureServer;

  beforeAll(async () => {
    server = await startFixtureServer();
  });

  afterAll(async () => {
    await server.close();
  });

  it('serves all 6 synthetic HTML fixtures with HTTP 200', async () => {
    expect(FIXTURE_FILES).toHaveLength(6);
    for (const file of FIXTURE_FILES) {
      const res = await fetch(server.urlFor(file));
      expect(res.status, `Expected 200 for ${file}`).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/html');
      const body = await res.text();
      expect(body.toLowerCase()).toContain('<!doctype html>');
    }
  });

  it('serves deterministic local PNG test assets with valid PNG headers', async () => {
    const assets = [
      'assets/hero-split.png',
      'assets/avatar.png',
      'assets/portrait.png',
      'assets/banner.png',
      'assets/tracker.png',
    ];
    for (const asset of assets) {
      const res = await fetch(server.urlFor(asset));
      expect(res.status, `Expected 200 for ${asset}`).toBe(200);
      expect(res.headers.get('content-type')).toContain('image/png');
      const bytes = new Uint8Array(await res.arrayBuffer());
      expect(Array.from(bytes.slice(0, 8))).toEqual(PNG_MAGIC);
    }
  });

  it('returns HTTP 404 for missing broken-image test assets', async () => {
    const res = await fetch(server.urlFor('assets/does-not-exist.png'));
    expect(res.status).toBe(404);
  });
});
