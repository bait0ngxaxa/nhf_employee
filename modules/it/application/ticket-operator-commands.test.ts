// @vitest-environment node
import type { ITTicket, Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ITAuthorizationContext } from "./authorization";

const mocks = vi.hoisted(() => ({
    tx: { current: null as unknown },
    resolveCapability: vi.fn(),
    audience: vi.fn(),
    enqueue: vi.fn(),
    audit: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/db/transaction", () => ({
    hasPrismaErrorCode: () => false,
    runSerializableTransaction: (callback: (tx: unknown) => unknown) => callback(mocks.tx.current),
}));
vi.mock("./authorization", async (importOriginal) => ({
    ...await importOriginal<object>(),
    resolveITCapabilityInTransaction: mocks.resolveCapability,
}));
vi.mock("./workforce", () => ({ assertITActorCurrentWorkforce: vi.fn() }));
vi.mock("./operator-audience", () => ({ findITOperatorAudience: mocks.audience }));
vi.mock("../infrastructure/notifications/outbox", () => ({
    enqueueITTicketNotificationIntents: mocks.enqueue,
}));
vi.mock("@/modules/audit", () => ({ appendAuditInTransaction: mocks.audit }));

import { claimITTicket, triageITTicket } from "./ticket-commands";
import {
    ITTicketAlreadyAssignedError,
    ITTicketAssigneeNotEligibleError,
    ITTicketAssignmentTerminalError,
    ITTicketCategoryInactiveError,
    ITTicketInputValidationError,
    ITTicketInvalidTransitionError,
    ITTicketMutationConflictError,
    ITTicketPriorityTerminalError,
} from "./ticket-errors";

const ACTOR = 51;
const ASSIGNEE = 52;
const PEER = 53;
const REQUESTER = 41;
const context = {
    authorizationActor: { userId: ACTOR, employeeId: 91, systemRole: "USER", channel: "DASHBOARD" },
} as ITAuthorizationContext;
const TRIAGED = { triagedAt: new Date("2026-11-06T03:00:00.000Z"), triagedByUserId: PEER };

let ticket: ITTicket;
let events: Prisma.ITTicketEventUncheckedCreateInput[];

function useTicket(overrides: Partial<ITTicket> = {}): void {
    ticket = {
        id: 19,
        type: "INCIDENT",
        priority: "P2",
        triagedAt: null,
        triagedByUserId: null,
        title: "ระบบใช้งานไม่ได้",
        description: "รายละเอียดปัญหา",
        status: "OPEN",
        requesterUserId: REQUESTER,
        assignedToUserId: null,
        categoryId: null,
        requesterDepartmentId: 9,
        requesterDepartmentNameSnapshot: "แผนกตัวอย่าง",
        version: 3,
        firstRespondedAt: null,
        resolvedAt: null,
        createdAt: new Date("2026-11-06T02:00:00.000Z"),
        updatedAt: new Date("2026-11-06T02:00:00.000Z"),
        ...overrides,
    };
}

const command = { ticketId: 19, expectedVersion: 3 };
const kinds = (): unknown[] => events.map(({ kind }) => kind);
const notified = (): unknown[] => mocks.enqueue.mock.calls.flatMap(([, payloads]) =>
    (payloads as { event: string; recipientUserId: number }[])
        .map(({ event, recipientUserId }) => [event, recipientUserId]));

function expectNothingWritten(version = 3): void {
    expect(ticket.version).toBe(version);
    expect(events).toEqual([]);
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.enqueue).not.toHaveBeenCalled();
}

beforeEach(() => {
    vi.clearAllMocks();
    events = [];
    useTicket();
    mocks.resolveCapability.mockResolvedValue({ scopes: ["ALL"], decision: { reason: null } });
    mocks.audience.mockResolvedValue([ACTOR, ASSIGNEE, PEER].map((userId) => ({ userId })));
    mocks.enqueue.mockImplementation(async (_tx, payloads: readonly unknown[]) => payloads.length * 3);
    mocks.tx.current = {
        iTTicket: {
            findUnique: async () => ({ ...ticket }),
            updateMany: async ({ where, data }: {
                where: { version: number };
                data: Partial<ITTicket>;
            }) => {
                if (where.version !== ticket.version) return { count: 0 };
                ticket = { ...ticket, ...data, version: ticket.version + 1 };
                return { count: 1 };
            },
        },
        iTTicketEvent: {
            create: async ({ data }: { data: Prisma.ITTicketEventUncheckedCreateInput }) => {
                events.push(data);
                return { id: events.length };
            },
        },
        iTTicketCategory: {
            findUnique: async ({ where }: { where: { id: number } }) =>
                ({ id: where.id, isActive: where.id !== 9 }),
        },
    };
});

