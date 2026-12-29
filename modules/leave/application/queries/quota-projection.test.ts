import { describe, expect, it, vi } from "vitest";
import type { LeaveQuota, LeaveType } from "@prisma/client";
import { projectLeaveQuotas, getEmployeeLeaveQuotaProjection } from "./quota-projection";
import { prisma } from "@/lib/db/prisma";
import { ensureLeaveQuotaForYear } from "../../domain/quota-entitlement";
import type { LeaveCarryCreditContribution } from "../../domain/carry-credit";
import type { LeaveCarryEmployee } from "../../domain/carry-start-year";
import { DEFAULT_LEAVE_QUOTA_HALF_DAYS } from "../../domain/constants";
import { toLeaveReportQuotaDays } from "../../infrastructure/reports/report-entitlement";
import { mockDeep } from "vitest-mock-extended";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/db/prisma", () => ({
    prisma: {
        employee: { findUniqueOrThrow: vi.fn() },
        leaveQuota: { findMany: vi.fn() },
        leaveCarryCredit: { findMany: vi.fn() },
    },
}));
const row = (
    year: number,
    usedHalfDays: number,
    carryBalanceHalfDays = 0,
    leaveType: LeaveType = "PERSONAL",
): LeaveQuota => ({
    id: `${leaveType}-${year}`, employeeId: 1, year, leaveType,
    totalHalfDays: DEFAULT_LEAVE_QUOTA_HALF_DAYS[leaveType],
    usedHalfDays, carryBalanceHalfDays,
});
const credit = (
    year: number,
    halfDays: number,
    leaveType: LeaveType = "PERSONAL",
): LeaveCarryCreditContribution => ({ leaveType, year, halfDays });
const hired = (date: string): LeaveCarryEmployee => ({
    hireDate: new Date(`${date}T00:00:00.000Z`),
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
});
const noHireDate = (createdAt: string): LeaveCarryEmployee => ({
    hireDate: null, createdAt: new Date(createdAt),
});
/** Hired long before the system: every year from 2027 carries over. */
const LONG_SERVING = hired("2015-06-01");

async function persistedCarryHalfDays(
    year: number,
    rows: readonly LeaveQuota[],
    credits: readonly LeaveCarryCreditContribution[],
    leaveType: LeaveType = "PERSONAL",
    employee: LeaveCarryEmployee = LONG_SERVING,
): Promise<number> {
    const tx = mockDeep<Prisma.TransactionClient>();
    tx.leaveQuota.findFirst.mockResolvedValue(rows.filter((r) => r.year < year).sort((a, b) => b.year - a.year)[0] ?? null);
    tx.$queryRaw.mockResolvedValue(credits.map(({ year: creditYear, halfDays }) => ({ year: creditYear, halfDays })));
    await ensureLeaveQuotaForYear(tx, { employeeId: 1, employee, year, leaveType });
    const upsert = tx.leaveQuota.upsert.mock.calls[0]?.[0];
    const carry = upsert?.create.carryBalanceHalfDays;
    if (typeof carry !== "number") throw new Error("ensureLeaveQuotaForYear did not upsert");
    return carry;
}

