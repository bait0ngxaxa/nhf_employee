import { PendingSpecialReasonEditor } from "../../PendingSpecialReasonEditor";
import { useId, useState, type ReactElement } from "react";
import { ChevronDown, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Pagination } from "@/components/Pagination";
import type { LeaveRequest } from "../hooks/useLeaveProfile";
import { formatThaiDateTimeWithTimeWord } from "@/lib/helpers/date-helpers";
import { getEmployeeLeaveActions } from "../../../domain/action-availability";
import { LeaveAttachmentViewerButton } from "./LeaveAttachmentViewerButton";
import { LeaveHistoryRowsSkeleton } from "../LeaveSkeletons";
import { LeaveStatusBadge } from "./LeaveStatusBadge";
import { cn } from "@/lib/ui/utils";
import { LeaveStoredDurationExplanation } from "../../LeaveStoredDurationExplanation";
import { describeLeaveRequestRow } from "../../leave-request-row";

interface LeaveHistoryMetadata {
    currentPage: number;
    totalPages: number;
    totalItems: number;
    itemsPerPage: number;
}

interface EmployeeLeaveHistoryListProps {
    history: LeaveRequest[];
    metadata?: LeaveHistoryMetadata;
    isFiltered?: boolean;
    /** The rows of the previous page or filter are still shown while the next ones load. */
    isRefreshing?: boolean;
    isSubmitting: boolean;
    onCancelRequest: (request: LeaveRequest) => void;
    onNotTakenRequest: (leaveId: string) => void;
    onPageChange: (page: number) => void;
    canAmendOwnRequests?: boolean;
    onAmendSuccess?: () => void | Promise<void>;
    canCancelOwnRequests: boolean;
    canRequestOwnNotTaken: boolean;
}

export function EmployeeLeaveHistoryList({
    history,
    metadata,
    isFiltered = false,
    isRefreshing = false,
    isSubmitting,
    onCancelRequest,
    onNotTakenRequest,
    onPageChange,
    canAmendOwnRequests,
    onAmendSuccess,
    canCancelOwnRequests,
    canRequestOwnNotTaken,
}: EmployeeLeaveHistoryListProps): ReactElement {
    if (history.length === 0) {
        // The previous result was empty; the next one is not known to be.
        if (isRefreshing) {
            return (
                <div role="status" aria-busy="true" aria-label="กำลังโหลดประวัติการลา">
                    <LeaveHistoryRowsSkeleton />
                </div>
            );
        }
        return <EmptyLeaveHistory isFiltered={isFiltered} />;
    }

    return (
        <div className="@container space-y-3">
            <ul
                aria-busy={isRefreshing}
                className={cn(
                    "divide-y divide-border-subtle overflow-hidden rounded-xl border border-border-subtle bg-surface-raised transition-opacity",
                    isRefreshing && "opacity-60",
                )}
            >
                {history.map((request) => (
                    <LeaveHistoryItem
                        key={request.id}
                        request={request}
                        isSubmitting={isSubmitting}
                        onCancelRequest={onCancelRequest}
                        onNotTakenRequest={onNotTakenRequest}
                        canAmendOwnRequests={canAmendOwnRequests}
                        onAmendSuccess={onAmendSuccess}
                        canCancelOwnRequests={canCancelOwnRequests}
                        canRequestOwnNotTaken={canRequestOwnNotTaken}
                    />
                ))}
            </ul>

            {metadata && metadata.totalPages > 1 ? (
                <div className="pt-4">
                    <Pagination
                        currentPage={metadata.currentPage}
                        totalPages={metadata.totalPages}
                        itemsPerPage={metadata.itemsPerPage}
                        onPageChange={onPageChange}
                        onPreviousPage={() => onPageChange(metadata.currentPage - 1)}
                        onNextPage={() => onPageChange(metadata.currentPage + 1)}
                    />
                </div>
            ) : null}
        </div>
    );
}

interface LeaveHistoryItemProps {
    request: LeaveRequest;
    isSubmitting: boolean;
    onCancelRequest: (request: LeaveRequest) => void;
    onNotTakenRequest: (leaveId: string) => void;
    canAmendOwnRequests?: boolean;
    onAmendSuccess?: () => void | Promise<void>;
    canCancelOwnRequests: boolean;
    canRequestOwnNotTaken: boolean;
}

