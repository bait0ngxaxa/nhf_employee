import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { ITTicketPriority, ITTicketStatus, ITTicketType } from "@prisma/client";
import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { getEmployeeDisplayName } from "@/modules/employee";
import {
    ITCapabilityDeniedError,
    resolveITCapabilityInTransaction,
    type ITAuthorizationContext,
} from "./authorization";
import {
    ITTicketInputValidationError,
    ITTicketNotFoundError,
    ITTicketQueueCursorStaleError,
} from "./ticket-errors";
import { assertITActorCurrentWorkforce } from "./workforce";
import { findITOperatorAudience } from "./operator-audience";
import {
    toITOperatorTicket,
    toITOperatorTicketDetail,
    toITRequesterTicket,
    toITRequesterTicketDetail,
} from "./ticket-dto";
import {
    countOperatorITTicketQueueViews,
    countRequesterITTickets,
    createITTicketAssignedWhere,
    createITTicketUnassignedWhere,
    findActiveITTicketCategories,
    findOperatorITTicketDetailById,
    findOperatorITTicketQueueAnchor,
    findOperatorITTickets,
    findRequesterITTicketDetailById,
    findRequesterITTickets,
    type ITOperatorQueueOrder,
} from "../infrastructure/persistence/ticket-query-repository";
import {
    IT_TICKET_LIST_DEFAULT_LIMIT,
    IT_TICKET_LIST_DEFAULT_PAGE,
    IT_TICKET_LIST_MAX_LIMIT,
    IT_OPERATOR_QUEUE_ASSIGNEE_ME,
    IT_OPERATOR_QUEUE_DEFAULT_LIMIT,
    IT_OPERATOR_QUEUE_MAX_LIMIT,
    IT_OPERATOR_QUEUE_STATUS_GROUPS,
    IT_TICKET_DATABASE_INT_MAX,
    isValidITTicketId,
    normalizeITOperatorQueueSearch,
    splitITOperatorQueueSearchTerms,
    usesITOperatorQueueHistoryOrder,
    type ITAssignableOperator,
    type ITOperatorReferenceData,
    type ITOperatorTicket,
    type ITOperatorTicketDetail,
    type ITOperatorTicketList,
    type ITRequesterTicketDetail,
    type ITRequesterTicketList,
} from "../contracts";

export {
    IT_TICKET_LIST_DEFAULT_LIMIT,
    IT_TICKET_LIST_DEFAULT_PAGE,
    IT_TICKET_LIST_MAX_LIMIT,
} from "../contracts";

export { IT_OPERATOR_QUEUE_DEFAULT_LIMIT, IT_OPERATOR_QUEUE_MAX_LIMIT } from "../contracts";

export const listITRequesterTicketsInputSchema = z.object({
    page: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER)
        .default(IT_TICKET_LIST_DEFAULT_PAGE),
    limit: z.coerce.number().int().positive().max(IT_TICKET_LIST_MAX_LIMIT)
        .default(IT_TICKET_LIST_DEFAULT_LIMIT),
}).strict();

const ticketIdSchema = z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX);

const positiveSafeInteger = z.number().int().positive().max(IT_TICKET_DATABASE_INT_MAX);
const positiveQueryInteger = z.union([
    positiveSafeInteger,
    z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(positiveSafeInteger),
]);

const operatorQueueStatusSchema = z.union([
    z.literal("ACTIVE"),
    z.literal("ACTIONABLE"),
    z.literal("HISTORY"),
    z.literal("ALL"),
    z.nativeEnum(ITTicketStatus),
]);

const operatorQueueSearchSchema = z.string().transform((value, context) => {
    const search = normalizeITOperatorQueueSearch(value);
    if (search === null) {
        context.addIssue({ code: "custom", message: "The queue search is empty or too long" });
        return z.NEVER;
    }
    return search;
});

