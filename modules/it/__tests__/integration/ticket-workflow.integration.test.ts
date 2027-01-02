import { Role } from "@prisma/client";
import mysql from "mysql2/promise";
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
} from "vitest";

import { prisma } from "@/lib/db/prisma";
import {
    ITTicketAlreadyAssignedError,
    ITTicketAssigneeNotEligibleError,
    ITTicketAssignmentTerminalError,
    ITTicketCategoryInactiveError,
    ITTicketCategoryNotFoundError,
    ITTicketIdempotencyConflictError,
    ITTicketInvalidTransitionError,
    ITTicketMutationConflictError,
    ITTicketInputValidationError,
    ITTicketPriorityTerminalError,
    ITTicketQueueCursorStaleError,
    ITTicketStatus,
    buildITAuthorizationContext,
    claimITTicket,
    createITTicket,
    getITOperatorTicketActivity,
    getITOperatorReferenceData,
    getITOperatorTicket,
    listITOperatorTickets,
    getITRequesterTicketActivity,
    transitionITTicketStatus,
    triageITTicket,
} from "@/modules/it";
import type { ITAuthorizationContext, ITOperatorTicketList } from "@/modules/it";
import { IT_TICKET_CATEGORY_SEEDS } from "@/shared/it-ticket-category-seeds";
import {
    hasConfiguredCapabilityScopeForUser,
    type AuthorizationConfigurationError,
} from "@/modules/authorization";
import { getCurrentWorkforceDepartmentSnapshotInTransaction } from "@/modules/employee";
import { ITWorkforceDeniedError } from "@/modules/it";
import { moveITTicketStatus } from "./move-ticket-status";
import { OPERATOR_ELIGIBILITY_LOSSES } from "./operator-eligibility";

const TEST_PREFIX = "it2-ticket-workflow";
const AUDIT_FAILURE_TRIGGER = "it11_force_audit_failure";
let fixtureSequence = 0;

interface WorkforceUser {
    readonly userId: number;
    readonly employeeId: number;
    readonly role: Role;
    readonly context: ITAuthorizationContext;
}

