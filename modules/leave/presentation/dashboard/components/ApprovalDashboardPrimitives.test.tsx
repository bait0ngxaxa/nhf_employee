import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import type { LeaveApprovalPaginationMetadata } from "../hooks/useLeaveApprovals";
import { ApprovalPaginatedSection } from "./ApprovalDashboardPrimitives";

function metadataAt(currentPage: number, totalPages = 3): LeaveApprovalPaginationMetadata {
    return { currentPage, totalPages, totalItems: totalPages * 10, itemsPerPage: 10 };
}

function TwoSections({
    leftPage,
    rightPage,
    onLeftPageChange,
    onRightPageChange,
}: {
    leftPage: number;
    rightPage: number;
    onLeftPageChange: (page: number) => void;
    onRightPageChange: (page: number) => void;
}): ReactElement {
    return (
        <div className="grid xl:grid-cols-2">
            <ApprovalPaginatedSection
                metadata={metadataAt(leftPage)}
                onPageChange={onLeftPageChange}
                className="space-y-3"
            >
                <h2>ซ้าย</h2>
            </ApprovalPaginatedSection>
            <ApprovalPaginatedSection
                metadata={metadataAt(rightPage)}
                onPageChange={onRightPageChange}
                className="space-y-3"
            >
                <h2>ขวา</h2>
            </ApprovalPaginatedSection>
        </div>
    );
}

function sectionOf(heading: string): HTMLElement {
    const section = screen.getByRole("heading", { name: heading }).parentElement;
    if (!section) throw new Error(`missing section for ${heading}`);
    return section;
}

describe("ApprovalPaginatedSection", () => {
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

    it("wraps its content in an anchor with the dashboard offset and pagination last", () => {
        render(<TwoSections leftPage={1} rightPage={1} onLeftPageChange={vi.fn()} onRightPageChange={vi.fn()} />);

        const left = sectionOf("ซ้าย");
        expect(left).toHaveClass("space-y-3", ...DASHBOARD_SCROLL_ANCHOR_CLASS.split(" "));
        expect(left.lastElementChild).toContainElement(
            within(left).getByRole("navigation", { name: "การแบ่งหน้า" }),
        );
    });

    it("changes page and scrolls only its own section from next and page-number controls", () => {
        const onLeftPageChange = vi.fn();
        const onRightPageChange = vi.fn();
        render(
            <TwoSections
                leftPage={1}
                rightPage={2}
                onLeftPageChange={onLeftPageChange}
                onRightPageChange={onRightPageChange}
            />,
        );
        const right = sectionOf("ขวา");

        fireEvent.click(within(right).getByRole("button", { name: "ไปยังหน้าถัดไป" }));
        expect(onRightPageChange).toHaveBeenLastCalledWith(3);
        expect(onLeftPageChange).not.toHaveBeenCalled();
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(right);
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });

        fireEvent.click(within(right).getByRole("button", { name: "ไปยังหน้า 1" }));
        expect(onRightPageChange).toHaveBeenLastCalledWith(1);
        expect(scrollIntoView).toHaveBeenCalledTimes(2);
        expect(scrollIntoView.mock.contexts[1]).toBe(right);
    });

    it("does not scroll when the page changes without a pagination action", () => {
        const onLeftPageChange = vi.fn();
        const view = render(
            <TwoSections leftPage={1} rightPage={1} onLeftPageChange={onLeftPageChange} onRightPageChange={vi.fn()} />,
        );

        view.rerender(
            <TwoSections leftPage={3} rightPage={1} onLeftPageChange={onLeftPageChange} onRightPageChange={vi.fn()} />,
        );

        expect(within(sectionOf("ซ้าย")).getByRole("button", { name: "ไปยังหน้า 3" })).toHaveAttribute(
            "aria-current",
            "page",
        );
        expect(onLeftPageChange).not.toHaveBeenCalled();
        expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it("renders no pagination for a single page or missing metadata", () => {
        render(
            <>
                <ApprovalPaginatedSection metadata={metadataAt(1, 1)} onPageChange={vi.fn()}>
                    <h2>หน้าเดียว</h2>
                </ApprovalPaginatedSection>
                <ApprovalPaginatedSection onPageChange={vi.fn()}>
                    <h2>ยังไม่มีข้อมูล</h2>
                </ApprovalPaginatedSection>
            </>,
        );

        expect(screen.getByRole("heading", { name: "หน้าเดียว" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "ยังไม่มีข้อมูล" })).toBeInTheDocument();
        expect(screen.queryByRole("navigation", { name: "การแบ่งหน้า" })).not.toBeInTheDocument();
    });
});
