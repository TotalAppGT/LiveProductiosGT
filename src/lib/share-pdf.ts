// Compartir un PDF con el menú nativo del dispositivo (Web Share API).
// En el celular/PWA abre el menú de compartir del sistema y la persona elige
// a dónde enviarlo (WhatsApp, correo, archivos, etc.). No envía nada por sí solo.
export async function sharePdfNative(
  pdfUrl: string,
  filename: string,
  title: string,
  text: string
): Promise<"shared" | "opened" | "cancelled"> {
  try {
    const res = await fetch(pdfUrl);
    if (!res.ok) throw new Error("pdf");
    const blob = await res.blob();
    const file = new File([blob], filename, { type: "application/pdf" });
    if (typeof navigator !== "undefined" && (navigator as any).canShare && (navigator as any).canShare({ files: [file] })) {
      await (navigator as any).share({ files: [file], title, text });
      return "shared";
    }
  } catch (e: any) {
    if (e?.name === "AbortError") return "cancelled";
  }
  // Si el dispositivo no soporta compartir archivos, se abre el PDF para verlo/descargarlo.
  window.open(pdfUrl, "_blank", "noopener");
  return "opened";
}
