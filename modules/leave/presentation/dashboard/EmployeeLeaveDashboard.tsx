"use client";

import { Plus } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/state";
import { usePaginationScrollAnchor } from "@/hooks/usePaginationScrollAnchor";
import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { cn } from "@/lib/ui/utils";
import { ALL_LEAVE_STATUSES } from "../../domain/constants";
import { LeaveRequestForm } from "./LeaveRequestForm";
import { LEAVE_THEME_BUTTON_CLASS } from "./leaveTheme";
import {
    useEmployeeLeaveDashboardModel,
    type EmployeeLeaveDashboardModel,
} from "./hooks/useEmployeeLeaveDashboardModel";
import { LeaveSubmissionNotice } from "../LeaveSubmissionNotice";
import { getLeaveQuotaHeading } from "../quota-display";
import { LeaveQuotaCards } from "./components/LeaveQuotaCards";
import { EmployeeLeaveHistoryList } from "./components/EmployeeLeaveHistoryList";
import { LeaveHistoryFilters } from "./components/LeaveHistoryFilters";
import { CancelLeaveDialog } from "./components/CancelLeaveDialog";
import { NotTakenRequestDialog } from "./components/NotTakenRequestDialog";
import { LeaveListError } from "./components/LeaveListError";
import { EmployeeLeaveDashboardSkeleton } from "./LeaveSkeletons";
import type { LeavePresentationCapabilities } from "../../application/types";
import type { LeaveRequest } from "./hooks/useLeaveProfile";
import { getEmployeeLeaveActions } from "../../domain/action-availability";

interface EmployeeLeaveDashboardProps {
    leaveCapabilities?: LeavePresentationCapabilities;
    /** Only when the approvals tab is available. */
    onOpenApprovals?: () => void;
}

export function EmployeeLeaveDashboard({
    leaveCapabilities,
    onOpenApprovals,
}: EmployeeLeaveDashboardProps) {
    const submissionNoticeId = useId();
    const model = useEmployeeLeaveDashboardModel(leaveCapabilities);
    const { anchorRef, goToPage } = usePaginationScrollAnchor<HTMLElement>({
        currentPage: model.metadata?.currentPage ?? 1,
        totalPages: model.metadata?.totalPages ?? 1,
        onPageChange: model.setPage,
    });

    if (model.isLoading) {
        return <EmployeeLeaveDashboardSkeleton />;
    }

    if (!model.canReadOwnRequests) {
        return (
            <div
                className="border-y border-status-warning-border bg-status-warning-surface px-4 py-5 text-sm leading-6 text-status-warning-strong"
                role="status"
            >
                บัญชีนี้เปิดข้อมูลวันลาของตนเองไม่ได้
            </div>
        );
    }

    if (model.isFailed && !model.hasAnswer) {
        return (
            <ErrorState
                title="โหลดข้อมูลวันลาไม่สำเร็จ"
                action={{ label: "ลองใหม่", onClick: model.retry }}
            />
        );
    }

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="min-w-0 text-xl/7 font-semibold tracking-tight text-content-heading">
                    {getLeaveQuotaHeading(model.quotas)}
                </h2>
                {model.canCreateOwnRequests ? (
                    <EmployeeLeaveRequestCapabilitySession
                        quotas={model.quotas}
                        submissionState={model.submissionState}
                        submissionNoticeId={submissionNoticeId}
                        onRequestSuccess={model.onRequestSuccess}
                    />
                ) : null}
            </div>

            {model.canCreateOwnRequests ? (
                <LeaveSubmissionNotice
                    id={submissionNoticeId}
                    state={model.submissionState}
                    onOpenApprovals={onOpenApprovals}
                />
            ) : null}

            <LeaveQuotaCards
                sickQuota={model.sickQuota}
                personalQuota={model.personalQuota}
                vacationQuota={model.vacationQuota}
            />

            <section
                ref={anchorRef}
                aria-labelledby="employee-leave-history-heading"
                className={cn(DASHBOARD_SCROLL_ANCHOR_CLASS, "mt-2 space-y-3")}
            >
                <LeaveHistoryFilters
                    heading={(
                        <h2
                            id="employee-leave-history-heading"
                            className="text-xl/7 font-semibold tracking-tight text-content-heading"
                        >
                            ประวัติการลา
                        </h2>
                    )}
                    query={model.historyQuery}
                    queryPlaceholder="ค้นหาเหตุผลหรือรายละเอียด..."
                    queryLabel="ค้นหาประวัติการลา"
                    leaveType={model.historyLeaveType}
                    status={model.historyStatus}
                    year={model.historyYear}
                    yearOptions={model.metadata?.availableYears ?? []}
                    statusOptions={ALL_LEAVE_STATUSES}
                    hasActiveFilters={model.hasHistoryFilters}
                    onQueryChange={model.setHistoryQuery}
                    onLeaveTypeChange={model.setHistoryLeaveType}
                    onStatusChange={model.setHistoryStatus}
                    onYearChange={model.setHistoryYear}
                    onReset={model.resetHistoryFilters}
                />
                <LeaveHistoryActionCapabilitySurface model={model} onPageChange={goToPage} />
            </section>
        </div>
    );
}

