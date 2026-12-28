"use client";

import { useEffect, useRef, useState } from "react";

interface Props {
  label: string;
  value?: string | null;
  onChange: (dataUrl: string | null) => void;
  required?: boolean;
  hint?: string;
}

export default function SignaturePad({ label, value, onChange, required, hint }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastRef = useRef<{ x: number; y: number } | null>(null);
  const hasInkRef = useRef(false);
  const [hasInk, setHasInk] = useState(false);

  const clearCanvas = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    hasInkRef.current = false;
    setHasInk(false);
  };

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    c.width = 640;
    c.height = 200;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111827";
    if (!value) clearCanvas();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Si el valor se limpia desde el padre, limpiar el canvas.
  useEffect(() => {
    if (!value && hasInkRef.current) clearCanvas();
  }, [value]);

  function pos(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = canvasRef.current!;
    const rect = c.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * c.width, y: ((e.clientY - rect.top) / rect.height) * c.height };
  }

  function start(e: React.PointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    const c = canvasRef.current;
    if (!c) return;
    try { c.setPointerCapture(e.pointerId); } catch {}
    drawingRef.current = true;
    lastRef.current = pos(e);
    const ctx = c.getContext("2d");
    if (ctx) {
      ctx.beginPath();
      ctx.arc(lastRef.current.x, lastRef.current.y, 1.4, 0, Math.PI * 2);
      ctx.fillStyle = "#111827";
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
    if (!c || !ctx || !lastRef.current) return;
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(lastRef.current.x, lastRef.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    lastRef.current = p;
  }

  function end(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastRef.current = null;
    const c = canvasRef.current;
    if (c && hasInkRef.current) onChange(c.toDataURL("image/png"));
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
      <div className={`relative rounded-xl border-2 bg-white overflow-hidden ${hasInk || value ? "border-emerald-400" : required ? "border-blue-300" : "border-gray-300"}`}>
        <canvas
          ref={canvasRef}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onPointerLeave={(e) => { if (drawingRef.current) end(e); }}
          className="block w-full touch-none select-none cursor-crosshair"
          style={{ height: 150 }}
        />
        {!hasInk && !value && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-gray-400">
            Firme aquí con el dedo o el mouse
          </span>
        )}
        <span className="pointer-events-none absolute left-3 right-3 bottom-6 border-b border-dashed border-gray-200" />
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
