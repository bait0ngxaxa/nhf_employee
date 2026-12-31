"use client";

import { PendingSpecialReasonEditor } from "../PendingSpecialReasonEditor";
import { AlertTriangle, RotateCcw, X } from "lucide-react";
import type { ReactElement } from "react";

import { RequestStatusBadge } from "@/components/dashboard/shared/RequestStatusBadge";
import { getLeaveRequestStatusMeta } from "../status-meta";
import { Button } from "@/components/ui/button";
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetScrollArea,
    SheetTitle,
} from "@/components/ui/sheet";
import { getEmployeeDisplayName } from "@/modules/employee/client";
import { formatThaiDateTimeWithTimeWord } from "@/lib/helpers/date-helpers";
import { VACATION_APPROVAL_NOTICE, needsVacationApprovalNotice } from "../../domain/vacation-approval-notice";
import type { ApproverLeaveAction, EmployeeLeaveAction, LiffLeaveRequestDetail as LiffLeaveRequestDetailData } from "../types";

import { LeaveStoredDurationExplanation } from "../LeaveStoredDurationExplanation";
import { isApproverAction, isEmployeeAction } from "../approval-request";
import { LiffApproverActions } from "./LiffLeaveApprovals";
import { LiffLeaveAttachments } from "./LiffLeaveAttachments";
import {
    formatLeaveDateRange,
    formatLeaveDays,
    getLeavePeriodLabel,
    getLeaveTypeLabel,
} from "./leave-format";

export type LiffLeaveAvailableAction = EmployeeLeaveAction | ApproverLeaveAction;

interface LiffLeaveRequestDetailProps {
    detail: LiffLeaveRequestDetailData | null;
    actionIntent?: string | null;
    canAmendOwnRequests?: boolean;
    onAmendSuccess?: () => void | Promise<void>;
    onOpenChange: (open: boolean) => void;
    onAction: (action: LiffLeaveAvailableAction, detail: LiffLeaveRequestDetailData) => void;
    canUseAction?: (action: LiffLeaveAvailableAction) => boolean;
}

