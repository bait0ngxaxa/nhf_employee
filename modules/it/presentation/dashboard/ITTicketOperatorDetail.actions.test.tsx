import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { allowDashboardNavigation } from "@/lib/ui/dashboard-navigation-guard";

import type { ITOperatorTicketDetail, ITPresentationCapabilities } from "../../contracts";
import { ITTicketOperatorDetail } from "./ITTicketOperatorDetail";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

const CAPABILITIES: ITPresentationCapabilities = {
    canReadOwnTickets: false, canReadAllTickets: true, canCreateOwnTickets: false, canCommentOwnTickets: false,
    canCommentAllTickets: true, canManageTickets: true, canReadAnalytics: false,
};
const OPERATOR = { userId: 51, displayName: "สมชาย ใจดี" };
const TRIAGED = { isTriaged: true, triagedAt: "2026-12-21T05:00:00.000Z", triagedBy: OPERATOR } as const;
const REFERENCE = {
    success: true,
    categories: [{ id: 4, key: "PRINTER", name: "เครื่องพิมพ์" }],
    assignableOperators: [{ userId: 51, employeeId: 91, displayName: "สมชาย ใจดี" }],
};

function buildTicket(overrides: Partial<ITOperatorTicketDetail> = {}): ITOperatorTicketDetail {
    return {
        id: 19, type: "INCIDENT", title: "จอไม่ติด", description: "เปิดเครื่องแล้วจอดำ", status: "IN_PROGRESS",
        priority: "P2", triagedAt: null, isTriaged: false, triagedBy: null,
        requester: { userId: 41, displayName: "อารี ใจเย็น", departmentId: 9, departmentNameSnapshot: "การเงิน" },
        assignee: OPERATOR, needsAssignee: overrides.assignee === null, category: null, version: 4,
        createdAt: "2026-12-20T05:00:00.000Z", updatedAt: "2026-12-21T05:00:00.000Z", resolvedAt: null, latestRequesterMessage: null,
        initialAttachments: [],
        ...overrides,
    };
}

interface Command {
    readonly url: string;
    readonly key: string | null;
    readonly body: unknown;
}

const fetchMock = vi.fn<typeof fetch>();
let ticket: ITOperatorTicketDetail;
let commands: Command[] = [];
let reads = { detail: 0, activity: 0, conversation: 0 };
/** Answers the next PATCH or POST; it may also move `ticket` on, as the server would. */
let answer: () => Response | Promise<Response>;

function json(payload: unknown, status = 200): Response {
    return new Response(JSON.stringify(payload), { status });
}

function saved(changes: Partial<ITOperatorTicketDetail>): () => Response {
    return () => {
        ticket = { ...ticket, ...changes, version: ticket.version + 1 };
        ticket = { ...ticket, needsAssignee: ticket.assignee === null };
        return json({
            success: true,
            changed: true,
            ticket: {
                id: ticket.id, version: ticket.version, status: ticket.status, priority: ticket.priority,
                triagedAt: ticket.triagedAt, triagedByUserId: ticket.triagedBy?.userId ?? null,
                isTriaged: ticket.isTriaged, assignedToUserId: ticket.assignee?.userId ?? null,
                categoryId: ticket.category?.id ?? null, updatedAt: ticket.updatedAt,
            },
        });
    };
}

function sent(body: string, changes: Partial<ITOperatorTicketDetail> = {}, replayed = false): () => Response {
    return () => {
        if (changes.status) ticket = { ...ticket, ...changes, version: ticket.version + 1 };
        return json({
            success: true,
            replayed,
            comment: {
                type: "COMMENT", id: "comment-1", createdAt: "2026-12-22T05:00:00.000Z",
                authorDisplayName: "สมชาย ใจดี", authorSide: "OPERATOR", body, attachments: [],
            },
        }, replayed ? 200 : 201);
    };
}

