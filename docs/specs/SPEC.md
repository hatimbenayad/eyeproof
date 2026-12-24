# `eyeproof` Technical Specification (v0.1)

> **Status:** Draft v0.1 (Phase 1 — Pending Approval)  
> **Single Source of Truth:** Functional requirements, mathematical/CV detector specifications, TypeScript contracts, JSON Schema, CLI specification, and MCP tool contracts.

---

## 1. Functional & Non-Functional Requirements

### 1.1 Functional Requirements (FR)
- **FR-01 (Multi-Viewport Capture):** Capture any reachable HTTP/HTTPS URL (primarily `localhost` / `127.0.0.1`) or inline HTML snippet across configurable viewports (`mobile`, `tablet`, `desktop`, or custom `WxH`).
- **FR-02 (5 Deterministic Detectors):** Execute five independent visual defect detectors: `horizontal-overflow`, `element-overlap`, `image-integrity`, `text-clipping`, and `rendered-contrast`.
- **FR-03 (Structured JSON Report):** Emit a schema-validated JSON report containing per-viewport metadata, summary counts, and an ordered list of defects with selector, bounding box, metrics, severity, and actionable `fixHint`.
- **FR-04 (Annotated PNG Artifacts):** For every viewport with ≥ 1 defect (or all viewports when `--always-annotate` is set), output an annotated PNG overlaying high-contrast color-coded bounding boxes, defect ID badges, and a compact top/bottom legend bar.
- **FR-05 (CLI with CI Exit Codes):** Provide a zero-friction CLI (`eyeproof <url>`) supporting JSON output, custom output paths, viewport/detector filtering, ignore selectors, and deterministic CI exit codes (`--fail-on error|warning|none`).
- **FR-06 (MCP Server):** Provide `eyeproof mcp` over stdio transport exposing structured tools (`inspect_url`, `inspect_html`, `list_detectors`) for AI coding agents.
- **FR-07 (Agent Packaging):** Ship `SKILL.md` and `llms.txt` at repository root for single-step agent discovery.

### 1.2 Non-Functional Requirements (NFR)
- **NFR-01 (100% Local):** Zero cloud API keys, zero external network requests beyond target URL.
- **NFR-02 (Latency):** Complete 3-viewport inspection in `< 4.0s` on a standard laptop.
- **NFR-03 (Precision & Recall):** `100%` recall on synthetic bug fixtures and `0` false positives on the clean control fixture.
- **NFR-04 (Determinism):** Repeat runs on static HTML produce identical JSON output (modulo `timestamp` and `durationMs`).
- **NFR-05 (Cross-Platform):** Runs on Node.js `>= 20` on Windows, macOS, and Linux.

---

## 2. Standard Viewport Presets

| Preset Name | Width (px) | Height (px) | `deviceScaleFactor` | `isMobile` |
| :--- | :---: | :---: | :---: | :---: |
| `mobile` | 390 | 844 | 1 | `true` |
| `tablet` | 768 | 1024 | 1 | `true` |
| `desktop` | 1440 | 900 | 1 | `false` |

- Custom viewports use `<width>x<height>` syntax (e.g., `1280x720`), where `320 <= width <= 3840` and `320 <= height <= 4320`.
- Default capture uses `fullPage: true` with a hard height clamp of `8000px` (to protect memory and runtime on infinite-scroll pages).
- All bounding boxes are reported in **document CSS pixel coordinates** (`x`, `y`, `width`, `height`) aligned 1:1 with the `deviceScaleFactor: 1` screenshot pixels.
- Note on `position: fixed`: Because capture occurs at scroll `(0, 0)`, fixed elements' viewport coordinates equal document coordinates on the initial fold.

---

## 3. Shared DOM Visibility & Exclusion Rules

Before any detector runs, the DOM extractor classifies each element with shared utility predicates:

1. **Visibility (`isVisible`):** An element is visible iff:
   - `computedStyle.display !== 'none'`
   - `computedStyle.visibility !== 'hidden' && computedStyle.visibility !== 'collapse'`
   - `effectiveOpacity > 0.05` (product of `opacity` along ancestor chain)
   - `rect.width > 0 && rect.height > 0`
   - Not clipped to zero area by an ancestor with `overflow: hidden | clip`
2. **Screen-Reader-Only (`isSrOnly`):** True if any of:
   - `computedStyle.clip === 'rect(0px, 0px, 0px, 0px)'` or `'rect(0, 0, 0, 0)'`
   - `computedStyle.clipPath` starts with `'inset(50%'` or `'inset(100%'`
   - `rect.width <= 2 && rect.height <= 2 && (overflowX === 'hidden' || overflowY === 'hidden')`
3. **User Opt-Out (`isIgnored(el, detectorName)`):**
   - Element or any ancestor has `data-eyeproof-ignore` (empty/`"true"`/`"all"` ignores all detectors; comma-separated list ignores named detectors).
   - Element matches any selector passed via `--ignore` / `ignoreSelectors`.
4. **Effective Clipping Box (`effectiveClipRect`):**
   - Intersection of the element's own bounding box with the padding-box rects of all ancestors having `overflow-x` or `overflow-y` in `['hidden', 'clip', 'scroll', 'auto']`.
