import type { LeaveCarryCredit, LeaveQuota, Prisma } from "@prisma/client";

import type { RequestClientMetadata } from "@/lib/network/request-client-metadata";
import { getEmployeeDisplayName } from "@/modules/employee";
import type { LeaveAuthorizationContext } from "@/modules/leave/application/authorization";
import { projectLeaveQuotas } from "@/modules/leave/application/queries/quota-projection";
import { signedHalfDaysToDays, halfDaysToDays } from "@/modules/leave/domain/half-days";
import { calculateEffectiveEntitlementHalfDays } from "@/modules/leave/domain/quota-accounting";
import type {
    CarryCreditLeaveType,
    StoredCarryCreditLeaveType,
} from "@/modules/leave/domain/carry-credit";
import {
    LEAVE_CARRY_EMPLOYEE_SELECT,
    type LeaveCarryEmployee,
} from "@/modules/leave/domain/carry-start-year";
import { lockEmployeeRows } from "@/modules/leave/infrastructure/persistence/transaction";
import { LEAVE_CARRY_CREDIT_MESSAGES } from "@/modules/leave/schemas/carry-credit";

export const LEAVE_CARRY_CREDIT_CAPABILITY = "leave.carry_credit.manage";

export const LEAVE_CARRY_CREDIT_ERROR_MESSAGES = Object.freeze({
    employeeNotFound: "ไม่พบข้อมูลพนักงาน",
    employeeInactive: "เพิ่มยอดลาสะสมเดิมได้เฉพาะพนักงานที่ยังปฏิบัติงานอยู่",
    duplicate: "เคยเพิ่มยอดลาสะสมเดิมประเภทนี้ให้พนักงานคนนี้แล้ว",
    creditNotFound: "ไม่พบรายการยอดลาสะสมเดิม",
    vacationOnly: LEAVE_CARRY_CREDIT_MESSAGES.leaveType,
    pastYearReadOnly: "รายการยอดลาสะสมเดิมของปีที่ผ่านมาแก้ไขไม่ได้",
    forbidden: "คุณไม่มีสิทธิ์จัดการยอดลาสะสมเดิม",
    failed: "บันทึกยอดลาสะสมเดิมไม่สำเร็จ กรุณาลองใหม่",
    loadFailed: "โหลดข้อมูลยอดลาสะสมเดิมไม่สำเร็จ กรุณาลองใหม่",
});

/** A safe, client-facing failure; technical detail stays in server logs. */
export class LeaveCarryCreditError extends Error {
    readonly statusCode: number;

    constructor(message: string, statusCode: number) {
        super(message);
        this.name = "LeaveCarryCreditError";
        this.statusCode = statusCode;
    }
}

export type LeaveCarryCreditActor = {
    userEmail: string;
    authorization: LeaveAuthorizationContext;
    requestMetadata: RequestClientMetadata;
};

export type LeaveCarryCreditView = {
    id: string;
    employeeId: number;
    leaveType: StoredCarryCreditLeaveType;
    year: number;
    days: number;
    reason: string;
    isSelfGrant: boolean;
    createdAt: string;
    updatedAt: string;
};

export type LeaveCarryCreditMutationResult = {
    credit: LeaveCarryCreditView;
    changed: boolean;
    effectiveEntitlementBeforeDays: number;
    effectiveEntitlementAfterDays: number;
};

type TargetEmployee = LeaveCarryEmployee & {
    id: number;
    firstName: string;
    lastName: string;
    nickname: string | null;
    status: string;
    deletedAt: Date | null;
};

function toStoredCarryCreditLeaveType(
    leaveType: LeaveCarryCredit["leaveType"],
): StoredCarryCreditLeaveType {
    if (leaveType === "PERSONAL" || leaveType === "VACATION") {
        return leaveType;
    }
    throw new RangeError("ประเภทการลาของรายการยอดลาสะสมเดิมไม่ถูกต้อง");
}

export function toLeaveCarryCreditView(credit: LeaveCarryCredit): LeaveCarryCreditView {
    return {
        id: credit.id,
        employeeId: credit.employeeId,
        leaveType: toStoredCarryCreditLeaveType(credit.leaveType),
        year: credit.year,
        days: halfDaysToDays(credit.halfDays),
        reason: credit.reason,
        isSelfGrant: credit.isSelfGrant,
        createdAt: credit.createdAt.toISOString(),
        updatedAt: credit.updatedAt.toISOString(),
    };
}

/**
 * Effective entitlement of the credit's leave type in `year`, computed
 * read-only from persisted quota rows and the given credit of that type with
 * the same inputs ensureLeaveQuotaForYear uses (projectLeaveQuotas).
 *
 * Writes nothing and takes no lock on the current-year quota row beyond the
 * shared read lock, so callers can write the credit before touching quotas.
 * One credit exists per employee and leave type, so `creditHalfDays` (or none)
 * is the complete credit input for that type.
 */
export async function projectEffectiveEntitlementDaysInTransaction(
    tx: Prisma.TransactionClient,
    input: {
        employeeId: number;
        employee: LeaveCarryEmployee;
        year: number;
        leaveType: CarryCreditLeaveType;
        creditHalfDays: number | null;
    },
): Promise<number> {
    const { employeeId, employee, year, leaveType, creditHalfDays } = input;
    const records = await tx.leaveQuota.findMany({
        where: { employeeId, leaveType, year: { lte: year } },
    });
    const credits = creditHalfDays === null
        ? []
        : [{ leaveType, year, halfDays: creditHalfDays }];
    const quota = projectLeaveQuotas(employeeId, employee, year, records, credits)
        .find((projected) => projected.leaveType === leaveType);
    if (!quota) {
        throw new RangeError("ไม่พบประเภทการลาที่ต้องการคำนวณ");
    }
    return quota.effectiveTotalDays;
}

/**
 * Append one immutable revision row. Revisions are never updated or deleted;
 * they are the durable history behind the overwritten credit row (ADR 0004).
 */
export async function appendLeaveCarryCreditRevision(
    tx: Prisma.TransactionClient,
    revision: {
        carryCreditId: string;
        halfDays: number;
        reason: string;
        correctionReason: string | null;
        changedById: number;
    },
): Promise<void> {
    await tx.leaveCarryCreditRevision.create({ data: revision });
}

export function toEffectiveEntitlementDays(
    quota: Pick<LeaveQuota, "totalHalfDays" | "carryBalanceHalfDays">,
): number {
    return signedHalfDaysToDays(
        calculateEffectiveEntitlementHalfDays(
            quota.totalHalfDays,
            quota.carryBalanceHalfDays,
        ),
    );
}

/** Lock the target employee row first so grants for one employee serialize. */
export async function lockTargetEmployee(
    tx: Prisma.TransactionClient,
    employeeId: number,
): Promise<TargetEmployee & { displayName: string }> {
    await lockEmployeeRows(tx, [employeeId]);
    const employee = await tx.employee.findUnique({
        where: { id: employeeId },
        select: {
            id: true,
            firstName: true,
            lastName: true,
            nickname: true,
            status: true,
            deletedAt: true,
            ...LEAVE_CARRY_EMPLOYEE_SELECT,
        },
    });
    if (!employee || employee.deletedAt !== null) {
        throw new LeaveCarryCreditError(LEAVE_CARRY_CREDIT_ERROR_MESSAGES.employeeNotFound, 404);
    }
    return { ...employee, displayName: getEmployeeDisplayName(employee) };
}
