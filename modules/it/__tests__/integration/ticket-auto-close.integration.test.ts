import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/lib/db/prisma";
import {
    buildITAuthorizationContext,
    closeExpiredResolvedITTickets,
    createITTicket,
    getITOperatorTicketActivity,
    getITRequesterTicketActivity,
    postITRequesterTicketComment,
    transitionITTicketStatus,
    type ITAuthorizationContext,
} from "@/modules/it";
import * as ticketAudit from "../../application/ticket-audit";
import { getITTicketAutoCloseAt } from "../../contracts";

const TEST_PREFIX = "it-ticket-auto-close";
/** Long past, so a run at `DUE_AT` never selects a Ticket of another test file. */
const RESOLVED_AT = new Date("2020-01-01T03:00:00.000Z");
const DUE_AT = getITTicketAutoCloseAt(RESOLVED_AT);
let sequence = 0;

interface WorkforceUser {
    readonly userId: number;
    readonly context: ITAuthorizationContext;
}

interface Fixture {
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

function nextKey(label: string): string {
    sequence += 1;
    return `${TEST_PREFIX}-${label}-${sequence}`;
}

async function cleanFixtures(): Promise<void> {
    const ownUser = { email: { startsWith: `${TEST_PREFIX}-` } };
    const ownTicket = { requester: ownUser };
    const tickets = await prisma.iTTicket.findMany({ where: ownTicket, select: { id: true } });
    // An automatic closure leaves an Audit record without a user.
    await prisma.auditLog.deleteMany({
        where: { entityType: "ITTicket", entityId: { in: tickets.map(({ id }) => id) } },
    });
    await prisma.notificationOutbox.deleteMany({
        where: { OR: tickets.map(({ id }) => ({ eventKey: { startsWith: `it:ticket:${id}:` } })) },
    });
    await prisma.iTTicketCommentIdempotency.deleteMany({ where: { author: ownUser } });
    await prisma.iTTicketCreateIdempotency.deleteMany({ where: { requester: ownUser } });
    await prisma.iTTicketComment.deleteMany({ where: { ticket: ownTicket } });
    await prisma.iTTicketEvent.deleteMany({ where: { ticket: ownTicket } });
    await prisma.iTTicket.deleteMany({ where: ownTicket });
    await prisma.userCapabilityGrant.deleteMany({ where: { user: ownUser } });
    await prisma.user.deleteMany({ where: ownUser });
    await prisma.employee.deleteMany({ where: ownUser });
    await prisma.department.deleteMany({ where: { code: { startsWith: `${TEST_PREFIX}-` } } });
}

async function createUser(label: string, departmentId: number): Promise<WorkforceUser> {
    const key = nextKey(label);
    const employee = await prisma.employee.create({
        data: {
            firstName: "พนักงาน", lastName: label, email: `${key}-employee@integration.test`,
            position: "ผู้ทดสอบ", departmentId,
        },
        select: { id: true },
    });
    const user = await prisma.user.create({
        data: {
            email: `${key}@integration.test`, name: `บัญชี ${label}`,
            password: "integration-test-only", employeeId: employee.id,
        },
        select: { id: true, role: true },
    });
    return { userId: user.id, context: buildITAuthorizationContext(user, employee.id) };
}

async function createFixture(): Promise<Fixture> {
    const key = nextKey("department");
    const department = await prisma.department.create({ data: { name: key, code: key }, select: { id: true } });
    const requester = await createUser("requester", department.id);
    const operator = await createUser("operator", department.id);
    await prisma.userCapabilityGrant.createMany({
        data: ["it.ticket.read", "it.ticket.comment", "it.ticket.manage"].map((capabilityKey) => ({
            userId: operator.userId, capabilityKey, scope: "ALL",
        })),
    });
    return { requester, operator };
}

async function createResolvedTicket(fixture: Fixture, resolvedAt = RESOLVED_AT) {
    const { ticket } = await createITTicket(fixture.requester.context, {
        type: "INCIDENT", title: "จอไม่ติด", description: "เปิดเครื่องแล้วจอดำ",
    }, { idempotencyKey: nextKey("create") });
    await move(fixture, ticket.id, "IN_PROGRESS");
    await move(fixture, ticket.id, "RESOLVED");
    return prisma.iTTicket.update({ where: { id: ticket.id }, data: { resolvedAt } });
}

async function move(fixture: Fixture, ticketId: number, targetStatus: "IN_PROGRESS" | "RESOLVED"): Promise<void> {
    const { version } = await prisma.iTTicket.findUniqueOrThrow({ where: { id: ticketId } });
    await transitionITTicketStatus(fixture.operator.context, { ticketId, targetStatus, expectedVersion: version });
}

function reopen(fixture: Fixture, ticketId: number) {
    return postITRequesterTicketComment(
        fixture.requester.context,
        { ticketId, body: "ยังไม่หายค่ะ", reopen: true },
        { idempotencyKey: nextKey("reopen") },
    );
}

const readTicket = (id: number) => prisma.iTTicket.findUniqueOrThrow({ where: { id } });
const countClosures = (ticketId: number): Promise<number> =>
    prisma.iTTicketEvent.count({ where: { ticketId, toStatus: "CLOSED" } });

describe.sequential("IT Ticket automatic closure with real MySQL", () => {
    beforeAll(async () => {
        assertDedicatedDatabase();
        await prisma.$connect();
    });
    beforeEach(cleanFixtures);
    afterAll(async () => {
        await cleanFixtures();
        await prisma.$disconnect();
    });

    it("closes exactly seven days after the resolution, as the system and without a notification", async () => {
        const fixture = await createFixture();
        const ticket = await createResolvedTicket(fixture);
        const outbox = () => prisma.notificationOutbox.count({
            where: { eventKey: { startsWith: `it:ticket:${ticket.id}:` } },
        });
        const outboxBefore = await outbox();

        await expect(closeExpiredResolvedITTickets(new Date(DUE_AT.getTime() - 1)))
            .resolves.toEqual({ considered: 0, closed: 0, skipped: 0, errors: 0 });
        expect(await readTicket(ticket.id)).toMatchObject({ status: "RESOLVED", version: ticket.version });

        await expect(closeExpiredResolvedITTickets(DUE_AT))
            .resolves.toEqual({ considered: 1, closed: 1, skipped: 0, errors: 0 });
        expect(await readTicket(ticket.id)).toMatchObject({
            status: "CLOSED", version: ticket.version + 1, resolvedAt: RESOLVED_AT,
        });
        expect(await prisma.iTTicketEvent.findMany({ where: { ticketId: ticket.id, toStatus: "CLOSED" } })).toEqual([
            expect.objectContaining({ kind: "STATUS_CHANGED", fromStatus: "RESOLVED", actorUserId: null, occurredAt: DUE_AT }),
        ]);
        const audits = await prisma.auditLog.findMany({
            where: { entityType: "ITTicket", entityId: ticket.id, userId: null },
        });
        expect(audits).toHaveLength(1);
        expect(audits[0]).toMatchObject({ action: "TICKET_STATUS_CHANGE", userEmail: null, ipAddress: null, userAgent: null });
        expect(JSON.stringify(audits[0]?.details)).toContain("AUTO_CLOSE");
        expect(JSON.stringify(audits[0]?.details)).toContain("SYSTEM");
        expect(await outbox()).toBe(outboxBefore);

        for (const activity of [
            await getITRequesterTicketActivity(fixture.requester.context, ticket.id),
            await getITOperatorTicketActivity(fixture.operator.context, ticket.id),
        ]) {
            expect(activity.items.filter((item) => item.type === "STATUS_CHANGED" && item.actorSide === "SYSTEM"))
                .toEqual([expect.objectContaining({ toStatus: "CLOSED", actorDisplayName: "ระบบ" })]);
        }
        await expect(closeExpiredResolvedITTickets(DUE_AT)).resolves.toMatchObject({ considered: 0 });
    });

    it("gives a Ticket that was reopened and resolved again a new period", async () => {
        const fixture = await createFixture();
        const ticket = await createResolvedTicket(fixture);
        await reopen(fixture, ticket.id);
        await expect(closeExpiredResolvedITTickets(DUE_AT)).resolves.toMatchObject({ considered: 0 });
        await move(fixture, ticket.id, "RESOLVED");
        await expect(closeExpiredResolvedITTickets(DUE_AT)).resolves.toMatchObject({ considered: 0 });
        expect(await readTicket(ticket.id)).toMatchObject({ status: "RESOLVED" });
    });

    it("closes each Ticket once when two runs overlap", async () => {
        const fixture = await createFixture();
        const tickets = [];
        for (let index = 0; index < 4; index += 1) tickets.push(await createResolvedTicket(fixture));
        const runs = await Promise.all([closeExpiredResolvedITTickets(DUE_AT), closeExpiredResolvedITTickets(DUE_AT)]);

        expect(runs.map(({ errors }) => errors)).toEqual([0, 0]);
        expect(runs[0].closed + runs[1].closed).toBe(tickets.length);
        for (const ticket of tickets) {
            expect(await readTicket(ticket.id)).toMatchObject({ status: "CLOSED", version: ticket.version + 1 });
            expect(await countClosures(ticket.id)).toBe(1);
        }
    });

    it("lets either the reopen or the closure win, and never stores a refused message", async () => {
        const fixture = await createFixture();
        for (let round = 0; round < 4; round += 1) {
            const ticket = await createResolvedTicket(fixture);
            const [message, run] = await Promise.allSettled([
                reopen(fixture, ticket.id),
                closeExpiredResolvedITTickets(DUE_AT),
            ]);
            const reopened = message.status === "fulfilled";
            expect(run).toMatchObject({ status: "fulfilled", value: { closed: reopened ? 0 : 1, errors: 0 } });
            expect(await readTicket(ticket.id)).toMatchObject({
                status: reopened ? "IN_PROGRESS" : "CLOSED", version: ticket.version + 1,
            });
            expect(await prisma.iTTicketComment.count({ where: { ticketId: ticket.id } })).toBe(reopened ? 1 : 0);
            if (!reopened) expect(message.reason).toMatchObject({ code: "INVALID_TRANSITION" });
        }
    });

    it("continues after a failing Ticket and rolls that one back", async () => {
        const fixture = await createFixture();
        const failing = await createResolvedTicket(fixture, new Date(RESOLVED_AT.getTime() - 1));
        const others = [await createResolvedTicket(fixture), await createResolvedTicket(fixture)];
        const audit = vi.spyOn(ticketAudit, "createITTicketAutoCloseAudit")
            .mockRejectedValueOnce(new Error("รายละเอียดภายใน"));
        const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
        try {
            await expect(closeExpiredResolvedITTickets(DUE_AT))
                .resolves.toEqual({ considered: 3, closed: 2, skipped: 0, errors: 1 });
            expect(log.mock.calls).toEqual([
                ["IT Ticket automatic closure failed", { ticketId: failing.id, errorType: "Error" }],
            ]);
        } finally {
            audit.mockRestore();
            log.mockRestore();
        }
        expect(await readTicket(failing.id)).toMatchObject({ status: "RESOLVED", version: failing.version });
        expect(await countClosures(failing.id)).toBe(0);
        for (const { id } of others) expect(await readTicket(id)).toMatchObject({ status: "CLOSED" });
    });
});
