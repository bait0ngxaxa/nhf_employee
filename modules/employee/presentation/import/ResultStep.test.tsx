import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";

const { downloadFailedRowsCSVMock } = vi.hoisted(() => ({
    downloadFailedRowsCSVMock: vi.fn(),
}));

vi.mock("./csv", () => ({
    downloadFailedRowsCSV: downloadFailedRowsCSVMock,
}));

import { ResultStep } from "./ResultStep";
import type { ImportResult } from "./types";

function createResult(): ImportResult {
    return {
        success: [],
        errors: Array.from({ length: 51 }, (_, index) => ({
            row: index + 2,
            data: {
                firstName: "พนักงาน" + index,
                lastName: "ทดสอบ",
                email: "employee" + index + "@thainhf.org",
                position: "เจ้าหน้าที่",
                department: "ADMIN",
            },
            error: "ข้อมูลไม่ผ่านการตรวจสอบ",
        })),
    };
}

// jsdom has neither scrollIntoView nor matchMedia; pagination scrolls its section.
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

describe("Employee import results", () => {
    it("paginates all rejected rows and exports the complete failed set", () => {
        const result = createResult();
        render(
            <ResultStep
                importResult={result}
                isRetryAttempt={false}
                onResetUpload={vi.fn()}
                onRetryFailedRows={vi.fn()}
            />,
        );

        expect(screen.getByText("นำเข้าข้อมูลไม่สำเร็จ")).toBeInTheDocument();
        expect(screen.getByText("แถว CSV ที่ 2")).toBeInTheDocument();
        expect(screen.getByText("employee0@thainhf.org")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /หน้าถัดไป/ }));
        expect(screen.getByText("แถว CSV ที่ 27")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /หน้าถัดไป/ }));
        expect(screen.getByText("แถว CSV ที่ 52")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", {
            name: "ดาวน์โหลดทุกรายการที่ไม่สำเร็จ",
        }));

        expect(downloadFailedRowsCSVMock).toHaveBeenCalledWith(result.errors);
        expect(screen.getAllByText(/51 แถวที่ไม่สำเร็จ/).length).toBeGreaterThan(0);
    });
});

describe("Employee import results pagination scroll", () => {
    function renderResult(result: ImportResult) {
        return (
            <ResultStep
                importResult={result}
                isRetryAttempt={false}
                onResetUpload={vi.fn()}
                onRetryFailedRows={vi.fn()}
            />
        );
    }

    function cardOf(title: string): HTMLElement {
        const card = screen.getByText(title).closest<HTMLElement>("[data-slot='card']");
        if (!card) throw new Error(`missing card for ${title}`);
        return card;
    }

    it("scrolls the rejected-rows card, not the summary card, from the next control", () => {
        render(renderResult(createResult()));
        const errorCard = cardOf("รายการที่นำเข้าไม่สำเร็จ");
        const summaryCard = cardOf("นำเข้าข้อมูลไม่สำเร็จ");
        expect(errorCard).not.toBe(summaryCard);
        expect(errorCard).toHaveClass(...DASHBOARD_SCROLL_ANCHOR_CLASS.split(" "));

        fireEvent.click(screen.getByRole("button", { name: /หน้าถัดไป/ }));

        expect(screen.getByText("แถว CSV ที่ 27")).toBeInTheDocument();
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(errorCard);
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    });

    it("does not scroll when the result changes without a pagination action", () => {
        const view = render(renderResult({ success: [], errors: [] }));
        expect(screen.queryByText("รายการที่นำเข้าไม่สำเร็จ")).not.toBeInTheDocument();

        view.rerender(renderResult(createResult()));

        expect(screen.getByText("รายการที่นำเข้าไม่สำเร็จ")).toBeInTheDocument();
        expect(screen.getByText("หน้า 1 / 3")).toBeInTheDocument();
        expect(scrollIntoView).not.toHaveBeenCalled();
    });
});
