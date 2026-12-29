import { EmployeeStatus } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { getEmployeeDisplayName } from "@/modules/employee";
import { getCurrentLeaveYear } from "@/modules/leave/domain/quota-year";
import { daysToHalfDays, halfDaysToDays } from "@/modules/leave/domain/half-days";
import {
    isCarryCreditLeaveType,
    type CarryCreditLeaveType,
} from "@/modules/leave/domain/carry-credit";
import { LEAVE_CARRY_EMPLOYEE_SELECT } from "@/modules/leave/domain/carry-start-year";
import {
    loadEmployeeQuotaProjectionInputs,
    projectLeaveQuotas,
} from "@/modules/leave/application/queries/quota-projection";
import type { LeaveCarryCreditPreviewQuery } from "@/modules/leave/schemas/carry-credit";

import {
    LEAVE_CARRY_CREDIT_ERROR_MESSAGES,
    LeaveCarryCreditError,
    toLeaveCarryCreditView,
    type LeaveCarryCreditView,
} from "./shared";

export type LeaveCarryCreditEmployeeOption = {
    id: number;
    name: string;
    departmentName: string | null;
    position: string;
};

/**
 * One immutable grant/correction entry (ADR 0004). Visible only to
 * `leave.carry_credit.manage` holders through this overview; never part of
 * audit details or reports.
 */
export type LeaveCarryCreditRevisionItem = {
    id: string;
    days: number;
    reason: string;
    /** null for the initial grant. */
    correctionReason: string | null;
    changedByName: string | null;
    createdAt: string;
};

export type LeaveCarryCreditListItem = LeaveCarryCreditView & {
    employeeName: string;
    createdByName: string | null;
    isEditable: boolean;
    /** Oldest first; the last entry matches the current credit values. */
    revisions: LeaveCarryCreditRevisionItem[];
};

export type LeaveCarryCreditOverview = {
    year: number;
    employees: LeaveCarryCreditEmployeeOption[];
    credits: LeaveCarryCreditListItem[];
};

export type LeaveCarryCreditPreview = {
    year: number;
    employeeId: number;
    employeeName: string;
    leaveType: CarryCreditLeaveType;
    isSelfGrant: boolean;
    existingCredit: LeaveCarryCreditView | null;
    /** Effective entitlement of the current leave year with stored credits. */
    effectiveEntitlementBeforeDays: number;
    /** Effective entitlement if this credit (new or corrected) is saved. */
    effectiveEntitlementAfterDays: number;
    /** Days this credit adds after the yearly maximum; less than requested when it is cut. */
    addedDays: number;
};

/**
 * Active employees and every recorded credit, with its revision history, for
 * the management dashboard. Three queries plus one user lookup regardless of
 * the number of credits (no N+1).
 */
export async function getLeaveCarryCreditOverview(
    now: Date = new Date(),
): Promise<LeaveCarryCreditOverview> {
    const year = getCurrentLeaveYear(now);
    const [employees, credits] = await Promise.all([
        prisma.employee.findMany({
            where: { status: EmployeeStatus.ACTIVE, deletedAt: null },
            select: {
                id: true,
                firstName: true,
                lastName: true,
                nickname: true,
                position: true,
                dept: { select: { name: true } },
            },
            orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
        }),
        prisma.leaveCarryCredit.findMany({
            include: {
                employee: { select: { firstName: true, lastName: true, nickname: true } },
                revisions: {
                    select: {
                        id: true,
                        halfDays: true,
                        reason: true,
                        correctionReason: true,
                        changedById: true,
                        createdAt: true,
                    },
                    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                },
            },
            orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        }),
    ]);
    const userIds = Array.from(new Set(credits.flatMap(({ createdById, revisions }) => [
        createdById,
        ...revisions.map(({ changedById }) => changedById),
    ])));
    const users = userIds.length === 0
        ? []
        : await prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, name: true },
        });
    const userNames = new Map(users.map(({ id, name }) => [id, name]));

    return {
        year,
        employees: employees.map((employee) => ({
            id: employee.id,
            name: getEmployeeDisplayName(employee),
            departmentName: employee.dept?.name ?? null,
            position: employee.position,
        })),
        credits: credits.map(({ employee, revisions, ...credit }) => ({
            ...toLeaveCarryCreditView(credit),
            employeeName: getEmployeeDisplayName(employee),
            createdByName: userNames.get(credit.createdById) ?? null,
            isEditable: credit.year === year && isCarryCreditLeaveType(credit.leaveType),
            revisions: revisions.map((revision) => ({
                id: revision.id,
                days: halfDaysToDays(revision.halfDays),
                reason: revision.reason,
                correctionReason: revision.correctionReason,
                changedByName: userNames.get(revision.changedById) ?? null,
                createdAt: revision.createdAt.toISOString(),
            })),
        })),
    };
}

/**
 * Server-backed preview using the read-only projection, so the numbers match
 * what ensureLeaveQuotaForYear will persist for the current leave year.
 */
export async function previewLeaveCarryCredit(
    actorEmployeeId: number | null,
    query: LeaveCarryCreditPreviewQuery,
    now: Date = new Date(),
): Promise<LeaveCarryCreditPreview> {
    const year = getCurrentLeaveYear(now);
    const employee = await prisma.employee.findUnique({
        where: { id: query.employeeId },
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
    if (employee.status !== EmployeeStatus.ACTIVE) {
        throw new LeaveCarryCreditError(LEAVE_CARRY_CREDIT_ERROR_MESSAGES.employeeInactive, 400);
    }

    const [{ records, credits }, existing] = await Promise.all([
        loadEmployeeQuotaProjectionInputs(employee.id, year),
        prisma.leaveCarryCredit.findUnique({
            where: {
                employeeId_leaveType: {
                    employeeId: employee.id,
                    leaveType: query.leaveType,
                },
            },
        }),
    ]);
    const otherCredits = credits.filter((credit) => credit.leaveType !== query.leaveType);
    const proposedCredits = [
        ...otherCredits,
        { leaveType: query.leaveType, year, halfDays: daysToHalfDays(query.days) },
    ];
    const effectiveFor = (input: typeof credits): number => {
        const quota = projectLeaveQuotas(employee.id, employee, year, records, input)
            .find(({ leaveType }) => leaveType === query.leaveType);
        if (!quota) {
            throw new RangeError("ไม่พบประเภทการลาที่ต้องการคำนวณ");
        }
        return quota.effectiveTotalDays;
    };
    const proposedEntitlementDays = effectiveFor(proposedCredits);
    // A past-year credit cannot be corrected, so it stays in the proposal unchanged.
    const isPastYearCredit = existing !== null && existing.year !== year;

    return {
        year,
        employeeId: employee.id,
        employeeName: getEmployeeDisplayName(employee),
        leaveType: query.leaveType,
        isSelfGrant: actorEmployeeId === employee.id,
        existingCredit: existing ? toLeaveCarryCreditView(existing) : null,
        effectiveEntitlementBeforeDays: effectiveFor(credits),
        effectiveEntitlementAfterDays: isPastYearCredit
            ? effectiveFor(credits)
            : proposedEntitlementDays,
        addedDays: proposedEntitlementDays - effectiveFor(otherCredits),
    };
}