describe("read-only quota projection", () => {
    it.each([
        [2027, [], 0, 0],
        [2026, [row(2027, 4)], 0, 0],
        [2027, [row(2027, 3)], 0, 1.5],
        [2028, [row(2027, 6)], 0, 0],
        [2028, [row(2027, 25)], -2.5, 0],
        [2030, [row(2027, 25)], 0, 0],
        [2028, [row(2027, 6), row(2028, 1, 14)], 0, 0.5],
    ])("projects %s with records %j", async (year, rows, carry, used) => {
        const projected = projectLeaveQuotas(1, LONG_SERVING, year, rows, []).find((quota) => quota.leaveType === "PERSONAL");
        expect(projected).toMatchObject({ year, totalDays: 10, carryBalanceDays: carry, usedDays: used, remainingDays: 10 + carry - used, carryCreditDays: 0 });
        // Compare against the authoritative mutation initialization using identical persisted inputs.
        expect(await persistedCarryHalfDays(year, rows, [])).toBe(carry * 2);
    });

    it("carries sick debt and does not leak another employee or mutate records", () => {
        const rows: LeaveQuota[] = [row(2027, 80, -3, "SICK"), { ...row(2027, 30), employeeId: 2 }];
        const before = structuredClone(rows);
        expect(projectLeaveQuotas(1, LONG_SERVING, 2028, rows, []).map((quota) => quota.carryBalanceDays)).toEqual([-11.5, 0, 6]);
        expect(rows).toEqual(before);
    });

    it("concurrent reads only read and never create quota rows", async () => {
        vi.mocked(prisma.employee.findUniqueOrThrow).mockResolvedValue(LONG_SERVING as never);
        vi.mocked(prisma.leaveQuota.findMany).mockResolvedValue([]);
        vi.mocked(prisma.leaveCarryCredit.findMany).mockResolvedValue([]);
        const results = await Promise.all(Array.from({ length: 5 }, () => getEmployeeLeaveQuotaProjection(1, 2031)));
        expect(results.every((quotas) => quotas.length === 3)).toBe(true);
        expect(prisma.employee.findUniqueOrThrow).toHaveBeenCalledWith({
            where: { id: 1 },
            select: { hireDate: true, createdAt: true },
        });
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
        ["6 + 5 = 11 in the first year", 2027, [], [credit(2027, 10, "VACATION")], 10],
        ["no credit stays at the base entitlement", 2027, [], [], 0],
        ["credit year N with no row N still reaches N+1", 2028, [], [credit(2027, 10, "VACATION")], 22],
        ["no double count when row N already holds the credit", 2028, [row(2027, 0, 10, "VACATION")], [credit(2027, 10, "VACATION")], 22],
        ["half-day credit", 2027, [], [credit(2027, 3, "VACATION")], 3],
        ["credit after leave was used keeps usage", 2028, [row(2027, 8, 10, "VACATION")], [credit(2027, 10, "VACATION")], 14],
        ["future credit is not counted yet", 2027, [], [credit(2028, 10, "VACATION")], 0],
        ["credit after the previous row year is counted once", 2029, [row(2027, 0, 0, "VACATION")], [credit(2028, 2, "VACATION")], 26],
    ] as const)("%s", async (_label, year, rows, credits, expectedCarry) => {
        const projected = projectLeaveQuotas(1, LONG_SERVING, year, rows, credits).find((quota) => quota.leaveType === "VACATION");
        const persisted = await persistedCarryHalfDays(year, rows, credits, "VACATION");
        const report = toLeaveReportQuotaDays(LONG_SERVING, rows, year, credits).find((quota) => quota.leaveType === "VACATION");

        expect(persisted).toBe(expectedCarry);
        expect(projected?.carryBalanceDays).toBe(expectedCarry / 2);
        expect(report?.effectiveTotalDays).toBe(6 + expectedCarry / 2);
        expect(projected?.effectiveTotalDays).toBe(report?.effectiveTotalDays);
    });

    it("reports the credit of the target year once when its row already includes it", () => {
        const report = toLeaveReportQuotaDays(LONG_SERVING, [row(2027, 4, 10, "VACATION")], 2027, [credit(2027, 10, "VACATION")])
            .find((quota) => quota.leaveType === "VACATION");
        expect(report?.effectiveTotalDays).toBe(11);
    });

    it("exposes the credit included in the year's carry", () => {
        const projected = projectLeaveQuotas(1, LONG_SERVING, 2027, [], [credit(2027, 10, "VACATION")]);
        expect(projected.map(({ leaveType, carryCreditDays }) => [leaveType, carryCreditDays])).toEqual([
            ["SICK", 0], ["PERSONAL", 0], ["VACATION", 5],
        ]);
    });
});

/** Total entitlement in days from every path; fails when the paths disagree. */
async function totalDaysFromEveryPath(input: {
    leaveType: LeaveType;
    year: number;
    employee: LeaveCarryEmployee;
    rows: readonly LeaveQuota[];
    credits: readonly LeaveCarryCreditContribution[];
}): Promise<number> {
    const { leaveType, year, employee, rows, credits } = input;
    const projected = projectLeaveQuotas(1, employee, year, rows, credits)
        .find((quota) => quota.leaveType === leaveType)?.effectiveTotalDays;
    const reported = toLeaveReportQuotaDays(employee, rows, year, credits)
        .find((quota) => quota.leaveType === leaveType)?.effectiveTotalDays;
    const ensured = (DEFAULT_LEAVE_QUOTA_HALF_DAYS[leaveType]
        + await persistedCarryHalfDays(year, rows, credits, leaveType, employee)) / 2;

    expect({ projected, reported }).toEqual({ projected: ensured, reported: ensured });
    return ensured;
}

