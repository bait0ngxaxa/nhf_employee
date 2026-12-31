vi.mock("@/modules/leave/presentation/useHolidayReference", () => ({
    useHolidaySession: () => 1,
    useHolidayReference: () => ({ supported: true, data: { revision: "fixture", events: [] }, publicDates: new Set<string>() }),
}));
import { chooseLeaveDate } from "@/__tests__/helpers/leave-calendar";
import { useState, type ReactElement } from "react";
import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeaveRequestForm } from "./LeaveRequestForm";
import type { LeaveQuota } from "./hooks/useLeaveProfile";
import { submitLeaveRequest } from "./api";

vi.mock("@/lib/client/api-client", () => ({ apiGet: vi.fn().mockResolvedValue({ success: false }) }));

vi.mock("./api", () => ({
    submitLeaveRequest: vi.fn(),
}));

vi.mock("sonner", () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
    },
}));

const getDocument = vi.hoisted(() => vi.fn());
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
    version: "test", GlobalWorkerOptions: {}, getDocument,
}));

async function pickPendingPdf() {
    const file = new File(["%PDF-"], "pending.pdf", { type: "application/pdf" });
    Object.defineProperty(file, "arrayBuffer", { value: async () => new ArrayBuffer(5) });
    const pending = Promise.withResolvers<void>();
    const destroy = vi.fn().mockResolvedValue(undefined);
    getDocument.mockReturnValueOnce({ promise: pending.promise, destroy });
    fireEvent.change(screen.getByLabelText("เลือกไฟล์ PDF ประกอบคำขอลา"), {
        target: { files: [file] },
    });
    await waitFor(() => expect(getDocument).toHaveBeenCalledOnce());
    return { file, pending, destroy };
}

function createQuota(totalDays: number, usedDays: number): LeaveQuota {
    return {
        id: "quota-1",
        year: 2031,
        employeeId: 1,
        leaveType: "SICK",
        totalDays,
        carryBalanceDays: 0,
        carryCreditDays: 0,
        effectiveTotalDays: totalDays,
        usedDays,
        remainingDays: totalDays - usedDays,
    };
}