const operatorQueueInputSchema = z.object({
    status: operatorQueueStatusSchema.default("ACTIVE"),
    type: z.nativeEnum(ITTicketType).optional(),
    priority: z.nativeEnum(ITTicketPriority).optional(),
    triageState: z.enum(["TRIAGED", "UNTRIAGED"]).optional(),
    categoryId: z.union([
        z.literal("uncategorized"),
        positiveQueryInteger,
    ]).optional(),
    assignmentState: z.enum(["ASSIGNED", "UNASSIGNED"]).optional(),
    assigneeUserId: z.union([
        z.literal(IT_OPERATOR_QUEUE_ASSIGNEE_ME),
        positiveQueryInteger,
    ]).optional(),
    search: operatorQueueSearchSchema.optional(),
    limit: positiveQueryInteger
        .pipe(z.number().max(IT_OPERATOR_QUEUE_MAX_LIMIT))
        .default(IT_OPERATOR_QUEUE_DEFAULT_LIMIT),
    cursor: z.string().min(1).max(256).optional(),
}).strict().superRefine((input, context) => {
    if (input.assignmentState === "UNASSIGNED" && input.assigneeUserId !== undefined) {
        context.addIssue({
            code: "custom",
            path: ["assigneeUserId"],
            message: "An unassigned queue cannot target a specific assignee",
        });
    }
});

type ParsedITOperatorQueueInput = z.output<typeof operatorQueueInputSchema>;

/** Queue input after `assigneeUserId: "me"` was resolved to the authenticated actor. */
type ITOperatorQueueQuery = Omit<ParsedITOperatorQueueInput, "assigneeUserId"> & {
    readonly assigneeUserId?: number;
};

function resolveITOperatorQueueAssignee(
    input: ParsedITOperatorQueueInput,
    actorUserId: number,
): ITOperatorQueueQuery {
    const { assigneeUserId, ...query } = input;
    if (assigneeUserId === undefined) return query;
    return {
        ...query,
        assigneeUserId: assigneeUserId === IT_OPERATOR_QUEUE_ASSIGNEE_ME ? actorUserId : assigneeUserId,
    };
}

/** Accepts only the exact text that `encodeITOperatorQueueCursor` wrote. */
const cursorDateSchema = z.string().datetime({ offset: true })
    .refine((value) => new Date(value).toISOString() === value)
    .transform((value) => new Date(value));
const cursorFiltersKeySchema = z.string().regex(/^[a-f0-9]{64}$/);

const workQueueCursorSchema = z.object({
    priority: z.nativeEnum(ITTicketPriority),
    createdAt: cursorDateSchema,
    id: positiveSafeInteger,
    filtersKey: cursorFiltersKeySchema,
}).strict().transform((cursor) => ({ ...cursor, order: "WORK" as const }));

const historyQueueCursorSchema = z.object({
    updatedAt: cursorDateSchema,
    id: positiveSafeInteger,
    filtersKey: cursorFiltersKeySchema,
}).strict().transform((cursor) => ({ ...cursor, order: "HISTORY" as const }));

type ParsedITOperatorQueueCursor =
    | z.output<typeof workQueueCursorSchema>
    | z.output<typeof historyQueueCursorSchema>;

function getITOperatorQueueOrder(input: ITOperatorQueueQuery): ITOperatorQueueOrder {
    return usesITOperatorQueueHistoryOrder(input.status) ? "HISTORY" : "WORK";
}

const IT_TICKET_PRIORITY_ORDER = ["P0", "P1", "P2", "P3"] as const satisfies
    readonly ITTicketPriority[];

function getQueueCursorFilters(
    input: ITOperatorQueueQuery,
) {
    return {
        status: input.status,
        type: input.type ?? null,
        priority: input.priority ?? null,
        triageState: input.triageState ?? null,
        categoryId: input.categoryId ?? null,
        assignmentState: input.assignmentState ?? null,
        assigneeUserId: input.assigneeUserId ?? null,
        search: input.search ?? null,
        limit: input.limit,
    };
}

function getQueueCursorFiltersKey(
    input: ITOperatorQueueQuery,
): string {
    return createHash("sha256")
        .update(JSON.stringify(getQueueCursorFilters(input)))
        .digest("hex");
}

