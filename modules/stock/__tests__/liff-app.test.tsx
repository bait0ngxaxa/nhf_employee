import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type * as LineClient from "@/modules/line/client";
import type * as LiffApi from "../presentation/liff/api";

import { LiffApiError } from "@/modules/line/client";
import type {
    LiffStockCatalogResponse,
    LiffStockRequestAction,
    LiffStockRequestDetail,
    LiffStockRequestSummary,
    LiffStockRequestsResponse,
    LiffStockVariantAvailability,
} from "../contracts/liff";

const mocks = vi.hoisted(() => {
    return {
    search: "",
    fetchHome: vi.fn(),
    fetchItems: vi.fn(),
    fetchCategories: vi.fn(),
    fetchMyRequests: vi.fn(),
    fetchProcessing: vi.fn(),
    fetchRequest: vi.fn(),
    fetchAvailability: vi.fn(),
    submitRequest: vi.fn(),
    cancelRequest: vi.fn(),
        issueRequest: vi.fn(),
        useLiffWorkforce: vi.fn(),

    };
});

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(mocks.search),
}));

vi.mock("@/modules/line/client", async (importOriginal) => ({
    ...await importOriginal<typeof LineClient>(),
    fetchLiffHome: mocks.fetchHome,
    useLiffWorkforce: mocks.useLiffWorkforce,
}));

vi.mock("../presentation/liff/api", () => ({
    fetchLiffStockItems: mocks.fetchItems,
    fetchLiffStockCategories: mocks.fetchCategories,
    fetchLiffStockMyRequests: mocks.fetchMyRequests,
    fetchLiffStockProcessingQueue: mocks.fetchProcessing,
    fetchLiffStockRequest: mocks.fetchRequest,
    fetchLiffStockVariantAvailability: mocks.fetchAvailability,
    submitLiffStockRequest: mocks.submitRequest,
    cancelLiffStockRequest: mocks.cancelRequest,
    issueLiffStockRequest: mocks.issueRequest,
}));

vi.mock("sonner", () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
        info: vi.fn(),
    },
}));

import { LiffStockApp } from "../presentation/liff/components/LiffStockApp";

const EMPTY_REQUESTS = {
    requests: [],
    total: 0,
    page: 1,
    limit: 10,
    totalPages: 0,
};

const EMPLOYEE_STOCK_CAPABILITIES = {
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
};

const PROCESSOR_STOCK_CAPABILITIES = {
    ...EMPLOYEE_STOCK_CAPABILITIES,
    canReadAllRequests: true,
    canCancelAnyRequests: true,
    canProcessRequests: true,
};

const CATALOG = {
    items: [{
        id: 10,
        name: "กระดาษ A4",
        description: "กระดาษสำนักงาน",
        imageUrl: null,
        sku: "PAPER-A4",
        unit: "รีม",
        defaultVariantId: 101,
        availableQuantity: 5,
        category: { id: 2, name: "เครื่องเขียน" },
        variants: [{
            id: 101,
            sku: "PAPER-A4-80",
            unit: "รีม",
            imageUrl: null,
            availableQuantity: 5,
            attributeValues: [{
                attributeValue: {
                    value: "80 แกรม",
                    attribute: { name: "ความหนา" },
                },
            }],
        }],
    }],
    total: 1,
    page: 1,
    limit: 12,
    totalPages: 1,
};

const PROCESSOR_DETAIL = {
    id: 71,
    projectCode: "NHF-2569",
    status: "PENDING_ISSUE" as const,
    note: null,
    cancelReason: null,
    issuedAt: null,
    cancelledAt: null,
    createdAt: "2026-08-30T03:00:00.000Z",
    requester: { name: "พนักงาน ทดสอบ" },
    items: [{
        itemName: "กระดาษ A4",
        itemSku: "PAPER-A4",
        variantSku: "PAPER-A4-80",
        variantLabel: "ความหนา: 80 แกรม",
        unit: "รีม",
        quantity: 2,
        imageUrl: null,
        currentQuantity: 5,
        isAvailableForIssue: true,
    }],
    availableActions: ["ISSUE", "CANCEL"] as const,
    viewerRole: "PROCESSOR" as const,
};

type Deferred<T> = {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (reason?: unknown) => void;
};

function createDeferred<T>(): Deferred<T> {
    let resolvePromise: ((value: T) => void) | undefined;
    let rejectPromise: ((reason?: unknown) => void) | undefined;
    const promise = new Promise<T>((resolve, reject) => {
        resolvePromise = resolve;
        rejectPromise = reject;
    });

    return {
        promise,
        resolve: (value) => resolvePromise?.(value),
        reject: (reason) => rejectPromise?.(reason),
    };
}

function createCatalogResponse(
    name: string,
    itemId: number,
): LiffStockCatalogResponse {
    const sourceItem = CATALOG.items[0];
    return {
        ...CATALOG,
        items: [{
            ...sourceItem,
            id: itemId,
            name,
            sku: `SKU-${itemId}`,
            variants: sourceItem.variants.map((variant) => ({
                ...variant,
                id: itemId * 10 + 1,
                sku: `SKU-${itemId}-VARIANT`,
            })),
        }],
    };
}

function createRequestSummary(
    id: number,
    projectCode: string,
    requester = false,
): LiffStockRequestSummary {
    return {
        id,
        projectCode,
        status: "PENDING_ISSUE",
        note: null,
        cancelReason: null,
        issuedAt: null,
        cancelledAt: null,
        createdAt: "2026-08-30T03:00:00.000Z",
        ...(requester ? { requester: { name: "ผู้เบิก ทดสอบ" } } : {}),
        items: [{
            itemName: "กระดาษ A4",
            itemSku: "PAPER-A4",
            variantSku: "PAPER-A4-80",
            variantLabel: "ความหนา: 80 แกรม",
            unit: "รีม",
            quantity: 2,
            imageUrl: null,
            currentQuantity: 5,
            isAvailableForIssue: true,
        }],
        availableActions: requester ? ["ISSUE", "CANCEL"] : ["CANCEL"],
    };
}

function createRequestsResponse(
    requests: LiffStockRequestSummary[],
): LiffStockRequestsResponse {
    return {
        requests,
        total: requests.length,
        page: 1,
        limit: 10,
        totalPages: requests.length > 0 ? 1 : 0,
    };
}

function createProcessorDetail(
    id: number,
    currentQuantity: number,
    availableActions: LiffStockRequestAction[] = ["ISSUE", "CANCEL"],
): LiffStockRequestDetail {
    return {
        ...PROCESSOR_DETAIL,
        id,
        items: [{
            ...PROCESSOR_DETAIL.items[0],
            currentQuantity,
            isAvailableForIssue: currentQuantity >= PROCESSOR_DETAIL.items[0].quantity,
        }],
        availableActions,
    };
}

function mockProcessorHome(): void {
    mocks.fetchHome.mockResolvedValueOnce({
        workforce: { userId: 7, employeeId: 70, name: "พนักงาน ทดสอบ" },
        modules: {},
        capabilities: {
            stockCapabilities: PROCESSOR_STOCK_CAPABILITIES,
            canRequestStock: true,
            canProcessStockRequests: true,
        },
    });
}

