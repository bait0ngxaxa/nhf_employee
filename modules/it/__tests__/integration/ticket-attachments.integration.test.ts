import { createHash } from "node:crypto";

import { Role } from "@prisma/client";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/lib/db/prisma";
import {
    buildITAuthorizationContext,
    createITTicket,
    getITOperatorTicket,
    getITRequesterTicket,
    getITRequesterTicketConversation,
    getITTicketAttachmentForDownload,
    ITTicketAttachmentValidationError,
    ITTicketCommentKind,
    ITTicketIdempotencyConflictError,
    ITTicketInputValidationError,
    ITTicketInvalidTransitionError,
    ITTicketNotCommentableError,
    ITTicketNotFoundError,
    ITTicketStatus,
    postITOperatorTicketComment,
    postITRequesterTicketComment,
    transitionITTicketStatus,
} from "@/modules/it";
import type { ITAuthorizationContext, ITTicketAttachmentSource } from "@/modules/it";
import {
    deleteITTicketAttachmentFile,
    listITTicketAttachmentFiles,
    readITTicketAttachment,
} from "../../infrastructure/attachments/storage";
import * as attachmentStorage from "../../infrastructure/attachments/storage";
import * as attachmentPersistence from "../../infrastructure/persistence/ticket-attachment-repository";
import * as ticketAudit from "../../application/ticket-audit";
import { moveITTicketStatus } from "./move-ticket-status";

const TEST_PREFIX = "it5b-ticket-attachment";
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
    const tickets = await prisma.iTTicket.findMany({
        where: { requester: { email: { startsWith: `${TEST_PREFIX}-` } } },
        select: { id: true },
    });
    const ticketIds = tickets.map((ticket) => ticket.id);
    const attachments = await prisma.iTTicketAttachment.findMany({
        where: { ticketId: { in: ticketIds } },
        select: { storageKey: true },
    });
    await Promise.allSettled(attachments.map(({ storageKey }) =>
        deleteITTicketAttachmentFile(storageKey),
    ));
    if (ticketIds.length > 0) {
        const candidates = await listITTicketAttachmentFiles();
        const ticketSet = new Set(ticketIds);
        await Promise.allSettled(candidates
            .filter(({ storageKey }) => {
                const ticketId = Number(storageKey.split("/")[1]);
                return ticketSet.has(ticketId);
            })
            .map(({ storageKey }) => deleteITTicketAttachmentFile(storageKey)));
    }

    await prisma.iTTicketAttachment.deleteMany({ where: { ticketId: { in: ticketIds } } });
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
    await prisma.iTTicketCategory.deleteMany({ where: { key: { startsWith: `${TEST_PREFIX}-` } } });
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
    await prisma.userCapabilityGrant.create({ data: { userId, capabilityKey, scope } });
}

async function createFixture(label: string, operatorGrants = true): Promise<Fixture> {
    const departmentId = await createDepartment(label);
    const requester = await createWorkforceUser(`${label}-requester`, departmentId);
    const operator = await createWorkforceUser(`${label}-operator`, departmentId);
    if (operatorGrants) {
        await grant(operator.userId, "it.ticket.read");
        await grant(operator.userId, "it.ticket.comment");
    }
    return { departmentId, requester, operator };
}

async function createTicket(requester: WorkforceUser, label: string) {
    return createITTicket(requester.context, {
        type: "INCIDENT",
        title: `Ticket ${label}`,
        description: `รายละเอียด ${label}`,
    }, { idempotencyKey: nextFixtureKey(`${label}-create`) });
}

/** Starts the Ticket and asks the requester a question. */
async function waitForAnswer(fixture: Fixture, ticketId: number) {
    await transitionITTicketStatus(fixture.operator.context, {
        ticketId, targetStatus: ITTicketStatus.IN_PROGRESS, expectedVersion: 1,
    });
    await postITOperatorTicketComment(
        fixture.operator.context,
        { ticketId, body: "ขอรุ่นเครื่องพิมพ์ค่ะ", waitForRequester: true },
        { idempotencyKey: nextFixtureKey("wait-for-answer") },
    );
    return prisma.iTTicket.findUniqueOrThrow({ where: { id: ticketId } });
}

/** Starts the Ticket and marks it as resolved. */
async function resolveTicket(fixture: Fixture, ticketId: number) {
    for (const [index, targetStatus] of ([ITTicketStatus.IN_PROGRESS, ITTicketStatus.RESOLVED] as const).entries()) {
        await transitionITTicketStatus(fixture.operator.context, {
            ticketId, targetStatus, expectedVersion: index + 1,
        });
    }
    return prisma.iTTicket.findUniqueOrThrow({ where: { id: ticketId } });
}

/** The two statuses that a requester's message ends. */
const ANSWERED = [
    { from: "WAITING_REQUESTER", prepare: waitForAnswer, flag: {} },
    { from: "RESOLVED", prepare: resolveTicket, flag: { reopen: true } },
] as const;

async function imageSource(
    name: string,
    background: { readonly r: number; readonly g: number; readonly b: number },
    format: "jpeg" | "png" | "webp" = "png",
): Promise<ITTicketAttachmentSource> {
    const image = await sharp({
        create: { width: 32, height: 24, channels: 3, background },
    })[format]().toBuffer();
    const type = format === "jpeg" ? "image/jpeg" : `image/${format}`;
    return {
        name,
        type,
        size: image.byteLength,
        arrayBuffer: async () => Uint8Array.from(image).buffer,
    };
}

function sourceWithBytes(name: string, type: string, bytes: Buffer): ITTicketAttachmentSource {
    return {
        name,
        type,
        size: bytes.byteLength,
        arrayBuffer: async () => Uint8Array.from(bytes).buffer,
    };
}

async function filesForTicket(ticketId: number): Promise<readonly string[]> {
    const candidates = await listITTicketAttachmentFiles();
    return candidates
        .filter((candidate) => candidate.storageKey.startsWith(`it/${ticketId}/`))
        .map((candidate) => candidate.storageKey);
}

