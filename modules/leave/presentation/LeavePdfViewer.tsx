"use client";

import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { damagedPdf, openPdf, pdfError, unsupportedPdf } from "./pdf";

function PdfPage({ pdf, number }: { pdf: PDFDocumentProxy; number: number }): React.JSX.Element {
    const ref = useRef<HTMLCanvasElement>(null);
    const [error, setError] = useState("");
    const label = `หน้า ${number} จาก ${pdf.numPages}`;

    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        let visible = false;
        let generation = 0;
        let task: RenderTask | undefined;
        let width = 0;

        function release(): void {
            generation++;
            task?.cancel();
            task = undefined;
            if (canvas) canvas.width = canvas.height = 0;
        }

        const draw = async (): Promise<void> => {
            if (!visible || !canvas.clientWidth || width === canvas.clientWidth) return;
            release();
            width = canvas.clientWidth;
            const current = generation;
            try {
                const page = await pdf.getPage(number);
                if (current !== generation) return;
                const original = page.getViewport({ scale: 1 });
                canvas.style.aspectRatio = String(original.width / original.height);
                const scale = Math.min(
                    width * Math.min(window.devicePixelRatio || 1, 2) / original.width,
                    4096 / Math.max(original.width, original.height),
                    Math.sqrt(4_000_000 / (original.width * original.height)),
                );
                const viewport = page.getViewport({ scale });
                canvas.width = Math.ceil(viewport.width);
                canvas.height = Math.ceil(viewport.height);
                task = page.render({ canvas, viewport, annotationMode: 0 });
                await task.promise;
                page.cleanup();
            } catch {
                if (current === generation) setError(damagedPdf);
            }
        };
        const observer = new IntersectionObserver((entries) => {
            visible = Boolean(entries.at(-1)?.isIntersecting);
            if (visible) void draw();
            else {
                width = 0;
                release();
            }
        }, { rootMargin: "200px" });
        const resize = new ResizeObserver(() => void draw());
        observer.observe(canvas);
        resize.observe(canvas);
        return () => {
            visible = false;
            observer.disconnect();
            resize.disconnect();
            release();
        };
    }, [number, pdf]);

    return (
        <figure>
            <figcaption className="py-2 text-center text-sm">{label}</figcaption>
            {error && <p role="alert">{error}</p>}
            <canvas ref={ref} aria-label={label} role="img" className="block aspect-[210/297] w-full bg-white" />
        </figure>
    );
}

export function LeavePdfViewer({ file }: { file: Blob }): React.JSX.Element {
    const [pdf, setPdf] = useState<PDFDocumentProxy>();
    const [error, setError] = useState("");
    const [zoom, setZoom] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        void openPdf(file, controller.signal).then((document) => {
            if (!controller.signal.aborted) setPdf(document);
        }).catch((reason: unknown) => {
            if (!controller.signal.aborted) setError(pdfError(reason));
        });
        return () => controller.abort();
    }, [file]);

    const message = error || (typeof IntersectionObserver === "undefined" ||
        typeof ResizeObserver === "undefined" ? unsupportedPdf : "");
    if (message) return <p role="alert" className="bg-background p-4 text-foreground">{message}</p>;
    if (!pdf) return <p role="status" className="bg-background p-4 text-foreground">กำลังเปิด PDF…</p>;
    return (
        <div className="w-full min-w-0 bg-muted text-foreground">
            <div className="flex items-center justify-center gap-3 p-1">
                <Button type="button" variant="outline" className="min-h-11 min-w-11" disabled={!zoom} onClick={() => setZoom(false)}>ย่อ</Button>
                {zoom ? "200%" : "100%"}
                <Button type="button" variant="outline" className="min-h-11 min-w-11" disabled={zoom} onClick={() => setZoom(true)}>ขยาย</Button>
            </div>
            <div className="h-[55dvh] overflow-auto overscroll-contain">
                <div className={zoom ? "w-[200%]" : "w-full"}>
                    {Array.from({ length: pdf.numPages }, (_, i) => (
                        <PdfPage key={i} pdf={pdf} number={i + 1} />
                    ))}
                </div>
            </div>
        </div>
    );
}
