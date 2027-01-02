import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { allowDashboardNavigation } from "@/lib/ui/dashboard-navigation-guard";
import { ITTicketDetail, ITTicketSelfService } from "@/modules/it/client";
import type { ITPresentationCapabilities, ITRequesterTicket } from "@/modules/it/client";

const capabilities: ITPresentationCapabilities = {
    canReadOwnTickets: true,
    canReadAllTickets: false,
    canCreateOwnTickets: true,
    canCommentOwnTickets: true,
    canCommentAllTickets: false,
    canManageTickets: false,
    canReadAnalytics: false,
};

const ticket: ITRequesterTicket = {
    id: 19,
    type: "INCIDENT",
    title: "เข้าใช้งานระบบไม่ได้",
    description: "หน้าเข้าสู่ระบบแสดงข้อผิดพลาด",
    status: "IN_PROGRESS",
    createdAt: "2026-09-01T01:00:00.000Z",
    updatedAt: "2026-09-02T02:00:00.000Z",
    resolvedAt: null,
};
const ticketDetail = { ...ticket, initialAttachments: [] };

const fetchMock = vi.fn<typeof fetch>();
const randomUUID = vi.fn(() => "it-ticket-key-001");
let objectUrlSequence = 0;
const createObjectUrl = vi.fn(() => `blob:dashboard-${++objectUrlSequence}`);
const revokeObjectUrl = vi.fn();
const originalCreateObjectUrl = URL.createObjectURL;
const originalRevokeObjectUrl = URL.revokeObjectURL;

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

function apiResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

function emptyListResponse(): Response {
    return apiResponse({
        success: true,
        tickets: [],
        pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    });
}

function createdTicketResponse(): Response {
    return apiResponse({ success: true, ticket, replayed: false }, 201);
}

function activityResponse(items: readonly unknown[] = [], options: {
    readonly olderCursor?: string | null;
    readonly hasMore?: boolean;
} = {}): Response {
    return apiResponse({
        success: true,
        items,
        olderCursor: options.olderCursor ?? null,
        hasMore: options.hasMore ?? false,
    });
}

function conversationResponse(): Response {
    return apiResponse({ success: true, items: [], olderCursor: null, hasMore: false });
}

const configureFetch = fetchMock.mockImplementation.bind(fetchMock);

function mockApiImplementation(
    implementation: Parameters<typeof fetchMock.mockImplementation>[0],
): void {
    configureFetch(async (input, init) => {
        if (String(input).includes("/conversation")) return conversationResponse();
        return implementation(input, init);
    });
}

function postedCommentResponse(replayed = false, body = "ขออัปเดตผลตรวจสอบค่ะ"): Response {
    return apiResponse({
        success: true,
        replayed,
        comment: {
            type: "COMMENT",
            id: "cm-new-comment",
            createdAt: "2026-09-03T01:00:00.000Z",
            authorDisplayName: "ผู้แจ้งตัวอย่าง",
            authorSide: "REQUESTER",
            body,
            attachments: [],
        },
    }, replayed ? 200 : 201);
}

async function openCreateDialog(): Promise<void> {
    await screen.findByText("ยังไม่มีคำขอ");
    fireEvent.click(screen.getByRole("button", { name: "แจ้งปัญหา / ขอความช่วยเหลือ" }));
    fireEvent.change(screen.getByLabelText("หัวข้อ"), {
        target: { value: "  ขอความช่วยเหลือระบบงาน  " },
    });
    fireEvent.change(screen.getByLabelText("รายละเอียด"), {
        target: { value: "  ระบบแจ้งข้อผิดพลาดเมื่อเข้าสู่ระบบ  " },
    });
}

beforeEach(() => {
    fetchMock.mockReset();
    randomUUID.mockReset();
    randomUUID.mockReturnValue("it-ticket-key-001");
    objectUrlSequence = 0;
    createObjectUrl.mockClear();
    revokeObjectUrl.mockClear();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID, subtle: { digest: digestSelectedFile } } as unknown as Crypto);
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectUrl, writable: true });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectUrl, writable: true });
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

