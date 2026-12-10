import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { PreviewStep } from "./PreviewStep";
import type { CSVEmployee } from "./types";

function employees(count: number): CSVEmployee[] {
    return Array.from({ length: count }, (_, index) => ({
        sourceRow: index + 2,
        firstName: `พนักงาน${index}`,
        lastName: "ทดสอบ",
        position: "เจ้าหน้าที่",
        department: "ADMIN",
    }));
}

function renderPreview(parsedData: CSVEmployee[], isLoading = false): ReactElement {
    return (
        <PreviewStep
            parsedData={parsedData}
            error=""
            isLoading={isLoading}
            onUpdateEmployee={vi.fn()}
            onResetUpload={vi.fn()}
            onImport={vi.fn(async () => undefined)}
        />
    );
}

function getPreviewCard(): HTMLElement {
    const card = screen.getByText("ตรวจสอบข้อมูลก่อนนำเข้า").closest<HTMLElement>("[data-slot='card']");
    if (!card) throw new Error("missing preview card");
    return card;
}

describe("PreviewStep pagination scroll", () => {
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

    it("changes page and scrolls the preview card from next and previous", () => {
        render(renderPreview(employees(60)));
        const card = getPreviewCard();
        expect(card).toHaveClass(...DASHBOARD_SCROLL_ANCHOR_CLASS.split(" "));

        fireEvent.click(screen.getByRole("button", { name: /หน้าถัดไป/ }));
        expect(screen.getByText(/หน้า 2 \//)).toBeInTheDocument();
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(card);
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });

        fireEvent.click(screen.getByRole("button", { name: /หน้าก่อน/ }));
        expect(screen.getByText(/หน้า 1 \//)).toBeInTheDocument();
        expect(scrollIntoView).toHaveBeenCalledTimes(2);
    });

    it("keeps the buttons disabled while importing and does not scroll on a data rerender", () => {
        const view = render(renderPreview(employees(60)));

        view.rerender(renderPreview(employees(61), true));

        expect(screen.getByRole("button", { name: /หน้าถัดไป/ })).toBeDisabled();
        fireEvent.click(screen.getByRole("button", { name: /หน้าถัดไป/ }));
        expect(screen.getByText(/หน้า 1 \//)).toBeInTheDocument();
        expect(scrollIntoView).not.toHaveBeenCalled();
    });
});
