import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps, ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { Sheet, SheetContent } from "@/components/ui/sheet";
import { StockBrowseCartPanel } from "./StockBrowseCartPanel";
import type { BrowseCartItem } from "./stockVariant.shared";

type PanelProps = ComponentProps<typeof StockBrowseCartPanel>;

function createCartItem(
    overrides: {
        id?: number;
        name?: string;
        qty?: number;
        available?: number;
        imageUrl?: string | null;
        withAttributes?: boolean;
    } = {},
): BrowseCartItem {
    const id = overrides.id ?? 1;
    return {
        item: {
            id,
            name: overrides.name ?? "เสื้อกิจกรรม",
            imageUrl: overrides.imageUrl ?? null,
        },
        variant: {
            id: id * 10,
            sku: `SHIRT-${id}`,
            unit: "ตัว",
            imageUrl: null,
            availableQuantity: overrides.available ?? 40,
            attributeValues:
                overrides.withAttributes === false
                    ? []
                    : [
                          {
                              attributeValue: {
                                  value: "L",
                                  attribute: { name: "ขนาด" },
                              },
                          },
                      ],
        },
        qty: overrides.qty ?? 12,
    };
}

const DISPLAY_NAME = "เสื้อกิจกรรม • ขนาด: L";

function createProps(overrides: Partial<PanelProps> = {}): PanelProps {
    return {
        items: [createCartItem()],
        cartSize: 1,
        cartCount: 12,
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

function StockBrowseCartPanelInSheet(props: PanelProps): ReactElement {
    return (
        <Sheet open>
            <SheetContent closeButtonLabel="ปิดตะกร้า">
                <StockBrowseCartPanel {...props} />
            </SheetContent>
        </Sheet>
    );
}

function renderPanel(props: PanelProps): ReturnType<typeof render> {
    return render(<StockBrowseCartPanelInSheet {...props} />);
}

function getSubmitButton(): HTMLElement {
    return screen.getByRole("button", { name: /ยืนยันการเบิก/ });
}

function getProjectCodeInput(): HTMLElement {
    return screen.getByRole("textbox", { name: "ชื่อย่อโครงการ" });
}

function getQuantityInput(): HTMLInputElement {
    return screen.getByRole("textbox", {
        name: `จำนวนที่เบิก ${DISPLAY_NAME} (ตัว)`,
    }) as HTMLInputElement;
}

function typeQuantity(value: string): HTMLInputElement {
    const input = getQuantityInput();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value } });
    return input;
}

