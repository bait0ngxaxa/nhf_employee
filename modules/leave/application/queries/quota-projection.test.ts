import { describe, expect, it, vi } from "vitest";
import type { LeaveQuota } from "@prisma/client";
import { projectLeaveQuotas, getEmployeeLeaveQuotaProjection } from "./quota-projection";
import { prisma } from "@/lib/db/prisma";
import { ensureLeaveQuotaForYear } from "../../domain/quota-entitlement";
import type { LeaveCarryCreditContribution } from "../../domain/carry-credit";
import { toLeaveReportQuotaDays } from "../../infrastructure/reports/report-entitlement";
import { mockDeep } from "vitest-mock-extended";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/db/prisma", () => ({
    prisma: {
        leaveQuota: { findMany: vi.fn() },
        leaveCarryCredit: { findMany: vi.fn() },
    },
}));
const row = (year: number, usedHalfDays: number, carryBalanceHalfDays = 0): LeaveQuota => ({
    id: `p-${year}`, employeeId: 1, year, leaveType: "PERSONAL", totalHalfDays: 20,
    usedHalfDays, carryBalanceHalfDays,
});
const credit = (year: number, halfDays: number): LeaveCarryCreditContribution => ({
    leaveType: "PERSONAL", year, halfDays,
});

async function persistedCarryHalfDays(
    year: number,
    rows: readonly LeaveQuota[],
    credits: readonly LeaveCarryCreditContribution[],
): Promise<number> {
    const tx = mockDeep<Prisma.TransactionClient>();
    tx.leaveQuota.findFirst.mockResolvedValue(rows.filter((r) => r.year < year).sort((a, b) => b.year - a.year)[0] ?? null);
    tx.$queryRaw.mockResolvedValue(credits.map(({ year: creditYear, halfDays }) => ({ year: creditYear, halfDays })));
    await ensureLeaveQuotaForYear(tx, { employeeId: 1, year, leaveType: "PERSONAL" });
    const upsert = tx.leaveQuota.upsert.mock.calls[0]?.[0];
    const carry = upsert?.create.carryBalanceHalfDays;
    if (typeof carry !== "number") throw new Error("ensureLeaveQuotaForYear did not upsert");
    return carry;
}

describe("read-only quota projection", () => {
    it.each([
        [2026, [], 0, 0],
        [2025, [row(2026, 4)], 0, 0],
        [2026, [row(2026, 3)], 0, 1.5],
        [2027, [row(2026, 6)], 7, 0],
        [2027, [row(2026, 25)], -2.5, 0],
        [2029, [row(2026, 25)], 17.5, 0],
        [2027, [row(2026, 6), row(2027, 1, 14)], 7, 0.5],
    ])("projects %s with records %j", async (year, rows, carry, used) => {
        const projected = projectLeaveQuotas(1, year, rows, []).find((quota) => quota.leaveType === "PERSONAL");
        expect(projected).toMatchObject({ year, totalDays: 10, carryBalanceDays: carry, usedDays: used, remainingDays: 10 + carry - used, carryCreditDays: 0 });
        // Compare against the authoritative mutation initialization using identical persisted inputs.
        expect(await persistedCarryHalfDays(year, rows, [])).toBe(carry * 2);
    });

    it("does not carry sick leave, leak another employee or mutate records", () => {
        const rows: LeaveQuota[] = [{ ...row(2026, 80, -3), leaveType: "SICK" }, { ...row(2026, 0), employeeId: 2 }];
        const before = structuredClone(rows);
        expect(projectLeaveQuotas(1, 2027, rows, []).map((quota) => quota.carryBalanceDays)).toEqual([0, 0, 0]);
        expect(rows).toEqual(before);
    });

    it("concurrent reads only require findMany and never create quota rows", async () => {
        vi.mocked(prisma.leaveQuota.findMany).mockResolvedValue([]);
        vi.mocked(prisma.leaveCarryCredit.findMany).mockResolvedValue([]);
        const results = await Promise.all(Array.from({ length: 5 }, () => getEmployeeLeaveQuotaProjection(1, 2031)));
        expect(results.every((quotas) => quotas.length === 3)).toBe(true);
        expect(prisma.leaveQuota.findMany).toHaveBeenCalledWith({ where: { employeeId: 1, year: { lte: 2031 } } });
        expect(prisma.leaveCarryCredit.findMany).toHaveBeenCalledWith({
            where: { employeeId: 1, year: { lte: 2031 } },
            select: { leaveType: true, year: true, halfDays: true },
        });
    });
});

describe("legacy carry credit parity: ensure = projection = report", () => {
    it.each([
        // [label, target year, quota rows, credits, expected carry half days]
        ["6 + 5 = 11 vacation-like first year", 2027, [], [credit(2027, 10)], 10],
        ["no credit stays at the base entitlement", 2027, [], [], 0],
        ["credit year N with no row N still reaches N+1", 2028, [], [credit(2027, 10)], 10],
        ["no double count when row N already holds the credit", 2028, [row(2027, 0, 10)], [credit(2027, 10)], 30],
        ["half-day credit", 2027, [], [credit(2027, 3)], 3],
        ["credit after leave was used keeps usage", 2028, [row(2027, 8, 10)], [credit(2027, 10)], 22],
        ["future credit is not counted yet", 2027, [], [credit(2028, 10)], 0],
        ["credit after the previous row year is counted once", 2029, [row(2027, 0)], [credit(2028, 4)], 44],
    ] as const)("%s", async (_label, year, rows, credits, expectedCarry) => {
        const projected = projectLeaveQuotas(1, year, rows, credits).find((quota) => quota.leaveType === "PERSONAL");
        const persisted = await persistedCarryHalfDays(year, rows, credits);
        const report = toLeaveReportQuotaDays(
            rows.filter((quotaRow) => quotaRow.year < year),
            year,
            credits,
        ).find((quota) => quota.leaveType === "PERSONAL");

        expect(persisted).toBe(expectedCarry);
        expect(projected?.carryBalanceDays).toBe(expectedCarry / 2);
        expect(report?.effectiveTotalDays).toBe(10 + expectedCarry / 2);
        expect(projected?.effectiveTotalDays).toBe(report?.effectiveTotalDays);
    });

    it("reports a persisted row of the target year as already including its credit", () => {
        const report = toLeaveReportQuotaDays([row(2027, 4, 10)], 2027, [credit(2027, 10)])
            .find((quota) => quota.leaveType === "PERSONAL");
        expect(report?.effectiveTotalDays).toBe(15);
    });

    it("exposes the credit included in the year's carry", () => {
        const projected = projectLeaveQuotas(1, 2027, [], [credit(2027, 10)]);
        expect(projected.map(({ leaveType, carryCreditDays }) => [leaveType, carryCreditDays])).toEqual([
            ["SICK", 0], ["PERSONAL", 5], ["VACATION", 0],
        ]);
    });
});
