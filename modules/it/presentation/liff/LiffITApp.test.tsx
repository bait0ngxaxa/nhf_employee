import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import type * as LiffApi from "./api";

const mocks = vi.hoisted(() => ({
    fetchTickets: vi.fn(),
    fetchTicket: vi.fn(),
    createTicket: vi.fn(),
    fetchConversation: vi.fn(),
    fetchActivity: vi.fn(),
    postComment: vi.fn(),
    fetchAttachment: vi.fn(),
}));

vi.mock("./api", () => ({
    fetchLiffITTickets: mocks.fetchTickets,
    fetchLiffITTicket: mocks.fetchTicket,
    createLiffITTicket: mocks.createTicket,
    fetchLiffITTicketConversation: mocks.fetchConversation,
    fetchLiffITTicketActivity: mocks.fetchActivity,
    postLiffITTicketComment: mocks.postComment,
    fetchLiffITAttachment: mocks.fetchAttachment,
}));

import { APP_ROUTES } from "@/lib/ssot/routes";
import { LIFF_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { LiffApiError } from "@/modules/line/client";
import { LiffITApp } from "./LiffITApp";

const TICKET = {
    id: 42,
    type: "INCIDENT" as const,
    title: "เข้าใช้งานระบบไม่ได้",
    description: "พบหน้าจอแจ้งข้อผิดพลาด",
    status: "WAITING_REQUESTER" as const,
    createdAt: "2026-09-25T02:00:00.000Z",
    updatedAt: "2026-09-26T03:00:00.000Z",
    resolvedAt: null,
};
const TICKET_DETAIL = { ...TICKET, initialAttachments: [] };
const INITIAL_ATTACHMENT = {
    id: "a".repeat(32),
    originalName: "หลักฐานหน้าแจ้งปัญหา.png",
    contentType: "image/webp" as const,
    sizeBytes: 1024,
    width: 24,
    height: 16,
    position: 0,
};

const LIST = {
    tickets: [TICKET],
    pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
};

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, resolve, reject };
}

function digestSelectedFile(_algorithm: AlgorithmIdentifier, input: BufferSource): Promise<ArrayBuffer> {
    const bytes = input instanceof ArrayBuffer
        ? new Uint8Array(input)
        : new Uint8Array(input.buffer as ArrayBuffer, input.byteOffset, input.byteLength);
    const result = new Uint8Array(32);
    bytes.forEach((byte, index) => {
        const position = index % result.length;
        result[position] = ((result[position] ?? 0) + byte) % 256;
    });
    return Promise.resolve(result.buffer);
}

let objectUrlSequence = 0;
const createObjectUrl = vi.fn(() => `blob:liff-${++objectUrlSequence}`);
const revokeObjectUrl = vi.fn();
const originalCreateObjectUrl = URL.createObjectURL;
const originalRevokeObjectUrl = URL.revokeObjectURL;

async function openCreateForm(): Promise<void> {
    await screen.findByRole("heading", { name: "คำขอ IT ของฉัน" });
    fireEvent.click(screen.getByRole("button", { name: "แจ้งปัญหา / ขอความช่วยเหลือ" }));
    await screen.findByRole("heading", { name: "แจ้งปัญหา / ขอความช่วยเหลือ" });
}

function fillCreateForm(title = "ขอความช่วยเหลือเรื่องระบบ"): void {
    fireEvent.change(screen.getByRole("combobox", { name: "ประเภทคำขอ" }), {
        target: { value: "SERVICE_REQUEST" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "หัวข้อ" }), {
        target: { value: title },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "รายละเอียด" }), {
        target: { value: "โปรดช่วยตรวจสอบการใช้งาน" },
    });
}

// jsdom has neither scrollIntoView nor matchMedia; list pagination scrolls its section.
let scrollIntoView: Mock<(arg?: boolean | ScrollIntoViewOptions) => void>;

beforeEach(() => {
    scrollIntoView = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
        value: scrollIntoView,
        configurable: true,
    });
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
});

afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    vi.unstubAllGlobals();
});

