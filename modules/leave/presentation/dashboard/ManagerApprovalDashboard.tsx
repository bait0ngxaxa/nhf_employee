"use client";

import { CheckCircle2 } from "lucide-react";
import { useRef, useState, type ReactElement, type ReactNode } from "react";

import { EmptyState, ErrorState } from "@/components/ui/state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { ApprovalPaginatedSection } from "./components/ApprovalDashboardPrimitives";
import type { LeaveApprovalGroup, LeaveApprovalPaginationMetadata } from "./hooks/useLeaveApprovals";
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

type ApprovalView = "WAITING" | "HISTORY";
type WaitingGroup = Exclude<LeaveApprovalGroup, "history">;

const VIEW_TRIGGER_CLASS = "rounded-full border border-border-strong bg-surface-raised px-4 text-content-body data-[state=active]:border-module-leave-solid data-[state=active]:bg-module-leave-solid data-[state=active]:text-content-on-brand data-[state=active]:shadow-none";

/** Holds the open decision, so that losing the approval surface destroys it. */
function ApprovalWorkspace({ model }: { model: UseManagerApprovalModelResult }): ReactElement {
    const [view, setView] = useState<ApprovalView>("WAITING");
    const waitingTabRef = useRef<HTMLButtonElement>(null);
    const { decision, rejectReason, setRejectReason, open, close, confirm } = useApprovalDecision(model);
    const waitingCount = (model.metadata?.pending.totalItems ?? 0)
        + (model.metadata?.cancellationPending.totalItems ?? 0)
        + (model.metadata?.notTakenPending.totalItems ?? 0);
    const sectionOf = (group: WaitingGroup): Omit<WaitingSectionProps, "title" | "errorTitle" | "onPageChange" | "children"> => ({
        metadata: model.metadata?.[group],
        isFailed: model.failedGroups[group],
        onRetry: model.retry,
    });

    return (
        <Tabs
            value={view}
            onValueChange={(value) => setView(value === "HISTORY" ? "HISTORY" : "WAITING")}
        >
            <TabsList aria-label="รายการอนุมัติการลา" className="flex-wrap justify-start gap-2 bg-transparent p-0">
                <TabsTrigger ref={waitingTabRef} value="WAITING" className={VIEW_TRIGGER_CLASS}>
                    รอพิจารณา{waitingCount > 0 ? ` ${waitingCount}` : ""}
                </TabsTrigger>
                <TabsTrigger value="HISTORY" className={VIEW_TRIGGER_CLASS}>ประวัติการพิจารณา</TabsTrigger>
            </TabsList>

            <TabsContent value="WAITING" className="mt-5 space-y-6">
                {waitingCount === 0 ? (
                    <EmptyState
                        title="พิจารณาครบแล้ว"
                        icon={<CheckCircle2 className="size-6 text-status-success-icon" aria-hidden="true" />}
                    />
                ) : null}
                <WaitingSection
                    {...sectionOf("pending")}
                    title="คำขอลา"
                    errorTitle="โหลดคำขอลาไม่สำเร็จ"
                    onPageChange={model.setPendingPage}
                >
                    <PendingApprovalList
                        pending={model.pending}
                        isProcessing={model.isProcessing}
                        onApprove={(leave) => open("APPROVE", leave)}
                        onOpenReject={(leave) => open("REJECT", leave)}
                        canApproveAssignedRequests={model.canApproveAssignedRequests}
                    />
                </WaitingSection>
                <WaitingSection
                    {...sectionOf("cancellationPending")}
                    title="ขอยกเลิกวันลาที่อนุมัติแล้ว"
                    errorTitle="โหลดรายการขอยกเลิกวันลาไม่สำเร็จ"
                    onPageChange={model.setCancellationPage}
                >
                    <CancellationPendingList
                        items={model.cancellationPending}
                        isProcessing={model.isProcessing}
                        onConfirm={(leave) => open("CONFIRM_CANCELLATION", leave)}
                        onReject={(leave) => open("REJECT_CANCELLATION", leave)}
                        canDecideAssignedCancellations={model.canDecideAssignedCancellations}
                    />
                </WaitingSection>
                <WaitingSection
                    {...sectionOf("notTakenPending")}
                    title="แจ้งว่าไม่ได้ใช้วันลา"
                    errorTitle="โหลดรายการแจ้งไม่ได้ใช้วันลาไม่สำเร็จ"
                    onPageChange={model.setNotTakenPage}
                >
                    <NotTakenPendingList
                        items={model.notTakenPending}
                        isProcessing={model.isProcessing}
                        onConfirm={(leave) => open("CONFIRM_NOT_TAKEN", leave)}
                        canConfirmAssignedNotTaken={model.canConfirmAssignedNotTaken}
                    />
                </WaitingSection>
            </TabsContent>

            {/* Stays mounted, so that open filters and rows survive a look at the waiting requests. */}
            <TabsContent value="HISTORY" forceMount hidden={view !== "HISTORY"} className="mt-5">
                <ApprovalPaginatedSection
                    metadata={model.metadata?.history}
                    isFailed={model.failedGroups.history}
                    onPageChange={model.setHistoryPage}
                    className="space-y-3"
                >
                    <h2 className="sr-only">ประวัติการพิจารณา</h2>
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
            </TabsContent>

            <RejectLeaveDialog
                open={decision?.action === "REJECT"}
                selectedLeave={decision?.leave ?? null}
                rejectReason={rejectReason}
                isProcessing={model.isProcessing}
                fallbackFocusRef={waitingTabRef}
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
                    fallbackFocusRef={waitingTabRef}
                    onClose={close}
                    onConfirm={() => void confirm()}
                />
            ) : null}
        </Tabs>
    );
}

interface WaitingSectionProps {
    title: string;
    errorTitle: string;
    metadata?: LeaveApprovalPaginationMetadata;
    isFailed: boolean;
    onRetry: () => void;
    onPageChange: (page: number) => void;
    children: ReactNode;
}

/** One group of waiting requests; a group without requests takes no space. */
function WaitingSection({
    title,
    errorTitle,
    metadata,
    isFailed,
    onRetry,
    onPageChange,
    children,
}: WaitingSectionProps): ReactElement | null {
    if (!metadata || metadata.totalItems === 0) return null;
    return (
        <ApprovalPaginatedSection
            metadata={metadata}
            isFailed={isFailed}
            onPageChange={onPageChange}
            className="space-y-3"
        >
            <h2 className="text-base/7 font-semibold text-content-heading">
                {title} <span className="font-normal text-content-secondary">{metadata.totalItems} รายการ</span>
            </h2>
            {isFailed ? (
                <ErrorState compact title={errorTitle} action={{ label: "ลองใหม่", onClick: onRetry }} />
            ) : children}
        </ApprovalPaginatedSection>
    );
}