function readBody(body: BodyInit | null | undefined): unknown {
    if (!(body instanceof FormData)) return JSON.parse(String(body));
    return Object.fromEntries([...body.entries()]
        .map(([key, value]) => [key, value instanceof File ? value.name : value]));
}

async function renderDetail(
    initial: ITOperatorTicketDetail,
    capabilities: ITPresentationCapabilities = CAPABILITIES,
): Promise<void> {
    ticket = initial;
    render(<ITTicketOperatorDetail ticketId={19} capabilities={capabilities} />);
    await screen.findByRole("heading", { level: 1, name: "จอไม่ติด" });
    if (capabilities.canManageTickets) await screen.findByRole("option", { name: "สมชาย ใจดี" });
    await screen.findByText("ยังไม่มีข้อความในบทสนทนา");
}

const button = (name: string): HTMLElement => screen.getByRole("button", { name });
const field = (name: string): HTMLElement => screen.getByLabelText(name);
const type = (name: string, value: string): boolean => fireEvent.change(field(name), { target: { value } });

beforeEach(() => {
    vi.clearAllMocks();
    commands = [];
    reads = { detail: 0, activity: 0, conversation: 0 };
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
        const url = String(input);
        if (init?.method === "PATCH" || init?.method === "POST") {
            commands.push({ url, key: new Headers(init.headers).get("Idempotency-Key"), body: readBody(init.body) });
            return answer();
        }
        if (url.includes("/reference")) return json(REFERENCE);
        if (url.includes("/activity")) {
            reads.activity += 1;
            return json({ success: true, items: [], olderCursor: null, hasMore: false });
        }
        if (url.includes("/conversation")) {
            reads.conversation += 1;
            return json({ success: true, items: [], olderCursor: null, hasMore: false });
        }
        reads.detail += 1;
        return json({ success: true, ticket });
    });
    vi.stubGlobal("fetch", fetchMock);
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => "blob:image" });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: () => undefined });
    vi.spyOn(window, "alert").mockImplementation(() => undefined);
    vi.spyOn(window, "confirm").mockReturnValue(false);
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(URL, "createObjectURL");
    Reflect.deleteProperty(URL, "revokeObjectURL");
});

describe("operator claim on the detail page", () => {
    it("claims and starts with one request, then focuses the next step", async () => {
        await renderDetail(buildTicket({ status: "OPEN", assignee: null }));
        answer = saved({ status: "IN_PROGRESS", assignee: OPERATOR });
        button("รับงานและเริ่มดำเนินการ").focus();
        fireEvent.click(button("รับงานและเริ่มดำเนินการ"));
        await screen.findByRole("button", { name: "ทำเครื่องหมายว่าแก้ไขแล้ว" });
        expect(commands).toEqual([{
            url: "/api/it/operator/tickets/19/claim", key: null, body: { expectedVersion: 4 },
        }]);
        expect(toast.success).toHaveBeenCalledWith("รับงานแล้ว");
        await waitFor(() => expect(screen.getByRole("heading", { name: "ขั้นต่อไป" })).toHaveFocus());
        expect(reads.activity).toBe(2);
    });
});