describe("first carry-over year: ensure = projection = report", () => {
    type Entry = readonly [year: number, usedHalfDays: number, carryHalfDays?: number];
    const cases: ReadonlyArray<{
        rule: string;
        employee?: LeaveCarryEmployee;
        year: number;
        rows?: readonly Entry[];
        credits?: ReadonlyArray<readonly [year: number, halfDays: number]>;
        vacation: number;
        personal: number;
    }> = [
        { rule: "a year without any request carries vacation and loses personal leave", year: 2028, vacation: 12, personal: 10 },
        { rule: "one day used in 2027 is deducted from 2028", year: 2028, rows: [[2027, 2]], vacation: 11, personal: 10 },
        { rule: "leave dated December 2026 does not reach 2027", year: 2027, rows: [[2026, 2]], vacation: 6, personal: 10 },
        { rule: "a credit entered in December 2026 counts once in 2027", year: 2027, rows: [[2026, 0, 10]], credits: [[2026, 10]], vacation: 11, personal: 10 },
        { rule: "several years without a request accumulate up to 20 vacation days", year: 2030, vacation: 20, personal: 10 },
        { rule: "a rejected request uses nothing", year: 2028, rows: [[2027, 0]], vacation: 12, personal: 10 },
        { rule: "a negative vacation balance carries over", year: 2028, rows: [[2027, 16]], vacation: 4, personal: 10 },
        { rule: "a 2027 credit reaches 2028 without a 2027 row", year: 2028, credits: [[2027, 10]], vacation: 17, personal: 10 },
        { rule: "a 2027 credit reaches 2028 through the 2027 row", year: 2028, rows: [[2027, 0, 10]], credits: [[2027, 10]], vacation: 17, personal: 10 },
        { rule: "a 2026 credit reaches 2028 once, across an ignored 2026 row", year: 2028, rows: [[2026, 0, 10]], credits: [[2026, 10]], vacation: 17, personal: 10 },
        { rule: "the first vacation year carries nothing when unused", employee: hired("2027-07-01"), year: 2028, vacation: 6, personal: 10 },
        { rule: "the first vacation year carries nothing after 2 days used", employee: hired("2027-07-01"), year: 2028, rows: [[2027, 4]], vacation: 6, personal: 10 },
        { rule: "the first vacation year carries no debt after 8 days used", employee: hired("2027-07-01"), year: 2028, rows: [[2027, 16]], vacation: 6, personal: 10 },
        { rule: "the second vacation year carries over", employee: hired("2027-07-01"), year: 2029, vacation: 12, personal: 10 },
        { rule: "a record created in 2027 without a hire date joins in 2027", employee: noHireDate("2027-03-01T00:00:00.000Z"), year: 2028, vacation: 6, personal: 10 },
        {
            rule: "a hire date filled in later applies although the 2028 row still stores the old carry",
            employee: { ...noHireDate("2027-03-01T00:00:00.000Z"), hireDate: new Date("2015-06-01T00:00:00.000Z") },
            year: 2028, rows: [[2028, 0, 0]], vacation: 12, personal: 10,
        },
        { rule: "a record created at 2027-12-31T17:00Z joins in 2028 in Bangkok", employee: noHireDate("2027-12-31T17:00:00.000Z"), year: 2029, vacation: 6, personal: 10 },
        { rule: "a record created one second earlier joins in 2027", employee: noHireDate("2027-12-31T16:59:59.000Z"), year: 2029, vacation: 12, personal: 10 },
    ];

    it.each(cases)("$rule", async ({ employee = LONG_SERVING, year, rows = [], credits = [], vacation, personal }) => {
        for (const [leaveType, expected] of [["VACATION", vacation], ["PERSONAL", personal]] as const) {
            await expect(totalDaysFromEveryPath({
                leaveType,
                year,
                employee,
                rows: rows.map(([rowYear, used, carry]) => row(rowYear, used, carry, leaveType)),
                credits: credits.map(([creditYear, halfDays]) => credit(creditYear, halfDays, leaveType)),
            })).resolves.toBe(expected);
        }
    });

    it("shows a 2026 credit as part of the 2027 carry", () => {
        const vacation = projectLeaveQuotas(
            1, LONG_SERVING, 2027, [row(2026, 0, 10, "VACATION")], [credit(2026, 10, "VACATION")],
        ).find((quota) => quota.leaveType === "VACATION");
        expect(vacation).toMatchObject({ carryBalanceDays: 5, carryCreditDays: 5 });
    });
});