describe("claimITTicket", () => {
    it("assigns the actor and starts an OPEN Ticket in one version step without notifying", async () => {
        const result = await claimITTicket(context, command);

        expect(result).toMatchObject({
            changed: true,
            notificationIntentsEnqueued: false,
            ticket: { version: 4, status: "IN_PROGRESS", assignedToUserId: ACTOR },
        });
        expect(kinds()).toEqual(["ASSIGNED", "STATUS_CHANGED"]);
        expect(mocks.audit.mock.calls.map(([, entry]) => entry.action))
            .toEqual(["TICKET_ASSIGN", "TICKET_STATUS_CHANGE"]);
        expect(mocks.enqueue).not.toHaveBeenCalled();
    });

    it.each(["IN_PROGRESS", "WAITING_REQUESTER"] as const)("keeps %s and only assigns", async (status) => {
        useTicket({ status });
        const result = await claimITTicket(context, command);
        expect(result.ticket).toMatchObject({ status, assignedToUserId: ACTOR, version: 4 });
        expect(kinds()).toEqual(["ASSIGNED"]);
        expect(mocks.audit).toHaveBeenCalledTimes(1);
    });

    it.each(["RESOLVED", "CLOSED", "CANCELLED"] as const)("rejects %s", async (status) => {
        useTicket({ status });
        await expect(claimITTicket(context, command)).rejects.toBeInstanceOf(ITTicketInvalidTransitionError);
        expectNothingWritten();
    });

    it.each([ASSIGNEE, ACTOR])("rejects a Ticket already assigned to %s", async (assignedToUserId) => {
        useTicket({ assignedToUserId });
        await expect(claimITTicket(context, command)).rejects.toBeInstanceOf(ITTicketAlreadyAssignedError);
        expectNothingWritten();
    });

    it.each(["OPEN", "IN_PROGRESS", "WAITING_REQUESTER"] as const)("takes %s over from an ineligible assignee and records both people", async (status) => {
        useTicket({ status, assignedToUserId: 77 });
        const result = await claimITTicket(context, command);
        expect(result.ticket).toMatchObject({
            assignedToUserId: ACTOR, version: 4, status: status === "OPEN" ? "IN_PROGRESS" : status,
        });
        expect(events[0]).toMatchObject({ kind: "ASSIGNED", fromAssigneeUserId: 77, toAssigneeUserId: ACTOR });
        expect(mocks.audit.mock.calls[0]?.[1]).toMatchObject({
            action: "TICKET_ASSIGN",
            details: { before: { assignedToUserId: 77 }, after: { assignedToUserId: ACTOR } },
        });
        expect(mocks.enqueue).not.toHaveBeenCalled();
    });

    it("does not let an ineligible assignee start the Ticket by claiming it again", async () => {
        useTicket({ assignedToUserId: ACTOR });
        mocks.audience.mockResolvedValue([{ userId: PEER }]);
        await expect(claimITTicket(context, command)).rejects.toBeInstanceOf(ITTicketAssigneeNotEligibleError);
        expectNothingWritten();
    });

    it("rejects an ineligible actor and a stale version", async () => {
        await expect(claimITTicket(context, { ...command, expectedVersion: 2 }))
            .rejects.toBeInstanceOf(ITTicketMutationConflictError);
        mocks.audience.mockResolvedValue([{ userId: PEER }]);
        await expect(claimITTicket(context, command)).rejects.toBeInstanceOf(ITTicketAssigneeNotEligibleError);
        expectNothingWritten();
    });
});