describe.sequential("IT5B private Ticket attachments with real MySQL", () => {
    beforeAll(async () => {
        assertDedicatedDatabase();
        await prisma.$connect();
    });

    beforeEach(async () => cleanFixtures());

    afterAll(async () => {
        await cleanFixtures();
        await prisma.$disconnect();
    });

    it("persists initial creation evidence at Ticket level and replays without duplicate files or comments", async () => {
        const fixture = await createFixture("initial-evidence");
        const key = nextFixtureKey("initial-create-key");
        const input = {
            type: "INCIDENT" as const,
            title: "หน้าจอระบบแสดงข้อผิดพลาด",
            description: "เกิดหลังจากกดเข้าสู่ระบบ",
        };
        const images = [
            await imageSource("หลักฐาน.jpg", { r: 20, g: 50, b: 90 }, "jpeg"),
            await imageSource("หน้าเว็บ.png", { r: 90, g: 50, b: 20 }, "png"),
            await imageSource("ข้อความแจ้งเตือน.webp", { r: 30, g: 80, b: 45 }, "webp"),
        ] as const;
        const create = () => createITTicket(fixture.requester.context, input, {
            idempotencyKey: key,
            attachments: images,
        });

        const first = await create();
        const firstFiles = await filesForTicket(first.ticket.id);
        const replay = await create();
        const rows = await prisma.iTTicketAttachment.findMany({
            where: { ticketId: first.ticket.id },
            orderBy: { position: "asc" },
        });
        const requesterDetail = await getITRequesterTicket(fixture.requester.context, first.ticket.id);
        const operatorDetail = await getITOperatorTicket(fixture.operator.context, first.ticket.id);

        expect(first.replayed).toBe(false);
        expect(replay).toMatchObject({ replayed: true, ticket: { id: first.ticket.id } });
        expect(rows).toHaveLength(3);
        expect(rows.map(({ commentId }) => commentId)).toEqual([null, null, null]);
        expect(rows.map(({ position }) => position)).toEqual([0, 1, 2]);
        expect(rows.map(({ uploaderUserId }) => uploaderUserId)).toEqual([
            fixture.requester.userId,
            fixture.requester.userId,
            fixture.requester.userId,
        ]);
        expect(await prisma.iTTicketComment.count({ where: { ticketId: first.ticket.id } })).toBe(0);
        expect(await prisma.iTTicketEvent.count({ where: { ticketId: first.ticket.id } })).toBe(1);
        const createAudit = await prisma.auditLog.findMany({
            where: {
                entityType: "ITTicket",
                entityId: first.ticket.id,
                action: "TICKET_CREATE",
            },
            select: { details: true },
        });
        expect(createAudit).toHaveLength(1);
        expect(JSON.parse(createAudit[0]?.details ?? "null")).toMatchObject({
            after: {
                type: "INCIDENT",
                status: "OPEN",
                attachmentCount: 3,
            },
            metadata: { channel: "DASHBOARD" },
        });
        expect(await filesForTicket(first.ticket.id)).toEqual(firstFiles);
        expect(firstFiles).toHaveLength(3);
        expect(requesterDetail.initialAttachments).toHaveLength(3);
        expect(operatorDetail.initialAttachments).toEqual(requesterDetail.initialAttachments);
        expect(JSON.stringify(requesterDetail.initialAttachments))
            .not.toMatch(/storageKey|contentSha256|uploaderUserId|filesystem/i);

        for (const row of rows) {
            expect(row.contentType).toBe("image/webp");
            const stored = await readITTicketAttachment(row.storageKey, first.ticket.id);
            expect((await sharp(stored).metadata()).format).toBe("webp");
            expect(stored.byteLength).toBe(row.sizeBytes);
        }

        const changedImage = await imageSource("หลักฐาน.jpg", { r: 160, g: 50, b: 90 }, "jpeg");
        await expect(createITTicket(fixture.requester.context, input, {
            idempotencyKey: key,
            attachments: [changedImage, images[1], images[2]],
        })).rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);
        await expect(createITTicket(fixture.requester.context, {
            ...input,
            title: "เปลี่ยนหัวข้อ",
        }, { idempotencyKey: key, attachments: images }))
            .rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);
        await expect(createITTicket(fixture.requester.context, {
            ...input,
            description: "เปลี่ยนรายละเอียด",
        }, { idempotencyKey: key, attachments: images }))
            .rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);
        await expect(createITTicket(fixture.requester.context, {
            ...input,
            type: "SERVICE_REQUEST" as const,
        }, { idempotencyKey: key, attachments: images }))
            .rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);
        expect(await prisma.iTTicket.count({ where: { requesterUserId: fixture.requester.userId } })).toBe(1);
        expect(await prisma.iTTicketAttachment.count({ where: { ticketId: first.ticket.id } })).toBe(3);
        expect(await filesForTicket(first.ticket.id)).toHaveLength(3);
    });

    it("rolls back the Ticket and removes new private files when attachment persistence fails", async () => {
        const fixture = await createFixture("initial-evidence-rollback");
        const filesBefore = new Set((await listITTicketAttachmentFiles()).map(({ storageKey }) => storageKey));
        const createRows = vi.spyOn(attachmentPersistence, "createITTicketAttachmentRows")
            .mockRejectedValueOnce(new Error("simulated attachment row persistence failure"));

        try {
            await expect(createITTicket(fixture.requester.context, {
                type: "INCIDENT",
                title: "หลักฐานสำหรับทดสอบ rollback",
                description: "ต้องไม่มี Ticket หรือไฟล์ค้างเมื่อบันทึกแถวรูปไม่สำเร็จ",
            }, {
                idempotencyKey: nextFixtureKey("initial-evidence-rollback"),
                attachments: [await imageSource("หลักฐาน.png", { r: 35, g: 75, b: 125 })],
            })).rejects.toThrow("simulated attachment row persistence failure");
        } finally {
            createRows.mockRestore();
        }

        expect(await prisma.iTTicket.count({ where: { requesterUserId: fixture.requester.userId } })).toBe(0);
        expect(await prisma.iTTicketCreateIdempotency.count({
            where: { requesterUserId: fixture.requester.userId },
        })).toBe(0);
        const filesAfter = await listITTicketAttachmentFiles();
        expect(filesAfter.filter(({ storageKey }) => !filesBefore.has(storageKey))).toEqual([]);
    });

    it("retries a deadlock and keeps only the files of the successful attempt", async () => {
        const fixture = await createFixture("initial-evidence-retry");
        const filesBefore = new Set((await listITTicketAttachmentFiles()).map(({ storageKey }) => storageKey));
        const writeFiles = vi.spyOn(attachmentStorage, "writeITTicketAttachments");
        const createRows = vi.spyOn(attachmentPersistence, "createITTicketAttachmentRows")
            .mockRejectedValueOnce({ code: "P2034" });
        let result: Awaited<ReturnType<typeof createITTicket>>;

        try {
            result = await createITTicket(fixture.requester.context, {
                type: "INCIDENT",
                title: "หลักฐานสำหรับทดสอบการลองใหม่",
                description: "ต้องเหลือเฉพาะไฟล์ของรอบที่สำเร็จ",
            }, {
                idempotencyKey: nextFixtureKey("initial-evidence-retry"),
                attachments: [
                    await imageSource("หนึ่ง.png", { r: 35, g: 75, b: 125 }),
                    await imageSource("สอง.png", { r: 125, g: 75, b: 35 }),
                ],
            });
            expect(writeFiles).toHaveBeenCalledTimes(2);
        } finally {
            createRows.mockRestore();
            writeFiles.mockRestore();
        }

        const ticketId = result.ticket.id;
        expect(result.replayed).toBe(false);
        expect(await prisma.iTTicket.findMany({
            where: { requesterUserId: fixture.requester.userId },
            select: { id: true },
        })).toEqual([{ id: ticketId }]);
        expect(await prisma.iTTicketEvent.findMany({
            where: { ticketId },
            select: { kind: true },
        })).toEqual([{ kind: "CREATED" }]);
        expect(await prisma.auditLog.count({
            where: { userId: fixture.requester.userId, action: "TICKET_CREATE" },
        })).toBe(1);
        const rows = await prisma.iTTicketAttachment.findMany({
            where: { ticketId },
            select: { storageKey: true },
        });
        const newFiles = (await listITTicketAttachmentFiles())
            .map(({ storageKey }) => storageKey)
            .filter((storageKey) => !filesBefore.has(storageKey));
        expect(rows).toHaveLength(2);
        expect(newFiles.sort()).toEqual(rows.map(({ storageKey }) => storageKey).sort());
    });

    // First-time requesters with neighbouring ids share one gap in the idempotency index, so two
    // of them always deadlock and one retries. An earlier Ticket gives each requester an own gap.
    it.each([
        { count: 2, hasEarlierTicket: false },
        { count: 10, hasEarlierTicket: true },
    ])("lets $count people create a Ticket with an image at once (earlier Ticket: $hasEarlierTicket)", async ({
        count,
        hasEarlierTicket,
    }) => {
        const fixture = await createFixture("initial-evidence-parallel");
        const requesters: WorkforceUser[] = [];
        for (let index = 0; index < count; index += 1) {
            const requester = await createWorkforceUser(
                `initial-evidence-parallel-${index}`,
                fixture.departmentId,
            );
            if (hasEarlierTicket) await createTicket(requester, `earlier-${index}`);
            requesters.push(requester);
        }
        const filesBefore = new Set((await listITTicketAttachmentFiles()).map(({ storageKey }) => storageKey));
        const image = await imageSource("หลักฐาน.png", { r: 60, g: 90, b: 120 });

        const results = await Promise.allSettled(requesters.map((requester, index) =>
            createITTicket(requester.context, {
                type: "INCIDENT",
                title: `แจ้งพร้อมกัน ${index}`,
                description: "ทุกคนต้องสร้าง Ticket ได้",
            }, {
                idempotencyKey: `${TEST_PREFIX}-parallel-${index}`,
                attachments: [image],
            }),
        ));

        expect(results.filter(({ status }) => status === "rejected")).toEqual([]);
        const rows = await prisma.iTTicketAttachment.findMany({
            where: { uploaderUserId: { in: requesters.map(({ userId }) => userId) } },
            select: { storageKey: true, ticketId: true },
        });
        expect(rows).toHaveLength(count);
        expect(new Set(rows.map(({ ticketId }) => ticketId)).size).toBe(count);
        const newFiles = (await listITTicketAttachmentFiles())
            .map(({ storageKey }) => storageKey)
            .filter((storageKey) => !filesBefore.has(storageKey));
        expect(newFiles.sort()).toEqual(rows.map(({ storageKey }) => storageKey).sort());
    });

    it("creates no Ticket or file when an initial image fails validation", async () => {
        const fixture = await createFixture("initial-evidence-validation");
        const filesBefore = new Set((await listITTicketAttachmentFiles()).map(({ storageKey }) => storageKey));

        await expect(createITTicket(fixture.requester.context, {
            type: "INCIDENT",
            title: "ภาพที่อ่านไม่ได้",
            description: "ระบบต้องปฏิเสธรูปที่เสียหาย",
        }, {
            idempotencyKey: nextFixtureKey("initial-evidence-invalid-image"),
            attachments: [sourceWithBytes("เสียหาย.png", "image/png", Buffer.from("not an image"))],
        })).rejects.toBeInstanceOf(ITTicketAttachmentValidationError);

        expect(await prisma.iTTicket.count({ where: { requesterUserId: fixture.requester.userId } })).toBe(0);
        expect(await prisma.iTTicketAttachment.count({
            where: { ticket: { requesterUserId: fixture.requester.userId } },
        })).toBe(0);
        const filesAfter = await listITTicketAttachmentFiles();
        expect(filesAfter.filter(({ storageKey }) => !filesBefore.has(storageKey))).toEqual([]);
    });

    it("reports storage failure without leaving a Ticket or private image", async () => {
        const fixture = await createFixture("initial-evidence-storage-failure");
        const filesBefore = new Set((await listITTicketAttachmentFiles()).map(({ storageKey }) => storageKey));
        const writeFiles = vi.spyOn(attachmentStorage, "writeITTicketAttachments")
            .mockRejectedValueOnce(new Error("simulated private storage failure"));

        try {
            await expect(createITTicket(fixture.requester.context, {
                type: "INCIDENT",
                title: "ระบบจัดเก็บภาพขัดข้อง",
                description: "ห้ามแจ้งว่าสร้าง Ticket สำเร็จเมื่อจัดเก็บรูปไม่สำเร็จ",
            }, {
                idempotencyKey: nextFixtureKey("initial-evidence-storage-failure"),
                attachments: [await imageSource("หลักฐาน.png", { r: 55, g: 85, b: 115 })],
            })).rejects.toThrow("simulated private storage failure");
        } finally {
            writeFiles.mockRestore();
        }

        expect(await prisma.iTTicket.count({ where: { requesterUserId: fixture.requester.userId } })).toBe(0);
        const filesAfter = await listITTicketAttachmentFiles();
        expect(filesAfter.filter(({ storageKey }) => !filesBefore.has(storageKey))).toEqual([]);
    });

    it("authorizes initial evidence downloads through current Ticket OWN and ALL access", async () => {
        const fixture = await createFixture("initial-evidence-read");
        const created = await createITTicket(fixture.requester.context, {
            type: "INCIDENT",
            title: "สิทธิ์รูปเริ่มต้น",
            description: "ทดสอบสิทธิ์อ่านรูป",
        }, {
            idempotencyKey: nextFixtureKey("initial-read-create"),
            attachments: [await imageSource("ข้อมูลส่วนตัว.png", { r: 10, g: 20, b: 30 })],
        });
        const attachment = await prisma.iTTicketAttachment.findFirstOrThrow({
            where: { ticketId: created.ticket.id },
            select: { id: true },
        });
        const foreignRequester = await createWorkforceUser("initial-evidence-foreign", fixture.departmentId);
        const authorizedOperator = await createWorkforceUser("initial-evidence-operator", fixture.departmentId);
        await grant(authorizedOperator.userId, "it.ticket.read");

        await expect(getITTicketAttachmentForDownload(fixture.requester.context, attachment.id))
            .resolves.toMatchObject({ ticketId: created.ticket.id, contentType: "image/webp" });
        await expect(getITTicketAttachmentForDownload(foreignRequester.context, attachment.id))
            .rejects.toBeInstanceOf(ITTicketNotFoundError);
        await expect(getITTicketAttachmentForDownload(authorizedOperator.context, attachment.id))
            .resolves.toMatchObject({ ticketId: created.ticket.id, contentType: "image/webp" });
    });

    it("asks with an image and waits once, however often the same request is sent", async () => {
        const fixture = await createFixture("ask-and-wait");
        await grant(fixture.operator.userId, "it.ticket.manage");
        const { ticket } = await createTicket(fixture.requester, "ask-and-wait");
        const image = await imageSource("ตัวอย่าง.png", { r: 40, g: 80, b: 120 });
        const idempotencyKey = nextFixtureKey("ask-and-wait");
        const ask = () => postITOperatorTicketComment(
            fixture.operator.context,
            { ticketId: ticket.id, body: "ขอรุ่นเครื่องพิมพ์ตามภาพค่ะ", waitForRequester: true },
            { idempotencyKey, attachments: [image] },
        );

        // Only IN_PROGRESS may start waiting, and a rejected question leaves nothing behind.
        await expect(ask()).rejects.toBeInstanceOf(ITTicketInvalidTransitionError);
        await transitionITTicketStatus(fixture.operator.context, {
            ticketId: ticket.id, targetStatus: ITTicketStatus.IN_PROGRESS, expectedVersion: 1,
        });
        const [first, second] = await Promise.all([ask(), ask()]);
        const third = await ask();

        expect(new Set([first, second, third].map(({ comment }) => comment.id)).size).toBe(1);
        expect([first, second].filter(({ replayed }) => !replayed)).toHaveLength(1);
        expect(third.replayed).toBe(true);
        const saved = await prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.id } });
        expect(saved).toMatchObject({ status: "WAITING_REQUESTER", version: 3 });
        const comments = await prisma.iTTicketComment.findMany({ where: { ticketId: ticket.id } });
        expect(comments).toHaveLength(1);
        expect(saved.firstRespondedAt).toEqual(comments[0]?.createdAt);
        expect(await prisma.iTTicketEvent.count({
            where: { ticketId: ticket.id, kind: "STATUS_CHANGED", toStatus: "WAITING_REQUESTER" },
        })).toBe(1);
        expect((await prisma.auditLog.findMany({
            where: { entityType: "ITTicket", entityId: ticket.id },
            orderBy: { id: "asc" },
            select: { action: true },
        })).map(({ action }) => action)).toEqual([
            "TICKET_CREATE", "TICKET_STATUS_CHANGE", "TICKET_STATUS_CHANGE", "TICKET_COMMENT",
        ]);
        expect(await prisma.iTTicketAttachment.count({ where: { ticketId: ticket.id } })).toBe(1);
        expect(await filesForTicket(ticket.id)).toHaveLength(1);

        // The same key without the flag is a different request.
        await expect(postITOperatorTicketComment(
            fixture.operator.context,
            { ticketId: ticket.id, body: "ขอรุ่นเครื่องพิมพ์ตามภาพค่ะ" },
            { idempotencyKey, attachments: [image] },
        )).rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);
    });

    it("rolls back the question, the status, and the files when asking fails late", async () => {
        const fixture = await createFixture("ask-rollback");
        await grant(fixture.operator.userId, "it.ticket.manage");
        const { ticket } = await createTicket(fixture.requester, "ask-rollback");
        await transitionITTicketStatus(fixture.operator.context, {
            ticketId: ticket.id, targetStatus: ITTicketStatus.IN_PROGRESS, expectedVersion: 1,
        });
        const outboxBefore = await prisma.notificationOutbox.count();
        const audit = vi.spyOn(ticketAudit, "createITTicketCommentAudit")
            .mockRejectedValueOnce(new Error("simulated comment audit failure"));
        try {
            await expect(postITOperatorTicketComment(
                fixture.operator.context,
                { ticketId: ticket.id, body: "คำถามที่ต้องไม่ค้าง", waitForRequester: true },
                {
                    idempotencyKey: nextFixtureKey("ask-rollback"),
                    attachments: [await imageSource("ค้าง.png", { r: 5, g: 6, b: 7 })],
                },
            )).rejects.toThrow("simulated comment audit failure");
        } finally {
            audit.mockRestore();
        }

        expect(await prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.id } }))
            .toMatchObject({ status: "IN_PROGRESS", version: 2, firstRespondedAt: null });
        expect(await prisma.iTTicketComment.count({ where: { ticketId: ticket.id } })).toBe(0);
        expect(await prisma.iTTicketEvent.count({ where: { ticketId: ticket.id } })).toBe(2);
        expect(await prisma.notificationOutbox.count()).toBe(outboxBefore);
        expect(await filesForTicket(ticket.id)).toEqual([]);
    });

    it.each(ANSWERED)("leaves $from once for concurrent sends of the same message with an image", async ({ from, prepare, flag }) => {
        const fixture = await createFixture("answer-image");
        await grant(fixture.operator.userId, "it.ticket.manage");
        const { ticket } = await createTicket(fixture.requester, "answer-image");
        const waiting = await prepare(fixture, ticket.id);
        const image = await imageSource("คำตอบ.png", { r: 90, g: 20, b: 60 });
        const idempotencyKey = nextFixtureKey("answer-image");
        const answer = () => postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ticket.id, body: "รุ่นตามภาพค่ะ", ...flag },
            { idempotencyKey, attachments: [image] },
        );
        const results = [...await Promise.all([answer(), answer()]), await answer()];

        expect(results.filter(({ replayed }) => !replayed)).toHaveLength(1);
        expect(new Set(results.map(({ comment }) => comment.id)).size).toBe(1);
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.id } }))
            .resolves.toMatchObject({ status: "IN_PROGRESS", version: waiting.version + 1, resolvedAt: null });
        expect(await prisma.iTTicketEvent.count({
            where: { ticketId: ticket.id, fromStatus: from },
        })).toBe(1);
        expect(await prisma.iTTicketAttachment.count({ where: { ticketId: ticket.id } })).toBe(1);
        expect(await filesForTicket(ticket.id)).toHaveLength(1);
    });

    it.each(ANSWERED)("rolls back the message, the move out of $from, and the files when sending fails late", async ({ from, prepare, flag }) => {
        const fixture = await createFixture("answer-rollback");
        await grant(fixture.operator.userId, "it.ticket.manage");
        const { ticket } = await createTicket(fixture.requester, "answer-rollback");
        const waiting = await prepare(fixture, ticket.id);
        const eventsBefore = await prisma.iTTicketEvent.count({ where: { ticketId: ticket.id } });
        const outboxBefore = await prisma.notificationOutbox.count();
        const audit = vi.spyOn(ticketAudit, "createITTicketCommentAudit")
            .mockRejectedValueOnce(new Error("simulated comment audit failure"));
        try {
            await expect(postITRequesterTicketComment(
                fixture.requester.context,
                { ticketId: ticket.id, body: "คำตอบที่ต้องไม่ค้าง", ...flag },
                {
                    idempotencyKey: nextFixtureKey("answer-rollback"),
                    attachments: [await imageSource("ค้าง.png", { r: 7, g: 6, b: 5 })],
                },
            )).rejects.toThrow("simulated comment audit failure");
        } finally {
            audit.mockRestore();
        }

        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.id } }))
            .resolves.toMatchObject({ status: from, version: waiting.version, resolvedAt: waiting.resolvedAt });
        expect(await prisma.iTTicketComment.count({ where: { ticketId: ticket.id, kind: "REQUESTER" } })).toBe(0);
        expect(await prisma.iTTicketEvent.count({ where: { ticketId: ticket.id } })).toBe(eventsBefore);
        expect(await prisma.notificationOutbox.count()).toBe(outboxBefore);
        expect(await filesForTicket(ticket.id)).toEqual([]);
    });

    it("stores requester images under their own comment with deterministic metadata and private bytes", async () => {
        const fixture = await createFixture("requester-upload");
        await grant(fixture.operator.userId, "it.ticket.manage");
        const ticket = await createTicket(fixture.requester, "requester-upload");
        await transitionITTicketStatus(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            targetStatus: ITTicketStatus.IN_PROGRESS,
            expectedVersion: 1,
        });
        await moveITTicketStatus(fixture.operator.context, {
            ticketId: ticket.ticket.id,
            targetStatus: ITTicketStatus.WAITING_REQUESTER,
            expectedVersion: 2,
        });
        const imageOne = await imageSource("หลักฐานภาพ.jpg", { r: 20, g: 50, b: 90 }, "jpeg");
        const imageTwo = await imageSource("หน้าจอ.png", { r: 90, g: 50, b: 20 });
        const result = await postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ticket.ticket.id, body: "แนบภาพประกอบค่ะ" },
            { idempotencyKey: nextFixtureKey("requester-upload-comment"), attachments: [imageOne, imageTwo] },
        );

        expect(result.comment.attachments).toHaveLength(2);
        expect(result.comment.attachments.map((attachment) => attachment.position)).toEqual([0, 1]);
        expect(result.comment.attachments.map((attachment) => attachment.contentType)).toEqual([
            "image/webp", "image/webp",
        ]);
        expect(JSON.stringify(result)).not.toMatch(/storageKey|contentSha256|uploaderUserId/);

        const rows = await prisma.iTTicketAttachment.findMany({
            where: { commentId: result.comment.id },
            orderBy: { position: "asc" },
        });
        expect(rows).toHaveLength(2);
        expect(rows.map((row) => row.position)).toEqual([0, 1]);
        expect(new Set(rows.map((row) => row.storageKey)).size).toBe(2);
        for (const [position, row] of rows.entries()) {
            expect(row).toMatchObject({
                ticketId: ticket.ticket.id,
                commentId: result.comment.id,
                uploaderUserId: fixture.requester.userId,
                position,
                contentType: "image/webp",
            });
            expect(row.contentSha256).toMatch(/^[a-f0-9]{64}$/);
            const stored = await readITTicketAttachment(row.storageKey, ticket.ticket.id);
            expect((await sharp(stored).metadata()).format).toBe("webp");
            expect(stored.byteLength).toBe(row.sizeBytes);
        }

        const commentAudit = await prisma.auditLog.findMany({
            where: {
                entityType: "ITTicket",
                entityId: ticket.ticket.id,
                action: "TICKET_COMMENT",
                // Waiting above posted the operator's own audited question.
                userId: fixture.requester.userId,
            },
            select: { details: true },
        });
        expect(commentAudit).toHaveLength(1);
        expect(JSON.parse(commentAudit[0]?.details ?? "null")).toEqual({
            after: {
                commentId: result.comment.id,
                authorSide: "REQUESTER",
                attachmentCount: 2,
            },
            metadata: { channel: "DASHBOARD" },
        });
        expect(commentAudit[0]?.details).not.toContain("แนบภาพประกอบค่ะ");
        expect(commentAudit[0]?.details).not.toContain(rows[0]?.storageKey);

        const conversation = await getITRequesterTicketConversation(fixture.requester.context, ticket.ticket.id);
        expect(conversation.items.find((item) => item.id === result.comment.id)).toMatchObject({
            id: result.comment.id,
            attachments: result.comment.attachments,
        });
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.ticket.id } }))
            .resolves.toMatchObject({ status: ITTicketStatus.IN_PROGRESS, version: 4 });
        expect((await filesForTicket(ticket.ticket.id))).toHaveLength(2);
    });

    it("replays legacy body-only IT5A hashes without adding an empty attachment field", async () => {
        const fixture = await createFixture("legacy-body-replay");
        const ticket = await createTicket(fixture.requester, "legacy-body-replay");
        const body = "ข้อความจาก IT5A";
        const key = nextFixtureKey("legacy-idempotency");
        const legacyComment = await prisma.iTTicketComment.create({
            data: {
                ticketId: ticket.ticket.id,
                authorUserId: fixture.requester.userId,
                kind: ITTicketCommentKind.REQUESTER,
                body,
            },
            select: { id: true },
        });
        const requestHash = createHash("sha256").update(JSON.stringify({
            ticketId: ticket.ticket.id,
            authorSide: ITTicketCommentKind.REQUESTER,
            body,
        })).digest("hex");
        await prisma.iTTicketCommentIdempotency.create({
            data: {
                authorUserId: fixture.requester.userId,
                idempotencyKey: key,
                requestHash,
                commentId: legacyComment.id,
            },
        });

        const replay = await postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ticket.ticket.id, body },
            { idempotencyKey: key },
        );
        expect(replay).toMatchObject({
            replayed: true,
            comment: { id: legacyComment.id, attachments: [] },
        });
    });

    it("replays the same attachment request once and conflicts on content, count, order, or sanitized name", async () => {
        const fixture = await createFixture("attachment-idempotency");
        const ticket = await createTicket(fixture.requester, "attachment-idempotency");
        const key = nextFixtureKey("attachment-comment-key");
        const firstImage = await imageSource("หลักฐาน.png", { r: 10, g: 30, b: 60 });
        const secondImage = await imageSource("อีกภาพ.png", { r: 80, g: 40, b: 20 });
        const create = () => postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ticket.ticket.id, body: "แนบภาพค่ะ" },
            { idempotencyKey: key, attachments: [firstImage, secondImage] },
        );
        const first = await create();
        const replay = await create();
        expect(replay.replayed).toBe(true);
        expect(replay.comment.id).toBe(first.comment.id);
        expect(replay.comment.attachments).toEqual(first.comment.attachments);
        expect(await prisma.iTTicketComment.count({ where: { ticketId: ticket.ticket.id } })).toBe(1);
        expect(await prisma.iTTicketAttachment.count({ where: { commentId: first.comment.id } })).toBe(2);
        expect(await filesForTicket(ticket.ticket.id)).toHaveLength(2);

        const changedContent = await imageSource("หลักฐาน.png", { r: 40, g: 70, b: 100 });
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ticket.ticket.id, body: "แนบภาพค่ะ" },
            { idempotencyKey: key, attachments: [changedContent, secondImage] },
        )).rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ticket.ticket.id, body: "แนบภาพค่ะ" },
            { idempotencyKey: key, attachments: [firstImage] },
        )).rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ticket.ticket.id, body: "แนบภาพค่ะ" },
            { idempotencyKey: key, attachments: [secondImage, firstImage] },
        )).rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ticket.ticket.id, body: "ข้อความเปลี่ยน" },
            { idempotencyKey: key, attachments: [firstImage, secondImage] },
        )).rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ticket.ticket.id, body: "แนบภาพค่ะ" },
            {
                idempotencyKey: key,
                attachments: [sourceWithBytes("changed.png", firstImage.type, Buffer.from(await firstImage.arrayBuffer())), secondImage],
            },
        )).rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);

        const otherTicket = await createTicket(fixture.requester, "attachment-idempotency-other-ticket");
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: otherTicket.ticket.id, body: "แนบภาพค่ะ" },
            { idempotencyKey: key, attachments: [firstImage, secondImage] },
        )).rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);
        await grant(fixture.requester.userId, "it.ticket.read");
        await grant(fixture.requester.userId, "it.ticket.comment");
        await expect(postITOperatorTicketComment(
            fixture.requester.context,
            { ticketId: ticket.ticket.id, body: "แนบภาพค่ะ" },
            { idempotencyKey: key, attachments: [firstImage, secondImage] },
        )).rejects.toBeInstanceOf(ITTicketIdempotencyConflictError);
        expect(await filesForTicket(ticket.ticket.id)).toHaveLength(2);
    });

    it("denies foreign, inactive, revoked, and terminal requester uploads before writing files", async () => {
        const fixture = await createFixture("requester-denied");
        const ownTicket = await createTicket(fixture.requester, "requester-own");
        const foreignRequester = await createWorkforceUser("foreign-requester", fixture.departmentId);
        const foreignTicket = await createTicket(foreignRequester, "requester-foreign");
        const proof = await imageSource("proof.png", { r: 1, g: 2, b: 3 });

        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: foreignTicket.ticket.id, body: "ข้อมูล" },
            { idempotencyKey: nextFixtureKey("foreign-upload"), attachments: [proof] },
        )).rejects.toBeInstanceOf(ITTicketNotFoundError);
        expect(await filesForTicket(foreignTicket.ticket.id)).toHaveLength(0);

        await grant(fixture.requester.userId, "it.ticket.read");
        await grant(fixture.requester.userId, "it.ticket.comment");
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: foreignTicket.ticket.id, body: "ALL ยังต้องเป็น requester endpoint" },
            { idempotencyKey: nextFixtureKey("foreign-all-upload"), attachments: [proof] },
        )).rejects.toBeInstanceOf(ITTicketNotFoundError);

        await prisma.iTTicket.update({ where: { id: ownTicket.ticket.id }, data: { status: ITTicketStatus.CLOSED } });
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ownTicket.ticket.id, body: "หลังปิดงาน" },
            { idempotencyKey: nextFixtureKey("terminal-upload"), attachments: [proof] },
        )).rejects.toBeInstanceOf(ITTicketNotCommentableError);
        expect(await filesForTicket(ownTicket.ticket.id)).toHaveLength(0);

        await prisma.employee.update({ where: { id: fixture.requester.employeeId }, data: { status: "INACTIVE" } });
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ownTicket.ticket.id, body: "พนักงาน inactive" },
            { idempotencyKey: nextFixtureKey("inactive-upload"), attachments: [proof] },
        )).rejects.toMatchObject({ code: "WORKFORCE_DENIED" });
        expect(await filesForTicket(ownTicket.ticket.id)).toHaveLength(0);
    });

    it("requires independent operator read and comment ALL upload authority", async () => {
        const fixture = await createFixture("operator-permissions");
        const ticket = await createTicket(fixture.requester, "operator-permissions");
        const proof = await imageSource("operator.png", { r: 20, g: 30, b: 40 });
        const readOnly = await createWorkforceUser("read-only", fixture.departmentId);
        await grant(readOnly.userId, "it.ticket.read");
        await expect(postITOperatorTicketComment(
            readOnly.context,
            { ticketId: ticket.ticket.id, body: "read only" },
            { idempotencyKey: nextFixtureKey("read-only"), attachments: [proof] },
        )).rejects.toMatchObject({ capability: "it.ticket.comment" });

        const commentOnly = await createWorkforceUser("comment-only", fixture.departmentId);
        await grant(commentOnly.userId, "it.ticket.comment");
        await expect(postITOperatorTicketComment(
            commentOnly.context,
            { ticketId: ticket.ticket.id, body: "comment only" },
            { idempotencyKey: nextFixtureKey("comment-only"), attachments: [proof] },
        )).rejects.toMatchObject({ capability: "it.ticket.read" });

        const manageOnly = await createWorkforceUser("manage-only", fixture.departmentId);
        await grant(manageOnly.userId, "it.ticket.manage");
        await expect(postITOperatorTicketComment(
            manageOnly.context,
            { ticketId: ticket.ticket.id, body: "manage only" },
            { idempotencyKey: nextFixtureKey("manage-only"), attachments: [proof] },
        )).rejects.toMatchObject({ capability: "it.ticket.read" });
        expect(await prisma.iTTicketAttachment.count({ where: { ticketId: ticket.ticket.id } })).toBe(0);

        const accepted = await postITOperatorTicketComment(
            fixture.operator.context,
            { ticketId: ticket.ticket.id, body: "ตอบพร้อมภาพ" },
            { idempotencyKey: nextFixtureKey("operator-upload"), attachments: [proof] },
        );
        expect(accepted.comment.attachments).toHaveLength(1);
        await prisma.userCapabilityGrant.delete({
            where: { userId_capabilityKey_scope: {
                userId: fixture.operator.userId,
                capabilityKey: "it.ticket.read",
                scope: "ALL",
            } },
        });
        await expect(getITTicketAttachmentForDownload(
            fixture.operator.context,
            accepted.comment.attachments[0]?.id,
        )).rejects.toBeInstanceOf(ITTicketNotFoundError);
    });

    it("authorizes requester downloads by own Ticket and operators by current read ALL", async () => {
        const fixture = await createFixture("download-boundary");
        const ownTicket = await createTicket(fixture.requester, "download-own");
        const ownImage = await imageSource("own.png", { r: 11, g: 22, b: 33 });
        const ownComment = await postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ownTicket.ticket.id, body: "ภาพของฉัน" },
            { idempotencyKey: nextFixtureKey("download-own"), attachments: [ownImage] },
        );
        const ownAttachmentId = ownComment.comment.attachments[0]?.id;
        expect(ownAttachmentId).toBeDefined();
        await expect(getITTicketAttachmentForDownload(
            fixture.requester.context,
            ownAttachmentId,
        )).resolves.toMatchObject({ ticketId: ownTicket.ticket.id, contentType: "image/webp" });

        const foreignRequester = await createWorkforceUser("download-foreign", fixture.departmentId);
        const foreignTicket = await createTicket(foreignRequester, "download-foreign");
        const foreignComment = await postITRequesterTicketComment(
            foreignRequester.context,
            { ticketId: foreignTicket.ticket.id, body: "ภาพคนอื่น" },
            { idempotencyKey: nextFixtureKey("download-foreign"), attachments: [ownImage] },
        );
        const foreignAttachmentId = foreignComment.comment.attachments[0]?.id;
        await expect(getITTicketAttachmentForDownload(
            fixture.requester.context,
            foreignAttachmentId,
        )).rejects.toBeInstanceOf(ITTicketNotFoundError);
        await expect(getITTicketAttachmentForDownload(
            fixture.requester.context,
            "f".repeat(32),
        )).rejects.toBeInstanceOf(ITTicketNotFoundError);

        const readerWithoutAll = await createWorkforceUser("reader-own-only", fixture.departmentId);
        await expect(getITTicketAttachmentForDownload(
            readerWithoutAll.context,
            foreignAttachmentId,
        )).rejects.toBeInstanceOf(ITTicketNotFoundError);

        const commentOnlyReader = await createWorkforceUser("comment-only-reader", fixture.departmentId);
        await grant(commentOnlyReader.userId, "it.ticket.comment");
        await expect(getITTicketAttachmentForDownload(
            commentOnlyReader.context,
            foreignAttachmentId,
        )).rejects.toBeInstanceOf(ITTicketNotFoundError);

        const manageOnlyReader = await createWorkforceUser("manage-only-reader", fixture.departmentId);
        await grant(manageOnlyReader.userId, "it.ticket.manage");
        await expect(getITTicketAttachmentForDownload(
            manageOnlyReader.context,
            foreignAttachmentId,
        )).rejects.toBeInstanceOf(ITTicketNotFoundError);
        await expect(getITTicketAttachmentForDownload(
            fixture.operator.context,
            foreignAttachmentId,
        )).resolves.toMatchObject({ ticketId: foreignTicket.ticket.id, contentType: "image/webp" });

        await prisma.employee.update({ where: { id: fixture.requester.employeeId }, data: { status: "INACTIVE" } });
        await expect(getITTicketAttachmentForDownload(
            fixture.requester.context,
            ownAttachmentId,
        )).rejects.toMatchObject({ code: "WORKFORCE_DENIED" });
    });

    it("keeps firstRespondedAt stable through same-key concurrent operator attachment posts", async () => {
        const fixture = await createFixture("attachment-race");
        const ticket = await createTicket(fixture.requester, "attachment-race");
        const proof = await imageSource("race.png", { r: 50, g: 60, b: 70 });
        const key = nextFixtureKey("same-key-attachment-race");
        const submit = () => postITOperatorTicketComment(
            fixture.operator.context,
            { ticketId: ticket.ticket.id, body: "ตอบกลับพร้อมหลักฐาน" },
            { idempotencyKey: key, attachments: [proof] },
        );
        const results = await Promise.all([submit(), submit()]);
        const firstResult = results[0];
        if (firstResult === undefined) throw new Error("Concurrent comment result is missing");
        expect(new Set(results.map((result) => result.comment.id)).size).toBe(1);
        expect(results.filter((result) => result.replayed)).toHaveLength(1);
        expect(results[0]?.comment.attachments).toHaveLength(1);
        expect(results[1]?.comment.attachments).toHaveLength(1);
        expect(await prisma.iTTicketComment.count({ where: { ticketId: ticket.ticket.id } })).toBe(1);
        expect(await prisma.iTTicketAttachment.count({ where: { ticketId: ticket.ticket.id } })).toBe(1);
        expect(await filesForTicket(ticket.ticket.id)).toHaveLength(1);
        const firstRespondedAt = (await prisma.iTTicket.findUniqueOrThrow({
            where: { id: ticket.ticket.id },
        })).firstRespondedAt;
        expect(firstRespondedAt).toEqual(new Date(firstResult.comment.createdAt));
        await submit();
        await expect(prisma.iTTicket.findUniqueOrThrow({ where: { id: ticket.ticket.id } }))
            .resolves.toMatchObject({ firstRespondedAt });
    });

    it("rejects inconsistent, duplicate-position, and restrictive history deletion", async () => {
        const fixture = await createFixture("attachment-integrity");
        const ticket = await createTicket(fixture.requester, "attachment-integrity");
        const proof = await imageSource("history.png", { r: 91, g: 82, b: 73 });
        const result = await postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ticket.ticket.id, body: "ประวัติพร้อมรูป" },
            { idempotencyKey: nextFixtureKey("attachment-history"), attachments: [proof] },
        );
        const stored = await prisma.iTTicketAttachment.findFirstOrThrow({
            where: { commentId: result.comment.id },
        });
        await expect(prisma.iTTicketAttachment.create({
            data: {
                id: "d".repeat(32),
                ticketId: ticket.ticket.id + 1,
                commentId: result.comment.id,
                uploaderUserId: fixture.requester.userId,
                position: 1,
                storageKey: `it/${ticket.ticket.id + 1}/${"e".repeat(32)}.webp`,
                originalName: "bad.webp",
                contentType: "image/webp",
                contentSha256: "f".repeat(64),
                sizeBytes: 100,
                width: 1,
                height: 1,
            },
        })).rejects.toMatchObject({ code: "P2003" });
        await expect(prisma.iTTicketAttachment.create({
            data: {
                id: "d".repeat(32),
                ticketId: stored.ticketId,
                commentId: stored.commentId,
                uploaderUserId: fixture.requester.userId,
                position: stored.position,
                storageKey: `it/${ticket.ticket.id}/${"e".repeat(32)}.webp`,
                originalName: "duplicate.webp",
                contentType: "image/webp",
                contentSha256: "f".repeat(64),
                sizeBytes: 100,
                width: 1,
                height: 1,
            },
        })).rejects.toMatchObject({ code: "P2002" });
        await expect(prisma.iTTicketComment.delete({ where: { id: result.comment.id } }))
            .rejects.toMatchObject({ code: "P2003" });
        await expect(prisma.user.delete({ where: { id: fixture.requester.userId } }))
            .rejects.toMatchObject({ code: "P2003" });
    });

    it("keeps the IT5A comment body required and enforces server image limits", async () => {
        const fixture = await createFixture("attachment-validation");
        const ticket = await createTicket(fixture.requester, "attachment-validation");
        const valid = await imageSource("valid.png", { r: 1, g: 2, b: 3 });
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ticket.ticket.id, body: "   " },
            { idempotencyKey: nextFixtureKey("missing-body"), attachments: [valid] },
        )).rejects.toBeInstanceOf(ITTicketInputValidationError);
        await expect(postITRequesterTicketComment(
            fixture.requester.context,
            { ticketId: ticket.ticket.id, body: "valid" },
            { idempotencyKey: nextFixtureKey("too-many"), attachments: [valid, valid, valid, valid] },
        )).rejects.toBeInstanceOf(ITTicketAttachmentValidationError);
        expect(await prisma.iTTicketComment.count({ where: { ticketId: ticket.ticket.id } })).toBe(0);
        expect(await filesForTicket(ticket.ticket.id)).toHaveLength(0);
    });
});