describe("StockBrowseCartPanel", () => {
    it("renders the header as the Sheet title with one summary line", () => {
        renderPanel(createProps({ cartCount: 12 }));

        const dialog = screen.getByRole("dialog", { name: "ตะกร้ารายการเบิก" });
        expect(dialog).toHaveAccessibleDescription("1 รายการ · รวม 12 ชิ้น");
        expect(screen.queryByText("สรุปรายการเบิก")).not.toBeInTheDocument();
        expect(screen.queryByText("สรุปรายการ")).not.toBeInTheDocument();
        expect(screen.queryByText("จำนวนรวม")).not.toBeInTheDocument();
        expect(
            screen.queryByRole("button", { name: /ยกเลิกทั้งหมด/ }),
        ).not.toBeInTheDocument();
        expect(screen.queryByText(/จำนวนที่เบิก:/)).not.toBeInTheDocument();
    });

    describe("project code", () => {
        it("keeps submit enabled with an empty code and shows an inline error instead of submitting", () => {
            const props = createProps();
            const { rerender } = renderPanel(props);

            const submit = getSubmitButton();
            expect(submit).toBeEnabled();
            expect(submit).toHaveTextContent("ยืนยันการเบิก · 12 ชิ้น");

            fireEvent.click(submit);

            const input = getProjectCodeInput();
            expect(props.onSubmit).not.toHaveBeenCalled();
            expect(input).toHaveAttribute("aria-invalid", "true");
            expect(input).toHaveFocus();
            expect(input).toHaveAccessibleDescription(
                "กรอกชื่อย่อโครงการก่อนยืนยันการเบิก",
            );

            fireEvent.change(input, { target: { value: "ab" } });
            expect(props.onProjectCodeChange).toHaveBeenCalledWith("AB");

            rerender(
                <Sheet open>
                    <SheetContent closeButtonLabel="ปิดตะกร้า">
                        <StockBrowseCartPanel {...props} projectCode="AB" />
                    </SheetContent>
                </Sheet>,
            );

            expect(getProjectCodeInput()).not.toHaveAttribute("aria-invalid");
            expect(
                screen.queryByText("กรอกชื่อย่อโครงการก่อนยืนยันการเบิก"),
            ).not.toBeInTheDocument();
            expect(getProjectCodeInput()).toHaveAccessibleDescription(
                "ใช้อ้างอิงคำขอเบิก ตัวพิมพ์ใหญ่ ไม่เกิน 32 ตัวอักษร",
            );
        });

        it("submits once when a code is present", () => {
            const props = createProps({ projectCode: "NHF01" });
            renderPanel(props);

            expect(getProjectCodeInput()).toHaveAttribute("aria-required", "true");
            expect(screen.getByText("5/32")).toBeInTheDocument();

            fireEvent.click(getSubmitButton());

            expect(props.onSubmit).toHaveBeenCalledTimes(1);
        });
    });

    describe("stepper", () => {
        it("changes the quantity by one through onChangeQuantity", () => {
            const props = createProps();
            renderPanel(props);

            const group = screen.getByRole("group", {
                name: `จำนวนที่เบิก ${DISPLAY_NAME}`,
            });
            fireEvent.click(
                within(group).getByRole("button", { name: `ลดจำนวน ${DISPLAY_NAME}` }),
            );
            fireEvent.click(
                within(group).getByRole("button", { name: `เพิ่มจำนวน ${DISPLAY_NAME}` }),
            );

            expect(props.onChangeQuantity).toHaveBeenNthCalledWith(1, 10, -1);
            expect(props.onChangeQuantity).toHaveBeenNthCalledWith(2, 10, 1);
        });

        it("disables minus at one and plus at the limit, and says the limit is reached", () => {
            renderPanel(
                createProps({
                    items: [
                        createCartItem({ id: 1, qty: 1, available: 5 }),
                        createCartItem({ id: 2, name: "หมวก", qty: 5, available: 5 }),
                    ],
                    cartSize: 2,
                    cartCount: 6,
                }),
            );

            expect(
                screen.getByRole("button", { name: `ลดจำนวน ${DISPLAY_NAME}` }),
            ).toBeDisabled();
            expect(
                screen.getByRole("button", { name: `เพิ่มจำนวน ${DISPLAY_NAME}` }),
            ).toBeEnabled();
            expect(screen.getByText("คงเหลือ 5 ตัว")).toBeInTheDocument();
            expect(
                screen.getByRole("button", { name: "เพิ่มจำนวน หมวก • ขนาด: L" }),
            ).toBeDisabled();
            expect(screen.getByText("เบิกครบจำนวนคงเหลือแล้ว")).toBeInTheDocument();
        });
    });

    describe("typed quantity", () => {
        it("commits the difference on blur", () => {
            const props = createProps();
            renderPanel(props);

            const input = typeQuantity("30");
            fireEvent.blur(input);

            expect(props.onChangeQuantity).toHaveBeenCalledTimes(1);
            expect(props.onChangeQuantity).toHaveBeenCalledWith(10, 18);
        });

        it("commits on Enter", () => {
            const props = createProps();
            renderPanel(props);

            const input = typeQuantity("7");
            fireEvent.keyDown(input, { key: "Enter" });

            expect(props.onChangeQuantity).toHaveBeenCalledWith(10, -5);
        });

        it("clamps to the available quantity and explains it", () => {
            const props = createProps();
            renderPanel(props);

            const input = typeQuantity("999");
            fireEvent.blur(input);

            expect(props.onChangeQuantity).toHaveBeenCalledWith(10, 28);
            expect(screen.getByText("เบิกได้สูงสุด 40 ตัว")).toBeInTheDocument();
        });

        it.each(["0", ""])("reverts %j without a call", (value) => {
            const props = createProps();
            renderPanel(props);

            const input = typeQuantity(value);
            fireEvent.blur(input);

            expect(props.onChangeQuantity).not.toHaveBeenCalled();
            expect(input).toHaveValue("12");
        });

        it("reverts on Escape without a call", () => {
            const props = createProps();
            renderPanel(props);

            const input = typeQuantity("25");
            fireEvent.keyDown(input, { key: "Escape" });
            fireEvent.blur(input);

            expect(props.onChangeQuantity).not.toHaveBeenCalled();
            expect(input).toHaveValue("12");
        });
    });

    describe("rows", () => {
        it("omits the attribute line when there are none and the image fallback has no text", () => {
            renderPanel(
                createProps({
                    items: [createCartItem({ name: "ปากกา", withAttributes: false })],
                }),
            );

            const row = screen.getByRole("listitem");
            expect(within(row).getByText("ปากกา")).toBeInTheDocument();
            expect(within(row).queryByText(/•/)).not.toBeInTheDocument();
            expect(within(row).queryByText(/ขนาด/)).not.toBeInTheDocument();
            const fallback = within(row).getByTestId("stock-cart-row-image-fallback");
            expect(fallback).toHaveAttribute("aria-hidden", "true");
            expect(fallback).toHaveTextContent(/^$/);
            expect(screen.queryByText("ไม่มีรูป")).not.toBeInTheDocument();
        });

        it("removes a row only with its trash button", () => {
            const props = createProps();
            renderPanel(props);

            fireEvent.click(
                screen.getByRole("button", { name: `ลบ ${DISPLAY_NAME} ออกจากตะกร้า` }),
            );

            expect(props.onRemove).toHaveBeenCalledWith(10);
        });
    });

    it("confirms clearing the cart in a dialog with the new copy", () => {
        const props = createProps();
        renderPanel(props);

        fireEvent.click(screen.getByRole("button", { name: "ล้างตะกร้า" }));

        const dialog = screen.getByRole("dialog", { name: "ล้างตะกร้า?" });
        expect(dialog).toHaveAccessibleDescription(
            "ลบทั้ง 1 รายการและชื่อย่อโครงการออกจากตะกร้า ย้อนกลับไม่ได้",
        );
        expect(within(dialog).getByRole("button", { name: "ไม่ล้าง" })).toBeInTheDocument();

        fireEvent.click(within(dialog).getByRole("button", { name: "ล้างตะกร้า" }));

        expect(props.onClear).toHaveBeenCalledTimes(1);
    });

    it("disables every control and shows the spinner label while submitting", () => {
        renderPanel(createProps({ projectCode: "NHF01", submitting: true }));

        expect(screen.getByRole("button", { name: "ล้างตะกร้า" })).toBeDisabled();
        expect(
            screen.getByRole("button", { name: `ลดจำนวน ${DISPLAY_NAME}` }),
        ).toBeDisabled();
        expect(
            screen.getByRole("button", { name: `เพิ่มจำนวน ${DISPLAY_NAME}` }),
        ).toBeDisabled();
        expect(
            screen.getByRole("button", { name: `ลบ ${DISPLAY_NAME} ออกจากตะกร้า` }),
        ).toBeDisabled();
        expect(getQuantityInput()).toBeDisabled();
        expect(getProjectCodeInput()).toBeDisabled();
        const submit = screen.getByRole("button", { name: /กำลังส่งคำขอเบิก/ });
        expect(submit).toBeDisabled();
    });
});

