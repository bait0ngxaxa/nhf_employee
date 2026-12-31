"use client";

import { useEffect, type ReactElement } from "react";
import { useWatch } from "react-hook-form";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/ui/utils";
import type { useLeaveRequestFormModel } from "./dashboard/hooks/useLeaveRequestFormModel";
import { findLeaveReviewBlocker, getLeaveReviewLabel } from "./leave-review-readiness";

interface LeaveRequestSubmitButtonProps {
    model: ReturnType<typeof useLeaveRequestFormModel>;
    canCreateRequests: boolean;
    submittingLabel: string;
    className: string;
}

/**
 * Opens the review, then sends the request. It alone watches the text fields, so typing renders
 * neither the model nor the calendar. While the review is closed, the label says what is missing.
 */
export function LeaveRequestSubmitButton({ model, canCreateRequests, submittingLabel, className }: LeaveRequestSubmitButtonProps): ReactElement {
    const { form, isCheckingAttachment, isSubmitting, calendarReady } = model;
    const { trigger } = form;
    const values = useWatch({ control: form.control });
    const isReview = model.step === "review";
    const blocker = isReview ? null : findLeaveReviewBlocker({ ...model, values });
    const busy = isSubmitting || isCheckingAttachment;

    // The form stayed open past midnight and its date is now in the past, but the model has not
    // rendered since. Validating the dates renders it, so the tray or the new field shows the cause.
    const isModelOutdated = (blocker === "dates" && !model.hasPendingDates && model.isDateRangeValid && !model.requestDateError)
        || (blocker === "emergency-reason" && !model.needsEmergencyReason);
    useEffect(() => {
        if (isModelOutdated) void trigger(["startDate", "endDate"]);
    }, [isModelOutdated, trigger]);

    const reviewLabel = isSubmitting ? submittingLabel : "ยืนยันส่งคำขอลา";
    return (
        <Button
            type="submit"
            className={cn(
                className,
                // The label is the explanation, so it stays readable instead of fading with the button.
                !isReview && "disabled:border-transparent disabled:bg-muted disabled:text-content-secondary disabled:opacity-100",
            )}
            disabled={busy || !canCreateRequests || !calendarReady || blocker !== null}
            aria-busy={busy}
        >
            {busy ? <Loader2 data-icon="inline-start" className="size-4 animate-spin" aria-hidden="true" /> : null}
            {isReview && !isCheckingAttachment ? reviewLabel : getLeaveReviewLabel(isCheckingAttachment ? "attachment-check" : blocker)}
        </Button>
    );
}
