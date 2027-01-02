import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LiffStockCart } from "../presentation/liff/components/LiffStockCart";

const ITEM = {
    item: { id: 10, name: "เสื้อกิจกรรม", imageUrl: null },
    variant: { id: 101, sku: "SHIRT-S", unit: "ตัว", imageUrl: null, availableQuantity: 5, attributeValues: [] },
    qty: 2,
};
const CLEAR_ALL = "ล้างตะกร้าทั้งหมด";
const onClear = vi.fn();
const onOpenChange = vi.fn();

function Cart({ unconfirmed = false, canReadOwnRequests = true }: {
    unconfirmed?: boolean;
    canReadOwnRequests?: boolean;
}): ReactElement {
    const [items, setItems] = useState([ITEM]);
    const [projectCode, setProjectCode] = useState("NHF-2570");
    return (
        <LiffStockCart
            open
            items={items}
            totalQuantity={items.length * 2}
            projectCode={projectCode}
            submitting={false}
            unconfirmed={unconfirmed && items.length > 0}
            canReadOwnRequests={canReadOwnRequests}
            onOpenChange={onOpenChange}
            onProjectCodeChange={setProjectCode}
            onChangeQuantity={vi.fn()}
            onRemove={vi.fn()}
            onClear={() => {
                onClear();
                setItems([]);
                setProjectCode("");
            }}
            onSubmit={vi.fn()}
            canCreateRequests
        />
    );
}

const button = (name: string): HTMLElement => screen.getByRole("button", { name });
const cartTitle = (): HTMLElement => screen.getByRole("heading", { name: "ตะกร้าเบิกวัสดุ" });
const question = (): HTMLElement | null => screen.queryByRole("dialog", { name: "ล้างตะกร้า?" });
/** A real press focuses the button; fireEvent does not. */
async function press(name: string): Promise<void> {
    await act(async () => {
        button(name).focus();
        fireEvent.click(button(name));
    });
}
const expectFullCart = (): void => {
    expect(question()).not.toBeInTheDocument();
    expect(screen.getByText("เสื้อกิจกรรม")).toBeInTheDocument();
    expect(screen.getByLabelText("ชื่อย่อโครงการ")).toHaveValue("NHF-2570");
    expect(onClear).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
};

describe("clearing the LIFF Stock cart", () => {
    it("opens the cart with the focus on its title", () => {
        render(<Cart />);
        expect(cartTitle()).toHaveFocus();
    });

    it("asks first, with the focus away from the button that clears", async () => {
        vi.clearAllMocks();
        render(<Cart />);
        await press(CLEAR_ALL);
        expect(question()).toHaveTextContent("ลบทั้ง 1 รายการและชื่อย่อโครงการออกจากตะกร้า ย้อนกลับไม่ได้");
        expect(button("ไม่ล้าง")).toHaveFocus();
        expect(onClear).not.toHaveBeenCalled();
    });

    it.each([
        ["ไม่ล้าง", () => press("ไม่ล้าง")],
        ["Escape", async () => { fireEvent.keyDown(button("ไม่ล้าง"), { key: "Escape" }); }],
        ["a press outside", async () => {
            const overlay = [...document.querySelectorAll('[data-slot="dialog-overlay"]')].at(-1);
            if (!overlay) throw new Error("Expected the overlay");
            await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
            fireEvent.pointerDown(overlay, { button: 0, pointerType: "mouse" });
        }],
    ])("keeps the open cart and everything in it after %s", async (_name, leave) => {
        vi.clearAllMocks();
        render(<Cart />);
        await press(CLEAR_ALL);
        await leave();
        expectFullCart();
        await waitFor(() => expect(button(CLEAR_ALL)).toHaveFocus());
    });

    it("clears after the second press and keeps the empty cart open with the focus on its title", async () => {
        vi.clearAllMocks();
        render(<Cart />);
        await press(CLEAR_ALL);
        await press("ล้างตะกร้า");
        expect(onClear).toHaveBeenCalledOnce();
        expect(onOpenChange).not.toHaveBeenCalled();
        expect(screen.getByText("ยังไม่มีวัสดุในตะกร้า")).toBeInTheDocument();
        await waitFor(() => expect(cartTitle()).toHaveFocus());
    });
});

describe("clearing a LIFF cart whose result is unknown", () => {
    const unknownQuestion = (): HTMLElement =>
        screen.getByRole("alertdialog", { name: "ยังไม่รู้ผลการส่งคำขอเบิก" });

    beforeEach(() => vi.clearAllMocks());

    it("asks another question, starts on the way back and keeps the cart", async () => {
        render(<Cart unconfirmed />);
        await press(CLEAR_ALL);
        expect(unknownQuestion()).toHaveTextContent(
            'คำขออาจถูกส่งแล้ว หากล้างตะกร้าจะยืนยันผลไม่ได้อีก กรุณาดูใน "คำขอของฉัน" ก่อนเบิกรายการเดิมอีกครั้ง',
        );
        expect(question()).not.toBeInTheDocument();
        expect(button("กลับไปยืนยันผล")).toHaveFocus();
        await press("กลับไปยืนยันผล");
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
        expectFullCart();
        await waitFor(() => expect(button(CLEAR_ALL)).toHaveFocus());
    });

    it("sends an account that cannot read its own requests to the staff", async () => {
        render(<Cart unconfirmed canReadOwnRequests={false} />);
        await press(CLEAR_ALL);
        expect(unknownQuestion()).toHaveTextContent(
            "คำขออาจถูกส่งแล้ว หากล้างตะกร้าจะยืนยันผลไม่ได้อีก กรุณาสอบถามเจ้าหน้าที่พัสดุก่อนเบิกรายการเดิมอีกครั้ง",
        );
    });

    it("clears after the second press with the focus on the title", async () => {
        render(<Cart unconfirmed />);
        await press(CLEAR_ALL);
        await press("ล้างตะกร้า");
        expect(onClear).toHaveBeenCalledOnce();
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
        expect(question()).not.toBeInTheDocument();
        await waitFor(() => expect(cartTitle()).toHaveFocus());
    });
});