function LeaveHistoryItem(props: LeaveHistoryItemProps): ReactElement {
    const { request } = props;
    const [isOpen, setIsOpen] = useState(false);
    const [hasBeenOpened, setHasBeenOpened] = useState(false);
    const detailsId = useId();
    const row = describeLeaveRequestRow(request);

    const toggle = (): void => {
        setIsOpen((current) => !current);
        setHasBeenOpened(true);
    };

    return (
        <li>
            <h3>
                <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={detailsId}
                    onClick={toggle}
                    className="grid min-h-18 w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 px-5 py-3 text-left @max-[18rem]:grid-cols-[minmax(0,1fr)_auto] @max-[18rem]:px-4 text-sm/6 outline-none transition-colors hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset @2xl:gap-x-4"
                >
                    <span className="grid min-w-0 @2xl:grid-cols-[11rem_minmax(0,1fr)] @2xl:gap-x-4">
                        <span className="font-normal tabular-nums text-content-body">{row.dates}</span>{" "}
                        <span className="min-w-0">
                            <span className="block font-semibold text-content-heading">{row.title}</span>{" "}
                            {row.note ? (
                                <span
                                    className={cn(
                                        "line-clamp-2 font-normal [overflow-wrap:anywhere]",
                                        row.note.tone === "danger"
                                            ? "text-status-danger-strong"
                                            : "text-content-secondary",
                                    )}
                                >
                                    {row.note.text}
                                </span>
                            ) : null}
                        </span>
                    </span>{" "}
                    {/* On the narrowest phones a long status goes below, so the dates keep one line. */}
                    <span className="flex @max-[18rem]:col-start-1 @max-[18rem]:row-start-2 @max-[18rem]:mt-1">
                        <LeaveStatusBadge status={request.status} />
                    </span>
                    <ChevronDown
                        className={cn(
                            "size-4 text-content-muted transition-transform motion-reduce:transition-none @max-[18rem]:col-start-2 @max-[18rem]:row-start-1",
                            isOpen && "rotate-180",
                        )}
                        aria-hidden="true"
                    />
                </button>
            </h3>
            {/* Stays mounted once opened, so that a reason being typed survives closing the row. */}
            <div id={detailsId} hidden={!isOpen} className="space-y-4 px-5 pb-5 pt-1">
                {hasBeenOpened ? <LeaveHistoryDetails {...props} /> : null}
            </div>
        </li>
    );
}

const ACTION_BUTTON_CLASS = "sm:h-11 sm:min-h-11";

function LeaveHistoryDetails({
    request,
    isSubmitting,
    onCancelRequest,
    onNotTakenRequest,
    canAmendOwnRequests,
    onAmendSuccess,
    canCancelOwnRequests,
    canRequestOwnNotTaken,
}: LeaveHistoryItemProps): ReactElement {
    const availableActions = getEmployeeLeaveActions(request);
    const canCancel = availableActions.includes("CANCEL")
        || availableActions.includes("REQUEST_CANCELLATION");
    const canShowCancel = canCancelOwnRequests && canCancel;
    const canShowNotTaken = canRequestOwnNotTaken && availableActions.includes("REQUEST_NOT_TAKEN");
    const canAmend = request.status === "PENDING" && canAmendOwnRequests === true;

    return (
        <>
            <dl className="grid gap-4 @2xl:grid-cols-3">
                <LeaveFact label="เหตุผล" value={request.reason} />
                {request.approver ? (
                    <LeaveFact
                        label="ผู้อนุมัติ"
                        value={`${request.approver.firstName} ${request.approver.lastName}`}
                    />
                ) : null}
                <LeaveFact label="ส่งคำขอเมื่อ" value={formatThaiDateTimeWithTimeWord(request.createdAt)} />
            </dl>
            <LeaveStoredDurationExplanation {...request} />
            <LeaveHistoryNotes request={request} />
            {request.attachments.length > 0 || canAmend || canShowCancel || canShowNotTaken ? (
                <div className="flex flex-wrap items-start gap-2">
                    <LeaveAttachmentViewerButton
                        attachments={request.attachments}
                        className={ACTION_BUTTON_CLASS}
                    />
                    {canAmend && onAmendSuccess ? (
                        <PendingSpecialReasonEditor
                            leaveId={request.id}
                            specialReason={request.specialReason}
                            channel="dashboard"
                            onSuccess={onAmendSuccess}
                        />
                    ) : null}
                    {canShowCancel ? (
                        <Button
                            variant="outline"
                            className="border-status-danger-border text-status-danger-strong hover:bg-status-danger-surface hover:text-status-danger-heading"
                            disabled={isSubmitting}
                            onClick={() => onCancelRequest(request)}
                        >
                            <X aria-hidden="true" />
                            {request.status === "PENDING" ? "ยกเลิกคำขอ" : "ขอยกเลิก"}
                        </Button>
                    ) : null}
                    {canShowNotTaken ? (
                        <Button
                            variant="outline"
                            className="border-status-info-border text-status-info-foreground hover:bg-status-info-surface hover:text-status-info-strong"
                            disabled={isSubmitting}
                            onClick={() => onNotTakenRequest(request.id)}
                        >
                            <RotateCcw aria-hidden="true" />
                            แจ้งไม่ได้ใช้วันลา
                        </Button>
                    ) : null}
                </div>
            ) : null}
        </>
    );
}

