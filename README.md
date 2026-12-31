# eyeproof

[![npm version](https://img.shields.io/npm/v/eyeproof?color=2563eb&label=npm)](https://www.npmjs.com/package/eyeproof)
[![CI](https://github.com/hatimbenayad/eyeproof/actions/workflows/ci.yml/badge.svg)](https://github.com/hatimbenayad/eyeproof/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

**100% local, zero-API-key deterministic visual UI linter and MCP server that gives coding agents reliable "eyes" on `localhost` web apps.**

> **ESLint** catches syntax. **TypeScript** catches types. **`eyeproof`** catches broken pixels — clipped text, overlapping elements, horizontal scroll leaks, rendered WCAG 2.1 contrast failures, and broken or distorted images — in seconds on CPU with zero cloud VLMs or paid APIs.

---
## Visual Proof (Zero Cloud VLMs, <1.5s on CPU)

| Before (eyeproof catches overlapping & clipped UI) | After (verified clean — 0 defects) |
| :---: | :---: |
| ![Before: eyeproof annotated visual defects](docs/demo/before/desktop-annotated.png) | ![After: clean verified UI](docs/demo/after/desktop-annotated.png) |

---

## Why `eyeproof`?

- **Zero Cloud APIs:** Runs 100% locally on CPU using Playwright DOM geometry + deterministic `sharp` pixel/CV heuristics.
- **Fast Multi-Viewport Sweeps:** Inspects `mobile` (`390x844`), `tablet` (`768x1024`), and `desktop` (`1440x900`) in parallel in **~1.1–1.5 seconds**.
- **Precision First:** Verified against a synthetic suite with **100% recall** on planted visual bugs and **0 false positives** on a realistic SaaS control page.
- **Dual Output:** Machine-readable Zod-validated JSON (with actionable `fixHint` per defect) + neon-annotated PNG screenshots with a 36px legend bar.
- **Agent-Native MCP Server:** Ships `eyeproof mcp` (`inspect_url`, `inspect_html`, `list_detectors`), `SKILL.md`, and `llms.txt`.

---

## Quick Start

### 1. Prerequisite (one-time)
```bash
npx playwright install chromium
```

### 2. Run via CLI
```bash
# Inspect localhost across mobile, tablet, and desktop
npx eyeproof http://localhost:3000

# Strict JSON output + CI exit code (1 on errors)
npx eyeproof http://localhost:3000 --json --fail-on error

# Custom viewports and detector subset
npx eyeproof http://localhost:3000 --viewports mobile,1280x720 --detectors rendered-contrast,text-clipping
```

### 3. Connect as an MCP Server (Claude Code, Cursor, Antigravity, etc.)
```json
{
  "mcpServers": {
    "eyeproof": {
      "command": "npx",
      "args": ["-y", "eyeproof", "mcp"]
    }
  }
}
```

### 4. Run Automatically on Pull Requests (GitHub Action)
Add `.github/workflows/visual-lint.yml` to catch layout regressions on every PR, upload annotated PNGs, and post a live defect table comment:

```yaml
name: Visual UI Lint
on: [pull_request]

permissions:
  contents: read
  pull-requests: write

jobs:
  eyeproof:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci && npm run build
      - uses: hatimbenayad/eyeproof@v0
        with:
          url: http://localhost:4173
          start-command: npm run preview -- --port 4173
          viewports: mobile,tablet,desktop
          fail-on: error
```

---

## 5 Deterministic Visual Detectors

| Detector | What It Catches | False-Positive Guards |
| :--- | :--- | :--- |
| **`horizontal-overflow`** | Horizontal scroll leaks (`scrollWidth > clientWidth + 1px`) and leaf-most protruding elements | Ignores root `overflow-x: hidden/clip`, contained `overflow-x: auto/scroll` tables, clipped decorative blobs, `.sr-only` |
| **`element-overlap`** | Unintended collisions between text (`Range` rects), interactive controls, pinned headers, and media | Ignores ancestor-descendant, `pointer-events: none`, active modals/dialogs, corner badges, hero background images |
| **`image-integrity`** | Broken images (`naturalWidth === 0`) and >15% aspect ratio distortion | Ignores `object-fit: cover/contain/scale-down/none`, `<16px` spacers, `1x1` trackers, asymmetric padding |
| **`text-clipping`** | Text clipped by `overflow: hidden/clip`, fixed heights, or parent bounds + 2px edge-strip pixel ink check | Ignores intentional `text-overflow: ellipsis`, `-webkit-line-clamp`, scrollable boxes, form controls, non-text decorative overflow |
| **`rendered-contrast`** | Real WCAG 2.1 contrast failures sampled directly from rendered foreground strokes vs. local background pixels (catches text over busy photos & gradients) | Ignores `:disabled` controls (WCAG exempt), dark-scrim hero text, trailing whitespace tiles, `data-eyeproof-ignore` |

---

## CLI Reference

```text
eyeproof <url> [options]
eyeproof diff <url> --baseline <dir> [options]
eyeproof mcp
```

- `--config <path>`: Path to `eyeproof.config.json` (auto-discovered in `cwd` by default)
- `--profile <name>`: `strict | balanced | creative` (default: `balanced`; `creative` relaxes editorial display-heading overlaps over media)
- `--scroll-sweep`: Scroll through the page before capture to trigger `IntersectionObserver` / GSAP ScrollTrigger reveals
- `--viewports <list>`: Comma-separated presets (`mobile,tablet,desktop`) or `WxH` dimensions (default: `mobile,tablet,desktop`)
- `--detectors <list>`: Comma-separated subset of detectors (default: all 5)
- `--json`: Emit strict `EyeproofReport` JSON to stdout
- `--out <dir>`: Output directory for `report.json` and `<viewport>-annotated.png` (default: `./eyeproof-report`)
- `--no-artifacts`: Skip writing files to disk
- `--always-annotate`: Write annotated PNGs even for passing viewports
- `--fail-on <level>`: `error | warning | none` (default: `error`)
- `--timeout <ms>`: Per-viewport navigation timeout (default: `15000`)
- `--settle-ms <ms>`: Post-load settle wait in ms (default: `150`)
- `--full-page` / `--no-full-page`: Full scrollable capture capped at `8000px` vs viewport fold only
- `--ignore <selectors>`: Comma-separated CSS selectors to exclude (in addition to `data-eyeproof-ignore`)

**Exit Codes:** `0` (pass), `1` (defects exceeded `--fail-on`), `2` (invalid arguments), `3` (runtime/network/browser error).

---

## Demo & Benchmark

```bash
# Run the before/after broken pricing page demo (saves annotated PNGs to docs/demo/)
npm run demo

# Run the full 6-fixture × 3-viewport benchmark
npm run benchmark
```

---

## Specifications & Architecture

Built with AI-DLC + Spec-Driven Development:
- [Engineering Constitution](docs/specs/CONSTITUTION.md)
- [Technical Specification](docs/specs/SPEC.md)
- [System Architecture](docs/specs/ARCHITECTURE.md)
- [JSON Report Schema](docs/specs/report.schema.json)
- [Agent Skill (`SKILL.md`)](SKILL.md) | [`llms.txt`](llms.txt)

## License

MIT © Hatim Benayad
