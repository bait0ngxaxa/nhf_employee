import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import { SWRConfig } from "swr";

import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { AuditLogsSection } from "./AuditLogsSection";
import type { AuditLogsResponse } from "./types";

const emptyAuditLogsResponse: AuditLogsResponse = {
    auditLogs: [],
    pagination: {
        page: 1,
        limit: 15,
        total: 0,
        pages: 0,
    },
};

describe("AuditLogsSection", () => {
    it("preserves the Dashboard presentation and initial browser request", async () => {
        const fetcher = vi.fn(
            async (_url: string): Promise<AuditLogsResponse> =>
                emptyAuditLogsResponse,
        );

        render(
            <SWRConfig value={{ fetcher, provider: () => new Map() }}>
                <AuditLogsSection />
            </SWRConfig>,
        );

        await waitFor(() => {
            expect(fetcher).toHaveBeenCalledWith(
                "/api/audit-logs?page=1&limit=15",
            );
        });

        expect(
            screen.getByRole("heading", { name: "บันทึกการใช้งาน" }),
        ).toBeInTheDocument();
        expect(screen.getByText("ประวัติการดำเนินการในระบบ")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "รีเฟรช" })).toBeInTheDocument();
        expect(screen.getByLabelText("ค้นหาในบันทึกการใช้งาน")).toBeInTheDocument();
        expect(screen.getAllByText("ไม่พบข้อมูล")).toHaveLength(2);
    });
});

describe("AuditLogViewer pagination scroll", () => {
    let scrollIntoView: Mock<(arg?: boolean | ScrollIntoViewOptions) => void>;

    // Three pages of results; the requested page is echoed back.
    const fetcher = vi.fn(async (url: string): Promise<AuditLogsResponse> => ({
        auditLogs: [],
        pagination: {
            page: Number(new URL(url, "http://localhost").searchParams.get("page") ?? "1"),
            limit: 15,
            total: 45,
            pages: 3,
        },
    }));

    function renderSection(): void {
        render(
            <SWRConfig value={{ fetcher, provider: () => new Map(), dedupingInterval: 0 }}>
                <AuditLogsSection />
            </SWRConfig>,
        );
    }

    function getCard(): HTMLElement {
        const card = screen.getByText("รายการกิจกรรม").closest<HTMLElement>("[data-slot='card']");
        if (!card) throw new Error("missing audit log card");
        return card;
    }

    beforeEach(() => {
        fetcher.mockClear();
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

    it("changes page and scrolls the activity card from next and page-number controls", async () => {
        renderSection();
        fireEvent.click(await screen.findByRole("button", { name: "ไปยังหน้าถัดไป" }));
        const card = getCard();
        expect(card).toHaveClass(...DASHBOARD_SCROLL_ANCHOR_CLASS.split(" "));
        await waitFor(() => expect(fetcher).toHaveBeenCalledWith("/api/audit-logs?page=2&limit=15"));
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(card);
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });

        fireEvent.click(await screen.findByRole("button", { name: "ไปยังหน้า 3" }));
        await waitFor(() => expect(fetcher).toHaveBeenCalledWith("/api/audit-logs?page=3&limit=15"));
        expect(scrollIntoView).toHaveBeenCalledTimes(2);
    });

    it("does not scroll when search resets the list to page 1", async () => {
        renderSection();
        fireEvent.click(await screen.findByRole("button", { name: "ไปยังหน้า 2" }));
        await waitFor(() => expect(screen.getByRole("button", { name: "ไปยังหน้า 2" })).toHaveAttribute("aria-current", "page"));
        scrollIntoView.mockClear();

        fireEvent.change(screen.getByLabelText("ค้นหาในบันทึกการใช้งาน"), { target: { value: "พนักงาน" } });

        await waitFor(() => expect(screen.getByRole("button", { name: "ไปยังหน้า 1" })).toHaveAttribute("aria-current", "page"));
        expect(scrollIntoView).not.toHaveBeenCalled();
    });
});
