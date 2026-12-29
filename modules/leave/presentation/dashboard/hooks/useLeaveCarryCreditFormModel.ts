import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";

import {
    leaveCarryCreditDaysSchema,
    leaveCarryCreditGrantSchema,
    leaveCarryCreditUpdateSchema,
} from "../../../schemas/carry-credit";
import {
    fetchLeaveCarryCreditPreview,
    grantLeaveCarryCredit,
    updateLeaveCarryCredit,
    type LeaveCarryCreditPreview,
} from "../api";
import type { LeaveCarryCreditDialogTarget } from "./useLeaveCarryCreditModel";

/** Only vacation can receive a credit (ADR 0006), so the form has no type choice. */
const CREDIT_LEAVE_TYPE = "VACATION";

export type LeaveCarryCreditFormField =
    | "days"
    | "reason"
    | "correctionReason";

export type LeaveCarryCreditFieldErrors = Partial<Record<LeaveCarryCreditFormField, string>>;

export type LeaveCarryCreditPreviewState =
    | { status: "idle" }
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; preview: LeaveCarryCreditPreview; isRefreshing: boolean };

export interface LeaveCarryCreditFormModel {
    mode: "grant" | "edit";
    employeeId: number;
    employeeName: string;
    daysText: string;
    setDaysText: (value: string) => void;
    reason: string;
    setReason: (value: string) => void;
    correctionReason: string;
    setCorrectionReason: (value: string) => void;
    fieldErrors: LeaveCarryCreditFieldErrors;
    submitError: string | null;
    isSubmitting: boolean;
    preview: LeaveCarryCreditPreviewState;
    isSelfGrant: boolean;
    /** Grant mode only: a credit already exists and must be corrected instead. */
    hasExistingCredit: boolean;
    /** Days the yearly maximum lets this credit add; null when nothing is cut. */
    limitedToDays: number | null;
    canSubmit: boolean;
    submit: () => Promise<void>;
}

const FORM_FIELDS: readonly LeaveCarryCreditFormField[] = [
    "days",
    "reason",
    "correctionReason",
];

const SUCCESS_MESSAGES = {
    grant: "เพิ่มยอดลาสะสมเดิมเรียบร้อยแล้ว",
    edit: "แก้ไขยอดลาสะสมเดิมเรียบร้อยแล้ว",
} as const;

const SUBMIT_FALLBACK_ERROR = "บันทึกยอดลาสะสมเดิมไม่สำเร็จ กรุณาลองใหม่";

function isFormField(value: unknown): value is LeaveCarryCreditFormField {
    return typeof value === "string" && (FORM_FIELDS as readonly string[]).includes(value);
}

function toFieldErrors(
    issues: readonly { path: readonly PropertyKey[]; message: string }[],
): LeaveCarryCreditFieldErrors {
    const errors: LeaveCarryCreditFieldErrors = {};
    for (const issue of issues) {
        const field = issue.path[0];
        if (isFormField(field) && errors[field] === undefined) {
            errors[field] = issue.message;
        }
    }
    return errors;
}

function parseDays(daysText: string): number {
    return daysText.trim() === "" ? Number.NaN : Number(daysText);
}

function getErrorMessage(error: unknown): string {
    return error instanceof Error && error.message ? error.message : SUBMIT_FALLBACK_ERROR;
}

export function useLeaveCarryCreditFormModel(input: {
    target: LeaveCarryCreditDialogTarget;
    currentEmployeeId: number | undefined;
    onSaved: () => Promise<void>;
}): LeaveCarryCreditFormModel {
    const { target, currentEmployeeId, onSaved } = input;
    const editCredit = target.mode === "edit" ? target.credit : null;
    const employeeId = target.mode === "edit" ? target.credit.employeeId : target.employee.id;
    const employeeName = target.mode === "edit" ? target.credit.employeeName : target.employee.name;

    const [daysText, setDaysText] = useState(editCredit ? String(editCredit.days) : "");
    const [reason, setReason] = useState(editCredit?.reason ?? "");
    const [correctionReason, setCorrectionReason] = useState("");
    const [fieldErrors, setFieldErrors] = useState<LeaveCarryCreditFieldErrors>({});
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const days = parseDays(daysText);
    const canPreview = leaveCarryCreditDaysSchema.safeParse(days).success;
    const previewKey = canPreview
        ? ["leave-carry-credit-preview", employeeId, days] as const
        : null;
    const previewQuery = useSWR(
        previewKey,
        ([, keyEmployeeId, keyDays]) => fetchLeaveCarryCreditPreview({
            employeeId: keyEmployeeId,
            leaveType: CREDIT_LEAVE_TYPE,
            days: keyDays,
        }),
        { revalidateOnFocus: false, shouldRetryOnError: false, keepPreviousData: true },
    );

    const preview: LeaveCarryCreditPreviewState = !canPreview
        ? { status: "idle" }
        : previewQuery.error
            ? { status: "error", message: getErrorMessage(previewQuery.error) }
            : previewQuery.data && !previewQuery.isLoading
                ? { status: "ready", preview: previewQuery.data, isRefreshing: previewQuery.isValidating }
                : { status: "loading" };
    const readyPreview = preview.status === "ready" ? preview.preview : null;
    const hasExistingCredit = target.mode === "grant" && readyPreview !== null && readyPreview.existingCredit !== null;
    const limitedToDays = readyPreview !== null && !hasExistingCredit && readyPreview.addedDays < days
        ? readyPreview.addedDays
        : null;
    const isSelfGrant = currentEmployeeId === employeeId || readyPreview?.isSelfGrant === true;

    const clearFieldError = (field: LeaveCarryCreditFormField): void => {
        setFieldErrors((current) => {
            if (current[field] === undefined) return current;
            const next = { ...current };
            delete next[field];
            return next;
        });
        setSubmitError(null);
    };

    const submit = async (): Promise<void> => {
        if (isSubmitting || hasExistingCredit) return;
        const parsed = target.mode === "edit"
            ? leaveCarryCreditUpdateSchema.safeParse({
                carryCreditId: target.credit.id,
                days,
                reason,
                correctionReason,
            })
            : leaveCarryCreditGrantSchema.safeParse({
                employeeId,
                leaveType: CREDIT_LEAVE_TYPE,
                days,
                reason,
            });
        if (!parsed.success) {
            setFieldErrors(toFieldErrors(parsed.error.issues));
            return;
        }

        setFieldErrors({});
        setSubmitError(null);
        setIsSubmitting(true);
        try {
            if ("carryCreditId" in parsed.data) {
                await updateLeaveCarryCredit(parsed.data);
            } else {
                await grantLeaveCarryCredit(parsed.data);
            }
            toast.success(SUCCESS_MESSAGES[target.mode]);
            await onSaved();
        } catch (error) {
            setSubmitError(getErrorMessage(error));
        } finally {
            setIsSubmitting(false);
        }
    };

    return {
        mode: target.mode,
        employeeId,
        employeeName,
        daysText,
        setDaysText: (value) => {
            setDaysText(value);
            clearFieldError("days");
        },
        reason,
        setReason: (value) => {
            setReason(value);
            clearFieldError("reason");
        },
        correctionReason,
        setCorrectionReason: (value) => {
            setCorrectionReason(value);
            clearFieldError("correctionReason");
        },
        fieldErrors,
        submitError,
        isSubmitting,
        preview,
        isSelfGrant,
        hasExistingCredit,
        limitedToDays,
        canSubmit: !isSubmitting && !hasExistingCredit,
        submit,
    };
}
