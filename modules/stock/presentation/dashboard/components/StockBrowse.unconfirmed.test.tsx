import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";

import { apiPost } from "@/lib/client/api-client";
import { StockBrowse } from "./StockBrowse";

const mocks = vi.hoisted(() => ({ refreshRequests: vi.fn() }));

vi.mock("@/lib/client/api-client", () => ({ apiPost: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/modules/auth/client", () => ({ useAuth: () => ({ user: { id: 7 } }) }));
vi.mock("../context", () => {
    const createItem = (id: number, name: string, variantIds: number[]) => ({
        id, name, sku: `SKU-${id}`, unit: "ชิ้น", description: null, imageUrl: null,
        quantity: 9, reservedQuantity: 0, availableQuantity: 9, minStock: 0,
        defaultVariantId: variantIds[0], category: { id: 1, name: "ทั่วไป" },
        variants: variantIds.map((variantId) => ({
            id: variantId, sku: `V-${variantId}`, unit: "ชิ้น", imageUrl: null, isActive: true,
            quantity: 9, reservedQuantity: 0, availableQuantity: 9, minStock: 0, attributeValues: [],
        })),
    });
    const data = {
        categories: [],
        items: [createItem(1, "ปากกา", [10]), createItem(2, "เสื้อ", [20, 21])],
        isLoading: false,
        totalItems: 2,
        refreshRequests: mocks.refreshRequests,
        stockCapabilities: { canReadCatalog: true, canCreateRequests: true, canReadOwnRequests: true },
    };
    const ui = {
        searchQuery: "", setSearchQuery: vi.fn(), selectedCategoryId: undefined,
        setSelectedCategoryId: vi.fn(), itemsPage: 1, setItemsPage: vi.fn(),
    };
    return { useStockDataContext: () => data, useStockUIContext: () => ui };
});

const button = (name: string | RegExp): HTMLElement => screen.getByRole("button", { name });

describe("the Dashboard catalog while the result of a request is unknown", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        window.localStorage.clear();
    });

    it("opens no picker and adds nothing, and clearing loads the requests again", async () => {
        vi.mocked(apiPost).mockResolvedValue({
            success: false, error: "x", errorThai: "ระบบขัดข้อง", code: "INTERNAL_ERROR", status: 503,
        });
        render(<StockBrowse />);
        fireEvent.click(button("เพิ่มรายการ"));
        fireEvent.click(await screen.findByRole("button", { name: /ดูตะกร้า/ }));
        fireEvent.change(screen.getByLabelText(/ชื่อย่อโครงการ/), { target: { value: "NHF-2570" } });
        await act(async () => { fireEvent.click(button(/ยืนยันการเบิก/)); });
        expect(button("ส่งคำขอเดิมอีกครั้ง")).toBeEnabled();
        fireEvent.click(button("ปิดตะกร้า"));

        vi.mocked(toast.error).mockClear();
        // The first card still says "added" for a moment: nothing new is marked.
        fireEvent.click(button(/^(เพิ่มรายการ|เพิ่มแล้ว)$/));
        fireEvent.click(button("เลือกแล้วเพิ่ม"));
        const message = "ยังไม่รู้ผลการส่งคำขอเบิกเดิม กรุณายืนยันผลในตะกร้าก่อนเพิ่มรายการ";
        expect(vi.mocked(toast.error).mock.calls).toEqual([[message], [message]]);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(button(/ดูตะกร้า/)).toHaveTextContent("รอยืนยันผลการส่ง");

        fireEvent.click(button(/ดูตะกร้า/));
        fireEvent.click(button("ล้างตะกร้า"));
        expect(mocks.refreshRequests).not.toHaveBeenCalled();
        fireEvent.click(button("ล้างตะกร้า"));
        expect(mocks.refreshRequests).toHaveBeenCalledOnce();
        expect(screen.queryByRole("button", { name: /ดูตะกร้า/ })).not.toBeInTheDocument();
    });
});