describe("operator triage form", () => {
    it("saves every changed field in one request and then follows the Ticket", async () => {
        await renderDetail(buildTicket({ assignee: null }));
        type("Priority", "P1");
        type("เหตุผลที่เปลี่ยน Priority", "  กระทบหลายแผนก ");
        type("หมวดหมู่", "4");
        type("ผู้รับผิดชอบ", "51");
        expect(allowDashboardNavigation()).toBe(false);
        answer = saved({
            ...TRIAGED, priority: "P1", assignee: OPERATOR,
            category: { id: 4, key: "PRINTER", name: "เครื่องพิมพ์", isActive: true },
        });
        button("บันทึก").focus();
        fireEvent.click(button("บันทึก"));

        await screen.findByText(/^ประเมินแล้วโดย สมชาย ใจดี · /);
        expect(commands).toEqual([{
            url: "/api/it/operator/tickets/19/triage",
            key: null,
            body: { priority: "P1", reason: "กระทบหลายแผนก", categoryId: 4, assigneeUserId: 51, expectedVersion: 4 },
        }]);
        expect(button("บันทึก")).toBeDisabled();
        expect(screen.queryByLabelText("เหตุผลที่เปลี่ยน Priority")).not.toBeInTheDocument();
        expect(field("หมวดหมู่")).toHaveValue("4");
        expect(field("ผู้รับผิดชอบ")).toHaveValue("51");
        await waitFor(() => expect(screen.getByRole("heading", { name: "ประเมินและมอบหมาย" })).toHaveFocus());
        expect(allowDashboardNavigation()).toBe(true);
    });

    it("sends only the changed field of a triaged Ticket", async () => {
        await renderDetail(buildTicket(TRIAGED));
        expect(button("บันทึก")).toBeDisabled();
        type("ผู้รับผิดชอบ", "");
        answer = saved({ assignee: null });
        fireEvent.click(button("บันทึก"));
        await waitFor(() => expect(reads.detail).toBe(2));
        expect(commands[0]?.body).toEqual({ assigneeUserId: null, expectedVersion: 4 });
    });

    it("explains a missing reason and focuses it without sending", async () => {
        await renderDetail(buildTicket(TRIAGED));
        type("Priority", "P0");
        expect(button("บันทึก")).toBeEnabled();
        fireEvent.click(button("บันทึก"));
        const reason = field("เหตุผลที่เปลี่ยน Priority");
        expect(reason).toHaveFocus();
        expect(reason).toBeInvalid();
        expect(screen.getByRole("alert")).toHaveTextContent("กรุณาระบุเหตุผลที่เปลี่ยน Priority ก่อนบันทึก");
        expect(commands).toEqual([]);
        type("เหตุผลที่เปลี่ยน Priority", "ระบบล่มทั้งตึก");
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("keeps the draft through the operator's own message and clears it after a conflict", async () => {
        await renderDetail(buildTicket(TRIAGED));
        type("Priority", "P1");
        type("เหตุผลที่เปลี่ยน Priority", "ด่วน");
        type("ตอบกลับ", "ขอหมายเลขเครื่อง");
        answer = sent("ขอหมายเลขเครื่อง", { status: "WAITING_REQUESTER" });
        fireEvent.click(button("ส่งและรอผู้แจ้งตอบ"));
        await screen.findByRole("button", { name: "กลับมาดำเนินการ" });
        expect(field("Priority")).toHaveValue("P1");
        expect(field("เหตุผลที่เปลี่ยน Priority")).toHaveValue("ด่วน");

        answer = () => {
            ticket = { ...ticket, priority: "P3", version: 9 };
            return json({
                success: false, code: "MUTATION_CONFLICT", reason: "STALE_VERSION", error: "stale",
            }, 409);
        };
        fireEvent.click(button("บันทึก"));
        expect(await screen.findByText(/^Ticket นี้มีการเปลี่ยนแปลงจากผู้ใช้อื่น/)).toBeInTheDocument();
        await waitFor(() => expect(field("Priority")).toHaveValue("P3"));
        expect(commands.at(-1)?.body).toEqual({ priority: "P1", reason: "ด่วน", expectedVersion: 5 });
        expect(screen.queryByLabelText("เหตุผลที่เปลี่ยน Priority")).not.toBeInTheDocument();
    });

    it("allows only the category on a finished Ticket", async () => {
        await renderDetail(buildTicket({ status: "CANCELLED" }));
        expect(field("Priority")).toBeDisabled();
        expect(field("ผู้รับผิดชอบ")).toBeDisabled();
        expect(screen.getByText("Ticket สิ้นสุดแล้ว แก้ไขได้เฉพาะหมวดหมู่เพื่อให้รายงานถูกต้อง")).toBeInTheDocument();
        expect(button("บันทึก")).toBeDisabled();
        type("หมวดหมู่", "4");
        answer = saved({});
        fireEvent.click(button("บันทึก"));
        await waitFor(() => expect(commands).toHaveLength(1));
        expect(commands[0]?.body).toEqual({ categoryId: 4, expectedVersion: 4 });
        await waitFor(() => expect(reads.detail).toBe(2));
    });

    it("shows a reader the three facts as text", async () => {
        await renderDetail(buildTicket(), { ...CAPABILITIES, canManageTickets: false });
        const actions = screen.getByRole("region", { name: "ดำเนินการกับ Ticket" });
        expect(within(actions).queryAllByRole("combobox")).toEqual([]);
        expect(within(actions).queryAllByRole("button")).toEqual([]);
        expect(within(actions).getAllByRole("definition").map(({ textContent }) =>
            textContent?.replace(/\u200b/g, ""))).toEqual(["P2 — ปกติ", "ยังไม่จัดหมวดหมู่", "สมชาย ใจดี"]);
    });
});

describe("operator reply composer", () => {
    it("asks and waits in one request, then refreshes the Ticket and its activity", async () => {
        await renderDetail(buildTicket());
        fireEvent.click(button("ถามผู้แจ้ง"));
        expect(field("ตอบกลับ")).toHaveFocus();
        expect(button("ส่งและรอผู้แจ้งตอบ")).toBeDisabled();
        expect(button("ส่งข้อความอย่างเดียว")).toBeDisabled();
        type("ตอบกลับ", "ขอหมายเลขเครื่อง");
        answer = sent("ขอหมายเลขเครื่อง", { status: "WAITING_REQUESTER" });
        button("ส่งและรอผู้แจ้งตอบ").focus();
        fireEvent.click(button("ส่งและรอผู้แจ้งตอบ"));

        await screen.findByRole("button", { name: "กลับมาดำเนินการ" });
        expect(commands).toEqual([{
            url: "/api/it/operator/tickets/19/comments",
            key: expect.any(String),
            body: { body: "ขอหมายเลขเครื่อง", waitForRequester: true },
        }]);
        expect(screen.getByText("ส่งข้อความและเปลี่ยนเป็นรอข้อมูลจากผู้แจ้งแล้ว")).toBeInTheDocument();
        expect(button("ส่งข้อความ")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "ส่งข้อความอย่างเดียว" })).not.toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "การสนทนา" })).toHaveFocus();
        await waitFor(() => expect(reads).toEqual({ detail: 2, activity: 2, conversation: 1 }));
    });

    it("sends only a message without the flag, then clears the unanswered-message signal", async () => {
        await renderDetail(buildTicket({
            latestRequesterMessage: { createdAt: "2026-12-22T03:00:00.000Z", isReply: true },
        }));
        expect(screen.getByText(/^ผู้แจ้งตอบแล้ว/)).toBeInTheDocument();
        fireEvent.change(field("หมวดหมู่"), { target: { value: "4" } });
        type("ตอบกลับ", "กำลังตรวจสอบ");
        const answered = sent("กำลังตรวจสอบ");
        answer = () => {
            // A plain message does not change the Ticket version.
            ticket = { ...ticket, latestRequesterMessage: null };
            return answered();
        };
        fireEvent.click(button("ส่งข้อความอย่างเดียว"));
        expect(await screen.findByText("ส่งข้อความเรียบร้อยแล้ว")).toBeInTheDocument();
        expect(commands[0]?.body).toEqual({ body: "กำลังตรวจสอบ" });
        await waitFor(() => expect(screen.queryByText(/^ผู้แจ้งตอบแล้ว/)).not.toBeInTheDocument());
        expect(reads).toEqual({ detail: 2, activity: 1, conversation: 1 });
        expect(field("หมวดหมู่")).toHaveValue("4");
        expect(screen.getByText("ส่งข้อความเรียบร้อยแล้ว")).toBeInTheDocument();
    });

    it.each([
        ["OPEN", CAPABILITIES],
        ["WAITING_REQUESTER", CAPABILITIES],
        ["IN_PROGRESS", { ...CAPABILITIES, canManageTickets: false }],
    ] as const)("keeps one ordinary send button for %s", async (status, capabilities) => {
        await renderDetail(buildTicket({ status }), capabilities);
        expect(button("ส่งข้อความ")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /รอผู้แจ้งตอบ|อย่างเดียว/ })).not.toBeInTheDocument();
    });

    it.each([
        ["ส่งและรอผู้แจ้งตอบ", { waitForRequester: true }],
        ["ส่งข้อความอย่างเดียว", {}],
    ] as const)("retries an unconfirmed %s with the same mode and key", async (action, flag) => {
        await renderDetail(buildTicket());
        type("ตอบกลับ", "ขอหมายเลขเครื่อง");
        answer = () => json({}, 503);
        fireEvent.click(button(action));
        const retry = await screen.findByRole("button", { name: "ส่งข้อความเดิมอีกครั้ง" });
        expect(screen.queryByRole("button", { name: "ส่งข้อความอย่างเดียว" })).not.toBeInTheDocument();
        expect(allowDashboardNavigation()).toBe(false);
        answer = sent("ขอหมายเลขเครื่อง", !("waitForRequester" in flag)
            ? {}
            : { status: "WAITING_REQUESTER" }, true);
        fireEvent.click(retry);
        expect(await screen.findByText("ข้อความนี้ถูกส่งเรียบร้อยแล้ว")).toBeInTheDocument();
        expect(commands).toHaveLength(2);
        expect(commands[1]).toEqual(commands[0]);
        expect(commands[0]?.body).toEqual({ body: "ขอหมายเลขเครื่อง", ...flag });
        await waitFor(() => expect(reads.detail).toBe(2));
    });

    it("uses a new key when the same text is sent in the other mode", async () => {
        await renderDetail(buildTicket());
        type("ตอบกลับ", "ขอหมายเลขเครื่อง");
        answer = () => json({ error: "bad" }, 400);
        fireEvent.click(button("ส่งและรอผู้แจ้งตอบ"));
        await screen.findByRole("button", { name: "ส่งข้อความอย่างเดียว" });
        fireEvent.click(button("ส่งข้อความอย่างเดียว"));
        await waitFor(() => expect(commands).toHaveLength(2));
        expect(commands[1]?.key).not.toBe(commands[0]?.key);
        await screen.findByRole("button", { name: "ส่งข้อความอย่างเดียว" });
    });

    it("keeps the Ticket, the confirmation, and the next message when only the refresh fails", async () => {
        await renderDetail(buildTicket());
        fireEvent.change(field("หมวดหมู่"), { target: { value: "4" } });
        type("ตอบกลับ", "กำลังตรวจสอบ");
        answer = sent("กำลังตรวจสอบ");
        const respond = fetchMock.getMockImplementation();
        let failure: (() => Response) | null = () => json({}, 503);
        fetchMock.mockImplementation(async (input, init) => (
            failure && !init?.method && String(input).endsWith("/tickets/19") ? failure() : respond?.(input, init)
        ) ?? json({}, 500));
        fireEvent.click(button("ส่งข้อความอย่างเดียว"));

        const alert = await screen.findByRole("alert");
        expect(alert).toHaveTextContent("ยังโหลดข้อมูลล่าสุดไม่ได้");
        expect(screen.getByRole("heading", { level: 1, name: "จอไม่ติด" })).toBeInTheDocument();
        expect(screen.getByText("ส่งข้อความเรียบร้อยแล้ว")).toBeInTheDocument();
        for (const name of ["ทำเครื่องหมายว่าแก้ไขแล้ว", "ถามผู้แจ้ง", "ยกเลิก Ticket", "บันทึก"]) {
            expect(button(name)).toBeDisabled();
        }
        type("ตอบกลับ", "ข้อความถัดไป");
        expect(button("ส่งข้อความอย่างเดียว")).toBeEnabled();

        failure = null;
        const retry = within(alert).getByRole("button", { name: "โหลดอีกครั้ง" });
        retry.focus();
        fireEvent.click(retry);
        await waitFor(() => expect(button("บันทึก")).toBeEnabled());
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
        expect(field("ตอบกลับ")).toHaveValue("ข้อความถัดไป");
        expect(field("หมวดหมู่")).toHaveValue("4");
        expect(screen.getByRole("heading", { name: "ขั้นต่อไป" })).toHaveFocus();
    });

    it("keeps the page when the refreshed Ticket is older than the saved change", async () => {
        await renderDetail(buildTicket());
        const older = ticket;
        const save = saved({ category: { ...REFERENCE.categories[0], isActive: true } });
        answer = () => {
            const response = save();
            ticket = older;
            return response;
        };
        fireEvent.change(field("หมวดหมู่"), { target: { value: "4" } });
        fireEvent.click(button("บันทึก"));
        expect(await screen.findByRole("alert")).toHaveTextContent("ยังไม่ตรงกับผลการบันทึกล่าสุด");
        expect(screen.getByRole("heading", { level: 1, name: "จอไม่ติด" })).toBeInTheDocument();
        expect(button("บันทึก")).toBeDisabled();
    });

    it.each([401, 403, 404])("replaces the page when a refresh answers %s", async (status) => {
        await renderDetail(buildTicket());
        type("ตอบกลับ", "กำลังตรวจสอบ");
        answer = sent("กำลังตรวจสอบ");
        const respond = fetchMock.getMockImplementation();
        fetchMock.mockImplementation(async (input, init) => (
            !init?.method && String(input).endsWith("/tickets/19") ? json({}, status) : respond?.(input, init)
        ) ?? json({}, 500));
        fireEvent.click(button("ส่งข้อความอย่างเดียว"));
        expect(await screen.findByRole("alert")).toBeInTheDocument();
        expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
        expect(screen.queryByLabelText("ตอบกลับ")).not.toBeInTheDocument();
    });

    it("offers a refused message for copying once the Ticket has ended", async () => {
        await renderDetail(buildTicket());
        type("ตอบกลับ", "ขอหมายเลขเครื่อง");
        answer = () => {
            ticket = { ...ticket, status: "CANCELLED", version: 5 };
            return json({ success: false, code: "TICKET_NOT_COMMENTABLE", error: "สถานะปัจจุบันไม่อนุญาตให้ตอบกลับ" }, 409);
        };
        fireEvent.click(button("ส่งข้อความอย่างเดียว"));
        const unsent = await screen.findByLabelText("ข้อความนี้ยังไม่ได้ส่ง");
        expect(unsent).toHaveValue("ขอหมายเลขเครื่อง");
        expect(unsent).toHaveAttribute("readonly");
        expect(screen.queryByLabelText("ตอบกลับ")).not.toBeInTheDocument();
        expect(document.querySelector('[data-navigation-unresolved="true"]')).not.toBeInTheDocument();
    });

    it("keeps text and images when the status no longer allows waiting", async () => {
        await renderDetail(buildTicket());
        type("ตอบกลับ", "ขอหมายเลขเครื่อง");
        fireEvent.change(field("รูปภาพประกอบ (ไม่บังคับ)"), {
            target: { files: [new File(["x"], "จอ.png", { type: "image/png" })] },
        });
        answer = () => {
            ticket = { ...ticket, status: "WAITING_REQUESTER", version: 5 };
            return json({
                success: false, code: "INVALID_TRANSITION", error: "ไม่สามารถเปลี่ยนสถานะ Ticket ได้",
            }, 409);
        };
        fireEvent.click(button("ส่งและรอผู้แจ้งตอบ"));
        await screen.findByRole("button", { name: "กลับมาดำเนินการ" });
        expect(commands[0]?.body).toEqual({
            body: "ขอหมายเลขเครื่อง", waitForRequester: "true", attachments: "จอ.png",
        });
        expect(screen.getByRole("alert")).not.toBeEmptyDOMElement();
        expect(field("ตอบกลับ")).toHaveValue("ขอหมายเลขเครื่อง");
        expect(field("ตอบกลับ")).toBeEnabled();
        expect(screen.getByText("จอ.png")).toBeInTheDocument();
        expect(button("ส่งข้อความ")).toBeEnabled();
        expect(document.querySelector('[data-navigation-unresolved="true"]')).not.toBeInTheDocument();
    });
});

