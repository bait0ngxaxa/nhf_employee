import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    search: "",
    push: vi.fn(),
    replace: vi.fn(),
    queueProps: vi.fn(),
    queueMounts: vi.fn(),
    analyticsProps: vi.fn(),
}));

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
    usePathname: () => "/dashboard/it",
    useSearchParams: () => new URLSearchParams(mocks.search),
}));
vi.mock("./ITTicketSelfService", () => ({
    ITTicketSelfService: () => <div>เนื้อหา คำขอของฉัน</div>,
}));
vi.mock("./ITTicketOperatorQueue", () => ({
    ITTicketOperatorQueue: (props: {
        onFiltersChange: (next: unknown, history: "push" | "replace") => void;
    }) => {
        mocks.queueProps(props);
        useEffect(() => {
            mocks.queueMounts();
        }, []);
        return (
            <div>
                เนื้อหาคิวงาน IT
                <button type="button" onClick={() => props.onFiltersChange({ status: "HISTORY", priority: "P1" }, "push")}>
                    เปลี่ยนมุมมอง
                </button>
                <button type="button" onClick={() => props.onFiltersChange({ status: "ACTIVE", search: "จอ" }, "replace")}>
                    พิมพ์ค้นหา
                </button>
            </div>
        );
    },
}));
vi.mock("./ITAnalyticsDashboard", () => ({
    ITAnalyticsDashboard: (props: { onReportStateChange?: (state: unknown) => void }) => {
        mocks.analyticsProps(props);
        return (
            <button type="button" onClick={() => props.onReportStateChange?.({
                period: "7D",
                type: "INCIDENT",
                category: null,
            })}>
                เนื้อหารายงาน
            </button>
        );
    },
}));

const originalMatchMedia = window.matchMedia;
const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;

import { IT_DASHBOARD_TABS } from "@/lib/ssot/routes";
import type { ITPresentationCapabilities } from "../../contracts";
import { ITWorkspace } from "./ITWorkspace";

const none: ITPresentationCapabilities = {
    canReadOwnTickets: false,
    canReadAllTickets: false,
    canCreateOwnTickets: false,
    canCommentOwnTickets: false,
    canCommentAllTickets: false,
    canManageTickets: false,
    canReadAnalytics: false,
};

beforeEach(() => {
    mocks.search = "";
    mocks.push.mockReset();
    mocks.replace.mockReset();
    mocks.queueProps.mockReset();
    mocks.queueMounts.mockReset();
    mocks.analyticsProps.mockReset();
    Object.defineProperty(window, "matchMedia", {
        configurable: true,
        value: () => ({
            matches: false,
            media: "",
            onchange: null,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(() => false),
        } satisfies MediaQueryList),
    });
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
        configurable: true,
        value: vi.fn(),
    });
});

afterEach(() => {
    if (originalMatchMedia) {
        Object.defineProperty(window, "matchMedia", { configurable: true, value: originalMatchMedia });
    } else {
        Reflect.deleteProperty(window, "matchMedia");
    }
    if (originalScrollIntoView) {
        Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
            configurable: true,
            value: originalScrollIntoView,
        });
    } else {
        Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    }
});

