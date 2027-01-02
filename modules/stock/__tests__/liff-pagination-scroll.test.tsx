import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

import { LiffStockBrowse } from "../presentation/liff/components/LiffStockBrowse";
import type { LiffStockCatalogItem, LiffStockCatalogResponse } from "../contracts/liff";

const ITEM = {
    id: 20,
    defaultVariantId: null,
    name: "ปากกาลูกลื่น",
    description: null,
    imageUrl: null,
    sku: "PEN",
    unit: "ด้าม",
    availableQuantity: 8,
    category: { id: 1, name: "เครื่องเขียน" },
    variants: [],
} satisfies LiffStockCatalogItem;

function catalogAt(page: number): LiffStockCatalogResponse {
    return { items: [ITEM], total: 36, page, limit: 12, totalPages: 3 };
}

function renderBrowse(page: number, onPageChange: (page: number) => void): ReactElement {
    return (
        <LiffStockBrowse
            catalog={catalogAt(page)}
            categories={[]}
            search=""
            categoryId={undefined}
            loading={false}
            error={null}
            cartCount={0}
            unconfirmed={false}
            cartQuantityByItemId={new Map<number, number>()}
            recentlyAddedItemId={null}
            onSearchChange={vi.fn()}
            onCategoryChange={vi.fn()}
            onPageChange={onPageChange}
            onRetry={vi.fn()}
            onAddDirect={vi.fn()}
            onChooseVariant={vi.fn()}
            onOpenCart={vi.fn()}
            canCreateRequests
        />
    );
}

describe("LiffStockBrowse pagination scroll", () => {
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    let scrollIntoView: Mock<(arg?: boolean | ScrollIntoViewOptions) => void>;

    beforeEach(() => {
        scrollIntoView = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>();
        Element.prototype.scrollIntoView = scrollIntoView;
        vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
    });

    afterEach(() => {
        Element.prototype.scrollIntoView = originalScrollIntoView;
        vi.unstubAllGlobals();
    });

    it("changes page and scrolls the browse section from the next control", () => {
        const onPageChange = vi.fn();
        render(renderBrowse(1, onPageChange));

        fireEvent.click(screen.getByRole("button", { name: "หน้าถัดไป" }));

        expect(onPageChange).toHaveBeenCalledTimes(1);
        expect(onPageChange).toHaveBeenCalledWith(2);
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(
            screen.getByRole("region", { name: "เลือกวัสดุที่ต้องการเบิก" }),
        );
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    });

    it("does not scroll when the parent changes the page", () => {
        const onPageChange = vi.fn();
        const view = render(renderBrowse(1, onPageChange));

        view.rerender(renderBrowse(2, onPageChange));

        expect(screen.getByText("หน้า 2 / 3")).toBeInTheDocument();
        expect(onPageChange).not.toHaveBeenCalled();
        expect(scrollIntoView).not.toHaveBeenCalled();
    });
});