function decodeITOperatorQueueCursor(
    value: string,
    input: ITOperatorQueueQuery,
): ParsedITOperatorQueueCursor | null {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;

    try {
        const json = Buffer.from(value, "base64url").toString("utf8");
        if (Buffer.from(json, "utf8").toString("base64url") !== value) return null;
        const parsedPayload: unknown = JSON.parse(json);
        // Each order has its own shape, so a cursor of the other order does not parse.
        const schema = getITOperatorQueueOrder(input) === "HISTORY"
            ? historyQueueCursorSchema
            : workQueueCursorSchema;
        const parsed = schema.safeParse(parsedPayload);
        return parsed.success && parsed.data.filtersKey === getQueueCursorFiltersKey(input)
            ? parsed.data
            : null;
    } catch {
        return null;
    }
}

function encodeITOperatorQueueCursor(
    ticket: Pick<ITOperatorTicket, "id" | "priority" | "createdAt" | "updatedAt">,
    input: ITOperatorQueueQuery,
): string {
    const sortKeys = getITOperatorQueueOrder(input) === "HISTORY"
        ? { updatedAt: ticket.updatedAt }
        : { priority: ticket.priority, createdAt: ticket.createdAt };
    return Buffer.from(JSON.stringify({
        ...sortKeys,
        id: ticket.id,
        filtersKey: getQueueCursorFiltersKey(input),
    }), "utf8").toString("base64url");
}

function assertOperatorReadScope(scopes: readonly string[]): void {
    if (!scopes.includes("ALL")) {
        throw new ITCapabilityDeniedError("it.ticket.read", "NO_APPLICABLE_GRANT");
    }
}

/** Every term must match the title or a requester name; `#123` or `123` also matches that Ticket ID. */
function createOperatorTicketSearchWhere(search: string): Prisma.ITTicketWhereInput {
    const text: Prisma.ITTicketWhereInput = {
        AND: splitITOperatorQueueSearchTerms(search).map((term) => ({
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
        })),
    };
    const ticketId = /^#?[1-9]\d*$/.test(search) ? Number(search.replace("#", "")) : null;
    return ticketId !== null && isValidITTicketId(ticketId)
        ? { OR: [{ id: ticketId }, text] }
        : text;
}

/** The rows after the cursor in the order of the cursor. */
function createCursorBoundary(cursor: ParsedITOperatorQueueCursor): Prisma.ITTicketWhereInput {
    if (cursor.order === "HISTORY") {
        return {
            OR: [
                { updatedAt: { lt: cursor.updatedAt } },
                { updatedAt: cursor.updatedAt, id: { lt: cursor.id } },
            ],
        };
    }
    const cursorPriorityIndex = IT_TICKET_PRIORITY_ORDER.indexOf(cursor.priority);
    const lowerPriorities = IT_TICKET_PRIORITY_ORDER.slice(cursorPriorityIndex + 1);
    return {
        OR: [
            ...(lowerPriorities.length === 0
                ? []
                : [{ priority: { in: [...lowerPriorities] } }]),
            { priority: cursor.priority, createdAt: { gt: cursor.createdAt } },
            { priority: cursor.priority, createdAt: cursor.createdAt, id: { gt: cursor.id } },
        ],
    };
}

function createOperatorTicketWhere(
    input: ITOperatorQueueQuery,
    cursor: ParsedITOperatorQueueCursor | null,
    eligibleOperatorUserIds: ReadonlySet<number>,
): Prisma.ITTicketWhereInput {
    const where: Prisma.ITTicketWhereInput = {};
    // Conditions that bring their own OR are joined by AND, never merged into `where`.
    const conditions: Prisma.ITTicketWhereInput[] = [];
    if (input.status === "ACTIVE" || input.status === "ACTIONABLE" || input.status === "HISTORY") {
        where.status = { in: [...IT_OPERATOR_QUEUE_STATUS_GROUPS[input.status]] };
    } else if (input.status !== "ALL") {
        where.status = input.status;
    }
    if (input.type !== undefined) where.type = input.type;
    if (input.priority !== undefined) where.priority = input.priority;
    if (input.triageState === "UNTRIAGED") where.triagedAt = null;
    if (input.triageState === "TRIAGED") where.triagedAt = { not: null };
    if (input.categoryId !== undefined) {
        where.categoryId = input.categoryId === "uncategorized" ? null : input.categoryId;
    }
    if (input.assigneeUserId !== undefined) {
        where.assignedToUserId = input.assigneeUserId;
    } else if (input.assignmentState === "UNASSIGNED") {
        conditions.push(createITTicketUnassignedWhere(eligibleOperatorUserIds));
    } else if (input.assignmentState === "ASSIGNED") {
        conditions.push(createITTicketAssignedWhere(eligibleOperatorUserIds));
    }
    if (input.search !== undefined) conditions.push(createOperatorTicketSearchWhere(input.search));
    if (conditions.length > 0) where.AND = conditions;
    return cursor === null ? where : { AND: [where, createCursorBoundary(cursor)] };
}

