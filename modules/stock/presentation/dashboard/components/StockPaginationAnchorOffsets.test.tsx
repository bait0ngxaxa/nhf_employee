import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import type { StockDataContextValue, StockUIContextValue } from "../context/types";
import { StockAdminInventory } from "./StockAdminInventory";
import { StockAdminRequests } from "./StockAdminRequests";
import { StockBrowse } from "./StockBrowse";
import { StockMyRequests } from "./StockMyRequests";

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

vi.mock("@/lib/client/api-client", () => ({
    apiGet: vi.fn(),
    apiPost: vi.fn(),
}));

vi.mock("sonner", () => ({
    toast: { success: vi.fn(), error: vi.fn() },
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

function setContexts(activeTab: string): void {
    const dataContext: StockDataContextValue = {
        categories: [],
        items: [],
        requests: [],
        totalItems: 0,
        totalRequests: 0,
        isLoading: false,
        isAdmin: true,
        stockCapabilities: {
            canReadCatalog: true,
            canReadOwnRequests: true,
            canReadAllRequests: true,
            canCreateRequests: true,
            canCancelOwnRequests: true,
            canCancelAnyRequests: true,
            canProcessRequests: true,
            canManageInventory: true,
            canReadReports: false,
            canExportReports: false,
        },
        refreshItems: vi.fn(),
        refreshRequests: vi.fn(),
        refreshCategories: vi.fn(),
    };
    const uiContext: StockUIContextValue = {
        activeTab,
        setActiveTab: vi.fn(),
        itemsPage: 1,
        setItemsPage: vi.fn(),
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

describe("Stock dashboard pagination anchors", () => {
    it.each<[string, string, () => ReactElement]>([
        ["StockBrowse", "browse", () => <StockBrowse />],
        ["StockAdminInventory", "inventory", () => <StockAdminInventory />],
        ["StockAdminRequests", "admin-requests", () => <StockAdminRequests />],
        ["StockMyRequests", "my-requests", () => <StockMyRequests />],
    ])("%s keeps the dashboard main padding as its scroll margin", (_name, activeTab, renderList) => {
        setContexts(activeTab);
        const { container } = render(renderList());

        const anchor = container.firstElementChild;
        expect(anchor).not.toBeNull();
        for (const className of DASHBOARD_SCROLL_ANCHOR_CLASS.split(" ")) {
            expect(anchor).toHaveClass(className);
        }
    });
});
