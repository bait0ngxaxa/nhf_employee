import type * as AuthorizationModule from "../authorization";
import type * as TransactionModule from "@/lib/db/transaction";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockDeep, mockReset } from "vitest-mock-extended";
import type { LeaveCarryCredit, LeaveQuota, Prisma } from "@prisma/client";

import { grantLeaveCarryCredit } from "./grant";
import { updateLeaveCarryCredit } from "./update";
import { LeaveCarryCreditError } from "./shared";
import {
    buildLeaveAuthorizationContext,
    LeaveCapabilityDeniedError,
    resolveLeaveCapabilityInTransaction,
} from "../authorization";
import {
    createLeaveCarryCreditAuditInTransaction,
    lockEmployeeRows,
} from "../../infrastructure/persistence/transaction";
import {
    ensureLeaveQuotaForYear,
    reconcileLeaveQuotaForward,
} from "../../domain/quota-entitlement";
import { runSerializableTransaction } from "@/lib/db/transaction";
import { TEST_REQUEST_METADATA } from "@/__tests__/helpers/request-client-metadata";

vi.mock("@/lib/db/transaction", async (original) => ({
    ...await original<typeof TransactionModule>(),
    runSerializableTransaction: vi.fn(),
}));
vi.mock("../authorization", async (original) => ({
    ...await original<typeof AuthorizationModule>(),
    resolveLeaveCapabilityInTransaction: vi.fn(),
}));
vi.mock("../../infrastructure/persistence/transaction", () => ({
    createLeaveCarryCreditAuditInTransaction: vi.fn(),
    lockEmployeeRows: vi.fn(),
}));
vi.mock("../../domain/quota-entitlement", () => ({
    ensureLeaveQuotaForYear: vi.fn(),
    reconcileLeaveQuotaForward: vi.fn(),
}));

const NOW = new Date("2027-03-01T03:00:00.000Z");
const HR_USER_ID = 10;
const HR_EMPLOYEE_ID = 1;
const TARGET_EMPLOYEE_ID = 42;

const tx = mockDeep<Prisma.TransactionClient>();

function actorFor(employeeId: number) {
    return {
        userEmail: "hr@example.test",
        requestMetadata: TEST_REQUEST_METADATA,
        authorization: buildLeaveAuthorizationContext({ id: HR_USER_ID, role: "USER" }, employeeId, "DASHBOARD"),
    };
}

function grantedAuthorization(employeeId: number) {
    return {
        capability: "leave.carry_credit.manage",
        scopes: ["ALL"],
        defaultScopes: [],
        actor: { userId: HR_USER_ID, employeeId, systemRole: "USER", channel: "DASHBOARD" },
        decision: { capability: "leave.carry_credit.manage", allowed: true, scopes: ["ALL"], grants: [] },
    } as never;
}

function quota(carryBalanceHalfDays: number, usedHalfDays = 0): LeaveQuota {
    return {
        id: "quota-2027-vacation",
        employeeId: TARGET_EMPLOYEE_ID,
        year: 2027,
        leaveType: "VACATION",
        totalHalfDays: 12,
        carryBalanceHalfDays,
        usedHalfDays,
    };
}

function storedCredit(overrides: Partial<LeaveCarryCredit> = {}): LeaveCarryCredit {
    return {
        id: "credit-1",
        employeeId: TARGET_EMPLOYEE_ID,
        leaveType: "VACATION",
        year: 2027,
        halfDays: 10,
        reason: "ยืนยันจากสมุดลาเดิม",
        createdById: HR_USER_ID,
        isSelfGrant: false,
        updatedById: null,
        createdAt: new Date("2027-02-01T00:00:00.000Z"),
        updatedAt: new Date("2027-02-01T00:00:00.000Z"),
        ...overrides,
    };
}

const grantInput = {
    employeeId: TARGET_EMPLOYEE_ID,
    leaveType: "VACATION" as const,
    days: 5,
    reason: "ยืนยันจากสมุดลาเดิม",
};

/** Hired long before the system: every year from 2027 carries over. */
const employeeDates = {
    hireDate: new Date("2015-06-01T00:00:00.000Z"),
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
};

