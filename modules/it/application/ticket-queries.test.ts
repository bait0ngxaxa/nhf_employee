import { beforeEach, describe, expect, it, vi } from "vitest";
import { IT_TICKET_CATEGORY_SEEDS } from "@/shared/it-ticket-category-seeds";
import type * as AuthorizationModule from "./authorization";

const mocks = vi.hoisted(() => ({
    transaction: vi.fn(),
    count: vi.fn(),
    groupBy: vi.fn(),
    findMany: vi.fn(),
    findCategories: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    authorize: vi.fn(),
    assertWorkforce: vi.fn(),
    findConfiguredRecipients: vi.fn(),
    findCurrentEmployeeDisplays: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
    prisma: { $transaction: mocks.transaction },
}));

vi.mock("./authorization", async (importOriginal) => {
    const actual = await importOriginal<typeof AuthorizationModule>();
    return {
        ...actual,
        resolveITCapabilityInTransaction: mocks.authorize,
    };
});

vi.mock("./workforce", () => ({
    assertITActorCurrentWorkforce: mocks.assertWorkforce,
}));

vi.mock("@/modules/authorization", () => ({
    findActiveUsersWithConfiguredCapabilityScope: mocks.findConfiguredRecipients,
}));

vi.mock("@/modules/employee", () => ({
    findCurrentEmployeeDisplayProjections: mocks.findCurrentEmployeeDisplays,
    getEmployeeDisplayName: (employee: { firstName: string; lastName: string; nickname: string | null }) =>
        `${employee.firstName} ${employee.lastName}${employee.nickname ? ` (${employee.nickname})` : ""}`,
}));

import {
    getITOperatorReferenceData,
    getITOperatorTicket,
    getITRequesterTicket,
    listITOperatorTickets,
    listITRequesterTickets,
} from "./ticket-queries";
import {
    ITTicketInputValidationError,
    ITTicketNotFoundError,
    ITTicketQueueCursorStaleError,
} from "./ticket-errors";
import { buildITAuthorizationContext } from "./authorization";

const tx = {
    iTTicket: {
        count: mocks.count,
        groupBy: mocks.groupBy,
        findMany: mocks.findMany,
        findFirst: mocks.findFirst,
        findUnique: mocks.findUnique,
    },
    iTTicketCategory: { findMany: mocks.findCategories },
};

/** `UNASSIGNED` while operator 51 is the only eligible one. */
const unassigned = {
    OR: [
        { assignedToUserId: null },
        {
            status: { in: ["OPEN", "IN_PROGRESS", "WAITING_REQUESTER"] },
            assignedToUserId: { notIn: [51] },
        },
    ],
};

const actorContext = buildITAuthorizationContext({ id: 41, role: "USER" }, 84);
const createdAt = new Date("2026-09-01T01:00:00.000Z");
const updatedAt = new Date("2026-09-02T02:00:00.000Z");
const ticket = {
    id: 19,
    type: "INCIDENT" as const,
    title: "เข้าใช้งานระบบไม่ได้",
    description: "หน้าเข้าสู่ระบบแสดงข้อผิดพลาด",
    status: "IN_PROGRESS" as const,
    priority: "P2" as const,
    triagedAt: null,
    triagedByUserId: null,
    createdAt,
    updatedAt,
    firstRespondedAt: null as Date | null,
    resolvedAt: null,
    comments: [] as { readonly kind: "REQUESTER" | "OPERATOR"; readonly createdAt: Date }[],
    requesterUserId: 41,
    assignedToUserId: null,
    categoryId: null,
    requesterDepartmentId: 9,
    requesterDepartmentNameSnapshot: "แผนกตัวอย่าง",
    version: 4,
    requester: {
        id: 41,
        name: "ผู้ใช้ตัวอย่าง",
        email: "staff@example.test",
        employee: { firstName: "สมชาย", lastName: "ใจดี", nickname: "ชาย" },
    },
    assignedTo: null,
    triagedBy: null,
    category: null,
};