export function LiffLeaveRequestDetail({
    detail,
    actionIntent,
    canAmendOwnRequests = false,
    onAmendSuccess,
    onOpenChange,
    onAction,
    canUseAction = () => true,
}: LiffLeaveRequestDetailProps): ReactElement {
    const availableActions = detail?.availableActions.filter(canUseAction) ?? [];
    const approverActions = availableActions.filter(isApproverAction);
    const employeeActions = availableActions.filter(isEmployeeAction);
    const hasAuthorizedApproveIntent = Boolean(
        actionIntent === "approve"
        && detail?.viewerRole === "APPROVER"
        && availableActions.includes("APPROVE"),
    );

    const showVacationNotice = detail?.viewerRole === "APPROVER"
        && detail.status === "PENDING"
        && needsVacationApprovalNotice(detail.leaveType);

    return (
        <Sheet open={detail !== null} onOpenChange={onOpenChange}>
            <SheetContent
                side="bottom"
                scrollMode="area"
                closeButtonLabel="ปิดรายละเอียดคำขอลา"
                className="max-h-[92vh] supports-[height:100dvh]:max-h-[92dvh] gap-0 rounded-t-xl border-0 p-0 sm:left-1/2 sm:max-w-lg sm:-translate-x-1/2"
            >
                {detail ? (
                    <>
                        <SheetHeader className="shrink-0 border-b border-border-subtle bg-surface px-5 pb-4 pt-5 pr-16 text-left">
                            <div className="flex flex-wrap items-center gap-2">
                                <SheetTitle className="text-xl font-bold tracking-tight text-content-heading">
                                    {getLeaveTypeLabel(detail.leaveType)}
                                </SheetTitle>
                                <RequestStatusBadge meta={getLeaveRequestStatusMeta(detail.status)} />
                            </div>
                            <SheetDescription className="leading-6 text-content-secondary">
                                {formatLeaveDateRange(detail.startDate, detail.endDate)} · {getLeavePeriodLabel(detail.period)} · {formatLeaveDays(detail.durationDays)} วัน
                            </SheetDescription>
                        </SheetHeader>
                        <SheetScrollArea className="space-y-5 bg-surface-subtle px-4 py-5 pb-5">
                            <LeaveStoredDurationExplanation {...detail} />
                            {hasAuthorizedApproveIntent ? (
                                <div
                                    role="status"
                                    className="flex items-start gap-2 border-y border-status-warning-border bg-status-warning-surface px-3 py-3 text-sm leading-6 text-status-warning-strong"
                                >
                                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                                    เปิดจากลิงก์เพื่อพิจารณา กรุณาตรวจรายละเอียดและกดยืนยันด้วยตนเอง
                                </div>
                            ) : null}
                            {showVacationNotice ? (
                                <div className="flex items-start gap-2 border-y border-status-warning-border bg-status-warning-surface px-3 py-3 text-sm leading-6 text-status-warning-strong">
                                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                                    {VACATION_APPROVAL_NOTICE}
                                </div>
                            ) : null}
                            <section className="space-y-0">
                                {detail.employee ? (
                                    <>
                                        <DetailRow label="พนักงาน" value={getEmployeeDisplayName(detail.employee)} />
                                        <DetailRow
                                            label="ตำแหน่งและแผนก"
                                            value={`${detail.employee.position} · ${detail.employee.dept?.name ?? "ไม่ระบุแผนก"}`}
                                        />
                                    </>
                                ) : null}
                                <DetailRow label="เหตุผล" value={detail.reason} />
                                {detail.emergencyReason ? (
                                    <DetailRow label="เหตุผลในการลาย้อนหลัง" value={detail.emergencyReason} tone="warning" />
                                ) : null}
                                {detail.specialReason ? (
                                    <DetailRow label="เหตุผลพิเศษ" value={detail.specialReason} tone="warning" />
                                ) : null}
                                {detail.overQuotaDays > 0 ? (
                                    <DetailRow label="เกินสิทธิ์" value={`${formatLeaveDays(detail.overQuotaDays)} วัน`} tone="warning" />
                                ) : null}
                                {detail.rejectReason ? (
                                    <DetailRow label="เหตุผลที่ไม่อนุมัติ" value={detail.rejectReason} tone="danger" />
                                ) : null}
                                {detail.notTakenReason ? (
                                    <DetailRow label="แจ้งไม่ได้ใช้วันลา" value={detail.notTakenReason} />
                                ) : null}
                                {detail.cancellationReason ? (
                                    <DetailRow label="เหตุผลขอยกเลิก" value={detail.cancellationReason} />
                                ) : null}
                                <DetailRow
                                    label="ส่งคำขอเมื่อ"
                                    value={formatThaiDateTimeWithTimeWord(detail.createdAt)}
                                />
                                <LiffLeaveAttachments attachments={detail.attachments} />
                                {detail.viewerRole === "REQUESTER" && detail.status === "PENDING" && canAmendOwnRequests && onAmendSuccess ? <PendingSpecialReasonEditor
                                    key={detail.id} leaveId={detail.id} specialReason={detail.specialReason} channel="liff" onSuccess={onAmendSuccess}
                                /> : null}
                            </section>
                        </SheetScrollArea>
                        {availableActions.length > 0 ? (
                            <div className="shrink-0 border-t border-border-subtle bg-surface px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3">
                                <section className="space-y-2" aria-label="การดำเนินการคำขอลา">
                                    {approverActions.length > 0 ? (
                                        <LiffApproverActions
                                            actions={approverActions}
                                            onAction={(action) => onAction(action, detail)}
                                        />
                                    ) : null}
                                    {employeeActions.map((action) => (
                                        <ActionButton
                                            key={action}
                                            action={action}
                                            onClick={() => onAction(action, detail)}
                                        />
                                    ))}
                                </section>
                            </div>
                        ) : null}
                    </>
                ) : null}
            </SheetContent>
        </Sheet>
    );
}

function DetailRow({
    label,
    value,
    tone = "default",
}: {
    label: string;
    value: string;
    tone?: "default" | "warning" | "danger";
}): ReactElement {
    const className = tone === "default"
        ? "border-b border-border-subtle py-3 last:border-b-0"
        : tone === "danger"
            ? "my-2 border-y border-status-danger-border bg-status-danger-surface px-3 py-2"
            : "my-2 border-y border-status-warning-border bg-status-warning-surface px-3 py-2";
    return (
        <div className={className}>
            <p className="text-xs font-semibold leading-5 text-content-muted">{label}</p>
            <p className={`mt-0.5 break-words text-sm leading-6 ${tone === "danger" ? "text-status-danger-strong" : "text-content-body"}`}>
                {value}
            </p>
        </div>
    );
}

function ActionButton({
    action,
    onClick,
}: {
    action: EmployeeLeaveAction;
    onClick: () => void;
}): ReactElement {
    const config: Record<EmployeeLeaveAction, { label: string; icon: typeof X; destructive?: boolean }> = {
        CANCEL: { label: "ยกเลิกคำขอลา", icon: X, destructive: true },
        REQUEST_CANCELLATION: { label: "ขอยกเลิกวันลา", icon: X, destructive: true },
        REQUEST_NOT_TAKEN: { label: "แจ้งไม่ได้ใช้วันลา", icon: RotateCcw },
    };
    const item = config[action];
    const Icon = item.icon;
    return (
        <Button
            type="button"
            variant="outline"
            className={`min-h-12 w-full justify-start ${item.destructive ? "border-status-danger-border text-status-danger-strong" : ""}`}
            onClick={onClick}
        >
            <Icon className="size-4" aria-hidden="true" />
            {item.label}
        </Button>
    );
}