describe("total entitlement at the start of each year", () => {
    const YEARS = [2027, 2028, 2029, 2030, 2031] as const;
    const JOINED_2027 = hired("2027-07-01");
    const cases: ReadonlyArray<{
        rule: string;
        leaveType: LeaveType;
        employee?: LeaveCarryEmployee;
        /** Days used per year; a missing year is unused. */
        used?: Readonly<Record<number, number>>;
        creditDays?: number;
        totals: readonly [number, number, number, number, number];
    }> = [
        { rule: "vacation, nothing used", leaveType: "VACATION", totals: [6, 12, 18, 20, 20] },
        { rule: "vacation, 3 days used every year", leaveType: "VACATION", used: { 2027: 3, 2028: 3, 2029: 3, 2030: 3 }, totals: [6, 9, 12, 15, 18] },
        { rule: "vacation, 8 days used in 2027 only", leaveType: "VACATION", used: { 2027: 8 }, totals: [6, 4, 10, 16, 20] },
        { rule: "vacation, 5-day credit in 2027", leaveType: "VACATION", creditDays: 5, totals: [11, 17, 20, 20, 20] },
        { rule: "vacation, hired 1 July 2027, unused", leaveType: "VACATION", employee: JOINED_2027, totals: [6, 6, 12, 18, 20] },
        { rule: "vacation, hired 1 July 2027, 8 days used", leaveType: "VACATION", employee: JOINED_2027, used: { 2027: 8 }, totals: [6, 6, 12, 18, 20] },
        { rule: "personal, unused", leaveType: "PERSONAL", totals: [10, 10, 10, 10, 10] },
        { rule: "personal, 7 days used", leaveType: "PERSONAL", used: { 2027: 7 }, totals: [10, 10, 10, 10, 10] },
        { rule: "personal, 12 days used", leaveType: "PERSONAL", used: { 2027: 12 }, totals: [10, 8, 10, 10, 10] },
        { rule: "personal, 12 days used, hired in 2027", leaveType: "PERSONAL", employee: JOINED_2027, used: { 2027: 12 }, totals: [10, 8, 10, 10, 10] },
        { rule: "personal, a credit does not count", leaveType: "PERSONAL", creditDays: 5, totals: [10, 10, 10, 10, 10] },
        { rule: "sick, unused", leaveType: "SICK", totals: [30, 30, 30, 30, 30] },
        { rule: "sick, 20 days used", leaveType: "SICK", used: { 2027: 20 }, totals: [30, 30, 30, 30, 30] },
        { rule: "sick, 35 days used", leaveType: "SICK", used: { 2027: 35 }, totals: [30, 25, 30, 30, 30] },
        { rule: "sick, 35 days used, hired in 2027", leaveType: "SICK", employee: JOINED_2027, used: { 2027: 35 }, totals: [30, 25, 30, 30, 30] },
        { rule: "sick, 70 days used", leaveType: "SICK", used: { 2027: 70 }, totals: [30, -10, 20, 30, 30] },
        { rule: "sick, overused in 2026", leaveType: "SICK", used: { 2026: 40 }, totals: [30, 30, 30, 30, 30] },
    ];

    it.each(cases.flatMap((entry) => [
        { ...entry, storage: "with a row for every year", storesUnusedYears: true },
        { ...entry, storage: "without rows for unused years", storesUnusedYears: false },
    ]))("$rule, $storage", async ({ leaveType, employee = LONG_SERVING, used = {}, creditDays, totals, storesUnusedYears }) => {
        const credits = creditDays === undefined ? [] : [credit(2027, creditDays * 2, leaveType)];
        const rows: LeaveQuota[] = used[2026] === undefined ? [] : [row(2026, used[2026] * 2, 0, leaveType)];
        const actual: number[] = [];
        for (const year of YEARS) {
            const total = await totalDaysFromEveryPath({ leaveType, year, employee, rows, credits });
            actual.push(total);
            const usedDays = used[year];
            if (storesUnusedYears || usedDays !== undefined) {
                const carryHalfDays = total * 2 - DEFAULT_LEAVE_QUOTA_HALF_DAYS[leaveType];
                rows.push(row(year, (usedDays ?? 0) * 2, carryHalfDays, leaveType));
            }
        }
        expect(actual).toEqual(totals);
    });
});
