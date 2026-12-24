---
name: eyeproof
description: 100% local, zero-API-key deterministic visual UI linter and MCP server for localhost web apps. Catches clipped text, overlapping elements, horizontal scroll leaks, rendered WCAG 2.1 contrast failures, and broken/distorted images in seconds.
---

# eyeproof — Local Visual UI Linter & MCP Server

Use `eyeproof` whenever you build, modify, or debug a web UI on `localhost` and want deterministic pixel-level verification without cloud VLMs or paid API keys.

## Quick CLI Usage

```bash
# Inspect mobile, tablet, and desktop viewports (writes report.json + annotated PNGs)
npx eyeproof http://localhost:3000

# Machine-readable JSON output for agents and CI
npx eyeproof http://localhost:3000 --json --fail-on error

# Custom viewports and detector subset
npx eyeproof http://localhost:3000 --viewports mobile,1280x720 --detectors rendered-contrast,text-clipping
```

### Exit Codes
- `0`: Passed (`--fail-on` threshold not exceeded)
- `1`: Visual defects exceeded `--fail-on` threshold
- `2`: Invalid CLI arguments or URL
- `3`: Runtime, network, or Chromium launch error

## MCP Server Configuration

Add `eyeproof` to your MCP client (`stdio` transport):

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

### Available MCP Tools
1. **`inspect_url`**: Inspects a live URL across `mobile` (`390x844`), `tablet` (`768x1024`), and `desktop` (`1440x900`) viewports (supports `scrollSweep: true` for scroll-animated sites and `profile: 'strict' | 'balanced' | 'creative'`). Returns strict JSON defects plus annotated PNG file paths (and optional base64 thumbnails via `includeThumbnails: true`).
2. **`inspect_html`**: Inspects raw HTML + optional CSS via an ephemeral local server without needing a running dev server.
3. **`compare_baseline`**: Compares live URL screenshots against local baseline PNGs (or creates/updates baselines with `updateBaseline: true`) to catch visual regressions.
4. **`list_detectors`**: Lists all 5 deterministic detectors and viewport presets.

## 5 Deterministic Visual Detectors
- **`horizontal-overflow`**: Detects horizontal scroll leaks and pinpoints leaf-most protruding elements.
- **`element-overlap`**: Detects unintended collisions between text, interactive controls, pinned headers, and media (ignoring modals, `pointer-events: none`, badges, and hero background images).
- **`image-integrity`**: Detects broken images (`naturalWidth === 0`) and aspect-ratio distortion (`> 15%` without `object-fit: cover|contain`).
- **`text-clipping`**: Detects clipped text via DOM overflow + local rendered edge-pixel verification (excluding intentional `text-overflow: ellipsis` and `-webkit-line-clamp`).
- **`rendered-contrast`**: Computes actual WCAG 2.1 contrast ratios by sampling rendered foreground strokes against local rendered background pixels (catching unreadable text over photos and gradients).

## Opt-Out Escape Hatch
Add `data-eyeproof-ignore` (or `data-eyeproof-ignore="rendered-contrast"`) to any intentionally exempt element (e.g., brand logotypes).