describe("IT Ticket self-service presentation", () => {
    it("shows a submission denial while keeping raw diagnostics out of the form", async () => {
        fetchMock.mockResolvedValueOnce(emptyListResponse())
            .mockResolvedValueOnce(apiResponse({ error: "SQL connection failed: internal-host:3306" }, 403));

        render(<ITTicketSelfService capabilities={capabilities} />);
        await openCreateDialog();
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" }));

        expect(await screen.findByText(/บัญชีนี้ส่งคำขอแจ้งปัญหา IT ไม่ได้/)).toBeVisible();
        expect(screen.queryByText(/internal-host/)).not.toBeInTheDocument();
        expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    });

    it("keeps actionable business validation in the submit form", async () => {
        fetchMock.mockResolvedValueOnce(emptyListResponse())
            .mockResolvedValueOnce(apiResponse({
                error: "กรุณาเลือกหมวดหมู่ที่เปิดใช้งานก่อนส่งคำขอ",
            }, 400));

        render(<ITTicketSelfService capabilities={capabilities} />);
        await openCreateDialog();
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" }));

        expect(await screen.findByText("กรุณาเลือกหมวดหมู่ที่เปิดใช้งานก่อนส่งคำขอ")).toBeVisible();
        expect(screen.getByRole("textbox", { name: "หัวข้อ" })).toHaveValue("  ขอความช่วยเหลือระบบงาน  ");
    });

    it("shows a skeleton while the bounded requester list is loading", async () => {
        mockApiImplementation(() => new Promise<Response>(() => undefined));

        render(<ITTicketSelfService capabilities={capabilities} />);

        expect(await screen.findByRole("status", { name: "กำลังโหลดคำขอ" }))
            .toBeInTheDocument();
    });

    it("explains the empty state and offers creation when authorized", async () => {
        fetchMock.mockResolvedValue(emptyListResponse());

        render(<ITTicketSelfService capabilities={capabilities} />);

        expect(await screen.findByText("ยังไม่มีคำขอ")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "แจ้งปัญหา / ขอความช่วยเหลือ" })).toBeInTheDocument();
    });

    it("shows list failures with a retry action", async () => {
        fetchMock
            .mockResolvedValueOnce(apiResponse({ success: false }, 500))
            .mockResolvedValueOnce(emptyListResponse());

        render(<ITTicketSelfService capabilities={capabilities} />);

        expect(await screen.findByRole("alert")).toHaveTextContent("บริการ IT ขัดข้องชั่วคราว");
        fireEvent.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
        expect(await screen.findByText("ยังไม่มีคำขอ")).toBeInTheDocument();
    });

    it("lists Ticket identity, type, current status, timestamps, and a detail link", async () => {
        fetchMock.mockResolvedValue(apiResponse({
            success: true,
            tickets: [ticket],
            pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
        }));

        render(<ITTicketSelfService capabilities={capabilities} />);

        expect(await screen.findByText("#19 · เข้าใช้งานระบบไม่ได้")).toBeInTheDocument();
        expect(screen.getByText("กำลังดำเนินการ")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: /เข้าใช้งานระบบไม่ได้/ }))
            .toHaveAttribute("href", "/dashboard/it/19");
    });

    it("disables duplicate submissions while the create request is pending", async () => {
        const pendingPost: { resolve: ((response: Response) => void) | null } = { resolve: null };
        mockApiImplementation((_input, init) => init?.method === "POST"
            ? new Promise<Response>((resolve) => { pendingPost.resolve = resolve; })
            : Promise.resolve(emptyListResponse()));

        render(<ITTicketSelfService capabilities={capabilities} />);
        await openCreateDialog();
        const form = screen.getByRole("button", { name: "ส่งคำขอ" }).closest("form");
        expect(form).not.toBeNull();
        fireEvent.submit(form as HTMLFormElement);
        fireEvent.submit(form as HTMLFormElement);

        await screen.findByRole("button", { name: "กำลังส่ง…" });
        const postCalls = fetchMock.mock.calls.filter(([, options]) => options?.method === "POST");
        expect(postCalls).toHaveLength(1);

        pendingPost.resolve?.(createdTicketResponse());
        expect(await screen.findByText("ส่งคำขอ #19 เรียบร้อยแล้ว")).toBeInTheDocument();
    });

    it("reuses the logical submission key after an uncertain network result", async () => {
        fetchMock
            .mockResolvedValueOnce(emptyListResponse())
            .mockRejectedValueOnce(new Error("network result uncertain"))
            .mockResolvedValueOnce(createdTicketResponse())
            .mockResolvedValue(emptyListResponse());

        render(<ITTicketSelfService capabilities={capabilities} />);
        await openCreateDialog();
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("ไม่สามารถเชื่อมต่อได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่");
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอเดิมอีกครั้ง" }));

        expect(await screen.findByText("ส่งคำขอ #19 เรียบร้อยแล้ว")).toBeInTheDocument();
        const postCalls = fetchMock.mock.calls.filter(([, options]) => options?.method === "POST");
        expect(postCalls).toHaveLength(2);
        const firstHeaders = new Headers(postCalls[0][1]?.headers);
        const secondHeaders = new Headers(postCalls[1][1]?.headers);
        expect(firstHeaders.get("Idempotency-Key")).toBe("it-ticket-key-001");
        expect(secondHeaders.get("Idempotency-Key")).toBe(firstHeaders.get("Idempotency-Key"));
        expect(firstHeaders.get("X-Requested-With")).toBe("XMLHttpRequest");
        expect(secondHeaders.get("X-Requested-With")).toBe("XMLHttpRequest");
        expect(randomUUID).toHaveBeenCalledTimes(1);
        expect(JSON.parse(String(postCalls[0][1]?.body))).toEqual({
            type: "INCIDENT",
            title: "ขอความช่วยเหลือระบบงาน",
            description: "ระบบแจ้งข้อผิดพลาดเมื่อเข้าสู่ระบบ",
        });
    });

    it("previews and removes selected images, then sends retained evidence as multipart", async () => {
        mockApiImplementation((_input, init) => init?.method === "POST"
            ? Promise.resolve(createdTicketResponse())
            : Promise.resolve(emptyListResponse()));

        render(<ITTicketSelfService capabilities={capabilities} />);
        await openCreateDialog();
        const firstFile = new File(["first image"], "ภาพเดิม.png", { type: "image/png" });
        fireEvent.change(screen.getByLabelText(/รูปภาพประกอบ/), {
            target: { files: [firstFile] },
        });

        expect(screen.getByRole("img", { name: "ตัวอย่างรูป ภาพเดิม.png" })).toHaveAttribute(
            "src",
            expect.stringContaining("blob:dashboard"),
        );
        fireEvent.click(screen.getByRole("button", { name: "นำรูปออก" }));
        expect(screen.queryByRole("img", { name: "ตัวอย่างรูป ภาพเดิม.png" })).not.toBeInTheDocument();
        expect(revokeObjectUrl).toHaveBeenCalledOnce();

        const selectedFile = new File(["current image"], "หน้าจอปัจจุบัน.webp", { type: "image/webp" });
        fireEvent.change(screen.getByLabelText(/รูปภาพประกอบ/), {
            target: { files: [selectedFile] },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" }));

        expect(await screen.findByText("ส่งคำขอ #19 เรียบร้อยแล้ว")).toBeInTheDocument();
        const postCall = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
        const body = postCall?.[1]?.body;
        expect(body).toBeInstanceOf(FormData);
        if (!(body instanceof FormData)) throw new Error("Expected multipart create body");
        expect(body.get("attachments")).toMatchObject({
            name: "หน้าจอปัจจุบัน.webp",
            type: "image/webp",
        });
        expect(postCall?.[1]?.headers).not.toHaveProperty("Content-Type");
    });
});

