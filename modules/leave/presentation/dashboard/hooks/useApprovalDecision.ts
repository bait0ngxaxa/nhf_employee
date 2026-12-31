import { useRef, useState } from "react";

import type { ApproverLeaveAction } from "../../types";
import type { PendingLeave } from "./useLeaveApprovals";
import type { UseManagerApprovalModelResult } from "./useManagerApprovalModel";

interface ApprovalDecision {
    action: ApproverLeaveAction;
    /** Kept as it was shown: a refreshed list must not change what is decided. */
    leave: PendingLeave;
}

interface UseApprovalDecisionResult {
    decision: ApprovalDecision | null;
    rejectReason: string;
    setRejectReason: (reason: string) => void;
    open: (action: ApproverLeaveAction, leave: PendingLeave) => void;
    close: () => void;
    confirm: () => Promise<void>;
}

function isAllowed(action: ApproverLeaveAction, model: UseManagerApprovalModelResult): boolean {
    if (action === "APPROVE" || action === "REJECT") return model.canApproveAssignedRequests;
    if (action === "CONFIRM_NOT_TAKEN") return model.canConfirmAssignedNotTaken;
    return model.canDecideAssignedCancellations;
}

/** Every decision of the approver waits here until its dialog confirms it. */
export function useApprovalDecision(model: UseManagerApprovalModelResult): UseApprovalDecisionResult {
    const [decision, setDecision] = useState<ApprovalDecision | null>(null);
    const [rejectReason, setRejectReason] = useState("");
    const isSubmittingRef = useRef(false);

    const close = (): void => {
        setDecision(null);
        setRejectReason("");
    };

    // Losing a capability ends its own dialog; it must not come back with the capability.
    const isRevoked = decision !== null && !isAllowed(decision.action, model);
    if (isRevoked) close();

    const submit = ({ action, leave }: ApprovalDecision): Promise<boolean> => {
        switch (action) {
            case "APPROVE":
                return model.approveLeave(leave);
            case "REJECT":
                return model.rejectLeave(leave, rejectReason);
            case "CONFIRM_CANCELLATION":
                return model.confirmCancellation(leave.id);
            case "REJECT_CANCELLATION":
                return model.rejectCancellation(leave.id);
            case "CONFIRM_NOT_TAKEN":
                return model.confirmNotTaken(leave.id);
        }
    };

    const confirm = async (): Promise<void> => {
        if (!decision || isSubmittingRef.current) return;
        isSubmittingRef.current = true;
        try {
            if (await submit(decision)) close();
        } finally {
            isSubmittingRef.current = false;
        }
    };

    return {
        decision: isRevoked ? null : decision,
        rejectReason,
        setRejectReason,
        open: (action, leave) => {
            setRejectReason("");
            setDecision({ action, leave });
        },
        close,
        confirm,
    };
}
