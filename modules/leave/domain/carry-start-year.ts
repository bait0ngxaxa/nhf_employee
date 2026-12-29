import type { Employee } from "@prisma/client";

import type { CarryCreditLeaveType } from "@/modules/leave/domain/carry-credit";
import { getLeaveYearFromDateValue } from "@/modules/leave/domain/quota-year";

/** The leave year the system starts with. Nothing from an earlier year carries over (ADR 0006). */
export const FIRST_LEAVE_YEAR = 2027;

/** The employee dates every carry computation needs. */
export type LeaveCarryEmployee = Pick<Employee, "hireDate" | "createdAt">;

export const LEAVE_CARRY_EMPLOYEE_SELECT = {
    hireDate: true,
    createdAt: true,
} as const;

/** `hireDate` is a DATE read as UTC midnight; `createdAt` is an instant. */
function getJoinYear({ hireDate, createdAt }: LeaveCarryEmployee): number {
    return hireDate === null
        ? getLeaveYearFromDateValue(createdAt)
        : hireDate.getUTCFullYear();
}

/**
 * The first leave year whose closing balance carries into the next year.
 * An employee's first vacation year does not carry over, in either direction.
 */
export function getFirstCarryYear(
    leaveType: CarryCreditLeaveType,
    employee: LeaveCarryEmployee,
): number {
    const joinYear = getJoinYear(employee);
    return Math.max(
        FIRST_LEAVE_YEAR,
        leaveType === "VACATION" ? joinYear + 1 : joinYear,
    );
}