describe("LeaveRequestForm", () => {
    const onCancel = vi.fn();
    const onSuccess = vi.fn();
    const createObjectURL = vi.fn(() => "blob:leave-evidence");
    const revokeObjectURL = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2031-01-06T12:00:00+07:00"));
        vi.mocked(submitLeaveRequest).mockResolvedValue(undefined);
        Object.defineProperty(URL, "createObjectURL", {
            configurable: true,
            value: createObjectURL,
        });
        Object.defineProperty(URL, "revokeObjectURL", {
            configurable: true,
            value: revokeObjectURL,
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        Reflect.deleteProperty(Element.prototype, "scrollIntoView");
        Reflect.deleteProperty(URL, "createObjectURL");
        Reflect.deleteProperty(URL, "revokeObjectURL");
    });

    it.each(["valid", "password"])("blocks review by click and Enter while checking a %s PDF", async (kind) => {
        render(<LeaveRequestForm open onCancel={onCancel} onSuccess={onSuccess} quotas={[createQuota(10, 0)]} />);
        chooseLeaveDate("2031-01-06");
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), {
            target: { value: "พักรักษาตัวตามคำแนะนำแพทย์" },
        });
        const { file, pending } = await pickPendingPdf();
        const button = screen.getByRole("button", { name: "กำลังตรวจสอบไฟล์…" });
        expect(button).toBeDisabled();
        fireEvent.click(button);
        const form = button.closest("form");
        if (!form) throw new Error("Missing form");
        await act(async () => {
            fireEvent.keyDown(screen.getByLabelText(/^เหตุผลการลา/), { key: "Enter" });
            fireEvent.submit(form);
        });
        expect(screen.queryByRole("group", { name: "ตรวจสอบคำขอลา" })).not.toBeInTheDocument();
        expect(submitLeaveRequest).not.toHaveBeenCalled();
        await act(async () => {
            if (kind === "password") pending.reject({ name: "PasswordException" });
            else pending.resolve();
        });
        const review = screen.getByRole("button", { name: "ตรวจสอบคำขอ" });
        expect(review).toBeEnabled();
        if (kind === "password") {
            expect(screen.getByText("ไฟล์ PDF นี้มีรหัสผ่าน จึงเปิดในระบบไม่ได้")).toBeVisible();
            expect(screen.queryByText(file.name)).not.toBeInTheDocument();
            return;
        }
        fireEvent.click(review);
        fireEvent.click(await screen.findByRole("button", { name: "ยืนยันส่งคำขอลา" }));
        await waitFor(() => expect(submitLeaveRequest).toHaveBeenCalledWith(
            expect.any(Object), [file], expect.any(String),
        ));
    });

    it("confirms discarding a pending PDF and reopens without a blocked footer", async () => {
        const props = { onCancel, onSuccess, quotas: [createQuota(10, 0)] };
        const view = render(<LeaveRequestForm {...props} open />);
        const { pending, destroy } = await pickPendingPdf();
        fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
        fireEvent.click(screen.getByRole("button", { name: "ทิ้งข้อมูล" }));
        await waitFor(() => expect(onCancel).toHaveBeenCalledOnce());
        view.rerender(<LeaveRequestForm {...props} open={false} />);
        await waitFor(() => expect(destroy).toHaveBeenCalledOnce());
        view.rerender(<LeaveRequestForm {...props} open />);
        await act(async () => pending.resolve());
        expect(screen.getByRole("button", { name: "ใส่เหตุผลการลา" })).toBeDisabled();
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), { target: { value: "พักรักษาตัว" } });
        expect(screen.getByRole("button", { name: "ตรวจสอบคำขอ" })).toBeEnabled();
        expect(screen.queryByText("pending.pdf")).not.toBeInTheDocument();
    });

    it("renders the leave request form as an accessible modal dialog", () => {
        render(
            <LeaveRequestForm
                open
                onCancel={onCancel}
                onSuccess={onSuccess}
                quotas={[createQuota(10, 0)]}
            />,
        );

        expect(screen.getByRole("dialog", { name: "ยื่นคำขอลา" })).toBeInTheDocument();
        expect(
            screen.getByText(
                "เลือกวันลาและระบุเหตุผล ระบบจะตรวจเงื่อนไขก่อนส่งคำขอ",
            ),
        ).toBeInTheDocument();
        expect(
            screen.getByRole("button", { name: "ปิดแบบฟอร์มยื่นคำขอลา" }),
        ).toBeInTheDocument();
    });

    it("calls cancel callback from the dialog footer", () => {
        render(
            <LeaveRequestForm
                open
                onCancel={onCancel}
                onSuccess={onSuccess}
                quotas={[createQuota(10, 0)]}
            />,
        );

        fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));

        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it("shows special reason requirements when the request exceeds quota", () => {
        render(
            <LeaveRequestForm
                open
                onCancel={onCancel}
                onSuccess={onSuccess}
                quotas={[createQuota(1, 1)]}
            />,
        );

        chooseLeaveDate("2031-01-06");

        expect(screen.getByLabelText(/^เหตุผลพิเศษ/)).toBeInTheDocument();
        expect(screen.getAllByText(/คำขอนี้เกินสิทธิ์ 1 วัน/).length).toBeGreaterThan(0);
    });

    it("uses clear backdated leave copy when the leave date is in the past", () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2031-01-10T12:00:00.000Z"));

        render(
            <LeaveRequestForm
                open
                onCancel={onCancel}
                onSuccess={onSuccess}
                quotas={[createQuota(10, 0)]}
            />,
        );

        chooseLeaveDate("2031-01-08");

        expect(
            screen.getByText(
                "ลาย้อนหลัง: ระบุเหตุผลในการลาย้อนหลัง เพื่อให้ผู้อนุมัติเห็นว่าทำไมจึงยื่นไม่ทัน",
            ),
        ).toBeInTheDocument();
        expect(screen.getByLabelText(/^เหตุผลในการลาย้อนหลัง/)).toBeInTheDocument();
        expect(
            screen.getByPlaceholderText("ระบุเหตุผลที่ทำให้ยื่นคำขอลาหลังวันที่ลา"),
        ).toBeInTheDocument();
    });

    it("shows the request summary only after the form passes review validation", async () => {
        render(
            <LeaveRequestForm
                open
                onCancel={onCancel}
                onSuccess={onSuccess}
                quotas={[createQuota(10, 0)]}
            />,
        );

        expect(screen.queryByRole("region", { name: "สรุปคำขอลา" })).not.toBeInTheDocument();
        expect(screen.getByText("ขั้นตอน 1 จาก 2 · กรอกข้อมูล")).toBeInTheDocument();

        const blocked = screen.getByRole("button", { name: "ใส่เหตุผลการลา" });
        expect(blocked).toBeDisabled();
        fireEvent.submit(blocked.closest("form") as HTMLFormElement);
        expect(await screen.findByText("กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร")).toBeInTheDocument();
        expect(screen.queryByRole("region", { name: "สรุปคำขอลา" })).not.toBeInTheDocument();

        chooseLeaveDate("2031-01-06");
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), {
            target: { value: "พักรักษาตัวตามคำแนะนำแพทย์" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ตรวจสอบคำขอ" }));

        const review = await screen.findByRole("group", { name: "ตรวจสอบคำขอลา" });
        expect(screen.getByText("ขั้นตอน 2 จาก 2 · ตรวจสอบก่อนส่ง")).toBeInTheDocument();
        expect(review).toHaveFocus();
        expect(screen.getByRole("region", { name: "สรุปคำขอลา" })).toHaveTextContent("วันลาสุทธิที่ใช้สิทธิ์1 วัน");
        expect(review).toHaveTextContent("พักรักษาตัวตามคำแนะนำแพทย์");
        expect(review).toHaveTextContent("เต็มวัน");
        expect(screen.getByLabelText(/^เหตุผลการลา/)).not.toBeVisible();
        expect(submitLeaveRequest).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "แก้ไข" }));

        expect(screen.queryByRole("group", { name: "ตรวจสอบคำขอลา" })).not.toBeInTheDocument();
        expect(screen.getByLabelText(/^เหตุผลการลา/)).toHaveValue("พักรักษาตัวตามคำแนะนำแพทย์");
        await waitFor(() => expect(screen.getByLabelText(/^เหตุผลการลา/)).toHaveFocus());
        expect(submitLeaveRequest).not.toHaveBeenCalled();
    });

    it("submits a leave request without attachments", async () => {
        render(
            <LeaveRequestForm
                open
                onCancel={onCancel}
                onSuccess={onSuccess}
                quotas={[createQuota(10, 0)]}
            />,
        );
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), {
            target: { value: "พักรักษาตัวตามคำแนะนำแพทย์" },
        });

        await reviewAndSubmit();

        await waitFor(() =>
            expect(submitLeaveRequest).toHaveBeenCalledWith(
                expect.objectContaining({
                    reason: "พักรักษาตัวตามคำแนะนำแพทย์",
                }),
                [],
                expect.any(String),
            ),
        );
    });

    it("submits selected evidence with the leave request", async () => {
        render(
            <LeaveRequestForm
                open
                onCancel={onCancel}
                onSuccess={onSuccess}
                quotas={[createQuota(10, 0)]}
            />,
        );
        const file = new File(["image"], "proof.jpg", {
            type: "image/jpeg",
        });
        fireEvent.change(
            screen.getByLabelText("เลือกไฟล์รูปภาพประกอบคำขอลา"),
            { target: { files: [file] } },
        );
        await screen.findByAltText("ตัวอย่างรูปภาพ proof.jpg");
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), {
            target: { value: "พักรักษาตัวตามคำแนะนำแพทย์" },
        });

        await reviewAndSubmit();

        await waitFor(() =>
            expect(submitLeaveRequest).toHaveBeenCalledWith(
                expect.any(Object),
                [file],
                expect.any(String),
            ),
        );
    });

    it("keeps selected evidence visible after submission fails", async () => {
        vi.mocked(submitLeaveRequest).mockRejectedValue(
            new Error("ระบบไม่พร้อมใช้งาน"),
        );
        render(
            <LeaveRequestForm
                open
                onCancel={onCancel}
                onSuccess={onSuccess}
                quotas={[createQuota(10, 0)]}
            />,
        );
        const file = new File(["image"], "proof.png", {
            type: "image/png",
        });
        fireEvent.change(
            screen.getByLabelText("เลือกไฟล์รูปภาพประกอบคำขอลา"),
            { target: { files: [file] } },
        );
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), {
            target: { value: "พักรักษาตัวตามคำแนะนำแพทย์" },
        });

        await reviewAndSubmit();

        await screen.findByText("ระบบไม่พร้อมใช้งาน");
        expect(
            screen.getByAltText("ตัวอย่างรูปภาพ proof.png"),
        ).toBeInTheDocument();
        expect(revokeObjectURL).not.toHaveBeenCalled();
    });

    it("clears evidence and revokes its preview after submission succeeds", async () => {
        render(
            <LeaveRequestForm
                open
                onCancel={onCancel}
                onSuccess={onSuccess}
                quotas={[createQuota(10, 0)]}
            />,
        );
        const file = new File(["image"], "proof.webp", {
            type: "image/webp",
        });
        fireEvent.change(
            screen.getByLabelText("เลือกไฟล์รูปภาพประกอบคำขอลา"),
            { target: { files: [file] } },
        );
        await screen.findByAltText("ตัวอย่างรูปภาพ proof.webp");
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), {
            target: { value: "พักรักษาตัวตามคำแนะนำแพทย์" },
        });

        await reviewAndSubmit();

        await waitFor(() =>
            expect(
                screen.queryByAltText("ตัวอย่างรูปภาพ proof.webp"),
            ).not.toBeInTheDocument(),
        );
        expect(revokeObjectURL).toHaveBeenCalledWith(
            "blob:leave-evidence",
        );
    });

    it("confirms before discarding evidence and revokes its preview after confirmation", async () => {
        render(
            <LeaveRequestForm
                open
                onCancel={onCancel}
                onSuccess={onSuccess}
                quotas={[createQuota(10, 0)]}
            />,
        );
        const file = new File(["image"], "proof.jpg", {
            type: "image/jpeg",
        });
        fireEvent.change(
            screen.getByLabelText("เลือกไฟล์รูปภาพประกอบคำขอลา"),
            { target: { files: [file] } },
        );
        await screen.findByAltText("ตัวอย่างรูปภาพ proof.jpg");

        fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));

        expect(
            screen.getByRole("alertdialog", {
                name: "ทิ้งข้อมูลที่กรอกไว้?",
            }),
        ).toBeInTheDocument();
        expect(
            screen.getByAltText("ตัวอย่างรูปภาพ proof.jpg"),
        ).toBeInTheDocument();
        expect(onCancel).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "แก้ไขต่อ" }));
        expect(
            screen.getByAltText("ตัวอย่างรูปภาพ proof.jpg"),
        ).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
        fireEvent.click(screen.getByRole("button", { name: "ทิ้งข้อมูล" }));

        await waitFor(() =>
            expect(
                screen.queryByAltText("ตัวอย่างรูปภาพ proof.jpg"),
            ).not.toBeInTheDocument(),
        );
        expect(revokeObjectURL).toHaveBeenCalledWith(
            "blob:leave-evidence",
        );
        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it("asks before discarding dirty fields after a backdrop interaction", async () => {
        render(
            <LeaveRequestForm
                open
                onCancel={onCancel}
                onSuccess={onSuccess}
                quotas={[createQuota(10, 0)]}
            />,
        );
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), {
            target: { value: "พักรักษาตัวตามคำแนะนำแพทย์" },
        });

        await waitForDismissLayer();
        fireBackdropClick();

        expect(
            screen.getByRole("alertdialog", {
                name: "ทิ้งข้อมูลที่กรอกไว้?",
            }),
        ).toBeInTheDocument();
        expect(onCancel).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "แก้ไขต่อ" }));
        expect(screen.getByLabelText(/^เหตุผลการลา/)).toHaveValue(
            "พักรักษาตัวตามคำแนะนำแพทย์",
        );
    });

    it("blocks Escape, backdrop, and close controls while submitting", async () => {
        vi.mocked(submitLeaveRequest).mockReturnValue(
            new Promise<never>(() => undefined),
        );
        render(
            <LeaveRequestForm
                open
                onCancel={onCancel}
                onSuccess={onSuccess}
                quotas={[createQuota(10, 0)]}
            />,
        );
        fireEvent.change(screen.getByLabelText(/^เหตุผลการลา/), {
            target: { value: "พักรักษาตัวตามคำแนะนำแพทย์" },
        });
        await reviewAndSubmit();

        await waitFor(() =>
            expect(submitLeaveRequest).toHaveBeenCalledTimes(1),
        );
        expect(
            screen.getByRole("button", { name: "ปิดแบบฟอร์มยื่นคำขอลา" }),
        ).toBeDisabled();

        fireEvent.keyDown(document, { key: "Escape" });
        fireBackdropClick();
        const backToEdit = screen.getByRole("button", { name: "แก้ไข" });
        expect(backToEdit).toBeDisabled();
        fireEvent.click(backToEdit);

        expect(onCancel).not.toHaveBeenCalled();
        expect(screen.getByRole("group", { name: "ตรวจสอบคำขอลา" })).toBeInTheDocument();
        expect(
            screen.getByRole("dialog", { name: "ยื่นคำขอลา" }),
        ).toBeInTheDocument();
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });

    it("returns focus to the button that opened the form", async () => {
        render(<LeaveRequestFormHarness />);
        const trigger = screen.getByRole("button", {
            name: "เปิดแบบฟอร์มยื่นคำขอลา",
        });

        fireEvent.click(trigger);
        fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));

        await waitFor(() => expect(trigger).toHaveFocus());
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
});