describe("LIFF Stock app orchestration", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        window.localStorage.clear();
        mocks.search = "";
        mocks.useLiffWorkforce.mockReturnValue({
            userId: 7,
            employeeId: 70,
            name: "พนักงาน ทดสอบ",
        });
        mocks.fetchHome.mockResolvedValue({
            workforce: { userId: 7, employeeId: 70, name: "พนักงาน ทดสอบ" },
            modules: {},
            capabilities: {
                stockCapabilities: EMPLOYEE_STOCK_CAPABILITIES,
                canRequestStock: true,
                canProcessStockRequests: false,
            },
        });
        mocks.fetchItems.mockResolvedValue(CATALOG);
        mocks.fetchCategories.mockResolvedValue([{ id: 2, name: "เครื่องเขียน" }]);
        mocks.fetchMyRequests.mockResolvedValue(EMPTY_REQUESTS);
        mocks.fetchProcessing.mockResolvedValue(EMPTY_REQUESTS);
        mocks.fetchRequest.mockResolvedValue(PROCESSOR_DETAIL);
        mocks.fetchAvailability.mockResolvedValue([]);
        mocks.issueRequest.mockResolvedValue(undefined);
        mocks.cancelRequest.mockResolvedValue(undefined);
    });

    it("loads employee Stock without requesting the processor queue", async () => {
        render(<LiffStockApp />);

        expect(await screen.findByRole("heading", { name: "เลือกวัสดุที่ต้องการเบิก" }))
            .toBeInTheDocument();
        expect(await screen.findByText("กระดาษ A4")).toBeInTheDocument();
        expect(mocks.fetchHome.mock.invocationCallOrder[0]).toBeLessThan(
            mocks.fetchItems.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER,
        );
        expect(mocks.fetchHome.mock.invocationCallOrder[0]).toBeLessThan(
            mocks.fetchCategories.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER,
        );
        expect(screen.queryByRole("tab", { name: /รอดำเนินการ/ }))
            .not.toBeInTheDocument();
        expect(mocks.fetchProcessing).not.toHaveBeenCalled();

        fireEvent.mouseDown(screen.getByRole("tab", { name: "คำขอของฉัน" }), {
            button: 0,
            ctrlKey: false,
        });
        expect(await screen.findByRole("heading", { name: "ยังไม่มีประวัติการเบิก" }))
            .toBeInTheDocument();
    });

    it("keeps the newest StrictMode capability response authoritative for a pending deep link", async () => {
        const oldProcessorHome = createDeferred<{
            workforce: { userId: number; employeeId: number; name: string };
            modules: Record<string, never>;
            capabilities: { stockCapabilities: typeof PROCESSOR_STOCK_CAPABILITIES };
        }>();
        const currentEmployeeHome = createDeferred<{
            workforce: { userId: number; employeeId: number; name: string };
            modules: Record<string, never>;
            capabilities: { stockCapabilities: typeof EMPLOYEE_STOCK_CAPABILITIES };
        }>();
        mocks.search = "requestId=71&action=issue";
        mocks.fetchHome
            .mockImplementationOnce(() => oldProcessorHome.promise)
            .mockImplementationOnce(() => currentEmployeeHome.promise);

        render(
            <StrictMode>
                <LiffStockApp />
            </StrictMode>,
        );

        expect(screen.getByRole("status")).toHaveTextContent(
            "กำลังโหลดบริการเบิกวัสดุ",
        );
        await waitFor(() => expect(mocks.fetchHome).toHaveBeenCalledTimes(2));

        currentEmployeeHome.resolve({
            workforce: { userId: 7, employeeId: 70, name: "พนักงาน ทดสอบ" },
            modules: {},
            capabilities: { stockCapabilities: EMPLOYEE_STOCK_CAPABILITIES },
        });
        expect(await screen.findByText("บัญชีนี้ดำเนินการคำขอเบิกนี้ไม่ได้"))
            .toBeInTheDocument();
        expect(screen.queryByRole("tab", { name: /รอดำเนินการ/ }))
            .not.toBeInTheDocument();

        await act(async () => {
            oldProcessorHome.resolve({
                workforce: { userId: 7, employeeId: 70, name: "พนักงาน ทดสอบ" },
                modules: {},
                capabilities: { stockCapabilities: PROCESSOR_STOCK_CAPABILITIES },
            });
            await oldProcessorHome.promise;
        });

        expect(screen.getByText("บัญชีนี้ดำเนินการคำขอเบิกนี้ไม่ได้"))
            .toBeInTheDocument();
        expect(screen.queryByRole("tab", { name: /รอดำเนินการ/ }))
            .not.toBeInTheDocument();
        expect(mocks.fetchRequest).not.toHaveBeenCalled();
    });

    it("ignores a capability response after unmount", async () => {
        const pendingHome = createDeferred<{
            workforce: { userId: number; employeeId: number; name: string };
            modules: Record<string, never>;
            capabilities: { stockCapabilities: typeof EMPLOYEE_STOCK_CAPABILITIES };
        }>();
        mocks.fetchHome.mockImplementationOnce(() => pendingHome.promise);

        const view = render(<LiffStockApp />);

        expect(screen.getByRole("status")).toBeInTheDocument();
        view.unmount();
        await act(async () => {
            pendingHome.resolve({
                workforce: { userId: 7, employeeId: 70, name: "พนักงาน ทดสอบ" },
                modules: {},
                capabilities: { stockCapabilities: EMPLOYEE_STOCK_CAPABILITIES },
            });
            await pendingHome.promise;
        });

        expect(mocks.fetchItems).not.toHaveBeenCalled();
        expect(mocks.fetchMyRequests).not.toHaveBeenCalled();
    });

    it("shows safe capability errors and explicitly retries into loading", async () => {
        mocks.fetchHome
            .mockRejectedValueOnce(new Error("provider secret detail"))
            .mockResolvedValueOnce({
                workforce: { userId: 7, employeeId: 70, name: "พนักงาน ทดสอบ" },
                modules: {},
                capabilities: { stockCapabilities: EMPLOYEE_STOCK_CAPABILITIES },
            });

        render(<LiffStockApp />);

        expect(await screen.findByRole("alert")).toHaveTextContent(
            "ไม่สามารถโหลดข้อมูล Stock ได้ กรุณาลองใหม่อีกครั้ง",
        );
        expect(screen.queryByText("provider secret detail")).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "ลองตรวจสอบอีกครั้ง" }));

        expect(screen.getByRole("status")).toHaveTextContent(
            "กำลังโหลดบริการเบิกวัสดุ",
        );
        expect(await screen.findByRole("heading", { name: "เลือกวัสดุที่ต้องการเบิก" }))
            .toBeInTheDocument();
    });

    it("fails safely when the trusted home response has no Stock capability", async () => {
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 7, employeeId: 70, name: "พนักงาน ทดสอบ" },
            modules: {},
            capabilities: {},
        });

        render(<LiffStockApp />);

        expect(await screen.findByRole("alert")).toHaveTextContent(
            "ไม่สามารถโหลดข้อมูล Stock ได้ กรุณาลองใหม่อีกครั้ง",
        );
        expect(screen.queryByRole("tab")).not.toBeInTheDocument();
        expect(mocks.fetchItems).not.toHaveBeenCalled();
        expect(mocks.fetchRequest).not.toHaveBeenCalled();
    });

    it("does not load catalog data without catalog read capability", async () => {
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 7, employeeId: 70, name: "พนักงาน ทดสอบ" },
            modules: {},
            capabilities: {
                stockCapabilities: {
                    ...EMPLOYEE_STOCK_CAPABILITIES,
                    canReadCatalog: false,
                    canCreateRequests: false,
                },
                canRequestStock: false,
                canProcessStockRequests: false,
            },
        });

        render(<LiffStockApp />);

        expect(await screen.findByRole("tab", { name: "คำขอของฉัน" }))
            .toBeInTheDocument();
        expect(screen.queryByRole("tab", { name: "เบิกวัสดุ" }))
            .not.toBeInTheDocument();
        expect(mocks.fetchItems).not.toHaveBeenCalled();
        expect(mocks.fetchCategories).not.toHaveBeenCalled();
        expect(await screen.findByRole("heading", { name: "ยังไม่มีประวัติการเบิก" }))
            .toBeInTheDocument();
    });

    it("does not load own request history without own-request read capability", async () => {
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 7, employeeId: 70, name: "พนักงาน ทดสอบ" },
            modules: {},
            capabilities: {
                stockCapabilities: {
                    ...EMPLOYEE_STOCK_CAPABILITIES,
                    canReadOwnRequests: false,
                    canCreateRequests: false,
                    canCancelOwnRequests: false,
                },
                canRequestStock: false,
                canProcessStockRequests: false,
            },
        });

        render(<LiffStockApp />);

        expect(await screen.findByRole("heading", { name: "เลือกวัสดุที่ต้องการเบิก" }))
            .toBeInTheDocument();
        expect(screen.queryByRole("tab", { name: "คำขอของฉัน" }))
            .not.toBeInTheDocument();
        expect(mocks.fetchMyRequests).not.toHaveBeenCalled();
    });

    it("keeps catalog browsing available but disables request creation without create capability", async () => {
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 7, employeeId: 70, name: "พนักงาน ทดสอบ" },
            modules: {},
            capabilities: {
                stockCapabilities: {
                    ...EMPLOYEE_STOCK_CAPABILITIES,
                    canCreateRequests: false,
                },
                canRequestStock: false,
                canProcessStockRequests: false,
            },
        });

        render(<LiffStockApp />);

        expect(await screen.findByText("กระดาษ A4")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "เพิ่มลงตะกร้า" }))
            .toBeDisabled();
        expect(screen.queryByRole("button", { name: /เปิดตะกร้า/ }))
            .not.toBeInTheDocument();
    });

    it("fails closed for an issue deep link without process capability", async () => {
        mocks.search = "requestId=71&action=issue";

        render(<LiffStockApp />);

        expect(await screen.findByText("บัญชีนี้ดำเนินการคำขอเบิกนี้ไม่ได้"))
            .toBeInTheDocument();
        expect(mocks.fetchRequest).not.toHaveBeenCalled();
        expect(mocks.issueRequest).not.toHaveBeenCalled();
    });

    it("keeps a cleared process-denial notice cleared while its URL remains", async () => {
        mocks.search = "requestId=71&action=issue";
        mocks.fetchMyRequests.mockResolvedValueOnce(createRequestsResponse([
            createRequestSummary(70, "PROJECT-MANUAL"),
        ]));
        mocks.fetchRequest.mockResolvedValueOnce(createProcessorDetail(70, 5, []));

        const view = render(<LiffStockApp />);

        expect(await screen.findByText("บัญชีนี้ดำเนินการคำขอเบิกนี้ไม่ได้"))
            .toBeInTheDocument();
        expect(mocks.fetchRequest).not.toHaveBeenCalled();
        expect(mocks.issueRequest).not.toHaveBeenCalled();

        fireEvent.mouseDown(screen.getByRole("tab", { name: "คำขอของฉัน" }), {
            button: 0,
            ctrlKey: false,
        });
        expect(await screen.findByText("PROJECT-MANUAL")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "รายละเอียด" }));
        expect(await screen.findByRole("heading", { name: "รายละเอียดคำขอ #70" }))
            .toBeInTheDocument();
        expect(screen.queryByText("บัญชีนี้ดำเนินการคำขอเบิกนี้ไม่ได้"))
            .not.toBeInTheDocument();
        expect(mocks.search).toBe("requestId=71&action=issue");

        view.rerender(<LiffStockApp />);
        expect(screen.queryByText("บัญชีนี้ดำเนินการคำขอเบิกนี้ไม่ได้"))
            .not.toBeInTheDocument();
        expect(mocks.fetchRequest).toHaveBeenCalledTimes(1);
        expect(mocks.fetchRequest).toHaveBeenCalledWith(70);
        expect(mocks.issueRequest).not.toHaveBeenCalled();
    });

    it("does not treat process capability as request-detail read authority", async () => {
        mocks.search = "requestId=71&action=issue";
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 7, employeeId: 70, name: "พนักงาน ทดสอบ" },
            modules: {},
            capabilities: {
                stockCapabilities: {
                    ...PROCESSOR_STOCK_CAPABILITIES,
                    canReadOwnRequests: false,
                    canReadAllRequests: false,
                },
                canRequestStock: true,
                canProcessStockRequests: true,
            },
        });

        render(<LiffStockApp />);

        expect(await screen.findByText("บัญชีนี้เปิดรายละเอียดคำขอเบิกนี้ไม่ได้"))
            .toBeInTheDocument();
        expect(await screen.findByRole("tab", { name: /รอดำเนินการ/ }))
            .toBeInTheDocument();
        await waitFor(() => expect(mocks.fetchProcessing).toHaveBeenCalled());
        expect(mocks.fetchRequest).not.toHaveBeenCalled();
        expect(mocks.issueRequest).not.toHaveBeenCalled();
    });

    it("keeps employee workflows usable when only the processor queue fails", async () => {
        mocks.fetchHome.mockResolvedValueOnce({
            workforce: { userId: 1, employeeId: 10, name: "ผู้ดูแล ทดสอบ" },
            modules: {},
            capabilities: {
                stockCapabilities: PROCESSOR_STOCK_CAPABILITIES,
                canRequestStock: true,
                canProcessStockRequests: true,
            },
        });
        mocks.fetchProcessing.mockRejectedValueOnce(new Error("queue unavailable"));

        render(<LiffStockApp />);

        expect(await screen.findByText("กระดาษ A4")).toBeInTheDocument();
        const processingTab = await screen.findByRole("tab", { name: /รอดำเนินการ/ });
        fireEvent.mouseDown(processingTab, { button: 0, ctrlKey: false });
        expect(await screen.findByRole("heading", { name: "โหลดคิวรอดำเนินการไม่สำเร็จ" }))
            .toBeInTheDocument();
        fireEvent.mouseDown(screen.getByRole("tab", { name: "เบิกวัสดุ" }), {
            button: 0,
            ctrlKey: false,
        });
        expect(screen.getByRole("heading", { name: "เลือกวัสดุที่ต้องการเบิก" }))
            .toBeInTheDocument();
    });

    it("opens a processor deep link independently and never auto-issues", async () => {
        mocks.search = "requestId=71&action=issue";
        mockProcessorHome();

        const view = render(<LiffStockApp />);

        expect(await screen.findByText(
            "เปิดจากลิงก์เพื่อดำเนินการ กรุณาตรวจรายละเอียดและกดยืนยันด้วยตนเอง",
        )).toBeInTheDocument();
        await waitFor(() => expect(mocks.fetchRequest).toHaveBeenCalledTimes(1));
        expect(mocks.fetchRequest).toHaveBeenCalledWith(71);

        view.rerender(<LiffStockApp />);
        expect(mocks.fetchRequest).toHaveBeenCalledTimes(1);
        mocks.search = "";
        view.rerender(<LiffStockApp />);
        mocks.search = "requestId=71&action=issue";
        view.rerender(<LiffStockApp />);
        await waitFor(() => expect(mocks.fetchRequest).toHaveBeenCalledTimes(2));
        expect(mocks.issueRequest).not.toHaveBeenCalled();

        const detailIssueButton = screen.getByRole("button", { name: "จ่ายวัสดุ" });
        fireEvent.click(detailIssueButton);
        expect(mocks.issueRequest).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "ยืนยันจ่ายวัสดุ" }));

        await waitFor(() => expect(mocks.issueRequest).toHaveBeenCalledWith(71));
    });

    it("shows the issue endpoint denial in the processor confirmation", async () => {
        mocks.search = "requestId=71&action=issue";
        mockProcessorHome();
        const api = await vi.importActual<typeof LiffApi>("../presentation/liff/api");
        const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
            Response.json({ error: "stock.request.issue ALL" }, { status: 403 }),
        );
        mocks.issueRequest.mockImplementationOnce(api.issueLiffStockRequest);
        try {
            render(<LiffStockApp />);
            fireEvent.click(await screen.findByRole("button", { name: "จ่ายวัสดุ" }));
            fireEvent.click(screen.getByRole("button", { name: "ยืนยันจ่ายวัสดุ" }));
            expect(await screen.findByText("บัญชีนี้จ่ายวัสดุสำหรับคำขอไม่ได้")).toBeVisible();
            expect(screen.queryByText(/stock\.request\.issue/)).not.toBeInTheDocument();
            expect(fetchMock).toHaveBeenCalledTimes(1);
        } finally {
            fetchMock.mockRestore();
        }
    });

    it("refreshes processor detail after an issue conflict without retrying", async () => {
        mocks.search = "requestId=71&action=issue";
        mockProcessorHome();
        const refreshedDetail = {
            ...createProcessorDetail(71, 1, []),
            status: "ISSUED" as const,
            issuedAt: "2026-08-31T03:00:00.000Z",
        };
        mocks.issueRequest.mockRejectedValueOnce(
            new LiffApiError("สต็อกเปลี่ยนแปลง", 409),
        );

        render(<LiffStockApp />);

        expect(await screen.findByText(
            "เปิดจากลิงก์เพื่อดำเนินการ กรุณาตรวจรายละเอียดและกดยืนยันด้วยตนเอง",
        )).toBeInTheDocument();
        mocks.fetchRequest.mockResolvedValueOnce(refreshedDetail);

        fireEvent.click(screen.getByRole("button", { name: "จ่ายวัสดุ" }));
        fireEvent.click(screen.getByRole("button", { name: "ยืนยันจ่ายวัสดุ" }));

        await waitFor(() => {
            expect(mocks.issueRequest).toHaveBeenCalledTimes(1);
            expect(mocks.fetchRequest).toHaveBeenCalledTimes(2);
        });
        expect(screen.queryByRole("button", { name: "ยืนยันจ่ายวัสดุ" }))
            .not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "ปิดหน้าต่างยืนยัน" }));
        expect(await screen.findByText(/คงเหลือจริง 1 รีม/)).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "จ่ายวัสดุ" }))
            .not.toBeInTheDocument();
        expect(mocks.issueRequest).toHaveBeenCalledTimes(1);
    });

    it("refreshes Stock state after recovered issue ambiguity without issuing twice", async () => {
        mocks.search = "requestId=71&action=issue";
        mockProcessorHome();
        const refreshedDetail = {
            ...createProcessorDetail(71, 1, []),
            status: "ISSUED" as const,
            issuedAt: "2026-08-31T03:00:00.000Z",
        };
        mocks.issueRequest.mockRejectedValueOnce(
            new LiffApiError(
                "เชื่อมต่อกับ LINE ใหม่เรียบร้อยแล้ว",
                401,
                undefined,
                { recovered: true, replayed: false },
            ),
        );

        render(<LiffStockApp />);

        expect(await screen.findByText(
            "เปิดจากลิงก์เพื่อดำเนินการ กรุณาตรวจรายละเอียดและกดยืนยันด้วยตนเอง",
        )).toBeInTheDocument();
        mocks.fetchRequest.mockResolvedValueOnce(refreshedDetail);

        fireEvent.click(screen.getByRole("button", { name: "จ่ายวัสดุ" }));
        fireEvent.click(screen.getByRole("button", { name: "ยืนยันจ่ายวัสดุ" }));

        await waitFor(() => {
            expect(mocks.issueRequest).toHaveBeenCalledTimes(1);
            expect(mocks.fetchRequest).toHaveBeenCalledTimes(2);
        });
        expect(screen.getByText(
            "เชื่อมต่อกับ LINE ใหม่เรียบร้อยแล้ว กรุณาตรวจสอบสถานะล่าสุดก่อนลองดำเนินการอีกครั้ง",
        )).toBeInTheDocument();
        expect(await screen.findByText(/คงเหลือจริง 1 รีม/)).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "จ่ายวัสดุ" }))
            .not.toBeInTheDocument();
    });

    it("reconciles stale cart quantities after a Stock conflict", async () => {
        const latestCatalog = {
            ...CATALOG,
            items: [{
                ...CATALOG.items[0],
                availableQuantity: 2,
                variants: [{
                    ...CATALOG.items[0].variants[0],
                    availableQuantity: 2,
                }],
            }],
        };
        mocks.submitRequest.mockRejectedValueOnce(
            new LiffApiError("สต็อกเปลี่ยนแปลง", 409),
        );
        mocks.fetchAvailability.mockResolvedValueOnce([
            { id: 101, availableQuantity: 2 },
        ]);

        render(<LiffStockApp />);
        expect(await screen.findByText("กระดาษ A4")).toBeInTheDocument();
        mocks.fetchItems.mockResolvedValueOnce(latestCatalog);

        fireEvent.click(screen.getByRole("button", { name: "เพิ่มลงตะกร้า" }));
        fireEvent.click(screen.getByRole("button", { name: /เปิดตะกร้า/ }));
        const increaseButton = screen.getByRole("button", {
            name: "เพิ่มจำนวน กระดาษ A4",
        });
        for (let index = 0; index < 4; index += 1) {
            fireEvent.click(increaseButton);
        }
        fireEvent.change(screen.getByLabelText("ชื่อย่อโครงการ"), {
            target: { value: "NHF-2569" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอเบิก 5 ชิ้น" }));

        await waitFor(() => expect(mocks.submitRequest).toHaveBeenCalledTimes(1));
        expect(await screen.findByRole("button", { name: "ส่งคำขอเบิก 2 ชิ้น" }))
            .toBeInTheDocument();
        expect(toast.info).toHaveBeenCalledWith(
            "จำนวนวัสดุบางรายการถูกปรับตามสต็อกล่าสุด",
        );
    });

    it("refreshes Stock requests and availability after recovered create ambiguity", async () => {
        mocks.submitRequest
            .mockRejectedValueOnce(
                new LiffApiError(
                    "เชื่อมต่อกับ LINE ใหม่เรียบร้อยแล้ว",
                    401,
                    undefined,
                    { recovered: true, replayed: false },
                ),
            )
            .mockResolvedValueOnce(undefined);

        render(<LiffStockApp />);
        expect(await screen.findByText("กระดาษ A4")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "เพิ่มลงตะกร้า" }));
        fireEvent.click(screen.getByRole("button", { name: /เปิดตะกร้า/ }));
        fireEvent.change(screen.getByLabelText("ชื่อย่อโครงการ"), {
            target: { value: "NHF-2569" },
        });
        const submitButton = screen.getByRole("button", { name: "ส่งคำขอเบิก 1 ชิ้น" });
        fireEvent.click(submitButton);

        await waitFor(() => expect(mocks.submitRequest).toHaveBeenCalledTimes(1));
        expect(mocks.fetchAvailability).toHaveBeenCalledWith([101]);
        expect(mocks.fetchHome).toHaveBeenCalledTimes(2);
        // The cart closed while the capabilities were read again.
        fireEvent.click(await screen.findByRole("button", { name: /เปิดตะกร้า/ }));
        expect(screen.getByRole("button", { name: "ส่งคำขอเบิก 1 ชิ้น" }))
            .not.toBeDisabled();
        expect(screen.getByText(
            "เชื่อมต่อกับ LINE ใหม่เรียบร้อยแล้ว กรุณาตรวจสอบสถานะล่าสุดก่อนลองดำเนินการอีกครั้ง",
        )).toBeInTheDocument();
        // A 401 on a first attempt proves that nothing was saved.
        const firstKey = mocks.submitRequest.mock.calls[0]?.[1];
        expect(firstKey).toBeTruthy();
        expect(screen.getByRole("button", { name: "ส่งคำขอเบิก 1 ชิ้น" })).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอเบิก 1 ชิ้น" }));
        await waitFor(() => expect(mocks.submitRequest).toHaveBeenCalledTimes(2));
        expect(mocks.submitRequest.mock.calls[1]?.[1]).not.toBe(firstKey);
    });

    it("terminates create surfaces and invalidates the processing tab across capability loss and re-grant", async () => {
        const initialHome = {
            workforce: { userId: 7, employeeId: 70, name: "พนักงาน ทดสอบ" },
            modules: {},
            capabilities: {
                stockCapabilities: PROCESSOR_STOCK_CAPABILITIES,
                canRequestStock: true,
                canProcessStockRequests: true,
            },
        };
        const noCreateHome = {
            ...initialHome,
            capabilities: {
                ...initialHome.capabilities,
                stockCapabilities: {
                    ...PROCESSOR_STOCK_CAPABILITIES,
                    canCreateRequests: false,
                },
            },
        };
        const noProcessHome = {
            ...initialHome,
            capabilities: {
                ...initialHome.capabilities,
                stockCapabilities: {
                    ...PROCESSOR_STOCK_CAPABILITIES,
                    canProcessRequests: false,
                },
                canProcessStockRequests: false,
            },
        };
        mocks.fetchHome
            .mockReset()
            .mockResolvedValueOnce(initialHome)
            .mockResolvedValueOnce(noCreateHome)
            .mockResolvedValueOnce(noProcessHome)
            .mockResolvedValueOnce(initialHome);
        mocks.fetchProcessing.mockResolvedValue(createRequestsResponse([
            createRequestSummary(71, "NHF-2569", true),
        ]));
        mocks.submitRequest
            .mockRejectedValueOnce(
                new LiffApiError(
                    "เชื่อมต่อกับ LINE ใหม่เรียบร้อยแล้ว",
                    401,
                    undefined,
                    { recovered: true, replayed: false },
                ),
            )
            .mockRejectedValueOnce(
                new LiffApiError(
                    "เชื่อมต่อกับ LINE ใหม่เรียบร้อยแล้ว",
                    401,
                    undefined,
                    { recovered: true, replayed: false },
                ),
            );
        mocks.issueRequest.mockRejectedValueOnce(
            new LiffApiError(
                "เชื่อมต่อกับ LINE ใหม่เรียบร้อยแล้ว",
                401,
                undefined,
                { recovered: true, replayed: false },
            ),
        );

        render(<LiffStockApp />);
        expect(await screen.findByText("กระดาษ A4")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "เพิ่มลงตะกร้า" }));
        fireEvent.click(screen.getByRole("button", { name: /เปิดตะกร้า/ }));
        fireEvent.change(screen.getByLabelText("ชื่อย่อโครงการ"), {
            target: { value: "NHF-2569" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอเบิก 1 ชิ้น" }));

        await waitFor(() => expect(mocks.fetchHome).toHaveBeenCalledTimes(2));
        expect(screen.queryByRole("button", { name: /เปิดตะกร้า/ }))
            .not.toBeInTheDocument();
        const persistedCart = window.localStorage.getItem(
            "stock:browse-cart:v1:user:7",
        );
        expect(persistedCart).toContain('"variantId":101');
        expect(persistedCart).toContain('"qty":1');

        fireEvent.mouseDown(screen.getByRole("tab", { name: /รอดำเนินการ/ }), {
            button: 0,
            ctrlKey: false,
        });
        expect(await screen.findByRole("heading", { name: "คำขอรอดำเนินการ" }))
            .toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "จ่ายวัสดุ" }));
        fireEvent.click(screen.getByRole("button", { name: "ยืนยันจ่ายวัสดุ" }));

        await waitFor(() => expect(mocks.fetchHome).toHaveBeenCalledTimes(3));
        expect(screen.queryByRole("tab", { name: /รอดำเนินการ/ }))
            .not.toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "เลือกวัสดุที่ต้องการเบิก" }))
            .toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: /เปิดตะกร้า/ }));
        expect(screen.getByRole("button", { name: "ส่งคำขอเบิก 1 ชิ้น" }))
            .toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอเบิก 1 ชิ้น" }));

        await waitFor(() => expect(mocks.fetchHome).toHaveBeenCalledTimes(4));
        await waitFor(() => expect(screen.queryByRole("dialog", {
            name: "ตะกร้าเบิกวัสดุ",
        })).not.toBeInTheDocument());
        expect(await screen.findByRole("tab", { name: /รอดำเนินการ/ }))
            .toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "เลือกวัสดุที่ต้องการเบิก" }))
            .toBeInTheDocument();

        fireEvent.mouseDown(screen.getByRole("tab", { name: /รอดำเนินการ/ }), {
            button: 0,
            ctrlKey: false,
        });
        expect(await screen.findByRole("heading", { name: "คำขอรอดำเนินการ" }))
            .toBeInTheDocument();
    });

    it("preserves the exact retry payload and key after an ambiguous failure", async () => {
        const latestCatalog = {
            ...CATALOG,
            items: [{
                ...CATALOG.items[0],
                availableQuantity: 3,
                variants: [{
                    ...CATALOG.items[0].variants[0],
                    availableQuantity: 3,
                }],
            }],
        };
        mocks.fetchItems.mockImplementation(({ search }: { search?: string }) =>
            search === "ล่าสุด" ? Promise.resolve(latestCatalog) : Promise.resolve(CATALOG));
        mocks.submitRequest
            .mockRejectedValueOnce(new Error("network unavailable"))
            .mockResolvedValueOnce(undefined);

        render(<LiffStockApp />);
        expect(await screen.findByText("กระดาษ A4")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "เพิ่มลงตะกร้า" }));
        fireEvent.click(screen.getByRole("button", { name: /เปิดตะกร้า/ }));
        const increaseButton = screen.getByRole("button", {
            name: "เพิ่มจำนวน กระดาษ A4",
        });
        for (let index = 0; index < 4; index += 1) {
            fireEvent.click(increaseButton);
        }
        fireEvent.change(screen.getByLabelText("ชื่อย่อโครงการ"), {
            target: { value: "NHF-2569" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอเบิก 5 ชิ้น" }));

        await waitFor(() => expect(mocks.submitRequest).toHaveBeenCalledTimes(1));
        const firstPayload = mocks.submitRequest.mock.calls[0]?.[0];
        const firstKey = mocks.submitRequest.mock.calls[0]?.[1];
        expect(firstKey).toBeTruthy();
        expect(mocks.fetchAvailability).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "ปิดตะกร้า" }));
        fireEvent.change(screen.getByLabelText("ค้นหาวัสดุ"), {
            target: { value: "ล่าสุด" },
        });
        await waitFor(() => expect(mocks.fetchItems).toHaveBeenCalledWith(
            expect.objectContaining({ search: "ล่าสุด" }),
        ));
        fireEvent.click(screen.getByRole("button", { name: /เปิดตะกร้า/ }));

        expect(toast.info).not.toHaveBeenCalled();
        fireEvent.click(await screen.findByRole("button", { name: "ส่งคำขอเดิมอีกครั้ง" }));

        await waitFor(() => expect(mocks.submitRequest).toHaveBeenCalledTimes(2));
        expect(mocks.submitRequest.mock.calls[1]?.[0]).toEqual(firstPayload);
        expect(mocks.submitRequest.mock.calls[1]?.[1]).toBe(firstKey);
        expect(mocks.fetchAvailability).not.toHaveBeenCalled();
    });

    it("keeps an unconfirmed cart when LINE connects again on its retry", async () => {
        mocks.submitRequest
            .mockRejectedValueOnce(new LiffApiError("เชื่อมต่อไม่ได้", undefined))
            .mockRejectedValueOnce(new LiffApiError(
                "เชื่อมต่อกับ LINE ใหม่เรียบร้อยแล้ว",
                401,
                undefined,
                { recovered: true, replayed: false },
            ))
            .mockResolvedValueOnce(undefined);
        // The saved request already reserved the stock.
        mocks.fetchAvailability.mockResolvedValue([{ id: 101, availableQuantity: 0 }]);

        render(<LiffStockApp />);
        expect(await screen.findByText("กระดาษ A4")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "เพิ่มลงตะกร้า" }));
        fireEvent.click(screen.getByRole("button", { name: /เปิดตะกร้า/ }));
        fireEvent.change(screen.getByLabelText("ชื่อย่อโครงการ"), {
            target: { value: "NHF-2569" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอเบิก 1 ชิ้น" }));
        fireEvent.click(await screen.findByRole("button", { name: "ส่งคำขอเดิมอีกครั้ง" }));

        await waitFor(() => expect(mocks.fetchAvailability).toHaveBeenCalledTimes(1));
        fireEvent.click(await screen.findByRole("button", {
            name: "เปิดตะกร้า · รอยืนยันผลการส่ง",
        }));
        expect(toast.info).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอเดิมอีกครั้ง" }));
        await waitFor(() => expect(mocks.submitRequest).toHaveBeenCalledTimes(3));
        expect(mocks.submitRequest.mock.calls[2]).toEqual(mocks.submitRequest.mock.calls[0]);
        expect(mocks.submitRequest.mock.calls[1]).toEqual(mocks.submitRequest.mock.calls[0]);
    });

    it("adds nothing in the catalog while the result is unknown, and loads the requests again after clearing", async () => {
        const multiVariantCatalog = {
            ...CATALOG,
            items: [CATALOG.items[0], {
                ...CATALOG.items[0],
                id: 20,
                name: "เสื้อกิจกรรม",
                defaultVariantId: 201,
                variants: [201, 202].map((id) => ({ ...CATALOG.items[0].variants[0], id })),
            }],
        };
        mocks.fetchItems.mockResolvedValue(multiVariantCatalog);
        mocks.submitRequest.mockRejectedValueOnce(new LiffApiError("ขัดข้อง", 503));

        render(<LiffStockApp />);
        expect(await screen.findByText("เสื้อกิจกรรม")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "เพิ่มลงตะกร้า" }));
        fireEvent.click(screen.getByRole("button", { name: /เปิดตะกร้า/ }));
        fireEvent.change(screen.getByLabelText("ชื่อย่อโครงการ"), {
            target: { value: "NHF-2569" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอเบิก 1 ชิ้น" }));
        await screen.findByRole("button", { name: "ส่งคำขอเดิมอีกครั้ง" });
        fireEvent.click(screen.getByRole("button", { name: "ปิดตะกร้า" }));

        const message = "ยังไม่รู้ผลการส่งคำขอเบิกเดิม กรุณายืนยันผลในตะกร้าก่อนเพิ่มรายการ";
        vi.mocked(toast.error).mockClear();
        for (const name of [/^เพิ่ม/, /^เลือก(?!ว)/]) {
            fireEvent.click(screen.getAllByRole("button", { name })[0]);
        }
        expect(vi.mocked(toast.error).mock.calls).toEqual([[message], [message]]);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: /รอยืนยันผลการส่ง/ }));
        fireEvent.click(screen.getByRole("button", { name: "ล้างตะกร้าทั้งหมด" }));
        mocks.fetchMyRequests.mockClear();
        fireEvent.click(screen.getByRole("button", { name: "ล้างตะกร้า" }));
        await waitFor(() => expect(mocks.fetchMyRequests).toHaveBeenCalledWith(
            expect.objectContaining({ page: 1 }),
        ));
        expect(window.localStorage.getItem("stock:browse-cart:v1:user:7"))
            .toContain('"pendingIdempotency":null');
    });

    it("refreshes all cart variants with targeted availability after a deterministic conflict", async () => {
        window.localStorage.setItem("stock:browse-cart:v1:user:7", JSON.stringify({
            projectCode: "NHF-2569",
            cartItems: [
                {
                    itemId: 10,
                    itemName: "กระดาษ A4",
                    itemImageUrl: null,
                    variantId: 101,
                    variantSku: "PAPER-A4-80",
                    variantUnit: "รีม",
                    variantImageUrl: null,
                    variantAvailableQuantity: 8,
                    qty: 5,
                },
                {
                    itemId: 20,
                    itemName: "ปากกา",
                    itemImageUrl: null,
                    variantId: 202,
                    variantSku: "PEN-BLUE",
                    variantUnit: "ด้าม",
                    variantImageUrl: null,
                    variantAvailableQuantity: 2,
                    qty: 2,
                },
            ],
            pendingIdempotency: null,
        }));
        mocks.submitRequest.mockRejectedValueOnce(
            new LiffApiError("สต็อกเปลี่ยนแปลง", 409),
        ).mockResolvedValueOnce(undefined);
        mocks.fetchAvailability.mockResolvedValueOnce([
            { id: 101, availableQuantity: 3 },
            { id: 202, availableQuantity: 0 },
        ]);

        render(<LiffStockApp />);
        expect(await screen.findByText("กระดาษ A4")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /เปิดตะกร้า/ }));
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอเบิก 7 ชิ้น" }));

        await waitFor(() => expect(mocks.fetchAvailability).toHaveBeenCalledWith([
            101,
            202,
        ]));
        expect(await screen.findByRole("button", { name: "ส่งคำขอเบิก 3 ชิ้น" }))
            .toBeInTheDocument();
        expect(screen.queryByText("ปากกา")).not.toBeInTheDocument();
        expect(mocks.submitRequest).toHaveBeenCalledTimes(1);
        expect(toast.info).toHaveBeenCalledWith(
            "จำนวนวัสดุบางรายการถูกปรับตามสต็อกล่าสุด และวัสดุที่ไม่มีสต็อกพร้อมเบิกถูกนำออกจากตะกร้า",
        );

        const firstKey = mocks.submitRequest.mock.calls[0]?.[1];
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอเบิก 3 ชิ้น" }));
        await waitFor(() => expect(mocks.submitRequest).toHaveBeenCalledTimes(2));
        expect(mocks.submitRequest.mock.calls[1]?.[0]).toMatchObject({
            projectCode: "NHF-2569",
            items: [{ itemId: 10, variantId: 101, quantity: 3 }],
        });
        expect(mocks.submitRequest.mock.calls[1]?.[1]).not.toBe(firstKey);
    });

    it("keeps the newest targeted availability response when conflict refreshes overlap", async () => {
        const availabilityA = createDeferred<LiffStockVariantAvailability[]>();
        const availabilityB = createDeferred<LiffStockVariantAvailability[]>();
        mocks.submitRequest
            .mockRejectedValueOnce(new LiffApiError("สต็อกเปลี่ยนแปลง", 409))
            .mockRejectedValueOnce(new LiffApiError("สต็อกเปลี่ยนแปลง", 409));
        mocks.fetchAvailability
            .mockImplementationOnce(() => availabilityA.promise)
            .mockImplementationOnce(() => availabilityB.promise);

        render(<LiffStockApp />);
        expect(await screen.findByText("กระดาษ A4")).toBeInTheDocument();
        // The catalog that loads after the availability agrees with it.
        mocks.fetchItems.mockResolvedValue({
            ...CATALOG,
            items: [{
                ...CATALOG.items[0],
                variants: [{ ...CATALOG.items[0].variants[0], availableQuantity: 4 }],
            }],
        });
        fireEvent.click(screen.getByRole("button", { name: "เพิ่มลงตะกร้า" }));
        fireEvent.click(screen.getByRole("button", { name: /เปิดตะกร้า/ }));
        fireEvent.change(screen.getByLabelText("ชื่อย่อโครงการ"), {
            target: { value: "NHF-2569" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอเบิก 1 ชิ้น" }));

        await waitFor(() => expect(mocks.fetchAvailability).toHaveBeenCalledTimes(1));
        fireEvent.click(screen.getByRole("button", { name: "ส่งคำขอเบิก 1 ชิ้น" }));
        await waitFor(() => expect(mocks.fetchAvailability).toHaveBeenCalledTimes(2));

        availabilityB.resolve([{ id: 101, availableQuantity: 4, isAvailable: true }]);
        expect(await screen.findByText("พร้อมเบิก 4 รีม")).toBeInTheDocument();
        availabilityA.resolve([{ id: 101, availableQuantity: 0, isAvailable: false }]);
        await waitFor(() => {
            expect(screen.getByText("พร้อมเบิก 4 รีม")).toBeInTheDocument();
        });
        expect(screen.getByRole("button", { name: "ส่งคำขอเบิก 1 ชิ้น" }))
            .toBeInTheDocument();
    });

    it("keeps the newest catalog result and error state when older responses finish later", async () => {
        const catalogA = createDeferred<LiffStockCatalogResponse>();
        const catalogB = createDeferred<LiffStockCatalogResponse>();
        const resultB = createCatalogResponse("ผลลัพธ์ B", 202);
        mocks.fetchItems.mockImplementation(({ search }: { search?: string }) => {
            if (search === "กา") return catalogA.promise;
            if (search === "กระดาษ") return catalogB.promise;
            return Promise.resolve(CATALOG);
        });

        render(<LiffStockApp />);
        expect(await screen.findByText("กระดาษ A4")).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText("ค้นหาวัสดุ"), {
            target: { value: "กา" },
        });
        await waitFor(() => {
            expect(mocks.fetchItems).toHaveBeenCalledWith(
                expect.objectContaining({ search: "กา" }),
            );
        });

        fireEvent.change(screen.getByLabelText("ค้นหาวัสดุ"), {
            target: { value: "กระดาษ" },
        });
        await waitFor(() => {
            expect(mocks.fetchItems).toHaveBeenCalledWith(
                expect.objectContaining({ search: "กระดาษ" }),
            );
        });

        catalogB.resolve(resultB);
        expect(await screen.findByText("ผลลัพธ์ B")).toBeInTheDocument();
        catalogA.reject(new Error("old catalog failure"));
        await waitFor(() => expect(screen.getByText("ผลลัพธ์ B")).toBeInTheDocument());
        expect(screen.queryByRole("heading", { name: "โหลดรายการวัสดุไม่สำเร็จ" }))
            .not.toBeInTheDocument();
        expect(screen.queryByText("ผลลัพธ์ A")).not.toBeInTheDocument();
    });

    it("keeps the newest employee request history result", async () => {
        const requestA = createDeferred<LiffStockRequestsResponse>();
        const requestB = createDeferred<LiffStockRequestsResponse>();
        mocks.fetchMyRequests.mockImplementation(({ search }: { search?: string }) => {
            if (search === "เก่า") return requestA.promise;
            if (search === "ใหม่") return requestB.promise;
            return Promise.resolve(EMPTY_REQUESTS);
        });

        render(<LiffStockApp />);
        expect(await screen.findByText("กระดาษ A4")).toBeInTheDocument();
        fireEvent.mouseDown(screen.getByRole("tab", { name: "คำขอของฉัน" }), {
            button: 0,
            ctrlKey: false,
        });
        expect(await screen.findByRole("heading", { name: "ยังไม่มีประวัติการเบิก" }))
            .toBeInTheDocument();

        fireEvent.change(screen.getByLabelText("ค้นหาคำขอเบิก"), {
            target: { value: "เก่า" },
        });
        await waitFor(() => {
            expect(mocks.fetchMyRequests).toHaveBeenCalledWith(
                expect.objectContaining({ search: "เก่า" }),
            );
        });
        fireEvent.change(screen.getByLabelText("ค้นหาคำขอเบิก"), {
            target: { value: "ใหม่" },
        });
        await waitFor(() => {
            expect(mocks.fetchMyRequests).toHaveBeenCalledWith(
                expect.objectContaining({ search: "ใหม่" }),
            );
        });

        requestB.resolve(createRequestsResponse([
            createRequestSummary(202, "PROJECT-B"),
        ]));
        expect(await screen.findByText("PROJECT-B")).toBeInTheDocument();
        requestA.resolve(createRequestsResponse([
            createRequestSummary(201, "PROJECT-A"),
        ]));
        await waitFor(() => expect(screen.getByText("PROJECT-B")).toBeInTheDocument());
        expect(screen.queryByText("PROJECT-A")).not.toBeInTheDocument();
    });

    it("keeps the newest processor queue result", async () => {
        const queueA = createDeferred<LiffStockRequestsResponse>();
        const queueB = createDeferred<LiffStockRequestsResponse>();
        mocks.fetchHome.mockResolvedValue({
            workforce: { userId: 7, employeeId: 70, name: "พนักงาน ทดสอบ" },
            modules: {},
            capabilities: {
                stockCapabilities: PROCESSOR_STOCK_CAPABILITIES,
                canRequestStock: true,
                canProcessStockRequests: true,
            },
        });
        mocks.fetchProcessing.mockImplementation(({ search }: { search?: string }) => {
            if (search === "เก่า") return queueA.promise;
            if (search === "ใหม่") return queueB.promise;
            return Promise.resolve(EMPTY_REQUESTS);
        });

        render(<LiffStockApp />);
        expect(await screen.findByText("กระดาษ A4")).toBeInTheDocument();
        const processingTab = await screen.findByRole("tab", { name: /รอดำเนินการ/ });
        fireEvent.mouseDown(processingTab, { button: 0, ctrlKey: false });
        expect(await screen.findByRole("heading", { name: "ไม่มีคำขอรอดำเนินการ" }))
            .toBeInTheDocument();

        fireEvent.change(screen.getByLabelText("ค้นหาคำขอรอดำเนินการ"), {
            target: { value: "เก่า" },
        });
        await waitFor(() => {
            expect(mocks.fetchProcessing).toHaveBeenCalledWith(
                expect.objectContaining({ search: "เก่า" }),
            );
        });
        fireEvent.change(screen.getByLabelText("ค้นหาคำขอรอดำเนินการ"), {
            target: { value: "ใหม่" },
        });
        await waitFor(() => {
            expect(mocks.fetchProcessing).toHaveBeenCalledWith(
                expect.objectContaining({ search: "ใหม่" }),
            );
        });

        queueB.resolve(createRequestsResponse([
            createRequestSummary(302, "QUEUE-B", true),
        ]));
        expect(await screen.findByText("QUEUE-B")).toBeInTheDocument();
        queueA.resolve(createRequestsResponse([
            createRequestSummary(301, "QUEUE-A", true),
        ]));
        await waitFor(() => expect(screen.getByText("QUEUE-B")).toBeInTheDocument());
        expect(screen.queryByText("QUEUE-A")).not.toBeInTheDocument();
    });

    it("keeps the newest request detail when two detail loads overlap", async () => {
        const detailA = createDeferred<LiffStockRequestDetail>();
        const detailB = createDeferred<LiffStockRequestDetail>();
        mocks.fetchMyRequests.mockResolvedValue(createRequestsResponse([
            createRequestSummary(10, "PROJECT-A"),
            createRequestSummary(20, "PROJECT-B"),
        ]));
        mocks.fetchRequest.mockImplementation((requestId: number) =>
            requestId === 10 ? detailA.promise : detailB.promise,
        );

        render(<LiffStockApp />);
        expect(await screen.findByText("กระดาษ A4")).toBeInTheDocument();
        fireEvent.mouseDown(screen.getByRole("tab", { name: "คำขอของฉัน" }), {
            button: 0,
            ctrlKey: false,
        });
        expect(await screen.findByText("PROJECT-A")).toBeInTheDocument();
        const detailButtons = screen.getAllByRole("button", { name: "รายละเอียด" });
        fireEvent.click(detailButtons[0]);
        fireEvent.click(detailButtons[1]);

        detailB.resolve(createProcessorDetail(20, 2));
        expect(await screen.findByRole("heading", { name: "รายละเอียดคำขอ #20" }))
            .toBeInTheDocument();
        detailA.resolve(createProcessorDetail(10, 5));
        await waitFor(() => {
            expect(screen.getByRole("heading", { name: "รายละเอียดคำขอ #20" }))
                .toBeInTheDocument();
        });
        expect(screen.queryByRole("heading", { name: "รายละเอียดคำขอ #10" }))
            .not.toBeInTheDocument();
    });

    it("rejects malformed deep links without calling the detail API", async () => {
        mocks.search = "requestId=../71&action=issue";
        const view = render(<LiffStockApp />);

        expect(await screen.findByText(
            "ลิงก์คำขอเบิกไม่ถูกต้อง กำลังแสดง Stock ตามปกติ",
        )).toBeInTheDocument();
        expect(mocks.fetchRequest).not.toHaveBeenCalled();

        view.rerender(<LiffStockApp />);
        expect(mocks.fetchRequest).not.toHaveBeenCalled();

        mocks.search = "";
        view.rerender(<LiffStockApp />);
        expect(screen.queryByText("ลิงก์คำขอเบิกไม่ถูกต้อง กำลังแสดง Stock ตามปกติ"))
            .not.toBeInTheDocument();

        mocks.search = "requestId=../71&action=issue";
        view.rerender(<LiffStockApp />);
        expect(await screen.findByText(
            "ลิงก์คำขอเบิกไม่ถูกต้อง กำลังแสดง Stock ตามปกติ",
        )).toBeInTheDocument();
        expect(mocks.fetchRequest).not.toHaveBeenCalled();
    });

    it("rejects unsafe integer Stock deep links without opening detail", async () => {
        mocks.search = "requestId=9007199254740992&action=review";
        render(<LiffStockApp />);

        expect(await screen.findByText(
            "ลิงก์คำขอเบิกไม่ถูกต้อง กำลังแสดง Stock ตามปกติ",
        )).toBeInTheDocument();
        expect(mocks.fetchRequest).not.toHaveBeenCalled();
    });
});
