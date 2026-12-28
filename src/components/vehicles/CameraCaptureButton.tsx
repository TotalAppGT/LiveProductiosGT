"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, Loader2, RotateCcw, X, AlertTriangle } from "lucide-react";

interface Props {
  label: string;
  value?: string | null;
  onChange: (dataUrl: string | null) => void;
  required?: boolean;
  hint?: string;
  size?: "sm" | "md";
}

type Quality = { ok: boolean; reason?: string };

function validateFrame(video: HTMLVideoElement): Quality {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h || w < 480 || h < 360) return { ok: false, reason: "La imagen es muy pequeña. Acerca el teléfono y vuelve a tomar la foto." };
  const canvas = document.createElement("canvas");
  const sw = Math.min(320, w);
  const sh = Math.max(1, Math.round((h / w) * sw));
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { ok: true };
  ctx.drawImage(video, 0, 0, sw, sh);
  const { data } = ctx.getImageData(0, 0, sw, sh);
  const gray = new Float32Array(sw * sh);
  let sum = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    gray[p] = g;
    sum += g;
  }
  const mean = sum / (sw * sh);
  let variance = 0;
  for (let i = 0; i < gray.length; i++) variance += (gray[i] - mean) ** 2;
  const std = Math.sqrt(variance / gray.length);
  if (mean < 42) return { ok: false, reason: "La foto está muy oscura. Busca mejor luz y vuelve a tomarla." };
  if (mean > 238) return { ok: false, reason: "La foto está muy clara / quemada. Evita el reflejo directo y vuelve a tomarla." };
  // Nitidez: varianza del laplaciano (4 vecinos)
  let lapSum = 0;
  let lapSq = 0;
  let count = 0;
  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const idx = y * sw + x;
      const lap = 4 * gray[idx] - gray[idx - 1] - gray[idx + 1] - gray[idx - sw] - gray[idx + sw];
      lapSum += lap;
      lapSq += lap * lap;
      count++;
    }
  }
  const lapMean = count ? lapSum / count : 0;
  const lapVar = count ? lapSq / count - lapMean * lapMean : 0;
  if (lapVar < 18) return { ok: false, reason: "La foto se ve borrosa o movida. Sostén firme el teléfono y vuelve a tomarla." };
  if (std < 12) return { ok: false, reason: "La foto no tiene suficiente detalle. Acércate y vuelve a tomarla." };
  return { ok: true };
}

