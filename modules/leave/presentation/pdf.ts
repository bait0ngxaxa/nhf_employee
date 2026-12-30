import type { PDFDocumentProxy } from "pdfjs-dist";

export const unsupportedPdf = "อุปกรณ์นี้เปิด PDF ไม่ได้ กรุณาเปิดคำขอนี้บนคอมพิวเตอร์";
export const damagedPdf = "ไฟล์ PDF เสียหายหรือไม่ถูกต้อง";
export const passwordPdf = "ไฟล์ PDF นี้มีรหัสผ่าน จึงเปิดในระบบไม่ได้";

export async function openPdf(blob: Blob, signal: AbortSignal): Promise<PDFDocumentProxy> {
    const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const base = new URL(`/pdfjs/${pdf.version}/`, location.origin).href;
    pdf.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
    const data = await blob.arrayBuffer();
    signal.throwIfAborted();
    const task = pdf.getDocument({
        data,
        wasmUrl: base + "wasm/",
        cMapUrl: base + "cmaps/",
        cMapPacked: true,
        standardFontDataUrl: base + "standard_fonts/",
        iccUrl: base + "iccs/",
        useWasm: false,
        enableXfa: false,
    });
    signal.addEventListener("abort", () => {
        void task.destroy().catch(() => undefined);
    }, { once: true });
    return task.promise;
}

export function pdfError(error: unknown): string {
    const name = error && typeof error === "object" && "name" in error ? error.name : null;
    if (name === "PasswordException") return passwordPdf;
    if (name === "InvalidPDFException" || name === "FormatError") return damagedPdf;
    return unsupportedPdf;
}

export async function checkPdf(file: File, signal: AbortSignal): Promise<string | null> {
    const controller = new AbortController();
    const stop = (): void => controller.abort();
    signal.addEventListener("abort", stop);
    const timer = setTimeout(stop, 10_000);
    try {
        await Promise.race([
            openPdf(file, controller.signal),
            new Promise<void>((resolve) => {
                controller.signal.addEventListener("abort", () => resolve(), { once: true });
            }),
        ]);
        return null;
    } catch (error) {
        const message = pdfError(error);
        return message === unsupportedPdf ? null : message;
    } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", stop);
        stop();
    }
}
