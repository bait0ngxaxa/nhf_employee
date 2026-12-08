// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const {
    requireLiffWorkforceSessionMock,
    getLiffCapabilitiesMock,
    getLiffHomeModulesMock,
} = vi.hoisted(() => ({
    requireLiffWorkforceSessionMock: vi.fn(),
    getLiffCapabilitiesMock: vi.fn(),
    getLiffHomeModulesMock: vi.fn(),
}));

vi.mock("@/modules/line", () => ({
    requireLiffWorkforceSession: requireLiffWorkforceSessionMock,
    getLiffCapabilities: getLiffCapabilitiesMock,
    getLiffHomeModules: getLiffHomeModulesMock,
}));

import { GET } from "@/app/api/line/home/route";

const AUTH = {
    ok: true as const,
    user: {
        id: 10,
        role: "USER",
        email: "employee@example.com",
        name: "พนักงาน ทดสอบ",
    },
    employeeId: 20,
};

const MODULES = {
    stock: { enabled: true, status: "coming-soon" as const },
    leave: { enabled: true, status: "available" as const },
    routine: { enabled: true, status: "available" as const },
    it: { enabled: true, status: "available" as const },
};

const CAPABILITIES = {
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
    canRequestStock: true,
    canProcessStockRequests: false,
    canRequestLeave: true,
    canApproveLeave: false,
    leaveCapabilities: {
        canReadOwnRequests: true,
        canReadAssignedApprovals: false,
        canCreateOwnRequests: true,
        canCancelOwnRequests: true,
        canApproveAssignedRequests: false,
        canDecideAssignedCancellations: false,
        canRequestOwnNotTaken: true,
        canConfirmAssignedNotTaken: false,
        canManageApprovers: false,
        canManageCarryCredits: false,
        canReadLeaveReports: { assigned: false, organization: false },
        canExportLeaveReports: { assigned: false, organization: false },
        canManageRecovery: false,
    },
    canCreateOwnRoutine: true,
    routineCapabilities: {
        canReadTasks: true,
        canCreateTasks: true,
        canUpdateTasks: true,
        canDeleteTasks: true,
        canReadOccurrences: false,
        canOverrideOccurrences: false,
        canReassignOccurrences: false,
        canChangeOccurrenceDueDate: false,
        canExportTasks: false,
        canReadSummary: true,
        canReadAllSummary: false,
        canReadReference: true,
    },
    itCapabilities: {
        canReadOwnTickets: true,
        canReadAllTickets: false,
        canCreateOwnTickets: true,
        canCommentOwnTickets: true,
        canCommentAllTickets: false,
        canManageTickets: false,
        canReadAnalytics: false,
    },
};

describe("LIFF home API", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        requireLiffWorkforceSessionMock.mockResolvedValue(AUTH);
        getLiffHomeModulesMock.mockReturnValue(MODULES);
        getLiffCapabilitiesMock.mockResolvedValue(CAPABILITIES);
    });

    it("returns only the server-derived workforce, module, and capability contract", async () => {
        const response = await GET();

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toEqual({
            workforce: {
                userId: 10,
                employeeId: 20,
                name: "พนักงาน ทดสอบ",
            },
            modules: MODULES,
            capabilities: CAPABILITIES,
        });
        expect(getLiffCapabilitiesMock).toHaveBeenCalledWith(AUTH);
        expect(getLiffCapabilitiesMock).toHaveBeenCalledTimes(1);
        expect(getLiffHomeModulesMock).toHaveBeenCalledWith(CAPABILITIES);
        expect(getLiffHomeModulesMock).toHaveBeenCalledTimes(1);
        expect(getLiffCapabilitiesMock.mock.invocationCallOrder[0]).toBeLessThan(
            getLiffHomeModulesMock.mock.invocationCallOrder[0],
        );
    });

    it("returns the existing LIFF session failure without querying capabilities", async () => {
        requireLiffWorkforceSessionMock.mockResolvedValueOnce({
            ok: false,
            response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
        });

        const response = await GET();

        expect(response.status).toBe(401);
        expect(getLiffCapabilitiesMock).not.toHaveBeenCalled();
        expect(getLiffHomeModulesMock).not.toHaveBeenCalled();
    });
});
