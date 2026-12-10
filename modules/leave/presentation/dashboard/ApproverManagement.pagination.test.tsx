import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { ApproverManagement } from "./ApproverManagement";

// 30 employees with 25 per page give two pages.
const EMPLOYEES = Array.from({ length: 30 }, (_, index) => ({
    id: index + 1,
    firstName: `พนักงาน${index + 1}`,
    lastName: "ทดสอบ",
    nickname: null,
    email: `employee-${index + 1}@example.test`,
    position: "Staff",
    managerId: null,
    canApproveLeave: false,
    dept: null,
}));

vi.mock("./api", () => ({ saveApproverAssignments: vi.fn(), fetchApproverEmployees: vi.fn() }));
vi.mock("swr", () => ({
    default: () => ({ data: EMPLOYEES, isLoading: false, error: null, mutate: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

function getCard(): HTMLElement {
    const card = screen.getByText("กำหนดผู้อนุมัติ").closest<HTMLElement>("[data-slot='card']");
    if (!card) throw new Error("missing approver card");
    return card;
}

describe("ApproverManagement pagination scroll", () => {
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

    it("changes page and scrolls the approver card from the next control", () => {
        render(<ApproverManagement />);
        const card = getCard();
        expect(card).toHaveClass(...DASHBOARD_SCROLL_ANCHOR_CLASS.split(" "));

        fireEvent.click(screen.getByRole("button", { name: "ไปยังหน้าถัดไป" }));

        expect(screen.getByRole("button", { name: "ไปยังหน้า 2" })).toHaveAttribute("aria-current", "page");
        expect(screen.getByRole("combobox", { name: "เลือกผู้อนุมัติสำหรับ พนักงาน26 ทดสอบ" })).toBeInTheDocument();
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(card);
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    });

    it("does not scroll when search resets the list to page 1", () => {
        render(<ApproverManagement />);
        fireEvent.click(screen.getByRole("button", { name: "ไปยังหน้า 2" }));
        scrollIntoView.mockClear();

        fireEvent.change(screen.getByRole("textbox", { name: "ค้นหาพนักงาน" }), {
            target: { value: "พนักงาน1" },
        });

        expect(screen.getByRole("combobox", { name: "เลือกผู้อนุมัติสำหรับ พนักงาน1 ทดสอบ" })).toBeInTheDocument();
        expect(screen.queryByRole("navigation", { name: "การแบ่งหน้า" })).not.toBeInTheDocument();
        expect(scrollIntoView).not.toHaveBeenCalled();
    });
});
