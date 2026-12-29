import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { mockDeep, mockReset } from "vitest-mock-extended";

import { prisma } from "@/lib/db/prisma";
const notificationMocks = vi.hoisted(() => ({
    createForUserOnce: vi.fn(),
}));

vi.mock("@/modules/notification", () => notificationMocks);
import {
    sendLeaveActionNotifications,
    sendLeaveCancelledNotifications,
    sendLeaveCancellationRequestedNotifications,
    sendLeaveNotTakenRequestedNotifications,
    sendLeaveCancelledAfterApprovalNotifications,
    sendLeaveNotTakenConfirmedNotifications,
    sendLeaveResultNotifications,
} from "./notifications";
import { VACATION_APPROVAL_NOTICE_SHORT } from "../../domain/vacation-approval-notice";
import type {
    LeaveActionPayload,
    LeaveCancelledAfterApprovalPayload,
    LeaveNotTakenConfirmedPayload,
    LeaveResultPayload,
} from "./notification-payloads";

const leaveEmailMocks = vi.hoisted(() => ({
    sendLeaveActionNotification: vi.fn(),
    sendLeaveResultNotification: vi.fn(),
    sendLeaveCancelledAfterApprovalNotification: vi.fn(),
    sendLeaveNotTakenConfirmedNotification: vi.fn(),
    sendLeaveCancelledNotification: vi.fn(),
    sendLeaveCancellationRequestedNotification: vi.fn(),
    sendLeaveNotTakenRequestedNotification: vi.fn(),
}));
import {
    buildConfiguredApproverSnapshot,
    buildLeaveRecipientSnapshot,
    parseLeaveActionPayload,
} from "./notification-payloads";

vi.mock("@/lib/db/prisma", () => ({
    prisma: mockDeep<PrismaClient>(),
}));

vi.mock("@/lib/network/public-url", () => ({
    getPublicOrigin: () => "https://example.com",
}));

vi.mock("../../infrastructure/notifications/email", () => ({
    ...leaveEmailMocks,
}));

const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

function buildActionPayload(): LeaveActionPayload {
    return {
        leaveId: "leave-1",
        employee: {
            employeeId: 10,
            userId: 1,
            email: "employee@example.com",
            name: "Employee User",
        },
        approver: {
            employeeId: 20,
            userId: 2,
            email: "manager@example.com",
            name: "Manager User",
        },
        leaveType: "SICK",
        startDate: "2026-07-01T00:00:00.000Z",
        endDate: "2026-07-01T00:00:00.000Z",
        period: "FULL_DAY",
        durationDays: 1,
        reason: "ลาป่วย",
        emergencyReason: null,
        specialReason: null,
        overQuotaDays: 0,
    };
}

function buildResultPayload(): LeaveResultPayload {
    const actionPayload = buildActionPayload();
    return {
        leaveId: actionPayload.leaveId,
        employee: actionPayload.employee,
        approverName: actionPayload.approver.name,
        leaveType: actionPayload.leaveType,
        startDate: actionPayload.startDate,
        endDate: actionPayload.endDate,
        period: actionPayload.period,
        durationDays: actionPayload.durationDays,
        status: "APPROVED",
        reason: null,
    };
}

function buildDecisionPayload(): LeaveCancelledAfterApprovalPayload {
    return {
        leaveId: "leave-1",
        employee: {
            employeeId: 10,
            userId: 1,
            email: "employee@example.com",
            name: "Employee User",
        },
        decisionActorName: "Admin User",
        decisionActorRole: "ADMIN",
        recoveryOverride: true,
        leaveType: "SICK",
        startDate: "2026-07-01T00:00:00.000Z",
        endDate: "2026-07-01T00:00:00.000Z",
        period: "FULL_DAY",
        durationDays: 1,
    };
}

function buildNotTakenDecisionPayload(): LeaveNotTakenConfirmedPayload {
    return buildDecisionPayload();
}