function activeEmployee(id = TARGET_EMPLOYEE_ID, status = "ACTIVE") {
    return { id, firstName: "สมชาย", lastName: "ใจดี", nickname: null, status, deletedAt: null, ...employeeDates } as never;
}

beforeEach(() => {
    vi.clearAllMocks();
    mockReset(tx);
    vi.mocked(runSerializableTransaction).mockImplementation((callback) => callback(tx));
    vi.mocked(resolveLeaveCapabilityInTransaction).mockResolvedValue(grantedAuthorization(HR_EMPLOYEE_ID));
    tx.employee.findUnique.mockResolvedValue(activeEmployee());
    tx.leaveCarryCredit.findUnique.mockResolvedValue(null);
    tx.leaveCarryCredit.create.mockImplementation((async (args: { data: Partial<LeaveCarryCredit> }) =>
        storedCredit({ ...args.data })) as never);
    tx.leaveQuota.findMany.mockResolvedValue([]);
    vi.mocked(ensureLeaveQuotaForYear).mockResolvedValue(quota(10));
});

function callOrder(mock: { mock: { invocationCallOrder: number[] } }): number {
    const [order] = mock.mock.invocationCallOrder;
    if (order === undefined) throw new Error("mock was not called");
    return order;
}

describe("grantLeaveCarryCredit", () => {
    it("adds 5 days to the 6-day entitlement (11) with a revision and a text-free audit", async () => {
        const result = await grantLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), grantInput, NOW);

        expect(resolveLeaveCapabilityInTransaction).toHaveBeenCalledWith(
            tx, expect.anything(), "leave.carry_credit.manage",
        );
        expect(lockEmployeeRows).toHaveBeenCalledWith(tx, [TARGET_EMPLOYEE_ID]);
        expect(tx.leaveCarryCredit.create).toHaveBeenCalledWith({
            data: {
                employeeId: TARGET_EMPLOYEE_ID,
                leaveType: "VACATION",
                year: 2027,
                halfDays: 10,
                reason: grantInput.reason,
                createdById: HR_USER_ID,
                isSelfGrant: false,
            },
        });
        expect(ensureLeaveQuotaForYear).toHaveBeenLastCalledWith(tx, {
            employeeId: TARGET_EMPLOYEE_ID,
            employee: expect.objectContaining(employeeDates),
            year: 2027,
            leaveType: "VACATION",
        });
        expect(tx.leaveCarryCreditRevision.create).toHaveBeenCalledTimes(1);
        expect(tx.leaveCarryCreditRevision.create).toHaveBeenCalledWith({
            data: {
                carryCreditId: "credit-1",
                halfDays: 10,
                reason: grantInput.reason,
                correctionReason: null,
                changedById: HR_USER_ID,
            },
        });
        expect(reconcileLeaveQuotaForward).toHaveBeenCalledWith(tx, quota(10), expect.objectContaining(employeeDates));
        expect(result).toMatchObject({
            changed: true,
            effectiveEntitlementBeforeDays: 6,
            effectiveEntitlementAfterDays: 11,
            credit: { days: 5, year: 2027, isSelfGrant: false },
        });
        expect(createLeaveCarryCreditAuditInTransaction).toHaveBeenCalledWith(
            tx,
            "LEAVE_CARRY_CREDIT_GRANT",
            { userId: HR_USER_ID, userEmail: "hr@example.test", requestMetadata: TEST_REQUEST_METADATA },
            {
                before: { effectiveEntitlementDays: 6 },
                after: {
                    effectiveEntitlementDays: 11,
                    creditDays: 5,
                },
                metadata: {
                    carryCreditId: "credit-1",
                    employeeId: TARGET_EMPLOYEE_ID,
                    employeeName: "สมชาย ใจดี",
                    leaveType: "VACATION",
                    year: 2027,
                    isSelfGrant: false,
                },
            },
        );
    });

    it("writes the credit and revision before touching any quota row", async () => {
        tx.leaveQuota.findMany.mockResolvedValue([quota(4, 2)]);

        const result = await grantLeaveCarryCredit(
            actorFor(HR_EMPLOYEE_ID), grantInput, new Date("2028-03-01T03:00:00.000Z"),
        );

        const insertedAt = callOrder(tx.leaveCarryCredit.create);
        expect(callOrder(tx.leaveCarryCreditRevision.create)).toBeGreaterThan(insertedAt);
        expect(callOrder(tx.leaveQuota.findMany)).toBeGreaterThan(insertedAt);
        expect(callOrder(vi.mocked(ensureLeaveQuotaForYear))).toBeGreaterThan(insertedAt);
        expect(callOrder(vi.mocked(lockEmployeeRows))).toBeLessThan(insertedAt);
        expect(ensureLeaveQuotaForYear).toHaveBeenCalledTimes(1);
        expect(tx.leaveQuota.findMany).toHaveBeenCalledWith({
            where: { employeeId: TARGET_EMPLOYEE_ID, leaveType: "VACATION", year: { lte: 2028 } },
        });
        // "before" is projected read-only without the new credit: 2027 closes at
        // 12 + 4 - 2 = 14 half days, so 2028 opens at 12 + 14 = 26 half days (13 days).
        expect(result.effectiveEntitlementBeforeDays).toBe(13);
        // "after" still comes from the ensured quota row.
        expect(result.effectiveEntitlementAfterDays).toBe(11);
    });

    it("allows a self-grant and records isSelfGrant = true", async () => {
        vi.mocked(resolveLeaveCapabilityInTransaction).mockResolvedValue(grantedAuthorization(TARGET_EMPLOYEE_ID));

        await grantLeaveCarryCredit(actorFor(TARGET_EMPLOYEE_ID), grantInput, NOW);

        expect(tx.leaveCarryCredit.create).toHaveBeenCalledWith({
            data: expect.objectContaining({ isSelfGrant: true }),
        });
        expect(vi.mocked(createLeaveCarryCreditAuditInTransaction).mock.calls[0]?.[3])
            .toMatchObject({ metadata: { isSelfGrant: true } });
    });

    it("credits half a day", async () => {
        await grantLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), { ...grantInput, days: 0.5 }, NOW);
        expect(tx.leaveCarryCredit.create).toHaveBeenCalledWith({
            data: expect.objectContaining({ leaveType: "VACATION", halfDays: 1 }),
        });
    });

    it("rejects a duplicate credit with a deterministic 409", async () => {
        tx.leaveCarryCredit.findUnique.mockResolvedValue({ id: "credit-1" } as never);

        await expect(grantLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), grantInput, NOW)).rejects.toMatchObject({
            statusCode: 409,
            message: "เคยเพิ่มยอดลาสะสมเดิมประเภทนี้ให้พนักงานคนนี้แล้ว",
        });
        expect(tx.leaveCarryCredit.create).not.toHaveBeenCalled();
        expect(tx.leaveCarryCreditRevision.create).not.toHaveBeenCalled();
        expect(createLeaveCarryCreditAuditInTransaction).not.toHaveBeenCalled();
    });

    it("maps a unique-constraint race to the same 409", async () => {
        tx.leaveCarryCredit.create.mockRejectedValue(Object.assign(new Error("Unique constraint"), { code: "P2002" }));

        await expect(grantLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), grantInput, NOW)).rejects.toMatchObject({ statusCode: 409 });
        expect(tx.leaveCarryCreditRevision.create).not.toHaveBeenCalled();
        expect(createLeaveCarryCreditAuditInTransaction).not.toHaveBeenCalled();
    });

    it.each([
        ["a removed referenceNo field (strict schema)", { referenceNo: "HR-2027-001" }],
        ["a non half-day step", { days: 1.25 }],
        ["zero days", { days: 0 }],
        ["more than 14 days", { days: 14.5 }],
        ["sick leave", { leaveType: "SICK" }],
        ["personal leave", { leaveType: "PERSONAL" }],
        ["a too-short reason", { reason: "ok" }],
    ])("rejects %s with 400 before opening a transaction", async (_label, override) => {
        await expect(grantLeaveCarryCredit(
            actorFor(HR_EMPLOYEE_ID),
            { ...grantInput, ...override } as never,
            NOW,
        )).rejects.toMatchObject({ statusCode: 400 });
        expect(runSerializableTransaction).not.toHaveBeenCalled();
    });

    it("rejects client-supplied year or actor fields", async () => {
        await expect(grantLeaveCarryCredit(
            actorFor(HR_EMPLOYEE_ID),
            { ...grantInput, year: 2020 } as never,
            NOW,
        )).rejects.toBeInstanceOf(LeaveCarryCreditError);
    });

    it("rejects an inactive employee with 400", async () => {
        tx.employee.findUnique.mockResolvedValue(activeEmployee(TARGET_EMPLOYEE_ID, "INACTIVE"));

        await expect(grantLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), grantInput, NOW)).rejects.toMatchObject({ statusCode: 400 });
        expect(tx.leaveCarryCredit.create).not.toHaveBeenCalled();
    });

    it("rejects an unknown employee with 404", async () => {
        tx.employee.findUnique.mockResolvedValue(null);

        await expect(grantLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), grantInput, NOW)).rejects.toMatchObject({ statusCode: 404 });
    });

    it("propagates a missing capability as a denial without writing", async () => {
        vi.mocked(resolveLeaveCapabilityInTransaction).mockRejectedValue(
            new LeaveCapabilityDeniedError("leave.carry_credit.manage", "NO_APPLICABLE_GRANT"),
        );

        await expect(grantLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), grantInput, NOW))
            .rejects.toBeInstanceOf(LeaveCapabilityDeniedError);
        expect(tx.leaveCarryCredit.create).not.toHaveBeenCalled();
    });

    it("uses the server leave year, not the client clock", async () => {
        await grantLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), grantInput, new Date("2027-12-31T18:00:00.000Z"));
        // 2027-12-31T18:00Z is already 2028-01-01 in Asia/Bangkok.
        expect(tx.leaveCarryCredit.create).toHaveBeenCalledWith({ data: expect.objectContaining({ year: 2028 }) });
    });
});

