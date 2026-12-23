import { PrismaClient, Role } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/lib/db/prisma";
import {
    assignITTicket,
    buildITAuthorizationContext,
    createITTicket,
    getITOperatorTicket,
    getITRequesterTicket,
    getITOperatorTicketActivity,
    getITRequesterTicketActivity,
    getITOperatorTicketConversation,
    getITRequesterTicketConversation,
    ITCapabilityDeniedError,
    ITTicketCommentKind,
    ITTicketIdempotencyConflictError,
    ITTicketInputValidationError,
    ITTicketInvalidTransitionError,
    listITOperatorTickets,
    ITTicketNotCommentableError,
    ITTicketNotFoundError,
    ITTicketStatus,
    postITOperatorTicketComment,
    postITRequesterTicketComment,
    setITTicketCategory,
    transitionITTicketStatus,
    IT_TICKET_COMMENT_MAX_LENGTH,
} from "@/modules/it";
import type { ITAuthorizationContext } from "@/modules/it";
import {
    findOperatorITTickets,
    IT_OPERATOR_TICKET_SELECT,
} from "../../infrastructure/persistence/ticket-query-repository";
import { moveITTicketStatus } from "./move-ticket-status";

const TEST_PREFIX = "it5a-ticket-conversation";
let fixtureSequence = 0;

interface WorkforceUser {
    readonly userId: number;
    readonly employeeId: number;
    readonly context: ITAuthorizationContext;
}

interface Fixture {
    readonly departmentId: number;
    readonly requester: WorkforceUser;
    readonly operator: WorkforceUser;
}

function assertDedicatedDatabase(): void {
    const rawUrl = process.env.DATABASE_URL;
    if (!rawUrl) throw new Error("ไม่พบ DATABASE_URL สำหรับ integration test");
    const url = new URL(rawUrl);
    const databaseName = decodeURIComponent(url.pathname.slice(1));
    if (url.protocol !== "mysql:" || !/(?:_integration|_test)$/.test(databaseName)) {
        throw new Error("ปฏิเสธการรัน: DATABASE_URL ไม่ใช่ฐาน integration test");
    }
}

function nextFixtureKey(label: string): string {
    fixtureSequence += 1;
    return `${TEST_PREFIX}-${label}-${fixtureSequence}`;
}

async function cleanFixtures(): Promise<void> {
    await prisma.auditLog.deleteMany({
        where: { user: { email: { startsWith: `${TEST_PREFIX}-` } } },
    });
    await prisma.iTTicketCommentIdempotency.deleteMany({
        where: { author: { email: { startsWith: `${TEST_PREFIX}-` } } },
    });
    await prisma.iTTicketCreateIdempotency.deleteMany({
        where: { requester: { email: { startsWith: `${TEST_PREFIX}-` } } },
    });
    await prisma.iTTicketComment.deleteMany({
        where: { ticket: { requester: { email: { startsWith: `${TEST_PREFIX}-` } } } },
    });
    await prisma.iTTicketEvent.deleteMany({
        where: { ticket: { requester: { email: { startsWith: `${TEST_PREFIX}-` } } } },
    });
    await prisma.iTTicket.deleteMany({
        where: { requester: { email: { startsWith: `${TEST_PREFIX}-` } } },
    });
    await prisma.iTTicketCategory.deleteMany({
        where: { key: { startsWith: `${TEST_PREFIX}-` } },
    });
    await prisma.userCapabilityGrant.deleteMany({
        where: { user: { email: { startsWith: `${TEST_PREFIX}-` } } },
    });
    await prisma.user.deleteMany({ where: { email: { startsWith: `${TEST_PREFIX}-` } } });
    await prisma.employee.deleteMany({ where: { email: { startsWith: `${TEST_PREFIX}-` } } });
    await prisma.department.deleteMany({ where: { code: { startsWith: `${TEST_PREFIX}-` } } });
}

async function createDepartment(label: string): Promise<number> {
    const key = nextFixtureKey(label);
    return (await prisma.department.create({
        data: { name: `${TEST_PREFIX} ${label} ${fixtureSequence}`, code: key },
        select: { id: true },
    })).id;
}

async function createWorkforceUser(
    label: string,
    departmentId: number,
    role: Role = Role.USER,
): Promise<WorkforceUser> {
    const key = nextFixtureKey(label);
    const employee = await prisma.employee.create({
        data: {
            firstName: "พนักงาน",
            lastName: label,
            email: `${key}-employee@integration.test`,
            position: "ผู้ทดสอบ",
            departmentId,
        },
        select: { id: true },
    });
    const user = await prisma.user.create({
        data: {
            email: `${key}@integration.test`,
            name: `บัญชี ${label}`,
            password: "integration-test-only",
            role,
            employeeId: employee.id,
        },
        select: { id: true, role: true },
    });
    return {
        userId: user.id,
        employeeId: employee.id,
        context: buildITAuthorizationContext({ id: user.id, role: user.role }, employee.id),
    };
}

async function grant(userId: number, capabilityKey: string, scope = "ALL"): Promise<void> {
    await prisma.userCapabilityGrant.create({
        data: { userId, capabilityKey, scope },
    });
}

async function createFixture(label: string, manage = false): Promise<Fixture> {
    const departmentId = await createDepartment(label);
    const requester = await createWorkforceUser(`${label}-requester`, departmentId);
    const operator = await createWorkforceUser(`${label}-operator`, departmentId);
    await grant(operator.userId, "it.ticket.read");
    await grant(operator.userId, "it.ticket.comment");
    if (manage) await grant(operator.userId, "it.ticket.manage");
    return { departmentId, requester, operator };
}

async function createTicket(requester: WorkforceUser, label: string) {
    return createITTicket(requester.context, {
        type: "INCIDENT",
        title: `Ticket ${label}`,
        description: `รายละเอียด ${label}`,
    }, { idempotencyKey: nextFixtureKey(`${label}-create`) });
}

/** A Ticket whose operator has asked the requester a question. */
async function createWaitingTicket(fixture: Fixture, label: string, assign = false) {
    const { ticket } = await createTicket(fixture.requester, label);
    const started = await transitionITTicketStatus(fixture.operator.context, {
        ticketId: ticket.id, targetStatus: ITTicketStatus.IN_PROGRESS, expectedVersion: ticket.version,
    });
    const ready = assign
        ? await assignITTicket(fixture.operator.context, {
            ticketId: ticket.id,
            assigneeUserId: fixture.operator.userId,
            expectedVersion: started.ticket.version,
        })
        : started;
    await moveITTicketStatus(fixture.operator.context, {
        ticketId: ticket.id,
        targetStatus: ITTicketStatus.WAITING_REQUESTER,
        expectedVersion: ready.ticket.version,
    });
    return prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.id } });
}

/** A Ticket that its operator has marked as resolved. */
async function createResolvedTicket(fixture: Fixture, label: string, assign = false) {
    const { ticket } = await createTicket(fixture.requester, label);
    let { version } = ticket;
    if (assign) {
        ({ ticket: { version } } = await assignITTicket(fixture.operator.context, {
            ticketId: ticket.id, assigneeUserId: fixture.operator.userId, expectedVersion: version,
        }));
    }
    for (const targetStatus of [ITTicketStatus.IN_PROGRESS, ITTicketStatus.RESOLVED]) {
        ({ ticket: { version } } = await transitionITTicketStatus(fixture.operator.context, {
            ticketId: ticket.id, targetStatus, expectedVersion: version,
        }));
    }
    return prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.id } });
}

function countReopenEvents(ticketId: number): Promise<number> {
    return prisma.iTTicketEvent.count({
        where: { ticketId, fromStatus: "RESOLVED", toStatus: "IN_PROGRESS" },
    });
}

