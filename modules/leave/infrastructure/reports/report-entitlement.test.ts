import { beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/lib/db/prisma";
import { loadReportCarryCredits, toLeaveReportQuotaDays } from "./report-entitlement";

vi.mock("@/lib/db/prisma", () => ({
    prisma: {
        leaveCarryCredit: { findMany: vi.fn() },
        user: { findMany: vi.fn() },
    },
}));

const createdAt = new Date("2026-12-01T00:00:00.000Z");
const hired = (date: string) => ({ hireDate: new Date(`${date}T00:00:00.000Z`), createdAt });

describe("report entitlement", () => {
    beforeEach(() => vi.clearAllMocks());

    it("loads legacy carry credits for all reported employees in one query", async () => {
        vi.mocked(prisma.leaveCarryCredit.findMany).mockResolvedValueOnce([
            { employeeId: 301, leaveType: "VACATION", year: 2031, halfDays: 10, createdById: 5, isSelfGrant: false, createdAt: new Date("2031-03-01T00:00:00.000Z") },
        ] as never);
        vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 5, name: "HR" }] as never);

        const credits = await loadReportCarryCredits([301, 302], 2031);

        expect(prisma.leaveCarryCredit.findMany).toHaveBeenCalledTimes(1);
        expect(vi.mocked(prisma.leaveCarryCredit.findMany).mock.calls[0]?.[0]?.where).toEqual({
            employeeId: { in: [301, 302] },
            year: { lte: 2031 },
        });
        expect(credits.get(301)?.reportCredits[0]).toMatchObject({ days: 5, createdByName: "HR" });
        expect(credits.has(302)).toBe(false);
        expect(toLeaveReportQuotaDays(hired("2031-01-06"), [], 2031, credits.get(301)?.contributions ?? [])).toContainEqual({
            leaveType: "VACATION",
            effectiveTotalDays: 11,
        });
    });

    it("loses unused personal leave across a missing quota year and keeps negative entitlement", () => {
        expect(toLeaveReportQuotaDays(hired("2015-06-01"), [{
            leaveType: "PERSONAL", year: 2029, totalHalfDays: 20, carryBalanceHalfDays: 0, usedHalfDays: 12,
        }], 2031, [])).toContainEqual({ leaveType: "PERSONAL", effectiveTotalDays: 10 });
        expect(toLeaveReportQuotaDays(hired("2015-06-01"), [{
            leaveType: "PERSONAL", year: 2030, totalHalfDays: 20, carryBalanceHalfDays: 0, usedHalfDays: 44,
        }], 2031, [])).toContainEqual({ leaveType: "PERSONAL", effectiveTotalDays: -2 });
    });
});
