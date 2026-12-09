// Real-Time Collaborative Virtual Classroom Whiteboard & Audio Meter Utilities
// - Normalized [0..1] coordinate system so strokes scale cleanly across desktop, tablet, and phone screens
// - Idempotent stroke store (deduplicated by strokeId) for safe WebRTC DataChannel + Realtime Broadcast delivery
// - Zero external paid dependencies

export const WHITEBOARD_COLORS = [
  { id: "chalk", label: "White", hex: "#f8fafc" },
  { id: "sky", label: "Sky Blue", hex: "#38bdf8" },
  { id: "emerald", label: "Emerald", hex: "#34d399" },
  { id: "amber", label: "Amber", hex: "#fbbf24" },
  { id: "rose", label: "Coral", hex: "#fb7185" },
  { id: "violet", label: "Violet", hex: "#a78bfa" },
];

export const WHITEBOARD_SIZES = [
  { id: "sm", label: "Fine", width: 2.5 },
  { id: "md", label: "Medium", width: 5 },
  { id: "lg", label: "Marker", width: 10 },
];

/**
 * Pure, testable idempotent whiteboard state store.
 * Guards against duplicate stroke delivery during reconnects or dual-transport sync.
 */
export function createWhiteboardState() {
  const strokes = [];
  const seenIds = new Set();

  function addStroke(stroke) {
    if (!stroke || !stroke.id || !Array.isArray(stroke.points) || stroke.points.length < 1) {
      return false;
    }
    if (seenIds.has(stroke.id)) return false;
    seenIds.add(stroke.id);
    strokes.push(stroke);
    return true;
  }

  function removeStroke(strokeId) {
    if (!strokeId || !seenIds.has(strokeId)) return false;
    seenIds.delete(strokeId);
    const idx = strokes.findIndex((s) => s.id === strokeId);
    if (idx !== -1) strokes.splice(idx, 1);
    return true;
  }

  function mergeSnapshot(incomingStrokes) {
    if (!Array.isArray(incomingStrokes)) return 0;
    let added = 0;
    for (const s of incomingStrokes) {
      if (addStroke(s)) added += 1;
    }
    return added;
  }

  function clear() {
    strokes.length = 0;
    seenIds.clear();
  }

  function getStrokes() {
    return strokes.slice();
  }

  function getLastStrokeByAuthor(peerId) {
    for (let i = strokes.length - 1; i >= 0; i--) {
      if (strokes[i].authorPeerId === peerId) return strokes[i];
    }
    return null;
  }

  return {
    addStroke,
    removeStroke,
    mergeSnapshot,
    clear,
    getStrokes,
    getLastStrokeByAuthor,
    size: () => strokes.length,
  };
}

/**
 * Mounts an interactive HTML5 canvas whiteboard with normalized coordinates,
 * pointer events (mouse/touch/stylus), and live sync callbacks.
 */
