import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import type { ITPresentationCapabilities } from "../../contracts";
import { ITTicketSelfService } from "./ITTicketSelfService";

const CAPABILITIES: ITPresentationCapabilities = {
    canReadOwnTickets: true,
    canReadAllTickets: false,
    canCreateOwnTickets: true,
    canCommentOwnTickets: true,
    canCommentAllTickets: false,
    canManageTickets: false,
    canReadAnalytics: false,
};

function ticket(id: number, title: string) {
    return {
        id,
        type: "INCIDENT",
        title,
        description: "รายละเอียดคำขอ",
        status: "OPEN",
        createdAt: "2026-09-25T02:00:00.000Z",
        updatedAt: "2026-09-25T02:00:00.000Z",
        resolvedAt: null,
    };
}

function listResponse(page: number): Response {
    return new Response(JSON.stringify({
        success: true,
        tickets: [ticket(page * 100, `คำขอหน้า ${page}`)],
        pagination: { page, limit: 10, total: 21, totalPages: 3 },
    }), { status: 200, headers: { "Content-Type": "application/json" } });
}

function requestedPage(input: RequestInfo | URL): number | null {
    const url = new URL(String(input), "http://localhost");
    const page = url.searchParams.get("page");
    return page === null ? null : Number(page);
}

describe("ITTicketSelfService pagination scroll", () => {
    let scrollIntoView: Mock<(arg?: boolean | ScrollIntoViewOptions) => void>;
    let fetchMock: Mock<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>;

    beforeEach(() => {
        scrollIntoView = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>();
        Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
            value: scrollIntoView,
            configurable: true,
        });
        vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
        fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
            async (input, init) => {
                if (init?.method === "POST") {
                    return new Response(JSON.stringify({ success: true, ticket: ticket(900, "คำขอใหม่") }), {
                        status: 201,
                        headers: { "Content-Type": "application/json" },
                    });
                }
                return listResponse(requestedPage(input) ?? 1);
            },
        );
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
        vi.unstubAllGlobals();
    });

    it("changes page and scrolls the ticket list section from the next control", async () => {
        render(<ITTicketSelfService capabilities={CAPABILITIES} embedded />);
        await screen.findByText(/คำขอหน้า 1/);
        const section = screen.getByRole("region", { name: "รายการคำขอ" });
        expect(section).toHaveClass(...DASHBOARD_SCROLL_ANCHOR_CLASS.split(" "));

        fireEvent.click(screen.getByRole("button", { name: "ถัดไป" }));

        expect(await screen.findByText(/คำขอหน้า 2/)).toBeInTheDocument();
        expect(requestedPage(fetchMock.mock.calls.at(-1)?.[0] ?? "")).toBe(2);
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(section);
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    });

    it("does not scroll when creating a ticket resets the list to page 1", async () => {
        render(<ITTicketSelfService capabilities={CAPABILITIES} embedded />);
        await screen.findByText(/คำขอหน้า 1/);
        fireEvent.click(screen.getByRole("button", { name: "ถัดไป" }));
        await screen.findByText(/คำขอหน้า 2/);
        scrollIntoView.mockClear();

        fireEvent.click(screen.getByRole("button", { name: "แจ้งปัญหา / ขอความช่วยเหลือ" }));
        fireEvent.change(await screen.findByLabelText("หัวข้อ"), { target: { value: "คำขอใหม่" } });
        fireEvent.change(screen.getByLabelText("รายละเอียด"), { target: { value: "รายละเอียดคำขอใหม่" } });
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอ" }));

        expect(await screen.findByRole("status")).toHaveTextContent("ส่งคำขอ #900 เรียบร้อยแล้ว");
        expect(await screen.findByText(/คำขอหน้า 1/)).toBeInTheDocument();
        await waitFor(() => expect(requestedPage(fetchMock.mock.calls.at(-1)?.[0] ?? "")).toBe(1));
        expect(scrollIntoView).not.toHaveBeenCalled();
    });
});