describe("IT requester Ticket queries", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.transaction.mockImplementation(async (callback: (value: typeof tx) => unknown) =>
            callback(tx));
        mocks.authorize.mockResolvedValue({ scopes: ["OWN"] });
        mocks.assertWorkforce.mockResolvedValue({ employeeId: 84 });
        mocks.count.mockResolvedValue(11);
        mocks.groupBy.mockResolvedValue([]);
        mocks.findMany.mockResolvedValue([ticket]);
        mocks.findFirst.mockResolvedValue({ ...ticket, attachments: [] });
        mocks.findUnique.mockResolvedValue(null);
        mocks.findCategories.mockResolvedValue([]);
        mocks.findConfiguredRecipients.mockImplementation(async ({ capability }: { capability: string }) =>
            capability === "it.ticket.read" ? [51, 52]
                : capability === "it.ticket.comment" ? [51]
                    : [51, 53]);
        mocks.findCurrentEmployeeDisplays.mockResolvedValue([{
            userId: 51,
            employeeId: 91,
            firstName: "อารี",
            lastName: "ใจเย็น",
            nickname: null,
        }]);
    });

    it("queries only the authenticated requester's rows with stable bounded pagination", async () => {
        const result = await listITRequesterTickets(actorContext, {
            page: "2",
            limit: "5",
        });

        expect(mocks.count).toHaveBeenCalledWith({ where: { requesterUserId: 41 } });
        expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { requesterUserId: 41 },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            skip: 5,
            take: 5,
            select: expect.objectContaining({
                id: true,
                type: true,
                title: true,
                description: true,
                status: true,
                resolvedAt: true,
            }),
        }));
        expect(result).toEqual({
            tickets: [{
                id: 19,
                type: "INCIDENT",
                title: "เข้าใช้งานระบบไม่ได้",
                description: "หน้าเข้าสู่ระบบแสดงข้อผิดพลาด",
                status: "IN_PROGRESS",
                createdAt: createdAt.toISOString(),
                updatedAt: updatedAt.toISOString(),
                resolvedAt: null,
            }],
            pagination: { page: 2, limit: 5, total: 11, totalPages: 3 },
        });
        expect(result.tickets[0]).not.toHaveProperty("requesterUserId");
        expect(result.tickets[0]).not.toHaveProperty("assignedToUserId");
        expect(result.tickets[0]).not.toHaveProperty("version");
        expect(result.tickets[0]).not.toHaveProperty("latestRequesterMessage");
        expect(result.tickets[0]).not.toHaveProperty("priority");
        expect(result.tickets[0]).not.toHaveProperty("triagedAt");
    });

    it("treats an effective ALL grant as read access but keeps the SQL query requester-scoped", async () => {
        mocks.authorize.mockResolvedValue({ scopes: ["ALL"] });

        await listITRequesterTickets(actorContext, {});

        expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { requesterUserId: 41 },
        }));
    });

    it("does not query Tickets for pages beyond the current result set", async () => {
        const result = await listITRequesterTickets(actorContext, {
            page: 4,
            limit: 5,
        });

        expect(result).toMatchObject({
            tickets: [],
            pagination: { page: 4, limit: 5, total: 11, totalPages: 3 },
        });
        expect(mocks.findMany).not.toHaveBeenCalled();
    });

    it("looks up details with both id and requester id in the database predicate", async () => {
        await getITRequesterTicket(actorContext, 19);

        expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({
            where: { id: 19, requesterUserId: 41 },
            select: expect.objectContaining({ id: true, description: true }),
        }));
    });

    it("returns the same not-found error for a foreign or absent Ticket", async () => {
        mocks.findFirst.mockResolvedValue(null);

        await expect(getITRequesterTicket(actorContext, 20))
            .rejects.toBeInstanceOf(ITTicketNotFoundError);
    });

    it("fails closed when workforce or read authorization is denied", async () => {
        mocks.assertWorkforce.mockRejectedValueOnce(new Error("inactive"));
        await expect(listITRequesterTickets(actorContext, {})).rejects.toThrow("inactive");
        expect(mocks.authorize).not.toHaveBeenCalled();

        mocks.assertWorkforce.mockResolvedValue({ employeeId: 84 });
        mocks.authorize.mockRejectedValueOnce(new Error("denied"));
        await expect(getITRequesterTicket(actorContext, 19)).rejects.toThrow("denied");
        expect(mocks.findFirst).not.toHaveBeenCalled();
    });

    it("rejects malformed identifiers and pagination input before querying", async () => {
        await expect(getITRequesterTicket(actorContext, 0))
            .rejects.toBeInstanceOf(ITTicketInputValidationError);
        await expect(listITRequesterTickets(actorContext, { page: 1, limit: 101 }))
            .rejects.toBeInstanceOf(ITTicketInputValidationError);
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("denies OWN-only operators before any organization-wide Ticket query", async () => {
        mocks.authorize.mockResolvedValueOnce({ scopes: ["OWN"] });

        await expect(listITOperatorTickets(actorContext, {})).rejects.toThrow();

        expect(mocks.findMany).not.toHaveBeenCalled();
    });

    it("rechecks read ALL on every queue request after a loaded operator loses authority", async () => {
        mocks.authorize
            .mockResolvedValueOnce({ scopes: ["ALL"] })
            .mockResolvedValueOnce({ scopes: [] });

        await expect(listITOperatorTickets(actorContext, {})).resolves.toMatchObject({
            tickets: [expect.objectContaining({ id: 19 })],
        });
        await expect(listITOperatorTickets(actorContext, {})).rejects.toThrow();

        expect(mocks.findMany).toHaveBeenCalledTimes(1);
    });

    it("requires read ALL for operator detail before looking up any Ticket", async () => {
        mocks.authorize.mockResolvedValueOnce({ scopes: ["OWN"] });

        await expect(getITOperatorTicket(actorContext, 19)).rejects.toThrow();

        expect(mocks.findFirst).not.toHaveBeenCalled();
    });

    it("retains an inactive attached category on operator detail", async () => {
        mocks.authorize.mockResolvedValueOnce({ scopes: ["ALL"] });
        mocks.findFirst.mockResolvedValueOnce({
            ...ticket,
            attachments: [],
            category: { id: 7, key: "OLD", name: "หมวดหมู่เดิม", isActive: false },
        });

        await expect(getITOperatorTicket(actorContext, 19)).resolves.toMatchObject({
            category: { id: 7, key: "OLD", name: "หมวดหมู่เดิม", isActive: false },
        });
    });

    it("returns a bounded explicit operator DTO in active priority and age order", async () => {
        mocks.authorize.mockResolvedValueOnce({ scopes: ["ALL"] });
        mocks.findMany.mockResolvedValueOnce([ticket, { ...ticket, id: 18 }]);

        const result = await listITOperatorTickets(actorContext, { limit: 1 });

        expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: {
                status: { in: ["OPEN", "IN_PROGRESS", "WAITING_REQUESTER"] },
            },
            orderBy: [
                { priority: "asc" },
                { createdAt: "asc" },
                { id: "asc" },
            ],
            take: 2,
        }));
        expect(result.tickets).toHaveLength(1);
        expect(result.nextCursor).not.toBeNull();
        expect(result.tickets[0]).toMatchObject({
            id: 19,
            priority: "P2",
            triagedAt: null,
            isTriaged: false,
            triagedBy: null,
            requester: {
                userId: 41,
                displayName: "สมชาย ใจดี (ชาย)",
                departmentId: 9,
                departmentNameSnapshot: "แผนกตัวอย่าง",
            },
            assignee: null,
            category: null,
            version: 4,
        });
        expect(result.tickets[0]).not.toHaveProperty("requesterUserId");
        expect(result.tickets[0]).not.toHaveProperty("assignedToUserId");
        expect(result.tickets[0]).not.toHaveProperty("events");
    });

    describe("latest requester message", () => {
        const requesterLast = [{ kind: "REQUESTER" as const, createdAt: updatedAt }];
        const message = (isReply: boolean) => ({ createdAt: updatedAt.toISOString(), isReply });

        it.each([
            ["no comments", { comments: [] }, null],
            ["an operator last", { comments: [{ kind: "OPERATOR", createdAt: updatedAt }], firstRespondedAt: createdAt }, null],
            ["a requester last, unanswered so far", { comments: requesterLast }, message(false)],
            ["a requester last, after an operator", { comments: requesterLast, firstRespondedAt: createdAt }, message(true)],
            ["an open Ticket", { comments: requesterLast, status: "OPEN" }, message(false)],
            ["a waiting Ticket", { comments: requesterLast, status: "WAITING_REQUESTER", firstRespondedAt: createdAt }, message(true)],
            ["a resolved Ticket", { comments: requesterLast, status: "RESOLVED", firstRespondedAt: createdAt }, null],
            ["a closed Ticket", { comments: requesterLast, status: "CLOSED", firstRespondedAt: createdAt }, null],
            ["a cancelled Ticket", { comments: requesterLast, status: "CANCELLED", firstRespondedAt: createdAt }, null],
        ])("projects %s in the list and the detail", async (_label, facts, expected) => {
            mocks.authorize.mockResolvedValue({ scopes: ["ALL"] });
            mocks.findMany.mockResolvedValueOnce([{ ...ticket, ...facts }]);
            mocks.findFirst.mockResolvedValueOnce({ ...ticket, ...facts, attachments: [] });
            const list = await listITOperatorTickets(actorContext, { status: "ALL" });
            const detail = await getITOperatorTicket(actorContext, 19);
            for (const item of [list.tickets[0], detail]) {
                expect(item?.latestRequesterMessage).toEqual(expected);
                expect(item).not.toHaveProperty("comments");
                expect(item).not.toHaveProperty("firstRespondedAt");
            }
        });

        it("reads only the newest comment's side and time", async () => {
            mocks.authorize.mockResolvedValue({ scopes: ["ALL"] });
            await listITOperatorTickets(actorContext, {});
            expect(mocks.findMany.mock.calls.at(-1)?.[0].select.comments).toEqual({
                select: { kind: true, createdAt: true },
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                take: 1,
            });
        });
    });

    it("uses priority, createdAt, and id for stable keyset pagination and binds cursors to filters", async () => {
        mocks.authorize.mockResolvedValue({ scopes: ["ALL"] });
        const first = { ...ticket, id: 18, priority: "P0" as const };
        const nextPriority = { ...ticket, id: 19, priority: "P1" as const };
        mocks.findMany
            .mockResolvedValueOnce([first, nextPriority])
            .mockResolvedValueOnce([nextPriority]);
        mocks.findUnique.mockResolvedValue({ priority: "P0", createdAt });

        const firstPage = await listITOperatorTickets(actorContext, { limit: 1 });
        await listITOperatorTickets(actorContext, {
            limit: 1,
            cursor: firstPage.nextCursor ?? undefined,
        });

        expect(mocks.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
            where: {
                AND: [
                    { status: { in: ["OPEN", "IN_PROGRESS", "WAITING_REQUESTER"] } },
                    {
                        OR: [
                            { priority: { in: ["P1", "P2", "P3"] } },
                            { priority: "P0", createdAt: { gt: createdAt } },
                            { priority: "P0", createdAt, id: { gt: 18 } },
                        ],
                    },
                ],
            },
        }));

        await expect(listITOperatorTickets(actorContext, {
            limit: 1,
            priority: "P0",
            cursor: firstPage.nextCursor ?? undefined,
        })).rejects.toBeInstanceOf(ITTicketInputValidationError);
    });

    it("revalidates the cursor anchor and rejects a moved or missing anchor as stale", async () => {
        mocks.authorize.mockResolvedValue({ scopes: ["ALL"] });
        const anchor = { ...ticket, id: 18, priority: "P1" as const };
        mocks.findMany.mockResolvedValueOnce([anchor, { ...ticket, id: 19 }]);
        const firstPage = await listITOperatorTickets(actorContext, { limit: 1 });
        const cursor = firstPage.nextCursor ?? undefined;
        expect(cursor).toBeDefined();
        mocks.findMany.mockClear();

        // Ticket #18 was downgraded P1 -> P3 after page 1 loaded.
        mocks.findUnique.mockResolvedValueOnce({ priority: "P3", createdAt });
        await expect(listITOperatorTickets(actorContext, { limit: 1, cursor }))
            .rejects.toBeInstanceOf(ITTicketQueueCursorStaleError);
        expect(mocks.findUnique).toHaveBeenLastCalledWith({
            where: { id: 18 },
            select: { priority: true, createdAt: true, updatedAt: true },
        });

        mocks.findUnique.mockResolvedValueOnce(null);
        await expect(listITOperatorTickets(actorContext, { limit: 1, cursor }))
            .rejects.toBeInstanceOf(ITTicketQueueCursorStaleError);
        expect(mocks.findMany).not.toHaveBeenCalled();

        mocks.findUnique.mockResolvedValueOnce({ priority: "P1", createdAt });
        mocks.findMany.mockResolvedValueOnce([]);
        await expect(listITOperatorTickets(actorContext, { limit: 1, cursor }))
            .resolves.toMatchObject({ tickets: [], nextCursor: null });
    });

    describe("history order", () => {
        const closed = { ...ticket, status: "CLOSED" as const };
        const historyOrder = [{ updatedAt: "desc" }, { id: "desc" }];
        const workOrder = [{ priority: "asc" }, { createdAt: "asc" }, { id: "asc" }];

        beforeEach(() => mocks.authorize.mockResolvedValue({ scopes: ["ALL"] }));

        it.each([
            ["HISTORY", historyOrder],
            ["CLOSED", historyOrder],
            ["CANCELLED", historyOrder],
            ["ACTIVE", workOrder],
            ["ACTIONABLE", workOrder],
            ["ALL", workOrder],
            ["OPEN", workOrder],
            ["IN_PROGRESS", workOrder],
            ["WAITING_REQUESTER", workOrder],
            ["RESOLVED", workOrder],
        ])("sorts %s in its own order", async (status, orderBy) => {
            await listITOperatorTickets(actorContext, { status });
            expect(mocks.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ orderBy }));
        });

        it.each(["HISTORY", "CLOSED", "CANCELLED"])("continues %s after the update time and the ID", async (status) => {
            mocks.findMany.mockResolvedValueOnce([closed, { ...closed, id: 18 }]);
            mocks.findUnique.mockResolvedValue({ priority: "P0", createdAt: updatedAt, updatedAt });
            const { nextCursor } = await listITOperatorTickets(actorContext, { status, limit: 1 });
            await listITOperatorTickets(actorContext, { status, limit: 1, cursor: nextCursor ?? undefined });

            expect(mocks.findMany).toHaveBeenCalledTimes(2);
            expect(mocks.findMany.mock.calls[1]?.[0].where.AND[1]).toEqual({
                OR: [{ updatedAt: { lt: updatedAt } }, { updatedAt, id: { lt: 19 } }],
            });
        });

        it("rejects the cursor of a Ticket that changed between two pages", async () => {
            mocks.findMany.mockResolvedValueOnce([closed, { ...closed, id: 18 }]);
            const { nextCursor } = await listITOperatorTickets(actorContext, { status: "HISTORY", limit: 1 });
            const next = { status: "HISTORY", limit: 1, cursor: nextCursor ?? undefined };

            // Only the update time moved, as after a category change.
            mocks.findUnique.mockResolvedValueOnce({ priority: "P2", createdAt, updatedAt: new Date(updatedAt.getTime() + 1) });
            await expect(listITOperatorTickets(actorContext, next)).rejects.toBeInstanceOf(ITTicketQueueCursorStaleError);
            expect(mocks.findMany).toHaveBeenCalledTimes(1);
        });

        it.each([
            ["HISTORY", { priority: "P2", createdAt: createdAt.toISOString() }],
            ["ACTIVE", { updatedAt: updatedAt.toISOString() }],
        ])("refuses in %s a cursor of the other order, even with the right filters", async (status, otherKeys) => {
            mocks.findMany.mockResolvedValueOnce([closed, { ...closed, id: 18 }]);
            const { nextCursor } = await listITOperatorTickets(actorContext, { status, limit: 1 });
            const { id, filtersKey } = JSON.parse(Buffer.from(nextCursor ?? "", "base64url").toString("utf8")) as {
                readonly id: number;
                readonly filtersKey: string;
            };
            const cursor = Buffer.from(JSON.stringify({ ...otherKeys, id, filtersKey }), "utf8").toString("base64url");

            await expect(listITOperatorTickets(actorContext, { status, limit: 1, cursor }))
                .rejects.toBeInstanceOf(ITTicketInputValidationError);
            expect(mocks.findUnique).not.toHaveBeenCalled();
        });
    });

    it("checks read ALL before revealing whether a cursor anchor is stale", async () => {
        mocks.authorize.mockResolvedValueOnce({ scopes: ["ALL"] });
        mocks.findMany.mockResolvedValueOnce([ticket, { ...ticket, id: 20 }]);
        const firstPage = await listITOperatorTickets(actorContext, { limit: 1 });

        mocks.authorize.mockResolvedValueOnce({ scopes: ["OWN"] });
        await expect(listITOperatorTickets(actorContext, {
            limit: 1,
            cursor: firstPage.nextCursor ?? undefined,
        })).rejects.not.toBeInstanceOf(ITTicketQueueCursorStaleError);
        expect(mocks.findUnique).not.toHaveBeenCalled();
    });

    it("applies status, type, category, assignee, priority, and triage filters in SQL", async () => {
        mocks.authorize.mockResolvedValueOnce({ scopes: ["ALL"] });
        mocks.findMany.mockResolvedValueOnce([]);

        await listITOperatorTickets(actorContext, {
            status: "IN_PROGRESS",
            type: "INCIDENT",
            priority: "P1",
            triageState: "UNTRIAGED",
            categoryId: "uncategorized",
            assignmentState: "UNASSIGNED",
            limit: 12,
        });

        expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: {
                status: "IN_PROGRESS",
                type: "INCIDENT",
                priority: "P1",
                triagedAt: null,
                categoryId: null,
                AND: [unassigned],
            },
            take: 13,
        }));
    });

    it("uses an explicit all-status filter to keep terminal history discoverable", async () => {
        mocks.authorize.mockResolvedValueOnce({ scopes: ["ALL"] });
        mocks.findMany.mockResolvedValueOnce([]);

        await listITOperatorTickets(actorContext, { status: "ALL" });

        expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: {},
        }));
    });

    it("separates active work, awaiting closure, and history views in SQL", async () => {
        mocks.authorize.mockResolvedValue({ scopes: ["ALL"] });
        mocks.findMany.mockResolvedValue([]);

        await listITOperatorTickets(actorContext, {});
        expect(mocks.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
            where: { status: { in: ["OPEN", "IN_PROGRESS", "WAITING_REQUESTER"] } },
        }));

        await listITOperatorTickets(actorContext, { status: "ACTIONABLE" });
        expect(mocks.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
            where: { status: { in: ["OPEN", "IN_PROGRESS"] } },
        }));

        await listITOperatorTickets(actorContext, { status: "RESOLVED", priority: "P1" });
        expect(mocks.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
            where: { status: "RESOLVED", priority: "P1" },
        }));

        await listITOperatorTickets(actorContext, { status: "HISTORY" });
        expect(mocks.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
            where: { status: { in: ["CLOSED", "CANCELLED"] } },
        }));
    });

    it("counts every view in the read transaction, independent of the requested filters", async () => {
        mocks.authorize.mockResolvedValue({ scopes: ["ALL"] });
        mocks.findMany.mockResolvedValue([]);
        mocks.groupBy.mockResolvedValue([
            { status: "OPEN", _count: { _all: 4 } },
            { status: "IN_PROGRESS", _count: { _all: 3 } },
            { status: "RESOLVED", _count: { _all: 2 } },
        ]);
        mocks.count.mockResolvedValueOnce(5).mockResolvedValueOnce(1);

        const result = await listITOperatorTickets(actorContext, {
            status: "HISTORY",
            priority: "P0",
            search: "เครื่องพิมพ์",
        });

        expect(result.viewCounts).toEqual({
            unclaimed: 5,
            mine: 1,
            waitingRequester: 0,
            awaitingClosure: 2,
            active: 7,
        });
        expect(mocks.groupBy).toHaveBeenCalledExactlyOnceWith({
            by: ["status"],
            where: { status: { in: ["OPEN", "IN_PROGRESS", "WAITING_REQUESTER", "RESOLVED"] } },
            _count: { _all: true },
        });
        expect(mocks.count.mock.calls).toEqual([
            [{ where: { AND: [{ status: { in: ["OPEN", "IN_PROGRESS"] } }, unassigned] } }],
            [{ where: { AND: [{ status: { in: ["OPEN", "IN_PROGRESS"] } }, { assignedToUserId: 41 }] } }],
        ]);
    });

    it("joins the assignment rule with the search and the cursor by AND and reads the operators once", async () => {
        mocks.authorize.mockResolvedValue({ scopes: ["ALL"] });
        mocks.findUnique.mockResolvedValue({ priority: "P2", createdAt });
        for (const [assignmentState, rule] of [
            ["UNASSIGNED", unassigned],
            ["ASSIGNED", { assignedToUserId: { not: null }, NOT: unassigned }],
        ] as const) {
            const input = { assignmentState, search: "จอ", limit: 1 };
            mocks.findMany.mockResolvedValueOnce([ticket, { ...ticket, id: 20 }]).mockResolvedValueOnce([]);
            const { nextCursor } = await listITOperatorTickets(actorContext, input);
            mocks.findConfiguredRecipients.mockClear();
            await listITOperatorTickets(actorContext, { ...input, cursor: nextCursor ?? undefined });

            // One audience read asks for three capabilities.
            expect(mocks.findConfiguredRecipients).toHaveBeenCalledTimes(3);
            expect(mocks.findMany.mock.lastCall?.[0].where).toEqual({
                AND: [
                    {
                        status: { in: ["OPEN", "IN_PROGRESS", "WAITING_REQUESTER"] },
                        AND: [rule, { AND: [expect.objectContaining({ OR: expect.any(Array) })] }],
                    },
                    { OR: expect.any(Array) },
                ],
            });
        }
    });

    it.each([
        ["an eligible assignee", { assignedToUserId: 51, assignedTo: { ...ticket.requester, id: 51 } }, false],
        ["an ineligible assignee", { assignedToUserId: 77, assignedTo: { ...ticket.requester, id: 77 } }, true],
        ["no assignee", {}, true],
        ["an ineligible assignee of finished work",
            { status: "CLOSED", assignedToUserId: 77, assignedTo: { ...ticket.requester, id: 77 } }, false],
        ["no assignee once resolved", { status: "RESOLVED" }, false],
    ])("says in the list and the detail whether a Ticket with %s needs one", async (_label, facts, needsAssignee) => {
        mocks.authorize.mockResolvedValue({ scopes: ["ALL"] });
        mocks.findMany.mockResolvedValueOnce([{ ...ticket, ...facts }]);
        mocks.findFirst.mockResolvedValueOnce({ ...ticket, ...facts, attachments: [] });
        const list = await listITOperatorTickets(actorContext, { status: "ALL" });
        const detail = await getITOperatorTicket(actorContext, 19);
        for (const item of [list.tickets[0], detail]) {
            expect(item?.needsAssignee).toBe(needsAssignee);
            // The stored name stays, whatever the person can do now.
            expect(item?.assignee?.userId ?? null).toBe("assignedToUserId" in facts ? facts.assignedToUserId : null);
        }
    });

    it("runs no list or count query before read ALL is established", async () => {
        mocks.authorize.mockResolvedValueOnce({ scopes: ["OWN"] });
        await expect(listITOperatorTickets(actorContext, { status: "RESOLVED", assigneeUserId: "me" }))
            .rejects.toMatchObject({ name: "ITCapabilityDeniedError" });
        expect(mocks.count).not.toHaveBeenCalled();
        expect(mocks.groupBy).not.toHaveBeenCalled();
        expect(mocks.findMany).not.toHaveBeenCalled();
    });

    it("applies a selected assignee as a database predicate", async () => {
        mocks.authorize.mockResolvedValueOnce({ scopes: ["ALL"] });
        mocks.findMany.mockResolvedValueOnce([]);

        await listITOperatorTickets(actorContext, {
            assignmentState: "ASSIGNED",
            assigneeUserId: 51,
        });

        expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: {
                status: { in: ["OPEN", "IN_PROGRESS", "WAITING_REQUESTER"] },
                assignedToUserId: 51,
            },
        }));
    });

    it("resolves the me assignee to the actor and shares cursors with the explicit ID", async () => {
        mocks.authorize.mockResolvedValue({ scopes: ["ALL"] });
        mocks.findMany.mockResolvedValueOnce([ticket, { ...ticket, id: 20 }]);
        const firstPage = await listITOperatorTickets(actorContext, {
            status: "ACTIONABLE",
            assigneeUserId: "me",
            limit: 1,
        });
        expect(mocks.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
            where: { status: { in: ["OPEN", "IN_PROGRESS"] }, assignedToUserId: 41 },
        }));

        const cursor = firstPage.nextCursor ?? undefined;
        expect(cursor).toBeDefined();
        mocks.findUnique.mockResolvedValue({ priority: "P2", createdAt });
        mocks.findMany.mockResolvedValue([]);
        await expect(listITOperatorTickets(actorContext, {
            status: "ACTIONABLE",
            assigneeUserId: "41",
            limit: "1",
            cursor,
        })).resolves.toMatchObject({ tickets: [] });
        await expect(listITOperatorTickets(actorContext, {
            status: "ACTIONABLE",
            assigneeUserId: "42",
            limit: "1",
            cursor,
        })).rejects.toBeInstanceOf(ITTicketInputValidationError);
    });

    describe("search", () => {
        const matchTerm = (term: string) => ({
            OR: [
                { title: { contains: term } },
                {
                    requester: {
                        OR: [
                            { name: { contains: term } },
                            {
                                employee: {
                                    OR: [
                                        { firstName: { contains: term } },
                                        { lastName: { contains: term } },
                                        { nickname: { contains: term } },
                                    ],
                                },
                            },
                        ],
                    },
                },
            ],
        });

        beforeEach(() => {
            mocks.authorize.mockResolvedValue({ scopes: ["ALL"] });
            mocks.findMany.mockResolvedValue([]);
        });

        async function searchWhere(search: string): Promise<unknown> {
            await listITOperatorTickets(actorContext, { status: "ALL", search });
            return mocks.findMany.mock.lastCall?.[0].where;
        }

        it("requires every whitespace-separated term to match a title or requester name", async () => {
            expect(await searchWhere("  อารี \t ใจเย็น ")).toEqual({
                AND: [{ AND: [matchTerm("อารี"), matchTerm("ใจเย็น")] }],
            });
        });

        it.each([["19", 19], ["#19", 19], ["2147483647", 2_147_483_647]])(
            "also matches the exact Ticket ID for %s",
            async (search, id) => {
                expect(await searchWhere(search)).toEqual({
                    AND: [{ OR: [{ id }, { AND: [matchTerm(search)] }] }],
                });
            },
        );

        it.each(["0", "#019", "2147483648", "19a", "#"])(
            "treats %s as text only",
            async (search) => {
                expect(await searchWhere(search)).toEqual({ AND: [{ AND: [matchTerm(search)] }] });
            },
        );

        it("composes with the other filters", async () => {
            await listITOperatorTickets(actorContext, { priority: "P1", search: "จอ" });
            expect(mocks.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
                where: {
                    status: { in: ["OPEN", "IN_PROGRESS", "WAITING_REQUESTER"] },
                    priority: "P1",
                    AND: [{ AND: [matchTerm("จอ")] }],
                },
            }));
        });

        it("accepts 100 characters and five terms but nothing longer, and rejects an empty search", async () => {
            for (const search of ["ก".repeat(100), ` ${"ก".repeat(100)} `, "a b c d e"]) {
                await expect(listITOperatorTickets(actorContext, { search })).resolves.toBeDefined();
            }
            mocks.transaction.mockClear();
            for (const search of ["", "   ", "ก".repeat(101), "a b c d e f"]) {
                await expect(listITOperatorTickets(actorContext, { search }))
                    .rejects.toBeInstanceOf(ITTicketInputValidationError);
            }
            expect(mocks.transaction).not.toHaveBeenCalled();
        });

        it("binds cursors to the normalized search", async () => {
            mocks.findMany.mockResolvedValueOnce([ticket, { ...ticket, id: 20 }]);
            const { nextCursor } = await listITOperatorTickets(actorContext, { search: "จอ", limit: 1 });
            const cursor = nextCursor ?? undefined;
            expect(cursor).toBeDefined();
            mocks.findUnique.mockResolvedValue({ priority: "P2", createdAt });

            await expect(listITOperatorTickets(actorContext, { search: " จอ ", limit: 1, cursor }))
                .resolves.toBeDefined();
            for (const search of [undefined, "จอภาพ"]) {
                await expect(listITOperatorTickets(actorContext, { search, limit: 1, cursor }))
                    .rejects.toBeInstanceOf(ITTicketInputValidationError);
            }
        });
    });

    it("rejects malformed cursors and filters without querying Tickets", async () => {
        await expect(listITOperatorTickets(actorContext, { cursor: "not a cursor" }))
            .rejects.toBeInstanceOf(ITTicketInputValidationError);
        await expect(listITOperatorTickets(actorContext, { scope: "all" }))
            .rejects.toBeInstanceOf(ITTicketInputValidationError);
        await expect(listITOperatorTickets(actorContext, { limit: 101 }))
            .rejects.toBeInstanceOf(ITTicketInputValidationError);
        await expect(listITOperatorTickets(actorContext, {
            assignmentState: "UNASSIGNED",
            assigneeUserId: 51,
        })).rejects.toBeInstanceOf(ITTicketInputValidationError);
        await expect(listITOperatorTickets(actorContext, {
            assignmentState: "UNASSIGNED",
            assigneeUserId: "me",
        })).rejects.toBeInstanceOf(ITTicketInputValidationError);
        await expect(listITOperatorTickets(actorContext, { assigneeUserId: "you" }))
            .rejects.toBeInstanceOf(ITTicketInputValidationError);
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("returns canonical active categories with safe fields and configured operator grants", async () => {
        mocks.authorize.mockResolvedValueOnce({ scopes: ["ALL"] });
        const categories = IT_TICKET_CATEGORY_SEEDS.map(({ key, name }, index) => ({
            id: index + 1,
            key,
            name,
        }));
        mocks.findCategories.mockResolvedValueOnce(categories);

        const result = await getITOperatorReferenceData(actorContext);

        expect(mocks.findCategories).toHaveBeenCalledWith({
            where: { isActive: true },
            select: { id: true, key: true, name: true },
            orderBy: [{ name: "asc" }, { id: "asc" }],
        });
        expect(result.categories).toEqual(categories);
        expect(result.categories).toHaveLength(IT_TICKET_CATEGORY_SEEDS.length);
        expect(result.categories.every((category) =>
            Object.keys(category).sort().join(",") === "id,key,name",
        )).toBe(true);
        expect(mocks.findConfiguredRecipients).toHaveBeenCalledTimes(3);
        expect(result).toEqual({
            categories,
            assignableOperators: [{
                userId: 51,
                employeeId: 91,
                displayName: "อารี ใจเย็น",
            }],
        });
    });
});