/** Stays mounted in every submission state, so that an open form keeps what was typed. */
function EmployeeLeaveRequestCapabilitySession({
    quotas,
    submissionState,
    submissionNoticeId,
    onRequestSuccess,
}: {
    quotas: EmployeeLeaveDashboardModel["quotas"];
    submissionState: EmployeeLeaveDashboardModel["submissionState"];
    submissionNoticeId: string;
    onRequestSuccess: () => Promise<void>;
}) {
    const [isOpen, setIsOpen] = useState(false);

    const handleSuccess = async (): Promise<void> => {
        await onRequestSuccess();
        setIsOpen(false);
    };

    return (
        <>
            {submissionState === "APPROVER_ONLY" ? null : (
                <Button
                    className={LEAVE_THEME_BUTTON_CLASS}
                    disabled={submissionState === "NO_APPROVER"}
                    aria-describedby={submissionState === "NO_APPROVER" ? submissionNoticeId : undefined}
                    onClick={() => setIsOpen(true)}
                >
                    <Plus data-icon="inline-start" /> ยื่นคำขอลา
                </Button>
            )}
            <LeaveRequestForm
                open={isOpen}
                onSuccess={handleSuccess}
                onCancel={() => setIsOpen(false)}
                quotas={quotas}
                canCreateRequests
            />
        </>
    );
}

interface CancelSessionRenderProps {
    onCancelRequest: (request: LeaveRequest) => void;
    dialog: ReactNode;
}

interface NotTakenSessionRenderProps {
    onNotTakenRequest: (leaveId: string) => void;
    dialog: ReactNode;
}

function LeaveHistoryActionCapabilitySurface({
    model,
    onPageChange,
}: {
    model: EmployeeLeaveDashboardModel;
    onPageChange: (page: number) => void;
}) {
    const renderHistory = (
        onCancelRequest: (request: LeaveRequest) => void,
        onNotTakenRequest: (leaveId: string) => void,
        dialogs: ReactNode,
    ): ReactNode => (
        <>
            {model.isFailed ? (
                <LeaveListError
                    title="โหลดประวัติการลาไม่สำเร็จ"
                    metadata={model.metadata}
                    onRetry={model.retry}
                    onPageChange={onPageChange}
                />
            ) : (
                <EmployeeLeaveHistoryList
                    history={model.history}
                    metadata={model.metadata}
                    isFiltered={model.hasHistoryFilters}
                    isRefreshing={model.isRefreshing}
                    isSubmitting={model.isSubmitting}
                    onCancelRequest={onCancelRequest}
                    onNotTakenRequest={onNotTakenRequest}
                    onPageChange={onPageChange}
                    canAmendOwnRequests={model.canCreateOwnRequests}
                    onAmendSuccess={model.onRequestSuccess}
                    canCancelOwnRequests={model.canCancelOwnRequests}
                    canRequestOwnNotTaken={model.canRequestOwnNotTaken}
                />
            )}
            {dialogs}
        </>
    );

    return (
        <LeaveCancelCapabilitySession
            enabled={model.canCancelOwnRequests}
            isSubmitting={model.isSubmitting}
            onConfirm={model.confirmCancelLeave}
        >
            {({ onCancelRequest, dialog: cancelDialog }) => (
                <LeaveNotTakenCapabilitySession
                    enabled={model.canRequestOwnNotTaken}
                    history={model.history}
                    isSubmitting={model.isSubmitting}
                    onConfirm={model.confirmNotTakenRequest}
                >
                    {({ onNotTakenRequest, dialog: notTakenDialog }) =>
                        renderHistory(
                            onCancelRequest,
                            onNotTakenRequest,
                            <>
                                {cancelDialog}
                                {notTakenDialog}
                            </>,
                        )}
                </LeaveNotTakenCapabilitySession>
            )}
        </LeaveCancelCapabilitySession>
    );
}