function compressFrame(video: HTMLVideoElement, maxSize = 1280, quality = 0.72): string {
  const w = video.videoWidth;
  const h = video.videoHeight;
  const scale = Math.min(1, maxSize / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  ctx?.drawImage(video, 0, 0, cw, ch);
  return canvas.toDataURL("image/jpeg", quality);
}

export default function CameraCaptureButton({ label, value, onChange, required, hint, size = "md" }: Props) {
  const [open, setOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [qualityMsg, setQualityMsg] = useState("");
  const [shot, setShot] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const startCamera = useCallback(async () => {
    setStarting(true);
    setError("");
    setQualityMsg("");
    setShot(null);
    stopCamera();
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Este dispositivo/navegador no permite abrir la cámara desde aquí.");
      }
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      streamRef.current = stream;
      // esperar al render del <video>
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (e: any) {
      const msg = String(e?.message || "");
      if (/permission|denied|notallowed/i.test(msg)) {
        setError("Permiso de cámara denegado. Habilita la cámara para esta app en el navegador e inténtalo de nuevo.");
      } else {
        setError("No se pudo abrir la cámara. Revisa que esté disponible y que la app tenga permiso de cámara.");
      }
      stopCamera();
    } finally {
      setStarting(false);
    }
  }, [stopCamera]);

  useEffect(() => {
    if (open) startCamera();
    else stopCamera();
    return () => { stopCamera(); };
  }, [open, startCamera, stopCamera]);

  function takePhoto() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      setQualityMsg("La cámara aún no está lista. Espera un segundo y vuelve a intentar.");
      return;
    }
    const q = validateFrame(video);
    if (!q.ok) {
      setQualityMsg(q.reason || "La foto no se ve bien. Vuelve a tomarla.");
      setShot(null);
      return;
    }
    setQualityMsg("");
    setShot(compressFrame(video));
  }

  function confirmPhoto() {
    if (!shot) return;
    onChange(shot);
    setOpen(false);
    stopCamera();
  }

  function removePhoto(e: React.MouseEvent) {
    e.stopPropagation();
    onChange(null);
  }

  const isSet = !!value;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`relative w-full overflow-hidden rounded-xl border-2 border-dashed text-center transition-colors ${
          isSet
            ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20"
            : required
              ? "border-blue-400 bg-blue-50/60 dark:bg-blue-900/10"
              : "border-gray-300 bg-gray-50 dark:border-gray-600 dark:bg-gray-800/40"
        } ${size === "sm" ? "p-2" : "p-3"}`}
      >
        {isSet ? (
          <>
            <img src={value!} alt={label} className={`w-full ${size === "sm" ? "h-20" : "h-28"} object-cover rounded-lg`} />
            <span className="mt-1 block text-[11px] font-semibold leading-tight text-emerald-700 dark:text-emerald-300">
              ✓ {label}
            </span>
            <span
              role="button"
              tabIndex={0}
              onClick={removePhoto}
              className="absolute top-1.5 right-1.5 rounded-full bg-white/95 p-1 shadow border text-gray-600 hover:text-red-600"
              aria-label={`Quitar foto ${label}`}
            >
              <X className="h-3.5 w-3.5" />
            </span>
          </>
        ) : (
          <>
            <Camera className={`mx-auto ${size === "sm" ? "h-5 w-5" : "h-6 w-6"} ${required ? "text-blue-600" : "text-gray-400"}`} />
            <span className={`mt-1 block text-xs font-semibold leading-tight ${required ? "text-blue-700 dark:text-blue-300" : "text-gray-600 dark:text-gray-300"}`}>
              {label}
            </span>
            {hint && <span className="mt-0.5 block text-[10px] text-gray-400">{hint}</span>}
            <span className="mt-1 inline-block rounded-full bg-white/80 dark:bg-gray-900/50 px-2 py-0.5 text-[10px] font-medium text-gray-500 dark:text-gray-400">
              📷 Tomar foto {required ? "(obligatoria)" : "(opcional)"}
            </span>
          </>
        )}
      </button>

      {open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-3" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-gray-900 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-gray-700">
              <div className="min-w-0">
                <p className="font-semibold text-gray-900 dark:text-white text-sm truncate">📷 {label}</p>
                <p className="text-[11px] text-gray-500">Solo cámara · no se permite subir de galería</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Cerrar cámara">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="relative bg-black aspect-[4/3] flex items-center justify-center overflow-hidden">
              {shot ? (
                <img src={shot} alt="Foto tomada" className="w-full h-full object-contain" />
              ) : (
                <>
                  <video ref={videoRef} playsInline muted autoPlay className="w-full h-full object-cover" />
                  {starting && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-white text-sm gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" /> Abriendo cámara…
                    </div>
                  )}
                </>
              )}
              {error && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-900/90 text-white p-5 text-center">
                  <AlertTriangle className="h-8 w-8 text-amber-400 mb-2" />
                  <p className="text-sm">{error}</p>
                </div>
              )}
            </div>

            {qualityMsg && (
              <div className="mx-3 mt-3 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-700 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                <span>{qualityMsg}</span>
              </div>
            )}

            <div className="p-3 flex flex-wrap gap-2 justify-center">
              {!shot ? (
                <>
                  <button
                    type="button"
                    onClick={takePhoto}
                    disabled={starting || !!error}
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-40 min-h-[48px]"
                  >
                    <Camera className="h-4 w-4" /> Tomar foto
                  </button>
                  <button
                    type="button"
                    onClick={startCamera}
                    disabled={starting}
                    className="inline-flex items-center gap-2 rounded-xl border border-gray-300 dark:border-gray-600 px-4 py-3 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 min-h-[48px]"
                  >
                    <RotateCcw className="h-4 w-4" /> Reintentar cámara
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => { setShot(null); setQualityMsg(""); }}
                    className="inline-flex items-center gap-2 rounded-xl border border-gray-300 dark:border-gray-600 px-4 py-3 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 min-h-[48px]"
                  >
                    <RotateCcw className="h-4 w-4" /> Volver a tomar
                  </button>
                  <button
                    type="button"
                    onClick={confirmPhoto}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-700 min-h-[48px]"
                  >
                    <Check className="h-4 w-4" /> Usar esta foto
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
