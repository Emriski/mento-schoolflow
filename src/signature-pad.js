// Reusable Zero-Dependency HTML5 Canvas Signature Pad
// Supports smooth mouse, trackpad, touch, and stylus drawing with HiDPI scaling
// and automatic tight-crop transparent PNG export for Student ID cards.

/**
 * Computes the padded bounding box around a set of 2D stroke points.
 * Pure helper exported for unit testing.
 */
export function computeStrokeBounds(points, { pad = 8, maxWidth = 600, maxHeight = 200 } = {}) {
  const list = Array.isArray(points) ? points : [];
  if (!list.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const pt of list) {
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;

  const p = Math.max(0, Number(pad) || 0);
  const x = Math.max(0, Math.floor(minX - p));
  const y = Math.max(0, Math.floor(minY - p));
  const right = Math.min(maxWidth, Math.ceil(maxX + p));
  const bottom = Math.min(maxHeight, Math.ceil(maxY + p));
  const width = Math.max(1, right - x);
  const height = Math.max(1, bottom - y);
  return { x, y, width, height };
}

/**
 * Attaches an interactive smooth ink signature pad to an HTMLCanvasElement.
 */
export function createSignaturePad(
  canvas,
  { inkColor = "#0f172a", lineWidth = 2.4, onChange = null } = {}
) {
  if (!canvas || typeof canvas.getContext !== "function") {
    return {
      clear() {},
      isEmpty: () => true,
      toTrimmedPngDataUrl: () => "",
      resize() {},
      destroy() {},
    };
  }

  let drawing = false;
  let hasInk = false;
  let dpr = 1;
  let cssW = 320;
  let cssH = 110;
  let activePointerId = null;
  let lastPt = null;
  let lastMid = null;
  const allPoints = [];

  const getCtx = () => canvas.getContext("2d");

  const configureCtx = (ctx) => {
    ctx.strokeStyle = inkColor;
    ctx.fillStyle = inkColor;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const nextW = Math.max(220, Math.round(rect.width || Number(canvas.getAttribute("width")) || 320));
    const nextH = Math.max(84, Math.round(rect.height || Number(canvas.getAttribute("height")) || 110));
    const nextDpr = Math.min(2.5, Math.max(1, Number(window.devicePixelRatio) || 1));

    if (canvas.width === Math.round(nextW * nextDpr) && canvas.height === Math.round(nextH * nextDpr)) {
      cssW = nextW;
      cssH = nextH;
      dpr = nextDpr;
      return;
    }

    // Preserve existing strokes if resized after drawing
    let snapshot = null;
    if (hasInk && canvas.width > 0 && canvas.height > 0) {
      snapshot = document.createElement("canvas");
      snapshot.width = canvas.width;
      snapshot.height = canvas.height;
      const snapCtx = snapshot.getContext("2d");
      if (snapCtx) snapCtx.drawImage(canvas, 0, 0);
    }

    cssW = nextW;
    cssH = nextH;
    dpr = nextDpr;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    const ctx = getCtx();
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    configureCtx(ctx);
    if (snapshot) {
      ctx.drawImage(snapshot, 0, 0, cssW, cssH);
    }
  };

  const getLocalPoint = (ev) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? cssW / rect.width : 1;
    const scaleY = rect.height > 0 ? cssH / rect.height : 1;
    return {
      x: (ev.clientX - rect.left) * scaleX,
      y: (ev.clientY - rect.top) * scaleY,
    };
  };

  const onPointerDown = (ev) => {
    if (ev.button !== undefined && ev.button !== 0 && ev.pointerType === "mouse") return;
    resize();
    ev.preventDefault();
    activePointerId = ev.pointerId ?? null;
    if (activePointerId !== null && typeof canvas.setPointerCapture === "function") {
      try {
        canvas.setPointerCapture(activePointerId);
      } catch {
        // ignore capture errors
      }
    }
    const ctx = getCtx();
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    configureCtx(ctx);

    const pt = getLocalPoint(ev);
    drawing = true;
    lastPt = pt;
    lastMid = pt;
    allPoints.push(pt);

    // Draw an initial crisp dot for taps / i-dots
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(0.8, lineWidth * 0.45), 0, Math.PI * 2);
    ctx.fill();

    if (!hasInk) {
      hasInk = true;
      if (typeof onChange === "function") onChange({ isEmpty: false });
    }
  };

  const onPointerMove = (ev) => {
    if (!drawing) return;
    if (activePointerId !== null && ev.pointerId !== undefined && ev.pointerId !== activePointerId) return;
    ev.preventDefault();
    const ctx = getCtx();
    if (!ctx || !lastPt || !lastMid) return;

    const pt = getLocalPoint(ev);
    const dx = pt.x - lastPt.x;
    const dy = pt.y - lastPt.y;
    if (dx * dx + dy * dy < 1.5) return;

    const mid = { x: (lastPt.x + pt.x) / 2, y: (lastPt.y + pt.y) / 2 };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    configureCtx(ctx);
    ctx.beginPath();
    ctx.moveTo(lastMid.x, lastMid.y);
    ctx.quadraticCurveTo(lastPt.x, lastPt.y, mid.x, mid.y);
    ctx.stroke();

    lastPt = pt;
    lastMid = mid;
    allPoints.push(pt);
  };

  const endStroke = (ev) => {
    if (!drawing) return;
    if (activePointerId !== null && ev?.pointerId !== undefined && ev.pointerId !== activePointerId) return;
    drawing = false;
    lastPt = null;
    lastMid = null;
    if (activePointerId !== null && typeof canvas.releasePointerCapture === "function") {
      try {
        canvas.releasePointerCapture(activePointerId);
      } catch {
        // ignore release errors
      }
    }
    activePointerId = null;
  };

  canvas.style.touchAction = "none";
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", endStroke);
  canvas.addEventListener("pointercancel", endStroke);
  canvas.addEventListener("pointerleave", endStroke);

  resize();

  const clear = () => {
    const ctx = getCtx();
    if (ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      configureCtx(ctx);
    }
    drawing = false;
    hasInk = false;
    lastPt = null;
    lastMid = null;
    allPoints.length = 0;
    if (typeof onChange === "function") onChange({ isEmpty: true });
  };

  const toTrimmedPngDataUrl = ({ maxWidth = 340, maxHeight = 110 } = {}) => {
    if (!hasInk || !allPoints.length) return "";
    const bounds = computeStrokeBounds(allPoints, {
      pad: Math.max(8, lineWidth * 3),
      maxWidth: cssW,
      maxHeight: cssH,
    });
    if (!bounds) return "";

    const srcX = Math.max(0, Math.floor(bounds.x * dpr));
    const srcY = Math.max(0, Math.floor(bounds.y * dpr));
    const srcW = Math.max(1, Math.min(canvas.width - srcX, Math.ceil(bounds.width * dpr)));
    const srcH = Math.max(1, Math.min(canvas.height - srcY, Math.ceil(bounds.height * dpr)));

    const scale = Math.min(1, maxWidth / srcW, maxHeight / srcH);
    const outW = Math.max(24, Math.round(srcW * scale));
    const outH = Math.max(12, Math.round(srcH * scale));

    const outCanvas = document.createElement("canvas");
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext("2d");
    if (!outCtx) return "";
    outCtx.clearRect(0, 0, outW, outH);
    outCtx.drawImage(canvas, srcX, srcY, srcW, srcH, 0, 0, outW, outH);

    const png = outCanvas.toDataURL("image/png");
    if (png.length <= 150000) return png;
    return outCanvas.toDataURL("image/webp", 0.85);
  };

  const destroy = () => {
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", endStroke);
    canvas.removeEventListener("pointercancel", endStroke);
    canvas.removeEventListener("pointerleave", endStroke);
  };

  return {
    clear,
    isEmpty: () => !hasInk,
    toTrimmedPngDataUrl,
    resize,
    destroy,
  };
}
