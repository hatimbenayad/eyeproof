import { describe, expect, it } from 'vitest';
import { withEphemeralHtmlServer } from '../../src/capture/html-server.js';

describe('withEphemeralHtmlServer', () => {
  it('wraps HTML fragments with doctype and injects optional CSS', async () => {
    let capturedUrl = '';
    const html = await withEphemeralHtmlServer(
      '<main><h1>Hello Fragment</h1></main>',
      'h1 { color: #111; }',
      async (url) => {
        capturedUrl = url;
        const res = await fetch(url);
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toContain('text/html');
        return await res.text();
      },
    );

    expect(capturedUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    expect(html.toLowerCase()).toContain('<!doctype html>');
    expect(html).toContain('<h1>Hello Fragment</h1>');
    expect(html).toContain('h1 { color: #111; }');

    // Confirm server closed cleanly after callback finished
    await expect(fetch(capturedUrl)).rejects.toThrow();
  });

  it('serves full HTML documents while injecting optional CSS before </head>', async () => {
    const doc =
      '<!doctype html><html><head><title>Doc</title></head><body><p>Body</p></body></html>';
    const html = await withEphemeralHtmlServer(
      doc,
      'p { font-size: 18px; }',
      async (url) => {
        const res = await fetch(url);
        return await res.text();
      },
    );

    expect(html).toContain('<title>Doc</title>');
    expect(html).toContain('<style>p { font-size: 18px; }</style></head>');
  });
});
