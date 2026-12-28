// Compartir un PDF por WhatsApp desde el navegador/PWA.
// 1) Si el dispositivo soporta Web Share con archivos (móvil/PWA), comparte el PDF directo
//    (el usuario elige WhatsApp y el grupo o contacto).
// 2) Si no, abre wa.me con el resumen + enlace del PDF.
export async function sharePdfWhatsApp(pdfUrl: string, filename: string, title: string, text: string): Promise<boolean> {
  try {
    const res = await fetch(pdfUrl);
    if (!res.ok) throw new Error("pdf");
    const blob = await res.blob();
    const file = new File([blob], filename, { type: "application/pdf" });
    if (typeof navigator !== "undefined" && (navigator as any).canShare && (navigator as any).canShare({ files: [file] })) {
      await (navigator as any).share({ files: [file], title, text });
      return true;
    }
  } catch (e: any) {
    if (e?.name === "AbortError") return true;
  }
  const absolute = pdfUrl.startsWith("http") ? pdfUrl : `${window.location.origin}${pdfUrl}`;
  window.open(`https://wa.me/?text=${encodeURIComponent(`${title}\n${text}\n${absolute}`)}`, "_blank");
  return true;
}