describe("LiffITApp requester experience", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.fetchTickets.mockResolvedValue(LIST);
        mocks.fetchTicket.mockResolvedValue(TICKET_DETAIL);
        mocks.createTicket.mockResolvedValue(TICKET);
        mocks.fetchConversation.mockResolvedValue({ items: [], olderCursor: null, hasMore: false });
        mocks.fetchActivity.mockResolvedValue({ items: [], olderCursor: null, hasMore: false });
        mocks.postComment.mockResolvedValue(undefined);
        mocks.fetchAttachment.mockResolvedValue(new Blob(["image"], { type: "image/webp" }));
        objectUrlSequence = 0;
        createObjectUrl.mockClear();
        revokeObjectUrl.mockClear();
        Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectUrl, writable: true });
        Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectUrl, writable: true });
        vi.stubGlobal("crypto", {
            randomUUID: () => "liff-create-key",
            subtle: { digest: digestSelectedFile },
        } as unknown as Crypto);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        if (originalCreateObjectUrl) {
            Object.defineProperty(URL, "createObjectURL", { configurable: true, value: originalCreateObjectUrl });
        } else {
            Reflect.deleteProperty(URL, "createObjectURL");
        }
        if (originalRevokeObjectUrl) {
            Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: originalRevokeObjectUrl });
        } else {
            Reflect.deleteProperty(URL, "revokeObjectURL");
        }
    });

    it("shows a loading state and then only requester ticket fields", async () => {
        const response = deferred<typeof LIST>();
        mocks.fetchTickets.mockReturnValueOnce(response.promise);
        render(<LiffITApp />);

        expect(screen.getByRole("status", { name: "กำลังโหลดรายการคำขอ" })).toBeInTheDocument();
        await act(async () => response.resolve(LIST));

        expect(await screen.findByRole("heading", { name: TICKET.title })).toBeInTheDocument();
        expect(screen.getByText("ปัญหาที่พบ")).toBeInTheDocument();
        expect(screen.getByText("รอข้อมูลจากผู้แจ้ง")).toBeInTheDocument();
        expect(screen.getByText(/สร้างเมื่อ/)).toBeInTheDocument();
        expect(screen.getByText(/ปรับปรุงล่าสุด/)).toBeInTheDocument();
        expect(screen.queryByText(/ผู้รับผิดชอบ|หมวดหมู่ภายใน|วิเคราะห์/)).not.toBeInTheDocument();
        expect(mocks.fetchTickets).toHaveBeenCalledTimes(1);
    });

    it("shows the real detail API denial and keeps backend diagnostics out of the view", async () => {
        const api = await vi.importActual<typeof LiffApi>("./api");
        vi.stubGlobal("fetch", vi.fn(async () => Response.json(
            { error: "it.ticket.read OWN internal-host" },
            { status: 403 },
        )));
        mocks.fetchTicket.mockImplementationOnce(api.fetchLiffITTicket);

        render(<LiffITApp ticketId="42" />);

        expect(await screen.findByText(/บัญชีนี้เปิดรายละเอียดคำขอไม่ได้/)).toBeVisible();
        expect(screen.queryByText(/it\.ticket\.read|internal-host/)).not.toBeInTheDocument();
    });

    it("shows a useful error with retry and an empty state for a successful empty list", async () => {
        mocks.fetchTickets.mockRejectedValueOnce(new LiffApiError("ระบบ Ticket ขัดข้องชั่วคราว กรุณาลองอีกครั้ง", 503));
        const view = render(<LiffITApp />);

        expect(await screen.findByRole("alert")).toHaveTextContent("ระบบ Ticket ขัดข้องชั่วคราว");
        mocks.fetchTickets.mockResolvedValueOnce({
            tickets: [],
            pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
        });
        fireEvent.click(screen.getByRole("button", { name: "โหลดรายการอีกครั้ง" }));
        expect(await screen.findByText("ยังไม่มีคำขอ")).toBeInTheDocument();
        expect(view.container).toHaveTextContent("เมื่อส่งคำขอแล้ว รายการและสถานะจะแสดงที่นี่");
    });

    it("pages through the existing requester list pagination", async () => {
        const nextTicket = { ...TICKET, id: 43, title: "ขอใช้งานโปรแกรม" };
        mocks.fetchTickets
            .mockResolvedValueOnce({
                ...LIST,
                pagination: { page: 1, limit: 10, total: 11, totalPages: 2 },
            })
            .mockResolvedValueOnce({
                tickets: [nextTicket],
                pagination: { page: 2, limit: 10, total: 11, totalPages: 2 },
            });
        render(<LiffITApp />);
        await screen.findByRole("heading", { name: TICKET.title });
        fireEvent.click(screen.getByRole("button", { name: "ถัดไป" }));

        expect(await screen.findByRole("heading", { name: nextTicket.title })).toBeInTheDocument();
        expect(screen.getByText("หน้า 2 จาก 2")).toBeInTheDocument();
        expect(mocks.fetchTickets).toHaveBeenNthCalledWith(1, 1, expect.any(AbortSignal));
        expect(mocks.fetchTickets).toHaveBeenNthCalledWith(2, 2, expect.any(AbortSignal));
    });

    it("scrolls the ticket list section when paging with the next control", async () => {
        const nextTicket = { ...TICKET, id: 43, title: "ขอใช้งานโปรแกรม" };
        // Page-keyed implementations: beforeEach replaces them, so a failure here cannot leak queued values.
        mocks.fetchTickets.mockImplementation(async (page: number) => page === 2
            ? { tickets: [nextTicket], pagination: { page: 2, limit: 10, total: 11, totalPages: 2 } }
            : { ...LIST, pagination: { page: 1, limit: 10, total: 11, totalPages: 2 } });
        render(<LiffITApp />);
        await screen.findByRole("heading", { name: TICKET.title });
        const section = screen.getByRole("region", { name: "รายการคำขอ" });
        expect(section).toHaveClass(LIFF_SCROLL_ANCHOR_CLASS);

        fireEvent.click(screen.getByRole("button", { name: "ถัดไป" }));

        expect(await screen.findByRole("heading", { name: nextTicket.title })).toBeInTheDocument();
        expect(mocks.fetchTickets).toHaveBeenNthCalledWith(2, 2, expect.any(AbortSignal));
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(section);
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    });

    it("does not scroll when creating a ticket resets the list to page 1", async () => {
        const nextTicket = { ...TICKET, id: 43, title: "ขอใช้งานโปรแกรม" };
        mocks.fetchTickets.mockImplementation(async (page: number) => page === 2
            ? { tickets: [nextTicket], pagination: { page: 2, limit: 10, total: 11, totalPages: 2 } }
            : { ...LIST, pagination: { page: 1, limit: 10, total: 11, totalPages: 2 } });
        mocks.createTicket.mockResolvedValue({ ...TICKET, id: 74, title: "ขอความช่วยเหลือเรื่องระบบ" });
        render(<LiffITApp />);
        await screen.findByRole("heading", { name: TICKET.title });
        fireEvent.click(screen.getByRole("button", { name: "ถัดไป" }));
        await screen.findByRole("heading", { name: nextTicket.title });
        scrollIntoView.mockClear();

        await openCreateForm();
        fillCreateForm();
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" }));

        expect(await screen.findByRole("status")).toHaveTextContent("ส่งคำขอ #74 เรียบร้อยแล้ว");
        await waitFor(() => expect(mocks.fetchTickets).toHaveBeenLastCalledWith(1, expect.any(AbortSignal)));
        expect(await screen.findByText("หน้า 1 จาก 2")).toBeInTheDocument();
        expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it("associates the create form character counters with their fields", async () => {
        render(<LiffITApp />);
        await openCreateForm();

        expect(screen.getByRole("textbox", { name: "หัวข้อ" })).toHaveAttribute(
            "aria-describedby",
            "liff-it-ticket-title-count",
        );
        expect(screen.getByRole("textbox", { name: "รายละเอียด" })).toHaveAttribute(
            "aria-describedby",
            "liff-it-ticket-description-count",
        );
        expect(document.getElementById("liff-it-ticket-title-count")).toBeInTheDocument();
        expect(document.getElementById("liff-it-ticket-description-count")).toBeInTheDocument();
    });

    it("returns from a pristine create form without confirmation and reopens with defaults", async () => {
        render(<LiffITApp />);
        await openCreateForm();

        fireEvent.click(screen.getByRole("button", { name: "กลับรายการคำขอ" }));

        expect(await screen.findByRole("heading", { name: "คำขอ IT ของฉัน" })).toBeInTheDocument();
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
        await openCreateForm();
        expect(screen.getByRole("combobox", { name: "ประเภทคำขอ" })).toHaveValue("INCIDENT");
        expect(screen.getByRole("textbox", { name: "หัวข้อ" })).toHaveValue("");
        expect(screen.getByRole("textbox", { name: "รายละเอียด" })).toHaveValue("");
    });

    it.each(["type", "title", "description", "attachment"] as const)(
        "asks before discarding when the %s field contains unsaved data",
        async (field) => {
            render(<LiffITApp />);
            await openCreateForm();

            if (field === "type") {
                fireEvent.change(screen.getByRole("combobox", { name: "ประเภทคำขอ" }), {
                    target: { value: "SERVICE_REQUEST" },
                });
            } else if (field === "title") {
                fireEvent.change(screen.getByRole("textbox", { name: "หัวข้อ" }), {
                    target: { value: "หัวข้อร่าง" },
                });
            } else if (field === "description") {
                fireEvent.change(screen.getByRole("textbox", { name: "รายละเอียด" }), {
                    target: { value: "รายละเอียดร่าง" },
                });
            } else {
                fireEvent.change(screen.getByLabelText(/รูปภาพประกอบ/), {
                    target: { files: [new File(["image"], "หน้าจอ.png", { type: "image/png" })] },
                });
            }

            fireEvent.click(screen.getByRole("button", { name: "กลับรายการคำขอ" }));

            const confirmation = await screen.findByRole("alertdialog");
            expect(within(confirmation).getByText(/ข้อมูลที่กรอกและรูปภาพที่เลือกจะหายไป/)).toBeInTheDocument();
            expect(within(confirmation).getByRole("button", { name: "กลับไปแก้ไข" })).toBeInTheDocument();
            expect(within(confirmation).getByRole("button", { name: "ทิ้งข้อมูลและกลับรายการ" })).toBeInTheDocument();
        },
    );

    it("preserves the draft when editing resumes, then discards and releases its image preview", async () => {
        render(<LiffITApp />);
        await openCreateForm();
        fireEvent.change(screen.getByRole("combobox", { name: "ประเภทคำขอ" }), {
            target: { value: "SERVICE_REQUEST" },
        });
        fireEvent.change(screen.getByRole("textbox", { name: "หัวข้อ" }), {
            target: { value: "หัวข้อร่าง" },
        });
        fireEvent.change(screen.getByRole("textbox", { name: "รายละเอียด" }), {
            target: { value: "รายละเอียดร่าง" },
        });
        fireEvent.change(screen.getByLabelText(/รูปภาพประกอบ/), {
            target: { files: [new File(["image"], "หน้าจอ.png", { type: "image/png" })] },
        });

        fireEvent.click(screen.getByRole("button", { name: "กลับรายการคำขอ" }));
        const confirmation = await screen.findByRole("alertdialog");
        fireEvent.click(within(confirmation).getByRole("button", { name: "กลับไปแก้ไข" }));

        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
        expect(screen.getByRole("combobox", { name: "ประเภทคำขอ" })).toHaveValue("SERVICE_REQUEST");
        expect(screen.getByRole("textbox", { name: "หัวข้อ" })).toHaveValue("หัวข้อร่าง");
        expect(screen.getByRole("textbox", { name: "รายละเอียด" })).toHaveValue("รายละเอียดร่าง");
        expect(screen.getByRole("img", { name: "ตัวอย่างรูป หน้าจอ.png" })).toHaveAttribute(
            "src",
            "blob:liff-1",
        );

        revokeObjectUrl.mockImplementation(() => {
            expect(screen.queryByRole("img", { name: "ตัวอย่างรูป หน้าจอ.png" })).not.toBeInTheDocument();
        });
        fireEvent.click(screen.getByRole("button", { name: "กลับรายการคำขอ" }));
        fireEvent.click(screen.getByRole("button", { name: "ทิ้งข้อมูลและกลับรายการ" }));

        expect(await screen.findByRole("heading", { name: "คำขอ IT ของฉัน" })).toBeInTheDocument();
        await waitFor(() => expect(revokeObjectUrl).toHaveBeenCalledWith("blob:liff-1"));
        await openCreateForm();
        expect(screen.getByRole("combobox", { name: "ประเภทคำขอ" })).toHaveValue("INCIDENT");
        expect(screen.getByRole("textbox", { name: "หัวข้อ" })).toHaveValue("");
        expect(screen.getByRole("textbox", { name: "รายละเอียด" })).toHaveValue("");
        expect(screen.queryByRole("img", { name: "ตัวอย่างรูป หน้าจอ.png" })).not.toBeInTheDocument();
    });

    it("preserves a create idempotency key after a failed attempt and links to the new Ticket", async () => {
        let keyIndex = 0;
        vi.stubGlobal("crypto", { randomUUID: () => `create-key-${++keyIndex}` } as unknown as Crypto);
        mocks.createTicket
            .mockRejectedValueOnce(new LiffApiError("ระบบ Ticket ขัดข้องชั่วคราว กรุณาลองอีกครั้ง", 503))
            .mockResolvedValueOnce({ ...TICKET, id: 73, title: "ขอความช่วยเหลือเรื่องระบบ" });
        render(<LiffITApp />);
        await openCreateForm();
        fillCreateForm();

        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("ระบบ Ticket ขัดข้องชั่วคราว");
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอเดิมอีกครั้ง" }));

        expect(await screen.findByText("ส่งคำขอ #73 เรียบร้อยแล้ว")).toBeInTheDocument();
        expect(mocks.createTicket).toHaveBeenCalledTimes(2);
        expect(mocks.createTicket.mock.calls[0]?.[2]).toBe("create-key-1");
        expect(mocks.createTicket.mock.calls[1]?.[2]).toBe("create-key-1");
        expect(mocks.createTicket.mock.calls[0]?.[1]).toEqual([]);
        expect(mocks.createTicket.mock.calls[0]?.[0]).toEqual({
            type: "SERVICE_REQUEST",
            title: "ขอความช่วยเหลือเรื่องระบบ",
            description: "โปรดช่วยตรวจสอบการใช้งาน",
        });
        expect(screen.getByRole("link", { name: "เปิดรายละเอียดและการสนทนา" })).toHaveAttribute("href", "/liff/it/73");
        expect(screen.getByRole("heading", { name: "ขอความช่วยเหลือเรื่องระบบ" })).toBeInTheDocument();
    });

    it("creates a Ticket when crypto.randomUUID is unavailable", async () => {
        vi.stubGlobal("crypto", { randomUUID: undefined } as unknown as Crypto);
        render(<LiffITApp />);
        await openCreateForm();
        fillCreateForm();

        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" }));

        await waitFor(() => expect(mocks.createTicket).toHaveBeenCalledTimes(1));
        expect(mocks.createTicket.mock.calls[0]?.[2]).toMatch(/^idem_\d+_[a-z0-9]+$/);
    });

    it("creates a new idempotency attempt when the payload changes after a refusal", async () => {
        let keyIndex = 0;
        vi.stubGlobal("crypto", { randomUUID: () => `changed-key-${++keyIndex}` } as unknown as Crypto);
        mocks.createTicket
            .mockRejectedValueOnce(new LiffApiError("ข้อมูลไม่ถูกต้อง", 400))
            .mockRejectedValueOnce(new LiffApiError("ข้อมูลไม่ถูกต้อง", 400));
        render(<LiffITApp />);
        await openCreateForm();
        fillCreateForm("หัวข้อเดิม");
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" }));
        await screen.findByRole("alert");

        fireEvent.change(screen.getByRole("textbox", { name: "หัวข้อ" }), {
            target: { value: "หัวข้อใหม่" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" }));
        await waitFor(() => expect(mocks.createTicket).toHaveBeenCalledTimes(2));
        expect(mocks.createTicket.mock.calls[0]?.[2]).toBe("changed-key-1");
        expect(mocks.createTicket.mock.calls[1]?.[2]).toBe("changed-key-2");
    });

    it("previews creation evidence, reuses the key after a refusal, and changes it when the file changes", async () => {
        let keyIndex = 0;
        vi.stubGlobal("crypto", {
            randomUUID: () => `file-key-${++keyIndex}`,
            subtle: { digest: digestSelectedFile },
        } as unknown as Crypto);
        mocks.createTicket.mockRejectedValue(new LiffApiError("ลองส่งรายการเดิมอีกครั้ง", 400));
        render(<LiffITApp />);
        await openCreateForm();
        fillCreateForm();

        const firstFile = new File(["first content"], "หน้าจอ.png", { type: "image/png" });
        fireEvent.change(screen.getByLabelText(/รูปภาพประกอบ/), { target: { files: [firstFile] } });
        expect(screen.getByRole("img", { name: "ตัวอย่างรูป หน้าจอ.png" })).toHaveAttribute(
            "src",
            expect.stringContaining("blob:liff-"),
        );

        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" }));
        await screen.findByRole("alert");
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" }));
        await waitFor(() => expect(mocks.createTicket).toHaveBeenCalledTimes(2));

        expect(mocks.createTicket.mock.calls[0]?.[2]).toBe("file-key-1");
        expect(mocks.createTicket.mock.calls[1]?.[2]).toBe("file-key-1");
        expect(mocks.createTicket.mock.calls[0]?.[1]).toEqual([firstFile]);

        fireEvent.click(screen.getByRole("button", { name: "นำรูปออก" }));
        expect(revokeObjectUrl).toHaveBeenCalledWith("blob:liff-1");
        const changedFile = new File(["different content"], "หน้าจอ.png", { type: "image/png" });
        fireEvent.change(screen.getByLabelText(/รูปภาพประกอบ/), { target: { files: [changedFile] } });
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" }));
        await waitFor(() => expect(mocks.createTicket).toHaveBeenCalledTimes(3));

        expect(mocks.createTicket.mock.calls[2]?.[2]).toBe("file-key-2");
        expect(mocks.createTicket.mock.calls[2]?.[1]).toEqual([changedFile]);
    });

    it("prevents double submit and updates the visible list without a page reload", async () => {
        let keyIndex = 0;
        vi.stubGlobal("crypto", { randomUUID: () => `double-key-${++keyIndex}` } as unknown as Crypto);
        const pending = deferred<typeof TICKET>();
        mocks.createTicket.mockReturnValueOnce(pending.promise);
        render(<LiffITApp />);
        await openCreateForm();
        fillCreateForm();
        const form = screen.getByRole("button", { name: "ส่งคำขอ" }).closest("form");
        if (!(form instanceof HTMLFormElement)) throw new Error("Expected Ticket form");

        fireEvent.submit(form);
        fireEvent.submit(form);
        await waitFor(() => expect(mocks.createTicket).toHaveBeenCalledTimes(1));
        expect(screen.getByRole("button", { name: "กลับรายการคำขอ" })).toBeDisabled();
        fireEvent.click(screen.getByRole("button", { name: "กลับรายการคำขอ" }));
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "แจ้งปัญหา / ขอความช่วยเหลือ" })).toBeInTheDocument();
        await act(async () => pending.resolve({ ...TICKET, id: 91, title: "ขอความช่วยเหลือเรื่องระบบ" }));
        expect(await screen.findByRole("heading", { name: "ขอความช่วยเหลือเรื่องระบบ" })).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "เปิดรายละเอียดและการสนทนา" })).toHaveAttribute("href", "/liff/it/91");
        expect(mocks.fetchTickets).toHaveBeenCalledTimes(1);
    });

    describe("while the result of a new Ticket is unknown", () => {
        const RETRY = "ส่งคำขอเดิมอีกครั้ง";
        const NOTICE = 'ยังไม่รู้ว่าคำขอนี้ส่งสำเร็จหรือไม่ กรุณากด "ส่งคำขอเดิมอีกครั้ง" เพื่อยืนยันผล ระบบจะไม่สร้างคำขอซ้ำ';
        const QUESTION = "ยังไม่รู้ผลการส่งคำขอ";
        const FILE = new File(["image"], "หลักฐาน.png", { type: "image/png" });
        const INPUT = { type: "SERVICE_REQUEST", title: "ขอความช่วยเหลือเรื่องระบบ", description: "โปรดช่วยตรวจสอบการใช้งาน" };
        const failure = (status: number | undefined, recovered = false): LiffApiError =>
            new LiffApiError(`ล้มเหลว ${status}`, status, undefined, recovered ? { recovered: true, replayed: false } : undefined);
        const press = async (name: string): Promise<void> => {
            await act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
        };
        const fields = (): HTMLElement[] => [
            screen.getByRole("combobox", { name: "ประเภทคำขอ" }),
            screen.getByRole("textbox", { name: "หัวข้อ" }),
            screen.getByRole("textbox", { name: "รายละเอียด" }),
            screen.getByLabelText(/รูปภาพประกอบ/),
        ];
        async function send(answer: LiffApiError): Promise<void> {
            mocks.createTicket.mockRejectedValueOnce(answer);
            render(<LiffITApp />);
            await openCreateForm();
            fillCreateForm();
            fireEvent.change(screen.getByLabelText(/รูปภาพประกอบ/), { target: { files: [FILE] } });
            await press("ส่งคำขอ");
            await screen.findByRole("alert");
        }

        beforeEach(() => {
            mocks.createTicket.mockReset();
            mocks.createTicket.mockResolvedValue(TICKET);
            let key = 0;
            vi.stubGlobal("crypto", { randomUUID: () => `key-${++key}`, subtle: { digest: vi.fn(digestSelectedFile) } } as unknown as Crypto);
        });

        it.each([undefined, 500, 503, 409])("locks the form after %s and sends the same attempt again", async (status) => {
            await send(failure(status));
            expect(screen.getByText(NOTICE)).toBeInTheDocument();
            for (const field of fields()) expect(field).toBeDisabled();
            expect(screen.getByRole("button", { name: "นำรูปออก" })).toBeDisabled();
            vi.mocked(crypto.subtle.digest).mockRejectedValue(new Error("unreadable"));
            await press(RETRY);
            expect(mocks.createTicket.mock.calls).toEqual([[INPUT, [FILE], "key-1"], [INPUT, [FILE], "key-1"]]);
            expect(screen.getByRole("status")).toHaveTextContent("ส่งคำขอ #42 เรียบร้อยแล้ว");
            await openCreateForm();
            for (const field of fields()) expect(field).toBeEnabled();
            expect(screen.getByRole("textbox", { name: "หัวข้อ" })).toHaveValue("");
        });

        it.each([["401", failure(401)], ["401 after LINE connected again", failure(401, true)], ["403", failure(403)], ["429", failure(429)]])(
            "stays locked when a retry gets %s",
            async (_name, answer) => {
                await send(failure(undefined));
                mocks.createTicket.mockRejectedValueOnce(answer);
                await press(RETRY);
                expect(screen.getByText(NOTICE)).toBeInTheDocument();
                for (const field of fields()) expect(field).toBeDisabled();
                await press(RETRY);
                expect(new Set(mocks.createTicket.mock.calls.map((call) => call[2]))).toEqual(new Set(["key-1"]));
                expect(mocks.createTicket).toHaveBeenCalledTimes(3);
            },
        );

        it.each([["400", failure(400)], ["401", failure(401)], ["401 after LINE connected again", failure(401, true)], ["403", failure(403)], ["429", failure(429)]])(
            "unlocks after %s on a first attempt",
            async (_name, answer) => {
                await send(answer);
                expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
                for (const field of fields()) expect(field).toBeEnabled();
                expect(screen.getByRole("button", { name: "ส่งคำขอ" })).toBeEnabled();
            },
        );

        it("asks only the new question and keeps the locked form", async () => {
            await send(failure(undefined));
            await press("กลับรายการคำขอ");
            const question = screen.getByRole("alertdialog", { name: QUESTION });
            expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
            expect(question).toHaveTextContent("คำขออาจถูกส่งแล้ว กรุณาดูในรายการคำขอก่อนแจ้งเรื่องเดิมอีกครั้ง");
            await press("กลับไปยืนยันผล");
            expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
            expect(screen.getByText(NOTICE)).toBeInTheDocument();
            expect(screen.getByRole("textbox", { name: "หัวข้อ" })).toHaveValue(INPUT.title);
            await press(RETRY);
            expect(mocks.createTicket.mock.calls[1]).toEqual(mocks.createTicket.mock.calls[0]);
        });

        it("forgets the attempt and loads page 1 after leaving from another page", async () => {
            mocks.fetchTickets.mockImplementation(async (page: number) => ({
                ...LIST, pagination: { page, limit: 10, total: 11, totalPages: 2 },
            }));
            mocks.createTicket.mockRejectedValueOnce(failure(undefined));
            render(<LiffITApp />);
            await screen.findByRole("heading", { name: TICKET.title });
            fireEvent.click(screen.getByRole("button", { name: "ถัดไป" }));
            await screen.findByText("หน้า 2 จาก 2");
            await openCreateForm();
            fillCreateForm();
            await press("ส่งคำขอ");
            await press("กลับรายการคำขอ");
            await press("ออกจากแบบฟอร์ม");
            expect(mocks.fetchTickets).toHaveBeenLastCalledWith(1, expect.any(AbortSignal));
            expect(screen.getByText("หน้า 1 จาก 2")).toBeInTheDocument();
            await waitFor(() => expect(screen.getByRole("heading", { name: "รายการคำขอ" })).toHaveFocus());

            await openCreateForm();
            expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
            expect(screen.getByRole("textbox", { name: "หัวข้อ" })).toHaveValue("");
            fillCreateForm();
            await press("ส่งคำขอ");
            expect(mocks.createTicket.mock.calls.map((call) => call[2])).toEqual(["key-1", "key-2"]);
        });
    });

    it("does not process Ticket creation state or revoke previews again after unmount", async () => {
        const pending = deferred<typeof TICKET>();
        mocks.createTicket.mockReturnValueOnce(pending.promise);
        const view = render(<LiffITApp />);
        await openCreateForm();
        fillCreateForm();
        fireEvent.change(screen.getByLabelText(/รูปภาพประกอบ/), {
            target: { files: [new File(["image"], "หลักฐาน.png", { type: "image/png" })] },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" }));
        await waitFor(() => expect(mocks.createTicket).toHaveBeenCalledTimes(1));

        view.unmount();
        expect(revokeObjectUrl).toHaveBeenCalledWith("blob:liff-1");
        await act(async () => pending.resolve({ ...TICKET, id: 92 }));

        expect(revokeObjectUrl).toHaveBeenCalledTimes(1);
        expect(mocks.createTicket).toHaveBeenCalledTimes(1);
    });

    it("loads requester detail and conversation, and shows that a reply resumed WAITING_REQUESTER", async () => {
        mocks.fetchTicket
            .mockResolvedValueOnce(TICKET_DETAIL)
            .mockResolvedValueOnce({ ...TICKET_DETAIL, status: "IN_PROGRESS" });
        mocks.fetchActivity.mockResolvedValue({
            items: [{
                type: "STATUS_CHANGED",
                id: 8,
                occurredAt: "2026-09-25T03:00:00.000Z",
                actorDisplayName: "เจ้าหน้าที่ภายใน",
                fromStatus: "OPEN",
                toStatus: "IN_PROGRESS",
                actorSide: "OPERATOR",
            }],
            olderCursor: null,
            hasMore: false,
        });
        mocks.fetchConversation.mockResolvedValue({
            items: [{
                id: "operator-note",
                createdAt: "2026-09-25T04:00:00.000Z",
                authorDisplayName: "เจ้าหน้าที่",
                authorSide: "OPERATOR",
                body: "ขอรายละเอียดเพิ่มเติม",
                attachments: [],
            }],
            olderCursor: null,
            hasMore: false,
        });
        mocks.postComment.mockResolvedValue({
            comment: {
                id: "requester-note",
                createdAt: "2026-09-26T04:00:00.000Z",
                authorDisplayName: "พนักงาน",
                authorSide: "REQUESTER",
                body: "ยังพบปัญหา",
                attachments: [],
            },
            replayed: false,
        });
        let keyIndex = 0;
        vi.stubGlobal("crypto", { randomUUID: () => `comment-key-${++keyIndex}`, subtle: { digest: vi.fn() } } as unknown as Crypto);
        render(<LiffITApp ticketId="42" />);

        expect(await screen.findByRole("heading", { name: TICKET.title })).toBeInTheDocument();
        expect(screen.getByText("พบหน้าจอแจ้งข้อผิดพลาด")).toBeInTheDocument();
        expect(screen.getByText("สร้างเมื่อ")).toBeInTheDocument();
        expect(screen.getByText("ปรับปรุงล่าสุด")).toBeInTheDocument();
        expect(screen.queryByText("ดำเนินการเสร็จสิ้น")).not.toBeInTheDocument();
        expect(await screen.findByText("ขอรายละเอียดเพิ่มเติม")).toBeInTheDocument();
        expect(screen.getByText("เจ้าหน้าที่ IT")).toBeInTheDocument();
        expect(screen.getByText("ขอรายละเอียดเพิ่มเติม")).toBeInTheDocument();
        const conversation = screen.getByRole("list", { name: "ข้อความในการสนทนา" });
        expect(within(conversation).queryByText("เริ่มดำเนินการ")).not.toBeInTheDocument();
        const activityDisclosure = screen.getByText("ประวัติการดำเนินการ");
        expect(activityDisclosure.closest("details")).not.toHaveAttribute("open");
        fireEvent.click(activityDisclosure);
        const activity = await screen.findByRole("list", {
            name: "ประวัติการดำเนินการ #42",
        });
        expect(within(activity).getByText("เริ่มดำเนินการ")).toBeInTheDocument();
        expect(screen.getByText("เมื่อคุณส่งข้อความ คำขอจะกลับไปเป็น “กำลังดำเนินการ”")).toBeInTheDocument();

        fireEvent.change(screen.getByRole("textbox", { name: "ตอบกลับ" }), {
            target: { value: "ยังพบปัญหา" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        expect(await screen.findByText("ส่งข้อความแล้ว คำขอกลับไปเป็น “กำลังดำเนินการ”")).toBeInTheDocument();
        expect(await screen.findByText("กำลังดำเนินการ")).toBeInTheDocument();
        expect(screen.queryByText("รอข้อมูลจากผู้แจ้ง")).not.toBeInTheDocument();
        expect(screen.queryByText(/เมื่อคุณส่งข้อความ คำขอจะกลับไปเป็น/)).not.toBeInTheDocument();
        expect(mocks.fetchTicket).toHaveBeenCalledTimes(2);
        expect(mocks.fetchActivity).toHaveBeenCalledTimes(2);
        expect(mocks.fetchConversation).toHaveBeenCalledTimes(2);
    });

    it("keeps the reply confirmation while the Ticket refreshes and after the refresh fails", async () => {
        const refresh = deferred<typeof TICKET_DETAIL>();
        mocks.fetchTicket.mockResolvedValueOnce(TICKET_DETAIL).mockReturnValueOnce(refresh.promise);
        mocks.postComment.mockResolvedValue({
            comment: {
                id: "requester-note",
                createdAt: "2026-09-26T04:00:00.000Z",
                authorDisplayName: "พนักงาน",
                authorSide: "REQUESTER",
                body: "ยังพบปัญหา",
                attachments: [],
            },
            replayed: false,
        });
        render(<LiffITApp ticketId="42" />);
        fireEvent.change(await screen.findByRole("textbox", { name: "ตอบกลับ" }), {
            target: { value: "ยังพบปัญหา" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));

        const confirmation = await screen.findByText("ส่งข้อความแล้ว คำขอกลับไปเป็น “กำลังดำเนินการ”");
        expect(screen.getByText("กำลังโหลดสถานะคำขอล่าสุด…")).toBeInTheDocument();
        expect(screen.queryByRole("textbox", { name: "ตอบกลับ" })).not.toBeInTheDocument();
        await act(async () => refresh.reject(new LiffApiError("ระบบ Ticket ขัดข้องชั่วคราว", 503)));

        expect(await screen.findByText("ระบบ Ticket ขัดข้องชั่วคราว")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: TICKET.title })).toBeInTheDocument();
        expect(confirmation).toBeInTheDocument();
        expect(screen.queryByRole("textbox", { name: "ตอบกลับ" })).not.toBeInTheDocument();
    });

    it("shows initial creation images through the authenticated Blob loader", async () => {
        mocks.fetchTicket.mockResolvedValue({ ...TICKET_DETAIL, initialAttachments: [INITIAL_ATTACHMENT] });
        const view = render(<LiffITApp ticketId="42" />);

        expect(await screen.findByRole("img", {
            name: `รูปภาพประกอบ: ${INITIAL_ATTACHMENT.originalName}`,
        })).toHaveAttribute("src", expect.stringContaining("blob:liff-"));
        expect(mocks.fetchAttachment).toHaveBeenCalledWith(INITIAL_ATTACHMENT.id, expect.any(AbortSignal));

        view.unmount();
        expect(revokeObjectUrl).toHaveBeenCalled();
    });

    it("shows the resolved timestamp and keeps a resolved conversation read-only", async () => {
        mocks.fetchTicket.mockResolvedValue({
            ...TICKET,
            status: "RESOLVED",
            resolvedAt: "2026-09-26T04:00:00.000Z",
            initialAttachments: [],
        });
        render(<LiffITApp ticketId="42" />);

        expect(await screen.findByText("ดำเนินการเสร็จสิ้น")).toBeInTheDocument();
        expect(screen.getByText("แก้ไขแล้ว")).toBeInTheDocument();
        expect(screen.queryByRole("textbox", { name: "ตอบกลับ" })).not.toBeInTheDocument();
    });

    it("returns a directly opened Ticket to the stable IT list without firing a mutation", async () => {
        render(<LiffITApp ticketId="42" />);
        expect(await screen.findByRole("heading", { name: TICKET.title })).toBeInTheDocument();

        const backToList = screen.getByRole("link", { name: "กลับรายการคำขอ" });
        expect(backToList).toHaveAttribute("href", APP_ROUTES.line.it);
        backToList.addEventListener("click", (event) => event.preventDefault(), { once: true });
        fireEvent.click(backToList);

        expect(mocks.createTicket).not.toHaveBeenCalled();
        expect(mocks.postComment).not.toHaveBeenCalled();
    });

    it.each([401, 403, 404, 409] as const)(
        "does not keep stale Ticket details visible after a %s status refresh response",
        async (status) => {
            mocks.fetchTicket
                .mockResolvedValueOnce(TICKET_DETAIL)
                .mockRejectedValueOnce(new LiffApiError(`ตรวจสอบสถานะไม่ได้ (${status})`, status));
            mocks.postComment.mockRejectedValueOnce(new LiffApiError("Ticket มีการเปลี่ยนแปลง", 409));
            render(<LiffITApp ticketId="42" />);

            expect(await screen.findByRole("heading", { name: TICKET.title })).toBeInTheDocument();
            fireEvent.change(await screen.findByRole("textbox", { name: "ตอบกลับ" }), {
                target: { value: "ขออัปเดต" },
            });
            fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
            fireEvent.click(await screen.findByRole("button", { name: "โหลดสถานะคำขอล่าสุด" }));

            expect(await screen.findByText(`ตรวจสอบสถานะไม่ได้ (${status})`)).toBeInTheDocument();
            expect(screen.queryByRole("heading", { name: TICKET.title })).not.toBeInTheDocument();
            expect(screen.queryByRole("textbox", { name: "ตอบกลับ" })).not.toBeInTheDocument();
            expect(mocks.postComment).toHaveBeenCalledTimes(1);
        },
    );

    it.each([401, 403, 404, 409] as const)(
        "keeps the retry of an unknown message when the refresh gets %s, without the stale Ticket",
        async (status) => {
            mocks.fetchTicket
                .mockResolvedValueOnce(TICKET_DETAIL)
                .mockRejectedValueOnce(new LiffApiError(`ตรวจสอบสถานะไม่ได้ (${status})`, status));
            mocks.postComment.mockRejectedValueOnce(new LiffApiError("Ticket มีการเปลี่ยนแปลง", 409))
                .mockResolvedValueOnce({
                    comment: {
                        id: "requester-note", createdAt: "2026-09-26T04:00:00.000Z", authorDisplayName: "พนักงาน",
                        authorSide: "REQUESTER", body: "ขออัปเดต", attachments: [],
                    },
                    replayed: true,
                });
            render(<LiffITApp ticketId="42" />);
            fireEvent.change(await screen.findByRole("textbox", { name: "ตอบกลับ" }), { target: { value: "ขออัปเดต" } });
            fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
            fireEvent.click(await screen.findByRole("button", { name: "โหลดสถานะคำขอล่าสุด" }));

            expect(await screen.findByText(`ตรวจสอบสถานะไม่ได้ (${status})`)).toBeInTheDocument();
            expect(screen.queryByRole("heading", { name: TICKET.title })).not.toBeInTheDocument();
            expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
            expect(screen.getByText(/ยังไม่รู้ว่าข้อความนี้ส่งสำเร็จหรือไม่/)).toBeInTheDocument();
            fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความเดิมอีกครั้ง" }));

            expect(await screen.findByText("ข้อความนี้ส่งเรียบร้อยแล้ว")).toBeInTheDocument();
            expect(await screen.findByRole("heading", { name: TICKET.title })).toBeInTheDocument();
            expect(mocks.postComment.mock.calls[1]).toEqual(mocks.postComment.mock.calls[0]);
        },
    );

    it("retains Ticket and conversation content after a transient refresh failure and applies the next confirmed status", async () => {
        const refresh = deferred<typeof TICKET_DETAIL>();
        const existingComment = {
            id: "requester-history",
            createdAt: "2026-09-25T04:00:00.000Z",
            authorDisplayName: "พนักงาน",
            authorSide: "REQUESTER" as const,
            body: "ข้อความเดิมในบทสนทนา",
            attachments: [],
        };
        mocks.fetchTicket
            .mockResolvedValueOnce(TICKET_DETAIL)
            .mockReturnValueOnce(refresh.promise)
            .mockResolvedValueOnce({ ...TICKET_DETAIL, status: "CLOSED", resolvedAt: null });
        mocks.fetchConversation.mockResolvedValue({
            items: [existingComment],
            olderCursor: null,
            hasMore: false,
        });
        mocks.postComment.mockRejectedValueOnce(new LiffApiError("Ticket มีการเปลี่ยนแปลง", 409));
        render(<LiffITApp ticketId="42" />);

        expect(await screen.findByRole("heading", { name: TICKET.title })).toBeInTheDocument();
        expect(await screen.findByText(existingComment.body)).toBeInTheDocument();
        fireEvent.change(await screen.findByRole("textbox", { name: "ตอบกลับ" }), {
            target: { value: "ขออัปเดต" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        fireEvent.click(await screen.findByRole("button", { name: "โหลดสถานะคำขอล่าสุด" }));

        expect(screen.getByText("กำลังโหลดสถานะคำขอล่าสุด…")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: TICKET.title })).toBeInTheDocument();
        expect(screen.getByText(existingComment.body)).toBeInTheDocument();
        await act(async () => refresh.reject(new LiffApiError("ระบบ Ticket ขัดข้องชั่วคราว", 503)));

        expect(await screen.findByText("ระบบ Ticket ขัดข้องชั่วคราว")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: TICKET.title })).toBeInTheDocument();
        expect(screen.getByText(existingComment.body)).toBeInTheDocument();
        expect(screen.getByText(/ยังยืนยันสถานะล่าสุดไม่ได้/)).toBeInTheDocument();
        expect(screen.queryByRole("textbox", { name: "ตอบกลับ" })).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "ลองโหลดคำขออีกครั้ง" }));

        expect(await screen.findByText("ปิดงานแล้ว")).toBeInTheDocument();
        expect(screen.getByText(existingComment.body)).toBeInTheDocument();
        expect(screen.queryByRole("textbox", { name: "ตอบกลับ" })).not.toBeInTheDocument();
        expect(mocks.postComment).toHaveBeenCalledTimes(1);
    });

    it("protects the visible detail from a stale response for a different Ticket", async () => {
        const first = deferred<typeof TICKET_DETAIL>();
        const second = deferred<typeof TICKET_DETAIL>();
        mocks.fetchTicket.mockImplementation((id: number) => id === 1 ? first.promise : second.promise);
        const view = render(<LiffITApp ticketId="1" />);
        view.rerender(<LiffITApp ticketId="2" />);

        await act(async () => second.resolve({ ...TICKET_DETAIL, id: 2, title: "รายการล่าสุด" }));
        expect(await screen.findByRole("heading", { name: "รายการล่าสุด" })).toBeInTheDocument();
        await act(async () => first.resolve({ ...TICKET_DETAIL, id: 1, title: "รายการเก่า" }));
        expect(screen.getByRole("heading", { name: "รายการล่าสุด" })).toBeInTheDocument();
        expect(screen.queryByRole("heading", { name: "รายการเก่า" })).not.toBeInTheDocument();
    });
});
