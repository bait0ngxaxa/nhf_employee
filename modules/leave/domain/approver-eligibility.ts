import type { Prisma } from "@prisma/client";
import { z } from "zod";

type LeaveApproverUserState = {
    id: number;
    email: string;
    isActive: boolean;
    deletedAt: Date | null;
};

export type LeaveApproverState = {
    status: string;
    deletedAt: Date | null;
    user?: LeaveApproverUserState | null;
};

export const ACTIVE_LEAVE_APPROVER_USER_SELECT = {
    id: true,
    email: true,
    isActive: true,
    deletedAt: true,
} as const;

export const ACTIVE_LEAVE_EMPLOYEE_QUERY_WHERE = {
    status: "ACTIVE",
    deletedAt: null,
    user: {
        is: {
            isActive: true,
            deletedAt: null,
        },
    },
} as const satisfies Prisma.EmployeeWhereInput;

export const ACTIVE_LEAVE_APPROVER_QUERY_WHERE = {
    ...ACTIVE_LEAVE_EMPLOYEE_QUERY_WHERE,
    user: {
        is: {
            ...ACTIVE_LEAVE_EMPLOYEE_QUERY_WHERE.user.is,
            email: {
                contains: "@",
                not: { endsWith: "@temp.local" },
            },
        },
    },
} as const satisfies Prisma.EmployeeWhereInput;

const usableEmailSchema = z.string().trim().email();

export function isUsableLeaveEmail(email: string): boolean {
    const normalizedEmail = email.trim().toLowerCase();
    return usableEmailSchema.safeParse(normalizedEmail).success
        && !normalizedEmail.endsWith("@temp.local");
}

export function isActiveLeaveApprover<T extends LeaveApproverState>(
    approver: T | null | undefined,
): approver is T & { user: NonNullable<T["user"]> } {
    return Boolean(
        approver
        && approver.status === "ACTIVE"
        && approver.deletedAt === null
        && approver.user?.isActive
        && approver.user.deletedAt === null
        && isUsableLeaveEmail(approver.user.email),
    );
}

/**
 * The one rule for "this employee can send a leave request to their approver":
 * an approver is assigned, can act, and is not the employee.
 */
export function isUsableLeaveApprover<T extends LeaveApproverState & { id: number }>(
    employeeId: number,
    approver: T | null | undefined,
): approver is T & { user: NonNullable<T["user"]> } {
    return isActiveLeaveApprover(approver) && approver.id !== employeeId;
}

/**
 * What the employee can do on their own leave page.
 * `APPROVER_ONLY` is the normal state of an executive who approves the leave of
 * others and has nobody above them, so it is not a warning.
 */
export type LeaveSubmissionState = "READY" | "APPROVER_ONLY" | "NO_APPROVER";

export function resolveLeaveSubmissionState(input: {
    hasUsableApprover: boolean;
    isApprover: boolean;
}): LeaveSubmissionState {
    if (input.hasUsableApprover) return "READY";
    return input.isApprover ? "APPROVER_ONLY" : "NO_APPROVER";
}