function LeaveCancelCapabilitySession({
    enabled,
    isSubmitting,
    onConfirm,
    children,
}: {
    enabled: boolean;
    isSubmitting: boolean;
    onConfirm: (request: LeaveRequest, reason: string) => Promise<void>;
    children: (props: CancelSessionRenderProps) => ReactNode;
}) {
    const [session, setSession] = useState({
        enabled,
        cancelTarget: null as LeaveRequest | null,
        cancelReason: "",
    });
    if (session.enabled !== enabled) {
        setSession({
            enabled,
            cancelTarget: null,
            cancelReason: "",
        });
    }
    const cancelTarget = enabled && session.enabled ? session.cancelTarget : null;
    const cancelReason = enabled && session.enabled ? session.cancelReason : "";

    const openCancelDialog = (request: LeaveRequest): void => {
        if (!enabled) return;
        const availableActions = getEmployeeLeaveActions(request);
        if (
            (!availableActions.includes("CANCEL")
                && !availableActions.includes("REQUEST_CANCELLATION"))
        ) {
            return;
        }
        setSession((current) => ({
            ...current,
            cancelTarget: request,
            cancelReason: "",
        }));
    };

    const closeCancelDialog = (): void => {
        setSession((current) => ({
            ...current,
            cancelTarget: null,
            cancelReason: "",
        }));
    };

    const confirmCancelLeave = async (): Promise<void> => {
        if (!cancelTarget) {
            return;
        }
        await onConfirm(cancelTarget, cancelReason);
        closeCancelDialog();
    };

    return children({
        onCancelRequest: openCancelDialog,
        dialog: (
            <CancelLeaveDialog
                open={cancelTarget !== null}
                isSubmitting={isSubmitting}
                requiresApproval={cancelTarget?.status === "APPROVED"}
                reason={cancelReason}
                onReasonChange={(reason) => setSession((current) => ({
                    ...current,
                    cancelReason: reason,
                }))}
                onOpenChange={(open) => {
                    if (!open) closeCancelDialog();
                }}
                onConfirm={confirmCancelLeave}
            />
        ),
    });
}

function LeaveNotTakenCapabilitySession({
    enabled,
    history,
    isSubmitting,
    onConfirm,
    children,
}: {
    enabled: boolean;
    history: LeaveRequest[];
    isSubmitting: boolean;
    onConfirm: (leaveId: string, note: string) => Promise<void>;
    children: (props: NotTakenSessionRenderProps) => ReactNode;
}) {
    const [session, setSession] = useState({
        enabled,
        requestId: null as string | null,
        note: "",
    });
    if (session.enabled !== enabled) {
        setSession({
            enabled,
            requestId: null,
            note: "",
        });
    }
    const notTakenRequestId = enabled && session.enabled ? session.requestId : null;
    const notTakenNote = enabled && session.enabled ? session.note : "";

    const openNotTakenDialog = (leaveId: string): void => {
        if (!enabled) return;
        const request = history.find((item) => item.id === leaveId);
        if (!request || !getEmployeeLeaveActions(request).includes("REQUEST_NOT_TAKEN")) {
            return;
        }
        setSession((current) => ({
            ...current,
            requestId: leaveId,
            note: "",
        }));
    };

    const closeNotTakenDialog = (): void => {
        setSession((current) => ({
            ...current,
            requestId: null,
            note: "",
        }));
    };

    const confirmNotTakenRequest = async (): Promise<void> => {
        if (!notTakenRequestId) {
            return;
        }
        await onConfirm(notTakenRequestId, notTakenNote);
        closeNotTakenDialog();
    };

    return children({
        onNotTakenRequest: openNotTakenDialog,
        dialog: (
            <NotTakenRequestDialog
                open={notTakenRequestId !== null}
                note={notTakenNote}
                isSubmitting={isSubmitting}
                onNoteChange={(note) => setSession((current) => ({
                    ...current,
                    note,
                }))}
                onOpenChange={(open) => {
                    if (!open) closeNotTakenDialog();
                }}
                onConfirm={confirmNotTakenRequest}
            />
        ),
    });
}