5. **Active Modal / Overlay Detection (`isInActiveModal`):**
   - True if element is inside an open `<dialog open>`, `[role="dialog"]`, `[role="alertdialog"]`, or `[aria-modal="true"]` that is visible.
   - When an active modal exists with a visible backdrop covering `>= 40%` of the viewport, elements outside that modal are marked `occludedByModal = true`.

---

## 4. Exact Detector Specifications

### 4.1 Detector 1: `horizontal-overflow`

#### Objective
Detect horizontal scroll leaks (`scrollWidth > clientWidth`) and pinpoint the exact offending DOM elements protruding past the viewport edges.

#### Detection Algorithm
1. **Viewport Leak Check:**
   - Let $W_{vp} = \text{document.documentElement.clientWidth}$.
   - Let $W_{scroll} = \max(\text{document.documentElement.scrollWidth}, \text{document.body?.scrollWidth ?? 0})$.
   - Let root horizontal overflow be blocked if `html` OR `body` has `overflow-x` in `['hidden', 'clip']`.
   - If root horizontal overflow is blocked, **no scroll leak exists** -> return `[]`.
   - Let $\Delta_{page} = W_{scroll} - W_{vp}$.
   - If $\Delta_{page} \le 1\text{px}$, return `[]` (subpixel rounding tolerance).
2. **Offending Element Pinpointing:**
   - Collect all visible, non-`sr-only`, non-ignored elements $e$ where:
     - $e.\text{rect.right} > W_{vp} + 1$, AND
     - $e$ is **not** horizontally clipped inside a contained ancestor: no ancestor $a$ of $e$ has `overflow-x` in `['hidden', 'clip', 'scroll', 'auto']` with $a.\text{rect.right} \le W_{vp} + 1$.
   - **Minimal Culprit Pruning (Deduplication):**
     - Remove any candidate ancestor $a$ if a descendant $d$ is also a candidate AND $d.\text{rect.right} \ge a.\text{rect.right} - 1$. (Reports the deepest culprit(s) rather than every wrapper up to `<body>`.)
   - Cap reported culprits to the top 10 by `overflowPx` descending if a repeating grid causes dozens of identical overflows.
   - **Page-level Fallback:** If $\Delta_{page} > 1\text{px}$ but no element candidate remains (e.g., CSS `margin-right` or pseudo-element), emit 1 defect targeting `html` with `boundingBox = { x: W_vp - 20, y: 0, width: 20, height: min(viewportHeight, 200) }` and `overflowPx = Δ_page`.

#### Severity Rules
- `error`: `overflowPx >= 4`
- `warning`: `1 < overflowPx < 4`

#### Explicit False-Positive Exclusions
- Elements clipped by an ancestor with `overflow-x: hidden | clip` whose ancestor fits within `[0, W_vp]` (e.g., decorative hero blur blobs).
- Wide tables/carousels wrapped inside an `overflow-x: auto | scroll` container whose container fits within `[0, W_vp]`.
- Hidden, zero-size, or `.sr-only` elements.
- Subpixel rounding $\le 1\text{px}$.

#### Metrics & Fix Hint
- `metrics`: `{ viewportWidth, documentScrollWidth, elementRight, overflowPx }`
- `fixHint`: `"Element protrudes ${overflowPx}px past the ${viewportWidth}px viewport edge. Replace fixed width/min-width with max-width: 100%, enable flex-wrap: wrap, or wrap overflowing content in an overflow-x: auto container."`

---

### 4.2 Detector 2: `element-overlap`

#### Objective
Detect unintended visual collisions between sibling or unrelated text/interactive/media elements.

#### Candidate Elements
Include visible, non-`sr-only`, non-ignored elements that have `pointerEvents !== 'none'` and `ariaHidden !== 'true'` and belong to at least one category:
- **Text-bearing:** Has at least one direct non-whitespace text node (`text.trim().length > 0`). Its collision rect $R_{col}$ is the union of its `Range.getClientRects()` (tightened to actual text glyphs, clipped by `effectiveClipRect`), while `boundingBox` remains its clipped visual rect.
- **Interactive:** `a`, `button`, `input`, `select`, `textarea`, `summary`, `[role="button"]`, `[role="link"]`, `[role="tab"]`, `[role="menuitem"]`, or `[tabindex >= 0]`. Collision rect is its clipped `border-box`.
- **Replaced Media:** `img` (with non-empty `alt` or interactive ancestor), `video`, `canvas`, `iframe`.

#### Pairwise Collision Math
Sort candidates by `R_col.x` ascending (sweep-line pruning: only compare pairs where `B.x < A.right - 4`).
For each candidate pair $(A, B)$:
1. Compute intersection $R_I = R_{col}(A) \cap R_{col}(B)$ with width $w_I$, height $h_I$, area $A_I = w_I \cdot h_I$.
2. Compute $A_{\min} = \min(\text{Area}(R_{col}(A)), \text{Area}(R_{col}(B)))$ and overlap ratio $\rho = A_I / A_{\min}$.
3. Collision triggers iff:
   - $w_I \ge 4\text{px}$ AND $h_I \ge 4\text{px}$, AND
   - ($\rho \ge 0.08$ OR $A_I \ge 120\text{px}^2$).

