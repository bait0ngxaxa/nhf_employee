import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { StockVariantPickerDialog } from "./StockVariantPickerDialog";
import type { StockItem, StockItemVariant } from "../context/types";

function createVariant(id: number, sku: string, availableQuantity: number, stockItemId = 10): StockItemVariant {
    return {
        id,
        stockItemId,
        sku,
        unit: "ตัว",
        quantity: availableQuantity,
        reservedQuantity: 0,
        availableQuantity,
        minStock: 0,
        imageUrl: `/stock-${id}.jpg`,
        isActive: true,
        attributeValues: [{
            attributeValue: {
                id,
                value: sku.slice(-1),
                attribute: { id: 1, name: "ขนาด" },
            },
        }],
    };
}

function createItem(id: number, name: string, variants = [
    createVariant(101, "SHIRT-S", 2),
    createVariant(102, "SHIRT-M", 3),
]): StockItem {
    return {
        id,
        name,
        description: null,
        imageUrl: `/item-${id}.jpg`,
        sku: `ITEM-${id}`,
        unit: "ตัว",
        quantity: variants.reduce((total, variant) => total + variant.availableQuantity, 0),
        reservedQuantity: 0,
        availableQuantity: variants.reduce((total, variant) => total + variant.availableQuantity, 0),
        minStock: 0,
        categoryId: 1,
        defaultVariantId: variants[1]?.id ?? variants[0]?.id ?? null,
        isActive: true,
        category: { id: 1, name: "กิจกรรม" },
        variants,
    };
}

