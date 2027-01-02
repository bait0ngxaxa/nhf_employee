import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { getEmployeeLeaveQuotaProjection } from "./quota-projection";
import {
    leaveAttachmentSummaryOrderBy,
    leaveAttachmentSummarySelect,
    type LeaveAttachmentUrlBuilder,
    withLeaveAttachmentSummaries,
} from "@/modules/leave/application/queries/attachment-summary";
import {
    buildEmployeeLeaveHistoryFilterWhere,
    getAvailableLeaveHistoryYears,
    type LeaveHistoryFilters,
    type LeaveHistoryMetadata,
} from "@/modules/leave/application/queries/history-filters";
import {
    ACTIVE_LEAVE_APPROVER_USER_SELECT,
    isUsableLeaveApprover,
    resolveLeaveSubmissionState,
    type LeaveSubmissionState,
} from "@/modules/leave/domain/approver-eligibility";
import { toLeaveRequestDays } from "@/modules/leave/domain/half-days";
import { getCurrentLeaveYear } from "@/modules/leave/domain/quota-year";

const EMPLOYEE_LEAVE_HISTORY_INCLUDE = {
    approver: {
        select: {
            firstName: true,
            lastName: true,
            nickname: true,
        },
    },
    attachments: {
        select: leaveAttachmentSummarySelect,
        orderBy: leaveAttachmentSummaryOrderBy,
    },
} as const satisfies Prisma.LeaveRequestInclude;

type StoredEmployeeLeaveRequest = Prisma.LeaveRequestGetPayload<{
    include: typeof EMPLOYEE_LEAVE_HISTORY_INCLUDE;
}>;
type EmployeeLeaveRequestWithAttachments = ReturnType<
    typeof withLeaveAttachmentSummaries<StoredEmployeeLeaveRequest>
>;

export interface EmployeeLeaveProfileData {
    quotas: Awaited<ReturnType<typeof getEmployeeLeaveQuotaProjection>>;
    history: Array<ReturnType<typeof toLeaveRequestDays<EmployeeLeaveRequestWithAttachments>>>;
    metadata: LeaveHistoryMetadata;
    submissionState: LeaveSubmissionState;
}

export interface EmployeeLeaveProfileQuery {
    employeeId: number;
    page: number;
    limit: number;
    filters: LeaveHistoryFilters;
    buildAttachmentUrl?: LeaveAttachmentUrlBuilder;
}

/** Returns the state only: the approver and the failed part of the rule stay on the server. */
async function getLeaveSubmissionState(employeeId: number): Promise<LeaveSubmissionState> {
    const employee = await prisma.employee.findUnique({
        where: { id: employeeId },
        select: {
            manager: {
                select: {
                    id: true,
                    status: true,
                    deletedAt: true,
                    user: { select: ACTIVE_LEAVE_APPROVER_USER_SELECT },
                },
            },
            // The same condition as `isManager` in findCurrentEmployeeProjection.
            subordinates: { select: { id: true }, take: 1 },
        },
    });
    return resolveLeaveSubmissionState({
        hasUsableApprover: isUsableLeaveApprover(employeeId, employee?.manager),
        isApprover: (employee?.subordinates.length ?? 0) > 0,
    });
}

export async function getEmployeeLeaveProfile(
    input: EmployeeLeaveProfileQuery,
): Promise<EmployeeLeaveProfileData> {
    const employeeHistoryScopeWhere: Prisma.LeaveRequestWhereInput = {
        employeeId: input.employeeId,
    };
    const historyFilterWhere = buildEmployeeLeaveHistoryFilterWhere(input.filters);
    const where: Prisma.LeaveRequestWhereInput = {
        ...employeeHistoryScopeWhere,
        ...(historyFilterWhere ?? {}),
    };
    const quotas = await getEmployeeLeaveQuotaProjection(input.employeeId, getCurrentLeaveYear());
    const skip = (input.page - 1) * input.limit;
    const [history, totalCount, availableYearRange, submissionState] = await Promise.all([
        prisma.leaveRequest.findMany({
            where,
            skip,
            take: input.limit,
            orderBy: { createdAt: "desc" },
            include: EMPLOYEE_LEAVE_HISTORY_INCLUDE,
        }),
        prisma.leaveRequest.count({ where }),
        prisma.leaveRequest.aggregate({
            where: employeeHistoryScopeWhere,
            _min: { startDate: true },
            _max: { startDate: true },
        }),
        getLeaveSubmissionState(input.employeeId),
    ]);

    return {
        quotas,
        history: history.map((request) =>
            toLeaveRequestDays(
                withLeaveAttachmentSummaries(request, input.buildAttachmentUrl),
            ),
        ),
        metadata: {
            currentPage: input.page,
            totalPages: Math.ceil(totalCount / input.limit),
            totalItems: totalCount,
            itemsPerPage: input.limit,
            availableYears: getAvailableLeaveHistoryYears(
                availableYearRange._min.startDate,
                availableYearRange._max.startDate,
            ),
        },
        submissionState,
    };
}