describe("IT unified workspace presentation", () => {
    const originalUrl = window.location.href;

    afterEach(() => {
        vi.restoreAllMocks();
        window.history.replaceState(null, "", originalUrl);
    });

    it("renders the requester tab and safely replaces an inaccessible requested tab", async () => {
        mocks.search = "itTab=queue";
        render(<ITWorkspace capabilities={{ ...none, canReadOwnTickets: true }} />);

        expect(screen.getByRole("tab", { name: "คำขอของฉัน" })).toHaveAttribute(
            "data-state",
            "active",
        );
        expect(screen.queryByRole("tab", { name: "คิวงาน IT" })).not.toBeInTheDocument();
        expect(screen.queryByRole("tab", { name: "รายงาน" })).not.toBeInTheDocument();
        expect(await screen.findByText("เนื้อหา คำขอของฉัน")).toBeInTheDocument();
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(
            "/dashboard/it?itTab=my-tickets",
            { scroll: false },
        ));
    });

    it("keeps an operator-only actor in the queue surface", async () => {
        mocks.search = "itTab=analytics";
        render(<ITWorkspace capabilities={{ ...none, canReadAllTickets: true }} />);

        expect(screen.getByRole("tab", { name: "คิวงาน IT" })).toHaveAttribute(
            "data-state",
            "active",
        );
        expect(screen.queryByRole("tab", { name: "คำขอของฉัน" })).not.toBeInTheDocument();
        expect(screen.queryByRole("tab", { name: "รายงาน" })).not.toBeInTheDocument();
        expect(await screen.findByText("เนื้อหาคิวงาน IT")).toBeInTheDocument();
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(
            "/dashboard/it?itTab=queue",
            { scroll: false },
        ));
    });

    it.each([
        { canManageTickets: true, canCommentAllTickets: true, canClaimTickets: true },
        { canManageTickets: true, canCommentAllTickets: false, canClaimTickets: false },
        { canManageTickets: false, canCommentAllTickets: true, canClaimTickets: false },
    ])("lets the queue claim only with manage and comment ALL: %o", ({ canClaimTickets, ...granted }) => {
        render(<ITWorkspace capabilities={{ ...none, canReadAllTickets: true, ...granted }} />);
        expect(mocks.queueProps).toHaveBeenLastCalledWith(expect.objectContaining({ canClaimTickets }));
    });

    it("shows all entitled tabs and pushes canonical URL state when switching", () => {
        mocks.search = `itTab=${IT_DASHBOARD_TABS.myTickets}`;
        render(<ITWorkspace capabilities={{
            ...none,
            canCreateOwnTickets: true,
            canReadAllTickets: true,
            canReadAnalytics: true,
        }} />);

        expect(screen.getByRole("tab", { name: "คำขอของฉัน" })).toBeInTheDocument();
        expect(screen.getByRole("tab", { name: "คิวงาน IT" })).toBeInTheDocument();
        expect(screen.getByRole("tab", { name: "รายงาน" })).toBeInTheDocument();
        fireEvent.mouseDown(screen.getByRole("tab", { name: "คิวงาน IT" }), {
            button: 0,
            ctrlKey: false,
        });
        expect(mocks.push).toHaveBeenCalledWith(
            "/dashboard/it?itTab=queue",
            { scroll: false },
        );
    });

    it("passes validated report URL state and queue-link permission to analytics, and writes changes back", async () => {
        mocks.search = "itTab=analytics&reportPeriod=90D&reportCategory=uncategorized&reportType=bogus";
        render(<ITWorkspace capabilities={{ ...none, canReadAnalytics: true, canReadAllTickets: true }} />);

        fireEvent.click(await screen.findByRole("button", { name: "เนื้อหารายงาน" }));
        expect(mocks.analyticsProps).toHaveBeenLastCalledWith(expect.objectContaining({
            embedded: true,
            canOpenOperatorQueue: true,
            reportState: { period: "90D", type: null, category: "uncategorized" },
        }));
        expect(mocks.push).toHaveBeenCalledWith(
            "/dashboard/it?itTab=analytics&reportPeriod=7D&reportType=INCIDENT",
            { scroll: false },
        );
    });

    it("does not offer queue links to analytics-only viewers", async () => {
        mocks.search = "itTab=analytics";
        render(<ITWorkspace capabilities={{ ...none, canReadAnalytics: true }} />);

        await screen.findByRole("button", { name: "เนื้อหารายงาน" });
        expect(mocks.analyticsProps).toHaveBeenLastCalledWith(expect.objectContaining({
            canOpenOperatorQueue: false,
        }));
    });

    it("opens the queue with filters from an analytics drill-down link", async () => {
        mocks.search = "itTab=queue&queueStatus=ACTIVE&queuePriority=P0&queueType=INCIDENT&queueCategory=4";
        render(<ITWorkspace capabilities={{ ...none, canReadAllTickets: true, canReadAnalytics: true }} />);

        expect(await screen.findByText("เนื้อหาคิวงาน IT")).toBeInTheDocument();
        expect(mocks.queueProps).toHaveBeenLastCalledWith(expect.objectContaining({
            embedded: true,
            filters: { status: "ACTIVE", priority: "P0", type: "INCIDENT", categoryId: 4 },
        }));
    });

    it("writes only the queue keys: push for a view or select change, replace for typing", async () => {
        const pushState = vi.spyOn(window.history, "pushState");
        const replaceState = vi.spyOn(window.history, "replaceState");
        mocks.search = "itTab=queue&reportPeriod=90D&queueStatus=ACTIVE&queueType=INCIDENT&queueSearch=old";
        render(<ITWorkspace capabilities={{ ...none, canReadAllTickets: true, canReadAnalytics: true }} />);

        fireEvent.click(await screen.findByRole("button", { name: "เปลี่ยนมุมมอง" }));
        expect(replaceState).not.toHaveBeenCalled();
        expect(pushState).toHaveBeenCalledExactlyOnceWith(
            null,
            "",
            "/dashboard/it?itTab=queue&reportPeriod=90D&queueStatus=HISTORY&queuePriority=P1",
        );

        pushState.mockClear();
        fireEvent.click(screen.getByRole("button", { name: "พิมพ์ค้นหา" }));
        expect(pushState).not.toHaveBeenCalled();
        expect(replaceState).toHaveBeenCalledExactlyOnceWith(
            null,
            "",
            `/dashboard/it?itTab=queue&reportPeriod=90D&queueStatus=ACTIVE&queueSearch=${encodeURIComponent("จอ")}`,
        );
        // A router navigation would re-render the page on the server first.
        expect(mocks.push).not.toHaveBeenCalled();
        expect(mocks.replace).not.toHaveBeenCalled();
    });

    it("keeps the queue mounted when its URL filters change", async () => {
        const capabilities = { ...none, canReadAllTickets: true };
        mocks.search = "itTab=queue";
        const { rerender } = render(<ITWorkspace capabilities={capabilities} />);
        await screen.findByText("เนื้อหาคิวงาน IT");

        mocks.search = "itTab=queue&queueStatus=RESOLVED";
        rerender(<ITWorkspace capabilities={capabilities} />);
        expect(mocks.queueProps).toHaveBeenLastCalledWith(expect.objectContaining({
            filters: { status: "RESOLVED" },
        }));
        expect(mocks.queueMounts).toHaveBeenCalledOnce();
    });
});
