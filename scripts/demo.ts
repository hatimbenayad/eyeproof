import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  BrowserManager,
  inspectHtml,
  writeAnnotatedArtifacts,
} from '../dist/index.js';

const BROKEN_PRICING_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Acme Cloud — Pricing (Broken)</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; }
    header { position: fixed; top: 0; left: 0; right: 0; height: 64px; background: #0f172a; color: #fff; display: flex; align-items: center; padding: 0 32px; font-weight: 700; z-index: 10; }
    main { max-width: 1120px; margin: 0 auto; padding: 24px 32px 64px; }
    h1 { margin: 0 0 8px; font-size: 36px; }
    .subtitle { color: #cbd5e1; font-size: 16px; margin: 0 0 32px; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; }
    .price { font-size: 32px; font-weight: 800; margin: 12px 0; }
    .clipped-desc { height: 36px; overflow: hidden; font-size: 15px; line-height: 1.5; color: #334155; }
    .btn-row { display: flex; margin-top: 16px; }
    .btn-primary { background: #2563eb; color: #fff; border: none; border-radius: 8px; padding: 10px 18px; font-weight: 600; }
    .btn-secondary { background: #0f172a; color: #fff; border: none; border-radius: 8px; padding: 10px 18px; font-weight: 600; margin-left: -40px; }
    .promo-banner { width: calc(100vw + 120px); margin-top: 32px; padding: 16px 24px; background: #1e293b; color: #f8fafc; border-radius: 8px; }
  </style>
</head>
<body>
  <header>Acme Cloud</header>
  <main>
    <h1>Simple, Transparent Pricing</h1>
    <p class="subtitle">Choose the plan that scales with your engineering team.</p>
    <section class="grid">
      <article class="card">
        <h2>Starter</h2>
        <div class="price">$19/mo</div>
        <p class="clipped-desc">Includes 50,000 monthly requests, automated daily backups, SSO integration, and priority email support for growing teams.</p>
        <div class="btn-row">
          <button class="btn-primary" type="button">Start Free Trial</button>
          <button class="btn-secondary" type="button">Compare</button>
        </div>
      </article>
      <article class="card">
        <h2>Pro</h2>
        <div class="price">$79/mo</div>
        <p>Everything in Starter plus unlimited seats and 99.99% uptime SLA.</p>
      </article>
      <article class="card">
        <h2>Enterprise</h2>
        <div class="price">Custom</div>
        <p>Dedicated VPC deployment, audit logs, and 24/7 engineering support.</p>
      </article>
    </section>
    <div class="promo-banner">Annual billing saves 20% across all workspaces — contact sales today.</div>
  </main>
</body>
</html>`;

const FIXED_PRICING_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Acme Cloud — Pricing (Fixed)</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; }
    header { position: sticky; top: 0; height: 64px; background: #0f172a; color: #fff; display: flex; align-items: center; padding: 0 32px; font-weight: 700; z-index: 10; }
    main { max-width: 1120px; margin: 0 auto; padding: 40px 32px 64px; }
    h1 { margin: 0 0 8px; font-size: 36px; }
    .subtitle { color: #475569; font-size: 16px; margin: 0 0 32px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 24px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; }
    .price { font-size: 32px; font-weight: 800; margin: 12px 0; }
    .desc { font-size: 15px; line-height: 1.5; color: #334155; }
    .btn-row { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 16px; }
    .btn-primary { background: #2563eb; color: #fff; border: none; border-radius: 8px; padding: 10px 18px; font-weight: 600; }
    .btn-secondary { background: #0f172a; color: #fff; border: none; border-radius: 8px; padding: 10px 18px; font-weight: 600; }
    .promo-banner { width: 100%; margin-top: 32px; padding: 16px 24px; background: #1e293b; color: #f8fafc; border-radius: 8px; }
  </style>
</head>
<body>
  <header>Acme Cloud</header>
  <main>
    <h1>Simple, Transparent Pricing</h1>
    <p class="subtitle">Choose the plan that scales with your engineering team.</p>
    <section class="grid">
      <article class="card">
        <h2>Starter</h2>
        <div class="price">$19/mo</div>
        <p class="desc">Includes 50,000 monthly requests, automated daily backups, SSO integration, and priority email support for growing teams.</p>
        <div class="btn-row">
          <button class="btn-primary" type="button">Start Free Trial</button>
          <button class="btn-secondary" type="button">Compare</button>
        </div>
      </article>
      <article class="card">
        <h2>Pro</h2>
        <div class="price">$79/mo</div>
        <p class="desc">Everything in Starter plus unlimited seats and 99.99% uptime SLA.</p>
      </article>
      <article class="card">
        <h2>Enterprise</h2>
        <div class="price">Custom</div>
        <p class="desc">Dedicated VPC deployment, audit logs, and 24/7 engineering support.</p>
      </article>
    </section>
    <div class="promo-banner">Annual billing saves 20% across all workspaces — contact sales today.</div>
  </main>
</body>
</html>`;

async function main(): Promise<void> {
  const demoDir = path.resolve(process.cwd(), 'docs/demo');
  const beforeDir = path.join(demoDir, 'before');
  const afterDir = path.join(demoDir, 'after');
  await mkdir(beforeDir, { recursive: true });
  await mkdir(afterDir, { recursive: true });

  const browserManager = new BrowserManager();
  try {
    const beforeReport = await inspectHtml(BROKEN_PRICING_HTML, {
      browserManager,
      viewports: ['desktop'],
      settleMs: 100,
      onArtifacts: async (captures, defects) =>
        await writeAnnotatedArtifacts(captures, defects, beforeDir, {
          alwaysAnnotate: true,
        }),
    });
    await writeFile(
      path.join(beforeDir, 'report.json'),
      `${JSON.stringify(beforeReport, null, 2)}\n`,
      'utf8',
    );

    const afterReport = await inspectHtml(FIXED_PRICING_HTML, {
      browserManager,
      viewports: ['desktop'],
      settleMs: 100,
      onArtifacts: async (captures, defects) =>
        await writeAnnotatedArtifacts(captures, defects, afterDir, {
          alwaysAnnotate: true,
        }),
    });
    await writeFile(
      path.join(afterDir, 'report.json'),
      `${JSON.stringify(afterReport, null, 2)}\n`,
      'utf8',
    );

    console.log(
      `Demo BEFORE: ${beforeReport.summary.totalDefects} defect(s) (${beforeReport.summary.errors} errors) -> ${path.join(beforeDir, 'desktop-annotated.png')}`,
    );
    console.log(
      `Demo AFTER : ${afterReport.summary.totalDefects} defect(s) (passed=${afterReport.summary.passed}) -> ${path.join(afterDir, 'desktop-annotated.png')}`,
    );
  } finally {
    await browserManager.close();
  }
}

await main();