describe("StockBrowseCartPanel while the result is unknown", () => {
    const unknown = { projectCode: "NHF-2570", unconfirmed: true };
    const getRetryButton = (): HTMLElement =>
        screen.getByRole("button", { name: "ส่งคำขอเดิมอีกครั้ง" });

    it("locks the cart and keeps the retry, the way out and the close button", () => {
        const onSubmit = vi.fn();
        renderPanel(createProps({ ...unknown, onSubmit }));

        expect(screen.getByRole("status")).toHaveTextContent(
            'ยังไม่รู้ว่าคำขอเบิกนี้ส่งสำเร็จหรือไม่ กรุณากด "ส่งคำขอเดิมอีกครั้ง" เพื่อยืนยันผล ระบบจะไม่สร้างคำขอซ้ำ',
        );
        expect(getProjectCodeInput()).toBeDisabled();
        expect(getQuantityInput()).toBeDisabled();
        for (const name of [/^ลดจำนวน/, /^เพิ่มจำนวน/, /^ลบ /]) {
            expect(screen.getByRole("button", { name })).toBeDisabled();
        }
        expect(screen.getByRole("button", { name: "ล้างตะกร้า" })).toBeEnabled();
        expect(screen.getByRole("button", { name: "ปิดตะกร้า" })).toBeEnabled();
        fireEvent.click(getRetryButton());
        expect(onSubmit).toHaveBeenCalledOnce();
    });

    it("moves the focus to the retry button after a lost answer, unless the user moved on", () => {
        const view = (props: Partial<PanelProps>): ReactElement => (
            <StockBrowseCartPanelInSheet {...createProps({ projectCode: "NHF-2570", ...props })} />
        );
        const { rerender } = render(view({ submitting: true }));
        (document.activeElement as HTMLElement | null)?.blur();
        rerender(view({ unconfirmed: true }));
        expect(getRetryButton()).toHaveFocus();

        rerender(view({ submitting: true }));
        screen.getByRole("button", { name: "ปิดตะกร้า" }).focus();
        rerender(view({ unconfirmed: true }));
        expect(screen.getByRole("button", { name: "ปิดตะกร้า" })).toHaveFocus();
    });

    it.each([
        [true, 'กรุณาดูใน "ประวัติการเบิก" ก่อนเบิกรายการเดิมอีกครั้ง'],
        [false, "กรุณาสอบถามเจ้าหน้าที่พัสดุก่อนเบิกรายการเดิมอีกครั้ง"],
    ])("asks the other question before clearing (reads own requests: %s)", (canReadOwnRequests, advice) => {
        const onClear = vi.fn();
        renderPanel(createProps({ ...unknown, canReadOwnRequests, onClear }));

        fireEvent.click(screen.getByRole("button", { name: "ล้างตะกร้า" }));
        const question = screen.getByRole("alertdialog", { name: "ยังไม่รู้ผลการส่งคำขอเบิก" });
        expect(question).toHaveTextContent(
            `คำขออาจถูกส่งแล้ว หากล้างตะกร้าจะยืนยันผลไม่ได้อีก ${advice}`,
        );
        expect(within(question).getByRole("button", { name: "กลับไปยืนยันผล" })).toHaveFocus();
        expect(onClear).not.toHaveBeenCalled();
        fireEvent.click(within(question).getByRole("button", { name: "ล้างตะกร้า" }));
        expect(onClear).toHaveBeenCalledOnce();
    });
});
