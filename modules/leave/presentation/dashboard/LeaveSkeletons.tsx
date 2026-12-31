import type { ReactElement } from "react";

import {
    SectionHeaderSkeleton,
    TabsSkeleton,
} from "@/components/dashboard/feedback/SectionSkeleton";
import { Skeleton } from "@/components/ui/skeleton";

function LeaveQuotaSkeleton(): ReactElement {
    return (
        <div className="p-5">
            <Skeleton className="my-0.5 h-5 w-24" />
            <Skeleton className="mb-3 mt-1 h-9 w-40 max-w-full" />
            <Skeleton className="h-1.5 w-full rounded-full" />
        </div>
    );
}

function LeaveHistoryItemSkeleton(): ReactElement {
    return (
        <div className="flex min-h-18 items-center gap-4 px-5 py-3">
            <div className="grid min-w-0 flex-1 gap-1 @2xl:grid-cols-[11rem_minmax(0,1fr)] @2xl:gap-4">
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-5 w-32" />
            </div>
            <Skeleton className="h-6 w-24 rounded-full" />
            <Skeleton className="size-4" />
        </div>
    );
}

export function LeaveHistoryRowsSkeleton(): ReactElement {
    return (
        <div className="@container">
            <div className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-surface-raised">
                {Array.from({ length: 5 }).map((_, index) => (
                    <LeaveHistoryItemSkeleton key={index} />
                ))}
            </div>
        </div>
    );
}

function EmployeeLeaveDashboardSkeletonContent(): ReactElement {
    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <Skeleton className="h-7 w-48" />
                <Skeleton className="h-11 w-32" />
            </div>

            <div className="@container">
                <div className="grid divide-y divide-border-subtle rounded-xl border border-border-subtle bg-surface-raised @2xl:grid-cols-3 @2xl:divide-x @2xl:divide-y-0">
                    {Array.from({ length: 3 }).map((_, index) => (
                        <LeaveQuotaSkeleton key={index} />
                    ))}
                </div>
            </div>

            <div className="mt-2 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                    <Skeleton className="h-7 w-32" />
                    <div className="flex flex-wrap gap-2">
                        {["w-20", "w-24", "w-28", "w-24", "w-36"].map((width, index) => (
                            <Skeleton key={index} className={`h-11 rounded-full ${width}`} />
                        ))}
                    </div>
                </div>
                <LeaveHistoryRowsSkeleton />
            </div>
        </div>
    );
}

function ApprovalCardsSkeleton({ count }: { count: number }): ReactElement {
    return (
        <div className="@container">
            <div className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-surface-raised">
                {Array.from({ length: count }).map((_, index) => (
                    <div
                        key={index}
                        className="flex flex-col gap-3 px-5 py-4 @3xl:flex-row @3xl:items-center @3xl:justify-between"
                    >
                        <div className="min-w-0 flex-1 space-y-2">
                            <Skeleton className="h-5 w-56 max-w-full" />
                            <Skeleton className="h-5 w-72 max-w-full" />
                            <Skeleton className="h-5 w-40 max-w-full" />
                        </div>
                        <div className="flex gap-2">
                            <Skeleton className="h-11 flex-1 @3xl:w-24" />
                            <Skeleton className="h-11 flex-1 @3xl:w-24" />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

function ManagerApprovalDashboardSkeletonContent(): ReactElement {
    return (
        <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
                <Skeleton className="h-11 w-32 rounded-full" />
                <Skeleton className="h-11 w-40 rounded-full" />
            </div>
            <div className="space-y-3">
                <Skeleton className="h-7 w-32" />
                <ApprovalCardsSkeleton count={3} />
            </div>
        </div>
    );
}

function RecoveryGroupSkeleton(): ReactElement {
    return (
        <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-2">
                    <Skeleton className="h-7 w-56 max-w-full" />
                    <Skeleton className="h-5 w-[32rem] max-w-full" />
                </div>
                <Skeleton className="h-8 w-24 rounded-full" />
            </div>
            <ApprovalCardsSkeleton count={1} />
        </div>
    );
}

function AdminLeaveRecoveryDashboardSkeletonContent(): ReactElement {
    return (
        <div className="space-y-6">
            <Skeleton className="h-24 w-full rounded-lg" />
            <RecoveryGroupSkeleton />
            <RecoveryGroupSkeleton />
        </div>
    );
}

export function EmployeeLeaveDashboardSkeleton(): ReactElement {
    return (
        <div
            role="status"
            aria-live="polite"
            aria-busy="true"
            aria-label="กำลังโหลดข้อมูลวันลา"
        >
            <EmployeeLeaveDashboardSkeletonContent />
        </div>
    );
}

export function ManagerApprovalDashboardSkeleton(): ReactElement {
    return (
        <div
            role="status"
            aria-live="polite"
            aria-busy="true"
            aria-label="กำลังโหลดรายการอนุมัติการลา"
        >
            <ManagerApprovalDashboardSkeletonContent />
        </div>
    );
}

export function AdminLeaveRecoveryDashboardSkeleton(): ReactElement {
    return (
        <div
            role="status"
            aria-live="polite"
            aria-busy="true"
            aria-label="กำลังโหลดรายการกู้คืนวันลา"
        >
            <AdminLeaveRecoveryDashboardSkeletonContent />
        </div>
    );
}

export function LeaveManagementSectionSkeleton({
    showApprovals = false,
    showRecovery = false,
}: {
    showApprovals?: boolean;
    showRecovery?: boolean;
}): ReactElement {
    return (
        <div
            className="relative min-h-[calc(100dvh-6rem)] min-w-0 rounded-xl border border-border-subtle/70 bg-surface shadow-sm sm:rounded-2xl"
            role="status"
            aria-live="polite"
            aria-busy="true"
            aria-label="กำลังโหลดหน้าจัดการวันลา"
        >
            <div className="space-y-8 p-4 sm:space-y-10 sm:p-6 lg:p-10">
                <SectionHeaderSkeleton />
                <div className="space-y-6">
                    <TabsSkeleton count={5} />
                    {showApprovals ? (
                        <ManagerApprovalDashboardSkeletonContent />
                    ) : showRecovery ? (
                        <AdminLeaveRecoveryDashboardSkeletonContent />
                    ) : (
                        <EmployeeLeaveDashboardSkeletonContent />
                    )}
                </div>
            </div>
        </div>
    );
}