describe("operator cancellation", () => {
    const openDialog = async (): Promise<HTMLElement> => {
        fireEvent.click(button("ยกเลิก Ticket"));
        return screen.findByRole("dialog");
    };

    it("requires the reason the requester will read, keeps it after a failure, and reloads the conversation", async () => {
        await renderDetail(buildTicket());
        const dialog = await openDialog();
        const reason = within(dialog).getByRole("textbox", { name: "เหตุผลที่แจ้งผู้แจ้ง" });
        expect(within(dialog).getByText("ผู้แจ้งจะเห็นข้อความนี้ในการสนทนาและได้รับการแจ้งเตือน")).toBeInTheDocument();
        expect(reason).toHaveAttribute("maxlength", "500");
        const confirm = within(dialog).getByRole("button", { name: "ยืนยันยกเลิก Ticket" });

        fireEvent.change(reason, { target: { value: "   " } });
        fireEvent.click(confirm);
        expect(reason).toHaveFocus();
        expect(reason).toBeInvalid();
        expect(within(dialog).getByRole("alert")).toHaveTextContent("กรุณาระบุเหตุผลก่อนยกเลิก Ticket");
        expect(commands).toEqual([]);

        fireEvent.change(reason, { target: { value: " แจ้งซ้ำกับ #12 " } });
        expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
        expect(within(dialog).getByText("16/500 ตัวอักษร")).toBeInTheDocument();
        answer = () => json({ error: "ยังยกเลิกไม่ได้" }, 422);
        confirm.focus();
        fireEvent.click(confirm);
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith("ยังยกเลิกไม่ได้"));
        expect(reason).toHaveValue(" แจ้งซ้ำกับ #12 ");
        await waitFor(() => expect(confirm).toHaveFocus());

        answer = saved({ status: "CANCELLED" });
        fireEvent.click(confirm);
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        expect(commands.at(-1)).toEqual({
            url: "/api/it/operator/tickets/19/status",
            key: null,
            body: { targetStatus: "CANCELLED", message: "แจ้งซ้ำกับ #12", expectedVersion: 4 },
        });
        await waitFor(() => expect(reads.conversation).toBe(2));
        expect(await screen.findByText("Ticket นี้สิ้นสุดแล้ว")).toBeInTheDocument();
        await act(async () => undefined);
        expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    });

    it("closes a resolved Ticket without asking for a message", async () => {
        await renderDetail(buildTicket({ status: "RESOLVED", resolvedAt: "2026-12-21T05:00:00.000Z" }));
        fireEvent.click(button("ปิดงาน"));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument();
        expect(dialog).toHaveAccessibleDescription(
            /ผู้แจ้งจะแจ้งกลับใน Ticket นี้ไม่ได้อีก ถ้าไม่ปิดเอง ระบบจะปิดให้เมื่อครบ 7 วันหลังแก้ไข$/,
        );
        answer = saved({ status: "CLOSED" });
        fireEvent.click(within(dialog).getByRole("button", { name: "ยืนยันปิดงาน" }));
        await waitFor(() => expect(commands).toHaveLength(1));
        expect(commands[0]?.body).toEqual({ targetStatus: "CLOSED", expectedVersion: 4 });
        await waitFor(() => expect(reads.detail).toBe(2));
    });
});
