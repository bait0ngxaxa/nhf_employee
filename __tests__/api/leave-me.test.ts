import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getLeaveProfile } from "@/app/api/leave/me/route";
import { getApiAuthSession, type ApiAuthSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db/prisma";
import type * as AuthorizationModule from "@/modules/authorization";

const authorizationMocks = vi.hoisted(() => ({
    resolve: vi.fn(),
    resolveInTransaction: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({
    getApiAuthSession: vi.fn(),
}));

vi.mock("@/modules/authorization", async (importOriginal) => {
    const actual = await importOriginal<typeof AuthorizationModule>();
    return {
        ...actual,
        authorization: {
            ...actual.authorization,
            resolve: authorizationMocks.resolve,
            resolveInTransaction: authorizationMocks.resolveInTransaction,
        },
    };
});

vi.mock("@/lib/db/prisma", () => ({
    prisma: {
        $transaction: vi.fn(),
        user: { findUnique: vi.fn() },
        employee: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
        leaveQuota: {
            findFirst: vi.fn(),
            findMany: vi.fn(),
            upsert: vi.fn(),
            update: vi.fn(),
        },
        leaveCarryCredit: { findMany: vi.fn() },
        leaveRequest: {
            findMany: vi.fn(),
            count: vi.fn(),
            aggregate: vi.fn(),
        },
    },
}));

const ORIGINAL_TIMEZONE = process.env.TZ;

const USABLE_APPROVER = {
    id: 200,
    status: "ACTIVE",
    deletedAt: null,
    user: { id: 2, email: "approver@thainhf.org", isActive: true, deletedAt: null },
};

const MOCK_SESSION: ApiAuthSession = {
    user: {
        id: "1",
        role: "USER",
        email: "employee@example.com",
        name: "Employee User",
    },
};

describe("GET /api/leave/me", () => {
    beforeEach(() => {
        process.env.TZ = "America/New_York";
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-31T17:30:00.000Z"));
        vi.mocked(getApiAuthSession).mockResolvedValue(MOCK_SESSION);
        authorizationMocks.resolve.mockImplementation(
            async (_actor: unknown, capability: string) => ({
                capability,
                allowed: false,
                scopes: [],
                grants: [],
                reason: "NO_APPLICABLE_GRANT" as const,
            }),
        );
        vi.mocked(prisma.user.findUnique).mockResolvedValue({
            isActive: true,
            employee: { id: 100, status: "ACTIVE", deletedAt: null },
        } as never);
        vi.mocked(prisma.$transaction).mockImplementation(async (callback) => {
            if (typeof callback === "function") {
                return callback(prisma);
            }
            return callback;
        });
        vi.mocked(prisma.employee.findUnique).mockResolvedValue({
            manager: USABLE_APPROVER,
            subordinates: [],
        } as never);
        vi.mocked(prisma.employee.findUniqueOrThrow).mockResolvedValue({
            hireDate: new Date("2015-06-01T00:00:00.000Z"),
            createdAt: new Date("2026-12-01T00:00:00.000Z"),
        } as never);
        vi.mocked(prisma.leaveQuota.findFirst).mockResolvedValue(null);
        vi.mocked(prisma.leaveQuota.findMany).mockResolvedValue([]);
        vi.mocked(prisma.leaveCarryCredit.findMany).mockResolvedValue([]);
        vi.mocked(prisma.leaveQuota.upsert)
            .mockResolvedValueOnce({
                id: "quota-SICK",
                employeeId: 100,
                year: 2027,
                leaveType: "SICK",
                totalHalfDays: 60,
                carryBalanceHalfDays: 0,
                usedHalfDays: 0,
            })
            .mockResolvedValueOnce({
                id: "quota-PERSONAL",
                employeeId: 100,
                year: 2027,
                leaveType: "PERSONAL",
                totalHalfDays: 20,
                carryBalanceHalfDays: 0,
                usedHalfDays: 0,
            })
            .mockResolvedValueOnce({
                id: "quota-VACATION",
                employeeId: 100,
                year: 2027,
                leaveType: "VACATION",
                totalHalfDays: 12,
                carryBalanceHalfDays: 0,
                usedHalfDays: 0,
            });
        vi.mocked(prisma.leaveRequest.findMany).mockResolvedValue([]);
        vi.mocked(prisma.leaveRequest.count).mockResolvedValue(0);
        vi.mocked(prisma.leaveRequest.aggregate).mockResolvedValue({
            _min: { startDate: null },
            _max: { startDate: null },
        } as never);
    });

    afterEach(() => {
        if (ORIGINAL_TIMEZONE === undefined) {
            delete process.env.TZ;
        } else {
            process.env.TZ = ORIGINAL_TIMEZONE;
        }
        vi.useRealTimers();
        vi.clearAllMocks();
    });

    it("projects new-year quotas without writing using Thailand business year", async () => {
        const responses = await Promise.all(Array.from({ length: 3 }, () => getLeaveProfile(
            new Request("http://localhost/api/leave/me?page=1&limit=10"),
        )));
        for (const response of responses) {
            expect(response.status).toBe(200);
            const body = await response.json();
            expect(body.quotas.map((quota: { year: number }) => quota.year)).toEqual([2027, 2027, 2027]);
        }
        expect(prisma.leaveQuota.upsert).not.toHaveBeenCalled();
        expect(prisma.leaveQuota.update).not.toHaveBeenCalled();
    });

    it.each([
        ["READY", "a usable approver", USABLE_APPROVER, []],
        ["READY", "a usable approver and a team", USABLE_APPROVER, [{ id: 300 }]],
        ["NO_APPROVER", "no approver", null, []],
        ["NO_APPROVER", "an approver without an account", { ...USABLE_APPROVER, user: null }, []],
        ["NO_APPROVER", "themselves as approver", { ...USABLE_APPROVER, id: 100 }, []],
        ["APPROVER_ONLY", "a team and no approver", null, [{ id: 300 }]],
        ["APPROVER_ONLY", "a team and an approver who became inactive", { ...USABLE_APPROVER, status: "INACTIVE" }, [{ id: 300 }]],
    ])("returns %s for an employee with %s and nothing about the approver", async (state, _case, manager, subordinates) => {
        vi.mocked(prisma.employee.findUnique).mockResolvedValue({ manager, subordinates } as never);

        const response = await getLeaveProfile(new Request("http://localhost/api/leave/me?page=1&limit=10"));
        const body = await response.json();

        expect(response.status).toBe(200);
        expect(body.submissionState).toBe(state);
        expect(Object.keys(body).sort()).toEqual(["history", "metadata", "quotas", "submissionState"]);
        expect(JSON.stringify(body)).not.toContain(USABLE_APPROVER.user.email);
        expect(prisma.employee.findUnique).toHaveBeenCalledTimes(1);
        expect(prisma.employee.findUnique).toHaveBeenCalledWith({
            where: { id: 100 },
            select: {
                manager: {
                    select: {
                        id: true,
                        status: true,
                        deletedAt: true,
                        user: { select: { id: true, email: true, isActive: true, deletedAt: true } },
                    },
                },
                subordinates: { select: { id: true }, take: 1 },
            },
        });
    });

    it("returns signed carry, effective entitlement, and remaining balance", async () => {
        vi.setSystemTime(new Date("2027-12-31T17:30:00.000Z"));
        vi.mocked(prisma.leaveQuota.findMany).mockResolvedValue([
            { id: "p27", employeeId: 100, year: 2027, leaveType: "PERSONAL", totalHalfDays: 20, carryBalanceHalfDays: 0, usedHalfDays: 6 },
            { id: "v27", employeeId: 100, year: 2027, leaveType: "VACATION", totalHalfDays: 12, carryBalanceHalfDays: 0, usedHalfDays: 16 },
            { id: "p28", employeeId: 100, year: 2028, leaveType: "PERSONAL", totalHalfDays: 20, carryBalanceHalfDays: 14, usedHalfDays: 10 },
            { id: "v28", employeeId: 100, year: 2028, leaveType: "VACATION", totalHalfDays: 12, carryBalanceHalfDays: -4, usedHalfDays: 2 },
        ]);

        const response = await getLeaveProfile(
            new Request("http://localhost/api/leave/me?page=1&limit=10"),
        );
        const body = await response.json();

        expect(body.quotas).toEqual([
            expect.objectContaining({
                leaveType: "SICK",
                totalDays: 30,
                carryBalanceDays: 0,
                effectiveTotalDays: 30,
                usedDays: 0,
                remainingDays: 30,
            }),
            expect.objectContaining({
                leaveType: "PERSONAL",
                totalDays: 10,
                carryBalanceDays: 0,
                effectiveTotalDays: 10,
                usedDays: 5,
                remainingDays: 5,
            }),
            expect.objectContaining({
                leaveType: "VACATION",
                totalDays: 6,
                carryBalanceDays: -2,
                effectiveTotalDays: 4,
                usedDays: 1,
                remainingDays: 3,
            }),
        ]);
    });

    it("returns private attachment summaries without storage metadata", async () => {
        vi.mocked(prisma.leaveRequest.findMany).mockResolvedValue([
            {
                id: "leave-1",
                employeeId: 100,
                leaveType: "SICK",
                startDate: new Date("2027-01-04T00:00:00.000Z"),
                endDate: new Date("2027-01-04T00:00:00.000Z"),
                period: "FULL_DAY",
                durationHalfDays: 2,
                reason: "พักรักษาตัว",
                emergencyReason: null,
                specialReason: null,
                overQuotaHalfDays: 0,
                status: "PENDING",
                approverId: 200,
                approvedAt: null,
                rejectReason: null,
                notTakenReason: null,
                notTakenRequestedAt: null,
                notTakenConfirmedAt: null,
                notTakenConfirmedById: null,
                attachmentUrl: null,
                createdAt: new Date("2027-01-01T00:00:00.000Z"),
                updatedAt: new Date("2027-01-01T00:00:00.000Z"),
                approver: null,
                attachments: [
                    {
                        id: "attachment-1",
                        contentType: "image/webp",
                        sizeBytes: 12_345,
                        width: 1200,
                        height: 800,
                    },
                ],
            },
        ] as never);
        vi.mocked(prisma.leaveRequest.count).mockResolvedValue(1);

        const response = await getLeaveProfile(
            new Request("http://localhost/api/leave/me?page=1&limit=10"),
        );
        const body = await response.json();

        expect(body.history[0].attachments).toEqual([
            {
                id: "attachment-1",
                contentType: "image/webp",
                sizeBytes: 12_345,
                width: 1200,
                height: 800,
                viewUrl: "/api/leave/attachments/attachment-1",
            },
        ]);
        expect(JSON.stringify(body)).not.toContain("storageKey");
        expect(prisma.leaveRequest.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                skip: 0,
                take: 10,
                orderBy: { createdAt: "desc" },
                include: expect.objectContaining({
                    attachments: expect.objectContaining({
                        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                    }),
                }),
            }),
        );
    });

    it("returns the actual special reason only from the requester's own history", async () => {
        const specialReason = "ต้องดูแลบิดาที่โรงพยาบาลเป็นกรณีพิเศษ";
        vi.mocked(prisma.leaveRequest.findMany).mockResolvedValue([
            {
                id: "leave-2",
                employeeId: 100,
                leaveType: "PERSONAL",
                startDate: new Date("2027-01-04T00:00:00.000Z"),
                endDate: new Date("2027-01-04T00:00:00.000Z"),
                period: "FULL_DAY",
                durationHalfDays: 2,
                reason: "ธุระครอบครัว",
                emergencyReason: null,
                specialReason,
                overQuotaHalfDays: 2,
                status: "PENDING",
                approverId: 200,
                approvedAt: null,
                rejectReason: null,
                notTakenReason: null,
                notTakenRequestedAt: null,
                notTakenConfirmedAt: null,
                notTakenConfirmedById: null,
                attachmentUrl: null,
                createdAt: new Date("2027-01-01T00:00:00.000Z"),
                updatedAt: new Date("2027-01-01T00:00:00.000Z"),
                approver: null,
                attachments: [],
            },
        ] as never);
        vi.mocked(prisma.leaveRequest.count).mockResolvedValue(1);

        const response = await getLeaveProfile(
            new Request("http://localhost/api/leave/me?page=1&limit=10&employeeId=999"),
        );
        const body = await response.json();

        expect(body.history[0].specialReason).toBe(specialReason);
        expect(prisma.leaveRequest.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ employeeId: 100 }),
            }),
        );
    });

    it("applies employee history filters before pagination and reuses the where for count", async () => {
        const response = await getLeaveProfile(
            new Request(
                "http://localhost/api/leave/me?page=2&limit=10&q=%20%E0%B9%84%E0%B8%82%E0%B9%89%20&leaveType=SICK&status=APPROVED&year=2026",
            ),
        );

        expect(response.status).toBe(200);
        const findWhere = vi.mocked(prisma.leaveRequest.findMany).mock.calls[0]?.[0]?.where;
        expect(findWhere).toEqual({
            employeeId: 100,
            AND: [
                {
                    OR: [
                        { reason: { contains: "ไข้" } },
                        { emergencyReason: { contains: "ไข้" } },
                        { specialReason: { contains: "ไข้" } },
                        { rejectReason: { contains: "ไข้" } },
                        { notTakenReason: { contains: "ไข้" } },
                        { cancellationReason: { contains: "ไข้" } },
                    ],
                },
                { leaveType: "SICK" },
                { status: "APPROVED" },
                {
                    startDate: {
                        gte: new Date("2026-01-01T00:00:00.000Z"),
                        lt: new Date("2027-01-01T00:00:00.000Z"),
                    },
                },
            ],
        });
        expect(vi.mocked(prisma.leaveRequest.count).mock.calls[0]?.[0]?.where).toBe(findWhere);
        expect(vi.mocked(prisma.leaveRequest.findMany).mock.calls[0]?.[0]).toEqual(
            expect.objectContaining({ skip: 10, take: 10 }),
        );
    });

    it("returns year options from the authenticated employee history date range", async () => {
        vi.mocked(prisma.leaveRequest.findMany).mockReset();
        vi.mocked(prisma.leaveRequest.findMany).mockResolvedValueOnce([] as never);
        vi.mocked(prisma.leaveRequest.aggregate).mockResolvedValueOnce({
            _min: { startDate: new Date("2024-01-01T00:00:00.000Z") },
            _max: { startDate: new Date("2026-01-01T00:00:00.000Z") },
        } as never);

        const response = await getLeaveProfile(
            new Request("http://localhost/api/leave/me?page=1&limit=10"),
        );
        const body = await response.json();

        expect(body.metadata.availableYears).toEqual([2026, 2025, 2024]);
        expect(prisma.leaveRequest.aggregate).toHaveBeenCalledWith({
            where: { employeeId: 100 },
            _min: { startDate: true },
            _max: { startDate: true },
        });
    });

    it("returns no available years when the authenticated employee has no history", async () => {
        const response = await getLeaveProfile(
            new Request("http://localhost/api/leave/me?page=1&limit=10"),
        );
        const body = await response.json();

        expect(body.metadata.availableYears).toEqual([]);
        expect(prisma.leaveRequest.aggregate).toHaveBeenCalledWith({
            where: { employeeId: 100 },
            _min: { startDate: true },
            _max: { startDate: true },
        });
    });

    it.each([
        "leaveType=INVALID",
        "status=NOT_A_STATUS",
        "year=hello",
        "year=0",
    ])("returns 400 for invalid history filter %s", async (query) => {
        const response = await getLeaveProfile(
            new Request(`http://localhost/api/leave/me?${query}`),
        );

        expect(response.status).toBe(400);
        expect(prisma.leaveRequest.findMany).not.toHaveBeenCalled();
        expect(prisma.leaveRequest.count).not.toHaveBeenCalled();
    });
});
