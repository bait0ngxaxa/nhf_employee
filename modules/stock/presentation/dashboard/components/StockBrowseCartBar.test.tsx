import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StockBrowseCartBar } from "./StockBrowseCartBar";
import type { BrowseCartItem } from "./stockVariant.shared";

type BarProps = ComponentProps<typeof StockBrowseCartBar>;

function createCartItem(id: number, qty: number): BrowseCartItem {
    return {
        item: { id, name: `กระดาษ A4 ${id}`, imageUrl: null },
        variant: {
            id: id * 10,
            sku: `SKU-${id}`,
            unit: "รีม",
            imageUrl: null,
            availableQuantity: 50,
            attributeValues: [],
        },
        qty,
    };
}

function createProps(overrides: Partial<BarProps> = {}): BarProps {
    return {
        items: [createCartItem(1, 4), createCartItem(2, 3)],
        cartSize: 2,
        cartCount: 7,
        projectCode: "",
        submitting: false,
        unconfirmed: false,
        canReadOwnRequests: true,
        onProjectCodeChange: vi.fn(),
        onRemove: vi.fn(),
        onChangeQuantity: vi.fn(),
        onClear: vi.fn(),
        onSubmit: vi.fn(),
        ...overrides,
    };
}

function getTrigger(): HTMLElement {
    return screen.getByRole("button", { name: /ดูตะกร้า/ });
}

function mockReducedMotion(matches: boolean): void {
    vi.stubGlobal(
        "matchMedia",
        vi.fn((query: string) => ({
            matches,
            media: query,
            onchange: null,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            addListener: vi.fn(),
            removeListener: vi.fn(),
            dispatchEvent: vi.fn(),
        })),
    );
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe("StockBrowseCartBar", () => {
    it("shows the line count in the badge and both counts in the text, without filler copy", () => {
        render(<StockBrowseCartBar {...createProps()} />);

        const trigger = getTrigger();
        expect(screen.getByTestId("stock-cart-bar-badge")).toHaveTextContent(/^2$/);
        expect(trigger).toHaveTextContent("รายการเบิก 2 รายการ");
        expect(trigger).toHaveTextContent("รวม 7 ชิ้น");
        expect(trigger).not.toHaveAttribute("aria-label");
        expect(screen.queryByText(/กดเพื่อเปิดตะกร้า/)).not.toBeInTheDocument();
    });

    it("says that the result is awaited in place of the number of pieces", () => {
        render(<StockBrowseCartBar {...createProps({ unconfirmed: true })} />);
        expect(getTrigger()).toHaveTextContent("รอยืนยันผลการส่ง");
        expect(getTrigger()).not.toHaveTextContent("รวม 7 ชิ้น");
    });

    it("opens the Sheet as a dialog named ตะกร้ารายการเบิก", () => {
        render(<StockBrowseCartBar {...createProps()} />);

        fireEvent.click(getTrigger());

        expect(
            screen.getByRole("dialog", { name: "ตะกร้ารายการเบิก" }),
        ).toBeInTheDocument();
    });

    it("starts on the title, not on the button that clears the cart, and returns to the bar", async () => {
        render(<StockBrowseCartBar {...createProps()} />);
        const trigger = getTrigger();
        trigger.focus();
        fireEvent.click(trigger);

        const title = screen.getByRole("heading", { name: "ตะกร้ารายการเบิก" });
        expect(title).toHaveFocus();
        expect(title).toHaveAttribute("tabindex", "-1");

        fireEvent.click(screen.getByRole("button", { name: "ปิดตะกร้า" }));
        await waitFor(() => expect(trigger).toHaveFocus());
    });

    it("keeps the Sheet open on Escape while submitting", () => {
        const { rerender } = render(<StockBrowseCartBar {...createProps()} />);
        fireEvent.click(getTrigger());
        rerender(<StockBrowseCartBar {...createProps({ submitting: true })} />);

        const dialog = screen.getByRole("dialog", { name: "ตะกร้ารายการเบิก" });
        fireEvent.keyDown(dialog, { key: "Escape" });

        expect(
            screen.getByRole("dialog", { name: "ตะกร้ารายการเบิก" }),
        ).toBeInTheDocument();
    });

    it("lets Escape in a quantity input revert the value without closing the Sheet", () => {
        render(<StockBrowseCartBar {...createProps()} />);
        fireEvent.click(getTrigger());

        const input = screen.getByRole("textbox", {
            name: "จำนวนที่เบิก กระดาษ A4 1 (รีม)",
        });
        input.focus();
        fireEvent.change(input, { target: { value: "9" } });
        fireEvent.keyDown(input, { key: "Escape" });

        expect(
            screen.getByRole("dialog", { name: "ตะกร้ารายการเบิก" }),
        ).toBeInTheDocument();
        expect(input).toHaveValue("4");
    });

    it("still closes the Sheet on Escape elsewhere", () => {
        render(<StockBrowseCartBar {...createProps()} />);
        fireEvent.click(getTrigger());

        fireEvent.keyDown(
            screen.getByRole("dialog", { name: "ตะกร้ารายการเบิก" }),
            { key: "Escape" },
        );

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("bumps the button only when the piece count increases", () => {
        vi.useFakeTimers();
        mockReducedMotion(false);
        const { rerender } = render(<StockBrowseCartBar {...createProps()} />);
        const trigger = getTrigger();

        expect(trigger).not.toHaveAttribute("data-bump");

        rerender(<StockBrowseCartBar {...createProps({ cartCount: 8 })} />);
        expect(trigger).toHaveAttribute("data-bump", "true");

        vi.advanceTimersByTime(100);
        expect(trigger).not.toHaveAttribute("data-bump");

        rerender(<StockBrowseCartBar {...createProps({ cartCount: 5 })} />);
        expect(trigger).not.toHaveAttribute("data-bump");
    });

    it("skips the bump when the user prefers reduced motion", () => {
        mockReducedMotion(true);
        const { rerender } = render(<StockBrowseCartBar {...createProps()} />);

        rerender(<StockBrowseCartBar {...createProps({ cartCount: 9 })} />);

        expect(getTrigger()).not.toHaveAttribute("data-bump");
    });
});