function LeaveRequestFormHarness(): ReactElement {
    const [open, setOpen] = useState(false);

    return (
        <>
            <button type="button" onClick={() => setOpen(true)}>
                เปิดแบบฟอร์มยื่นคำขอลา
            </button>
            <LeaveRequestForm
                open={open}
                onCancel={() => setOpen(false)}
                onSuccess={() => undefined}
                quotas={[createQuota(10, 0)]}
            />
        </>
    );
}

function fireBackdropClick(): void {
    const overlay = document.querySelector('[data-slot="dialog-overlay"]');
    if (!(overlay instanceof HTMLElement)) {
        throw new Error("Dialog overlay not found");
    }

    fireEvent.pointerDown(overlay, { button: 0, pointerType: "mouse" });
    fireEvent.click(overlay);
}

async function waitForDismissLayer(): Promise<void> {
    await act(async () => {
        await new Promise<void>((resolve) => {
            window.setTimeout(resolve, 0);
        });
    });
}

async function reviewAndSubmit(): Promise<void> {
    chooseLeaveDate("2031-01-06");
    fireEvent.click(screen.getByRole("button", { name: "ตรวจสอบคำขอ" }));
    fireEvent.click(await screen.findByRole("button", { name: "ยืนยันส่งคำขอลา" }));
}
