import type { ReactElement } from "react";

import { Card } from "@/components/ui/card";
import { isBeforeLeaveStart } from "../../../domain/utils";
import type { PendingLeave } from "../hooks/useLeaveApprovals";
import { ApprovalRequestCard, ApprovalRequestCards } from "./ApprovalRequestCard";

interface CancellationPendingListProps {
    items: PendingLeave[];
    isProcessing: boolean;
    onConfirm: (leave: PendingLeave) => void;
    onReject: (leave: PendingLeave) => void;
    canDecideAssignedCancellations: boolean;
}

export function CancellationPendingList({
    items,
    isProcessing,
    onConfirm,
    onReject,
    canDecideAssignedCancellations,
}: CancellationPendingListProps): ReactElement {
    if (items.length === 0) {
        return (
            <Card className="border-dashed border-border-strong p-6 text-center shadow-none">
                <p className="text-base/6 font-semibold text-content-primary">
                    ไม่มีรายการรอยืนยันยกเลิกวันลา
                </p>
                <p className="mt-1 text-sm/6 text-content-muted">
                    เมื่อพนักงานขอยกเลิกวันลาที่อนุมัติแล้ว รายการจะปรากฏที่นี่
                </p>
            </Card>
        );
    }

    return (
        <ApprovalRequestCards>
            {items.map((leave) => (
                <ApprovalRequestCard
                    key={leave.id}
                    kind="CANCELLATION"
                    leave={leave}
                    actions={canDecideAssignedCancellations ? [
                        { action: "REJECT_CANCELLATION", disabled: isProcessing, onClick: () => onReject(leave) },
                        {
                            action: "CONFIRM_CANCELLATION",
                            disabled: isProcessing || !isBeforeLeaveStart(leave.startDate),
                            onClick: () => onConfirm(leave),
                        },
                    ] : []}
                />
            ))}
        </ApprovalRequestCards>
    );
}
