"use client";

import type { ReactElement } from "react";

import { ErrorState } from "@/components/ui/state";
import { APPROVER_LEAVE_HISTORY_STATUSES } from "../../domain/constants";
import { useApprovalDecision } from "./hooks/useApprovalDecision";
import {
    useManagerApprovalModel,
    type UseManagerApprovalModelResult,
} from "./hooks/useManagerApprovalModel";
import { PendingApprovalList } from "./components/PendingApprovalList";
import { ApprovalHistoryList } from "./components/ApprovalHistoryList";
import { LeaveHistoryFilters } from "./components/LeaveHistoryFilters";
import { RejectLeaveDialog } from "./components/RejectLeaveDialog";
import { ApprovalDecisionDialog } from "./components/ApprovalDecisionDialog";
import { NotTakenPendingList } from "./components/NotTakenPendingList";
import { CancellationPendingList } from "./components/CancellationPendingList";
import {
    ApprovalPaginatedSection,
    ApprovalSectionHeader,
} from "./components/ApprovalDashboardPrimitives";
import { ManagerApprovalDashboardSkeleton } from "./LeaveSkeletons";
import type { LeavePresentationCapabilities } from "../../application/types";

interface ManagerApprovalDashboardProps {
    leaveCapabilities?: LeavePresentationCapabilities;
    hasApprovalRelationship?: boolean;
}

export function ManagerApprovalDashboard({
    leaveCapabilities,
    hasApprovalRelationship,
}: ManagerApprovalDashboardProps = {}): ReactElement {
    const model = useManagerApprovalModel({
        leaveCapabilities,
        hasApprovalRelationship,
    });

    if (model.isLoading) {
        return <ManagerApprovalDashboardSkeleton />;
    }

    if (!model.canShowApprovalSurface) {
        return (
            <div
                className="border-y border-status-warning-border bg-status-warning-surface px-4 py-5 text-sm leading-6 text-status-warning-strong"
                role="status"
            >
                บัญชีนี้ยังไม่มีรายการอนุมัติการลาที่พร้อมให้แสดง
            </div>
        );
    }

    if (model.isFailed) {
        return (
            <ErrorState
                title="โหลดรายการอนุมัติการลาไม่สำเร็จ"
                action={{ label: "ลองใหม่", onClick: model.retry }}
            />
        );
    }

    return <ApprovalWorkspace model={model} />;
}

