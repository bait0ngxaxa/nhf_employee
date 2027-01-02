import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { StockImagePreviewSurface } from "./StockImagePreviewSurface";

function renderPreview() {
    const onClose = vi.fn();
    render(
        <StockImagePreviewSurface
            imageUrl="/shirt.jpg"
            itemName="เสื้อกิจกรรม"
            onClose={onClose}
            ariaLabel="พรีวิวรูปวัสดุ"
        />,
    );
    return onClose;
}

describe("StockImagePreviewSurface", () => {
    it("closes from the backdrop", () => {
        const onClose = renderPreview();

        const dialog = screen.getByRole("dialog", { name: "พรีวิวรูปวัสดุ" });
        fireEvent.click(dialog);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("stays open when the image or the title is clicked", () => {
        const onClose = renderPreview();

        const image = screen.getByAltText("เสื้อกิจกรรม");
        fireEvent.click(image);
        if (image.parentElement) fireEvent.click(image.parentElement);
        fireEvent.click(screen.getByText("เสื้อกิจกรรม"));
        expect(onClose).not.toHaveBeenCalled();
    });

    it("starts on the close button and closes once from it", () => {
        const onClose = renderPreview();

        expect(screen.getByRole("button", { name: "ปิดพรีวิวรูป" })).toHaveFocus();

        fireEvent.click(screen.getByRole("button", { name: "ปิดพรีวิวรูป" }));
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
