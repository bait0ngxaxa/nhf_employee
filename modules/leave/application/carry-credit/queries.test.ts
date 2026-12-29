import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockDeep, mockReset } from "vitest-mock-extended";
import type { PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";

import { getLeaveCarryCreditOverview, previewLeaveCarryCredit } from "./queries";

vi.mock("@/lib/db/prisma", () => ({
    prisma: mockDeep<PrismaClient>(),
}));

const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;
const NOW = new Date("2027-03-01T03:00:00.000Z");

function storedCredit(overrides: Record<string, unknown> = {}) {
    return {
        id: "credit-1",
        employeeId: 42,
        leaveType: "VACATION",
        year: 2027,
        halfDays: 9,
        reason: "ยืนยันจากสมุดลาเดิมฉบับแก้ไข",
        createdById: 10,
        isSelfGrant: false,
        updatedById: 11,
        createdAt: new Date("2027-02-01T00:00:00.000Z"),
        updatedAt: new Date("2027-02-03T00:00:00.000Z"),
        employee: { firstName: "สมชาย", lastName: "ใจดี", nickname: null },
        revisions: [
            {
                id: "rev-1",
                halfDays: 10,
                reason: "ยืนยันจากสมุดลาเดิม",
                correctionReason: null,
                changedById: 10,
                createdAt: new Date("2027-02-01T00:00:00.000Z"),
            },
            {
                id: "rev-2",
                halfDays: 9,
                reason: "ยืนยันจากสมุดลาเดิมฉบับแก้ไข",
                correctionReason: "บันทึกจำนวนวันผิด",
                changedById: 11,
                createdAt: new Date("2027-02-03T00:00:00.000Z"),
            },
        ],
        ...overrides,
    };
}

beforeEach(() => {
    mockReset(prismaMock);
    prismaMock.employee.findMany.mockResolvedValue([]);
});

describe("getLeaveCarryCreditOverview", () => {
    it("returns each credit with its revisions oldest first and changer names", async () => {
        prismaMock.leaveCarryCredit.findMany.mockResolvedValue([storedCredit()] as never);
        prismaMock.user.findMany.mockResolvedValue([
            { id: 10, name: "เจ้าหน้าที่ HR หนึ่ง" },
            { id: 11, name: "เจ้าหน้าที่ HR สอง" },
        ] as never);

        const overview = await getLeaveCarryCreditOverview(NOW);

        expect(prismaMock.leaveCarryCredit.findMany).toHaveBeenCalledWith(expect.objectContaining({
            include: expect.objectContaining({
                revisions: expect.objectContaining({
                    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                }),
            }),
        }));
        expect(overview.credits).toEqual([
            expect.objectContaining({
                id: "credit-1",
                days: 4.5,
                employeeName: "สมชาย ใจดี",
                createdByName: "เจ้าหน้าที่ HR หนึ่ง",
                isEditable: true,
                revisions: [
                    {
                        id: "rev-1",
                        days: 5,
                        reason: "ยืนยันจากสมุดลาเดิม",
                        correctionReason: null,
                        changedByName: "เจ้าหน้าที่ HR หนึ่ง",
                        createdAt: "2027-02-01T00:00:00.000Z",
                    },
                    {
                        id: "rev-2",
                        days: 4.5,
                        reason: "ยืนยันจากสมุดลาเดิมฉบับแก้ไข",
                        correctionReason: "บันทึกจำนวนวันผิด",
                        changedByName: "เจ้าหน้าที่ HR สอง",
                        createdAt: "2027-02-03T00:00:00.000Z",
                    },
                ],
            }),
        ]);
    });

    it("resolves creator and changer names for every credit in one user query", async () => {
        prismaMock.leaveCarryCredit.findMany.mockResolvedValue([
            storedCredit(),
            storedCredit({ id: "credit-2", leaveType: "PERSONAL", createdById: 12, revisions: [] }),
        ] as never);
        prismaMock.user.findMany.mockResolvedValue([] as never);

        const overview = await getLeaveCarryCreditOverview(NOW);

        expect(prismaMock.user.findMany).toHaveBeenCalledTimes(1);
        expect(prismaMock.user.findMany).toHaveBeenCalledWith({
            where: { id: { in: [10, 11, 12] } },
            select: { id: true, name: true },
        });
        expect(overview.credits[1]).toMatchObject({
            leaveType: "PERSONAL", days: 4.5, isEditable: false, revisions: [], createdByName: null,
        });
    });

    it("skips the user lookup when there are no credits", async () => {
        prismaMock.leaveCarryCredit.findMany.mockResolvedValue([] as never);

        const overview = await getLeaveCarryCreditOverview(NOW);

        expect(prismaMock.user.findMany).not.toHaveBeenCalled();
        expect(overview).toEqual({ year: 2027, employees: [], credits: [] });
    });
});

describe("previewLeaveCarryCredit", () => {
    beforeEach(() => {
        prismaMock.employee.findUnique.mockResolvedValue({
            id: 42, firstName: "สมชาย", lastName: "ใจดี", nickname: null, status: "ACTIVE", deletedAt: null,
            hireDate: new Date("2015-06-01T00:00:00.000Z"), createdAt: new Date("2026-12-01T00:00:00.000Z"),
        } as never);
        prismaMock.leaveQuota.findMany.mockResolvedValue([]);
        prismaMock.leaveCarryCredit.findMany.mockResolvedValue([]);
        prismaMock.leaveCarryCredit.findUnique.mockResolvedValue(null);
    });

    it.each([
        // [year, requested days, before, after, added]
        [2027, 5, 6, 11, 5],
        [2027, 14, 6, 20, 14],
        [2028, 14, 12, 20, 8],
        [2030, 5, 20, 20, 0],
    ])("in %i a %i-day credit moves the total from %i to %i and adds %i", async (year, days, before, after, added) => {
        await expect(previewLeaveCarryCredit(
            1, { employeeId: 42, leaveType: "VACATION", days }, new Date(`${year}-03-01T03:00:00.000Z`),
        )).resolves.toMatchObject({
            effectiveEntitlementBeforeDays: before,
            effectiveEntitlementAfterDays: after,
            addedDays: added,
        });
    });

    it("counts only the corrected credit when the stored one is replaced", async () => {
        prismaMock.leaveCarryCredit.findMany.mockResolvedValue([
            { leaveType: "VACATION", year: 2028, halfDays: 10 },
        ] as never);
        prismaMock.leaveCarryCredit.findUnique.mockResolvedValue(storedCredit({ year: 2028, halfDays: 10 }) as never);

        await expect(previewLeaveCarryCredit(
            1, { employeeId: 42, leaveType: "VACATION", days: 10 }, new Date("2028-03-01T03:00:00.000Z"),
        )).resolves.toMatchObject({
            effectiveEntitlementBeforeDays: 17, effectiveEntitlementAfterDays: 20, addedDays: 8,
        });
    });
});