describe("leave notification delivery", () => {
    beforeEach(() => {
        mockReset(prismaMock);
        vi.clearAllMocks();
        notificationMocks.createForUserOnce.mockResolvedValue(undefined);
        leaveEmailMocks.sendLeaveActionNotification.mockResolvedValue(true);
        leaveEmailMocks.sendLeaveResultNotification.mockResolvedValue(true);
        leaveEmailMocks.sendLeaveCancelledAfterApprovalNotification.mockResolvedValue(true);
        leaveEmailMocks.sendLeaveNotTakenConfirmedNotification.mockResolvedValue(true);
    });

    it.each([
        ["action", "มีคำขอลาใหม่รออนุมัติ", 2],
        ["approved", "คำขอลาได้รับการอนุมัติ", 1],
        ["rejected", "คำขอลาไม่ได้รับการอนุมัติ", 1],
        ["cancelled", "คำขอลาถูกยกเลิก", 2],
        ["cancellationRequested", "มีคำขอยกเลิกวันลารอยืนยัน", 2],
        ["cancelledAfterApproval", "ยืนยันการยกเลิกวันลาแล้ว", 1],
        ["notTakenRequested", "มีรายการแจ้งไม่ได้ใช้วันลารอยืนยัน", 2],
        ["notTakenConfirmed", "ยืนยันไม่ได้ใช้วันลาแล้ว", 1],
    ] as const)("keeps %s Inbox title consistent with Email/LINE and separates context", async (event, title, userId) => {
        for (const mock of Object.values(leaveEmailMocks)) mock.mockResolvedValue(true);
        const action = buildActionPayload();
        const request = { ...action, note: "เหตุผล" };
        switch (event) {
            case "action": await sendLeaveActionNotifications(action); break;
            case "approved": case "rejected": await sendLeaveResultNotifications({ ...buildResultPayload(), status: event === "approved" ? "APPROVED" : "REJECTED" }); break;
            case "cancelled": await sendLeaveCancelledNotifications(request); break;
            case "cancellationRequested": await sendLeaveCancellationRequestedNotifications(request); break;
            case "cancelledAfterApproval": await sendLeaveCancelledAfterApprovalNotifications(buildDecisionPayload()); break;
            case "notTakenRequested": await sendLeaveNotTakenRequestedNotifications(request); break;
            case "notTakenConfirmed": await sendLeaveNotTakenConfirmedNotifications(buildNotTakenDecisionPayload()); break;
        }
        expect(notificationMocks.createForUserOnce).toHaveBeenCalledWith(expect.objectContaining({ title, userId }), prismaMock);
        const message = notificationMocks.createForUserOnce.mock.calls[0]?.[0].message;
        expect(message).toContain("ลาป่วย");
        expect(message).not.toContain(title);
    });

    it("builds canonical employee and approver name snapshots", () => {
        const employee = buildLeaveRecipientSnapshot({
            id: 10,
            firstName: "สมชาย",
            lastName: "ใจดี",
            nickname: "ชาย",
            email: "employee@example.com",
            user: { id: 1 },
        });
        const approver = buildConfiguredApproverSnapshot({
            id: 20,
            firstName: "สมหญิง",
            lastName: "ใจดี",
            nickname: "หญิง",
            email: "manager@example.com",
            user: { id: 2, email: "manager@example.com" },
        });

        expect(employee.name).toBe("สมชาย ใจดี (ชาย)");
        expect(approver.name).toBe("สมหญิง ใจดี (หญิง)");
    });

    it("continues to parse legacy leave outbox name snapshots", () => {
        expect(parseLeaveActionPayload(buildActionPayload())).toEqual(
            buildActionPayload(),
        );
    });

    it("still creates in-app emergency leave notification when action email delivery fails", async () => {
        leaveEmailMocks.sendLeaveActionNotification.mockResolvedValue(false);
        const payload = {
            ...buildActionPayload(),
            emergencyReason: "ป่วยฉุกเฉินจนยื่นคำขอไม่ทัน",
        };

        await expect(sendLeaveActionNotifications(payload)).rejects.toThrow(
            "LEAVE_ACTION email notification failed",
        );
        expect(notificationMocks.createForUserOnce).toHaveBeenCalledWith(
            expect.objectContaining({
                type: "LEAVE_REQUESTED",
                referenceId: "leave-1",
                userId: 2,
                message: expect.stringContaining("ลาย้อนหลัง"),
            }),
            prismaMock,
        );
    });

    it("reminds the approver in-app to check vacation entitlement next to the over-quota flag", async () => {
        await sendLeaveActionNotifications({
            ...buildActionPayload(),
            leaveType: "VACATION",
            overQuotaDays: 2,
        });

        const message = notificationMocks.createForUserOnce.mock.calls[0]?.[0].message;
        expect(message).toContain("ลาพักร้อน");
        expect(message).toContain("(เกินโควต้า)");
        expect(message).toContain(VACATION_APPROVAL_NOTICE_SHORT);
    });

    it.each(["SICK", "PERSONAL"] as const)("omits the in-app vacation reminder for %s", async (leaveType) => {
        await sendLeaveActionNotifications({ ...buildActionPayload(), leaveType });

        expect(notificationMocks.createForUserOnce.mock.calls[0]?.[0].message)
            .not.toContain(VACATION_APPROVAL_NOTICE_SHORT);
    });

    it("omits the in-app vacation reminder from result, cancellation and not-taken messages", async () => {
        for (const mock of Object.values(leaveEmailMocks)) mock.mockResolvedValue(true);
        const vacation = { leaveType: "VACATION" as const };
        const request = { ...buildActionPayload(), ...vacation, note: "เหตุผล" };
        await sendLeaveResultNotifications({ ...buildResultPayload(), ...vacation });
        await sendLeaveCancelledNotifications(request);
        await sendLeaveCancellationRequestedNotifications(request);
        await sendLeaveCancelledAfterApprovalNotifications({ ...buildDecisionPayload(), ...vacation });
        await sendLeaveNotTakenRequestedNotifications(request);
        await sendLeaveNotTakenConfirmedNotifications({ ...buildNotTakenDecisionPayload(), ...vacation });

        const messages = notificationMocks.createForUserOnce.mock.calls.map(([input]) => input.message);
        expect(messages.length).toBeGreaterThanOrEqual(6);
        expect(messages.join("\n")).not.toContain(VACATION_APPROVAL_NOTICE_SHORT);
    });

    it("composes result notification-once semantics through Notification", async () => {
        await expect(
            sendLeaveResultNotifications(buildResultPayload()),
        ).resolves.toBeUndefined();
        expect(notificationMocks.createForUserOnce).toHaveBeenCalledWith(
            expect.objectContaining({
                type: "LEAVE_APPROVED",
                referenceId: "leave-1",
                userId: 1,
                dedupeKey: "leave:1:LEAVE_APPROVED:leave-1",
            }),
            prismaMock,
        );
    });

    it("shows the admin as the decision actor for cancellation recovery", async () => {
        await sendLeaveCancelledAfterApprovalNotifications(buildDecisionPayload());

        expect(notificationMocks.createForUserOnce).toHaveBeenCalledWith(
            expect.objectContaining({
                type: "LEAVE_CANCELLED_AFTER_APPROVAL",
                message: expect.stringContaining(
                    "ผู้ยืนยัน: ผู้ดูแลระบบ Admin User",
                ),
            }),
            prismaMock,
        );
    });

    it("shows the admin as the decision actor for not-taken recovery", async () => {
        await sendLeaveNotTakenConfirmedNotifications(buildNotTakenDecisionPayload());

        expect(notificationMocks.createForUserOnce).toHaveBeenCalledWith(
            expect.objectContaining({
                type: "LEAVE_NOT_TAKEN_CONFIRMED",
                message: expect.stringContaining(
                    "ผู้ยืนยัน: ผู้ดูแลระบบ Admin User",
                ),
            }),
            prismaMock,
        );
    });

    it("does not label an assigned admin decision as a recovery override", async () => {
        await sendLeaveNotTakenConfirmedNotifications({
            ...buildNotTakenDecisionPayload(),
            recoveryOverride: false,
        });

        expect(notificationMocks.createForUserOnce).toHaveBeenCalledWith(
            expect.objectContaining({
                type: "LEAVE_NOT_TAKEN_CONFIRMED",
                message: expect.stringContaining("ผู้ยืนยัน: Admin User"),
            }),
            prismaMock,
        );
        expect(notificationMocks.createForUserOnce).not.toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining("ผู้ดูแลระบบ Admin User"),
            }),
            prismaMock,
        );
    });
});