function countResumeEvents(ticketId: number): Promise<number> {
    return prisma.iTTicketEvent.count({
        where: { ticketId, fromStatus: "WAITING_REQUESTER", toStatus: "IN_PROGRESS" },
    });
}

function countRequesterComments(ticketId: number): Promise<number> {
    return prisma.iTTicketComment.count({ where: { ticketId, kind: "REQUESTER" } });
}

async function eventsFor(ticketId: number) {
    return prisma.iTTicketEvent.findMany({
        where: { ticketId },
        orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    });
}

describe.sequential("IT5A Ticket conversation with real MySQL", () => {
    beforeAll(async () => {
        assertDedicatedDatabase();
        await prisma.$connect();
    });

    beforeEach(async () => cleanFixtures());

    afterAll(async () => {
        await cleanFixtures();
        await prisma.$disconnect();
    });

    it("stores requester/operator messages once, keeps shared event history, and sets first response only on operator reply", async () => {
        const fixture = await createFixture("shared-history");
        const created = await createTicket(fixture.requester, "shared-history");
        const firstBody = `ช่วยตรวจสอบข้อความ ${created.ticket.id} ค่ะ`;
        const noOutboxBefore = await prisma.notificationOutbox.count({
            where: { type: "TICKET_COMMENT_IN_APP" },
        });
        const noNotificationBefore = await prisma.notification.count({
            where: { type: "NEW_COMMENT", referenceId: String(created.ticket.id) },
        });

        const requesterComment = await postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: created.ticket.id, body: `  ${firstBody}  ` },
            { idempotencyKey: nextFixtureKey("requester-comment") },
        );
        expect(requesterComment.comment).toMatchObject({
            authorSide: ITTicketCommentKind.REQUESTER,
            body: firstBody,
        });
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: created.ticket.id } }))
            .resolves.toMatchObject({ firstRespondedAt: null, status: "OPEN", version: 1 });

        const firstOperatorKey = nextFixtureKey("operator-comment");
        const firstOperatorComment = await postITOperatorTicketComment(
            fixture.operator.context,
            { ticketId: created.ticket.id, body: "  กำลังตรวจสอบให้ค่ะ  " },
            { idempotencyKey: firstOperatorKey },
        );
        const firstRespondedAt = (await prisma.iTTicket.findUniqueOrThrow({
            where: { id: created.ticket.id },
        })).firstRespondedAt;
        expect(firstRespondedAt).toEqual(new Date(firstOperatorComment.comment.createdAt));

        const secondOperatorComment = await postITOperatorTicketComment(
            fixture.operator.context,
            { ticketId: created.ticket.id, body: "พบสาเหตุแล้วค่ะ" },
            { idempotencyKey: nextFixtureKey("second-operator-comment") },
        );
        const replay = await postITOperatorTicketComment(
            fixture.operator.context,
            { ticketId: created.ticket.id, body: "กำลังตรวจสอบให้ค่ะ" },
            { idempotencyKey: firstOperatorKey },
        );
        expect(replay.replayed).toBe(true);
        expect(replay.comment.id).toBe(firstOperatorComment.comment.id);
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: created.ticket.id } }))
            .resolves.toMatchObject({ firstRespondedAt });
        expect(await prisma.iTTicketComment.count({ where: { ticketId: created.ticket.id } })).toBe(3);
        expect(await prisma.iTTicketCommentIdempotency.count({
            where: { comment: { ticketId: created.ticket.id } },
        })).toBe(3);
        expect((await eventsFor(created.ticket.id)).map((event) => event.kind)).toEqual(["CREATED"]);

        const conversation = await getITRequesterTicketConversation(fixture.requester.context, created.ticket.id);
        const activity = await getITRequesterTicketActivity(fixture.requester.context, created.ticket.id);
        expect(conversation.items.map((item) => item.body)).toHaveLength(3);
        expect(conversation.items.every((item) => "body" in item)).toBe(true);
        expect(activity.items.map((item) => item.type)).toEqual(["CREATED"]);
        expect(await prisma.notificationOutbox.count({
            where: { type: "TICKET_COMMENT_IN_APP" },
        })).toBe(noOutboxBefore);
        expect(await prisma.notification.count({
            where: { type: "NEW_COMMENT", referenceId: String(created.ticket.id) },
        })).toBe(noNotificationBefore);
        const commentAudits = await prisma.auditLog.findMany({
            where: {
                entityType: "ITTicket",
                entityId: created.ticket.id,
                action: "TICKET_COMMENT",
            },
            orderBy: { id: "asc" },
            select: { userId: true, details: true },
        });
        expect(commentAudits).toHaveLength(3);
        expect(commentAudits.map((audit) => audit.userId)).toEqual([
            fixture.requester.userId,
            fixture.operator.userId,
            fixture.operator.userId,
        ]);
        expect(commentAudits.map((audit) => JSON.parse(audit.details ?? "null"))).toEqual([
            {
                after: {
                    commentId: requesterComment.comment.id,
                    authorSide: "REQUESTER",
                    attachmentCount: 0,
                },
                metadata: { channel: "DASHBOARD" },
            },
            {
                after: {
                    commentId: firstOperatorComment.comment.id,
                    authorSide: "OPERATOR",
                    attachmentCount: 0,
                },
                metadata: { channel: "DASHBOARD" },
            },
            {
                after: {
                    commentId: secondOperatorComment.comment.id,
                    authorSide: "OPERATOR",
                    attachmentCount: 0,
                },
                metadata: { channel: "DASHBOARD" },
            },
        ]);
        for (const body of [firstBody, "กำลังตรวจสอบให้ค่ะ", "พบสาเหตุแล้วค่ะ"]) {
            expect(commentAudits.some((audit) => audit.details?.includes(body))).toBe(false);
        }
    });

    it("replays a same-key canonical request and conflicts on body, Ticket, or requester/operator semantics", async () => {
        const fixture = await createFixture("idempotency");
        const first = await createTicket(fixture.requester, "idempotency-a");
        const second = await createTicket(fixture.requester, "idempotency-b");
        const key = nextFixtureKey("comment-key");
        const body = "ข้อความเดิมค่ะ";
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: first.ticket.id, body },
            { idempotencyKey: " " },
        )).rejects.toBeInstanceOf(ITTicketInputValidationError);
        const created = await postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: first.ticket.id, body: ` ${body} ` },
            { idempotencyKey: key },
        );
        const replay = await postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: first.ticket.id, body },
            { idempotencyKey: key },
        );
        expect(replay).toMatchObject({ replayed: true, comment: { id: created.comment.id } });
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: first.ticket.id, body: "เนื้อหาใหม่" },
            { idempotencyKey: key },
        )).rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: second.ticket.id, body },
            { idempotencyKey: key },
        )).rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);

        await grant(fixture.requester.userId, "it.ticket.read");
        await grant(fixture.requester.userId, "it.ticket.comment");
        await expect(postITOperatorTicketComment(
            fixture.requester.context,
            { ticketId: first.ticket.id, body },
            { idempotencyKey: key },
        )).rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);

        expect(await prisma.iTTicketComment.count({ where: { ticketId: first.ticket.id } })).toBe(1);
        expect(await prisma.iTTicketComment.count({ where: { ticketId: second.ticket.id } })).toBe(0);
        expect(await prisma.auditLog.count({
            where: {
                entityType: "ITTicket",
                entityId: first.ticket.id,
                action: "TICKET_COMMENT",
            },
        })).toBe(1);
        expect((await getITRequesterTicketConversation(fixture.requester.context, first.ticket.id))
            .items).toHaveLength(1);
    });

    it("serializes concurrent same-key requester submissions to one durable Conversation comment", async () => {
        const fixture = await createFixture("same-key-race");
        const ticket = await createTicket(fixture.requester, "same-key-race");
        const key = nextFixtureKey("same-comment-key");
        const input = { ticketId: ticket.ticket.id, body: "ข้อความเดียวกันค่ะ" };

        const results = await Promise.all([
            postITRequesterTicketComment(fixture.requester.context, input, { idempotencyKey: key }),
            postITRequesterTicketComment(fixture.requester.context, input, { idempotencyKey: key }),
        ]);

        expect(new Set(results.map((result) => result.comment.id)).size).toBe(1);
        expect(results.filter((result) => result.replayed)).toHaveLength(1);
        expect(await prisma.iTTicketComment.count({ where: { ticketId: ticket.ticket.id } })).toBe(1);
        expect(await prisma.iTTicketCommentIdempotency.count({
            where: { comment: { ticketId: ticket.ticket.id } },
        })).toBe(1);
        const conversation = await getITRequesterTicketConversation(fixture.requester.context, ticket.ticket.id);
        expect(conversation.items).toHaveLength(1);
    });

    it("enforces requester ownership even with ALL authority and hides foreign/absent resource existence", async () => {
        const fixture = await createFixture("requester-boundary");
        const ownTicket = await createTicket(fixture.requester, "requester-own");
        const foreignRequester = await createWorkforceUser("foreign-requester", fixture.departmentId);
        const foreignTicket = await createTicket(foreignRequester, "requester-foreign");
        await grant(fixture.requester.userId, "it.ticket.read");
        await grant(fixture.requester.userId, "it.ticket.comment");

        await expect(getITRequesterTicketConversation(fixture.requester.context, ownTicket.ticket.id))
            .resolves.toMatchObject({ items: [] });
        await expect(getITRequesterTicketActivity(fixture.requester.context, ownTicket.ticket.id))
            .resolves.toMatchObject({ items: [expect.objectContaining({ type: "CREATED" })] });
        await expect(getITRequesterTicketConversation(fixture.requester.context, foreignTicket.ticket.id))
            .rejects.toBeInstanceOf(ITTicketNotFoundError);
        await expect(getITRequesterTicketActivity(fixture.requester.context, foreignTicket.ticket.id))
            .rejects.toBeInstanceOf(ITTicketNotFoundError);
        await expect(getITRequesterTicketConversation(fixture.requester.context, 2_000_000_000))
            .rejects.toBeInstanceOf(ITTicketNotFoundError);
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: foreignTicket.ticket.id, body: "ข้อความ" },
            { idempotencyKey: nextFixtureKey("foreign-comment") },
        )).rejects.toBeInstanceOf(ITTicketNotFoundError);

        await prisma.employee.update({
            where: { id: fixture.requester.employeeId },
            data: { status: "INACTIVE" },
        });
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ownTicket.ticket.id, body: "พนักงานถูกปิดแล้ว" },
            { idempotencyKey: nextFixtureKey("inactive-requester-comment") },
        )).rejects.toMatchObject({ code: "WORKFORCE_DENIED" });
    });

    it("keeps LIFF requester self-service separate from the same user's Dashboard ALL authority", async () => {
        const fixture = await createFixture("liff-channel-isolation");
        await grant(fixture.operator.userId, "it.ticket.manage");
        const liffContext = buildITAuthorizationContext(
            { id: fixture.operator.userId, role: Role.USER },
            fixture.operator.employeeId,
            "LIFF_SELF_SERVICE",
        );
        const ownTicket = await createITTicket(liffContext, {
            type: "INCIDENT",
            title: "LIFF self-service ticket",
            description: "Created through the requester channel",
        }, { idempotencyKey: nextFixtureKey("liff-own-create") });
        const foreignRequester = await createWorkforceUser(
            "liff-channel-foreign-requester",
            fixture.departmentId,
        );
        const foreignTicket = await createTicket(foreignRequester, "liff-channel-foreign");

        await expect(getITRequesterTicket(liffContext, ownTicket.ticket.id))
            .resolves.toMatchObject({ id: ownTicket.ticket.id });
        await expect(getITRequesterTicketConversation(liffContext, ownTicket.ticket.id))
            .resolves.toMatchObject({ items: [] });
        await expect(getITRequesterTicketActivity(liffContext, ownTicket.ticket.id))
            .resolves.toMatchObject({ items: [expect.objectContaining({ type: "CREATED" })] });
        await expect(getITRequesterTicket(liffContext, foreignTicket.ticket.id))
            .rejects.toBeInstanceOf(ITTicketNotFoundError);
        await expect(getITRequesterTicketConversation(liffContext, foreignTicket.ticket.id))
            .rejects.toBeInstanceOf(ITTicketNotFoundError);
        await expect(getITRequesterTicketActivity(liffContext, foreignTicket.ticket.id))
            .rejects.toBeInstanceOf(ITTicketNotFoundError);
        await expect(postITRequesterTicketComment(
            liffContext,
            { ticketId: foreignTicket.ticket.id, body: "LIFF must not comment on this" },
            { idempotencyKey: nextFixtureKey("liff-foreign-comment") },
        )).rejects.toBeInstanceOf(ITTicketNotFoundError);

        await expect(getITOperatorTicket(fixture.operator.context, foreignTicket.ticket.id))
            .resolves.toMatchObject({ id: foreignTicket.ticket.id });
        await expect(postITOperatorTicketComment(
            fixture.operator.context,
            { ticketId: foreignTicket.ticket.id, body: "Dashboard operator reply" },
            { idempotencyKey: nextFixtureKey("dashboard-foreign-comment") },
        )).resolves.toMatchObject({ comment: { authorSide: ITTicketCommentKind.OPERATOR } });
    });

    it("requires read ALL and comment ALL independently and rechecks current authority and workforce", async () => {
        const fixture = await createFixture("operator-boundary");
        const ticket = await createTicket(fixture.requester, "operator-boundary");
        const defaultOnly = await createWorkforceUser("default-only", fixture.departmentId, Role.ADMIN);
        await expect(getITOperatorTicketConversation(defaultOnly.context, ticket.ticket.id))
            .rejects.toBeInstanceOf(ITCapabilityDeniedError);
        await expect(getITOperatorTicketActivity(defaultOnly.context, ticket.ticket.id))
            .rejects.toBeInstanceOf(ITCapabilityDeniedError);

        const readOnly = await createWorkforceUser("read-only", fixture.departmentId);
        await grant(readOnly.userId, "it.ticket.read");
        await expect(getITOperatorTicketConversation(readOnly.context, ticket.ticket.id))
            .resolves.toMatchObject({ items: [] });
        await expect(getITOperatorTicketActivity(readOnly.context, ticket.ticket.id))
            .resolves.toMatchObject({ items: [expect.objectContaining({ type: "CREATED" })] });
        await expect(postITOperatorTicketComment(
            readOnly.context,
            { ticketId: ticket.ticket.id, body: "ไม่มีสิทธิ์ตอบ" },
            { idempotencyKey: nextFixtureKey("read-only-comment") },
        )).rejects.toMatchObject({ capability: "it.ticket.comment" });

        const commentOnly = await createWorkforceUser("comment-only", fixture.departmentId);
        await grant(commentOnly.userId, "it.ticket.comment");
        await expect(getITOperatorTicketConversation(commentOnly.context, ticket.ticket.id))
            .rejects.toMatchObject({ capability: "it.ticket.read" });
        await expect(getITOperatorTicketActivity(commentOnly.context, ticket.ticket.id))
            .rejects.toMatchObject({ capability: "it.ticket.read" });
        await expect(postITOperatorTicketComment(
            commentOnly.context,
            { ticketId: ticket.ticket.id, body: "ไม่มีสิทธิ์อ่านคิว" },
            { idempotencyKey: nextFixtureKey("comment-without-read") },
        )).rejects.toMatchObject({ capability: "it.ticket.read" });

        const manageOnly = await createWorkforceUser("manage-only", fixture.departmentId);
        await grant(manageOnly.userId, "it.ticket.read");
        await grant(manageOnly.userId, "it.ticket.manage");
        await expect(postITOperatorTicketComment(
            manageOnly.context,
            { ticketId: ticket.ticket.id, body: "มีแค่ manage" },
            { idempotencyKey: nextFixtureKey("manage-only-comment") },
        )).rejects.toMatchObject({ capability: "it.ticket.comment" });

        await prisma.userCapabilityGrant.delete({
            where: { userId_capabilityKey_scope: {
                userId: fixture.operator.userId,
                capabilityKey: "it.ticket.comment",
                scope: "ALL",
            } },
        });
        await expect(postITOperatorTicketComment(
            fixture.operator.context,
            { ticketId: ticket.ticket.id, body: "สิทธิ์ถูกถอนแล้ว" },
            { idempotencyKey: nextFixtureKey("revoked-comment") },
        )).rejects.toMatchObject({ capability: "it.ticket.comment" });
        expect(await prisma.iTTicketComment.count({ where: { ticketId: ticket.ticket.id } })).toBe(0);

        await grant(fixture.operator.userId, "it.ticket.comment");
        await prisma.employee.update({
            where: { id: fixture.operator.employeeId },
            data: { status: "INACTIVE" },
        });
        await expect(postITOperatorTicketComment(
            fixture.operator.context,
            { ticketId: ticket.ticket.id, body: "พนักงานถูกปิดแล้ว" },
            { idempotencyKey: nextFixtureKey("inactive-comment") },
        )).rejects.toMatchObject({ code: "WORKFORCE_DENIED" });
    });

    it.each(["DASHBOARD", "LIFF_SELF_SERVICE"] as const)(
        "resumes a waiting Ticket with the requester's reply through %s",
        async (channel) => {
            const fixture = await createFixture(`resume-${channel.toLowerCase()}`, true);
            const waiting = await createWaitingTicket(fixture, "resume");
            const context = buildITAuthorizationContext(
                { id: fixture.requester.userId, role: Role.USER },
                fixture.requester.employeeId,
                channel,
            );
            const auditBefore = await prisma.auditLog.count({
                where: { entityType: "ITTicket", entityId: waiting.id },
            });
            const { comment } = await postITRequesterTicketComment(
                context,
                { ticketId: waiting.id, body: "รุ่นเครื่องพิมพ์คือ M404 ค่ะ" },
                { idempotencyKey: nextFixtureKey("resume-reply") },
            );

            const saved = await prisma.iTTicket.findUniqueOrThrow({ where: { id: waiting.id } });
            expect(saved).toMatchObject({
                status: "IN_PROGRESS",
                version: waiting.version + 1,
                assignedToUserId: null,
                firstRespondedAt: waiting.firstRespondedAt,
            });
            expect(await countRequesterComments(waiting.id)).toBe(1);
            expect((await eventsFor(waiting.id)).at(-1)).toMatchObject({
                kind: "STATUS_CHANGED",
                fromStatus: "WAITING_REQUESTER",
                toStatus: "IN_PROGRESS",
                actorUserId: fixture.requester.userId,
                occurredAt: new Date(comment.createdAt),
            });
            expect(await countResumeEvents(waiting.id)).toBe(1);
            const audits = await prisma.auditLog.findMany({
                where: { entityType: "ITTicket", entityId: waiting.id },
                orderBy: { id: "asc" },
                skip: auditBefore,
                select: { action: true, userId: true },
            });
            expect(audits).toEqual([
                { action: "TICKET_STATUS_CHANGE", userId: fixture.requester.userId },
                { action: "TICKET_COMMENT", userId: fixture.requester.userId },
            ]);

            const activity = await getITRequesterTicketActivity(context, waiting.id);
            expect(activity.items.at(-1)).toMatchObject({ type: "STATUS_CHANGED", actorSide: "REQUESTER" });
            expect(activity.items.filter((item) =>
                item.type === "STATUS_CHANGED" && item.actorSide === "REQUESTER")).toHaveLength(1);
            expect(JSON.stringify(activity)).not.toContain("UserId");
        },
    );

    it("resumes once for repeated and concurrent sends of the same reply", async () => {
        const fixture = await createFixture("resume-replay", true);
        const waiting = await createWaitingTicket(fixture, "resume-replay");
        const idempotencyKey = nextFixtureKey("resume-replay");
        const reply = () => postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: waiting.id, body: "คำตอบเดียวกันค่ะ" },
            { idempotencyKey },
        );
        const concurrent = await Promise.all([reply(), reply()]);
        // The operator waits again; a late retry of the old reply must not end the new wait.
        const waitingAgain = await moveITTicketStatus(fixture.operator.context, {
            ticketId: waiting.id,
            targetStatus: ITTicketStatus.WAITING_REQUESTER,
            expectedVersion: waiting.version + 1,
        });
        const late = await reply();

        expect(concurrent.filter(({ replayed }) => !replayed)).toHaveLength(1);
        expect(late.replayed).toBe(true);
        expect(new Set([...concurrent, late].map(({ comment }) => comment.id)).size).toBe(1);
        expect(await countRequesterComments(waiting.id)).toBe(1);
        expect(await countResumeEvents(waiting.id)).toBe(1);
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: waiting.id } }))
            .resolves.toMatchObject({ status: "WAITING_REQUESTER", version: waitingAgain.ticket.version });
    });

    it("keeps both of two concurrent replies and resumes once", async () => {
        const fixture = await createFixture("resume-two-replies", true);
        const waiting = await createWaitingTicket(fixture, "resume-two-replies");
        const replies = await Promise.all(["แรก", "ที่สอง"].map((body) => postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: waiting.id, body: `คำตอบ${body}ค่ะ` },
            { idempotencyKey: nextFixtureKey("resume-two-replies") },
        )));
        expect(replies.every(({ replayed }) => !replayed)).toBe(true);
        expect(await countRequesterComments(waiting.id)).toBe(2);
        expect(await countResumeEvents(waiting.id)).toBe(1);
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: waiting.id } }))
            .resolves.toMatchObject({ status: "IN_PROGRESS", version: waiting.version + 1 });
    });

    it("stays consistent when a reply races an operator's resume or cancellation", async () => {
        const fixture = await createFixture("resume-races", true);
        for (const targetStatus of [ITTicketStatus.IN_PROGRESS, ITTicketStatus.CANCELLED]) {
            for (let round = 0; round < 3; round += 1) {
                const waiting = await createWaitingTicket(fixture, `race-${targetStatus}-${round}`);
                const [reply, operator] = await Promise.allSettled([
                    postITRequesterTicketComment(
                        fixture.requester.context,
                        { ticketId: waiting.id, body: "ตอบพร้อมกับเจ้าหน้าที่ค่ะ" },
                        { idempotencyKey: nextFixtureKey("race-reply") },
                    ),
                    moveITTicketStatus(fixture.operator.context, {
                        ticketId: waiting.id, targetStatus, expectedVersion: waiting.version,
                    }),
                ]);
                const saved = await prisma.iTTicket.findUniqueOrThrow({ where: { id: waiting.id } });
                // Exactly one of them moved the Ticket, and only a stored reply was reported as sent.
                expect(saved.version).toBe(waiting.version + 1);
                expect(await countRequesterComments(waiting.id)).toBe(reply.status === "fulfilled" ? 1 : 0);
                if (targetStatus === ITTicketStatus.IN_PROGRESS) {
                    expect(reply.status).toBe("fulfilled");
                    expect(saved.status).toBe("IN_PROGRESS");
                    expect(await countResumeEvents(waiting.id)).toBe(1);
                } else {
                    expect(operator.status).not.toBe(reply.status);
                    expect(saved.status).toBe(operator.status === "fulfilled" ? "CANCELLED" : "IN_PROGRESS");
                    if (reply.status === "rejected") {
                        expect(reply.reason).toBeInstanceOf(ITTicketNotCommentableError);
                    }
                }
            }
        }
    });

    it("keeps waiting after an operator's comment, even from an operator who is the requester", async () => {
        const fixture = await createFixture("operator-comment-waits", true);
        const ownFixture: Fixture = { ...fixture, requester: fixture.operator };
        for (const current of [fixture, ownFixture]) {
            const waiting = await createWaitingTicket(current, "operator-comment-waits");
            await postITOperatorTicketComment(
                fixture.operator.context,
                { ticketId: waiting.id, body: "แจ้งข้อมูลเพิ่มเติมระหว่างรอค่ะ" },
                { idempotencyKey: nextFixtureKey("operator-comment-waits") },
            );
            await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: waiting.id } }))
                .resolves.toMatchObject({ status: "WAITING_REQUESTER", version: waiting.version });
            expect(await countResumeEvents(waiting.id)).toBe(0);
        }
    });

    it("reopens a resolved Ticket only for a flagged message", async () => {
        const fixture = await createFixture("reopen", true);
        const resolved = await createResolvedTicket(fixture, "reopen", true);
        const post = (body: string, reopen?: boolean) => postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: resolved.id, body, ...(reopen === undefined ? {} : { reopen }) },
            { idempotencyKey: nextFixtureKey("reopen") },
        );
        await expect(post("ขอบคุณครับ")).rejects.toBeInstanceOf(ITTicketNotCommentableError);
        await expect(post("ขอบคุณครับ", false)).rejects.toBeInstanceOf(ITTicketNotCommentableError);
        expect(await countRequesterComments(resolved.id)).toBe(0);

        const auditWhere = { entityType: "ITTicket", entityId: resolved.id };
        const auditBefore = await prisma.auditLog.count({ where: auditWhere });
        const { comment } = await post("ยังเปิดไม่ติดค่ะ", true);
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: resolved.id } })).resolves.toMatchObject({
            status: "IN_PROGRESS",
            version: resolved.version + 1,
            resolvedAt: null,
            assignedToUserId: fixture.operator.userId,
            priority: resolved.priority,
            categoryId: resolved.categoryId,
        });
        expect((await eventsFor(resolved.id)).at(-1)).toMatchObject({
            kind: "STATUS_CHANGED",
            fromStatus: "RESOLVED",
            toStatus: "IN_PROGRESS",
            actorUserId: fixture.requester.userId,
            occurredAt: new Date(comment.createdAt),
        });
        expect(await prisma.auditLog.findMany({
            where: auditWhere, orderBy: { id: "asc" }, skip: auditBefore, select: { action: true, userId: true },
        })).toEqual([
            { action: "TICKET_STATUS_CHANGE", userId: fixture.requester.userId },
            { action: "TICKET_COMMENT", userId: fixture.requester.userId },
        ]);
        for (const activity of [
            await getITRequesterTicketActivity(fixture.requester.context, resolved.id),
            await getITOperatorTicketActivity(fixture.operator.context, resolved.id),
        ]) {
            expect(activity.items.at(-1)).toMatchObject({ fromStatus: "RESOLVED", actorSide: "REQUESTER" });
            expect(activity.items.filter((item) =>
                item.type === "STATUS_CHANGED" && item.actorSide !== "OPERATOR")).toHaveLength(1);
        }
    });

    it("refuses a reopen in every other status and saves nothing", async () => {
        const fixture = await createFixture("reopen-refused", true);
        const paths: readonly (readonly ITTicketStatus[])[] = [
            [],
            ["IN_PROGRESS"],
            ["IN_PROGRESS", "WAITING_REQUESTER"],
            ["IN_PROGRESS", "RESOLVED", "CLOSED"],
            ["CANCELLED"],
        ];
        for (const path of paths) {
            const { ticket } = await createTicket(fixture.requester, "reopen-refused");
            let { version } = ticket;
            for (const targetStatus of path) {
                ({ ticket: { version } } = await moveITTicketStatus(fixture.operator.context, {
                    ticketId: ticket.id, targetStatus, expectedVersion: version,
                }));
            }
            await expect(postITRequesterTicketComment(
                fixture.requester.context,
                { ticketId: ticket.id, body: "ยังไม่หายค่ะ", reopen: true },
                { idempotencyKey: nextFixtureKey("reopen-refused") },
            )).rejects.toBeInstanceOf(ITTicketInvalidTransitionError);
            expect(await countRequesterComments(ticket.id)).toBe(0);
            await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.id } }))
                .resolves.toMatchObject({ status: path.at(-1) ?? "OPEN", version });
        }
        const resolved = await createResolvedTicket(fixture, "reopen-by-operator");
        await expect(postITOperatorTicketComment(
            fixture.operator.context,
            { ticketId: resolved.id, body: "ยังไม่หายค่ะ", reopen: true },
            { idempotencyKey: nextFixtureKey("reopen-by-operator") },
        )).rejects.toBeInstanceOf(ITTicketInputValidationError);
        const stranger = await createWorkforceUser("reopen-stranger", fixture.departmentId);
        await expect(postITRequesterTicketComment(
            stranger.context,
            { ticketId: resolved.id, body: "ยังไม่หายค่ะ", reopen: true },
            { idempotencyKey: nextFixtureKey("reopen-stranger") },
        )).rejects.toBeInstanceOf(ITTicketNotFoundError);
    });

    it("reopens once for repeated sends, and a late retry leaves a new resolution alone", async () => {
        const fixture = await createFixture("reopen-replay", true);
        const resolved = await createResolvedTicket(fixture, "reopen-replay");
        const idempotencyKey = nextFixtureKey("reopen-replay");
        const send = (reopen: boolean) => postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: resolved.id, body: "ยังไม่หายค่ะ", reopen },
            { idempotencyKey },
        );
        const concurrent = await Promise.all([send(true), send(true)]);
        const again = await transitionITTicketStatus(fixture.operator.context, {
            ticketId: resolved.id, targetStatus: ITTicketStatus.RESOLVED, expectedVersion: resolved.version + 1,
        });
        const late = await send(true);

        expect(concurrent.filter(({ replayed }) => !replayed)).toHaveLength(1);
        expect(late.replayed).toBe(true);
        expect(new Set([...concurrent, late].map(({ comment }) => comment.id)).size).toBe(1);
        expect(await countReopenEvents(resolved.id)).toBe(1);
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: resolved.id } })).resolves.toMatchObject({
            status: "RESOLVED", version: again.ticket.version, resolvedAt: again.ticket.resolvedAt,
        });
        await expect(send(false)).rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);
    });

    it.each(["resume", "reopen"] as const)("returns an answered Ticket to its owner's queue view, or to the unclaimed one (%s)", async (move) => {
        const fixture = await createFixture(`${move}-queue-views`, true);
        const reopen = move === "reopen";
        const source = reopen ? "awaitingClosure" : "waitingRequester";
        const viewOf = async (ticketId: number) => {
            const views = {
                unclaimed: { status: "ACTIONABLE", assignmentState: "UNASSIGNED" },
                mine: { status: "ACTIONABLE", assigneeUserId: "me" },
                waitingRequester: { status: "WAITING_REQUESTER" },
                awaitingClosure: { status: "RESOLVED" },
            };
            const found: string[] = [];
            for (const [name, filters] of Object.entries(views)) {
                const page = await listITOperatorTickets(fixture.operator.context, { ...filters, limit: 100 });
                if (page.tickets.some(({ id }) => id === ticketId)) found.push(name);
            }
            return found;
        };
        const counts = async () => (await listITOperatorTickets(fixture.operator.context, {})).viewCounts;

        for (const [assign, target] of [[true, "mine"], [false, "unclaimed"]] as const) {
            const waiting = await (reopen ? createResolvedTicket : createWaitingTicket)(
                fixture, `${move}-view-${target}`, assign,
            );
            const before = await counts();
            expect(await viewOf(waiting.id)).toEqual([source]);
            await postITRequesterTicketComment(
                fixture.requester.context,
                { ticketId: waiting.id, body: "ตอบแล้วค่ะ", reopen },
                { idempotencyKey: nextFixtureKey("resume-view-reply") },
            );
            expect(await viewOf(waiting.id)).toEqual([target]);
            expect(await counts()).toEqual({
                ...before,
                [target]: before[target] + 1,
                [source]: before[source] - 1,
                // Waiting is active work already; a resolved Ticket comes back to it.
                active: before.active + (reopen ? 1 : 0),
            });
            const { tickets } = await listITOperatorTickets(fixture.operator.context, { search: `#${waiting.id}` });
            // Only the waiting Ticket already had an operator's message to answer.
            expect(tickets.find(({ id }) => id === waiting.id)?.latestRequesterMessage)
                .toMatchObject({ isReply: !reopen });
        }
    });

    it("shows operators who wrote last without exposing the message", async () => {
        const fixture = await createFixture("latest-message", true);
        const { ticket } = await createTicket(fixture.requester, "latest-message");
        const read = async () => {
            const detail = await getITOperatorTicket(fixture.operator.context, ticket.id);
            const { tickets } = await listITOperatorTickets(fixture.operator.context, {
                status: "ALL", search: `#${ticket.id}`,
            });
            const listed = tickets.find(({ id }) => id === ticket.id);
            expect(listed?.latestRequesterMessage).toEqual(detail.latestRequesterMessage);
            expect(JSON.stringify([detail, tickets])).not.toContain("ข้อความลับ");
            return detail.latestRequesterMessage;
        };
        const post = (side: "requester" | "operator") => (side === "requester"
            ? postITRequesterTicketComment
            : postITOperatorTicketComment)(
            fixture[side].context,
            { ticketId: ticket.id, body: "ข้อความลับ" },
            { idempotencyKey: nextFixtureKey("latest-message") },
        );

        expect(await read()).toBeNull();
        const first = await post("requester");
        expect(await read()).toEqual({ createdAt: first.comment.createdAt, isReply: false });
        await post("operator");
        expect(await read()).toBeNull();
        const reply = await post("requester");
        expect(await read()).toEqual({ createdAt: reply.comment.createdAt, isReply: true });
        await moveITTicketStatus(fixture.operator.context, {
            ticketId: ticket.id, targetStatus: ITTicketStatus.IN_PROGRESS, expectedVersion: 1,
        });
        await moveITTicketStatus(fixture.operator.context, {
            ticketId: ticket.id, targetStatus: ITTicketStatus.RESOLVED, expectedVersion: 2,
        });
        expect(await read()).toBeNull();
    });

    it("reads the latest message of a whole queue page with one extra query", async () => {
        const fixture = await createFixture("latest-message-queries", true);
        const ticketIds: number[] = [];
        for (let index = 0; index < 5; index += 1) {
            const { ticket } = await createTicket(fixture.requester, `latest-message-${index}`);
            ticketIds.push(ticket.id);
            for (let reply = 0; reply < 2; reply += 1) {
                await postITRequesterTicketComment(
                    fixture.requester.context,
                    { ticketId: ticket.id, body: "ตามเรื่องค่ะ" },
                    { idempotencyKey: nextFixtureKey("latest-message-queries") },
                );
            }
        }
        const client = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
        const queries: string[] = [];
        client.$on("query", ({ query }) => queries.push(query));
        const count = async (read: () => Promise<readonly unknown[]>): Promise<string[]> => {
            queries.length = 0;
            expect(await read()).toHaveLength(ticketIds.length);
            // Query events are emitted asynchronously.
            await new Promise((resolve) => setTimeout(resolve, 100));
            return queries.filter((query) => query.startsWith("SELECT"));
        };
        try {
            const where = { id: { in: ticketIds } };
            const { comments: _comments, ...withoutComments } = IT_OPERATOR_TICKET_SELECT;
            const before = await count(() => client.iTTicket.findMany({ where, select: withoutComments }));
            const after = await count(() => findOperatorITTickets(client, where, 100));
            expect(after).toHaveLength(before.length + 1);
            const commentQueries = after.filter((query) => query.includes("it_ticket_comments"));
            expect(commentQueries).toHaveLength(1);
            expect(commentQueries[0]).not.toContain("body");
        } finally {
            await client.$disconnect();
        }
    });

    it("resumes WAITING_REQUESTER only and rejects resolved or terminal comments", async () => {
        const fixture = await createFixture("commentable-states", true);
        const waiting = await createTicket(fixture.requester, "waiting-state");
        const inProgress = await transitionITTicketStatus(fixture.operator.context, {
            ticketId: waiting.ticket.id,
            targetStatus: ITTicketStatus.IN_PROGRESS,
            expectedVersion: 1,
        });
        await postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: waiting.ticket.id, body: "รายละเอียดเพิ่มเติมระหว่างดำเนินการค่ะ" },
            { idempotencyKey: nextFixtureKey("in-progress-reply") },
        );
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: waiting.ticket.id } }))
            .resolves.toMatchObject({ status: "IN_PROGRESS", version: inProgress.ticket.version });
        await moveITTicketStatus(fixture.operator.context, {
            ticketId: waiting.ticket.id,
            targetStatus: ITTicketStatus.WAITING_REQUESTER,
            expectedVersion: inProgress.ticket.version,
        });
        const before = await prisma.iTTicket.findUniqueOrThrow({ where: { id: waiting.ticket.id } });
        await postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: waiting.ticket.id, body: "ส่งข้อมูลเพิ่มเติมค่ะ" },
            { idempotencyKey: nextFixtureKey("waiting-reply") },
        );
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: waiting.ticket.id } }))
            .resolves.toMatchObject({ status: "IN_PROGRESS", version: before.version + 1 });

        const nonCommentablePaths = [
            {
                label: "resolved",
                targets: [ITTicketStatus.IN_PROGRESS, ITTicketStatus.RESOLVED],
                status: ITTicketStatus.RESOLVED,
            },
            {
                label: "closed",
                targets: [
                    ITTicketStatus.IN_PROGRESS,
                    ITTicketStatus.RESOLVED,
                    ITTicketStatus.CLOSED,
                ],
                status: ITTicketStatus.CLOSED,
            },
            {
                label: "cancelled",
                targets: [ITTicketStatus.CANCELLED],
                status: ITTicketStatus.CANCELLED,
            },
        ] as const;
        for (const path of nonCommentablePaths) {
            const ticket = await createTicket(fixture.requester, `closed-${path.label}`);
            let expectedVersion = ticket.ticket.version;
            for (const targetStatus of path.targets) {
                const transitioned = await moveITTicketStatus(fixture.operator.context, {
                    ticketId: ticket.ticket.id,
                    targetStatus,
                    expectedVersion,
                });
                expectedVersion = transitioned.ticket.version;
            }
            await expect(prisma.iTTicket.findUniqueOrThrow({
                where: { id: ticket.ticket.id },
            })).resolves.toMatchObject({ status: path.status });
            await expect(postITRequesterTicketComment(
                fixture.requester.context,
                { ticketId: ticket.ticket.id, body: "ข้อความหลังจบหรือยกเลิกงาน" },
                { idempotencyKey: nextFixtureKey(`${path.label}-comment`) },
            )).rejects.toBeInstanceOf(ITTicketNotCommentableError);
            expect(await prisma.iTTicketComment.count({
                where: { ticketId: ticket.ticket.id, kind: "REQUESTER" },
            })).toBe(0);
        }

        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: waiting.ticket.id, body: "x".repeat(IT_TICKET_COMMENT_MAX_LENGTH + 1) },
            { idempotencyKey: nextFixtureKey("oversized-comment") },
        )).rejects.toBeInstanceOf(ITTicketInputValidationError);
    });

    it("keeps first response null through workflow writes and stable across competing operator replies", async () => {
        const fixture = await createFixture("first-response", true);
        const ticket = await createTicket(fixture.requester, "first-response");
        await postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ticket.ticket.id, body: "เริ่มสนทนาค่ะ" },
            { idempotencyKey: nextFixtureKey("first-requester-comment") },
        );
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.ticket.id } }))
            .resolves.toMatchObject({ firstRespondedAt: null });

        const inProgress = await transitionITTicketStatus(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            targetStatus: ITTicketStatus.IN_PROGRESS,
            expectedVersion: 1,
        });
        await assignITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            assigneeUserId: fixture.operator.userId,
            expectedVersion: inProgress.ticket.version,
        });
        const category = await prisma.iTTicketCategory.create({
            data: { key: nextFixtureKey("category"), name: "ระบบเครือข่าย" },
            select: { id: true },
        });
        const current = await prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.ticket.id } });
        await setITTicketCategory(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            categoryId: category.id,
            expectedVersion: current.version,
        });
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.ticket.id } }))
            .resolves.toMatchObject({ firstRespondedAt: null });

        const results = await Promise.all([
            postITOperatorTicketComment(
                fixture.operator.context,
                { ticketId: ticket.ticket.id, body: "ตอบกลับหนึ่งค่ะ" },
                { idempotencyKey: nextFixtureKey("first-operator-one") },
            ),
            postITOperatorTicketComment(
                fixture.operator.context,
                { ticketId: ticket.ticket.id, body: "ตอบกลับสองค่ะ" },
                { idempotencyKey: nextFixtureKey("first-operator-two") },
            ),
        ]);
        const firstRespondedAt = (await prisma.iTTicket.findUniqueOrThrow({
            where: { id: ticket.ticket.id },
        })).firstRespondedAt;
        const operatorComments = await prisma.iTTicketComment.findMany({
            where: { ticketId: ticket.ticket.id, kind: ITTicketCommentKind.OPERATOR },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { id: true, createdAt: true },
        });
        expect(results).toHaveLength(2);
        expect(firstRespondedAt).not.toBeNull();
        expect(operatorComments.map((comment) => comment.id)).toEqual(
            expect.arrayContaining(results.map((result) => result.comment.id)),
        );
        expect(operatorComments.some((comment) => comment.createdAt.getTime() === firstRespondedAt?.getTime()))
            .toBe(true);

        const savedFirstResponse = firstRespondedAt;
        await postITOperatorTicketComment(
            fixture.operator.context,
            { ticketId: ticket.ticket.id, body: "ตอบกลับสามค่ะ" },
            { idempotencyKey: nextFixtureKey("later-operator-comment") },
        );
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.ticket.id } }))
            .resolves.toMatchObject({ firstRespondedAt: savedFirstResponse });
    });

    it("paginates Conversation and Activity independently across tied timestamps and unequal source volumes", async () => {
        const fixture = await createFixture("separate-history-pagination");
        const eventHeavyTicket = await createTicket(fixture.requester, "event-heavy");
        const commentHeavyTicket = await createTicket(fixture.requester, "comment-heavy");
        const tiedAt = new Date("2026-09-01T12:00:00.000Z");

        await prisma.iTTicketEvent.createMany({
            data: Array.from({ length: 24 }, () => ({
                ticketId: eventHeavyTicket.ticket.id,
                actorUserId: fixture.operator.userId,
                kind: "STATUS_CHANGED" as const,
                fromStatus: ITTicketStatus.OPEN,
                toStatus: ITTicketStatus.IN_PROGRESS,
                occurredAt: tiedAt,
            })),
        });
        await prisma.iTTicketComment.createMany({
            data: Array.from({ length: 3 }, (_, index) => ({
                ticketId: eventHeavyTicket.ticket.id,
                authorUserId: fixture.requester.userId,
                kind: ITTicketCommentKind.REQUESTER,
                body: `ข้อความ event-heavy ${index}`,
                createdAt: tiedAt,
            })),
        });
        await prisma.iTTicketEvent.createMany({
            data: Array.from({ length: 2 }, () => ({
                ticketId: commentHeavyTicket.ticket.id,
                actorUserId: fixture.operator.userId,
                kind: "STATUS_CHANGED" as const,
                fromStatus: ITTicketStatus.OPEN,
                toStatus: ITTicketStatus.IN_PROGRESS,
                occurredAt: tiedAt,
            })),
        });
        await prisma.iTTicketComment.createMany({
            data: Array.from({ length: 25 }, (_, index) => ({
                ticketId: commentHeavyTicket.ticket.id,
                authorUserId: fixture.requester.userId,
                kind: ITTicketCommentKind.REQUESTER,
                body: `ข้อความ comment-heavy ${index}`,
                createdAt: tiedAt,
            })),
        });
        await prisma.iTTicketEvent.updateMany({
            where: { ticketId: eventHeavyTicket.ticket.id },
            data: { occurredAt: tiedAt },
        });

        const eventHeavyConversation = await getITRequesterTicketConversation(
            fixture.requester.context,
            eventHeavyTicket.ticket.id,
            { limit: 25 },
        );
        expect(eventHeavyConversation.items).toHaveLength(3);
        expect(eventHeavyConversation.items.every((item) => "body" in item)).toBe(true);
        const commentHeavyActivity = await getITRequesterTicketActivity(
            fixture.requester.context,
            commentHeavyTicket.ticket.id,
            { limit: 25 },
        );
        expect(commentHeavyActivity.items).toHaveLength(3);
        expect(commentHeavyActivity.items.every((item) => !("body" in item))).toBe(true);

        async function collectConversation(ticketId: number): Promise<string[]> {
            const collected: string[] = [];
            let cursor: string | undefined;
            let hasMore = true;
            while (hasMore) {
                const page = await getITRequesterTicketConversation(
                    fixture.requester.context,
                    ticketId,
                    { limit: 7, ...(cursor === undefined ? {} : { cursor }) },
                );
                collected.unshift(...page.items.map((item) => item.id));
                cursor = page.olderCursor ?? undefined;
                hasMore = page.hasMore;
            }
            return collected;
        }

        async function collectActivity(ticketId: number): Promise<number[]> {
            const collected: number[] = [];
            let cursor: string | undefined;
            let hasMore = true;
            while (hasMore) {
                const page = await getITRequesterTicketActivity(
                    fixture.requester.context,
                    ticketId,
                    { limit: 7, ...(cursor === undefined ? {} : { cursor }) },
                );
                collected.unshift(...page.items.map((item) => item.id));
                cursor = page.olderCursor ?? undefined;
                hasMore = page.hasMore;
            }
            return collected;
        }

        for (const testTicket of [eventHeavyTicket, commentHeavyTicket]) {
            const conversationIds = await collectConversation(testTicket.ticket.id);
            const expectedCommentIds = await prisma.iTTicketComment.findMany({
                where: { ticketId: testTicket.ticket.id },
                select: { id: true },
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            });
            expect(conversationIds).toEqual(expectedCommentIds.map((comment) => comment.id));
            expect(new Set(conversationIds).size).toBe(expectedCommentIds.length);

            const activityIds = await collectActivity(testTicket.ticket.id);
            const expectedEventIds = await prisma.iTTicketEvent.findMany({
                where: { ticketId: testTicket.ticket.id },
                select: { id: true },
                orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
            });
            expect(activityIds).toEqual(expectedEventIds.map((event) => event.id));
            expect(new Set(activityIds).size).toBe(expectedEventIds.length);
        }

        const conversationWithOlder = await getITRequesterTicketConversation(
            fixture.requester.context,
            commentHeavyTicket.ticket.id,
            { limit: 2 },
        );
        const wrongTicketCursor = conversationWithOlder.olderCursor;
        expect(wrongTicketCursor).not.toBeNull();
        if (wrongTicketCursor === null) throw new Error("Expected older Conversation cursor");
        await expect(getITRequesterTicketConversation(
            fixture.requester.context,
            eventHeavyTicket.ticket.id,
            { cursor: wrongTicketCursor },
        )).rejects.toBeInstanceOf(ITTicketInputValidationError);
        await expect(getITRequesterTicketActivity(
            fixture.requester.context,
            commentHeavyTicket.ticket.id,
            { cursor: wrongTicketCursor },
        )).rejects.toBeInstanceOf(ITTicketInputValidationError);
        await expect(getITRequesterTicketConversation(
            fixture.requester.context,
            commentHeavyTicket.ticket.id,
            { cursor: "malformed" },
        )).rejects.toBeInstanceOf(ITTicketInputValidationError);
    });

    it("renders every existing business event with names from retained current identities", async () => {
        const fixture = await createFixture("event-projection", true);
        const ticket = await createTicket(fixture.requester, "event-projection");
        const inProgress = await transitionITTicketStatus(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            targetStatus: ITTicketStatus.IN_PROGRESS,
            expectedVersion: 1,
        });
        const assigned = await assignITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            assigneeUserId: fixture.operator.userId,
            expectedVersion: inProgress.ticket.version,
        });
        const category = await prisma.iTTicketCategory.create({
            data: { key: nextFixtureKey("event-category"), name: "เครือข่าย" },
            select: { id: true },
        });
        const categorized = await setITTicketCategory(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            categoryId: category.id,
            expectedVersion: assigned.ticket.version,
        });
        await assignITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            assigneeUserId: null,
            expectedVersion: categorized.ticket.version,
        });
        await prisma.employee.update({
            where: { id: fixture.operator.employeeId },
            data: { status: "INACTIVE" },
        });

        const activity = await getITRequesterTicketActivity(fixture.requester.context, ticket.ticket.id);
        expect(activity.items.map((item) => item.type)).toEqual([
            "CREATED", "STATUS_CHANGED", "ASSIGNED", "CATEGORY_CHANGED", "UNASSIGNED",
        ]);
        expect(activity.items).toEqual(expect.arrayContaining([
            expect.objectContaining({ type: "CREATED", actorDisplayName: "พนักงาน event-projection-requester" }),
            expect.objectContaining({
                type: "STATUS_CHANGED",
                fromStatus: "OPEN",
                toStatus: "IN_PROGRESS",
            }),
            expect.objectContaining({
                type: "ASSIGNED",
                fromAssigneeDisplayName: null,
                toAssigneeDisplayName: "พนักงาน event-projection-operator",
            }),
            expect.objectContaining({
                type: "CATEGORY_CHANGED",
                fromCategoryName: null,
                toCategoryName: "เครือข่าย",
            }),
            expect.objectContaining({
                type: "UNASSIGNED",
                fromAssigneeDisplayName: "พนักงาน event-projection-operator",
                toAssigneeDisplayName: null,
            }),
        ]));
        expect(JSON.stringify(activity)).not.toContain("@integration.test");
        expect(JSON.stringify(activity)).not.toContain("password");
    });

    it("projects every newly approved lifecycle transition into requester Activity", async () => {
        const fixture = await createFixture("lifecycle-activity", true);
        const cases = [
            {
                key: "open-cancel",
                targets: [ITTicketStatus.CANCELLED],
                transitions: [[ITTicketStatus.OPEN, ITTicketStatus.CANCELLED]],
            },
            {
                key: "in-progress-cancel",
                targets: [ITTicketStatus.IN_PROGRESS, ITTicketStatus.CANCELLED],
                transitions: [
                    [ITTicketStatus.OPEN, ITTicketStatus.IN_PROGRESS],
                    [ITTicketStatus.IN_PROGRESS, ITTicketStatus.CANCELLED],
                ],
            },
            {
                key: "waiting-cancel",
                targets: [
                    ITTicketStatus.IN_PROGRESS,
                    ITTicketStatus.WAITING_REQUESTER,
                    ITTicketStatus.CANCELLED,
                ],
                transitions: [
                    [ITTicketStatus.OPEN, ITTicketStatus.IN_PROGRESS],
                    [ITTicketStatus.IN_PROGRESS, ITTicketStatus.WAITING_REQUESTER],
                    [ITTicketStatus.WAITING_REQUESTER, ITTicketStatus.CANCELLED],
                ],
            },
            {
                key: "resolved-reopen",
                targets: [
                    ITTicketStatus.IN_PROGRESS,
                    ITTicketStatus.RESOLVED,
                    ITTicketStatus.IN_PROGRESS,
                ],
                transitions: [
                    [ITTicketStatus.OPEN, ITTicketStatus.IN_PROGRESS],
                    [ITTicketStatus.IN_PROGRESS, ITTicketStatus.RESOLVED],
                    [ITTicketStatus.RESOLVED, ITTicketStatus.IN_PROGRESS],
                ],
            },
            {
                key: "resolved-close",
                targets: [
                    ITTicketStatus.IN_PROGRESS,
                    ITTicketStatus.RESOLVED,
                    ITTicketStatus.CLOSED,
                ],
                transitions: [
                    [ITTicketStatus.OPEN, ITTicketStatus.IN_PROGRESS],
                    [ITTicketStatus.IN_PROGRESS, ITTicketStatus.RESOLVED],
                    [ITTicketStatus.RESOLVED, ITTicketStatus.CLOSED],
                ],
            },
        ] as const;

        for (const testCase of cases) {
            const created = await createTicket(fixture.requester, testCase.key);
            let expectedVersion = created.ticket.version;
            for (const targetStatus of testCase.targets) {
                const changed = await moveITTicketStatus(fixture.operator.context, {
                    ticketId: created.ticket.id,
                    targetStatus,
                    expectedVersion,
                });
                expectedVersion = changed.ticket.version;
            }

            const activity = await getITRequesterTicketActivity(
                fixture.requester.context,
                created.ticket.id,
            );
            expect(activity.items
                .filter((item) => item.type === "STATUS_CHANGED")
                .map((item) => [item.fromStatus, item.toStatus]))
                .toEqual(testCase.transitions);
        }
    });

    it("rejects deletion of retained comments and their referenced users", async () => {
        const fixture = await createFixture("retention");
        const ticket = await createTicket(fixture.requester, "retention");
        const result = await postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ticket.ticket.id, body: "ประวัติต้องคงอยู่" },
            { idempotencyKey: nextFixtureKey("retained-comment") },
        );

        await expect(prisma.iTTicketComment.delete({ where: { id: result.comment.id } }))
            .rejects.toMatchObject({ code: "P2003" });
        await expect(prisma.user.delete({ where: { id: fixture.requester.userId } }))
            .rejects.toMatchObject({ code: "P2003" });
        await expect(prisma.iTTicketComment.findUniqueOrThrow({
            where: { id: result.comment.id },
        })).resolves.toMatchObject({ body: "ประวัติต้องคงอยู่" });
    });
});
