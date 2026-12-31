"use client";

import { useState, type ReactElement, type ReactNode } from "react";

import { ErrorState } from "@/components/ui/state";
import { APPROVER_LEAVE_HISTORY_STATUSES } from "../../domain/constants";
import {
    hasApprovalWarnings,
    useManagerApprovalModel,
} from "./hooks/useManagerApprovalModel";
import { PendingApprovalList } from "./components/PendingApprovalList";
import { ApprovalHistoryList } from "./components/ApprovalHistoryList";
import { LeaveHistoryFilters } from "./components/LeaveHistoryFilters";
import { RejectLeaveDialog } from "./components/RejectLeaveDialog";
import { ApprovalConfirmDialog } from "./components/ApprovalConfirmDialog";
import { NotTakenPendingList } from "./components/NotTakenPendingList";
import { CancellationPendingList } from "./components/CancellationPendingList";
import {
    ApprovalPaginatedSection,
    ApprovalSectionHeader,
} from "./components/ApprovalDashboardPrimitives";
import { ManagerApprovalDashboardSkeleton } from "./LeaveSkeletons";
import type { LeavePresentationCapabilities } from "../../application/types";
import type { PendingLeave } from "./hooks/useLeaveApprovals";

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
                ) : model.canApproveAssignedRequests ? (
                    <ManagerApprovalDecisionCapabilitySession model={model}>
                        {({ onApprove, onOpenReject, dialogs }) => (
                            <>
                                <PendingApprovalList
                                    pending={model.pending}
                                    isProcessing={model.isProcessing}
                                    onApprove={onApprove}
                                    onOpenReject={onOpenReject}
                                    canApproveAssignedRequests
                                />
                                {dialogs}
                            </>
                        )}
                    </ManagerApprovalDecisionCapabilitySession>
                ) : (
                    <PendingApprovalList
                        pending={model.pending}
                        isProcessing={model.isProcessing}
                        onApprove={async () => undefined}
                        onOpenReject={() => undefined}
                        canApproveAssignedRequests={false}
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
                            onConfirm={model.confirmNotTaken}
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
                            onConfirm={model.confirmCancellation}
                            onReject={model.rejectCancellation}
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

        </div>
    );
}

interface ManagerApprovalDecisionSessionRenderProps {
    onApprove: (leave: PendingLeave) => Promise<void>;
    onOpenReject: (leave: PendingLeave) => void;
    dialogs: ReactNode;
}

function ManagerApprovalDecisionCapabilitySession({
    model,
    children,
}: {
    model: ReturnType<typeof useManagerApprovalModel>;
    children: (props: ManagerApprovalDecisionSessionRenderProps) => ReactNode;
}) {
    const [selectedLeave, setSelectedLeave] = useState<PendingLeave | null>(null);
    const [approvalConfirmLeave, setApprovalConfirmLeave] = useState<PendingLeave | null>(null);
    const [isRejectDialogOpen, setIsRejectDialogOpen] = useState(false);
    const [rejectReason, setRejectReason] = useState("");

    const closeRejectDialog = (): void => {
        setIsRejectDialogOpen(false);
        setRejectReason("");
        setSelectedLeave(null);
    };

    const handleApprove = async (leave: PendingLeave): Promise<void> => {
        if (hasApprovalWarnings(leave)) {
            setApprovalConfirmLeave(leave);
            return;
        }
        await model.approveLeave(leave);
    };

    const confirmApproveLeave = async (): Promise<void> => {
        if (!approvalConfirmLeave) {
            return;
        }
        const succeeded = await model.approveLeave(approvalConfirmLeave);
        if (succeeded) {
            setApprovalConfirmLeave(null);
        }
    };

    const handleOpenReject = (leave: PendingLeave): void => {
        setSelectedLeave(leave);
        setRejectReason("");
        setIsRejectDialogOpen(true);
    };

    const rejectLeave = async (): Promise<void> => {
        if (!selectedLeave) {
            return;
        }
        const succeeded = await model.rejectLeave(selectedLeave, rejectReason);
        if (succeeded) {
            closeRejectDialog();
        }
    };

    return children({
        onApprove: handleApprove,
        onOpenReject: handleOpenReject,
        dialogs: (
            <>
                <RejectLeaveDialog
                    open={isRejectDialogOpen}
                    selectedLeave={selectedLeave}
                    rejectReason={rejectReason}
                    isProcessing={model.isProcessing}
                    onOpenChange={(open) => {
                        if (!open) closeRejectDialog();
                    }}
                    onRejectReasonChange={setRejectReason}
                    onConfirmReject={rejectLeave}
                />
                <ApprovalConfirmDialog
                    leave={approvalConfirmLeave}
                    isProcessing={model.isProcessing}
                    onOpenChange={(open) => {
                        if (!open) setApprovalConfirmLeave(null);
                    }}
                    onConfirm={confirmApproveLeave}
                />
            </>
        ),
    });
}