#### Explicit False-Positive Exclusions
1. **Ancestor-Descendant:** Skip if $A$ is an ancestor of $B$ or $B$ is an ancestor of $A$.
2. **Decorative / Non-Interactive Overlays:** Skip if either element has `pointer-events: none` or `aria-hidden="true"`.
3. **Active Modal / Popover Isolation:**
   - Skip pairs where one element is inside an active modal (`<dialog open>`, `[role="dialog"|"alertdialog"]`, `[aria-modal="true"]`) and the other is outside it.
   - Skip pairs where one element is an open floating overlay (`[role="menu"|"listbox"|"tooltip"|"combobox"]`) layered intentionally over underlying content.
   - *Note:* Fixed/sticky headers (`position: fixed | sticky`) overlapping main content at scroll `y = 0` are **NOT** excluded—this catches the classic missing `padding-top` bug.
4. **Input Icon Adornment:** Skip when a small non-text icon (`svg`/`img`, area $\le 32 \times 32\text{px}$) sits over the padding area of an `<input>` or `<textarea>`.
5. **Corner Badge on Media/Container:** Skip when a small `position: absolute` element ($\text{Area} \le 0.25 \cdot \text{Area}(B)$) overlaps an `<img>` or non-text icon without intersecting any text `Range` rect.
6. **Same-Line Inline Sibling Text:** For two inline text elements sharing the same parent (e.g., `<span>` + `<a>` inside `<p>`), require tightened text `Range` intersection with $w_I \ge 4\text{px}$ AND $h_I \ge 4\text{px}$ (ignores CSS line-box overlap between consecutive lines of wrapped inline spans).
7. **Text-over-Hero-Background Image:** Skip overlap between a text element and an `<img>` when the `<img>` has `z-index < text z-index` (or earlier paint order with `position: absolute` / `object-fit: cover` acting as a background image — readability of text over images is owned by `rendered-contrast`, not `element-overlap`!).

#### Severity Rules
- `error`: $\rho \ge 0.15$ OR both elements are text-bearing OR both elements are interactive.
- `warning`: $0.08 \le \rho < 0.15$ (non-critical partial overlap).

#### Metrics & Fix Hint
- `metrics`: `{ overlapWidthPx, overlapHeightPx, overlapAreaPx2, overlapRatio, secondarySelector }`
- `fixHint`: `"Element overlaps with ${secondarySelector} by ${overlapWidthPx}x${overlapHeightPx}px (${Math.round(overlapRatio * 100)}%). Check absolute/fixed positioning, negative margins, fixed heights, or missing top padding below sticky headers."`

---

### 4.3 Detector 3: `image-integrity`

#### Objective
Detect broken images and visually squashed/stretched images.

#### Target Elements
All visible, non-ignored `<img>` elements with `rect.width > 2 && rect.height > 2` (excludes `1x1`/`2x2` tracking pixels).

#### Check A: Broken Image
- Trigger iff `!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0`.
- Severity: `error`.
- Metrics: `{ kind: 'broken', src, complete, naturalWidth, naturalHeight, renderedWidth, renderedHeight }`.
- Fix Hint: `"Image failed to load (naturalWidth=0) for src='${src}'. Verify the asset path, file existence, or server static mount."`

#### Check B: Aspect Ratio Distortion
- Only evaluated if Check A passes AND `naturalWidth >= 16 && naturalHeight >= 16`.
- Let content-box dimensions be:
  - $w_{content} = \text{rect.width} - (\text{paddingLeft} + \text{paddingRight} + \text{borderLeftWidth} + \text{borderRightWidth})$
  - $h_{content} = \text{rect.height} - (\text{paddingTop} + \text{paddingBottom} + \text{borderTopWidth} + \text{borderBottomWidth})$
- Skip if $w_{content} \le 0$ or $h_{content} \le 0$.
- Compute natural and rendered aspect ratios:
  $$r_{nat} = \frac{\text{naturalWidth}}{\text{naturalHeight}}, \qquad r_{ren} = \frac{w_{content}}{h_{content}}$$
- Compute symmetric distortion ratio:
  $$d = \frac{\max(r_{nat}, r_{ren})}{\min(r_{nat}, r_{ren})} - 1$$
- Trigger iff `computedStyle.objectFit === 'fill'` (default) AND $d > 0.15$.

#### Explicit False-Positive Exclusions
- `object-fit` is `'cover'`, `'contain'`, `'scale-down'`, or `'none'` (browser preserves aspect ratio).
- Tiny decorative/spacer images (`naturalWidth < 16 || naturalHeight < 16`).
- `1x1` / `2x2` rendered tracking pixels.
- Inline SVG data URIs explicitly declaring `preserveAspectRatio="none"`.

#### Severity Rules
- `error`: Broken image, OR distortion $d > 0.30$ (> 30% aspect distortion).
- `warning`: Distortion $0.15 < d \le 0.30$ (15–30% aspect distortion).

#### Metrics & Fix Hint (Distortion)
- `metrics`: `{ kind: 'distorted', src, naturalWidth, naturalHeight, renderedWidth: w_content, renderedHeight: h_content, naturalAspectRatio: r_nat, renderedAspectRatio: r_ren, distortionRatio: d, objectFit }`
- `fixHint`: `"Image aspect ratio is distorted by ${Math.round(d * 100)}% (natural ${naturalWidth}x${naturalHeight} vs rendered ${Math.round(w_content)}x${Math.round(h_content)} with object-fit: fill). Add object-fit: cover (or contain) or set height: auto."`

---

### 4.4 Detector 4: `text-clipping` (Hybrid DOM + Pixel Edge Verification)

