import { useId, type ReactElement, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { getEmployeeDisplayName } from "@/modules/employee/client";
import {
    APPROVER_ACTION_COPY,
    describeApprovalLeave,
    describeApprovalOutcome,
    getApprovalReason,
    listApprovalWarnings,
    type ApprovalRequestKind,
} from "../../approval-request";
import { ApprovalWarnings } from "../../ApprovalWarnings";
import type { ApproverLeaveAction } from "../../types";
import type { PendingLeave } from "../hooks/useLeaveApprovals";
import { LEAVE_THEME_BUTTON_CLASS } from "../leaveTheme";
import { LeaveAttachmentViewerButton } from "./LeaveAttachmentViewerButton";

export interface ApprovalCardAction {
    action: ApproverLeaveAction;
    onClick: () => void;
    disabled?: boolean;
}

/** The frame around the waiting requests of one group. */
export function ApprovalRequestCards({ children }: { children: ReactNode }): ReactElement {
    return (
        <div className="@container">
            <ul className="divide-y divide-border-subtle overflow-hidden rounded-xl border border-border-subtle bg-surface-raised">
                {children}
            </ul>
        </div>
    );
}

/**
 * One waiting request, the same for every kind and in the same order as in LIFF.
 * `actions` go from left to right: the refusal first, the confirmation last.
 */
export function ApprovalRequestCard({
    kind,
    leave,
    actions,
}: {
    kind: ApprovalRequestKind;
    leave: PendingLeave;
    actions: readonly ApprovalCardAction[];
}): ReactElement {
    const nameId = useId();
    const { title, dates } = describeApprovalLeave(leave);
    const reason = getApprovalReason(kind, leave);
    const outcome = describeApprovalOutcome(kind, leave);

    return (
        <li className="flex flex-col gap-3 px-5 py-4 text-sm/6 @3xl:flex-row @3xl:items-center @3xl:justify-between @3xl:gap-6">
            <div className="min-w-0 flex-1 space-y-1 [overflow-wrap:anywhere]">
                <div className="text-content-secondary">
                    <h3 id={nameId} className="inline font-semibold text-content-heading">
                        {getEmployeeDisplayName(leave.employee)}
                    </h3>
                    {" · "}{leave.employee.dept?.name ?? "ไม่ระบุแผนก"}
                    <span className="hidden @3xl:inline"> · {leave.employee.position}</span>
                </div>
                <p className="flex flex-wrap gap-x-3 text-base/6 text-content-heading">
                    <span className="font-semibold">{title}</span>{" "}
                    <span className="tabular-nums">{dates}</span>
                </p>
                {reason ? <p className="max-w-[75ch] text-content-body">{reason}</p> : null}
                <ApprovalWarnings warnings={listApprovalWarnings(kind, leave)} />
                {outcome ? <p className="text-content-secondary">{outcome}</p> : null}
            </div>
            <div className="flex flex-wrap gap-2 empty:hidden @3xl:shrink-0 @3xl:flex-nowrap">
                <LeaveAttachmentViewerButton
                    attachments={leave.attachments}
                    className="w-full sm:h-11 sm:min-h-11 @md:w-auto"
                />
                {actions.map(({ action, onClick, disabled }) => (
                    <Button
                        key={action}
                        type="button"
                        variant="outline"
                        aria-describedby={nameId}
                        disabled={disabled}
                        onClick={onClick}
                        className={`min-w-24 flex-1 @3xl:flex-none ${ACTION_CLASS[action]}`}
                    >
                        {APPROVER_ACTION_COPY[action].label}
                    </Button>
                ))}
            </div>
        </li>
    );
}

const CONFIRM_CLASS = `${LEAVE_THEME_BUTTON_CLASS} dark:border-module-leave-solid dark:bg-module-leave-solid dark:hover:bg-module-leave-solid-hover`;

const ACTION_CLASS: Record<ApproverLeaveAction, string> = {
    APPROVE: CONFIRM_CLASS,
    CONFIRM_CANCELLATION: CONFIRM_CLASS,
    CONFIRM_NOT_TAKEN: CONFIRM_CLASS,
    REJECT: "border-status-danger-border text-status-danger-strong hover:bg-status-danger-surface hover:text-status-danger-heading",
    REJECT_CANCELLATION: "border-border-strong text-content-body",
};