describe("updateLeaveCarryCredit", () => {
    const updateInput = {
        carryCreditId: "credit-1",
        days: 4.5,
        reason: "ยืนยันจากสมุดลาเดิมฉบับแก้ไข",
        correctionReason: "บันทึกจำนวนวันผิด",
    };

    beforeEach(() => {
        tx.leaveCarryCredit.findUnique.mockResolvedValue(storedCredit());
        tx.leaveCarryCredit.update.mockImplementation((async (args: { data: Partial<LeaveCarryCredit> }) =>
            storedCredit({ ...args.data })) as never);
        vi.mocked(ensureLeaveQuotaForYear).mockReset().mockResolvedValue(quota(9));
    });

    it("corrects the current-year credit, appends a revision and audits non-text values", async () => {
        const result = await updateLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), updateInput, NOW);

        expect(lockEmployeeRows).toHaveBeenCalledWith(tx, [TARGET_EMPLOYEE_ID]);
        expect(tx.leaveCarryCredit.update).toHaveBeenCalledWith({
            where: { id: "credit-1" },
            data: {
                halfDays: 9,
                reason: updateInput.reason,
                updatedById: HR_USER_ID,
            },
        });
        expect(reconcileLeaveQuotaForward).toHaveBeenCalledWith(tx, quota(9), expect.objectContaining(employeeDates));
        expect(result).toMatchObject({ changed: true, effectiveEntitlementBeforeDays: 11, effectiveEntitlementAfterDays: 10.5 });
        expect(tx.leaveCarryCreditRevision.create).toHaveBeenCalledTimes(1);
        expect(tx.leaveCarryCreditRevision.create).toHaveBeenCalledWith({
            data: {
                carryCreditId: "credit-1",
                halfDays: 9,
                reason: updateInput.reason,
                correctionReason: "บันทึกจำนวนวันผิด",
                changedById: HR_USER_ID,
            },
        });
        expect(createLeaveCarryCreditAuditInTransaction).toHaveBeenCalledWith(
            tx,
            "LEAVE_CARRY_CREDIT_UPDATE",
            { userId: HR_USER_ID, userEmail: "hr@example.test", requestMetadata: TEST_REQUEST_METADATA },
            {
                before: { effectiveEntitlementDays: 11, creditDays: 5 },
                after: { effectiveEntitlementDays: 10.5, creditDays: 4.5 },
                metadata: {
                    carryCreditId: "credit-1",
                    employeeId: TARGET_EMPLOYEE_ID,
                    employeeName: "สมชาย ใจดี",
                    leaveType: "VACATION",
                    year: 2027,
                    isSelfGrant: false,
                    changedFields: ["days", "reason"],
                    hasCorrectionReason: true,
                    isSelfCorrection: false,
                },
            },
        );
    });

    it("treats an identical retry as a no-op without writes or audit", async () => {
        const result = await updateLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), {
            ...updateInput, days: 5, reason: "ยืนยันจากสมุดลาเดิม",
        }, NOW);

        expect(result).toMatchObject({
            changed: false,
            effectiveEntitlementBeforeDays: 11,
            effectiveEntitlementAfterDays: 11,
        });
        expect(tx.leaveCarryCredit.update).not.toHaveBeenCalled();
        expect(tx.leaveCarryCreditRevision.create).not.toHaveBeenCalled();
        expect(createLeaveCarryCreditAuditInTransaction).not.toHaveBeenCalled();
        expect(ensureLeaveQuotaForYear).not.toHaveBeenCalled();
        expect(reconcileLeaveQuotaForward).not.toHaveBeenCalled();
        expect(tx.leaveQuota.upsert).not.toHaveBeenCalled();
        expect(tx.leaveQuota.update).not.toHaveBeenCalled();
        expect(tx.leaveQuota.create).not.toHaveBeenCalled();
    });

    it("updates the credit row before touching any quota row", async () => {
        await updateLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), updateInput, NOW);

        const updatedAt = callOrder(tx.leaveCarryCredit.update);
        expect(callOrder(tx.leaveCarryCreditRevision.create)).toBeGreaterThan(updatedAt);
        expect(callOrder(tx.leaveQuota.findMany)).toBeGreaterThan(updatedAt);
        expect(callOrder(vi.mocked(ensureLeaveQuotaForYear))).toBeGreaterThan(updatedAt);
        expect(ensureLeaveQuotaForYear).toHaveBeenCalledTimes(1);
    });

    it("records only the fields that changed", async () => {
        await updateLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), {
            ...updateInput, days: 5,
        }, NOW);

        const details = vi.mocked(createLeaveCarryCreditAuditInTransaction).mock.calls[0]?.[3];
        expect(details).toMatchObject({ metadata: { changedFields: ["reason"], hasCorrectionReason: true } });
        expect(JSON.stringify(details)).not.toContain(updateInput.reason);
        expect(JSON.stringify(details)).not.toContain(updateInput.correctionReason);
    });

    it("keeps past-year records read-only with 400", async () => {
        tx.leaveCarryCredit.findUnique.mockResolvedValue(storedCredit({ year: 2026 }));

        await expect(updateLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), updateInput, NOW)).rejects.toMatchObject({
            statusCode: 400,
            message: "รายการยอดลาสะสมเดิมของปีที่ผ่านมาแก้ไขไม่ได้",
        });
        expect(tx.leaveCarryCredit.update).not.toHaveBeenCalled();
    });

    it("keeps a personal credit from before ADR 0006 read-only with 400", async () => {
        tx.leaveCarryCredit.findUnique.mockResolvedValue(storedCredit({ leaveType: "PERSONAL" }));

        await expect(updateLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), updateInput, NOW)).rejects.toMatchObject({
            statusCode: 400,
            message: "ยอดลาสะสมเดิมใช้ได้เฉพาะลาพักร้อน",
        });
        expect(tx.leaveCarryCredit.update).not.toHaveBeenCalled();
        expect(tx.leaveCarryCreditRevision.create).not.toHaveBeenCalled();
    });

    it("requires a correction reason", async () => {
        await expect(updateLeaveCarryCredit(
            actorFor(HR_EMPLOYEE_ID),
            { ...updateInput, correctionReason: " " },
            NOW,
        )).rejects.toMatchObject({ statusCode: 400 });
    });

    it("returns 404 for an unknown credit", async () => {
        tx.leaveCarryCredit.findUnique.mockResolvedValue(null);

        await expect(updateLeaveCarryCredit(actorFor(HR_EMPLOYEE_ID), updateInput, NOW)).rejects.toMatchObject({ statusCode: 404 });
    });
});