function LeaveFact({ label, value }: { label: string; value: string }): ReactElement {
    return (
        <div className="min-w-0">
            <dt className="text-sm/6 text-content-muted">{label}</dt>
            <dd className="text-sm/6 text-content-heading [overflow-wrap:anywhere]">{value}</dd>
        </div>
    );
}

function LeaveHistoryNotes({ request }: { request: LeaveRequest }): ReactElement {
    return (
        <div className="space-y-2 empty:hidden">
            {request.status === "REJECTED" && request.rejectReason ? (
                <LeaveNote tone="danger" label="เหตุผลที่ไม่อนุมัติ" text={request.rejectReason} />
            ) : null}
            {request.emergencyReason ? (
                <LeaveNote tone="info" label="เหตุผลในการลาย้อนหลัง" text={request.emergencyReason} />
            ) : null}
            {request.specialReason ? (
                <LeaveNote tone="warning" label="เหตุผลพิเศษ" text={request.specialReason} />
            ) : null}
            {request.notTakenRequestedAt && request.status === "APPROVED" ? (
                <LeaveNote tone="info" label="รอหัวหน้ายืนยันไม่ได้ใช้วันลา" text={request.notTakenReason ?? "-"} />
            ) : null}
            {request.cancellationRequestedAt && request.status === "APPROVED" ? (
                <LeaveNote
                    label="คำขอยกเลิกได้รับการพิจารณาแล้ว"
                    text="คำขอยกเลิกครั้งก่อนไม่ได้รับการอนุมัติ และไม่สามารถส่งคำขอยกเลิกซ้ำได้"
                />
            ) : null}
            {request.cancellationRequestedAt && request.status === "CANCELLATION_REQUESTED" ? (
                <LeaveNote
                    tone="warning"
                    label="รอผู้อนุมัติยืนยันยกเลิกวันลา"
                    text={request.cancellationReason ?? "รอการยืนยัน"}
                />
            ) : null}
            {request.status === "NOT_TAKEN" && request.notTakenReason ? (
                <LeaveNote tone="info" label="ไม่ได้ใช้วันลา" text={request.notTakenReason} />
            ) : null}
        </div>
    );
}

function LeaveNote({
    label,
    text,
    tone = "neutral",
}: {
    label: string;
    text: string;
    tone?: "neutral" | "danger" | "info" | "warning";
}) {
    const toneClassName = {
        neutral: "border-border-subtle bg-surface-subtle text-content-body",
        danger: "border-status-danger-border bg-status-danger-surface text-status-danger-heading",
        info: "border-brand-border-default bg-brand-surface text-brand-heading",
        warning: "border-status-warning-border bg-status-warning-surface text-status-warning-strong",
    }[tone];

    return (
        <p className={`rounded-lg border px-3 py-2 text-sm/6 ${toneClassName}`}>
            <span className="font-medium">{label}: </span>
            <span className="[overflow-wrap:anywhere]">{text}</span>
        </p>
    );
}

function EmptyLeaveHistory({ isFiltered }: { isFiltered: boolean }) {
    if (isFiltered) {
        return (
            <Card className="border-dashed border-border-strong p-8 text-center shadow-none">
                <p className="text-base/6 font-semibold text-content-primary">
                    ไม่พบประวัติการลาตามตัวกรองที่เลือก
                </p>
                <p className="mt-1 text-sm/6 text-content-muted">
                    ลองปรับหรือล้างตัวกรองเพื่อดูรายการอื่น
                </p>
            </Card>
        );
    }

    return (
        <Card className="border-dashed border-border-strong p-8 text-center shadow-none">
            <p className="text-base/6 font-semibold text-content-primary">ยังไม่มีประวัติการยื่นคำขอลา</p>
            <p className="mt-1 text-sm/6 text-content-muted">
                เมื่อส่งคำขอแล้ว รายการและสถานะจะแสดงที่นี่
            </p>
        </Card>
    );
}