describe("triageITTicket", () => {
    it("records priority, category, and assignment in order as one version step", async () => {
        const result = await triageITTicket(context, {
            ...command, priority: "P3", reason: " กระทบน้อย ", categoryId: 7, assigneeUserId: ASSIGNEE,
        });
        expect(result).toMatchObject({
            changed: true,
            notificationIntentsEnqueued: true,
            ticket: {
                version: 4, priority: "P3", categoryId: 7, assignedToUserId: ASSIGNEE,
                triagedByUserId: ACTOR, status: "OPEN",
            },
        });
        expect(kinds()).toEqual(["PRIORITY_CHANGED", "CATEGORY_CHANGED", "ASSIGNED"]);
        expect(events[0]?.priorityReason).toBe("กระทบน้อย");
        expect(mocks.audit).toHaveBeenCalledTimes(3);
        // A downgrade alerts nobody; only the new assignee hears about the save.
        expect(notified()).toEqual([["ASSIGNED", ASSIGNEE]]);
    });

    it("confirms an untriaged priority once and preserves the first confirmation", async () => {
        await triageITTicket(context, { ...command, priority: "P2" });
        expect(kinds()).toEqual(["PRIORITY_TRIAGED"]);
        expect(ticket.triagedByUserId).toBe(ACTOR);

        events = [];
        useTicket(TRIAGED);
        await triageITTicket(context, { ...command, priority: "P3", reason: "ลดระดับ" });
        expect(ticket).toMatchObject(TRIAGED);
    });

    it("writes nothing when every submitted field already holds", async () => {
        useTicket({ ...TRIAGED, categoryId: 7, assignedToUserId: ASSIGNEE });
        const result = await triageITTicket(context, {
            ...command, priority: "P2", categoryId: 7, assigneeUserId: ASSIGNEE,
        });
        expect(result.changed).toBe(false);
        expectNothingWritten();
    });

    it("clears the category and the assignee with null and leaves omitted fields alone", async () => {
        useTicket({ ...TRIAGED, categoryId: 9, assignedToUserId: 77 });
        await triageITTicket(context, { ...command, assigneeUserId: null });
        expect(ticket).toMatchObject({ categoryId: 9, assignedToUserId: null, priority: "P2" });
        await triageITTicket(context, { ...command, expectedVersion: 4, categoryId: null });
        expect(ticket).toMatchObject({ categoryId: null, version: 5 });
        expect(kinds()).toEqual(["UNASSIGNED", "CATEGORY_CHANGED"]);
        expect(mocks.enqueue).not.toHaveBeenCalled();
    });

    it.each([
        ["a changed priority without a reason", { priority: "P1" }, ITTicketInputValidationError],
        ["an inactive category", { priority: "P2", categoryId: 9 }, ITTicketCategoryInactiveError],
        ["an ineligible assignee", { categoryId: 7, assigneeUserId: 77 }, ITTicketAssigneeNotEligibleError],
    ])("saves nothing with %s", async (_label, input, error) => {
        await expect(triageITTicket(context, { ...command, ...input })).rejects.toBeInstanceOf(error);
        expectNothingWritten();
    });

    describe("notifications follow the final state", () => {
        const escalate = (priority: "P0" | "P1", assigneeUserId?: number | null) => triageITTicket(context, {
            ...command,
            priority,
            reason: "กระทบหลายหน่วยงาน",
            ...(assigneeUserId === undefined ? {} : { assigneeUserId }),
        });

        it("P1 with a new assignee sends that person only ASSIGNED, without a warning", async () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
            const result = await escalate("P1", ASSIGNEE);
            expect(notified()).toEqual([["ASSIGNED", ASSIGNEE]]);
            expect(result.notificationIntentsEnqueued).toBe(true);
            expect(warn).not.toHaveBeenCalled();
            warn.mockRestore();
        });

        it("P1 no longer alerts the assignee being replaced", async () => {
            useTicket({ assignedToUserId: PEER });
            await escalate("P1", ASSIGNEE);
            expect(notified()).toEqual([["ASSIGNED", ASSIGNEE]]);
        });

        it("P1 alerts an unchanged assignee, or the queue when the save unassigns", async () => {
            useTicket({ assignedToUserId: ASSIGNEE });
            await escalate("P1", ASSIGNEE);
            expect(notified()).toEqual([["PRIORITY_ESCALATED", ASSIGNEE]]);

            mocks.enqueue.mockClear();
            useTicket({ assignedToUserId: ASSIGNEE });
            await escalate("P1", null);
            expect(notified()).toEqual([["PRIORITY_ESCALATED", ASSIGNEE], ["PRIORITY_ESCALATED", PEER]]);
        });

        it("P0 alerts the whole eligible queue as well as the new assignee", async () => {
            await escalate("P0", ASSIGNEE);
            expect(notified()).toEqual([
                ["PRIORITY_ESCALATED", ASSIGNEE],
                ["PRIORITY_ESCALATED", PEER],
                ["ASSIGNED", ASSIGNEE],
            ]);
        });

        it("P1 taken by the actor notifies nobody", async () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
            const result = await escalate("P1", ACTOR);
            expect(notified()).toEqual([]);
            expect(result.notificationIntentsEnqueued).toBe(false);
            expect(warn).toHaveBeenCalledTimes(1);
            warn.mockRestore();
        });
    });
});

describe("terminal Tickets", () => {
    it.each(["CLOSED", "CANCELLED"] as const)("%s keeps only the category editable", async (status) => {
        useTicket({ ...TRIAGED, status, assignedToUserId: ASSIGNEE });

        for (const assigneeUserId of [PEER, null]) {
            await expect(triageITTicket(context, { ...command, assigneeUserId }))
                .rejects.toBeInstanceOf(ITTicketAssignmentTerminalError);
            await expect(triageITTicket(context, { ...command, categoryId: 7, assigneeUserId }))
                .rejects.toBeInstanceOf(ITTicketAssignmentTerminalError);
        }
        await expect(triageITTicket(context, { ...command, priority: "P1", reason: "เหตุผล" }))
            .rejects.toBeInstanceOf(ITTicketPriorityTerminalError);
        await expect(triageITTicket(context, { ...command, assigneeUserId: ASSIGNEE }))
            .resolves.toMatchObject({ changed: false });
        expectNothingWritten();

        await expect(triageITTicket(context, { ...command, categoryId: 7, assigneeUserId: ASSIGNEE }))
            .resolves.toMatchObject({ changed: true, ticket: { categoryId: 7, status } });
        expect(kinds()).toEqual(["CATEGORY_CHANGED"]);
    });
});