/** Holds the open decision, so that losing the approval surface destroys it. */
function ApprovalWorkspace({ model }: { model: UseManagerApprovalModelResult }): ReactElement {
    const { decision, rejectReason, setRejectReason, open, close, confirm } = useApprovalDecision(model);

    return (
        <div className="space-y-8">
            <ApprovalPaginatedSection
                metadata={model.metadata?.pending}
                isFailed={model.failedGroups.pending}
                onPageChange={model.setPendingPage}
                className="space-y-3"
            >
                <ApprovalSectionHeader
                    title="รายการรอพิจารณา"
                    description="คำขอลาคงค้างของพนักงานที่รอรับการอนุมัติจากคุณ"
                    count={model.metadata?.pending.totalItems ?? model.pending.length}
                    tone="attention"
                />
                {model.failedGroups.pending ? (
                    <ErrorState
                        compact
                        title="โหลดคำขอลาไม่สำเร็จ"
                        action={{ label: "ลองใหม่", onClick: model.retry }}
                    />
                ) : (
                    <PendingApprovalList
                        pending={model.pending}
                        isProcessing={model.isProcessing}
                        onApprove={(leave) => open("APPROVE", leave)}
                        onOpenReject={(leave) => open("REJECT", leave)}
                        canApproveAssignedRequests={model.canApproveAssignedRequests}
                    />
                )}
            </ApprovalPaginatedSection>

            <div className="grid gap-8 border-t border-border-subtle pt-8 xl:grid-cols-2">
                <ApprovalPaginatedSection
                    metadata={model.metadata?.notTakenPending}
                isFailed={model.failedGroups.notTakenPending}
                    onPageChange={model.setNotTakenPage}
                    className="space-y-3"
                >
                    <ApprovalSectionHeader
                        title="รายการรอยืนยันไม่ได้ใช้วันลา"
                        description="เมื่อยืนยันแล้วระบบจะคืนโควต้าตามวันลาสุทธิของคำขอเดิม"
                        count={model.metadata?.notTakenPending.totalItems ?? model.notTakenPending.length}
                        tone="info"
                    />
                    {model.failedGroups.notTakenPending ? (
                        <ErrorState
                            compact
                            title="โหลดรายการแจ้งไม่ได้ใช้วันลาไม่สำเร็จ"
                            action={{ label: "ลองใหม่", onClick: model.retry }}
                        />
                    ) : (
                        <NotTakenPendingList
                            items={model.notTakenPending}
                            isProcessing={model.isProcessing}
                            onConfirm={(leave) => open("CONFIRM_NOT_TAKEN", leave)}
                            canConfirmAssignedNotTaken={model.canConfirmAssignedNotTaken}
                        />
                    )}
                </ApprovalPaginatedSection>

                <ApprovalPaginatedSection
                    metadata={model.metadata?.cancellationPending}
                isFailed={model.failedGroups.cancellationPending}
                    onPageChange={model.setCancellationPage}
                    className="space-y-3"
                >
                    <ApprovalSectionHeader
                        title="รายการรอยืนยันยกเลิกวันลา"
                        description="ยืนยันเพื่อยกเลิกและคืนโควต้า หรือปิดคำขอเพื่อคงสถานะอนุมัติเดิม"
                        count={model.metadata?.cancellationPending.totalItems ?? model.cancellationPending.length}
                        tone="attention"
                    />
                    {model.failedGroups.cancellationPending ? (
                        <ErrorState
                            compact
                            title="โหลดรายการขอยกเลิกวันลาไม่สำเร็จ"
                            action={{ label: "ลองใหม่", onClick: model.retry }}
                        />
                    ) : (
                        <CancellationPendingList
                            items={model.cancellationPending}
                            isProcessing={model.isProcessing}
                            onConfirm={(leave) => open("CONFIRM_CANCELLATION", leave)}
                            onReject={(leave) => open("REJECT_CANCELLATION", leave)}
                            canDecideAssignedCancellations={model.canDecideAssignedCancellations}
                        />
                    )}
                </ApprovalPaginatedSection>
            </div>

            <ApprovalPaginatedSection
                metadata={model.metadata?.history}
                isFailed={model.failedGroups.history}
                onPageChange={model.setHistoryPage}
                className="space-y-3 border-t border-border-subtle pt-8"
            >
                <ApprovalSectionHeader
                    title="ประวัติการพิจารณา"
                    description="รายการที่มีการตัดสินใจแล้ว"
                    count={model.metadata?.history.totalItems ?? model.history.length}
                    tone="neutral"
                />
                <LeaveHistoryFilters
                    query={model.historyQuery}
                    queryPlaceholder="ค้นหาชื่อพนักงาน..."
                    queryLabel="ค้นหาชื่อพนักงานในประวัติการพิจารณา"
                    leaveType={model.historyLeaveType}
                    status={model.historyStatus}
                    year={model.historyYear}
                    yearOptions={model.metadata?.history.availableYears ?? []}
                    statusOptions={APPROVER_LEAVE_HISTORY_STATUSES}
                    hasActiveFilters={model.hasHistoryFilters}
                    isSearchAlwaysVisible
                    onQueryChange={model.setHistoryQuery}
                    onLeaveTypeChange={model.setHistoryLeaveType}
                    onStatusChange={model.setHistoryStatus}
                    onYearChange={model.setHistoryYear}
                    onReset={model.resetHistoryFilters}
                />
                {model.failedGroups.history ? (
                    <ErrorState
                        compact
                        title="โหลดประวัติการพิจารณาไม่สำเร็จ"
                        action={{ label: "ลองใหม่", onClick: model.retry }}
                    />
                ) : (
                    <ApprovalHistoryList
                        history={model.history}
                        isFiltered={model.hasHistoryFilters}
                        isRefreshing={model.isRefreshing}
                    />
                )}
            </ApprovalPaginatedSection>

            <RejectLeaveDialog
                open={decision?.action === "REJECT"}
                selectedLeave={decision?.leave ?? null}
                rejectReason={rejectReason}
                isProcessing={model.isProcessing}
                onOpenChange={(isOpen) => {
                    if (!isOpen) close();
                }}
                onRejectReasonChange={setRejectReason}
                onConfirmReject={confirm}
            />
            {decision && decision.action !== "REJECT" ? (
                <ApprovalDecisionDialog
                    action={decision.action}
                    leave={decision.leave}
                    isProcessing={model.isProcessing}
                    onClose={close}
                    onConfirm={() => void confirm()}
                />
            ) : null}
        </div>
    );
}
