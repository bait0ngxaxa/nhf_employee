import type { ReactElement } from "react";

import type { PendingLeave } from "../hooks/useLeaveApprovals";
import { ApprovalRequestCard, ApprovalRequestCards } from "./ApprovalRequestCard";

interface PendingApprovalListProps {
    pending: PendingLeave[];
    isProcessing: boolean;
    onApprove: (leave: PendingLeave) => void;
    onOpenReject: (leave: PendingLeave) => void;
    canApproveAssignedRequests: boolean;
}

export function PendingApprovalList({
    pending,
    isProcessing,
    onApprove,
    onOpenReject,
    canApproveAssignedRequests,
}: PendingApprovalListProps): ReactElement {
    return (
        <ApprovalRequestCards>
            {pending.map((leave) => (
                <ApprovalRequestCard
                    key={leave.id}
                    kind="LEAVE"
                    leave={leave}
                    actions={canApproveAssignedRequests ? [
                        { action: "REJECT", disabled: isProcessing, onClick: () => onOpenReject(leave) },
                        { action: "APPROVE", disabled: isProcessing, onClick: () => onApprove(leave) },
                    ] : []}
                />
            ))}
        </ApprovalRequestCards>
    );
}
