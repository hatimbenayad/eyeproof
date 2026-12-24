import type { Page } from 'playwright';
import type { DomSnapshot, ElementNode } from '../types/snapshot.js';

interface ExtractArgs {
  ignoreSelectors: string[];
}

/**
 * Single-pass in-page DOM geometry, computed style, text Range, and clipping extractor.
 * Executes inside `page.evaluate` in one IPC round-trip per viewport.
 */
export async function extractDomSnapshot(
  page: Page,
  ignoreSelectors: readonly string[] = [],
): Promise<DomSnapshot> {
  const args: ExtractArgs = {
    ignoreSelectors: [...ignoreSelectors],
  };

  return await page.evaluate((input: ExtractArgs): DomSnapshot => {
    const SKIP_TAGS = new Set([
      'SCRIPT',
      'STYLE',
      'NOSCRIPT',
      'TEMPLATE',
      'META',
      'LINK',
      'HEAD',
      'TITLE',
      'BR',
      'WBR',
    ]);

    const INTERACTIVE_TAGS = new Set([
      'A',
      'BUTTON',
      'INPUT',
      'SELECT',
      'TEXTAREA',
      'SUMMARY',
    ]);

    const INTERACTIVE_ROLES = new Set([
      'button',
      'link',
      'tab',
      'menuitem',
      'checkbox',
      'radio',
      'switch',
      'option',
    ]);

    const FLOATING_ROLES = new Set([
      'menu',
      'listbox',
      'tooltip',
      'combobox',
    ]);

    const CLIP_OVERFLOWS = new Set(['hidden', 'clip', 'scroll', 'auto']);

    interface Box {
      x: number;
      y: number;
      width: number;
      height: number;
    }

    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const docEl = document.documentElement;
    const body = document.body as HTMLElement | null;

    const htmlStyle = window.getComputedStyle(docEl);
    const bodyStyle = body ? window.getComputedStyle(body) : null;

    function toBox(rect: DOMRect): Box {
      return {
        x: rect.left + scrollX,
        y: rect.top + scrollY,
        width: rect.width,
        height: rect.height,
      };
    }

    function intersectBox(a: Box, b: Box): Box | null {
      const left = Math.max(a.x, b.x);
      const top = Math.max(a.y, b.y);
      const right = Math.min(a.x + a.width, b.x + b.width);
      const bottom = Math.min(a.y + a.height, b.y + b.height);
      const width = right - left;
      const height = bottom - top;
      if (width <= 0 || height <= 0) {
        return null;
      }
      return { x: left, y: top, width, height };
    }

    function intersectAxisClip(
      current: Box | null,
      clipper: Box,
      clipX: boolean,
      clipY: boolean,
    ): Box | null {
      if (!clipX && !clipY) {
        return current;
      }
      const next: Box = {
        x: clipX ? clipper.x : -1e7,
        y: clipY ? clipper.y : -1e7,
        width: clipX ? clipper.width : 2e7,
        height: clipY ? clipper.height : 2e7,
      };
      if (!current) {
        return next;
      }
      return intersectBox(current, next);
    }

    function parsePx(value: string): number {
      const n = Number.parseFloat(value);
      return Number.isFinite(n) ? n : 0;
    }

    function parseFontWeight(value: string): number {
      if (value === 'bold') return 700;
      if (value === 'normal') return 400;
      const n = Number.parseInt(value, 10);
      return Number.isFinite(n) ? n : 400;
    }

    function parseLineHeight(value: string, fontSize: number): number {
      if (value === 'normal') return fontSize * 1.2;
      const n = Number.parseFloat(value);
      return Number.isFinite(n) ? n : fontSize * 1.2;
    }

    function parseZIndex(value: string): number | null {
      if (value === 'auto') return null;
      const n = Number.parseInt(value, 10);
      return Number.isFinite(n) ? n : null;
    }

    function parseWebkitLineClamp(style: CSSStyleDeclaration): number {
      const raw =
        style.getPropertyValue('-webkit-line-clamp') ||
        style.getPropertyValue('line-clamp') ||
        style.webkitLineClamp ||
        '';
      const n = Number.parseInt(raw, 10);
      return Number.isFinite(n) && n > 0 ? n : 0;
    }

    function escapeIdent(raw: string): string {
      if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
        return CSS.escape(raw);
      }
      return raw.replace(/([^\w-])/g, '\\$1');
    }

    function buildSelector(el: Element): string {
      if (el.id) {
        const escaped = `#${escapeIdent(el.id)}`;
        try {
          if (document.querySelectorAll(escaped).length === 1) {
            return escaped;
          }
        } catch {
          // Fallback to path builder
        }
      }

      const parts: string[] = [];
      let current: Element | null = el;
      let depth = 0;

      while (current && current !== document.body && depth < 6) {
        if (current.id) {
          const escaped = `#${escapeIdent(current.id)}`;
          try {
            if (document.querySelectorAll(escaped).length === 1) {
              parts.unshift(escaped);
              return parts.join(' > ');
            }
          } catch {
            // Continue building path
          }
        }

        const tag = current.tagName.toLowerCase();
        const classes = Array.from(current.classList)
          .filter((c) => c.length > 0 && c.length <= 32 && !c.includes(':'))
          .slice(0, 2)
          .map((c) => `.${escapeIdent(c)}`)
          .join('');

        let nth = '';
        const parentEl: Element | null = current.parentElement;
        if (parentEl) {
          let sameTagCount = 0;
          let indexOfTag = 0;
          for (let i = 0; i < parentEl.children.length; i++) {
            const sib = parentEl.children[i];
            if (sib && sib.tagName === current.tagName) {
              sameTagCount++;
              if (sib === current) {
                indexOfTag = sameTagCount;
              }
            }
          }
          if (sameTagCount > 1) {
            nth = `:nth-of-type(${indexOfTag})`;
          }
        }

        parts.unshift(`${tag}${classes}${nth}`);
        current = parentEl;
        depth++;
      }

      if (parts.length === 0) {
        return el.tagName.toLowerCase();
      }
      return parts.join(' > ');
    }

    function isElementModalRoot(el: Element, style: CSSStyleDeclaration): boolean {
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
      const tag = el.tagName;
      if (tag === 'DIALOG' && el.hasAttribute('open')) {
        return true;
      }
      const role = el.getAttribute('role');
      if (role === 'dialog' || role === 'alertdialog') {
        return true;
      }
      if (el.getAttribute('aria-modal') === 'true') {
        return true;
      }
      return false;
    }

    function parseIgnoreAttr(el: Element): string[] {
      const attr = el.getAttribute('data-eyeproof-ignore');
      if (attr === null) return [];
      const trimmed = attr.trim().toLowerCase();
      if (trimmed === '' || trimmed === 'true' || trimmed === 'all') {
        return ['all'];
      }
      return trimmed
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }

    function matchesAnySelector(el: Element, selectors: string[]): boolean {
      for (const sel of selectors) {
        if (!sel) continue;
        try {
          if (el.matches(sel)) return true;
        } catch {
          // Ignore invalid CSS selector
        }
      }
      return false;
    }

    // Pre-scan for active full-screen modal backdrops covering >= 40% of viewport
    let hasActiveModalBackdrop = false;
    const viewportArea = Math.max(1, viewportWidth * viewportHeight);
    if (body) {
      const modalCandidates = body.querySelectorAll(
        'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]',
      );
      for (let i = 0; i < modalCandidates.length; i++) {
        const mc = modalCandidates[i];
        if (!mc) continue;
        const st = window.getComputedStyle(mc);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        const r = mc.getBoundingClientRect();
        const coversBackdrop =
          mc.getAttribute('aria-modal') === 'true' ||
          (r.width * r.height) / viewportArea >= 0.4;
        if (coversBackdrop) {
          hasActiveModalBackdrop = true;
          break;
        }
      }
    }

    interface TraversalContext {
      parentIndex: number | null;
      ancestorIndices: number[];
      effectiveOpacity: number;
      ancestorVisible: boolean;
      inheritedClip: Box | null;
      nearestClipRect: Box | null;
      nearestClipOverflowX: string | null;
      nearestClipOverflowY: string | null;
      inModal: boolean;
      inFloating: boolean;
      inheritedIgnored: string[];
      inheritedAriaHidden: boolean;
      inheritedDisabled: boolean;
    }

    const elements: ElementNode[] = [];
    let paintOrder = 0;

    function visit(el: Element, ctx: TraversalContext): void {
      if (SKIP_TAGS.has(el.tagName)) {
        return;
      }

      const style = window.getComputedStyle(el);
      const opacity = Number.parseFloat(style.opacity);
      const safeOpacity = Number.isFinite(opacity) ? opacity : 1;
      const effectiveOpacity = ctx.effectiveOpacity * safeOpacity;

      const ownVisible =
        ctx.ancestorVisible &&
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        style.visibility !== 'collapse';

      const domRect = el.getBoundingClientRect();
      const rect = toBox(domRect);

      const padding = {
        top: parsePx(style.paddingTop),
        right: parsePx(style.paddingRight),
        bottom: parsePx(style.paddingBottom),
        left: parsePx(style.paddingLeft),
      };
      const border = {
        top: parsePx(style.borderTopWidth),
        right: parsePx(style.borderRightWidth),
        bottom: parsePx(style.borderBottomWidth),
        left: parsePx(style.borderLeftWidth),
      };

      const overflowX = style.overflowX;
      const overflowY = style.overflowY;
      const clipX = CLIP_OVERFLOWS.has(overflowX);
      const clipY = CLIP_OVERFLOWS.has(overflowY);
      const clipVal = style.getPropertyValue('clip');

      const isSrOnly =
        clipVal === 'rect(0px, 0px, 0px, 0px)' ||
        clipVal === 'rect(0, 0, 0, 0)' ||
        style.clipPath.startsWith('inset(50%') ||
        style.clipPath.startsWith('inset(100%') ||
        (rect.width <= 2 &&
          rect.height <= 2 &&
          (overflowX === 'hidden' ||
            overflowY === 'hidden' ||
            overflowX === 'clip' ||
            overflowY === 'clip'));

      const effectiveClipRect = ctx.inheritedClip
        ? intersectBox(rect, ctx.inheritedClip)
        : rect.width > 0 && rect.height > 0
          ? rect
          : null;

      const isVisible =
        ownVisible &&
        effectiveOpacity > 0.05 &&
        rect.width > 0 &&
        rect.height > 0 &&
        effectiveClipRect !== null &&
        effectiveClipRect.width > 0 &&
        effectiveClipRect.height > 0;

      const role = el.getAttribute('role');
      const tabIndexAttr = el.getAttribute('tabindex');
      const hasInteractiveTabIndex =
        tabIndexAttr !== null && Number.parseInt(tabIndexAttr, 10) >= 0;

      const isInteractive =
        INTERACTIVE_TAGS.has(el.tagName) ||
        (role !== null && INTERACTIVE_ROLES.has(role)) ||
        hasInteractiveTabIndex;

      const isDisabled =
        ctx.inheritedDisabled ||
        el.hasAttribute('disabled') ||
        el.getAttribute('aria-disabled') === 'true';

      const ariaHidden =
        ctx.inheritedAriaHidden || el.getAttribute('aria-hidden') === 'true';

      const inModal = ctx.inModal || isElementModalRoot(el, style);
      const inFloating =
        ctx.inFloating || (role !== null && FLOATING_ROLES.has(role));

      const ownIgnored = parseIgnoreAttr(el);
      const matchedIgnoreSelector = matchesAnySelector(el, input.ignoreSelectors);
      const ignoredSet = new Set<string>(ctx.inheritedIgnored);
      for (const ig of ownIgnored) ignoredSet.add(ig);
      if (matchedIgnoreSelector) ignoredSet.add('all');
      const ignoredDetectors = Array.from(ignoredSet);

      // Extract direct non-whitespace text and per-line Range rects
      const directTextParts: string[] = [];
      const textRects: Box[] = [];
      let rawMinX = Infinity;
      let rawMinY = Infinity;
      let rawMaxX = -Infinity;
      let rawMaxY = -Infinity;

      if (isVisible && !isSrOnly) {
        const range = document.createRange();
        for (let i = 0; i < el.childNodes.length; i++) {
          const child = el.childNodes[i];
          if (!child || child.nodeType !== Node.TEXT_NODE) continue;
          const textVal = child.nodeValue ?? '';
          const trimmed = textVal.trim();
          if (trimmed.length === 0) continue;
          directTextParts.push(trimmed);

          try {
            range.selectNodeContents(child);
            const clientRects = range.getClientRects();
            for (let j = 0; j < clientRects.length; j++) {
              const cr = clientRects[j];
              if (!cr || cr.width <= 0.5 || cr.height <= 0.5) continue;
              const box = toBox(cr);
              if (box.x < rawMinX) rawMinX = box.x;
              if (box.y < rawMinY) rawMinY = box.y;
              if (box.x + box.width > rawMaxX) rawMaxX = box.x + box.width;
              if (box.y + box.height > rawMaxY) rawMaxY = box.y + box.height;
              const clipped = intersectBox(box, effectiveClipRect);
              if (clipped && clipped.width > 0.5 && clipped.height > 0.5) {
                textRects.push(clipped);
              }
            }
          } catch {
            // Range selection failure on detached node
          }
        }
      } else {
        for (let i = 0; i < el.childNodes.length; i++) {
          const child = el.childNodes[i];
          if (child && child.nodeType === Node.TEXT_NODE) {
            const trimmed = (child.nodeValue ?? '').trim();
            if (trimmed.length > 0) directTextParts.push(trimmed);
          }
        }
      }

      const unclippedTextRect: Box | null =
        Number.isFinite(rawMinX) && rawMaxX > rawMinX && rawMaxY > rawMinY
          ? {
              x: rawMinX,
              y: rawMinY,
              width: rawMaxX - rawMinX,
              height: rawMaxY - rawMinY,
            }
          : null;

      const directText = directTextParts.join(' ');
      const hasTextContent = el.textContent.trim().length > 0;

      let image: ElementNode['image'] = null;
      if (el.tagName === 'IMG') {
        const imgEl = el as HTMLImageElement;
        const src = imgEl.currentSrc || imgEl.getAttribute('src') || '';
        let isSvgPreserveAspectRatioNone = false;
        if (src.startsWith('data:image/svg+xml')) {
          try {
            const decoded = decodeURIComponent(src);
            isSvgPreserveAspectRatioNone =
              /preserveAspectRatio\s*=\s*["']none["']/i.test(decoded);
          } catch {
            isSvgPreserveAspectRatioNone = false;
          }
        }
        image = {
          complete: imgEl.complete,
          naturalWidth: imgEl.naturalWidth,
          naturalHeight: imgEl.naturalHeight,
          currentSrc: src,
          alt: imgEl.getAttribute('alt') ?? '',
          isSvgPreserveAspectRatioNone,
        };
      }

      const fontSize = parsePx(style.fontSize);
      const htmlEl = el as HTMLElement;
      const myIndex = elements.length;
      const currentPaintOrder = paintOrder++;

      elements.push({
        index: myIndex,
        parentIndex: ctx.parentIndex,
        ancestorIndices: ctx.ancestorIndices,
        tagName: el.tagName.toLowerCase(),
        role,
        selector: buildSelector(el),
        rect,
        effectiveClipRect,
        nearestClipAncestorRect: ctx.nearestClipRect,
        nearestClipAncestorOverflowX: ctx.nearestClipOverflowX,
        nearestClipAncestorOverflowY: ctx.nearestClipOverflowY,
        clientWidth: htmlEl.clientWidth,
        clientHeight: htmlEl.clientHeight,
        scrollWidth: htmlEl.scrollWidth,
        scrollHeight: htmlEl.scrollHeight,
        padding,
        border,
        style: {
          display: style.display,
          visibility: style.visibility,
          opacity: safeOpacity,
          overflowX,
          overflowY,
          textOverflow: style.textOverflow,
          whiteSpace: style.whiteSpace,
          webkitLineClamp: parseWebkitLineClamp(style),
          pointerEvents: style.pointerEvents,
          position: style.position,
          zIndex: parseZIndex(style.zIndex),
          color: style.color,
          textFillColor:
            style.getPropertyValue('-webkit-text-fill-color') || style.color,
          backgroundColor: style.backgroundColor,
          fontSize,
          fontWeight: parseFontWeight(style.fontWeight),
          lineHeight: parseLineHeight(style.lineHeight, fontSize),
          objectFit: style.objectFit || 'fill',
          mixBlendMode: style.mixBlendMode || 'normal',
          clip: clipVal,
          clipPath: style.clipPath,
        },
        effectiveOpacity,
        isVisible,
        isSrOnly,
        isInteractive,
        isDisabled,
        ariaHidden,
        isInActiveModal: inModal,
        isFloatingOverlay: inFloating,
        occludedByModal: hasActiveModalBackdrop && !inModal,
        ignoredDetectors,
        directText,
        hasTextContent,
        textRects,
        unclippedTextRect,
        paintOrder: currentPaintOrder,
        image,
      });

      // Compute padding-box clipping rect for descendants if this element clips
      const innerClipBox: Box = {
        x: rect.x + border.left,
        y: rect.y + border.top,
        width: Math.max(0, rect.width - border.left - border.right),
        height: Math.max(0, rect.height - border.top - border.bottom),
      };

      const nextInheritedClip = intersectAxisClip(
        ctx.inheritedClip,
        innerClipBox,
        clipX,
        clipY,
      );

      const nextCtx: TraversalContext = {
        parentIndex: myIndex,
        ancestorIndices: [...ctx.ancestorIndices, myIndex],
        effectiveOpacity,
        ancestorVisible: ownVisible,
        inheritedClip: nextInheritedClip,
        nearestClipRect: clipX || clipY ? innerClipBox : ctx.nearestClipRect,
        nearestClipOverflowX:
          clipX || clipY ? overflowX : ctx.nearestClipOverflowX,
        nearestClipOverflowY:
          clipX || clipY ? overflowY : ctx.nearestClipOverflowY,
        inModal,
        inFloating,
        inheritedIgnored: ignoredDetectors,
        inheritedAriaHidden: ariaHidden,
        inheritedDisabled: isDisabled,
      };

      for (let i = 0; i < el.children.length; i++) {
        const childEl = el.children[i];
        if (childEl) {
          visit(childEl, nextCtx);
        }
      }
    }

    if (body) {
      const rootCtx: TraversalContext = {
        parentIndex: null,
        ancestorIndices: [],
        effectiveOpacity: 1,
        ancestorVisible: true,
        inheritedClip: null,
        nearestClipRect: null,
        nearestClipOverflowX: null,
        nearestClipOverflowY: null,
        inModal: false,
        inFloating: false,
        inheritedIgnored: parseIgnoreAttr(docEl),
        inheritedAriaHidden: false,
        inheritedDisabled: false,
      };

      for (let i = 0; i < body.children.length; i++) {
        const childEl = body.children[i];
        if (childEl) {
          visit(childEl, rootCtx);
        }
      }
    }

    return {
      url: window.location.href,
      viewportWidth,
      viewportHeight,
      documentClientWidth: docEl.clientWidth,
      documentScrollWidth: docEl.scrollWidth,
      bodyScrollWidth: body ? body.scrollWidth : 0,
      documentScrollHeight: Math.max(
        docEl.scrollHeight,
        body ? body.scrollHeight : 0,
        viewportHeight,
      ),
      htmlOverflowX: htmlStyle.overflowX,
      bodyOverflowX: bodyStyle ? bodyStyle.overflowX : 'visible',
      hasActiveModalBackdrop,
      elements,
    };
  }, args);
}
