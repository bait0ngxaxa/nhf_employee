import type { ReactElement } from "react";

import { Card } from "@/components/ui/card";
import type { LeaveApprovalHistoryItem } from "../../types";
import { formatThaiDateTimeWithTimeWord } from "@/lib/helpers/date-helpers";
import { getEmployeeDisplayName } from "@/modules/employee/client";
import { LeaveAttachmentViewerButton } from "./LeaveAttachmentViewerButton";
import { cn } from "@/lib/ui/utils";
import { LeaveHistoryRowsSkeleton } from "../LeaveSkeletons";
import { LeaveStoredDurationExplanation } from "../../LeaveStoredDurationExplanation";
import { formatLeaveRowDates, formatLeaveTitle } from "../../leave-request-row";
import { LeaveFact, LeaveHistoryRow, LeaveNote } from "./LeaveHistoryRow";

interface ApprovalHistoryListProps {
    history: LeaveApprovalHistoryItem[];
    isFiltered?: boolean;
    /** The previous result is still shown while the next one loads. */
    isRefreshing?: boolean;
}

export function ApprovalHistoryList({
    history,
    isFiltered = false,
    isRefreshing = false,
}: ApprovalHistoryListProps): ReactElement {
    if (history.length === 0) {
        // The previous result was empty; the next one is not known to be.
        if (isRefreshing) {
            return (
                <div role="status" aria-busy="true" aria-label="กำลังโหลดประวัติการพิจารณา">
                    <LeaveHistoryRowsSkeleton />
                </div>
            );
        }
        return (
            <Card className="border-dashed border-border-strong p-8 text-center shadow-none">
                {isFiltered ? (
                    <>
                        <p className="text-sm font-medium text-content-strong">
                            ไม่พบประวัติการพิจารณาตามตัวกรองที่เลือก
                        </p>
                        <p className="mt-1 text-sm text-content-muted">
                            ลองปรับหรือล้างตัวกรองเพื่อดูรายการอื่น
                        </p>
                    </>
                ) : (
                    <>
                        <p className="text-sm font-medium text-content-strong">
                            ยังไม่มีข้อมูลการพิจารณาในระบบ
                        </p>
                        <p className="mt-1 text-sm text-content-muted">
                            รายการที่อนุมัติหรือไม่อนุมัติแล้วจะแสดงที่นี่
                        </p>
                    </>
                )}
            </Card>
        );
    }

    return (
        <div className="@container">
            <ul
                aria-busy={isRefreshing}
                className={cn(
                    "divide-y divide-border-subtle overflow-hidden rounded-xl border border-border-subtle bg-surface-raised transition-opacity",
                    isRefreshing && "opacity-60",
                )}
            >
                {history.map((leave) => (
                    <ApprovalHistoryItem key={leave.id} leave={leave} />
                ))}
            </ul>
        </div>
    );
}

function ApprovalHistoryItem({ leave }: { leave: LeaveApprovalHistoryItem }): ReactElement {
    return (
        <LeaveHistoryRow
            status={leave.status}
            statusClassName="@2xl:w-40 @2xl:justify-end"
            summary={(
                <span className="grid min-w-0 @2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] @2xl:gap-x-4">
                    <span className="font-semibold text-content-heading [overflow-wrap:anywhere]">
                        {getEmployeeDisplayName(leave.employee)}
                    </span>{" "}
                    <span className="font-normal text-content-body">{formatLeaveTitle(leave)}</span>{" "}
                    <span className="font-normal tabular-nums text-content-secondary">{formatLeaveRowDates(leave)}</span>
                </span>
            )}
        >
            <dl className="grid gap-4 @2xl:grid-cols-2">
                <LeaveFact label="เหตุผล" value={leave.reason} />
                <LeaveFact label="ส่งคำขอเมื่อ" value={formatThaiDateTimeWithTimeWord(leave.createdAt)} />
            </dl>
            <LeaveStoredDurationExplanation {...leave} />
            <div className="space-y-2 empty:hidden">
                {leave.status === "REJECTED" && leave.rejectReason ? (
                    <LeaveNote tone="danger" label="เหตุผลที่ไม่อนุมัติ" text={leave.rejectReason} />
                ) : null}
                {leave.emergencyReason ? (
                    <LeaveNote label="เหตุผลในการลาย้อนหลัง" text={leave.emergencyReason} />
                ) : null}
                {leave.specialReason ? <LeaveNote label="เหตุผลพิเศษ" text={leave.specialReason} /> : null}
                {leave.cancellationReason ? (
                    <LeaveNote label="เหตุผลที่ขอยกเลิก" text={leave.cancellationReason} />
                ) : null}
                {leave.notTakenReason ? (
                    <LeaveNote label="เหตุผลที่ไม่ได้ใช้วันลา" text={leave.notTakenReason} />
                ) : null}
            </div>
            <LeaveAttachmentViewerButton attachments={leave.attachments} className="sm:h-11 sm:min-h-11" />
        </LeaveHistoryRow>
    );
}