function assertRequesterReadScope(scopes: readonly string[], capability: string): void {
    // ALL includes requester access, but this surface always queries only OWN rows.
    if (!scopes.includes("OWN") && !scopes.includes("ALL")) {
        throw new ITCapabilityDeniedError(capability, "NO_APPLICABLE_GRANT");
    }
}

/** Lists only the current requester's Tickets, with ownership applied in SQL. */
export async function listITRequesterTickets(
    context: ITAuthorizationContext,
    input: unknown,
): Promise<ITRequesterTicketList> {
    const parsed = listITRequesterTicketsInputSchema.safeParse(input);
    if (!parsed.success) throw new ITTicketInputValidationError();

    return prisma.$transaction(async (tx) => {
        await assertITActorCurrentWorkforce(tx, context);
        const authorization = await resolveITCapabilityInTransaction(
            context,
            "it.ticket.read",
            tx,
        );
        assertRequesterReadScope(authorization.scopes, "it.ticket.read");

        const { page, limit } = parsed.data;
        const requesterUserId = context.authorizationActor.userId;
        const total = await countRequesterITTickets(tx, requesterUserId);
        const totalPages = Math.ceil(total / limit);
        const records = page > totalPages
            ? []
            : await findRequesterITTickets(tx, requesterUserId, {
                skip: (page - 1) * limit,
                take: limit,
            });

        return {
            tickets: records.map(toITRequesterTicket),
            pagination: { page, limit, total, totalPages },
        };
    });
}

/** Finds a Ticket only when its id and immutable requester both match. */
export async function getITRequesterTicket(
    context: ITAuthorizationContext,
    ticketId: unknown,
): Promise<ITRequesterTicketDetail> {
    const parsedId = ticketIdSchema.safeParse(ticketId);
    if (!parsedId.success) throw new ITTicketInputValidationError();

    return prisma.$transaction(async (tx) => {
        await assertITActorCurrentWorkforce(tx, context);
        const authorization = await resolveITCapabilityInTransaction(
            context,
            "it.ticket.read",
            tx,
        );
        assertRequesterReadScope(authorization.scopes, "it.ticket.read");

        const ticket = await findRequesterITTicketDetailById(
            tx,
            parsedId.data,
            context.authorizationActor.userId,
        );
        if (ticket === null) throw new ITTicketNotFoundError();
        return toITRequesterTicketDetail(ticket);
    });
}

async function findEligibleITOperatorUserIds(
    tx: Prisma.TransactionClient,
): Promise<ReadonlySet<number>> {
    return new Set((await findITOperatorAudience(tx)).map(({ userId }) => userId));
}

/**
 * Priority and the update time are mutable sort keys. A cursor is only continued
 * while its anchor Ticket still has the sort keys it was issued with; otherwise
 * the keyset boundary no longer describes the client's loaded rows.
 */
async function assertITOperatorQueueCursorAnchorIsCurrent(
    tx: Parameters<typeof findOperatorITTicketQueueAnchor>[0],
    cursor: ParsedITOperatorQueueCursor,
): Promise<void> {
    const anchor = await findOperatorITTicketQueueAnchor(tx, cursor.id);
    const isCurrent = anchor !== null && (cursor.order === "HISTORY"
        ? anchor.updatedAt.getTime() === cursor.updatedAt.getTime()
        : anchor.priority === cursor.priority
            && anchor.createdAt.getTime() === cursor.createdAt.getTime());
    if (!isCurrent) throw new ITTicketQueueCursorStaleError();
}

