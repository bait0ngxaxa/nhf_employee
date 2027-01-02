import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { StockItem, StockItemVariant } from "../context/types";
import { StockBrowseGrid } from "./StockBrowseGrid";

function createVariant(id: number): StockItemVariant {
    return {
        id,
        stockItemId: 1,
        sku: `SHIRT-${id}`,
        unit: "ตัว",
        quantity: 5,
        reservedQuantity: 0,
        availableQuantity: 5,
        minStock: 0,
        imageUrl: null,
        isActive: true,
        attributeValues: [{
            attributeValue: { id, value: `${id}`, attribute: { id: 1, name: "ขนาด" } },
        }],
    };
}

function createItem(overrides: Partial<StockItem> = {}): StockItem {
    return {
        id: 1,
        name: "เสื้อกิจกรรม",
        description: null,
        imageUrl: "/shirt.jpg",
        sku: "SHIRT",
        unit: "ตัว",
        quantity: 10,
        reservedQuantity: 0,
        availableQuantity: 10,
        minStock: 0,
        categoryId: 1,
        defaultVariantId: 1,
        isActive: true,
        category: { id: 1, name: "กิจกรรม" },
        variants: [createVariant(1)],
        ...overrides,
    };
}

function renderCard(item: StockItem, inCart = 0) {
    const onAddDirect = vi.fn();
    const onOpenVariantPicker = vi.fn();
    const view = render(
        <StockBrowseGrid
            items={[item]}
            cartQuantityByItemId={new Map([[item.id, inCart]])}
            onAddDirect={onAddDirect}
            onOpenVariantPicker={onOpenVariantPicker}
            recentlyAddedItemId={null}
            canCreateRequests
        />,
    );
    return { ...view, onAddDirect, onOpenVariantPicker };
}

describe("StockBrowseGrid card", () => {
    it("keeps the category readable outside the labelled image button", () => {
        renderCard(createItem());

        const previewButton = screen.getByRole("button", { name: "ดูรูป เสื้อกิจกรรม แบบพรีวิว" });
        expect(previewButton).not.toContainElement(screen.getByText("กิจกรรม"));
        expect(previewButton.querySelector(".lucide-zoom-in")).toBeInTheDocument();
    });

    it("opens the preview from the image and closes it with Escape", async () => {
        renderCard(createItem());

        const imageButton = screen.getByRole("button", { name: "ดูรูป เสื้อกิจกรรม แบบพรีวิว" });
        imageButton.focus();
        fireEvent.click(imageButton);
        expect(screen.getByRole("dialog", { name: "พรีวิวรูป เสื้อกิจกรรม" })).toBeInTheDocument();
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        await waitFor(() => expect(imageButton).toHaveFocus());
    });

    it("shows the category and a package icon without an image button when there is no image", () => {
        const { container } = renderCard(createItem({ imageUrl: null }));

        expect(screen.getByText("กิจกรรม")).toBeInTheDocument();
        expect(container.querySelector(".lucide-package")).toBeInTheDocument();
        expect(container.querySelector(".lucide-zoom-in")).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /แบบพรีวิว/ })).not.toBeInTheDocument();
    });

    it("shows the variant count and opens the picker for an item with selectable variants", () => {
        const item = createItem({ variants: [createVariant(1), createVariant(2)] });
        const { onAddDirect, onOpenVariantPicker } = renderCard(item);

        expect(screen.getByText("มี 2 ตัวเลือก")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "เลือกแล้วเพิ่ม" }));
        expect(onOpenVariantPicker).toHaveBeenCalledWith(item);
        expect(onAddDirect).not.toHaveBeenCalled();
    });

    it("shows the attribute summary and adds directly for a single variant", () => {
        const item = createItem();
        const { onAddDirect } = renderCard(item, 3);

        expect(screen.getByText("ขนาด: 1")).toBeInTheDocument();
        expect(screen.queryByText(/ตัวเลือก$/)).not.toBeInTheDocument();
        expect(screen.getByText("อยู่ในรายการเบิกแล้ว 3 ตัว")).toBeInTheDocument();
        const addButton = screen.getByRole("button", { name: "เพิ่มรายการ" });
        expect(addButton.querySelector(".lucide-plus")).toBeInTheDocument();
        fireEvent.click(addButton);
        expect(onAddDirect).toHaveBeenCalledWith(item);
    });

    it("shows no icon on the disabled out-of-stock button", () => {
        renderCard(createItem({ availableQuantity: 0 }));

        const button = screen.getByRole("button", { name: "วัสดุหมด" });
        expect(button).toBeDisabled();
        expect(button.querySelector("svg")).not.toBeInTheDocument();
    });

    it("shows the reserved quantity only when it is above zero", () => {
        const { unmount } = renderCard(createItem({ reservedQuantity: 2 }));
        expect(screen.getByText("รอจ่าย 2 ตัว")).toBeInTheDocument();
        unmount();

        renderCard(createItem());
        expect(screen.queryByText(/รอจ่าย/)).not.toBeInTheDocument();
    });
});
