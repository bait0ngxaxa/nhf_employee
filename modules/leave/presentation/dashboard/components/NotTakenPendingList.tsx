import type { ReactElement } from "react";

import { Card } from "@/components/ui/card";
import type { PendingLeave } from "../hooks/useLeaveApprovals";
import { ApprovalRequestCard, ApprovalRequestCards } from "./ApprovalRequestCard";

interface NotTakenPendingListProps {
    items: PendingLeave[];
    isProcessing: boolean;
    onConfirm: (leave: PendingLeave) => void;
    canConfirmAssignedNotTaken: boolean;
}

export function NotTakenPendingList({
    items,
    isProcessing,
    onConfirm,
    canConfirmAssignedNotTaken,
}: NotTakenPendingListProps): ReactElement {
    if (items.length === 0) {
        return (
            <Card className="border-dashed border-border-strong p-6 text-center shadow-none">
                <p className="text-base/6 font-semibold text-content-primary">
                    ไม่มีรายการรอยืนยันไม่ได้ใช้วันลา
                </p>
                <p className="mt-1 text-sm/6 text-content-muted">
                    เมื่อพนักงานแจ้งไม่ได้ใช้วันลา รายการจะปรากฏที่นี่
                </p>
            </Card>
        );
    }

    return (
        <ApprovalRequestCards>
            {items.map((leave) => (
                <ApprovalRequestCard
                    key={leave.id}
                    kind="NOT_TAKEN"
                    leave={leave}
                    actions={canConfirmAssignedNotTaken ? [
                        { action: "CONFIRM_NOT_TAKEN", disabled: isProcessing, onClick: () => onConfirm(leave) },
                    ] : []}
                />
            ))}
        </ApprovalRequestCards>
    );
}
