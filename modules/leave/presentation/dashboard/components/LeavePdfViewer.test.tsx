import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LeavePdfViewer } from "../../LeavePdfViewer";
import { LeaveEvidenceUploadField } from "./LeaveEvidenceUploadField";

const getDocument = vi.hoisted(() => vi.fn());
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
    version: "test", GlobalWorkerOptions: {}, getDocument,
}));

function evidence(): File {
    const file = new File(["%PDF-"], "proof.pdf", { type: "application/pdf" });
    Object.defineProperty(file, "arrayBuffer", { value: async () => new ArrayBuffer(5) });
    return file;
}

afterEach(() => vi.unstubAllGlobals());

it.each([
    ["PasswordException", "ไฟล์ PDF นี้มีรหัสผ่าน จึงเปิดในระบบไม่ได้"],
    ["InvalidPDFException", "ไฟล์ PDF เสียหายหรือไม่ถูกต้อง"],
    ["Error", "อุปกรณ์นี้เปิด PDF ไม่ได้ กรุณาเปิดคำขอนี้บนคอมพิวเตอร์"],
])("reports %s and destroys the task", async (name, message) => {
    vi.stubGlobal("ResizeObserver", class {});
    vi.stubGlobal("IntersectionObserver", class {});
    const destroy = vi.fn().mockResolvedValue(undefined);
    getDocument.mockImplementationOnce(() => ({ promise: Promise.reject({ name }), destroy }));
    const view = render(<LeavePdfViewer file={evidence()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    view.unmount();
    expect(destroy).toHaveBeenCalledOnce();
});

it("draws a page when the latest visibility entry is intersecting", async () => {
    const renderPage = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }));
    const getPage = vi.fn().mockResolvedValue({
        getViewport: () => ({ width: 300, height: 400 }),
        render: renderPage, cleanup: vi.fn(),
    });
    getDocument.mockReturnValueOnce({
        promise: Promise.resolve({ numPages: 1, getPage }),
        destroy: vi.fn().mockResolvedValue(undefined),
    });
    vi.stubGlobal("ResizeObserver", class {
        observe = vi.fn();
        disconnect = vi.fn();
    });
    vi.stubGlobal("IntersectionObserver", class {
        constructor(private readonly notify: (entries: { isIntersecting: boolean }[]) => void) {}
        observe(canvas: HTMLCanvasElement): void {
            Object.defineProperty(canvas, "clientWidth", { value: 300 });
            this.notify([{ isIntersecting: false }, { isIntersecting: true }]);
        }
        disconnect = vi.fn();
    });
    render(<LeavePdfViewer file={evidence()} />);
    await waitFor(() => expect(renderPage).toHaveBeenCalledOnce());
});

it("ignores PDF validation completed after submit", async () => {
    const addAttachments = vi.fn();
    const destroy = vi.fn().mockResolvedValue(undefined);
    const pending = Promise.withResolvers<void>();
    getDocument.mockImplementationOnce(() => ({ promise: pending.promise, destroy }));
    const props = { checking: false, setChecking: vi.fn(), attachments: [], addAttachments, removeAttachment: vi.fn(), attachmentError: null };
    const view = render(<LeaveEvidenceUploadField {...props} disabled={false} />);
    fireEvent.change(screen.getByLabelText("เลือกไฟล์ PDF ประกอบคำขอลา"), {
        target: { files: [evidence()] },
    });
    expect(props.setChecking).toHaveBeenCalledWith(true);
    view.rerender(<LeaveEvidenceUploadField {...props} checking disabled={false} />);
    expect(screen.getByRole("status")).toHaveTextContent("กำลังตรวจสอบไฟล์");
    await waitFor(() => expect(getDocument).toHaveReturnedWith({ promise: pending.promise, destroy }));
    view.rerender(<LeaveEvidenceUploadField {...props} disabled />);
    pending.resolve();
    await waitFor(() => expect(destroy).toHaveBeenCalledOnce());
    expect(addAttachments).not.toHaveBeenCalled();
});