/**
 * Lists a bounded organization-wide queue with keyset pagination: by
 * priority/createdAt/id, or by updatedAt/id for finished Tickets. Each page is consistent; across pages a moved anchor is rejected
 * as stale, but other concurrent changes can still move unseen rows across the
 * boundary until the client reloads from the first page.
 */
export async function listITOperatorTickets(
    context: ITAuthorizationContext,
    input: unknown,
): Promise<ITOperatorTicketList> {
    const parsed = operatorQueueInputSchema.safeParse(input);
    if (!parsed.success) throw new ITTicketInputValidationError();
    const actorUserId = context.authorizationActor.userId;
    const query = resolveITOperatorQueueAssignee(parsed.data, actorUserId);
    const cursor = query.cursor === undefined
        ? null
        : decodeITOperatorQueueCursor(query.cursor, query);
    if (query.cursor !== undefined && cursor === null) {
        throw new ITTicketInputValidationError();
    }

    return prisma.$transaction(async (tx) => {
        await assertITActorCurrentWorkforce(tx, context);
        const authorization = await resolveITCapabilityInTransaction(
            context,
            "it.ticket.read",
            tx,
        );
        assertOperatorReadScope(authorization.scopes);
        if (cursor !== null) {
            await assertITOperatorQueueCursorAnchorIsCurrent(tx, cursor);
        }

        const eligibleOperatorUserIds = await findEligibleITOperatorUserIds(tx);
        const records = await findOperatorITTickets(
            tx,
            createOperatorTicketWhere(query, cursor, eligibleOperatorUserIds),
            getITOperatorQueueOrder(query),
            query.limit + 1,
        );
        const hasMore = records.length > query.limit;
        const pageRecords = records.slice(0, query.limit);
        const tickets = pageRecords.map((record) =>
            toITOperatorTicket(record, eligibleOperatorUserIds));
        const lastTicket = tickets.at(-1);
        const viewCounts = await countOperatorITTicketQueueViews(
            tx,
            actorUserId,
            eligibleOperatorUserIds,
        );

        return {
            tickets,
            nextCursor: hasMore && lastTicket
                ? encodeITOperatorQueueCursor(lastTicket, query)
                : null,
            limit: query.limit,
            viewCounts,
        };
    });
}

/** Reads any one Ticket only after current workforce and read ALL are established. */
export async function getITOperatorTicket(
    context: ITAuthorizationContext,
    ticketId: unknown,
): Promise<ITOperatorTicketDetail> {
    const parsedId = ticketIdSchema.safeParse(ticketId);
    if (!parsedId.success) throw new ITTicketInputValidationError();

    return prisma.$transaction(async (tx) => {
        await assertITActorCurrentWorkforce(tx, context);
        const authorization = await resolveITCapabilityInTransaction(
            context,
            "it.ticket.read",
            tx,
        );
        assertOperatorReadScope(authorization.scopes);

        const ticket = await findOperatorITTicketDetailById(tx, parsedId.data);
        if (ticket === null) throw new ITTicketNotFoundError();
        return toITOperatorTicketDetail(ticket, await findEligibleITOperatorUserIds(tx));
    });
}

/** Provides only active category choices and explicitly eligible operator labels. */
export async function getITOperatorReferenceData(
    context: ITAuthorizationContext,
): Promise<ITOperatorReferenceData> {
    return prisma.$transaction(async (tx) => {
        await assertITActorCurrentWorkforce(tx, context);
        const authorization = await resolveITCapabilityInTransaction(
            context,
            "it.ticket.read",
            tx,
        );
        assertOperatorReadScope(authorization.scopes);

        const [categories, eligibleOperators] = await Promise.all([
            findActiveITTicketCategories(tx),
            findITOperatorAudience(tx),
        ]);

        const assignableOperators: ITAssignableOperator[] = eligibleOperators
            .map((employee) => ({
                userId: employee.userId,
                employeeId: employee.employeeId,
                displayName: getEmployeeDisplayName(employee),
            }))
            .sort((left, right) => left.displayName.localeCompare(right.displayName, "th")
                || left.userId - right.userId);

        return {
            categories,
            assignableOperators,
        };
    });
}
