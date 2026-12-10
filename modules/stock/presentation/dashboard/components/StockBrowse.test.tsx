import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

import type { StockDataContextValue, StockUIContextValue } from "../context/types";
import { StockBrowse } from "./StockBrowse";

const contextMocks = vi.hoisted(() => ({
    stockData: null as unknown,
    stockUI: null as unknown,
}));

vi.mock("../context", () => ({
    useStockDataContext: () => contextMocks.stockData,
    useStockUIContext: () => contextMocks.stockUI,
}));

vi.mock("@/modules/auth/client", () => ({
    useAuth: () => ({ user: { id: 7 } }),
}));

vi.mock("./useStockBrowseCart", () => ({
    useStockBrowseCart: () => ({
        cartCount: 0,
        cartItems: [],
        cartQuantityByItemId: new Map<number, number>(),
        cartSize: 0,
        projectCode: "",
        recentlyAddedItemId: null,
        submitting: false,
        addDirectItem: vi.fn(),
        addVariantsToCart: vi.fn(),
        clearCart: vi.fn(),
        removeFromCart: vi.fn(),
        setProjectCode: vi.fn(),
        submitRequest: vi.fn(),
        updateCartQuantity: vi.fn(),
    }),
}));

const originalScrollIntoView = Element.prototype.scrollIntoView;

// STOCK_BROWSE_LIMIT is 12, so 36 items give three pages.
const TOTAL_ITEMS = 36;

function setContexts(itemsPage: number, setItemsPage: (page: number) => void): void {
    const dataContext: StockDataContextValue = {
        categories: [],
        items: [],
        requests: [],
        totalItems: TOTAL_ITEMS,
        totalRequests: 0,
        isLoading: false,
        isAdmin: false,
        stockCapabilities: {
            canReadCatalog: true,
            canReadOwnRequests: true,
            canReadAllRequests: false,
            canCreateRequests: true,
            canCancelOwnRequests: true,
            canCancelAnyRequests: false,
            canProcessRequests: false,
            canManageInventory: false,
            canReadReports: false,
            canExportReports: false,
        },
        refreshItems: vi.fn(),
        refreshRequests: vi.fn(),
        refreshCategories: vi.fn(),
    };
    const uiContext: StockUIContextValue = {
        activeTab: "browse",
        setActiveTab: vi.fn(),
        itemsPage,
        setItemsPage,
        requestsPage: 1,
        setRequestsPage: vi.fn(),
        requestSearchQuery: "",
        setRequestSearchQuery: vi.fn(),
        searchQuery: "",
        setSearchQuery: vi.fn(),
        selectedCategoryId: undefined,
        setSelectedCategoryId: vi.fn(),
        navigateToInventory: vi.fn(),
        statusFilter: undefined,
        setStatusFilter: vi.fn(),
    };
    contextMocks.stockData = dataContext;
    contextMocks.stockUI = uiContext;
}

function getAnchor(): HTMLElement | null {
    return screen.getByRole("navigation", { name: "การแบ่งหน้า" }).parentElement;
}

describe("StockBrowse pagination scroll", () => {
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

    it("changes page and scrolls the list section from next and page-number controls", () => {
        const setItemsPage = vi.fn();
        setContexts(1, setItemsPage);
        render(<StockBrowse />);

        fireEvent.click(screen.getByRole("button", { name: "ไปยังหน้าถัดไป" }));
        expect(setItemsPage).toHaveBeenLastCalledWith(2);
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(getAnchor());
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });

        fireEvent.click(screen.getByRole("button", { name: "ไปยังหน้า 3" }));
        expect(setItemsPage).toHaveBeenLastCalledWith(3);
        expect(scrollIntoView).toHaveBeenCalledTimes(2);
    });

    it("does not scroll when the page changes without a pagination action", () => {
        const setItemsPage = vi.fn();
        setContexts(1, setItemsPage);
        const view = render(<StockBrowse />);

        setContexts(2, setItemsPage);
        view.rerender(<StockBrowse />);

        expect(screen.getByRole("button", { name: "ไปยังหน้า 2" })).toHaveAttribute(
            "aria-current",
            "page",
        );
        expect(setItemsPage).not.toHaveBeenCalled();
        expect(scrollIntoView).not.toHaveBeenCalled();
    });
});