#### Objective
Detect text overflowing or clipped by `overflow: hidden | clip`, fixed heights/widths, or parent bounds, combining DOM scroll/range measurements with local rendered pixel verification along the clipped boundary.

#### Candidate Elements
Visible, non-`sr-only`, non-ignored elements containing non-whitespace text (excluding `<input>`, `<textarea>`, `<select>`, `<option>`).

#### Phase A: DOM Clipping Signals
An element has a DOM clipping signal on one or more edges (`right`, `bottom`, `left`, `top`) if either:
1. **Self-Clipping:**
   - Horizontal: `overflowX` in `['hidden', 'clip']` AND $\Delta_x = \text{scrollWidth} - \text{clientWidth} > 2\text{px}$.
   - Vertical: `overflowY` in `['hidden', 'clip']` AND $\Delta_y = \text{scrollHeight} - \text{clientHeight} > 2\text{px}$.
2. **Ancestor-Clipping:**
   - The union bounding rect of the element's direct text `Range.getClientRects()` protrudes past its nearest clipping ancestor's inner padding box (`overflow: hidden | clip`) by $\Delta > 2\text{px}$ on `right`, `bottom`, `left`, or `top`.

#### Phase B: Local Pixel Edge Verification (`PixelSurface`)
For each DOM-flagged clipping edge $E$ (with clip rect $C = (c_x, c_y, c_w, c_h)$ clamped to screenshot bounds):
1. Estimate the local container background RGB $C_{bg}$ by taking the per-channel median of pixels along the **non-clipped** interior margins of $C$ (or pixels in $C$ furthest from the element's computed text color $C_{css}$).
2. Extract a 2px-deep strip immediately **inside** the clipped edge $E$:
   - `right`: $x \in [c_x + c_w - 2, c_x + c_w - 1],\; y \in [c_y, c_y + c_h)$
   - `bottom`: $x \in [c_x, c_x + c_w),\; y \in [c_y + c_h - 2, c_y + c_h - 1]$
   - `left`: $x \in [c_x, c_x + 1],\; y \in [c_y, c_y + c_h)$
   - `top`: $x \in [c_x, c_x + c_w),\; y \in [c_y, c_y + 1]$
3. A pixel $p$ in the strip is an **ink pixel** if:
   - $\|p - C_{bg}\|_2 > 30$ (clearly distinct from background), AND
   - If $\|C_{css} - C_{bg}\|_2 > 35$, then $\|p - C_{css}\|_2 < \|p - C_{bg}\|_2 \cdot 1.35$ (pixel lies toward the text color rather than a solid border).
   - *Border guard:* Inset the strip by `borderRightWidth` / `borderBottomWidth` (+ 1px when border is opaque) so CSS borders are never mistaken for clipped text ink.
4. Compute `edgeInkPixels` (count of ink pixels in the 2px strip) and `edgeInkRatio = edgeInkPixels / stripLength`.

#### Decision Matrix
Let $\Delta_{\max} = \max(\Delta_x, \Delta_y)$ (or max ancestor protrusion):
- **Strong DOM overflow ($\Delta_{\max} > 8\text{px}$):** Emit defect (`error`). Record `pixelConfirmed: edgeInkPixels >= 3` and `edgeInkPixels` in `metrics`. (Handles cases where a whole word is pushed cleanly past a box boundary with whitespace right at the 1px cut.)
- **Borderline DOM overflow ($2\text{px} < \Delta_{\max} \le 8\text{px}$):** Emit defect **ONLY IF** `edgeInkPixels >= 3` (pixel-confirmed ink colliding with the clipped edge). Eliminates false positives from CSS line-height leading or trailing inline whitespace.
- **Deduplication:** If both a child text node and its immediate clipping parent trigger on the same clipped box, emit once on the most specific text-bearing element.

#### Explicit False-Positive Exclusions
1. **Intentional single-line ellipsis:** `text-overflow: ellipsis` AND `white-space: nowrap` AND horizontal-only clip (`Δ_y <= 2`).
2. **Intentional multi-line clamp:** `-webkit-line-clamp` is a positive integer AND `display: -webkit-box` AND vertical-only clip (`Δ_x <= 2`).
3. **Scrollable containers:** `overflow-x: auto | scroll` (excludes horizontal clip) or `overflow-y: auto | scroll` (excludes vertical clip).
4. **Form controls:** `<input>`, `<textarea>`, `<select>`.
5. **Screen-reader-only (`.sr-only`)** and hidden elements.
6. **Borderline whitespace-only overflow:** $2 < \Delta \le 8\text{px}$ with `edgeInkPixels < 3`.

#### Severity Rules
- `error`: $\Delta_{\max} > 8\text{px}$ OR `edgeInkPixels >= 6`.
- `warning`: $2\text{px} < \Delta_{\max} \le 8\text{px}$ AND $3 \le \text{edgeInkPixels} < 6$.

#### Metrics & Fix Hint
- `metrics`: `{ clippedEdges, overflowXPx, overflowYPx, scrollWidth, clientWidth, scrollHeight, clientHeight, edgeInkPixels, pixelConfirmed }`
- `fixHint`: `"Text is clipped on ${clippedEdges.join(', ')} edge(s) by ${Math.round(maxOverflow)}px. Remove fixed height/width, switch to min-height, allow wrapping (white-space: normal; overflow-wrap: anywhere), or add intentional text-overflow: ellipsis."`

---

### 4.5 Detector 5: `rendered-contrast` (Local Pixel-Sampled WCAG 2.1)

#### Objective
Measure actual WCAG 2.1 luminance contrast by sampling rendered foreground text pixels against actual rendered background pixels directly from the screenshot—catching low-contrast text over photos, gradients, glassmorphism overlays, and theme mismatches that CSS-only linters miss.

#### Candidate Elements
Visible, non-`sr-only`, non-ignored elements with direct non-whitespace text containing at least one alphanumeric character (`/[A-Za-z0-9\p{L}\p{N}]/u`), `fontSize >= 6px`, not occluded by an active modal, and not `:disabled` / `[aria-disabled="true"]`.

#### WCAG 2.1 Luminance & Thresholds
For any sRGB pixel $(R, G, B) \in [0, 255]^3$, normalize $c = C / 255$:
$$c_{lin} = \begin{cases} c / 12.92 & \text{if } c \le 0.04045 \\ \left(\frac{c + 0.055}{1.055}\right)^{2.4} & \text{otherwise} \end{cases}$$
$$L(R,G,B) = 0.2126 R_{lin} + 0.7152 G_{lin} + 0.0722 B_{lin}$$
$$CR(L_1, L_2) = \frac{\max(L_1, L_2) + 0.05}{\min(L_1, L_2) + 0.05}$$

- **Large Text:** `fontSize >= 24px` OR (`fontSize >= 18.66px` AND `fontWeight >= 700`).
- **Required AA Ratio ($CR_{req}$):** `3.0` for large text; `4.5` for normal text.

#### Local Pixel Sampling Algorithm
For each visible text line rect $R = (x, y, w, h)$ (from `Range.getClientRects()`, clipped to `effectiveClipRect` and screenshot bounds, skipping rects with $w < 4$ or $h < 6$):

1. **Horizontal Tiling (Busy Image / Gradient Sensitivity):**
   - If $w > 120\text{px}$, partition $R$ horizontally into contiguous tiles of width $w_{tile} = \max(64, \min(120, \lceil 4 \cdot \text{fontSize} \rceil))$. Otherwise treat $R$ as 1 tile.
2. **Per-Tile Background & Foreground Pixel Sampling:**
   For each tile $T = (t_x, t_y, t_w, t_h)$:
   - **Step 2a — Background Ring Sampling ($B_{ring}$):**
     Sample pixels in a 2px ring immediately outside $T$ (top and bottom strips `[t_y - 2, t_y - 1]` and `[t_y + t_h, t_y + t_h + 1]`, plus left/right 2px if inside the element's padding box), clamped to the element's visible clip rect.
   - **Step 2b — Interior Background vs. Core Stroke Separation:**
     Let $C_{css}$ be the element's computed `color` RGB.
     - **Standard mode** (when `textFillColor` is not transparent):
       - Compute per-pixel RGB distance $d_i = \|p_i - C_{css}\|_2$ for all pixels $p_i \in T$.
       - Also compute interior pixels' luminance distribution.
       - **Core Foreground Pixels ($F$):** Select the pixels in $T$ with the smallest $d_i$: specifically, take pixels from the bottom $p_{fg}$ percentile of $d_i$ (where $p_{fg} = 4\%$ for `fontWeight < 600` and $p_{fg} = 7\%$ for `fontWeight >= 600`, minimum `3` pixels, maximum `80` pixels) restricted to the vertical glyph band $[t_y + 0.10 t_h, t_y + 0.90 t_h]$.
         - *Why bottom 4–7%?* In a tight text line box, glyph strokes cover ~12–25% of pixels, of which ~40–60% are anti-aliased edge pixels. Taking the top 4–7% closest to $C_{css}$ isolates full-opacity stroke centers (`l`, `H`, `m`, `n`) without anti-aliasing washout!
       - Compute $L_{fg} = \text{median}(\{L(p) \mid p \in F\})$.
       - **Background Pixels ($B$):** From all pixels in $T$, exclude any pixel whose distance to $F$'s median RGB is smaller than `0.45 * ||mean(B_ring) - median(F)||` (or top 30% closest to $C_{css}$), leaving the interior background pixels between/inside glyphs. Combine interior background pixels (weight 0.7) with $B_{ring}$ (weight 0.3) — or use interior background pixels directly when $\ge 20$ pixels exist, taking the **median luminance** $L_{bg}$ (and if the background inside the tile is high-variance / busy photo with IQR of luminance $> 0.15$, compute the **worst-case quartile background luminance** closest to $L_{fg}$, i.e., 25th percentile if $L_{fg} < L_{bg}$ else 75th percentile, to catch busy photo interference!).
       - *Note on invisible text ($C_{css} \approx B$):* If text matches the background, all pixels in $T$ have similar luminance, so $L_{fg} \approx L_{bg} \implies CR \approx 1.0$, immediately flagging an `error`.
     - **Gradient/Clipped Text fallback** (`-webkit-text-fill-color: transparent` or `background-clip: text`):
       - Run deterministic 1D Otsu thresholding on pixel luminances in $T$ to split foreground vs. background clusters, using $B_{ring}$ median luminance to label which cluster is background.
   - **Step 2c — Skip Empty Tiles:**
     - If a multi-tile line has a trailing whitespace tile with zero strokes (all pixels within $\Delta RGB < 12$ of $B_{ring}$ AND $\|C_{css} - \text{median}(B_{ring})\|_2 > 30$), skip that whitespace tile (do not mistake trailing empty space at the end of a line for invisible text!).
     - Note: if $\|C_{css} - \text{median}(B_{ring})\|_2 \le 30$, the tile is NOT skipped because the text genuinely blends into the background!
   - Compute tile contrast $CR_T = CR(L_{fg}, L_{bg})$.
3. **Element Aggregation:**
   - Take the worst (minimum) valid tile contrast across all line rects of the element: $CR_{min} = \min_T CR_T$, recording the corresponding `worstTileBox`, `fgLuminance`, `bgLuminance`, and sampled hex colors `fgSampleHex` / `bgSampleHex`.

#### Anti-Aliasing Calibration & Severity Rules
At `deviceScaleFactor: 1`, thin regular-weight small text (`fontSize <= 15px, fontWeight < 600`) can experience up to `0.25` contrast attenuation from grayscale stroke anti-aliasing.
- Effective pass threshold: $CR_{pass} = CR_{req} - (\text{isThinSmallText} ? 0.25 : 0.05)$.
- Trigger iff $CR_{min} < CR_{pass}$.
- **Severity:**
  - `error`: $CR_{min} < (CR_{req} - 0.5)$ (i.e. `< 4.0` for normal text, `< 2.5` for large text)
  - `warning`: $(CR_{req} - 0.5) \le CR_{min} < CR_{pass}$ (borderline WCAG AA failure)

#### Explicit False-Positive Exclusions
1. Disabled controls (`:disabled`, `[aria-disabled="true"]`) — exempt per WCAG 2.1 SC 1.4.3.
2. Text inside `data-eyeproof-ignore` (e.g., brand logos/wordmarks exempt per WCAG 2.1).
3. Decorative icon-only or punctuation-only nodes without alphanumeric text.
4. Elements occluded by an active modal/backdrop.
5. `<input>` placeholder text (excluded by default in v0.1; configurable later).
6. Trailing whitespace tiles on multi-tile lines.

#### Metrics & Fix Hint
- `metrics`: `{ contrastRatio, requiredRatio, isLargeText, fontSize, fontWeight, fgLuminance, bgLuminance, fgSampleHex, bgSampleHex, cssColorHex, tileCount, worstTileBox }`
- `fixHint`: `"Rendered contrast is ${contrastRatio.toFixed(2)}:1 (sampled ${fgSampleHex} on ${bgSampleHex}), below WCAG AA ${requiredRatio}:1 for ${isLargeText ? 'large' : 'normal'} text (${fontSize}px). Darken/lighten text color or add a solid/gradient scrim behind text over imagery."`

---

## 5. TypeScript Interfaces & JSON Schema

### 5.1 Core TypeScript Types (`src/types/report.ts`)

```ts
export type DetectorName =
  | 'horizontal-overflow'
  | 'element-overlap'
  | 'image-integrity'
  | 'text-clipping'
  | 'rendered-contrast';

export type Severity = 'error' | 'warning';

export type FailOnLevel = 'error' | 'warning' | 'none';

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewportSpec {
  name: string;        // 'mobile' | 'tablet' | 'desktop' | '<W>x<H>'
  width: number;
  height: number;
  isMobile: boolean;
}

export interface Defect {
  id: string;                      // Deterministic sequential ID: 'EP-001'
  detector: DetectorName;
  severity: Severity;
  viewport: string;
  selector: string;                // Stable unique CSS selector
  boundingBox: BoundingBox;
  secondarySelector?: string;      // Present on element-overlap
  secondaryBoundingBox?: BoundingBox;
  message: string;
  metrics: Record<string, number | string | boolean | string[] | BoundingBox>;
  fixHint: string;
}

export interface ViewportResult {
  name: string;
  width: number;
  height: number;
  fullHeight: number;
  durationMs: number;
  defectCount: number;
  errorCount: number;
  warningCount: number;
  screenshotPath?: string;
  annotatedPath?: string;
}

export interface ReportSummary {
  totalDefects: number;
  errors: number;
  warnings: number;
  passed: boolean;                 // Evaluated against failOn threshold
  byDetector: Record<DetectorName, number>;
  byViewport: Record<string, number>;
}

export interface EyeproofReport {
  schemaVersion: '0.1.0';
  toolVersion: string;
  url: string;
  timestamp: string;               // ISO-8601
  durationMs: number;
  failOn: FailOnLevel;
  summary: ReportSummary;
  viewports: ViewportResult[];
  defects: Defect[];
}
```

### 5.2 JSON Schema Guarantees
A formal JSON Schema Draft 2020-12 file will be exported/validated via Zod (`zod` v3/v4) in `src/schemas/report.schema.ts` and serialized to `docs/specs/report.schema.json` in Bolt 1, ensuring:
- Strict closed object shapes (`additionalProperties: false` on top-level/defect envelopes).
- Numeric bounds (`width >= 0`, `height >= 0`, `durationMs >= 0`).
- Exact enum enforcement for `detector`, `severity`, and `failOn`.

---

## 6. Annotated PNG Specification

For each failing viewport (or all viewports when `--always-annotate` is enabled):
- **Base image:** Exact full-page (or viewport) PNG captured by Playwright.
- **Legend bar:** Compact `36px`-tall dark translucent header strip (`#0f172a`, 92% opacity) prepended at the top of the annotated canvas (shifting overlay coordinates by `+36px` in `y` so the bar never obscures top-of-page defects!) displaying:
  - `eyeproof` | `<viewport> (<W>x<H>)` | `<errors> errors, <warnings> warnings` | color swatches for detectors present.
- **Detector Color Palette (High-Contrast Neon):**
  - `horizontal-overflow`: `#ff2d55` (Electric Crimson)
  - `element-overlap`: `#ff9f0a` (Neon Amber)
  - `image-integrity`: `#bf5af2` (Electric Violet)
  - `text-clipping`: `#00d4ff` (Neon Cyan)
  - `rendered-contrast`: `#30d158` (Neon Lime — dashed if `warning`, solid if `error`)
- **Per-Defect Overlay:**
  - `2px` crisp outer stroke around `boundingBox` + `12%` alpha tint fill.
  - For `element-overlap`, also draw a `1.5px` dashed stroke around `secondaryBoundingBox`.
  - Solid pill badge at top-left (auto-flipped below/inside if near top edge) containing `EP-001` in bold high-contrast monospace text.
- **File Naming:** `<outDir>/<viewport>-annotated.png` (and `<outDir>/report.json`).

---

## 7. CLI Specification

### 7.1 Commands & Flags

```text
eyeproof <url> [options]
eyeproof mcp
```

| Flag | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `--viewports <list>` | string | `mobile,tablet,desktop` | Comma-separated presets or `WxH` dimensions |
| `--detectors <list>` | string | all 5 | Comma-separated detector names to run |
| `--json` | boolean | `false` | Emit strict `EyeproofReport` JSON to stdout |
| `--out <dir>` | string | `./eyeproof-report` | Directory for `report.json` and annotated PNGs |
| `--no-artifacts` | boolean | `false` | Skip writing files to disk |
| `--always-annotate` | boolean | `false` | Write annotated PNGs even for passing viewports |
| `--fail-on <level>` | `error\|warning\|none` | `error` | Threshold that triggers exit code `1` |
| `--timeout <ms>` | number | `15000` | Per-viewport navigation timeout |
| `--settle-ms <ms>` | number | `150` | Post-load settle delay in ms |
| `--full-page` / `--no-full-page` | boolean | `true` | Capture full scrollable height (capped at 8000px) |
| `--ignore <selectors>` | string | `""` | Comma-separated CSS selectors to exclude |
| `--version`, `-v` | boolean | — | Print version and exit `0` |
| `--help`, `-h` | boolean | — | Print usage and exit `0` |

### 7.2 Exit Codes

| Exit Code | Meaning |
| :---: | :--- |
| `0` | Inspection completed; defects within `--fail-on` threshold (pass). |
| `1` | Inspection completed; defects exceeded `--fail-on` threshold (CI fail). |
| `2` | Invalid CLI arguments, malformed URL, unknown viewport/detector name. |
| `3` | Runtime/network/browser error (connection refused, navigation timeout, Chromium failure). |

---

## 8. MCP Server Specification (`eyeproof mcp`)

- **Transport:** `stdio` using `@modelcontextprotocol/sdk`.
- **Server Metadata:** `{ name: 'eyeproof', version: '0.1.0' }`.
- **Stdout Safety:** All internal logging directed strictly to `process.stderr`.

### Tool 1: `inspect_url`
- **Description:** Inspect a live URL (e.g., `http://localhost:3000`) across viewports using local deterministic visual bug detectors and generate annotated PNG screenshots.
- **Input Schema (Zod / JSON Schema):**
  ```ts
  {
    url: string;                         // Required, http:// or https://
    viewports?: string[];                // Default: ['mobile', 'tablet', 'desktop']
    detectors?: DetectorName[];          // Default: all 5
    outDir?: string;                     // Default: temp or './eyeproof-report'
    fullPage?: boolean;                  // Default: true
    settleMs?: number;                   // Default: 150
    timeoutMs?: number;                  // Default: 15000
    ignoreSelectors?: string[];          // Default: []
    includeThumbnails?: boolean;         // Default: false (if true, attach base64 PNG thumbnails max 800px wide for failing viewports)
  }
  ```
- **Output:**
  - `content[0]`: `{ type: 'text', text: JSON.stringify(report) }`
  - `content[1..k]` (when `includeThumbnails: true` and failing viewports exist): `{ type: 'image', data: '<base64>', mimeType: 'image/png' }`
  - `structuredContent`: `EyeproofReport` (conforming to MCP structured output).

### Tool 2: `inspect_html`
- **Description:** Inspect raw HTML (and optional CSS) in headless Chromium without needing a running server, using an ephemeral local HTTP server.
- **Input Schema:**
  ```ts
  {
    html: string;                        // Required HTML document or fragment
    css?: string;                        // Optional CSS injected into <style>
    viewports?: string[];                // Default: ['mobile', 'tablet', 'desktop']
    detectors?: DetectorName[];          // Default: all 5
    outDir?: string;                     // Optional artifact output dir
    fullPage?: boolean;                  // Default: true
    includeThumbnails?: boolean;         // Default: false
    ignoreSelectors?: string[];          // Default: []
  }
  ```
- **Output:** Identical structure to `inspect_url`.

### Tool 3: `list_detectors`
- **Description:** List all available `eyeproof` visual detectors, their severities, thresholds, and default viewport presets.
- **Input Schema:** `{}`
- **Output:** JSON summary of the 5 detectors and 3 viewport presets.

---

## 9. v0.2 Extensions: Creative & Scroll-Animated Websites (Bolt 7)

### 9.1 Scroll-Reveal Sweep (`--scroll-sweep` / `scrollSweep: boolean`)
- Default: `false` (preserves `< 1.5s` fast capture on standard pages).
- When `true`: Before DOM extraction and full-page screenshot, the capture engine steps `window.scrollTo(0, y)` down the document in increments of `Math.round(viewport.height * 0.75)` (up to `maxHeight`, waiting `60ms` + 1 `rAF` per step), then scrolls back to `(0, 0)` and waits `settleMs`.
- Purpose: Triggers `IntersectionObserver` / GSAP ScrollTrigger reveal animations so below-the-fold sections are inspected in their final revealed state.

### 9.2 Full-Bleed `<canvas>` & `mix-blend-mode` Guards
- **Full-Bleed `<canvas>` Background Layer (`element-overlap`):** A `<canvas>` element with `position: fixed | absolute` (or covering `>= 50%` of viewport width and height) sitting behind text/interactive content in z-index or paint order is treated identically to a hero background `<img>` and excluded from `element-overlap`.
- **`mix-blend-mode` Contrast Routing (`rendered-contrast`):** When `computedStyle.mixBlendMode` is `'difference'` or `'exclusion'`, `rendered-contrast` automatically uses the 1D Otsu luminance split instead of CSS `color` anchoring because the rendered glyph color is inverted relative to the underlying pixels.

### 9.3 Linting Profiles (`--profile strict | balanced | creative`)
- `balanced` (default): Exact v0.1 behavior.
- `strict`: Zero AA-borderline tolerance (`effectivePassThreshold = requiredRatio` with zero thin-text hysteresis) and promotes borderline contrast warnings to `error`.
- `creative`: Tailored for editorial/Awwwards sites — skips non-interactive large display-heading (`fontSize >= 36px`) overlaps with media (`<img>`/`<canvas>`) in `element-overlap`, while keeping full enforcement on interactive collisions, broken images, horizontal scroll leaks, text clipping, and body-text contrast.

---

## 10. Project Configuration (`eyeproof.config.json`, Bolt 8)

- **Auto-discovery:** When `--config <path>` is not passed, the CLI checks `path.join(process.cwd(), 'eyeproof.config.json')`. If absent, defaults apply.
- **Explicit override:** Passing `--config <path>` loads and strictly validates that JSON file (exiting with code `2` if missing or invalid).
- **Schema (`EyeproofConfigSchema`):**
  ```json
  {
    "viewports": ["mobile", "tablet", "desktop"],
    "detectors": ["horizontal-overflow", "element-overlap", "image-integrity", "text-clipping", "rendered-contrast"],
    "profile": "balanced",
    "failOn": "error",
    "scrollSweep": false,
    "fullPage": true,
    "settleMs": 150,
    "timeoutMs": 15000,
    "ignoreSelectors": [".cookie-banner"],
    "rules": {
      "element-overlap": "warning",
      "rendered-contrast": "error"
    }
  }
  ```
- **Rule Severity Overrides (`rules`):** Each detector may be mapped to `'error'`, `'warning'`, or `'off'`. `'off'` disables that detector; `'warning'` / `'error'` overrides the severity of all defects emitted by that detector before summary/exit-code evaluation.
- **Precedence:** Explicit CLI flags always take precedence over `eyeproof.config.json` values.

---

## 11. Visual Regression Diff Mode (`eyeproof diff` & MCP `compare_baseline`, Bolt 9)

- **Pixel Comparison (`src/pixel/diff.ts`):**
  - Compares `baseline: PixelSurface` vs `current: PixelSurface` deterministically on CPU.
  - A pixel is considered changed when $\max(|R_1 - R_2|, |G_1 - G_2|, |B_1 - B_2|, |A_1 - A_2|) > \tau$ (default `channelTolerance = 12`).
  - Pixels outside the overlapping region when dimensions differ count as changed pixels (`dimensionMismatch = true`).
  - `diffPercent = (changedPixels / totalPixels) * 100`.
  - Passes iff `diffPercent <= maxDiffPercent` (default `0.5%`).
  - Generates a visual diff PNG highlighting changed pixels in `#ff2d55` over a dimmed copy of the current screenshot.
- **CLI Subcommand:**
  - `eyeproof diff <url> --baseline <dir> [--out <dir>] [--viewports <list>] [--max-diff <pct>] [--update] [--scroll-sweep] [--json]`
  - Exit codes: `0` (all viewports pass or updated), `1` (regression > `maxDiffPercent` or missing baseline), `2` (invalid args), `3` (runtime error).
- **MCP Tool (`compare_baseline`):**
  - Inputs: `{ url, baselineDir, outDir?, viewports?, maxDiffPercent?, updateBaseline?, scrollSweep?, settleMs? }`.
  - Returns JSON `DiffReport` with per-viewport `status` (`passed | failed | updated | missing-baseline`), `diffPercent`, `changedPixels`, and `diffPath`.