describe("IT Ticket requester detail", () => {
    it("offers reauthentication when the detail API returns 401", async () => {
        fetchMock.mockResolvedValue(apiResponse({ error: "raw sign-in error" }, 401));

        render(<ITTicketDetail ticketId={19} canCommentOwnTickets />);

        const alert = await screen.findByRole("alert");
        expect(alert).not.toHaveTextContent("raw sign-in error");
        expect(screen.getByRole("link", { name: "เข้าสู่ระบบอีกครั้ง" })).toHaveAttribute("href", "/login");
        expect(screen.queryByRole("button", { name: "ลองอีกครั้ง" })).not.toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("keeps an account denial distinct from reauthentication or a service failure", async () => {
        fetchMock.mockResolvedValue(apiResponse({ error: "it.ticket.read OWN" }, 403));

        render(<ITTicketDetail ticketId={19} canCommentOwnTickets />);

        const alert = await screen.findByRole("alert");
        expect(alert).toHaveTextContent(/บัญชีนี้เปิดรายละเอียดคำขอไม่ได้.*ติดต่อทีม IT/);
        expect(alert).not.toHaveTextContent(/it\.ticket\.read|OWN/);
        expect(screen.queryByRole("link", { name: "เข้าสู่ระบบอีกครั้ง" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "ลองอีกครั้ง" })).not.toBeInTheDocument();
        expect(screen.getByRole("link", { name: /กลับไปยังรายการคำขอ/ })).toHaveAttribute("href", "/dashboard/it");
    });

    it("loads creation evidence for the requester detail through a private image fetch", async () => {
        const attachment = {
            id: "a".repeat(32),
            originalName: "หลักฐานหน้าจอ.png",
            contentType: "image/webp",
            sizeBytes: 1024,
            width: 24,
            height: 16,
            position: 0,
        };
        mockApiImplementation(async (input) => {
            if (String(input).includes("/attachments/")) {
                return new Response(new Blob(["private image"], { type: "image/webp" }), {
                    status: 200,
                    headers: { "Content-Type": "image/webp" },
                });
            }
            const url = String(input);
            if (url.includes("/conversation")) return conversationResponse();
            return url.includes("/activity")
                ? activityResponse()
                : apiResponse({ success: true, ticket: { ...ticketDetail, initialAttachments: [attachment] } });
        });

        const view = render(<ITTicketDetail ticketId={19} canCommentOwnTickets />);

        expect(await screen.findByRole("img", { name: "รูปภาพประกอบ: หลักฐานหน้าจอ.png" }))
            .toHaveAttribute("src", expect.stringContaining("blob:dashboard"));
        expect(screen.getByRole("region", { name: "รูปภาพประกอบ" })).toBeInTheDocument();
        view.unmount();
        expect(revokeObjectUrl).toHaveBeenCalled();
    });

    it.each([
        ["OPEN", "รอรับเรื่อง"],
        ["IN_PROGRESS", "กำลังดำเนินการ"],
        ["WAITING_REQUESTER", "รอข้อมูลจากผู้แจ้ง"],
        ["RESOLVED", "แก้ไขแล้ว"],
        ["CLOSED", "ปิดงานแล้ว"],
        ["CANCELLED", "ยกเลิกแล้ว"],
    ] as const)("renders %s status as %s", async (status, label) => {
        mockApiImplementation(async (input) => {
            const url = String(input);
            if (url.includes("/conversation")) return conversationResponse();
            return url.includes("/activity")
                ? activityResponse()
                : apiResponse({ success: true, ticket: { ...ticketDetail, status } });
        });

        render(<ITTicketDetail ticketId={19} canCommentOwnTickets />);

        expect(await screen.findByRole("heading", { name: ticket.title })).toBeInTheDocument();
        expect(screen.getByText(label)).toBeInTheDocument();
        expect(screen.getByText("หน้าเข้าสู่ระบบแสดงข้อผิดพลาด")).toBeInTheDocument();
        const commentable = status === "OPEN"
            || status === "IN_PROGRESS"
            || status === "WAITING_REQUESTER";
        if (commentable) {
            expect(await screen.findByLabelText("ตอบกลับ")).toBeInTheDocument();
        } else {
            expect(screen.queryByLabelText("ตอบกลับ")).not.toBeInTheDocument();
            expect(screen.getByText(status === "RESOLVED"
                ? /IT แจ้งว่าแก้ไขแล้ว ถ้ายังไม่หาย/
                : /จึงอ่านบทสนทนาได้อย่างเดียว/)).toBeInTheDocument();
        }
    });

    it("shows a non-leaking not-found error for a direct foreign Ticket URL", async () => {
        fetchMock.mockResolvedValue(apiResponse({ error: "Not found" }, 404));

        render(<ITTicketDetail ticketId={900} canCommentOwnTickets />);

        expect(await screen.findByRole("alert"))
            .toHaveTextContent("ไม่พบคำขอที่เปิดดูได้");
        expect(fetchMock).toHaveBeenCalledWith("/api/it/tickets/900", expect.anything());
    });

    it("shows Activity loading and renders compact lifecycle history", async () => {
        mockApiImplementation(async (input) => {
            const url = String(input);
            if (url.includes("/conversation")) return conversationResponse();
            if (url.includes("/activity")) {
                return new Promise<Response>(() => undefined);
            }
            return apiResponse({ success: true, ticket: ticketDetail });
        });
        const { unmount } = render(<ITTicketDetail ticketId={19} canCommentOwnTickets />);
        expect(await screen.findByRole("status", { name: "กำลังโหลดประวัติการดำเนินการ" }))
            .toBeInTheDocument();
        unmount();

        mockApiImplementation(async (input) => {
            const url = String(input);
            if (url.includes("/conversation")) return conversationResponse();
            return url.includes("/activity")
                ? activityResponse([
                    { type: "CREATED", id: 1, occurredAt: ticket.createdAt, actorDisplayName: "สมชาย" },
                    { type: "ASSIGNED", id: 2, occurredAt: ticket.updatedAt, actorDisplayName: "อารี", fromAssigneeDisplayName: null, toAssigneeDisplayName: "วิชัย" },
                    { type: "UNASSIGNED", id: 3, occurredAt: ticket.updatedAt, actorDisplayName: "อารี", fromAssigneeDisplayName: "วิชัย", toAssigneeDisplayName: null },
                    { type: "STATUS_CHANGED", id: 4, occurredAt: ticket.updatedAt, actorDisplayName: "อารี", fromStatus: "OPEN", toStatus: "IN_PROGRESS", actorSide: "OPERATOR" },
                    { type: "CATEGORY_CHANGED", id: 5, occurredAt: ticket.updatedAt, actorDisplayName: "อารี", fromCategoryName: null, toCategoryName: "ระบบเครือข่าย" },
                ])
                : apiResponse({ success: true, ticket: ticketDetail });
        });
        render(<ITTicketDetail ticketId={19} canCommentOwnTickets />);
        const activityDisclosure = await screen.findByText("ประวัติการดำเนินการ");
        expect(activityDisclosure.closest("details")).not.toHaveAttribute("open");
        fireEvent.click(activityDisclosure);
        expect(await screen.findByText("สร้างคำขอแล้ว")).toBeInTheDocument();
        expect(screen.getByText("ผู้ดำเนินการ: สมชาย")).toBeInTheDocument();
        expect(screen.getByText("มอบหมายให้ วิชัย"))
            .toBeInTheDocument();
        expect(screen.getByText("นำ วิชัย ออกจากผู้รับผิดชอบ")).toBeInTheDocument();
        expect(screen.getByText("เริ่มดำเนินการ"))
            .toBeInTheDocument();
        expect(screen.getByText("เปลี่ยนหมวดหมู่จาก ไม่จัดหมวดหมู่ เป็น ระบบเครือข่าย"))
            .toBeInTheDocument();
        expect(screen.getAllByText("ผู้ดำเนินการ: อารี")).toHaveLength(4);
    });

    it("shows requester reply only for projected comment authority and commentable status", async () => {
        mockApiImplementation(async (input) => {
            const url = String(input);
            if (url.includes("/conversation")) return conversationResponse();
            return url.includes("/activity")
                ? activityResponse()
                : apiResponse({ success: true, ticket: ticketDetail });
        });
        const { rerender, unmount } = render(
            <ITTicketDetail ticketId={19} canCommentOwnTickets={false} />,
        );
        expect(await screen.findByText("ยังไม่มีข้อความในบทสนทนา"))
            .toBeInTheDocument();
        expect(screen.queryByLabelText("ตอบกลับ")).not.toBeInTheDocument();

        rerender(<ITTicketDetail ticketId={19} canCommentOwnTickets />);
        expect(await screen.findByLabelText("ตอบกลับ")).toBeInTheDocument();

        mockApiImplementation(async (input) => {
            const url = String(input);
            if (url.includes("/conversation")) return conversationResponse();
            return url.includes("/activity")
                ? activityResponse()
                : apiResponse({ success: true, ticket: { ...ticketDetail, status: "RESOLVED" } });
        });
        unmount();
        render(<ITTicketDetail ticketId={19} canCommentOwnTickets={false} />);
        expect(await screen.findByText(/สถานะ “แก้ไขแล้ว” จึงอ่านบทสนทนาได้อย่างเดียว/))
            .toBeInTheDocument();
        expect(screen.queryByLabelText("ตอบกลับ")).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "ยังไม่หาย" })).not.toBeInTheDocument();
    });

    describe("while resolved", () => {
        const DAY_MS = 24 * 60 * 60 * 1000;
        const daysAgo = (days: number): string => new Date(Date.now() - days * DAY_MS).toISOString();
        const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
        const button = (name: string): HTMLElement => screen.getByRole("button", { name });

        /** `answer` handles each message and returns the status the Ticket has afterwards. */
        async function renderTicket(
            initial: Partial<ITRequesterTicket>,
            answer: () => { readonly response: Response | Error; readonly status?: ITRequesterTicket["status"] } =
                () => ({ response: postedCommentResponse(false, "ยังเข้าไม่ได้ค่ะ"), status: "IN_PROGRESS" }),
        ): Promise<void> {
            let current = { ...ticketDetail, ...initial };
            mockApiImplementation(async (input, init) => {
                if (init?.method === "POST") {
                    const { response, status } = answer();
                    if (status) current = { ...current, status, resolvedAt: status === "IN_PROGRESS" ? null : current.resolvedAt };
                    if (response instanceof Error) throw response;
                    return response;
                }
                return String(input).includes("/activity")
                    ? activityResponse()
                    : apiResponse({ success: true, ticket: current });
            });
            render(<ITTicketDetail ticketId={19} canCommentOwnTickets />);
            await screen.findByText("ยังไม่มีข้อความในบทสนทนา");
        }
        const openAndType = (): void => {
            fireEvent.click(button("ยังไม่หาย"));
            fireEvent.change(screen.getByLabelText("อาการที่ยังพบ"), { target: { value: " ยังเข้าไม่ได้ค่ะ " } });
        };

        it("says how long a reopen is possible, before and after the closing time", async () => {
            await renderTicket({ status: "RESOLVED", resolvedAt: daysAgo(6) });
            expect(screen.getByText(/แจ้งกลับได้ภายใน .+ หลังจากนั้นระบบจะปิดคำขอให้/)).toBeInTheDocument();
            expect(screen.queryByText(/อ่านบทสนทนาได้อย่างเดียว/)).not.toBeInTheDocument();
            cleanup();
            await renderTicket({ status: "RESOLVED", resolvedAt: daysAgo(8) });
            expect(screen.getByText(/แจ้งกลับได้ก่อนที่ระบบจะปิดคำขอ/)).toBeInTheDocument();
            expect(button("ยังไม่หาย")).toBeEnabled();
        });

        it("opens and closes the form without losing focus or text", async () => {
            await renderTicket({ status: "RESOLVED", resolvedAt: daysAgo(1) });
            openAndType();
            const field = screen.getByLabelText("อาการที่ยังพบ");
            expect(field).toHaveFocus();
            expect(screen.queryByRole("button", { name: "ยังไม่หาย" })).not.toBeInTheDocument();
            expect(screen.getByLabelText("รูปภาพประกอบ (ไม่บังคับ)")).toBeEnabled();

            button("ไม่ส่งแล้ว").focus();
            fireEvent.click(button("ไม่ส่งแล้ว"));
            expect(button("ยังไม่หาย")).toHaveFocus();
            expect(screen.queryByText("ข้อความนี้ยังไม่ได้ส่ง")).not.toBeInTheDocument();
            fireEvent.click(button("ยังไม่หาย"));
            expect(screen.getByLabelText("อาการที่ยังพบ")).toHaveValue(" ยังเข้าไม่ได้ค่ะ ");
            expect(posts()).toHaveLength(0);
        });

        it("reopens with one flagged message and then shows the ordinary form", async () => {
            await renderTicket({ status: "RESOLVED", resolvedAt: daysAgo(1) });
            openAndType();
            button("ส่งและเปิดงานอีกครั้ง").focus();
            fireEvent.click(button("ส่งและเปิดงานอีกครั้ง"));
            const confirmation = await screen.findByText("ส่งข้อความแล้ว คำขอกลับไปเป็น “กำลังดำเนินการ”");
            expect(confirmation.parentElement).toHaveFocus();
            expect(JSON.parse(String(posts()[0]?.[1]?.body))).toEqual({ body: "ยังเข้าไม่ได้ค่ะ", reopen: true });

            expect(await screen.findByLabelText("ตอบกลับ")).toHaveValue("");
            expect(screen.getByText("กำลังดำเนินการ")).toBeInTheDocument();
            expect(confirmation).toBeInTheDocument();
            expect(screen.queryByRole("button", { name: "ยังไม่หาย" })).not.toBeInTheDocument();
            await waitFor(() => expect(fetchMock.mock.calls.filter(([input]) =>
                String(input).includes("/activity"))).toHaveLength(2));
        });

        it("retries an unconfirmed reopen with the same flag and key", async () => {
            let sends = 0;
            await renderTicket({ status: "RESOLVED", resolvedAt: daysAgo(1) }, () => {
                sends += 1;
                return sends === 1
                    ? { response: new Error("network result uncertain"), status: "IN_PROGRESS" }
                    : { response: postedCommentResponse(true, "ยังเข้าไม่ได้ค่ะ") };
            });
            openAndType();
            fireEvent.click(button("ส่งและเปิดงานอีกครั้ง"));
            fireEvent.click(await screen.findByRole("button", { name: "ส่งข้อความเดิมอีกครั้ง" }));
            expect(await screen.findByText("ข้อความนี้ถูกส่งเรียบร้อยแล้ว")).toBeInTheDocument();
            expect(await screen.findByLabelText("ตอบกลับ")).toBeInTheDocument();
            const [first, second] = posts();
            expect(second?.[1]?.body).toBe(first?.[1]?.body);
            expect((second?.[1]?.headers as Headers).get("Idempotency-Key"))
                .toBe((first?.[1]?.headers as Headers).get("Idempotency-Key"));
        });

        it("keeps the text readable when the Ticket closed first", async () => {
            await renderTicket({ status: "RESOLVED", resolvedAt: daysAgo(8) }, () => ({
                response: apiResponse({ success: false, error: "ปฏิเสธ", code: "INVALID_TRANSITION" }, 409),
                status: "CLOSED",
            }));
            openAndType();
            button("ส่งและเปิดงานอีกครั้ง").focus();
            fireEvent.click(button("ส่งและเปิดงานอีกครั้ง"));
            const unsent = await screen.findByLabelText("ข้อความนี้ยังไม่ได้ส่ง");
            expect(unsent).toHaveValue(" ยังเข้าไม่ได้ค่ะ ");
            expect(screen.getByRole("alert")).toHaveTextContent("สถานะคำขอเปลี่ยนไปแล้ว ข้อความนี้ยังไม่ได้ส่ง");
            expect(screen.getByRole("alert").parentElement).toHaveFocus();
            expect(screen.getByText(/ถ้ายังพบปัญหา กรุณาสร้างคำขอใหม่$/)).toBeInTheDocument();
            expect(screen.queryByRole("button", { name: "ยังไม่หาย" })).not.toBeInTheDocument();
        });

        it("turns a refused reply into the text of a reopen", async () => {
            await renderTicket({ status: "IN_PROGRESS", resolvedAt: daysAgo(0) }, () => ({
                response: apiResponse({ success: false, error: "ปฏิเสธ", code: "TICKET_NOT_COMMENTABLE" }, 409),
                status: "RESOLVED",
            }));
            fireEvent.change(screen.getByLabelText("ตอบกลับ"), { target: { value: "ยังไม่ได้เลยค่ะ" } });
            fireEvent.click(button("ส่งข้อความ"));
            expect(await screen.findByLabelText("ข้อความนี้ยังไม่ได้ส่ง")).toHaveValue("ยังไม่ได้เลยค่ะ");
            fireEvent.click(button("ยังไม่หาย"));
            expect(screen.getByLabelText("อาการที่ยังพบ")).toHaveValue("ยังไม่ได้เลยค่ะ");
            expect(screen.queryByLabelText("ข้อความนี้ยังไม่ได้ส่ง")).not.toBeInTheDocument();
        });

        it.each(["CLOSED", "CANCELLED"] as const)("offers no reopen while %s", async (status) => {
            await renderTicket({ status, resolvedAt: status === "CLOSED" ? daysAgo(8) : null });
            expect(screen.queryByRole("button", { name: "ยังไม่หาย" })).not.toBeInTheDocument();
            expect(screen.queryAllByText(/กรุณาสร้างคำขอใหม่/)).toHaveLength(status === "CLOSED" ? 1 : 0);
        });
    });

    it("reuses the idempotency key after an uncertain retry of the same canonical body", async () => {
        let ticketStatus = "WAITING_REQUESTER";
        mockApiImplementation(async (input, init) => {
            if (init?.method === "POST") {
                ticketStatus = "IN_PROGRESS";
                return fetchMock.mock.calls.filter(([, options]) => options?.method === "POST").length === 1
                    ? Promise.reject(new Error("network result uncertain"))
                    : postedCommentResponse(true);
            }
            if (String(input).includes("/conversation")) return conversationResponse();
            return String(input).includes("/activity")
                ? activityResponse()
                : apiResponse({ success: true, ticket: { ...ticketDetail, status: ticketStatus } });
        });

        render(<ITTicketDetail ticketId={19} canCommentOwnTickets />);
        await screen.findByText("ยังไม่มีข้อความในบทสนทนา");
        const composer = screen.getByLabelText("ตอบกลับ");
        fireEvent.change(composer, { target: { value: "  ขออัปเดตผลตรวจสอบค่ะ  " } });
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("ไม่สามารถเชื่อมต่อได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่");
        expect(screen.getByText("เมื่อคุณส่งข้อความ คำขอจะกลับไปเป็น “กำลังดำเนินการ”"))
            .toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความเดิมอีกครั้ง" }));

        expect(await screen.findByText("ข้อความนี้ถูกส่งเรียบร้อยแล้ว")).toBeInTheDocument();
        expect(screen.getByText("ขออัปเดตผลตรวจสอบค่ะ")).toBeInTheDocument();
        // The first attempt was stored, so the confirmed replay shows the resumed status.
        expect(await screen.findByText("กำลังดำเนินการ")).toBeInTheDocument();
        expect(screen.queryByText("รอข้อมูลจากผู้แจ้ง")).not.toBeInTheDocument();
        const postCalls = fetchMock.mock.calls.filter(([, options]) => options?.method === "POST");
        expect(postCalls).toHaveLength(2);
        expect((postCalls[0][1]?.headers as Headers).get("Idempotency-Key"))
            .toBe((postCalls[1][1]?.headers as Headers).get("Idempotency-Key"));
        expect(JSON.parse(String(postCalls[0][1]?.body))).toEqual({ body: "ขออัปเดตผลตรวจสอบค่ะ" });
    });

    describe("after a reply", () => {
        const RESUMED = "ส่งข้อความแล้ว คำขอกลับไปเป็น “กำลังดำเนินการ”";
        const countRequests = (path: string): number => fetchMock.mock.calls.filter(([input, init]) =>
            init?.method !== "POST" && new URL(String(input), "http://localhost").pathname === path).length;

        /** `refreshes` answers each Ticket request after the first one. */
        async function reply(status: string, refreshes: readonly (() => Response | Promise<Response>)[]) {
            mockApiImplementation(async (input, init) => {
                if (init?.method === "POST") return postedCommentResponse();
                if (String(input).includes("/activity")) return activityResponse();
                const count = countRequests("/api/it/tickets/19");
                return count === 1
                    ? apiResponse({ success: true, ticket: { ...ticketDetail, status } })
                    : refreshes[count - 2]?.() ?? Promise.reject(new Error("unexpected Ticket request"));
            });
            render(<ITTicketDetail ticketId={19} canCommentOwnTickets />);
            await screen.findByText("ยังไม่มีข้อความในบทสนทนา");
            fireEvent.change(screen.getByLabelText("ตอบกลับ"), { target: { value: "ขออัปเดตผลตรวจสอบค่ะ" } });
            fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        }
        const resumedTicket = (): Response =>
            apiResponse({ success: true, ticket: { ...ticketDetail, status: "IN_PROGRESS" } });

        it("keeps the page and the confirmation while the resumed Ticket and its Activity load", async () => {
            let answer!: (response: Response) => void;
            await reply("WAITING_REQUESTER", [() => new Promise<Response>((resolve) => { answer = resolve; })]);

            expect(await screen.findByText(RESUMED)).toBeInTheDocument();
            const composer = screen.getByLabelText("ตอบกลับ");
            expect(screen.queryByRole("status", { name: "กำลังโหลดคำขอ" })).not.toBeInTheDocument();
            await waitFor(() => expect(countRequests("/api/it/tickets/19")).toBe(2));
            answer(resumedTicket());

            expect(await screen.findByText("กำลังดำเนินการ")).toBeInTheDocument();
            expect(screen.getByLabelText("ตอบกลับ")).toBe(composer);
            expect(screen.getByText(RESUMED)).toBeInTheDocument();
            expect(screen.getByText("ขออัปเดตผลตรวจสอบค่ะ")).toBeInTheDocument();
            expect(screen.queryByText(/เมื่อคุณส่งข้อความ คำขอจะกลับไปเป็น/)).not.toBeInTheDocument();
            expect(countRequests("/api/it/tickets/19/conversation")).toBe(1);
            expect(countRequests("/api/it/tickets/19/activity")).toBe(2);
        });

        it("keeps the page after a transient refresh failure and retries in place", async () => {
            await reply("WAITING_REQUESTER", [() => apiResponse({}, 503), resumedTicket]);

            const alert = await screen.findByRole("alert");
            expect(alert).toHaveTextContent("ยังโหลดสถานะล่าสุดไม่ได้");
            expect(screen.getByRole("heading", { name: ticket.title })).toBeInTheDocument();
            expect(screen.getByText(RESUMED)).toBeInTheDocument();
            expect(screen.getByText("ขออัปเดตผลตรวจสอบค่ะ")).toBeInTheDocument();

            fireEvent.click(within(alert).getByRole("button", { name: "ลองอีกครั้ง" }));
            expect(await screen.findByText("กำลังดำเนินการ")).toBeInTheDocument();
            expect(screen.queryByRole("alert")).not.toBeInTheDocument();
            expect(screen.getByText(RESUMED)).toBeInTheDocument();
        });

        it.each([401, 403, 404])("replaces the page when the refresh answers %s", async (status) => {
            await reply("WAITING_REQUESTER", [() => apiResponse({}, status)]);
            expect(await screen.findByRole("alert")).toBeInTheDocument();
            expect(screen.queryByRole("heading", { name: ticket.title })).not.toBeInTheDocument();
            expect(screen.queryByLabelText("ตอบกลับ")).not.toBeInTheDocument();
        });

        it.each(["OPEN", "IN_PROGRESS"])("sends no extra request while %s", async (status) => {
            await reply(status, []);
            expect(await screen.findByText("ส่งข้อความเรียบร้อยแล้ว")).toBeInTheDocument();
            expect(countRequests("/api/it/tickets/19")).toBe(1);
            expect(countRequests("/api/it/tickets/19/activity")).toBe(1);
        });
    });

    it.each(["TICKET_NOT_COMMENTABLE", "INVALID_TRANSITION"])("does not lock a message refused with %s", async (code) => {
        let status = "IN_PROGRESS";
        mockApiImplementation(async (input, init) => {
            if (init?.method === "POST") {
                status = "CANCELLED";
                return apiResponse({ success: false, error: "ปฏิเสธ", code }, 409);
            }
            return String(input).includes("/activity")
                ? activityResponse()
                : apiResponse({ success: true, ticket: { ...ticketDetail, status } });
        });
        const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
        render(<ITTicketDetail ticketId={19} canCommentOwnTickets />);
        fireEvent.change(await screen.findByLabelText("ตอบกลับ"), { target: { value: "ยังรออยู่ค่ะ" } });
        const submit = screen.getByRole("button", { name: "ส่งข้อความ" });
        submit.focus();
        fireEvent.click(submit);

        const unsent = await screen.findByLabelText("ข้อความนี้ยังไม่ได้ส่ง");
        expect(unsent).toHaveValue("ยังรออยู่ค่ะ");
        expect(unsent).toHaveAttribute("readonly");
        const alert = screen.getByRole("alert");
        expect(alert).toHaveTextContent("สถานะคำขอเปลี่ยนไปแล้ว ข้อความนี้ยังไม่ได้ส่ง");
        // The focus moves in an effect, which can run after the message is on the page.
        await waitFor(() => expect(alert.parentElement).toHaveFocus());
        expect(screen.queryByRole("button", { name: "ส่งข้อความเดิมอีกครั้ง" })).not.toBeInTheDocument();
        expect(allowDashboardNavigation()).toBe(false);
        expect(confirm).toHaveBeenCalledOnce();
        confirm.mockRestore();
    });

    it("keeps the original body and idempotency key when the draft changes after uncertainty", async () => {
        randomUUID.mockReturnValueOnce("it-comment-key-a");
        mockApiImplementation(async (input, init) => {
            if (init?.method === "POST") {
                const count = fetchMock.mock.calls.filter(([, options]) => options?.method === "POST").length;
                return count === 1
                    ? Promise.reject(new Error("network result uncertain"))
                    : postedCommentResponse(true, "ข้อความแรก");
            }
            if (String(input).includes("/conversation")) return conversationResponse();
            return String(input).includes("/activity")
                ? activityResponse()
                : apiResponse({ success: true, ticket: ticketDetail });
        });
        render(<ITTicketDetail ticketId={19} canCommentOwnTickets />);
        await screen.findByText("ยังไม่มีข้อความในบทสนทนา");
        fireEvent.change(screen.getByLabelText("ตอบกลับ"), { target: { value: "ข้อความแรก" } });
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
        await screen.findByRole("alert");
        const composer = screen.getByLabelText("ตอบกลับ");
        expect(composer).toBeDisabled();
        fireEvent.change(composer, { target: { value: "ข้อความใหม่" } });
        expect(composer).toHaveValue("ข้อความแรก");
        fireEvent.click(screen.getByRole("button", { name: "ส่งข้อความเดิมอีกครั้ง" }));
        await screen.findByText("ข้อความนี้ถูกส่งเรียบร้อยแล้ว");

        const postCalls = fetchMock.mock.calls.filter(([, options]) => options?.method === "POST");
        const firstKey = (postCalls[0][1]?.headers as Headers).get("Idempotency-Key");
        const secondKey = (postCalls[1][1]?.headers as Headers).get("Idempotency-Key");
        expect(firstKey).toBe("it-comment-key-a");
        expect(secondKey).toBe(firstKey);
        expect(JSON.parse(String(postCalls[0][1]?.body))).toEqual({ body: "ข้อความแรก" });
        expect(JSON.parse(String(postCalls[1][1]?.body))).toEqual({ body: "ข้อความแรก" });
        expect(randomUUID).toHaveBeenCalledOnce();
    });
});