export function mountClassroomWhiteboard({
  canvas,
  peerId,
  authorName = "Participant",
  isHost = false,
  onStrokeComplete,
  onUndoStroke,
  onClearBoard,
}) {
  const state = createWhiteboardState();
  const ctx = canvas.getContext("2d");

  let tool = "pen"; // 'pen' | 'highlighter' | 'eraser'
  let color = WHITEBOARD_COLORS[0].hex;
  let strokeWidth = WHITEBOARD_SIZES[1].width;
  let lockedForGuests = false;
  let isDrawing = false;
  let activeStroke = null;
  let resizeObserver = null;

  function canDraw() {
    return isHost || !lockedForGuests;
  }

  function drawSingleStroke(stroke, width, height) {
    if (!ctx || !stroke || !stroke.points?.length) return;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (stroke.tool === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = "rgba(0,0,0,1)";
      ctx.lineWidth = Math.max(12, (stroke.width || 5) * 3);
    } else if (stroke.tool === "highlighter") {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 0.32;
      ctx.strokeStyle = stroke.color || "#fbbf24";
      ctx.lineWidth = Math.max(12, (stroke.width || 5) * 2.6);
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.strokeStyle = stroke.color || "#f8fafc";
      ctx.lineWidth = stroke.width || 4;
    }

    const pts = stroke.points;
    ctx.beginPath();
    const x0 = pts[0][0] * width;
    const y0 = pts[0][1] * height;
    ctx.moveTo(x0, y0);
    if (pts.length === 1) {
      ctx.lineTo(x0 + 0.01, y0 + 0.01);
    } else {
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i][0] * width, pts[i][1] * height);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  function redraw() {
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    for (const s of state.getStrokes()) {
      drawSingleStroke(s, w, h);
    }
    if (activeStroke) {
      drawSingleStroke(activeStroke, w, h);
    }
  }

  function getNormPoint(e) {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / w));
    const ny = Math.min(1, Math.max(0, (e.clientY - rect.top) / h));
    return [Number(nx.toFixed(4)), Number(ny.toFixed(4))];
  }

  function onPointerDown(e) {
    if (!canDraw()) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    isDrawing = true;
    const pt = getNormPoint(e);
    activeStroke = {
      id: `${peerId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      authorPeerId: peerId,
      authorName,
      tool,
      color,
      width: strokeWidth,
      points: [pt],
    };
    redraw();
  }

  function onPointerMove(e) {
    if (!isDrawing || !activeStroke) return;
    e.preventDefault();
    const pt = getNormPoint(e);
    const last = activeStroke.points[activeStroke.points.length - 1];
    // Thin very dense points to keep real-time payloads compact
    if (last && Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 0.003) return;
    activeStroke.points.push(pt);
    if (activeStroke.points.length > 600) {
      finishActiveStroke();
      return;
    }
    redraw();
  }

  function finishActiveStroke() {
    if (!isDrawing || !activeStroke) return;
    const completed = activeStroke;
    activeStroke = null;
    isDrawing = false;
    if (state.addStroke(completed)) {
      redraw();
      onStrokeComplete?.(completed);
    }
  }

  function onPointerUp(e) {
    if (!isDrawing) return;
    canvas.releasePointerCapture?.(e.pointerId);
    finishActiveStroke();
  }

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);

  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => redraw());
    resizeObserver.observe(canvas);
  }
  window.addEventListener("resize", redraw);
  redraw();

  function exportPng(filename = "schoolflow-whiteboard.png") {
    const out = document.createElement("canvas");
    out.width = Math.max(1280, canvas.width || 1280);
    out.height = Math.max(720, canvas.height || 720);
    const octx = out.getContext("2d");
    octx.fillStyle = "#0f172a";
    octx.fillRect(0, 0, out.width, out.height);
    octx.drawImage(canvas, 0, 0, out.width, out.height);
    const url = out.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  return {
    setTool(nextTool) {
      tool = nextTool;
    },
    setColor(nextColor) {
      color = nextColor;
      if (tool === "eraser") tool = "pen";
    },
    setWidth(nextWidth) {
      strokeWidth = Number(nextWidth) || 5;
    },
    setLocked(locked) {
      lockedForGuests = Boolean(locked);
      canvas.classList.toggle("is-locked", !canDraw());
    },
    isLocked: () => lockedForGuests,
    canDraw,
    applyRemoteStroke(stroke) {
      if (state.addStroke(stroke)) redraw();
    },
    applyRemoteUndo(strokeId) {
      if (state.removeStroke(strokeId)) redraw();
    },
    applyRemoteClear() {
      state.clear();
      activeStroke = null;
      redraw();
    },
    applySnapshot(strokes) {
      if (state.mergeSnapshot(strokes) > 0) redraw();
    },
    getSnapshot() {
      return state.getStrokes();
    },
    undoMine() {
      if (!canDraw()) return false;
      const mine = state.getLastStrokeByAuthor(peerId);
      if (!mine) return false;
      state.removeStroke(mine.id);
      redraw();
      onUndoStroke?.(mine.id);
      return true;
    },
    clearAll() {
      if (!isHost && lockedForGuests) return false;
      state.clear();
      activeStroke = null;
      redraw();
      onClearBoard?.();
      return true;
    },
    redraw,
    exportPng,
    destroy() {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("resize", redraw);
      resizeObserver?.disconnect();
    },
  };
}

/**
 * Lightweight Web Audio API volume monitor for real-time mic check & active-speaker detection.
 */
export function createAudioLevelMonitor(stream, { onLevel, intervalMs = 140 } = {}) {
  if (
    !stream ||
    !stream.getAudioTracks?.().length ||
    typeof window === "undefined" ||
    !(window.AudioContext || window.webkitAudioContext)
  ) {
    return { stop() {} };
  }

  let audioCtx = null;
  let timer = null;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new Ctx();
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.7;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    timer = window.setInterval(() => {
      if (!audioCtx || audioCtx.state === "closed") return;
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      const avg = sum / data.length;
      const norm = Math.min(1, avg / 70);
      onLevel?.(norm);
    }, intervalMs);
  } catch {
    return { stop() {} };
  }

  return {
    stop() {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
      if (audioCtx && audioCtx.state !== "closed") {
        audioCtx.close().catch(() => {});
      }
      audioCtx = null;
    },
  };
}
