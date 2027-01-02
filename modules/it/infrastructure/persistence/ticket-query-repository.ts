import type { ITTicketPriority, ITTicketStatus, ITTicketType, Prisma } from "@prisma/client";

import type { ITOperatorQueueViewCounts } from "../../contracts";
import {
    IT_TICKET_ACTIONABLE_STATUSES,
    IT_TICKET_ACTIVE_WORK_STATUSES,
} from "../../domain/ticket-workflow";

export type ITTicketReadPersistenceContext = Pick<
    Prisma.TransactionClient,
    "iTTicket" | "iTTicketCategory"
>;

export interface ITRequesterTicketRecord {
    readonly id: number;
    readonly type: ITTicketType;
    readonly title: string;
    readonly description: string;
    readonly status: ITTicketStatus;
    readonly createdAt: Date;
    readonly updatedAt: Date;
    readonly resolvedAt: Date | null;
}

export const IT_OPERATOR_TICKET_SELECT = {
    id: true,
    type: true,
    title: true,
    description: true,
    status: true,
    priority: true,
    triagedAt: true,
    triagedByUserId: true,
    requesterUserId: true,
    assignedToUserId: true,
    categoryId: true,
    requesterDepartmentId: true,
    requesterDepartmentNameSnapshot: true,
    version: true,
    firstRespondedAt: true,
    resolvedAt: true,
    createdAt: true,
    updatedAt: true,
    // Only who wrote last and when; the message body never reaches the queue.
    comments: {
        select: { kind: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 1,
    },
    requester: {
        select: {
            id: true,
            name: true,
            email: true,
            employee: {
                select: { firstName: true, lastName: true, nickname: true },
            },
        },
    },
    assignedTo: {
        select: {
            id: true,
            name: true,
            email: true,
            employee: {
                select: { firstName: true, lastName: true, nickname: true },
            },
        },
    },
    triagedBy: {
        select: {
            id: true,
            name: true,
            email: true,
            employee: {
                select: { firstName: true, lastName: true, nickname: true },
            },
        },
    },
    category: {
        select: { id: true, key: true, name: true, isActive: true },
    },
} satisfies Prisma.ITTicketSelect;

export type ITOperatorTicketRecord = Prisma.ITTicketGetPayload<{
    select: typeof IT_OPERATOR_TICKET_SELECT;
}>;

export interface ITTicketCategoryReferenceRecord {
    readonly id: number;
    readonly key: string;
    readonly name: string;
}

const REQUESTER_TICKET_SELECT = {
    id: true,
    type: true,
    title: true,
    description: true,
    status: true,
    createdAt: true,
    updatedAt: true,
    resolvedAt: true,
} satisfies Prisma.ITTicketSelect;

const INITIAL_ATTACHMENT_SELECT = {
    id: true,
    originalName: true,
    contentType: true,
    sizeBytes: true,
    width: true,
    height: true,
    position: true,
} satisfies Prisma.ITTicketAttachmentSelect;

const REQUESTER_TICKET_DETAIL_SELECT = {
    ...REQUESTER_TICKET_SELECT,
    attachments: {
        where: { commentId: null },
        select: INITIAL_ATTACHMENT_SELECT,
        orderBy: { position: "asc" },
    },
} satisfies Prisma.ITTicketSelect;

const OPERATOR_TICKET_DETAIL_SELECT = {
    ...IT_OPERATOR_TICKET_SELECT,
    attachments: {
        where: { commentId: null },
        select: INITIAL_ATTACHMENT_SELECT,
        orderBy: { position: "asc" },
    },
} satisfies Prisma.ITTicketSelect;

export type ITRequesterTicketDetailRecord = Prisma.ITTicketGetPayload<{
    select: typeof REQUESTER_TICKET_DETAIL_SELECT;
}>;

export type ITOperatorTicketDetailRecord = Prisma.ITTicketGetPayload<{
    select: typeof OPERATOR_TICKET_DETAIL_SELECT;
}>;

export async function countRequesterITTickets(
    tx: ITTicketReadPersistenceContext,
    requesterUserId: number,
): Promise<number> {
    return tx.iTTicket.count({ where: { requesterUserId } });
}

export async function findRequesterITTickets(
    tx: ITTicketReadPersistenceContext,
    requesterUserId: number,
    pagination: { readonly skip: number; readonly take: number },
): Promise<ITRequesterTicketRecord[]> {
    return tx.iTTicket.findMany({
        where: { requesterUserId },
        select: REQUESTER_TICKET_SELECT,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: pagination.skip,
        take: pagination.take,
    });
}

export async function findRequesterITTicketById(
    tx: ITTicketReadPersistenceContext,
    ticketId: number,
    requesterUserId: number,
): Promise<ITRequesterTicketRecord | null> {
    return tx.iTTicket.findFirst({
        where: { id: ticketId, requesterUserId },
        select: REQUESTER_TICKET_SELECT,
    });
}

export async function findRequesterITTicketDetailById(
    tx: ITTicketReadPersistenceContext,
    ticketId: number,
    requesterUserId: number,
): Promise<ITRequesterTicketDetailRecord | null> {
    return tx.iTTicket.findFirst({
        where: { id: ticketId, requesterUserId },
        select: REQUESTER_TICKET_DETAIL_SELECT,
    });
}

export type ITOperatorQueueOrder = "WORK" | "HISTORY";

const OPERATOR_QUEUE_ORDER_BY = {
    WORK: [{ priority: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    HISTORY: [{ updatedAt: "desc" }, { id: "desc" }],
} satisfies Record<ITOperatorQueueOrder, Prisma.ITTicketOrderByWithRelationInput[]>;

/** Operator rows are queried only after the application checks read ALL. */
export async function findOperatorITTickets(
    tx: ITTicketReadPersistenceContext,
    where: Prisma.ITTicketWhereInput,
    order: ITOperatorQueueOrder,
    take: number,
): Promise<ITOperatorTicketRecord[]> {
    return tx.iTTicket.findMany({
        where,
        select: IT_OPERATOR_TICKET_SELECT,
        orderBy: OPERATOR_QUEUE_ORDER_BY[order],
        take,
    });
}

/**
 * `needsITTicketAssignee` in SQL. A Ticket that is no longer active work keeps
 * its stored assignee, so there only an empty one counts as unassigned. The empty
 * assignee has its own condition because `NOT IN` is never true for NULL.
 */
export function createITTicketUnassignedWhere(
    eligibleOperatorUserIds: ReadonlySet<number>,
): Prisma.ITTicketWhereInput {
    return {
        OR: [
            { assignedToUserId: null },
            {
                status: { in: [...IT_TICKET_ACTIVE_WORK_STATUSES] },
                assignedToUserId: { notIn: [...eligibleOperatorUserIds] },
            },
        ],
    };
}

/** The exact rest of `createITTicketUnassignedWhere`, so no Ticket is in both. */
export function createITTicketAssignedWhere(
    eligibleOperatorUserIds: ReadonlySet<number>,
): Prisma.ITTicketWhereInput {
    return {
        assignedToUserId: { not: null },
        NOT: createITTicketUnassignedWhere(eligibleOperatorUserIds),
    };
}

/** Counts every queue view without other filters. Call only after read ALL is established. */
export async function countOperatorITTicketQueueViews(
    tx: ITTicketReadPersistenceContext,
    operatorUserId: number,
    eligibleOperatorUserIds: ReadonlySet<number>,
): Promise<ITOperatorQueueViewCounts> {
    const statusGroups = await tx.iTTicket.groupBy({
        by: ["status"],
        where: { status: { in: [...IT_TICKET_ACTIVE_WORK_STATUSES, "RESOLVED"] } },
        _count: { _all: true },
    });
    const countByStatus = new Map(statusGroups.map((group) => [group.status, group._count._all]));
    const countStatus = (status: ITTicketStatus): number => countByStatus.get(status) ?? 0;
    const countActionable = (assignment: Prisma.ITTicketWhereInput): Promise<number> =>
        tx.iTTicket.count({
            where: { AND: [{ status: { in: [...IT_TICKET_ACTIONABLE_STATUSES] } }, assignment] },
        });

    return {
        unclaimed: await countActionable(createITTicketUnassignedWhere(eligibleOperatorUserIds)),
        mine: await countActionable({ assignedToUserId: operatorUserId }),
        waitingRequester: countStatus("WAITING_REQUESTER"),
        awaitingClosure: countStatus("RESOLVED"),
        active: IT_TICKET_ACTIVE_WORK_STATUSES.reduce((total, status) => total + countStatus(status), 0),
    };
}

/** Reads only the immutable/mutable sort keys of a queue cursor anchor. */
export async function findOperatorITTicketQueueAnchor(
    tx: ITTicketReadPersistenceContext,
    ticketId: number,
): Promise<{
    readonly priority: ITTicketPriority;
    readonly createdAt: Date;
    readonly updatedAt: Date;
} | null> {
    return tx.iTTicket.findUnique({
        where: { id: ticketId },
        select: { priority: true, createdAt: true, updatedAt: true },
    });
}

/** Finds one operator detail row after the application checks read ALL. */
export async function findOperatorITTicketById(
    tx: ITTicketReadPersistenceContext,
    ticketId: number,
): Promise<ITOperatorTicketRecord | null> {
    return tx.iTTicket.findFirst({
        where: { id: ticketId },
        select: IT_OPERATOR_TICKET_SELECT,
    });
}

export async function findOperatorITTicketDetailById(
    tx: ITTicketReadPersistenceContext,
    ticketId: number,
): Promise<ITOperatorTicketDetailRecord | null> {
    return tx.iTTicket.findFirst({
        where: { id: ticketId },
        select: OPERATOR_TICKET_DETAIL_SELECT,
    });
}

export async function findActiveITTicketCategories(
    tx: ITTicketReadPersistenceContext,
): Promise<ITTicketCategoryReferenceRecord[]> {
    return tx.iTTicketCategory.findMany({
        where: { isActive: true },
        select: { id: true, key: true, name: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
    });
}
