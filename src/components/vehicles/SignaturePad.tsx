"use client";

import { useEffect, useRef, useState } from "react";

interface Props {
  label: string;
  value?: string | null;
  onChange: (dataUrl: string | null) => void;
  required?: boolean;
  hint?: string;
}

const LOGICAL_W = 640;
const LOGICAL_H = 200;
const PADDING = 12;

export default function SignaturePad({ label, value, onChange, required, hint }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastRef = useRef<{ x: number; y: number } | null>(null);
  const lastMidRef = useRef<{ x: number; y: number } | null>(null);
  const hasInkRef = useRef(false);
  const dprRef = useRef(1);
  const [hasInk, setHasInk] = useState(false);

  function setupContext(c: HTMLCanvasElement) {
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    const dpr = dprRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.8;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0f172a";
    ctx.fillStyle = "#0f172a";
    return ctx;
  }

  const clearCanvas = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.restore();
    setupContext(c);
    hasInkRef.current = false;
    setHasInk(false);
    lastRef.current = null;
    lastMidRef.current = null;
  };

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    dprRef.current = dpr;
    c.width = Math.round(LOGICAL_W * dpr);
    c.height = Math.round(LOGICAL_H * dpr);
    setupContext(c);
    if (!value) clearCanvas();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Si el valor se limpia desde el padre, limpiar el canvas.
  useEffect(() => {
    if (!value && hasInkRef.current) clearCanvas();
  }, [value]);

  function posFromClient(clientX: number, clientY: number) {
    const c = canvasRef.current!;
    const rect = c.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * LOGICAL_W;
    const y = ((clientY - rect.top) / rect.height) * LOGICAL_H;
    return { x: Math.max(0, Math.min(LOGICAL_W, x)), y: Math.max(0, Math.min(LOGICAL_H, y)) };
  }

  function start(e: React.PointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    const c = canvasRef.current;
    if (!c) return;
    try { c.setPointerCapture(e.pointerId); } catch {}
    const ctx = setupContext(c);
    drawingRef.current = true;
    const p = posFromClient(e.clientX, e.clientY);
    lastRef.current = p;
    lastMidRef.current = p;
    if (ctx) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.55, 0, Math.PI * 2);
      ctx.fill();
    }
    hasInkRef.current = true;
    setHasInk(true);
  }

  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    e.preventDefault();
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx || !lastRef.current || !lastMidRef.current) return;
    // Usar eventos coalescidos cuando el navegador los soporta para trazos más suaves.
    const native = e.nativeEvent as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] };
    const events = native.getCoalescedEvents ? native.getCoalescedEvents() : [native];
    for (const ev of events.length ? events : [native]) {
      const p = posFromClient(ev.clientX, ev.clientY);
      const last = lastRef.current;
      if (Math.hypot(p.x - last.x, p.y - last.y) < 0.35) continue;
      const mid = { x: (last.x + p.x) / 2, y: (last.y + p.y) / 2 };
      ctx.beginPath();
      ctx.moveTo(lastMidRef.current.x, lastMidRef.current.y);
      ctx.quadraticCurveTo(last.x, last.y, mid.x, mid.y);
      ctx.stroke();
      lastMidRef.current = mid;
      lastRef.current = p;
    }
  }

  function end(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const c = canvasRef.current;
    if (c) {
      const ctx = c.getContext("2d");
      if (ctx && lastRef.current && lastMidRef.current) {
        ctx.beginPath();
        ctx.moveTo(lastMidRef.current.x, lastMidRef.current.y);
        ctx.lineTo(lastRef.current.x, lastRef.current.y);
        ctx.stroke();
      }
      try { c.releasePointerCapture(e.pointerId); } catch {}
    }
    lastRef.current = null;
    lastMidRef.current = null;
    if (hasInkRef.current) {
      const data = exportTrimmedSignature();
      if (data) onChange(data);
    }
  }

  // Exporta solo el área dibujada (con margen) para que la firma se vea grande y nítida en el PDF.
  function exportTrimmedSignature(): string | null {
    const c = canvasRef.current;
    if (!c) return null;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    const w = c.width;
    const h = c.height;
    const data = ctx.getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 8) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) return null;
    const pad = Math.round(PADDING * dprRef.current);
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const ex = Math.min(w, maxX + pad + 1);
    const ey = Math.min(h, maxY + pad + 1);
    const out = document.createElement("canvas");
    out.width = ex - sx;
    out.height = ey - sy;
    const octx = out.getContext("2d");
    if (!octx) return null;
    octx.drawImage(c, sx, sy, ex - sx, ey - sy, 0, 0, ex - sx, ey - sy);
    return out.toDataURL("image/png");
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1">
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
          ✍️ {label} {required && <span className="text-red-500">*</span>}
        </label>
        <button
          type="button"
          onClick={() => { clearCanvas(); onChange(null); }}
          className="text-xs font-medium text-gray-500 hover:text-red-600 rounded-lg px-2 py-1 hover:bg-gray-100 dark:hover:bg-gray-800"
        >
          Limpiar firma
        </button>
      </div>
      <div
        className={`relative rounded-xl border-2 bg-white overflow-hidden ${hasInk || value ? "border-emerald-400" : required ? "border-blue-300" : "border-gray-300"}`}
        style={{ backgroundImage: "radial-gradient(#e5e7eb 1px, transparent 1px)", backgroundSize: "14px 14px" }}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onPointerLeave={(e) => { if (drawingRef.current) end(e); }}
          className="block w-full touch-none select-none cursor-crosshair"
          style={{ height: "auto", touchAction: "none" }}
        />
        {!hasInk && !value && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-gray-400">
            Firme aquí con el dedo o el mouse
          </span>
        )}
        <span className="pointer-events-none absolute left-8 right-8 bottom-7 border-b border-dashed border-gray-300" />
      </div>
      {(hint || required) && (
        <p className="text-[11px] text-gray-400 mt-1">
          {hint || "Firma obligatoria: traza tu firma con el dedo o el mouse."}
          {(hasInk || value) ? " ✓ Firma capturada" : ""}
        </p>
      )}
    </div>
  );
}
