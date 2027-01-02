import { Loader2 } from "lucide-react";
import type { ReactElement, RefObject } from "react";

import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogScrollArea,
    DialogTitle,
} from "@/components/ui/dialog";
import { getEmployeeDisplayName } from "@/modules/employee/client";
import {
    APPROVER_ACTION_COPY,
    describeApprovalLeave,
    describeDecisionEffect,
    listApprovalWarnings,
} from "../../approval-request";
import { ApprovalWarnings } from "../../ApprovalWarnings";
import { LeaveStoredDurationExplanation } from "../../LeaveStoredDurationExplanation";
import type { ApproverLeaveAction } from "../../types";
import type { PendingLeave } from "../hooks/useLeaveApprovals";
import { LEAVE_THEME_BUTTON_CLASS } from "../leaveTheme";

/** Rejecting needs a reason and keeps its own dialog. */
export type ConfirmedApprovalAction = Exclude<ApproverLeaveAction, "REJECT">;

interface ApprovalDecisionDialogProps {
    action: ConfirmedApprovalAction;
    /** The request as the approver saw it when the dialog opened. */
    leave: PendingLeave;
    isProcessing: boolean;
    /** Takes the focus when the decided request is no longer in the list. */
    fallbackFocusRef: RefObject<HTMLElement | null>;
    onClose: () => void;
    onConfirm: () => void;
}

export function ApprovalDecisionDialog({
    action,
    leave,
    isProcessing,
    fallbackFocusRef,
    onClose,
    onConfirm,
}: ApprovalDecisionDialogProps): ReactElement {
    const { label, question } = APPROVER_ACTION_COPY[action];
    const { title, dates } = describeApprovalLeave(leave);
    const effect = describeDecisionEffect(action, leave.durationDays);

    return (
        <Dialog open onOpenChange={(open) => { if (!open && !isProcessing) onClose(); }}>
            <DialogContent
                showCloseButton={false}
                className="outline-none"
                fallbackFocusRef={fallbackFocusRef}
                onOpenAutoFocus={(event) => {
                    // Not on a button: Enter must not decide, and long warnings must start at the top.
                    event.preventDefault();
                    if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
                }}
            >
                <DialogHeader className="text-left">
                    <DialogTitle className="text-lg/7">{question}</DialogTitle>
                    <DialogDescription className="text-sm/6 text-content-body [overflow-wrap:anywhere]">
                        {getEmployeeDisplayName(leave.employee)} · {title} {dates}
                    </DialogDescription>
                </DialogHeader>
                <DialogScrollArea className="flex-initial space-y-3 text-sm/6 text-content-body empty:hidden">
                    <LeaveStoredDurationExplanation {...leave} />
                    {effect ? <p>{effect}</p> : null}
                    {action === "APPROVE" ? (
                        <ApprovalWarnings warnings={listApprovalWarnings("LEAVE", leave)} />
                    ) : null}
                </DialogScrollArea>
                <DialogFooter>
                    <Button type="button" variant="outline" disabled={isProcessing} onClick={onClose}>
                        กลับ
                    </Button>
                    <Button
                        type="button"
                        className={LEAVE_THEME_BUTTON_CLASS}
                        disabled={isProcessing}
                        aria-busy={isProcessing}
                        onClick={onConfirm}
                    >
                        {isProcessing ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                        {label}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
