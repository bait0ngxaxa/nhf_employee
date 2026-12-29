import type { LeaveQuota, Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

import {
    ensureLeaveQuotaForYear,
    reconcileLeaveQuotaForward,
} from "./quota-entitlement";

/** Hired long before the system: every year from 2027 carries over. */
const employee = {
    hireDate: new Date("2015-06-01T00:00:00.000Z"),
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
};

function createQuota(overrides: Partial<LeaveQuota> = {}): LeaveQuota {
    return {
        id: "quota-2027",
        employeeId: 10,
        year: 2027,
        leaveType: "PERSONAL",
        totalHalfDays: 20,
        carryBalanceHalfDays: 0,
        usedHalfDays: 12,
        ...overrides,
    };
}

function createQuotaClientMock(
    credits: Array<{ year: number; halfDays: number }> = [],
) {
    const leaveQuota = {
        findFirst: vi.fn(),
        findMany: vi.fn(),
        upsert: vi.fn(),
        update: vi.fn(),
    };
    const queryRaw = vi.fn().mockResolvedValue(credits);

    return {
        leaveQuota,
        queryRaw,
        tx: { leaveQuota, $queryRaw: queryRaw } as unknown as Prisma.TransactionClient,
    };
}

function rawSql(call: unknown[] | undefined): string {
    const strings = call?.[0];
    return Array.isArray(strings) ? strings.join("?") : "";
}

describe("leave quota entitlement service", () => {
    it("starts the first live quota year with zero carry", async () => {
        const { leaveQuota, tx } = createQuotaClientMock();
        const created = createQuota({
            year: 2027,
            usedHalfDays: 0,
        });
        leaveQuota.findFirst.mockResolvedValue(null);
        leaveQuota.upsert.mockResolvedValue(created);

        await ensureLeaveQuotaForYear(tx, {
            employeeId: 10,
            employee,
            year: 2027,
            leaveType: "PERSONAL",
        });

        expect(leaveQuota.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                update: {
                    totalHalfDays: 20,
                    carryBalanceHalfDays: 0,
                },
                create: expect.objectContaining({
                    totalHalfDays: 20,
                    carryBalanceHalfDays: 0,
                    usedHalfDays: 0,
                }),
            }),
        );
    });

    it("starts sick leave of the first live quota year with zero carry", async () => {
        const { leaveQuota, tx } = createQuotaClientMock();
        leaveQuota.findFirst.mockResolvedValue(null);
        leaveQuota.upsert.mockResolvedValue(createQuota({
            id: "sick-2027",
            year: 2027,
            leaveType: "SICK",
            totalHalfDays: 60,
            carryBalanceHalfDays: 0,
            usedHalfDays: 0,
        }));

        await ensureLeaveQuotaForYear(tx, {
            employeeId: 10,
            employee,
            year: 2027,
            leaveType: "SICK",
        });

        expect(leaveQuota.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                update: {
                    totalHalfDays: 60,
                    carryBalanceHalfDays: 0,
                },
                create: expect.objectContaining({
                    totalHalfDays: 60,
                    carryBalanceHalfDays: 0,
                }),
            }),
        );
    });

    it("provisions a target year with the debt left after a missing intermediate year", async () => {
        const { leaveQuota, tx } = createQuotaClientMock();
        const quota2027 = createQuota({ usedHalfDays: 44 });
        const quota2029 = createQuota({
            id: "quota-2029",
            year: 2029,
            carryBalanceHalfDays: -4,
            usedHalfDays: 0,
        });
        leaveQuota.findFirst.mockResolvedValue(quota2027);
        leaveQuota.upsert.mockResolvedValue(quota2029);

        const result = await ensureLeaveQuotaForYear(tx, {
            employeeId: 10,
            employee,
            year: 2029,
            leaveType: "PERSONAL",
        });

        expect(result).toEqual(quota2029);
        expect(leaveQuota.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                update: {
                    totalHalfDays: 20,
                    carryBalanceHalfDays: -4,
                },
                create: expect.objectContaining({
                    year: 2029,
                    carryBalanceHalfDays: -4,
                }),
            }),
        );
    });

    it("cascades restored historical usage without rewriting future usage", async () => {
        const { leaveQuota, tx } = createQuotaClientMock();
        const vacation = { leaveType: "VACATION", totalHalfDays: 12 } as const;
        const restored2027 = createQuota({ ...vacation, usedHalfDays: 10 });
        const quota2028 = createQuota({
            ...vacation, id: "quota-2028", year: 2028, carryBalanceHalfDays: -4, usedHalfDays: 10,
        });
        const quota2029 = createQuota({
            ...vacation, id: "quota-2029", year: 2029, carryBalanceHalfDays: -2, usedHalfDays: 4,
        });
        leaveQuota.findMany.mockResolvedValue([quota2028, quota2029]);
        leaveQuota.update
            .mockResolvedValueOnce({ ...quota2028, carryBalanceHalfDays: 2 })
            .mockResolvedValueOnce({ ...quota2029, carryBalanceHalfDays: 4 });

        await reconcileLeaveQuotaForward(tx, restored2027, employee);

        expect(leaveQuota.update).toHaveBeenNthCalledWith(1, {
            where: { id: "quota-2028" },
            data: { totalHalfDays: 12, carryBalanceHalfDays: 2 },
        });
        expect(leaveQuota.update).toHaveBeenNthCalledWith(2, {
            where: { id: "quota-2029" },
            data: { totalHalfDays: 12, carryBalanceHalfDays: 4 },
        });
        for (const call of leaveQuota.update.mock.calls) {
            expect(call[0].data).not.toHaveProperty("usedHalfDays");
        }
        expect(quota2028.usedHalfDays).toBe(10);
        expect(quota2029.usedHalfDays).toBe(4);
    });

    it("deducts overused sick leave from later rows and restores them", async () => {
        const { leaveQuota, tx } = createQuotaClientMock();
        const sick = { leaveType: "SICK", totalHalfDays: 60 } as const;
        const quota2028 = createQuota({
            ...sick, id: "sick-2028", year: 2028, carryBalanceHalfDays: 0, usedHalfDays: 0,
        });
        leaveQuota.findMany.mockResolvedValueOnce([quota2028]);
        leaveQuota.update.mockResolvedValue(quota2028);

        await reconcileLeaveQuotaForward(tx, createQuota({ ...sick, usedHalfDays: 70 }), employee);
        expect(leaveQuota.update).toHaveBeenLastCalledWith({
            where: { id: "sick-2028" },
            data: { totalHalfDays: 60, carryBalanceHalfDays: -10 },
        });

        leaveQuota.findMany.mockResolvedValueOnce([{ ...quota2028, carryBalanceHalfDays: -10 }]);
        await reconcileLeaveQuotaForward(tx, createQuota({ ...sick, usedHalfDays: 50 }), employee);
        expect(leaveQuota.update).toHaveBeenLastCalledWith({
            where: { id: "sick-2028" },
            data: { totalHalfDays: 60, carryBalanceHalfDays: 0 },
        });
    });

    it("normalizes base entitlement without changing usage", async () => {
        const { leaveQuota, tx } = createQuotaClientMock();
        const changedQuota = createQuota({
            totalHalfDays: 18,
            usedHalfDays: 7,
        });
        leaveQuota.update.mockResolvedValue({
            ...changedQuota,
            totalHalfDays: 20,
        });
        leaveQuota.findMany.mockResolvedValue([]);

        await reconcileLeaveQuotaForward(tx, changedQuota, employee);

        expect(leaveQuota.update).toHaveBeenCalledWith({
            where: { id: changedQuota.id },
            data: { totalHalfDays: 20 },
        });
        expect(leaveQuota.update.mock.calls[0]?.[0].data).not.toHaveProperty(
            "usedHalfDays",
        );
        expect(changedQuota.usedHalfDays).toBe(7);
    });

    it("adds a legacy credit of the first live year with a locking read (6 + 5 = 11)", async () => {
        const { leaveQuota, queryRaw, tx } = createQuotaClientMock([{ year: 2027, halfDays: 10 }]);
        leaveQuota.findFirst.mockResolvedValue(null);
        leaveQuota.upsert.mockResolvedValue(createQuota({ year: 2027, leaveType: "VACATION" }));

        await ensureLeaveQuotaForYear(tx, { employeeId: 10, employee, year: 2027, leaveType: "VACATION" });

        expect(rawSql(queryRaw.mock.calls[0])).toMatch(/SELECT year, halfDays\s+FROM leave_carry_credits[\s\S]*FOR SHARE/);
        expect(queryRaw.mock.calls[0]?.slice(1)).toEqual([10, "VACATION"]);
        expect(leaveQuota.upsert).toHaveBeenCalledWith(expect.objectContaining({
            update: { totalHalfDays: 12, carryBalanceHalfDays: 10 },
            create: expect.objectContaining({ totalHalfDays: 12, carryBalanceHalfDays: 10, usedHalfDays: 0 }),
        }));
    });

    it.each([["SICK", 60], ["PERSONAL", 20]] as const)("never reads credits for %s leave", async (leaveType, totalHalfDays) => {
        const { leaveQuota, queryRaw, tx } = createQuotaClientMock([{ year: 2027, halfDays: 10 }]);
        leaveQuota.findFirst.mockResolvedValue(null);
        leaveQuota.upsert.mockResolvedValue(createQuota({ year: 2027, leaveType }));

        await ensureLeaveQuotaForYear(tx, { employeeId: 10, employee, year: 2027, leaveType });

        expect(queryRaw).not.toHaveBeenCalled();
        expect(leaveQuota.upsert).toHaveBeenCalledWith(expect.objectContaining({
            update: { totalHalfDays, carryBalanceHalfDays: 0 },
        }));
    });

    it("reconciles future years without counting the credit of the changed year twice", async () => {
        const { leaveQuota, tx } = createQuotaClientMock([{ year: 2027, halfDays: 10 }]);
        const quota2027 = createQuota({
            id: "quota-2027", year: 2027, leaveType: "VACATION",
            totalHalfDays: 12, carryBalanceHalfDays: 10, usedHalfDays: 4,
        });
        const quota2028 = createQuota({
            id: "quota-2028", year: 2028, leaveType: "VACATION",
            totalHalfDays: 12, carryBalanceHalfDays: 0, usedHalfDays: 0,
        });
        leaveQuota.findMany.mockResolvedValue([quota2028]);
        leaveQuota.update.mockResolvedValue({ ...quota2028, carryBalanceHalfDays: 18 });

        await reconcileLeaveQuotaForward(tx, quota2027, employee);

        // closing 2027 = 12 + 10 - 4 = 18; the 2027 credit is already inside it.
        expect(leaveQuota.update).toHaveBeenCalledWith({
            where: { id: "quota-2028" },
            data: { totalHalfDays: 12, carryBalanceHalfDays: 18 },
        });
    });
});
