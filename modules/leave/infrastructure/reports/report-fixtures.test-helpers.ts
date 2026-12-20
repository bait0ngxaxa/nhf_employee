import type { LeaveBalanceByType } from "@/modules/leave/domain/analytics";
import type { LeaveType } from "@prisma/client";

import type {
    LeaveExportBalanceEmployee,
    LeaveExportRequest,
    LeaveReportWorkbookInput,
} from "./report-types";

export function balances(
    used: Partial<Record<LeaveType, number>> = {},
    entitlement: Partial<Record<LeaveType, number>> = {},
): Record<LeaveType, LeaveBalanceByType> {
    const make = (type: LeaveType, defaultEntitlement: number): LeaveBalanceByType => {
        const entitlementHalfDays = entitlement[type] ?? defaultEntitlement;
        const usedHalfDays = used[type] ?? 0;
        return { entitlementHalfDays, usedHalfDays, remainingHalfDays: entitlementHalfDays - usedHalfDays };
    };
    return { SICK: make("SICK", 60), PERSONAL: make("PERSONAL", 12), VACATION: make("VACATION", 12) };
}

export function balanceEmployee(overrides: Partial<LeaveExportBalanceEmployee> = {}): LeaveExportBalanceEmployee {
    return {
        id: 1,
        name: "สมชาย ใจดี",
        position: "เจ้าหน้าที่",
        departmentName: "การเงิน",
        balances: balances({ VACATION: 10 }),
        carryCredits: [],
        ...overrides,
    };
}

export function exportRequest(overrides: Partial<LeaveExportRequest> = {}): LeaveExportRequest {
    return {
        id: "r1",
        employeeId: 1,
        leaveType: "VACATION",
        status: "APPROVED",
        startDate: new Date("2031-05-29T00:00:00.000Z"),
        endDate: new Date("2031-06-04T00:00:00.000Z"),
        period: "FULL_DAY",
        publicDates: new Set<string>(),
        durationHalfDays: 10,
        overQuotaHalfDays: 2,
        createdAt: new Date("2031-05-01T03:00:00.000Z"),
        content: {
            kind: "text",
            reason: "พาลูกไปหาหมอ",
            emergencyReason: null,
            specialReason: "งานเร่งด่วนที่บ้าน",
            rejectReason: null,
            notTakenReason: null,
        },
        ...overrides,
    };
}

export function workbookInput(overrides: Partial<LeaveReportWorkbookInput> = {}): LeaveReportWorkbookInput {
    const employee = balanceEmployee();
    return {
        view: "assigned",
        year: 2031,
        fromMonth: 1,
        toMonth: 12,
        balancePopulation: [employee],
        requests: [exportRequest()],
        employees: new Map([[employee.id, employee]]),
        ...overrides,
    };
}
