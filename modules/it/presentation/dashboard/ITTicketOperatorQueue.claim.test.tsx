import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { allowDashboardNavigation } from "@/lib/ui/dashboard-navigation-guard";

import type { ITOperatorTicket } from "../../contracts";
import { ITTicketOperatorQueue } from "./ITTicketOperatorQueue";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const COUNTS = { unclaimed: 2, mine: 0, waitingRequester: 1, awaitingClosure: 0, active: 4 };
const AMBIGUOUS = "ยืนยันผลการรับงานไม่ได้ กำลังโหลดคิวล่าสุด";

function buildTicket(overrides: Partial<ITOperatorTicket>): ITOperatorTicket {
    const id = overrides.id ?? 19;
    return {
        id,
        type: "INCIDENT",
        title: `งานหมายเลข ${id}`,
        description: "",
        status: "OPEN",
        priority: "P2",
        triagedAt: null,
        isTriaged: false,
        triagedBy: null,
        requester: { userId: 41, displayName: "อารี ใจเย็น", departmentId: 9, departmentNameSnapshot: "การเงิน" },
        assignee: null,
        needsAssignee: !overrides.assignee,
        category: null,
        version: id,
        createdAt: "2026-12-20T05:00:00.000Z",
        updatedAt: "2026-12-21T05:00:00.000Z",
        resolvedAt: null,
        latestRequesterMessage: null,
        ...overrides,
    };
}

const tickets = [
    buildTicket({ id: 1 }),
    buildTicket({ id: 2, status: "IN_PROGRESS" }),
    buildTicket({ id: 3, status: "WAITING_REQUESTER" }),
    buildTicket({ id: 4, assignee: { userId: 51, displayName: "สมชาย ใจดี" } }),
    buildTicket({ id: 5, assignee: { userId: 77, displayName: "วิชัย ย้ายแล้ว" }, needsAssignee: true }),
    buildTicket({ id: 6, status: "CLOSED", assignee: { userId: 77, displayName: "วิชัย ย้ายแล้ว" } }),
];

const fetchMock = vi.fn<typeof fetch>();
let listRequests = 0;
let answerClaim: (response: Response | Error) => Promise<void>;

function json(payload: unknown, status = 200): Response {
    return new Response(JSON.stringify(payload), { status });
}

function claimed(id: number): Response {
    return json({
        success: true,
        changed: true,
        ticket: {
            id, version: id + 1, status: "IN_PROGRESS", priority: "P2", triagedAt: null, triagedByUserId: null,
            isTriaged: false, assignedToUserId: 51, categoryId: null, updatedAt: "2026-12-22T05:00:00.000Z",
        },
    });
}

async function renderQueue(canClaimTickets = true): Promise<void> {
    render(
        <ITTicketOperatorQueue
            embedded
            canClaimTickets={canClaimTickets}
            filters={{ status: "ALL" }}
            onFiltersChange={vi.fn()}
        />,
    );
    await screen.findByRole("table");
}

