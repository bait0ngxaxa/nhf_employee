import type { Prisma } from "@prisma/client";
import type { RequestClientMetadata } from "@/lib/network/request-client-metadata";
import { appendAuditInTransaction } from "@/modules/audit";
import {
    type LeaveAuditDetailsFor,
    type LeaveContractedAuditAction,
} from "@/modules/leave/domain/audit";

export { lockEmployeeRows } from "@/lib/db/row-locks";

export async function lockLeaveRequestRow(
    tx: Prisma.TransactionClient,
    leaveId: string,
): Promise<void> {
    await tx.$queryRaw`
        SELECT id
        FROM leave_requests
        WHERE id = ${leaveId}
        FOR UPDATE
    `;
}

type LeaveCarryCreditAuditAction = Extract<
    LeaveContractedAuditAction,
    `LEAVE_CARRY_CREDIT_${string}`
>;

export async function createLeaveCarryCreditAuditInTransaction<
    Action extends LeaveCarryCreditAuditAction,
>(
    tx: Prisma.TransactionClient,
    action: Action,
    actor: {
        userId: number;
        userEmail: string;
        requestMetadata: RequestClientMetadata;
    },
    details: LeaveAuditDetailsFor<Action>,
): Promise<void> {
    await appendAuditInTransaction(tx, {
        action,
        entityType: "LeaveCarryCredit",
        userId: actor.userId,
        userEmail: actor.userEmail,
        ipAddress: actor.requestMetadata.ipAddress,
        userAgent: actor.requestMetadata.userAgent,
        details,
    });
}

type LeaveTransactionAuditAction = Extract<
    LeaveContractedAuditAction,
    `LEAVE_REQUEST_${string}`
>;

export async function createLeaveAuditInTransaction<
    Action extends LeaveTransactionAuditAction,
>(
    tx: Prisma.TransactionClient,
    action: Action,
    leaveId: string,
    userId: number | null,
    userEmail: string,
    requestMetadata: RequestClientMetadata,
    details: LeaveAuditDetailsFor<Action>,
): Promise<void> {
    await appendAuditInTransaction(tx, {
        action,
        entityType: "LeaveRequest",
        userId: userId ?? undefined,
        userEmail,
        ipAddress: requestMetadata.ipAddress,
        userAgent: requestMetadata.userAgent,
        details: {
            ...details,
            metadata: {
                ...details.metadata,
                leaveRequestId: leaveId,
            },
        },
    });
}