describe("StockVariantPickerDialog", () => {
    it("isolates picker sessions while preserving same-item drafts and preview behavior", () => {
        const item = createItem(10, "เสื้อกิจกรรม");
        const otherItem = createItem(11, "กระเป๋ากิจกรรม", [
            createVariant(201, "BAG-B", 1, 11),
        ]);
        const onConfirm = vi.fn();
        const onClose = vi.fn();
        const view = render(
            <StockVariantPickerDialog
                item={item}
                open
                onClose={onClose}
                onConfirm={onConfirm}
            />,
        );

        expect(screen.getByText("เลือกแล้ว 0 รายการ")).toBeInTheDocument();
        expect(screen.getByAltText("เสื้อกิจกรรม")).toHaveAttribute(
            "src",
            "/stock-102.jpg",
        );
        fireEvent.click(screen.getByRole("button", { name: "เพิ่มจำนวน ขนาด: S" }));
        expect(screen.getByText("เลือกแล้ว 1 รายการ")).toBeInTheDocument();

        view.rerender(
            <StockVariantPickerDialog
                item={{ ...item, variants: [...(item.variants ?? [])] }}
                open
                onClose={onClose}
                onConfirm={onConfirm}
            />,
        );
        expect(screen.getByText("เลือกแล้ว 1 รายการ")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "ดูรูป เสื้อกิจกรรม แบบพรีวิว" }));
        expect(screen.getByRole("dialog", { name: "พรีวิวรูปวัสดุ" })).toBeInTheDocument();
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByRole("dialog", { name: "พรีวิวรูปวัสดุ" })).not.toBeInTheDocument();
        expect(screen.getByRole("dialog", { name: "เลือกรายการย่อยสำหรับเบิก" })).toBeInTheDocument();

        view.rerender(
            <StockVariantPickerDialog
                item={otherItem}
                open
                onClose={onClose}
                onConfirm={onConfirm}
            />,
        );
        expect(screen.getByText("กระเป๋ากิจกรรม")).toBeInTheDocument();
        expect(screen.getByText("เลือกแล้ว 0 รายการ")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "เพิ่มจำนวน ขนาด: B" }));
        fireEvent.click(screen.getByRole("button", { name: "เพิ่ม 1 รายการ (1 ชิ้น)" }));
        expect(onConfirm).toHaveBeenCalledWith([{
            variant: otherItem.variants?.[0],
            quantity: 1,
        }]);

        view.rerender(
            <StockVariantPickerDialog
                item={null}
                open={false}
                onClose={onClose}
                onConfirm={onConfirm}
            />,
        );
        view.rerender(
            <StockVariantPickerDialog
                item={item}
                open
                onClose={onClose}
                onConfirm={onConfirm}
            />,
        );
        expect(screen.getByText("เลือกแล้ว 0 รายการ")).toBeInTheDocument();
    });

    it("updates the selection chips from the select and quantity buttons", () => {
        render(
            <StockVariantPickerDialog
                item={createItem(10, "เสื้อกิจกรรม")}
                open
                onClose={vi.fn()}
                onConfirm={vi.fn()}
            />,
        );
        expect(screen.getByText("รวม 0 ชิ้น")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "เลือก ขนาด: S" }));
        expect(screen.getByText("เลือกแล้ว 1 รายการ")).toBeInTheDocument();
        expect(screen.getByText("รวม 1 ชิ้น")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "เลือก ขนาด: S" })).not.toBeInTheDocument();

        const increase = screen.getByRole("button", { name: "เพิ่มจำนวน ขนาด: M" });
        fireEvent.click(increase);
        fireEvent.click(increase);
        expect(screen.getByText("เลือกแล้ว 2 รายการ")).toBeInTheDocument();
        expect(screen.getByText("รวม 3 ชิ้น")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "ลดจำนวน ขนาด: S" }));
        expect(screen.getByText("เลือกแล้ว 1 รายการ")).toBeInTheDocument();
        expect(screen.getByText("รวม 2 ชิ้น")).toBeInTheDocument();
    });

    it("focuses a variant on row click and keeps an out-of-stock row at full opacity", () => {
        render(
            <StockVariantPickerDialog
                item={createItem(10, "เสื้อกิจกรรม", [
                    createVariant(101, "SHIRT-S", 0),
                    createVariant(102, "SHIRT-M", 3),
                ])}
                open
                onClose={vi.fn()}
                onConfirm={vi.fn()}
            />,
        );

        const label = screen.getByRole("button", { name: "ดูรูปและรายละเอียด ขนาด: S" });
        const row = label.closest(".rounded-xl.border");
        expect(row).toHaveTextContent("สินค้าหมดชั่วคราว");
        expect(row?.className).not.toMatch(/(^|\s)opacity-/);
        expect(screen.queryByRole("button", { name: "เลือก ขนาด: S" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "เพิ่มจำนวน ขนาด: S" })).toBeDisabled();

        fireEvent.click(screen.getByText("SKU: SHIRT-S"));
        expect(screen.getByAltText("เสื้อกิจกรรม")).toHaveAttribute("src", "/stock-101.jpg");
        expect(screen.getByText("เลือกแล้ว 0 รายการ")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "เพิ่ม 0 รายการ (0 ชิ้น)" })).toBeDisabled();
    });

    describe("image preview inside the dialog", () => {
        async function renderWithPreview() {
            const onClose = vi.fn();
            render(
                <StockVariantPickerDialog
                    item={createItem(10, "เสื้อกิจกรรม")}
                    open
                    onClose={onClose}
                    onConfirm={vi.fn()}
                />,
            );
            fireEvent.click(screen.getByRole("button", { name: "เพิ่มจำนวน ขนาด: S" }));
            const imageButton = screen.getByRole("button", { name: "ดูรูป เสื้อกิจกรรม แบบพรีวิว" });
            imageButton.focus();
            fireEvent.click(imageButton);
            // Radix attaches its outside pointerdown listener in a timeout.
            await new Promise((resolve) => setTimeout(resolve, 0));
            return { onClose, imageButton, preview: screen.getByRole("dialog", { name: "พรีวิวรูปวัสดุ" }) };
        }

        function press(target: Element, pointerType = "mouse"): void {
            fireEvent.pointerDown(target, { pointerType });
            fireEvent.click(target);
        }

        it("stays open when its image is pressed", async () => {
            const { onClose, preview } = await renderWithPreview();

            press(within(preview).getByAltText("เสื้อกิจกรรม"));

            expect(preview).toBeInTheDocument();
            expect(onClose).not.toHaveBeenCalled();
        });

        it.each(["mouse", "touch"])("closes alone when its backdrop is pressed by %s", async (pointerType) => {
            const { onClose, imageButton, preview } = await renderWithPreview();

            press(preview, pointerType);

            expect(preview).not.toBeInTheDocument();
            expect(onClose).not.toHaveBeenCalled();
            expect(screen.getByText("เลือกแล้ว 1 รายการ")).toBeInTheDocument();
            await waitFor(() => expect(imageButton).toHaveFocus());
        });

        it("keeps the focus on its close button, which closes only the preview", async () => {
            const { onClose, preview } = await renderWithPreview();
            const close = within(preview).getByRole("button", { name: "ปิดพรีวิวรูป" });
            expect(close).toHaveFocus();

            expect(fireEvent.keyDown(close, { key: "Tab" })).toBe(false);
            expect(close).toHaveFocus();
            screen.getByRole("button", { name: "ยกเลิก", hidden: true }).focus();
            expect(close).toHaveFocus();

            fireEvent.click(close);
            expect(preview).not.toBeInTheDocument();
            expect(onClose).not.toHaveBeenCalled();
            expect(screen.getByText("เลือกแล้ว 1 รายการ")).toBeInTheDocument();
        });

        it("closes the preview on the first Escape and the dialog on the second", async () => {
            const { onClose, preview } = await renderWithPreview();

            fireEvent.keyDown(document, { key: "Escape" });
            expect(preview).not.toBeInTheDocument();
            expect(onClose).not.toHaveBeenCalled();

            fireEvent.keyDown(document, { key: "Escape" });
            expect(onClose).toHaveBeenCalledTimes(1);
        });
    });
});