const claimButtons = (): HTMLElement[] => screen.queryAllByRole("button", { name: /^รับงาน #/ });
const tableButton = (id: number): HTMLElement =>
    within(screen.getByRole("table")).getByRole("button", { name: `รับงาน #${id} งานหมายเลข ${id}` });
const claimRequests = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");

beforeEach(() => {
    vi.clearAllMocks();
    listRequests = 0;
    fetchMock.mockReset();
    fetchMock.mockImplementation((input, init) => {
        const url = String(input);
        if (init?.method === "PATCH") {
            return new Promise((resolve, reject) => {
                answerClaim = async (response) => {
                    await act(async () => {
                        if (response instanceof Error) reject(response);
                        else resolve(response);
                    });
                };
            });
        }
        if (url.includes("/reference")) {
            return Promise.resolve(json({ success: true, categories: [], assignableOperators: [] }));
        }
        listRequests += 1;
        return Promise.resolve(json({ success: true, tickets, nextCursor: null, limit: 25, viewCounts: COUNTS }));
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(window, "alert").mockImplementation(() => undefined);
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("claiming from the IT operator queue", () => {
    it("offers actionable Tickets that need an assignee in the table and the cards, only to an eligible operator", async () => {
        await renderQueue();
        const table = screen.getByRole("table");
        expect(within(table).getAllByRole("columnheader").at(-1)).toHaveTextContent("ทำต่อ");
        expect(within(table).getByRole("rowheader")).toHaveAttribute("colspan", "5");
        expect(within(table).getAllByRole("button").map((button) => button.getAttribute("aria-label")))
            .toEqual(["รับงาน #1 งานหมายเลข 1", "รับงาน #2 งานหมายเลข 2", "รับงาน #5 งานหมายเลข 5"]);
        expect(claimButtons()).toHaveLength(6);
        // Above the title link, whose pseudo-element covers the whole card.
        for (const button of claimButtons()) expect(button).toHaveClass("relative", "min-h-11");
    });

    it("shows no column and no button when claiming is not allowed", async () => {
        await renderQueue(false);
        expect(within(screen.getByRole("table")).getAllByRole("columnheader")).toHaveLength(4);
        expect(claimButtons()).toEqual([]);
    });

    it("claims one Ticket at a time, then reloads and focuses the list heading", async () => {
        await renderQueue();
        const button = tableButton(1);
        fireEvent.click(button);
        expect(button).toHaveAttribute("aria-busy", "true");
        for (const candidate of claimButtons()) expect(candidate).toBeDisabled();
        fireEvent.click(tableButton(2));
        expect(allowDashboardNavigation()).toBe(false);
        expect(claimRequests()).toHaveLength(1);
        expect(claimRequests()[0]?.[0]).toBe("/api/it/operator/tickets/1/claim");
        expect(JSON.parse(String(claimRequests()[0]?.[1]?.body))).toEqual({ expectedVersion: 1 });

        await answerClaim(claimed(1));

        expect(toast.success).toHaveBeenCalledWith("รับงาน #1 แล้ว");
        expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
        expect(listRequests).toBe(2);
        expect(screen.getByRole("table")).toBeInTheDocument();
        expect(tableButton(2)).toBeEnabled();
        expect(allowDashboardNavigation()).toBe(true);
    });

    it("leaves focus in the search box when the operator has moved on", async () => {
        await renderQueue();
        fireEvent.click(tableButton(1));
        const search = screen.getByRole("searchbox");
        search.focus();
        await answerClaim(claimed(1));
        expect(toast.success).toHaveBeenCalledWith("รับงาน #1 แล้ว");
        expect(listRequests).toBe(2);
        expect(search).toHaveFocus();
    });

    it("shows the server's reason for a 409 and reloads", async () => {
        await renderQueue();
        fireEvent.click(tableButton(1));
        await answerClaim(json({
            success: false, code: "TICKET_ALREADY_ASSIGNED", error: "Ticket นี้มีผู้รับผิดชอบแล้ว",
        }, 409));
        expect(toast.error).toHaveBeenCalledWith("Ticket นี้มีผู้รับผิดชอบแล้ว");
        expect(listRequests).toBe(2);
        expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
        expect(claimButtons()).toHaveLength(6);
    });

    it("hides every claim button after a 403 without reloading", async () => {
        await renderQueue();
        fireEvent.click(tableButton(1));
        await answerClaim(json({ success: false }, 403));
        expect(toast.error).toHaveBeenCalledWith("บัญชีนี้บันทึกการเปลี่ยนแปลง IT Ticket ไม่ได้");
        expect(claimButtons()).toEqual([]);
        expect(listRequests).toBe(1);
        expect(screen.getByRole("heading", { level: 2 })).toHaveFocus();
    });

    it.each([
        ["a server error", () => json({}, 503)],
        ["a network error", () => new Error("offline")],
        ["an unreadable success", () => new Response("<html>", { status: 200 })],
        ["another Ticket's result", () => claimed(2)],
    ])("reports %s as unconfirmed and reloads", async (_label, response) => {
        await renderQueue();
        fireEvent.click(tableButton(1));
        await answerClaim(response());
        expect(toast.error).toHaveBeenCalledWith(AMBIGUOUS);
        expect(toast.success).not.toHaveBeenCalled();
        expect(listRequests).toBe(2);
    });
});
