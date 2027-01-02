import { useId, type ReactElement } from "react";

import { Button } from "@/components/ui/button";
import { WorkspaceHeading } from "@/components/ui/workspace-heading";
import { LeaveSubmissionNotice } from "../LeaveSubmissionNotice";
import { getLeaveQuotaHeading } from "../quota-display";
import type { LiffLeaveProfileResponse, LiffLeaveQuotaSummary } from "../types";

import { LiffLeaveQuotaCards } from "./LiffLeaveQuotaCards";

interface LiffLeaveOverviewProps {
    quotas: LiffLeaveQuotaSummary[];
    onCreateRequest: () => void;
    canCreateRequests?: boolean;
    submissionState?: LiffLeaveProfileResponse["submissionState"];
}

export function LiffLeaveOverview({
    quotas,
    onCreateRequest,
    canCreateRequests = true,
    submissionState,
}: LiffLeaveOverviewProps): ReactElement {
    const submissionNoticeId = useId();

    return (
        <section aria-labelledby="liff-leave-quota-heading" className="space-y-3">
            <WorkspaceHeading asset="leave" size="liff">
                <h1
                    id="liff-leave-quota-heading"
                    className="text-lg/8 font-bold tracking-tight text-content-heading"
                >
                    {getLeaveQuotaHeading(quotas)}
                </h1>
            </WorkspaceHeading>
            {canCreateRequests ? (
                <LeaveSubmissionNotice id={submissionNoticeId} state={submissionState} />
            ) : null}
            <LiffLeaveQuotaCards quotas={quotas} />
            {canCreateRequests && submissionState !== "APPROVER_ONLY" ? (
                <Button
                    type="button"
                    className="min-h-12 w-full bg-module-leave-solid font-bold text-content-on-brand hover:bg-module-leave-solid-hover"
                    disabled={submissionState === "NO_APPROVER"}
                    aria-describedby={submissionState === "NO_APPROVER" ? submissionNoticeId : undefined}
                    onClick={onCreateRequest}
                >
                    ยื่นคำขอลา
                </Button>
            ) : null}
        </section>
    );
}