interface ITFixture {
    readonly departmentId: number;
    readonly departmentName: string;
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

function getTestDatabaseUrl(): string {
    assertDedicatedDatabase();
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error("ไม่พบ DATABASE_URL สำหรับจัดการ integration trigger");
    return databaseUrl;
}

async function dropEventFailureTrigger(): Promise<void> {
    const connection = await mysql.createConnection(getTestDatabaseUrl());
    try {
        await connection.query("DROP TRIGGER IF EXISTS `it2_force_event_failure`");
    } finally {
        await connection.end();
    }
}

async function dropAuditFailureTrigger(): Promise<void> {
    const connection = await mysql.createConnection(getTestDatabaseUrl());
    try {
        await connection.query(`DROP TRIGGER IF EXISTS \`${AUDIT_FAILURE_TRIGGER}\``);
    } finally {
        await connection.end();
    }
}

async function createAuditFailureTrigger(): Promise<void> {
    const connection = await mysql.createConnection(getTestDatabaseUrl());
    try {
        await connection.query(
            `CREATE TRIGGER \`${AUDIT_FAILURE_TRIGGER}\` BEFORE INSERT ON audit_logs FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'IT11 integration audit failure'`,
        );
    } finally {
        await connection.end();
    }
}

async function createEventFailureTrigger(): Promise<void> {
    const connection = await mysql.createConnection(getTestDatabaseUrl());
    try {
        await connection.query(
            "CREATE TRIGGER it2_force_event_failure BEFORE INSERT ON it_ticket_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'IT2 integration event failure'",
        );
    } finally {
        await connection.end();
    }
}

async function cleanFixtures(): Promise<void> {
    await dropEventFailureTrigger();
    await dropAuditFailureTrigger();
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
    await prisma.iTTicketCategory.updateMany({
        where: { key: { in: IT_TICKET_CATEGORY_SEEDS.map(({ key }) => key) } },
        data: { isActive: true },
    });
    await prisma.userCapabilityGrant.deleteMany({
        where: { user: { email: { startsWith: `${TEST_PREFIX}-` } } },
    });
    await prisma.teamMembership.deleteMany({
        where: { team: { key: { startsWith: `${TEST_PREFIX}-` } } },
    });
    await prisma.teamRoleCapabilityGrant.deleteMany({
        where: { teamRole: { team: { key: { startsWith: `${TEST_PREFIX}-` } } } },
    });
    await prisma.teamCapabilityGrant.deleteMany({
        where: { team: { key: { startsWith: `${TEST_PREFIX}-` } } },
    });
    await prisma.teamRole.deleteMany({
        where: { team: { key: { startsWith: `${TEST_PREFIX}-` } } },
    });
    await prisma.team.deleteMany({
        where: { key: { startsWith: `${TEST_PREFIX}-` } },
    });
    await prisma.user.deleteMany({
        where: { email: { startsWith: `${TEST_PREFIX}-` } },
    });
    await prisma.employee.deleteMany({
        where: { email: { startsWith: `${TEST_PREFIX}-` } },
    });
    await prisma.department.deleteMany({
        where: { code: { startsWith: `${TEST_PREFIX}-` } },
    });
}

async function createDepartment(label: string): Promise<{
    readonly id: number;
    readonly name: string;
}> {
    const key = nextFixtureKey(label);
    return prisma.department.create({
        data: {
            name: `${TEST_PREFIX} ${label} ${fixtureSequence}`,
            code: key,
        },
        select: { id: true, name: true },
    });
}

async function createWorkforceUser(
    label: string,
    departmentId: number,
    options: {
        readonly role?: Role;
        readonly employeeStatus?: "ACTIVE" | "INACTIVE" | "SUSPENDED";
    } = {},
): Promise<WorkforceUser> {
    const key = nextFixtureKey(label);
    const employee = await prisma.employee.create({
        data: {
            firstName: "ผู้ใช้",
            lastName: label,
            email: `${key}-employee@integration.test`,
            position: "ผู้ทดสอบ",
            departmentId,
            status: options.employeeStatus ?? "ACTIVE",
        },
        select: { id: true },
    });
    const role = options.role ?? Role.USER;
    const user = await prisma.user.create({
        data: {
            email: `${key}@integration.test`,
            name: `ผู้ใช้ทดสอบ ${label}`,
            password: "integration-test-only",
            role,
            employeeId: employee.id,
        },
        select: { id: true, role: true },
    });

    return {
        userId: user.id,
        employeeId: employee.id,
        role: user.role,
        context: buildITAuthorizationContext(
            { id: user.id, role: user.role },
            employee.id,
        ),
    };
}

async function createFixture(label: string): Promise<ITFixture> {
    const department = await createDepartment(label);
    const requester = await createWorkforceUser(`${label}-requester`, department.id);
    const operator = await createWorkforceUser(`${label}-operator`, department.id);
    await grant(operator.userId, "it.ticket.manage");
    return {
        departmentId: department.id,
        departmentName: department.name,
        requester,
        operator,
    };
}

async function grant(
    userId: number,
    capabilityKey: string,
    scope: string = "ALL",
): Promise<void> {
    await prisma.userCapabilityGrant.create({
        data: { userId, capabilityKey, scope },
    });
}

/** Asking and cancelling post an operator message, which manage ALL alone does not allow. */
async function grantOperatorMessages(operator: WorkforceUser): Promise<void> {
    await grant(operator.userId, "it.ticket.read");
    await grant(operator.userId, "it.ticket.comment");
}

async function grantAssigneeUsingAllSources(
    userId: number,
    label: string,
): Promise<void> {
    const teamKey = nextFixtureKey(label);
    const team = await prisma.team.create({
        data: { key: teamKey, name: `ทีม ${label}` },
        select: { id: true },
    });
    const teamRole = await prisma.teamRole.create({
        data: {
            teamId: team.id,
            key: `${label}-${fixtureSequence}`,
            name: `ผู้ปฏิบัติงาน ${label}`,
        },
        select: { id: true },
    });
    await prisma.teamMembership.create({
        data: { teamId: team.id, userId, teamRoleId: teamRole.id },
    });
    await prisma.teamCapabilityGrant.create({
        data: { teamId: team.id, capabilityKey: "it.ticket.read", scope: "ALL" },
    });
    await prisma.teamRoleCapabilityGrant.create({
        data: { teamRoleId: teamRole.id, capabilityKey: "it.ticket.comment", scope: "ALL" },
    });
    await grant(userId, "it.ticket.manage");
}

async function createTicket(
    requester: WorkforceUser,
    idempotencyKey: string = nextFixtureKey("key"),
    input: unknown = {
        type: "INCIDENT",
        title: "ระบบลงเวลาใช้งานไม่ได้",
        description: "พบข้อผิดพลาดเมื่อบันทึกเวลาเข้าทำงาน",
    },
) {
    return createITTicket(requester.context, input, { idempotencyKey });
}

async function eventsFor(ticketId: number) {
    return prisma.iTTicketEvent.findMany({
        where: { ticketId },
        orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    });
}

describe.sequential("IT Ticket workflow with real MySQL", () => {
    beforeAll(async () => {
        assertDedicatedDatabase();
        await prisma.$connect();
    });

    beforeEach(async () => {
        await cleanFixtures();
    });

    afterAll(async () => {
        await cleanFixtures();
        await prisma.$disconnect();
    });

    it("creates from the authenticated requester, snapshots Department, and replays the canonical request", async () => {
        const fixture = await createFixture("create-replay");
        const key = nextFixtureKey("create-key");
        const requesterEmail = (await prisma.user.findUniqueOrThrow({
            where: { id: fixture.requester.userId },
            select: { email: true },
        })).email;
        const liffContext = buildITAuthorizationContext(
            { id: fixture.requester.userId, role: fixture.requester.role },
            fixture.requester.employeeId,
            "LIFF_SELF_SERVICE",
        );
        const requestMetadata = {
            userEmail: requesterEmail,
            ipAddress: "203.0.113.17",
            userAgent: "IT11 test client",
            requestId: "it11-create-request",
            correlationId: "it11-create-correlation",
        };
        const input = {
            type: "SERVICE_REQUEST",
            title: "  ขอความช่วยเหลือระบบงาน  ",
            description: "  ระบบแสดงข้อความผิดพลาดเมื่อเปิดหน้าแบบฟอร์ม  ",
        };

        const created = await createITTicket(liffContext, input, {
            idempotencyKey: key,
            requestMetadata,
        });
        const replay = await createITTicket(liffContext, {
            type: "SERVICE_REQUEST",
            title: "ขอความช่วยเหลือระบบงาน",
            description: "ระบบแสดงข้อความผิดพลาดเมื่อเปิดหน้าแบบฟอร์ม",
        }, {
            idempotencyKey: key,
            requestMetadata: { ...requestMetadata, requestId: "it11-replayed-request" },
        });

        expect(created.replayed).toBe(false);
        expect(replay.replayed).toBe(true);
        expect(replay.ticket.id).toBe(created.ticket.id);
        expect(created.ticket).toMatchObject({
            type: "SERVICE_REQUEST",
            title: "ขอความช่วยเหลือระบบงาน",
            description: "ระบบแสดงข้อความผิดพลาดเมื่อเปิดหน้าแบบฟอร์ม",
            status: ITTicketStatus.OPEN,
            requesterUserId: fixture.requester.userId,
            assignedToUserId: null,
            categoryId: null,
            requesterDepartmentId: fixture.departmentId,
            requesterDepartmentNameSnapshot: fixture.departmentName,
            version: 1,
            resolvedAt: null,
        });
        expect(await prisma.iTTicket.count({
            where: { requesterUserId: fixture.requester.userId },
        })).toBe(1);
        expect(await prisma.iTTicketCreateIdempotency.count({
            where: { requesterUserId: fixture.requester.userId, idempotencyKey: key },
        })).toBe(1);
        expect(await prisma.iTTicketEvent.count({
            where: { ticketId: created.ticket.id },
        })).toBe(1);
        expect(await prisma.notificationOutbox.count({
            where: { eventKey: `it-ticket:${created.ticket.id}:created` },
        })).toBe(0);

        const event = (await eventsFor(created.ticket.id))[0];
        expect(event).toMatchObject({
            ticketId: created.ticket.id,
            actorUserId: fixture.requester.userId,
            kind: "CREATED",
            fromStatus: null,
            toStatus: null,
        });
        const idempotency = await prisma.iTTicketCreateIdempotency.findUniqueOrThrow({
            where: {
                requesterUserId_idempotencyKey: {
                    requesterUserId: fixture.requester.userId,
                    idempotencyKey: key,
                },
            },
        });
        expect(idempotency.requestHash).toMatch(/^[a-f0-9]{64}$/);
        expect(idempotency.ticketId).toBe(created.ticket.id);

        const createAudits = await prisma.auditLog.findMany({
            where: {
                entityType: "ITTicket",
                entityId: created.ticket.id,
                action: "TICKET_CREATE",
            },
            select: {
                userId: true,
                userEmail: true,
                ipAddress: true,
                userAgent: true,
                details: true,
            },
        });
        expect(createAudits).toHaveLength(1);
        expect(createAudits[0]).toMatchObject({
            userId: fixture.requester.userId,
            userEmail: requesterEmail,
            ipAddress: "203.0.113.17",
            userAgent: "IT11 test client",
        });
        expect(JSON.parse(createAudits[0]?.details ?? "null")).toEqual({
            after: {
                type: "SERVICE_REQUEST",
                status: "OPEN",
                priority: "P3",
                isTriaged: false,
                requesterUserId: fixture.requester.userId,
                assignedToUserId: null,
                categoryId: null,
                requesterDepartmentId: fixture.departmentId,
                attachmentCount: 0,
            },
            metadata: {
                channel: "LIFF_SELF_SERVICE",
                requestId: "it11-create-request",
                correlationId: "it11-create-correlation",
            },
        });
    });

    it("rolls back Ticket, event, and idempotency state when Audit persistence fails", async () => {
        const fixture = await createFixture("audit-failure");
        const idempotencyKey = nextFixtureKey("audit-failure-key");
        await createAuditFailureTrigger();
        try {
            await expect(createITTicket(
                fixture.requester.context,
                {
                    type: "INCIDENT",
                    title: "Audit ต้อง commit พร้อม Ticket",
                    description: "ทดสอบ rollback เมื่อบันทึก Audit ล้มเหลว",
                },
                { idempotencyKey },
            )).rejects.toThrow();
        } finally {
            await dropAuditFailureTrigger();
        }

        expect(await prisma.iTTicket.count({
            where: { requesterUserId: fixture.requester.userId },
        })).toBe(0);
        expect(await prisma.iTTicketEvent.count({
            where: { ticket: { requesterUserId: fixture.requester.userId } },
        })).toBe(0);
        expect(await prisma.iTTicketCreateIdempotency.count({
            where: { requesterUserId: fixture.requester.userId, idempotencyKey },
        })).toBe(0);
        expect(await prisma.auditLog.count({
            where: { userId: fixture.requester.userId, action: "TICKET_CREATE" },
        })).toBe(0);
    });

    it("rejects reuse of a creation key with different normalized input", async () => {
        const fixture = await createFixture("hash-conflict");
        const key = nextFixtureKey("hash-key");
        await createTicket(fixture.requester, key);

        await expect(createTicket(fixture.requester, key, {
            type: "INCIDENT",
            title: "หัวข้อใหม่",
            description: "รายละเอียดใหม่",
        })).rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);
        expect(await prisma.iTTicket.count({
            where: { requesterUserId: fixture.requester.userId },
        })).toBe(1);
        expect(await prisma.iTTicketEvent.count({
            where: { ticket: { requesterUserId: fixture.requester.userId } },
        })).toBe(1);
        expect(await prisma.auditLog.count({
            where: { userId: fixture.requester.userId, action: "TICKET_CREATE" },
        })).toBe(1);
    });

    it("serializes concurrent same-key creates to one Ticket, event, and idempotency record", async () => {
        const fixture = await createFixture("create-race");
        const key = nextFixtureKey("concurrent-key");
        const input = {
            type: "SUGGESTION",
            title: "ปรับปรุงขั้นตอนรับบริการ",
            description: "ขอเสนอให้ปรับหน้าขอรับบริการให้อ่านง่ายขึ้น",
        };

        const results = await Promise.all([
            createTicket(fixture.requester, key, input),
            createTicket(fixture.requester, key, input),
        ]);

        expect(new Set(results.map((result) => result.ticket.id)).size).toBe(1);
        expect(results.filter((result) => result.replayed)).toHaveLength(1);
        expect(await prisma.iTTicket.count({
            where: { requesterUserId: fixture.requester.userId },
        })).toBe(1);
        expect(await prisma.iTTicketEvent.count({
            where: { ticket: { requesterUserId: fixture.requester.userId } },
        })).toBe(1);
        expect(await prisma.iTTicketCreateIdempotency.count({
            where: { requesterUserId: fixture.requester.userId, idempotencyKey: key },
        })).toBe(1);
        expect(await prisma.auditLog.count({
            where: { userId: fixture.requester.userId, action: "TICKET_CREATE" },
        })).toBe(1);
    });

    it("assigns the approved initial priority by Ticket type and rejects requester priority input", async () => {
        const fixture = await createFixture("initial-priority");
        const cases = [
            { type: "INCIDENT", priority: "P2" },
            { type: "SERVICE_REQUEST", priority: "P3" },
            { type: "SUGGESTION", priority: "P3" },
        ] as const;

        for (const { type, priority } of cases) {
            const result = await createTicket(fixture.requester, nextFixtureKey(type), {
                type,
                title: "ทดสอบค่าเริ่มต้น",
                description: "ระบบกำหนด Priority จากประเภท Ticket",
            });
            expect(result.ticket).toMatchObject({
                type,
                priority,
                triagedAt: null,
                triagedByUserId: null,
            });
            expect(await prisma.iTTicketEvent.count({
                where: { ticketId: result.ticket.id },
            })).toBe(1);
        }

        await expect(createTicket(fixture.requester, nextFixtureKey("client-priority"), {
            type: "INCIDENT",
            title: "Priority จาก requester",
            description: "ต้องถูกปฏิเสธ",
            priority: "P0",
        })).rejects.toMatchObject({ name: "ITTicketInputValidationError" });
        expect(await prisma.iTTicket.count({
            where: { requesterUserId: fixture.requester.userId },
        })).toBe(3);
    });

    it("confirms the default priority, hides operator Activity from requesters, and audits changes once", async () => {
        const fixture = await createFixture("priority-triage");
        await grant(fixture.operator.userId, "it.ticket.read");
        const created = await createTicket(fixture.requester);

        const confirmed = await triageITTicket(fixture.operator.context, {
            ticketId: created.ticket.id,
            priority: "P2",
            expectedVersion: 1,
        });
        expect(confirmed).toMatchObject({
            changed: true,
            ticket: {
                priority: "P2",
                version: 2,
                status: "OPEN",
                triagedByUserId: fixture.operator.userId,
            },
        });
        expect(confirmed.ticket.triagedAt).toBeInstanceOf(Date);
        const firstTriageAt = confirmed.ticket.triagedAt;
        expect((await eventsFor(created.ticket.id))[1]).toMatchObject({
            kind: "PRIORITY_TRIAGED",
            actorUserId: fixture.operator.userId,
            fromPriority: "P2",
            toPriority: "P2",
            priorityReason: null,
        });

        const requesterActivity = await getITRequesterTicketActivity(
            fixture.requester.context,
            created.ticket.id,
        );
        const operatorActivity = await getITOperatorTicketActivity(
            fixture.operator.context,
            created.ticket.id,
        );
        expect(requesterActivity.items.map((item) => item.type)).toEqual(["CREATED"]);
        expect(operatorActivity.items.map((item) => item.type)).toEqual([
            "CREATED",
            "PRIORITY_TRIAGED",
        ]);

        const duplicate = await triageITTicket(fixture.operator.context, {
            ticketId: created.ticket.id,
            priority: "P2",
            expectedVersion: 2,
        });
        expect(duplicate).toMatchObject({ changed: false, ticket: { version: 2 } });
        expect(await prisma.iTTicketEvent.count({ where: { ticketId: created.ticket.id } })).toBe(2);
        expect(await prisma.auditLog.count({
            where: {
                entityType: "ITTicket",
                entityId: created.ticket.id,
                action: "TICKET_UPDATE",
            },
        })).toBe(1);

        const changed = await triageITTicket(fixture.operator.context, {
            ticketId: created.ticket.id,
            priority: "P1",
            reason: "ระบบสำคัญขัดข้องหลายหน่วยงาน",
            expectedVersion: 2,
        });
        expect(changed).toMatchObject({
            changed: true,
            ticket: {
                priority: "P1",
                version: 3,
                status: "OPEN",
                triagedByUserId: fixture.operator.userId,
            },
        });
        expect(changed.ticket.triagedAt).toEqual(firstTriageAt);
        expect((await eventsFor(created.ticket.id))[2]).toMatchObject({
            kind: "PRIORITY_CHANGED",
            fromPriority: "P2",
            toPriority: "P1",
            priorityReason: "ระบบสำคัญขัดข้องหลายหน่วยงาน",
        });
        const audits = await prisma.auditLog.findMany({
            where: {
                entityType: "ITTicket",
                entityId: created.ticket.id,
                action: "TICKET_UPDATE",
            },
            orderBy: { id: "asc" },
            select: { userId: true, details: true },
        });
        expect(audits).toHaveLength(2);
        expect(JSON.parse(audits[0]?.details ?? "null")).toEqual({
            before: { priority: "P2", isTriaged: false },
            after: { priority: "P2", isTriaged: true },
            metadata: { change: "PRIORITY_TRIAGE", channel: "DASHBOARD" },
        });
        expect(audits[1]?.userId).toBe(fixture.operator.userId);
        expect(JSON.parse(audits[1]?.details ?? "null")).toEqual({
            before: { priority: "P2", isTriaged: true },
            after: { priority: "P1", isTriaged: true },
            metadata: {
                change: "PRIORITY",
                reason: "ระบบสำคัญขัดข้องหลายหน่วยงาน",
                channel: "DASHBOARD",
            },
        });
    });

    it("rejects unauthorized, invalid, reasonless, stale, and terminal priority mutations", async () => {
        const fixture = await createFixture("priority-rejections");
        await grantOperatorMessages(fixture.operator);
        const created = await createTicket(fixture.requester);

        await expect(triageITTicket(fixture.requester.context, {
            ticketId: created.ticket.id,
            priority: "P1",
            reason: "เหตุผลทดสอบ",
            expectedVersion: 1,
        })).rejects.toMatchObject({ name: "ITCapabilityDeniedError" });
        await expect(triageITTicket(fixture.operator.context, {
            ticketId: created.ticket.id,
            priority: "P4",
            expectedVersion: 1,
        })).rejects.toMatchObject({ name: "ITTicketInputValidationError" });
        await expect(triageITTicket(fixture.operator.context, {
            ticketId: created.ticket.id,
            priority: "P1",
            expectedVersion: 1,
        })).rejects.toMatchObject({ name: "ITTicketInputValidationError" });

        await triageITTicket(fixture.operator.context, {
            ticketId: created.ticket.id,
            priority: "P2",
            expectedVersion: 1,
        });
        await expect(triageITTicket(fixture.operator.context, {
            ticketId: created.ticket.id,
            priority: "P0",
            reason: "เหตุผลทดสอบ",
            expectedVersion: 1,
        })).rejects.toBeInstanceOf(ITTicketMutationConflictError);

        await transitionITTicketStatus(fixture.operator.context, {
            ticketId: created.ticket.id,
            targetStatus: ITTicketStatus.IN_PROGRESS,
            expectedVersion: 2,
        });
        await moveITTicketStatus(fixture.operator.context, {
            ticketId: created.ticket.id,
            targetStatus: ITTicketStatus.CANCELLED,
            expectedVersion: 3,
        });
        await expect(triageITTicket(fixture.operator.context, {
            ticketId: created.ticket.id,
            priority: "P0",
            reason: "เหตุผลทดสอบ",
            expectedVersion: 4,
        })).rejects.toBeInstanceOf(ITTicketPriorityTerminalError);
        const current = await prisma.iTTicket.findUniqueOrThrow({
            where: { id: created.ticket.id },
        });
        expect(current).toMatchObject({ status: "CANCELLED", priority: "P2", version: 4 });
        expect(await prisma.iTTicketEvent.count({ where: { ticketId: created.ticket.id } })).toBe(4);
        expect(await prisma.auditLog.count({
            where: {
                entityType: "ITTicket",
                entityId: created.ticket.id,
                action: "TICKET_UPDATE",
            },
        })).toBe(1);
    });

    it("serializes priority races and rolls back the Ticket and Activity if Audit fails", async () => {
        const fixture = await createFixture("priority-race");
        const created = await createTicket(fixture.requester);
        const results = await Promise.allSettled([
            triageITTicket(fixture.operator.context, {
                ticketId: created.ticket.id,
                priority: "P1",
                reason: "การเปลี่ยนแปลง A",
                expectedVersion: 1,
            }),
            triageITTicket(fixture.operator.context, {
                ticketId: created.ticket.id,
                priority: "P0",
                reason: "การเปลี่ยนแปลง B",
                expectedVersion: 1,
            }),
        ]);
        expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
        const rejected = results.find((result) => result.status === "rejected");
        expect(rejected?.status).toBe("rejected");
        if (rejected?.status === "rejected") {
            expect(rejected.reason).toBeInstanceOf(ITTicketMutationConflictError);
        }
        expect(await prisma.iTTicketEvent.count({ where: { ticketId: created.ticket.id } })).toBe(2);
        expect(await prisma.auditLog.count({
            where: {
                entityType: "ITTicket",
                entityId: created.ticket.id,
                action: "TICKET_UPDATE",
            },
        })).toBe(1);

        const version = (await prisma.iTTicket.findUniqueOrThrow({
            where: { id: created.ticket.id },
            select: { version: true },
        })).version;
        await createAuditFailureTrigger();
        try {
            await expect(triageITTicket(fixture.operator.context, {
                ticketId: created.ticket.id,
                priority: "P3",
                reason: "ทดสอบ rollback audit",
                expectedVersion: version,
            })).rejects.toThrow();
        } finally {
            await dropAuditFailureTrigger();
        }
        const afterRollback = await prisma.iTTicket.findUniqueOrThrow({
            where: { id: created.ticket.id },
        });
        expect(afterRollback.version).toBe(version);
        expect(await prisma.iTTicketEvent.count({ where: { ticketId: created.ticket.id } })).toBe(2);
        expect(await prisma.auditLog.count({
            where: {
                entityType: "ITTicket",
                entityId: created.ticket.id,
                action: "TICKET_UPDATE",
            },
        })).toBe(1);
    });

    it("sorts and paginates the operator queue across priorities and composes filters in SQL", async () => {
        const fixture = await createFixture("priority-queue");
        await grantOperatorMessages(fixture.operator);
        const p0Old = await createTicket(fixture.requester, nextFixtureKey("queue-p0-old"));
        const p0New = await createTicket(fixture.requester, nextFixtureKey("queue-p0-new"));
        const p1 = await createTicket(fixture.requester, nextFixtureKey("queue-p1"));
        const p2Untriaged = await createTicket(fixture.requester, nextFixtureKey("queue-p2"));
        const p3 = await createTicket(fixture.requester, nextFixtureKey("queue-p3"), {
            type: "SERVICE_REQUEST",
            title: "คำขอ priority P3",
            description: "งานบริการความสำคัญต่ำ",
        });
        const cancelled = await createTicket(
            fixture.requester,
            nextFixtureKey("queue-cancelled"),
        );

        await triageITTicket(fixture.operator.context, {
            ticketId: p0Old.ticket.id,
            priority: "P0",
            reason: "เหตุ outage ระดับองค์กร",
            expectedVersion: 1,
        });
        await triageITTicket(fixture.operator.context, {
            ticketId: p0New.ticket.id,
            priority: "P0",
            reason: "เหตุ outage ระดับองค์กร",
            expectedVersion: 1,
        });
        await triageITTicket(fixture.operator.context, {
            ticketId: p1.ticket.id,
            priority: "P1",
            reason: "กระทบผู้ใช้หลายคน",
            expectedVersion: 1,
        });
        await triageITTicket(fixture.operator.context, {
            ticketId: p3.ticket.id,
            priority: "P3",
            expectedVersion: 1,
        });
        await moveITTicketStatus(fixture.operator.context, {
            ticketId: cancelled.ticket.id,
            targetStatus: ITTicketStatus.CANCELLED,
            expectedVersion: 1,
        });

        const category = await prisma.iTTicketCategory.create({
            data: {
                key: nextFixtureKey("queue-filter-category"),
                name: "หมวดหมู่ทดสอบคิว",
            },
            select: { id: true },
        });
        await prisma.iTTicket.update({
            where: { id: p1.ticket.id },
            data: {
                categoryId: category.id,
                assignedToUserId: fixture.operator.userId,
            },
        });
        const creationOrder = [
            [p0Old.ticket.id, "2026-01-01T00:00:00.000Z"],
            [p0New.ticket.id, "2026-02-01T00:00:00.000Z"],
            [p1.ticket.id, "2026-03-01T00:00:00.000Z"],
            [p2Untriaged.ticket.id, "2026-04-01T00:00:00.000Z"],
            [p3.ticket.id, "2026-05-01T00:00:00.000Z"],
        ] as const;
        for (const [ticketId, createdAt] of creationOrder) {
            await prisma.iTTicket.update({
                where: { id: ticketId },
                data: { createdAt: new Date(createdAt) },
            });
        }

        const pagedIds: number[] = [];
        let cursor: string | undefined;
        do {
            const page = await listITOperatorTickets(fixture.operator.context, {
                limit: 2,
                ...(cursor === undefined ? {} : { cursor }),
            });
            pagedIds.push(...page.tickets.map(({ id }) => id));
            cursor = page.nextCursor ?? undefined;
        } while (cursor !== undefined);
        expect(pagedIds).toEqual([
            p0Old.ticket.id,
            p0New.ticket.id,
            p1.ticket.id,
            p2Untriaged.ticket.id,
            p3.ticket.id,
        ]);
        expect(new Set(pagedIds).size).toBe(pagedIds.length);

        const filtered = await listITOperatorTickets(fixture.operator.context, {
            status: "OPEN",
            type: "INCIDENT",
            categoryId: category.id,
            assignmentState: "ASSIGNED",
            assigneeUserId: fixture.operator.userId,
            priority: "P1",
            triageState: "TRIAGED",
        });
        expect(filtered.tickets.map(({ id }) => id)).toEqual([p1.ticket.id]);
        const untriaged = await listITOperatorTickets(fixture.operator.context, {
            triageState: "UNTRIAGED",
        });
        expect(untriaged.tickets.map(({ id }) => id)).toContain(p2Untriaged.ticket.id);
        expect(untriaged.tickets.map(({ id }) => id)).not.toContain(p3.ticket.id);
        const activeIds = (await listITOperatorTickets(fixture.operator.context, {}))
            .tickets.map(({ id }) => id);
        expect(activeIds).not.toContain(cancelled.ticket.id);
        const historicalIds = (await listITOperatorTickets(fixture.operator.context, {
            status: "ALL",
        })).tickets.map(({ id }) => id);
        expect(historicalIds).toContain(cancelled.ticket.id);
    });

    it("lists the history by the last update and rejects a cursor whose anchor changed", async () => {
        const fixture = await createFixture("queue-history");
        await grant(fixture.operator.userId, "it.ticket.read");
        const ids: number[] = [];
        for (const label of ["a", "b", "c", "d", "e", "open"]) {
            ids.push((await createTicket(fixture.requester, nextFixtureKey(`queue-history-${label}`))).ticket.id);
        }
        const [a, b, c, d, e] = ids;
        if (a === undefined || b === undefined || c === undefined || d === undefined || e === undefined) {
            throw new Error("Expected five finished fixtures");
        }
        // Priority and age would give another order; b and c share the update time.
        for (const [id, status, priority, updatedAt] of [
            [a, "CLOSED", "P0", "2026-06-01T00:00:00.000Z"],
            [b, "CANCELLED", "P1", "2026-06-02T00:00:00.000Z"],
            [c, "CLOSED", "P3", "2026-06-02T00:00:00.000Z"],
            [d, "CLOSED", "P2", "2026-06-03T00:00:00.000Z"],
            [e, "CANCELLED", "P3", "2026-06-04T00:00:00.000Z"],
        ] as const) {
            await prisma.iTTicket.update({ where: { id }, data: { status, priority, updatedAt: new Date(updatedAt) } });
        }
        const page = (status: "HISTORY" | "CLOSED" | "CANCELLED" | "ALL", cursor?: string | null) =>
            listITOperatorTickets(fixture.operator.context, { status, limit: 2, ...(cursor ? { cursor } : {}) });
        const readAll = async (status: "HISTORY" | "CLOSED" | "CANCELLED"): Promise<number[]> => {
            const result: number[] = [];
            let cursor: string | null = null;
            do {
                const next: Awaited<ReturnType<typeof page>> = await page(status, cursor);
                result.push(...next.tickets.map(({ id }) => id));
                cursor = next.nextCursor;
            } while (cursor !== null);
            return result;
        };
        expect(await readAll("HISTORY")).toEqual([e, d, c, b, a]);
        expect(await readAll("CLOSED")).toEqual([d, c, a]);
        expect(await readAll("CANCELLED")).toEqual([e, b]);

        const first = await page("HISTORY");
        await expect(page("ALL", first.nextCursor)).rejects.toBeInstanceOf(ITTicketInputValidationError);

        // The last Ticket of page 1 changes, so it is now the newest.
        await prisma.iTTicket.update({ where: { id: d }, data: { updatedAt: new Date("2026-06-05T00:00:00.000Z") } });
        await expect(page("HISTORY", first.nextCursor)).rejects.toBeInstanceOf(ITTicketQueueCursorStaleError);
        expect(await readAll("HISTORY")).toEqual([d, e, c, b, a]);
    });

    it("keeps keyset pages stable for static data and rejects a cursor whose anchor moved", async () => {
        const fixture = await createFixture("queue-concurrency");
        await grant(fixture.operator.userId, "it.ticket.read");
        const tickets = [];
        for (const label of ["a", "b", "c", "d", "e"]) {
            tickets.push(await createTicket(fixture.requester, nextFixtureKey(`queue-concurrency-${label}`)));
        }
        const [a, b, c, d, e] = tickets.map(({ ticket }) => ticket.id);
        if (a === undefined || b === undefined || c === undefined || d === undefined || e === undefined) {
            throw new Error("Expected five queue fixtures");
        }
        // b and c share createdAt so the ID tie-breaker decides their order.
        const createdAtById = new Map([
            [a, "2026-06-01T00:00:00.000Z"],
            [b, "2026-06-02T00:00:00.000Z"],
            [c, "2026-06-02T00:00:00.000Z"],
            [d, "2026-06-03T00:00:00.000Z"],
            [e, "2026-06-04T00:00:00.000Z"],
        ]);
        for (const [ticketId, createdAt] of createdAtById) {
            await prisma.iTTicket.update({ where: { id: ticketId }, data: { createdAt: new Date(createdAt) } });
        }
        const operator = fixture.operator.context;
        const page = (cursor?: string) => listITOperatorTickets(operator, {
            limit: 2,
            ...(cursor === undefined ? {} : { cursor }),
        });
        const changePriority = async (ticketId: number, priority: "P1" | "P3") => {
            const current = await prisma.iTTicket.findUniqueOrThrow({ where: { id: ticketId } });
            await triageITTicket(operator, {
                ticketId,
                priority,
                reason: "ปรับลำดับระหว่างทดสอบคิว",
                expectedVersion: current.version,
            });
        };

        // Static result set: multiple pages within one priority, oldest first, ID tie-break.
        const staticIds: number[] = [];
        let cursor: string | undefined;
        do {
            const result = await page(cursor);
            staticIds.push(...result.tickets.map(({ id }) => id));
            cursor = result.nextCursor ?? undefined;
        } while (cursor !== undefined);
        expect(staticIds).toEqual([a, b, c, d, e]);

        // The anchor (b) moves P2 -> P3 after page 1: the continuation is stale.
        const first = await page();
        expect(first.tickets.map(({ id }) => id)).toEqual([a, b]);
        await changePriority(b, "P3");
        await expect(page(first.nextCursor ?? undefined))
            .rejects.toBeInstanceOf(ITTicketQueueCursorStaleError);

        // Reload: b now sorts last. A previously loaded non-anchor row (a) then
        // moves behind the cursor and is returned again on a later page.
        const reloaded = await page();
        expect(reloaded.tickets.map(({ id }) => id)).toEqual([a, c]);
        await changePriority(a, "P3");
        const continued: number[] = [];
        cursor = reloaded.nextCursor ?? undefined;
        while (cursor !== undefined) {
            const result = await page(cursor);
            continued.push(...result.tickets.map(({ id }) => id));
            cursor = result.nextCursor ?? undefined;
        }
        expect(continued).toEqual([d, e, a, b]);

        // An unseen row (e) moving ahead of an unchanged anchor is not detected
        // by the continuation; only a reload from the first page shows it.
        const beforeEscalation = await page();
        expect(beforeEscalation.tickets.map(({ id }) => id)).toEqual([c, d]);
        await changePriority(e, "P1");
        const afterEscalation = await page(beforeEscalation.nextCursor ?? undefined);
        expect(afterEscalation.tickets.map(({ id }) => id)).toEqual([a, b]);
        expect((await page()).tickets.map(({ id }) => id)).toEqual([e, c]);

        // Cursors stay bound to their filters.
        await expect(listITOperatorTickets(operator, {
            limit: 2,
            priority: "P2",
            cursor: beforeEscalation.nextCursor ?? undefined,
        })).rejects.toBeInstanceOf(ITTicketInputValidationError);
    });

    it("separates active work, awaiting closure, and history while keeping reopen and close valid", async () => {
        const fixture = await createFixture("queue-views");
        await grant(fixture.operator.userId, "it.ticket.read");
        await grant(fixture.operator.userId, "it.ticket.comment");
        const colleague = await createWorkforceUser("queue-views-colleague", fixture.departmentId);
        for (const capability of ["it.ticket.read", "it.ticket.comment", "it.ticket.manage"]) {
            await grant(colleague.userId, capability);
        }
        const operator = fixture.operator.context;
        const create = (label: string) => createTicket(fixture.requester, nextFixtureKey(`queue-views-${label}`));
        const advance = async (
            ticketId: number,
            statuses: readonly ITTicketStatus[],
        ): Promise<number> => {
            let version = (await prisma.iTTicket.findUniqueOrThrow({ where: { id: ticketId } })).version;
            for (const targetStatus of statuses) {
                version = (await moveITTicketStatus(operator, {
                    ticketId, targetStatus, expectedVersion: version,
                })).ticket.version;
            }
            return version;
        };
        const ids = async (
            input: Record<string, unknown>,
            reader: ITAuthorizationContext = operator,
        ): Promise<number[]> => {
            const collected: number[] = [];
            let cursor: string | undefined;
            do {
                const page = await listITOperatorTickets(reader, {
                    ...input,
                    limit: 1,
                    ...(cursor === undefined ? {} : { cursor }),
                });
                collected.push(...page.tickets.map(({ id }) => id));
                cursor = page.nextCursor ?? undefined;
            } while (cursor !== undefined);
            return collected;
        };
        /** Each count must equal the size of its unfiltered view, whatever the request filters are. */
        const expectCounts = async (
            reader: ITAuthorizationContext,
            expected: ITOperatorTicketList["viewCounts"],
        ): Promise<void> => {
            const { viewCounts } = await listITOperatorTickets(reader, {
                status: "HISTORY",
                priority: "P0",
                search: "ไม่มีรายการนี้",
            });
            expect(viewCounts).toEqual(expected);
            expect({
                unclaimed: (await ids({ status: "ACTIONABLE", assignmentState: "UNASSIGNED" }, reader)).length,
                mine: (await ids({ status: "ACTIONABLE", assigneeUserId: "me" }, reader)).length,
                waitingRequester: (await ids({ status: "WAITING_REQUESTER" }, reader)).length,
                awaitingClosure: (await ids({ status: "RESOLVED" }, reader)).length,
                active: (await ids({ status: "ACTIVE" }, reader)).length,
            }).toEqual(expected);
        };

        const active = (await create("active")).ticket.id;
        const resolvedA = (await create("resolved-a")).ticket.id;
        const resolvedB = (await create("resolved-b")).ticket.id;
        const closed = (await create("closed")).ticket.id;
        const cancelled = (await create("cancelled")).ticket.id;
        await advance(resolvedA, [ITTicketStatus.IN_PROGRESS, ITTicketStatus.RESOLVED]);
        await advance(resolvedB, [ITTicketStatus.IN_PROGRESS, ITTicketStatus.RESOLVED]);
        await advance(closed, [ITTicketStatus.IN_PROGRESS, ITTicketStatus.RESOLVED, ITTicketStatus.CLOSED]);
        await advance(cancelled, [ITTicketStatus.CANCELLED]);

        expect(await ids({})).toEqual([active]);
        expect(await ids({ status: "RESOLVED" })).toEqual([resolvedA, resolvedB]);
        expect((await ids({ status: "HISTORY" })).sort()).toEqual([closed, cancelled].sort());
        expect((await ids({ status: "ALL" })).sort())
            .toEqual([active, resolvedA, resolvedB, closed, cancelled].sort());
        expect(await ids({ status: "RESOLVED", type: "INCIDENT", assignmentState: "UNASSIGNED" }))
            .toEqual([resolvedA, resolvedB]);
        expect(await ids({ status: "RESOLVED", priority: "P0" })).toEqual([]);

        const initialCounts = { unclaimed: 1, mine: 0, waitingRequester: 0, awaitingClosure: 2, active: 1 };
        await expectCounts(operator, initialCounts);
        await expectCounts(colleague.context, initialCounts);

        // RESOLVED -> IN_PROGRESS returns to active work; RESOLVED -> CLOSED moves to history.
        await advance(resolvedA, [ITTicketStatus.IN_PROGRESS]);
        await advance(resolvedB, [ITTicketStatus.CLOSED]);
        expect(await ids({})).toEqual([active, resolvedA]);
        expect(await ids({ status: "RESOLVED" })).toEqual([]);
        expect(await ids({ status: "HISTORY" })).toContain(resolvedB);
        const reopenedCounts = { unclaimed: 2, mine: 0, waitingRequester: 0, awaitingClosure: 0, active: 2 };
        await expectCounts(operator, reopenedCounts);

        // Assignment moves a Ticket from unclaimed to that operator only.
        const assign = async (ticketId: number, assigneeUserId: number): Promise<void> => {
            const { version } = await prisma.iTTicket.findUniqueOrThrow({ where: { id: ticketId } });
            await triageITTicket(operator, { ticketId, assigneeUserId, expectedVersion: version });
        };
        await assign(active, colleague.userId);
        await expectCounts(operator, { ...reopenedCounts, unclaimed: 1 });
        await expectCounts(colleague.context, { ...reopenedCounts, unclaimed: 1, mine: 1 });
        expect(await ids({ status: "ACTIONABLE", assigneeUserId: "me" }, colleague.context)).toEqual([active]);

        // Waiting for the requester leaves both work views but stays active.
        await assign(resolvedA, fixture.operator.userId);
        await expectCounts(operator, { ...reopenedCounts, unclaimed: 0, mine: 1 });
        await advance(resolvedA, [ITTicketStatus.WAITING_REQUESTER]);
        const waitingCounts = { unclaimed: 0, mine: 0, waitingRequester: 1, awaitingClosure: 0, active: 2 };
        await expectCounts(operator, waitingCounts);
        await expectCounts(colleague.context, { ...waitingCounts, mine: 1 });

        // The view is not authority: an OWN-only requester cannot read any view or count.
        await expect(listITOperatorTickets(fixture.requester.context, { status: "RESOLVED" }))
            .rejects.toMatchObject({ name: "ITCapabilityDeniedError" });
    });

    it.each(OPERATOR_ELIGIBILITY_LOSSES)("returns Tickets to the unclaimed queue while the assignee has $reason", async ({ lose, restore }) => {
        const fixture = await createFixture("needs-assignee");
        await grantOperatorMessages(fixture.operator);
        const leaver = await createWorkforceUser("needs-assignee-leaver", fixture.departmentId);
        await grant(leaver.userId, "it.ticket.manage");
        await grantOperatorMessages(leaver);
        const operator = fixture.operator.context;
        const create = async (title: string, assigneeUserId: number | null, status: ITTicketStatus = "IN_PROGRESS") => {
            const { ticket } = await createTicket(fixture.requester, nextFixtureKey("needs-assignee"), {
                type: "INCIDENT", title, description: "รายละเอียด",
            });
            await prisma.iTTicket.update({
                where: { id: ticket.id }, data: { assignedToUserId: assigneeUserId, status },
            });
            return ticket.id;
        };
        const empty = await create("จอไม่ติด ไม่มีผู้รับผิดชอบ", null);
        const first = await create("จอไม่ติด งานที่หนึ่ง", leaver.userId);
        const second = await create("เครื่องพิมพ์ งานที่สอง", leaver.userId, "OPEN");
        const waiting = await create("จอไม่ติด รอผู้แจ้ง", leaver.userId, "WAITING_REQUESTER");
        const closed = await create("จอไม่ติด ปิดแล้ว", leaver.userId, "CLOSED");
        const mine = await create("จอไม่ติด ของเพื่อนร่วมทีม", fixture.operator.userId);
        /** One row per page, so every list also crosses the cursor. */
        const ids = async (input: Record<string, unknown>): Promise<number[]> => {
            const collected: number[] = [];
            let cursor: string | undefined;
            do {
                const page = await listITOperatorTickets(operator, {
                    ...input, limit: 1, ...(cursor === undefined ? {} : { cursor }),
                });
                collected.push(...page.tickets.map(({ id }) => id));
                cursor = page.nextCursor ?? undefined;
            } while (cursor !== undefined);
            return collected;
        };
        const unclaimed = { status: "ACTIONABLE", assignmentState: "UNASSIGNED" };
        const expectOwned = async (): Promise<void> => {
            expect(await ids(unclaimed)).toEqual([empty]);
            expect(await ids({ assignmentState: "ASSIGNED" })).toEqual([first, second, waiting, mine]);
            expect((await getITOperatorTicket(operator, first)).needsAssignee).toBe(false);
            expect((await listITOperatorTickets(operator, {})).viewCounts.unclaimed).toBe(1);
        };
        await expectOwned();

        await lose(leaver);
        expect(await ids(unclaimed)).toEqual([empty, first, second]);
        expect((await listITOperatorTickets(operator, {})).viewCounts).toMatchObject({ unclaimed: 3, mine: 1 });
        expect(await ids({ ...unclaimed, search: "จอไม่ติด" })).toEqual([empty, first]);
        // Every status: the two filters share no Ticket and miss none.
        expect(await ids({ status: "ALL", assignmentState: "UNASSIGNED" })).toEqual([empty, first, second, waiting]);
        expect(await ids({ status: "ALL", assignmentState: "ASSIGNED" })).toEqual([closed, mine]);
        // A named person is still matched by the stored assignee.
        expect(await ids({ status: "ALL", assigneeUserId: leaver.userId })).toEqual([first, second, waiting, closed]);
        expect(await getITOperatorTicket(operator, first)).toMatchObject({
            needsAssignee: true, assignee: { userId: leaver.userId },
        });
        expect((await getITOperatorTicket(operator, closed)).needsAssignee).toBe(false);

        // The permission comes back, so the Tickets are that person's again.
        await restore(leaver);
        await expectOwned();
        await expect(claimITTicket(operator, { ticketId: first, expectedVersion: 1 }))
            .rejects.toBeInstanceOf(ITTicketAlreadyAssignedError);

        await lose(leaver);
        const claimed = await claimITTicket(operator, { ticketId: first, expectedVersion: 1 });
        expect(claimed.ticket).toMatchObject({ assignedToUserId: fixture.operator.userId, version: 2 });
        expect((await eventsFor(first)).at(-1)).toMatchObject({
            kind: "ASSIGNED", fromAssigneeUserId: leaver.userId, toAssigneeUserId: fixture.operator.userId,
        });
        const audit = await prisma.auditLog.findFirstOrThrow({
            where: { entityType: "ITTicket", entityId: first, action: "TICKET_ASSIGN" },
        });
        expect(audit.userId).toBe(fixture.operator.userId);
        expect(JSON.parse(audit.details ?? "null")).toMatchObject({
            before: { assignedToUserId: leaver.userId },
            after: { assignedToUserId: fixture.operator.userId },
        });
        expect(await ids(unclaimed)).toEqual([empty, second]);
    });

    it("searches titles, requester names and Ticket IDs, and paginates a searched view", async () => {
        const fixture = await createFixture("queue-search");
        await grantOperatorMessages(fixture.operator);
        const operator = fixture.operator.context;
        const named = await createWorkforceUser("queue-search-named", fixture.departmentId);
        await prisma.employee.update({
            where: { id: named.employeeId },
            data: { firstName: "อารี", lastName: "ใจเย็น", nickname: "แป้งหอม" },
        });
        const create = async (requester: WorkforceUser, title: string): Promise<number> =>
            (await createTicket(requester, nextFixtureKey("queue-search"), {
                type: "INCIDENT",
                title,
                description: "ข้อความเฉพาะในรายละเอียด",
            })).ticket.id;
        const search = async (input: Record<string, unknown>, limit = 25): Promise<number[]> => {
            const collected: number[] = [];
            let cursor: string | undefined;
            do {
                const page = await listITOperatorTickets(operator, {
                    ...input,
                    limit,
                    ...(cursor === undefined ? {} : { cursor }),
                });
                collected.push(...page.tickets.map(({ id }) => id));
                cursor = page.nextCursor ?? undefined;
            } while (cursor !== undefined);
            return collected;
        };

        const printerA = await create(fixture.requester, "เครื่องพิมพ์ชั้นล่างใช้งานไม่ได้");
        const vpn = await create(named, "เชื่อมต่อ VPN ไม่ได้");
        const printerB = await create(named, "ขอหมึกเครื่องพิมพ์");
        const printerC = await create(fixture.requester, "เครื่องพิมพ์กระดาษติด");
        const { version } = await prisma.iTTicket.findUniqueOrThrow({ where: { id: printerC } });
        await moveITTicketStatus(operator, {
            ticketId: printerC, targetStatus: ITTicketStatus.CANCELLED, expectedVersion: version,
        });

        expect(await search({ search: "เครื่องพิมพ์" })).toEqual([printerA, printerB]);
        expect(await search({ search: "อารี ใจเย็น" })).toEqual([vpn, printerB]);
        expect(await search({ search: "แป้งหอม" })).toEqual([vpn, printerB]);
        expect(await search({ search: "อารี เครื่องพิมพ์" })).toEqual([printerB]);
        expect(await search({ search: `#${vpn}` })).toEqual([vpn]);
        expect(await search({ search: "ข้อความเฉพาะในรายละเอียด" })).toEqual([]);

        expect(await search({ search: "เครื่องพิมพ์", status: "HISTORY" })).toEqual([printerC]);
        expect(await search({
            search: "เครื่องพิมพ์",
            status: "ACTIONABLE",
            assignmentState: "UNASSIGNED",
        })).toEqual([printerA, printerB]);
        expect(await search({ search: "เครื่องพิมพ์", status: "ALL" }, 1))
            .toEqual([printerA, printerB, printerC]);
    });

    it("rolls back Ticket and idempotency writes when event persistence fails", async () => {
        const fixture = await createFixture("create-rollback");
        await createEventFailureTrigger();

        try {
            await expect(createTicket(fixture.requester)).rejects.toBeDefined();
        } finally {
            await dropEventFailureTrigger();
        }

        expect(await prisma.iTTicket.count({
            where: { requesterUserId: fixture.requester.userId },
        })).toBe(0);
        expect(await prisma.iTTicketEvent.count({
            where: { ticket: { requesterUserId: fixture.requester.userId } },
        })).toBe(0);
        expect(await prisma.iTTicketCreateIdempotency.count({
            where: { requesterUserId: fixture.requester.userId },
        })).toBe(0);
    });

    it("allows default creation for USER and ADMIN while denying inactive or corruptly configured actors", async () => {
        const department = await createDepartment("create-auth");
        const user = await createWorkforceUser("create-auth-user", department.id);
        const admin = await createWorkforceUser("create-auth-admin", department.id, {
            role: Role.ADMIN,
        });
        await expect(createTicket(user)).resolves.toMatchObject({ replayed: false });
        await expect(createTicket(admin)).resolves.toMatchObject({ replayed: false });

        const inactive = await createWorkforceUser("create-auth-inactive", department.id, {
            employeeStatus: "INACTIVE",
        });
        await expect(createTicket(inactive)).rejects.toBeInstanceOf(ITWorkforceDeniedError);

        const corrupt = await createWorkforceUser("create-auth-corrupt", department.id);
        await grant(corrupt.userId, "it.ticket.create");
        await expect(createTicket(corrupt)).rejects.toMatchObject({
            name: "AuthorizationConfigurationError",
            code: "UNSUPPORTED_PERSISTED_SCOPE",
        } satisfies Partial<AuthorizationConfigurationError>);
    });

    it("rechecks operator workforce and manage authority in the mutation transaction", async () => {
        const fixture = await createFixture("mutation-revalidation");
        const created = await createTicket(fixture.requester);
        const staleProjection = await prisma.$transaction((tx) =>
            hasConfiguredCapabilityScopeForUser({
                userId: fixture.operator.userId,
                capability: "it.ticket.manage",
                scope: "ALL",
                channel: "DASHBOARD",
            }, tx),
        );
        expect(staleProjection).toBe(true);
        await prisma.userCapabilityGrant.delete({
            where: {
                userId_capabilityKey_scope: {
                    userId: fixture.operator.userId,
                    capabilityKey: "it.ticket.manage",
                    scope: "ALL",
                },
            },
        });

        await expect(transitionITTicketStatus(fixture.operator.context, {
            ticketId: created.ticket.id,
            targetStatus: ITTicketStatus.IN_PROGRESS,
            expectedVersion: 1,
        })).rejects.toMatchObject({ name: "ITCapabilityDeniedError" });
        expect(await prisma.iTTicket.findUniqueOrThrow({
            where: { id: created.ticket.id },
        })).toMatchObject({ status: ITTicketStatus.OPEN, version: 1 });

        await grant(fixture.operator.userId, "it.ticket.manage");
        await prisma.employee.update({
            where: { id: fixture.operator.employeeId },
            data: { status: "INACTIVE" },
        });
        await expect(transitionITTicketStatus(fixture.operator.context, {
            ticketId: created.ticket.id,
            targetStatus: ITTicketStatus.IN_PROGRESS,
            expectedVersion: 1,
        })).rejects.toBeInstanceOf(ITWorkforceDeniedError);
    });

    it("reopens and closes resolved Tickets while preserving atomic status history", async () => {
        const fixture = await createFixture("status-flow");
        await grantOperatorMessages(fixture.operator);
        const created = await createTicket(fixture.requester);
        const transitions = [
            { from: ITTicketStatus.OPEN, to: ITTicketStatus.IN_PROGRESS },
            { from: ITTicketStatus.IN_PROGRESS, to: ITTicketStatus.WAITING_REQUESTER },
            { from: ITTicketStatus.WAITING_REQUESTER, to: ITTicketStatus.IN_PROGRESS },
            { from: ITTicketStatus.IN_PROGRESS, to: ITTicketStatus.RESOLVED },
            { from: ITTicketStatus.RESOLVED, to: ITTicketStatus.IN_PROGRESS },
            { from: ITTicketStatus.IN_PROGRESS, to: ITTicketStatus.RESOLVED },
            { from: ITTicketStatus.RESOLVED, to: ITTicketStatus.CLOSED },
        ] as const;

        await expect(transitionITTicketStatus(fixture.operator.context, {
            ticketId: created.ticket.id,
            targetStatus: ITTicketStatus.RESOLVED,
            expectedVersion: 1,
        })).rejects.toBeInstanceOf(ITTicketInvalidTransitionError);
        await expect(transitionITTicketStatus(fixture.operator.context, {
            ticketId: created.ticket.id,
            targetStatus: ITTicketStatus.CLOSED,
            expectedVersion: 1,
        })).rejects.toBeInstanceOf(ITTicketInvalidTransitionError);

        let expectedVersion = 1;
        let resolvedAt: Date | null = null;
        for (const transition of transitions) {
            const changed = await moveITTicketStatus(fixture.operator.context, {
                ticketId: created.ticket.id,
                targetStatus: transition.to,
                expectedVersion,
            });
            expectedVersion += 1;
            expect(changed).toMatchObject({
                changed: true,
                ticket: { status: transition.to, version: expectedVersion },
            });
            if (transition.to === ITTicketStatus.RESOLVED) {
                expect(changed.ticket.resolvedAt).toBeInstanceOf(Date);
                resolvedAt = changed.ticket.resolvedAt;
            } else if (transition.from === ITTicketStatus.RESOLVED
                && transition.to === ITTicketStatus.IN_PROGRESS) {
                expect(changed.ticket.resolvedAt).toBeNull();
                resolvedAt = null;
            } else if (transition.to === ITTicketStatus.CLOSED) {
                expect(changed.ticket.resolvedAt).toEqual(resolvedAt);
            }
            if (transition.to === ITTicketStatus.WAITING_REQUESTER) {
                await expect(transitionITTicketStatus(fixture.operator.context, {
                    ticketId: created.ticket.id,
                    targetStatus: ITTicketStatus.RESOLVED,
                    expectedVersion,
                })).rejects.toBeInstanceOf(ITTicketInvalidTransitionError);
            } else if (transition.from === ITTicketStatus.IN_PROGRESS
                && transition.to === ITTicketStatus.RESOLVED) {
                await expect(moveITTicketStatus(fixture.operator.context, {
                    ticketId: created.ticket.id,
                    targetStatus: ITTicketStatus.CANCELLED,
                    expectedVersion,
                })).rejects.toBeInstanceOf(ITTicketInvalidTransitionError);
            }
        }

        const ticket = await prisma.iTTicket.findUniqueOrThrow({
            where: { id: created.ticket.id },
        });
        expect(ticket.status).toBe(ITTicketStatus.CLOSED);
        expect(ticket.resolvedAt).toEqual(resolvedAt);
        const events = await eventsFor(ticket.id);
        expect(events.map((event) => [event.kind, event.fromStatus, event.toStatus]))
            .toEqual([
                ["CREATED", null, null],
                ...transitions.map(({ from, to }) => ["STATUS_CHANGED", from, to]),
            ]);
        expect(events.slice(1).every((event) => event.actorUserId === fixture.operator.userId))
            .toBe(true);
        expect(events.every((event, index) => {
            const previousEvent = events[index - 1];
            if (previousEvent === undefined) return true;
            return previousEvent.occurredAt < event.occurredAt
                || (previousEvent.occurredAt.getTime() === event.occurredAt.getTime()
                    && previousEvent.id < event.id);
        })).toBe(true);
        const finalResolvedEvent = events
            .filter((event) => event.toStatus === ITTicketStatus.RESOLVED)
            .at(-1);
        expect(finalResolvedEvent?.occurredAt).toEqual(ticket.resolvedAt);

        const statusAudits = await prisma.auditLog.findMany({
            where: {
                entityType: "ITTicket",
                entityId: ticket.id,
                action: "TICKET_STATUS_CHANGE",
            },
            orderBy: { id: "asc" },
            select: { userId: true, details: true },
        });
        expect(statusAudits).toHaveLength(transitions.length);
        expect(statusAudits.every((audit) => audit.userId === fixture.operator.userId)).toBe(true);
        expect(statusAudits.slice(0, 3).map((audit) =>
            JSON.parse(audit.details ?? "null"),
        )).toEqual([
            {
                before: { status: "OPEN", resolvedAt: null },
                after: { status: "IN_PROGRESS", resolvedAt: null },
                metadata: { channel: "DASHBOARD" },
            },
            {
                before: { status: "IN_PROGRESS", resolvedAt: null },
                after: { status: "WAITING_REQUESTER", resolvedAt: null },
                metadata: { channel: "DASHBOARD" },
            },
            {
                before: { status: "WAITING_REQUESTER", resolvedAt: null },
                after: { status: "IN_PROGRESS", resolvedAt: null },
                metadata: { channel: "DASHBOARD" },
            },
        ]);
        expect(JSON.parse(statusAudits[3]?.details ?? "null")).toEqual({
            before: { status: "IN_PROGRESS", resolvedAt: null },
            after: {
                status: "RESOLVED",
                resolvedAt: expect.any(String),
            },
            metadata: { channel: "DASHBOARD" },
        });

        expect(JSON.parse(statusAudits[4]?.details ?? "null")).toMatchObject({
            before: { status: "RESOLVED", resolvedAt: expect.any(String) },
            after: { status: "IN_PROGRESS", resolvedAt: null },
            metadata: { channel: "DASHBOARD" },
        });
        expect(JSON.parse(statusAudits[6]?.details ?? "null")).toEqual({
            before: { status: "RESOLVED", resolvedAt: ticket.resolvedAt?.toISOString() },
            after: { status: "CLOSED", resolvedAt: ticket.resolvedAt?.toISOString() },
            metadata: { channel: "DASHBOARD" },
        });

        await expect(transitionITTicketStatus(fixture.operator.context, {
            ticketId: ticket.id,
            targetStatus: ITTicketStatus.IN_PROGRESS,
            expectedVersion: expectedVersion,
        })).rejects.toBeInstanceOf(ITTicketInvalidTransitionError);
        await expect(moveITTicketStatus(fixture.operator.context, {
            ticketId: ticket.id,
            targetStatus: ITTicketStatus.CANCELLED,
            expectedVersion: expectedVersion,
        })).rejects.toBeInstanceOf(ITTicketInvalidTransitionError);
        expect(await prisma.iTTicketEvent.count({ where: { ticketId: ticket.id } }))
            .toBe(transitions.length + 1);
        expect(await prisma.auditLog.count({
            where: { entityType: "ITTicket", entityId: ticket.id, action: "TICKET_STATUS_CHANGE" },
        })).toBe(transitions.length);
    });

    it("cancels OPEN, IN_PROGRESS, or WAITING_REQUESTER Tickets without resolving them", async () => {
        const fixture = await createFixture("status-cancel");
        await grantOperatorMessages(fixture.operator);
        const cancellationPaths = [
            { beforeCancel: ITTicketStatus.OPEN, targets: [] },
            { beforeCancel: ITTicketStatus.IN_PROGRESS, targets: [ITTicketStatus.IN_PROGRESS] },
            {
                beforeCancel: ITTicketStatus.WAITING_REQUESTER,
                targets: [ITTicketStatus.IN_PROGRESS, ITTicketStatus.WAITING_REQUESTER],
            },
        ] as const;

        for (const path of cancellationPaths) {
            const created = await createTicket(fixture.requester);
            let expectedVersion = 1;
            let currentStatus: ITTicketStatus = ITTicketStatus.OPEN;
            for (const targetStatus of path.targets) {
                const result = await moveITTicketStatus(fixture.operator.context, {
                    ticketId: created.ticket.id,
                    targetStatus,
                    expectedVersion,
                });
                currentStatus = targetStatus;
                expectedVersion += 1;
                expect(result.ticket.status).toBe(currentStatus);
            }
            expect(currentStatus).toBe(path.beforeCancel);

            const cancelled = await moveITTicketStatus(fixture.operator.context, {
                ticketId: created.ticket.id,
                targetStatus: ITTicketStatus.CANCELLED,
                expectedVersion,
            });
            expect(cancelled).toMatchObject({
                changed: true,
                ticket: {
                    status: ITTicketStatus.CANCELLED,
                    resolvedAt: null,
                    version: expectedVersion + 1,
                },
            });
            const events = await eventsFor(created.ticket.id);
            expect(events.at(-1)).toMatchObject({
                kind: "STATUS_CHANGED",
                fromStatus: path.beforeCancel,
                toStatus: ITTicketStatus.CANCELLED,
                actorUserId: fixture.operator.userId,
            });

            await expect(transitionITTicketStatus(fixture.operator.context, {
                ticketId: created.ticket.id,
                targetStatus: ITTicketStatus.IN_PROGRESS,
                expectedVersion: expectedVersion + 1,
            })).rejects.toBeInstanceOf(ITTicketInvalidTransitionError);
            expect(await prisma.iTTicketEvent.count({ where: { ticketId: created.ticket.id } }))
                .toBe(path.targets.length + 2);
        }
    });

    it("assigns only eligible configured operators and records assign, reassign, and unassign facts", async () => {
        const fixture = await createFixture("assignment-flow");
        const ticket = await createTicket(fixture.requester);
        const firstAssignee = await createWorkforceUser(
            "assignment-first",
            fixture.departmentId,
        );
        const secondAssignee = await createWorkforceUser(
            "assignment-second",
            fixture.departmentId,
        );
        await grantAssigneeUsingAllSources(firstAssignee.userId, "first-assignee");
        await grant(secondAssignee.userId, "it.ticket.read");
        await grant(secondAssignee.userId, "it.ticket.comment");
        await grant(secondAssignee.userId, "it.ticket.manage");

        const assigned = await triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            assigneeUserId: firstAssignee.userId,
            expectedVersion: 1,
        });
        expect(assigned).toMatchObject({
            changed: true,
            ticket: { assignedToUserId: firstAssignee.userId, version: 2 },
        });
        const sameAssignee = await triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            assigneeUserId: firstAssignee.userId,
            expectedVersion: 2,
        });
        expect(sameAssignee).toMatchObject({ changed: false, ticket: { version: 2 } });

        const reassigned = await triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            assigneeUserId: secondAssignee.userId,
            expectedVersion: 2,
        });
        expect(reassigned.ticket.version).toBe(3);
        const unassigned = await triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            assigneeUserId: null,
            expectedVersion: 3,
        });
        expect(unassigned).toMatchObject({
            changed: true,
            ticket: { assignedToUserId: null, version: 4 },
        });
        const alreadyUnassigned = await triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            assigneeUserId: null,
            expectedVersion: 4,
        });
        expect(alreadyUnassigned).toMatchObject({ changed: false, ticket: { version: 4 } });

        const assignmentEvents = (await eventsFor(ticket.ticket.id)).slice(1);
        expect(assignmentEvents.map((event) => ({
            kind: event.kind,
            from: event.fromAssigneeUserId,
            to: event.toAssigneeUserId,
        }))).toEqual([
            { kind: "ASSIGNED", from: null, to: firstAssignee.userId },
            { kind: "ASSIGNED", from: firstAssignee.userId, to: secondAssignee.userId },
            { kind: "UNASSIGNED", from: secondAssignee.userId, to: null },
        ]);
        const assignmentAudits = await prisma.auditLog.findMany({
            where: {
                entityType: "ITTicket",
                entityId: ticket.ticket.id,
                action: "TICKET_ASSIGN",
            },
            orderBy: { id: "asc" },
            select: { details: true },
        });
        expect(assignmentAudits.map((audit) => JSON.parse(audit.details ?? "null"))).toEqual([
            {
                before: { assignedToUserId: null },
                after: { assignedToUserId: firstAssignee.userId },
                metadata: { channel: "DASHBOARD" },
            },
            {
                before: { assignedToUserId: firstAssignee.userId },
                after: { assignedToUserId: secondAssignee.userId },
                metadata: { channel: "DASHBOARD" },
            },
            {
                before: { assignedToUserId: secondAssignee.userId },
                after: { assignedToUserId: null },
                metadata: { channel: "DASHBOARD" },
            },
        ]);
        await expect(triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            assigneeUserId: null,
            expectedVersion: 3,
        })).rejects.toBeInstanceOf(ITTicketMutationConflictError);
    });

    it("denies every independently missing assignee condition, defaults, ADMIN, analytics-only, and inactive workforce", async () => {
        const fixture = await createFixture("assignment-denials");
        const ticket = await createTicket(fixture.requester);
        const missingCapabilities = [
            "it.ticket.read",
            "it.ticket.comment",
            "it.ticket.manage",
        ] as const;

        for (const missingCapability of missingCapabilities) {
            const target = await createWorkforceUser(
                `missing-${missingCapability.split(".").at(-1)}`,
                fixture.departmentId,
            );
            for (const capability of missingCapabilities) {
                if (capability !== missingCapability) await grant(target.userId, capability);
            }
            await expect(triageITTicket(fixture.operator.context, {
                ticketId: ticket.ticket.id,
                assigneeUserId: target.userId,
                expectedVersion: 1,
            })).rejects.toBeInstanceOf(ITTicketAssigneeNotEligibleError);
        }

        await expect(triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            assigneeUserId: fixture.requester.userId,
            expectedVersion: 1,
        })).rejects.toBeInstanceOf(ITTicketAssigneeNotEligibleError);

        const admin = await createWorkforceUser("assignment-admin", fixture.departmentId, {
            role: Role.ADMIN,
        });
        await expect(triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            assigneeUserId: admin.userId,
            expectedVersion: 1,
        })).rejects.toBeInstanceOf(ITTicketAssigneeNotEligibleError);

        const analyticsOnly = await createWorkforceUser(
            "assignment-analytics-only",
            fixture.departmentId,
        );
        await grant(analyticsOnly.userId, "it.analytics.read");
        await expect(triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            assigneeUserId: analyticsOnly.userId,
            expectedVersion: 1,
        })).rejects.toBeInstanceOf(ITTicketAssigneeNotEligibleError);

        const inactive = await createWorkforceUser(
            "assignment-inactive",
            fixture.departmentId,
        );
        await grant(inactive.userId, "it.ticket.read");
        await grant(inactive.userId, "it.ticket.comment");
        await grant(inactive.userId, "it.ticket.manage");
        await prisma.employee.update({
            where: { id: inactive.employeeId },
            data: { status: "SUSPENDED" },
        });
        await expect(triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            assigneeUserId: inactive.userId,
            expectedVersion: 1,
        })).rejects.toBeInstanceOf(ITTicketAssigneeNotEligibleError);

        expect(await prisma.iTTicket.findUniqueOrThrow({
            where: { id: ticket.ticket.id },
        })).toMatchObject({ assignedToUserId: null, version: 1 });
        expect(await prisma.iTTicketEvent.count({ where: { ticketId: ticket.ticket.id } }))
            .toBe(1);
    });

    it("rechecks assignee grants after a previously eligible projection is revoked", async () => {
        const fixture = await createFixture("assignment-revocation");
        const ticket = await createTicket(fixture.requester);
        const target = await createWorkforceUser("assignment-revoked-target", fixture.departmentId);
        await grantAssigneeUsingAllSources(target.userId, "revoked-target");
        await expect(prisma.$transaction((tx) => hasConfiguredCapabilityScopeForUser({
            userId: target.userId,
            capability: "it.ticket.comment",
            scope: "ALL",
            channel: "DASHBOARD",
        }, tx))).resolves.toBe(true);
        await prisma.teamRoleCapabilityGrant.deleteMany({
            where: {
                teamRole: { memberships: { some: { userId: target.userId } } },
                capabilityKey: "it.ticket.comment",
            },
        });

        await expect(triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            assigneeUserId: target.userId,
            expectedVersion: 1,
        })).rejects.toBeInstanceOf(ITTicketAssigneeNotEligibleError);
        expect(await prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.ticket.id } }))
            .toMatchObject({ assignedToUserId: null, version: 1 });
    });

    it("classifies and clears categories without version or event churn on no-op", async () => {
        const fixture = await createFixture("category-flow");
        await grant(fixture.operator.userId, "it.ticket.read");
        const ticket = await createTicket(fixture.requester);
        const reference = await getITOperatorReferenceData(fixture.operator.context);
        const canonicalKeys = new Set<string>(IT_TICKET_CATEGORY_SEEDS.map(({ key }) => key));
        const canonicalReferenceCategories = reference.categories
            .filter(({ key }) => canonicalKeys.has(key))
            .sort((left, right) => left.key.localeCompare(right.key));
        const expectedCanonicalCategories = IT_TICKET_CATEGORY_SEEDS
            .map(({ key, name }) => ({ key, name }))
            .sort((left, right) => left.key.localeCompare(right.key));
        expect(canonicalReferenceCategories.map(({ key, name }) => ({ key, name })))
            .toEqual(expectedCanonicalCategories);
        expect(new Set(canonicalReferenceCategories.map(({ key }) => key)).size)
            .toBe(IT_TICKET_CATEGORY_SEEDS.length);
        const firstReferenceCategory = canonicalReferenceCategories[0];
        expect(firstReferenceCategory).toBeDefined();
        if (firstReferenceCategory) {
            expect(Object.keys(firstReferenceCategory).sort()).toEqual(["id", "key", "name"]);
        }

        const activeCategory = await prisma.iTTicketCategory.findUniqueOrThrow({
            where: { key: "HARDWARE" },
        });
        expect(activeCategory).toMatchObject({
            name: "อุปกรณ์คอมพิวเตอร์",
            isActive: true,
        });
        const inactiveCategory = await prisma.iTTicketCategory.create({
            data: {
                key: nextFixtureKey("category-inactive"),
                name: "หมวดหมู่เดิม",
                isActive: false,
            },
        });

        await expect(triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            categoryId: 999_999_999,
            expectedVersion: 1,
        })).rejects.toBeInstanceOf(ITTicketCategoryNotFoundError);
        await expect(triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            categoryId: inactiveCategory.id,
            expectedVersion: 1,
        })).rejects.toBeInstanceOf(ITTicketCategoryInactiveError);

        const set = await triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            categoryId: activeCategory.id,
            expectedVersion: 1,
        });
        expect(set).toMatchObject({
            changed: true,
            ticket: { categoryId: activeCategory.id, version: 2 },
        });
        const same = await triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            categoryId: activeCategory.id,
            expectedVersion: 2,
        });
        expect(same).toMatchObject({ changed: false, ticket: { version: 2 } });
        await prisma.iTTicketCategory.update({
            where: { id: activeCategory.id },
            data: { isActive: false },
        });
        const referenceAfterDeactivation = await getITOperatorReferenceData(fixture.operator.context);
        expect(referenceAfterDeactivation.categories.some(({ key }) => key === activeCategory.key))
            .toBe(false);
        await expect(prisma.iTTicket.findUnique({
            where: { id: ticket.ticket.id },
            include: { category: true },
        })).resolves.toMatchObject({
            categoryId: activeCategory.id,
            category: { isActive: false },
        });

        const cleared = await triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            categoryId: null,
            expectedVersion: 2,
        });
        expect(cleared).toMatchObject({
            changed: true,
            ticket: { categoryId: null, version: 3 },
        });
        const stillClear = await triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            categoryId: null,
            expectedVersion: 3,
        });
        expect(stillClear).toMatchObject({ changed: false, ticket: { version: 3 } });
        await expect(triageITTicket(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            categoryId: null,
            expectedVersion: 2,
        })).rejects.toBeInstanceOf(ITTicketMutationConflictError);

        const events = (await eventsFor(ticket.ticket.id)).slice(1);
        expect(events.map((event) => ({
            kind: event.kind,
            from: event.fromCategoryId,
            to: event.toCategoryId,
        }))).toEqual([
            { kind: "CATEGORY_CHANGED", from: null, to: activeCategory.id },
            { kind: "CATEGORY_CHANGED", from: activeCategory.id, to: null },
        ]);
        const categoryAudits = await prisma.auditLog.findMany({
            where: {
                entityType: "ITTicket",
                entityId: ticket.ticket.id,
                action: "TICKET_UPDATE",
            },
            orderBy: { id: "asc" },
            select: { details: true },
        });
        expect(categoryAudits.map((audit) => JSON.parse(audit.details ?? "null"))).toEqual([
            {
                before: { categoryId: null },
                after: { categoryId: activeCategory.id },
                metadata: { change: "CATEGORY", channel: "DASHBOARD" },
            },
            {
                before: { categoryId: activeCategory.id },
                after: { categoryId: null },
                metadata: { change: "CATEGORY", channel: "DASHBOARD" },
            },
        ]);
    });

    it("allows only one competing mutation to claim an expected version", async () => {
        const fixture = await createFixture("mutation-race");
        const ticket = await createTicket(fixture.requester);
        const assignee = await createWorkforceUser("mutation-race-target", fixture.departmentId);
        await grantAssigneeUsingAllSources(assignee.userId, "mutation-race-target");

        const results = await Promise.allSettled([
            transitionITTicketStatus(fixture.operator.context, {
                ticketId: ticket.ticket.id,
                targetStatus: ITTicketStatus.IN_PROGRESS,
                expectedVersion: 1,
            }),
            triageITTicket(fixture.operator.context, {
                ticketId: ticket.ticket.id,
                assigneeUserId: assignee.userId,
                expectedVersion: 1,
            }),
        ]);

        expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
        const rejected = results.find((result) => result.status === "rejected");
        expect(rejected?.status).toBe("rejected");
        if (rejected?.status === "rejected") {
            expect(rejected.reason).toBeInstanceOf(ITTicketMutationConflictError);
        }
        const current = await prisma.iTTicket.findUniqueOrThrow({
            where: { id: ticket.ticket.id },
        });
        expect(current.version).toBe(2);
        expect(await prisma.iTTicketEvent.count({ where: { ticketId: ticket.ticket.id } }))
            .toBe(2);
    });

    it("claims every active status for the actor and only starts OPEN work", async () => {
        const fixture = await createFixture("claim-status");
        await grantOperatorMessages(fixture.operator);

        for (const status of ["OPEN", "IN_PROGRESS", "WAITING_REQUESTER"] as const) {
            const { ticket } = await createTicket(fixture.requester);
            await prisma.iTTicket.update({ where: { id: ticket.id }, data: { status } });

            const claimed = await claimITTicket(fixture.operator.context, {
                ticketId: ticket.id, expectedVersion: 1,
            });

            expect(claimed.ticket).toMatchObject({
                version: 2,
                assignedToUserId: fixture.operator.userId,
                status: status === "OPEN" ? "IN_PROGRESS" : status,
            });
            const expectedKinds = status === "OPEN" ? ["ASSIGNED", "STATUS_CHANGED"] : ["ASSIGNED"];
            expect((await eventsFor(ticket.id)).slice(1).map(({ kind }) => kind)).toEqual(expectedKinds);
            expect(await prisma.auditLog.count({
                where: { entityType: "ITTicket", entityId: ticket.id, action: { not: "TICKET_CREATE" } },
            })).toBe(expectedKinds.length);
        }
    });

    it.each(["empty", "ineligible"] as const)("lets exactly one of two operators claim the same Ticket (%s assignee)", async (previous) => {
        const fixture = await createFixture("claim-race");
        const rival = await createWorkforceUser("claim-race-rival", fixture.departmentId);
        await grant(rival.userId, "it.ticket.manage");
        await grantOperatorMessages(fixture.operator);
        await grantOperatorMessages(rival);
        const { ticket } = await createTicket(fixture.requester);
        if (previous === "ineligible") {
            await prisma.iTTicket.update({
                where: { id: ticket.id }, data: { assignedToUserId: fixture.requester.userId },
            });
        }

        const operators = [fixture.operator, rival];
        const results = await Promise.allSettled(operators.map(({ context }) =>
            claimITTicket(context, { ticketId: ticket.id, expectedVersion: 1 })));

        const winner = results.findIndex(({ status }) => status === "fulfilled");
        const rejected = results.filter((result) => result.status === "rejected");
        expect(rejected).toHaveLength(1);
        expect(rejected[0]?.reason).toBeInstanceOf(ITTicketMutationConflictError);
        expect(await prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.id } })).toMatchObject({
            version: 2, status: "IN_PROGRESS", assignedToUserId: operators[winner]?.userId,
        });
        expect(await eventsFor(ticket.id)).toHaveLength(3);
    });

    it("saves a combined triage as one version with three facts and rolls back an invalid part", async () => {
        const fixture = await createFixture("triage");
        const assignee = await createWorkforceUser("triage-assignee", fixture.departmentId);
        await grantAssigneeUsingAllSources(assignee.userId, "triage-assignee");
        const category = await prisma.iTTicketCategory.findFirstOrThrow({ where: { isActive: true } });
        const { ticket } = await createTicket(fixture.requester);
        const input = {
            ticketId: ticket.id,
            expectedVersion: 1,
            priority: "P1",
            reason: "กระทบบริการสำคัญ",
            categoryId: category.id,
            assigneeUserId: fixture.requester.userId,
        };

        await expect(triageITTicket(fixture.operator.context, input))
            .rejects.toBeInstanceOf(ITTicketAssigneeNotEligibleError);
        expect(await prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.id } })).toMatchObject({
            version: 1, priority: "P2", triagedAt: null, categoryId: null, assignedToUserId: null,
        });
        expect(await eventsFor(ticket.id)).toHaveLength(1);

        const saved = await triageITTicket(fixture.operator.context, {
            ...input, assigneeUserId: assignee.userId,
        });
        expect(saved.ticket).toMatchObject({
            version: 2, priority: "P1", categoryId: category.id, assignedToUserId: assignee.userId,
        });
        expect((await eventsFor(ticket.id)).slice(1).map(({ kind }) => kind))
            .toEqual(["PRIORITY_CHANGED", "CATEGORY_CHANGED", "ASSIGNED"]);
        expect(await prisma.auditLog.count({
            where: { entityType: "ITTicket", entityId: ticket.id, action: { not: "TICKET_CREATE" } },
        })).toBe(3);
    });

    it("rejects assignment changes on terminal Tickets while the category stays editable", async () => {
        const fixture = await createFixture("terminal-assignment");
        const category = await prisma.iTTicketCategory.findFirstOrThrow({ where: { isActive: true } });
        const { ticket } = await createTicket(fixture.requester);
        await prisma.iTTicket.update({
            where: { id: ticket.id },
            data: { status: "CLOSED", assignedToUserId: fixture.operator.userId },
        });
        const command = { ticketId: ticket.id, expectedVersion: 1 };

        await expect(triageITTicket(fixture.operator.context, { ...command, assigneeUserId: null }))
            .rejects.toBeInstanceOf(ITTicketAssignmentTerminalError);
        await expect(triageITTicket(fixture.operator.context, {
            ...command, categoryId: category.id, assigneeUserId: null,
        })).rejects.toBeInstanceOf(ITTicketAssignmentTerminalError);
        await expect(triageITTicket(fixture.operator.context, { ...command, categoryId: category.id }))
            .resolves.toMatchObject({ changed: true, ticket: { categoryId: category.id, version: 2 } });
    });

    it("uses a transaction-aware Employee projection and preserves the creation Department snapshot", async () => {
        const fixture = await createFixture("department-snapshot");
        await expect(prisma.$transaction((tx) =>
            getCurrentWorkforceDepartmentSnapshotInTransaction(
                tx,
                fixture.requester.userId,
            ),
        )).resolves.toEqual({
            employeeId: fixture.requester.employeeId,
            departmentId: fixture.departmentId,
            departmentName: fixture.departmentName,
        });

        const ticket = await createTicket(fixture.requester);
        const nextDepartment = await createDepartment("department-next");
        await prisma.employee.update({
            where: { id: fixture.requester.employeeId },
            data: { departmentId: nextDepartment.id },
        });
        await prisma.employee.update({
            where: { id: fixture.operator.employeeId },
            data: { departmentId: nextDepartment.id },
        });
        await prisma.department.update({
            where: { id: fixture.departmentId },
            data: { name: `${fixture.departmentName} Renamed` },
        });
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.ticket.id } }))
            .resolves.toMatchObject({
                requesterDepartmentId: fixture.departmentId,
                requesterDepartmentNameSnapshot: fixture.departmentName,
            });

        await prisma.department.delete({ where: { id: fixture.departmentId } });
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.ticket.id } }))
            .resolves.toMatchObject({
                requesterDepartmentId: null,
                requesterDepartmentNameSnapshot: fixture.departmentName,
            });
    });

    it("denies workforce projections for inactive/deleted users and inactive/deleted employees", async () => {
        const fixture = await createFixture("workforce-lifecycle");
        const snapshot = () => prisma.$transaction((tx) =>
            getCurrentWorkforceDepartmentSnapshotInTransaction(tx, fixture.requester.userId),
        );
        await expect(snapshot()).resolves.not.toBeNull();
        await prisma.user.update({
            where: { id: fixture.requester.userId },
            data: { isActive: false },
        });
        await expect(snapshot()).resolves.toBeNull();
        await prisma.user.update({
            where: { id: fixture.requester.userId },
            data: { isActive: true, deletedAt: new Date() },
        });
        await expect(snapshot()).resolves.toBeNull();
        await prisma.user.update({
            where: { id: fixture.requester.userId },
            data: { deletedAt: null },
        });
        await prisma.employee.update({
            where: { id: fixture.requester.employeeId },
            data: { status: "INACTIVE" },
        });
        await expect(snapshot()).resolves.toBeNull();
        await prisma.employee.update({
            where: { id: fixture.requester.employeeId },
            data: { status: "ACTIVE", deletedAt: new Date() },
        });
        await expect(snapshot()).resolves.toBeNull();
    });
});
