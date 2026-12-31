import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch, type FieldErrors, type UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { LEAVE_VALIDATION_MESSAGES, leaveRequestSchema, type LeaveRequestValues } from "../../../schemas/leave";
import { submitLeaveRequest } from "../api";
import { createIdempotencyKey } from "@/lib/client/idempotency-key";
import { calculateAdditionalOverQuotaDays } from "../../../domain/over-quota";
import { LeaveAttachmentValidationError, validateLeaveAttachments } from "../../../schemas/attachments";
import {
    evaluateLeaveSelection,
    type LeaveDurationBreakdown,
    isPastDate,
    isWorkingDay,
} from "../../../domain/utils";
import { HolidaySubmissionError } from "../../holiday-submission";
import { useHolidayReference, useHolidaySession, type HolidayReferenceState } from "../../useHolidayReference";
import { isValidDateOnly, toDateOnlyString } from "../../../domain/business-date";
import type { HolidayReferenceEvent } from "../../../schemas/holiday-reference";
import {
    applyLeaveDate,
    clearRejectedSlot,
    isTooOldLeaveDate,
    rejectLeaveDate,
    type LeaveDateDraft,
    type LeaveDateRejection,
    type LeaveDateSlot,
} from "../../leave-date-selection";

import { fetchLeaveQuotaProjection, type LeaveQuotaSnapshot } from "../../quota-client";
import type { HolidayReferenceChannel } from "../../holiday-reference-client";

type LeaveTypeValue = LeaveRequestValues["leaveType"];

export type LeaveRequestStep = "edit" | "review";

interface UseLeaveRequestFormModelArgs {
    /** The forms stay mounted while closed; each opening loads its own calendar. */
    open?: boolean;
    onSuccess: () => void | Promise<void>;
    onSubmitError?: (error: unknown) => void | Promise<void>;
    quotas?: LeaveQuotaSnapshot[];
    submitRequest?: (
        payload: LeaveRequestValues,
        attachments: readonly File[],
        idempotencyKey: string,
    ) => Promise<void>;
    canSubmit?: boolean;
    quotaChannel?: HolidayReferenceChannel;
}

interface UseLeaveRequestFormModelResult {
    form: UseFormReturn<LeaveRequestValues>;
    isDirty: boolean;
    isSubmitting: boolean;
    isCheckingAttachment: boolean;
    setIsCheckingAttachment: (checking: boolean) => void;
    errorMsg: string | null;
    attachments: File[];
    attachmentError: string | null;
    isMultiDay: boolean;
    startDateValue: string;
    endDateValue: string;
    draftDates: LeaveDateDraft;
    hasPendingDates: boolean;
    /** The dates in the request can be named as the way back from a rejected day. */
    canNameCommittedDates: boolean;
    draftDateWarning: string | null;
    /** Why the dates in the request fail validation, for example after midnight made them too old. */
    requestDateError: string | null;
    visibleCalendar: HolidayReferenceState;
    /** The calendar changed or could not be confirmed, so the reviewed calculation no longer stands. */
    reviewInvalidated: boolean;
    setCalendarYear: (year: number) => void;
    selectDraftDate: (date: string) => void;
    /** The boundary the next pick sets; always "start" for a single day. */
    activeSlot: LeaveDateSlot;
    setActiveSlot: (slot: LeaveDateSlot) => void;
    dateRejection: LeaveDateRejection | null;
    /** The working day previewed as the end of an unfinished range. */
    hoverDate: string | null;
    setHoverDate: (date: string | null) => void;
    previewBreakdown: LeaveDurationBreakdown | null;
    restoreCommittedDates: () => void;
    /** Incremented whenever review is blocked by dates that are not in the request yet. */
    datesAttention: number;
    /** True once per increment, also for a calendar that was mounted by the same change. */
    takeDatesAttention: () => boolean;
    /** Events inside the committed range, for display only. */
    rangeHolidayEvents: readonly HolidayReferenceEvent[];
    needsEmergencyReason: boolean;
    needsSpecialReason: boolean;
    requestedDays: number;
    overQuotaDays: number | null;
    quotaStatus: "available" | "loading" | "unavailable" | "error";
    retryQuota: () => void;
    remainingQuota: number | null;
    projectedRemainingQuota: number | null;
    selectedLeaveType: LeaveTypeValue;
    calendarReady: boolean;
    isDateRangeValid: boolean;
    dateWarning: string | null;
    breakdown: LeaveDurationBreakdown | null;
    step: LeaveRequestStep;
    goToReview: (data: LeaveRequestValues) => void;
    /** For a form that fails validation: leaves the review and points at the dates if they are the reason. */
    handleInvalid: (errors: FieldErrors<LeaveRequestValues>) => void;
    backToEdit: () => void;
    submit: (data: LeaveRequestValues) => Promise<void>;
    addAttachments: (files: readonly File[]) => void;
    removeAttachment: (index: number) => void;
    clearAttachments: () => void;
    resetForm: () => void;
    switchToSingleDay: () => void;
    switchToMultiDay: () => void;
    handleStartDateChange: (value: string, onFieldChange: (value: string) => void) => void;
}

const getTodayString = (): string => {
    return toDateOnlyString(new Date());
};

const createDefaultLeaveRequestValues = (): LeaveRequestValues => {
    const today = getTodayString();

    return {
        leaveType: "SICK",
        startDate: today,
        endDate: today,
        period: "FULL_DAY",
        reason: "",
        emergencyReason: "",
        specialReason: "",
    };
};

interface ReviewedCalendar {
    revision: string;
    publicDates: ReadonlySet<string>;
    events: readonly HolidayReferenceEvent[];
}

const CALENDAR_MESSAGES = {
    changed: "ปฏิทินวันหยุดเปลี่ยนแปลง กรุณาตรวจสอบวันลาอีกครั้ง",
    unconfirmed: "ยังยืนยันข้อมูลวันหยุดล่าสุดไม่ได้ กรุณารอหรือโหลดปฏิทินอีกครั้ง แล้วตรวจสอบคำขอใหม่",
} as const;

const hasThaiText = (value: string): boolean => /[ก-๿]/.test(value);

const LEAVE_REQUEST_MESSAGES = {
    success: "ส่งคำขอลาสำเร็จ",
    holidayConflict: "วันที่ลาตรงกับวันหยุด",
    approverNotConfigured: "ยังไม่ได้ตั้งค่าผู้อนุมัติ",
    overlapConflict: "มีคำขอลาในช่วงวันนี้อยู่แล้ว",
    quotaExceeded: "สิทธิ์ลาคงเหลือไม่เพียงพอ",
    halfDayMultiDate: "การลาครึ่งวันต้องเลือกวันลาเพียงวันเดียว",
    genericError: "ไม่สามารถส่งคำขอลาได้ กรุณาลองใหม่อีกครั้ง",
} as const;

const normalizeLeaveRequestErrorMessage = (rawMessage: string): string => {
    if (!rawMessage) {
        return LEAVE_REQUEST_MESSAGES.genericError;
    }

    if (hasThaiText(rawMessage)) {
        return rawMessage;
    }

    const lower = rawMessage.toLowerCase();
    if (lower.includes("no manager is configured")) {
        return LEAVE_REQUEST_MESSAGES.approverNotConfigured;
    }
    if (lower.includes("holiday")) {
        return LEAVE_REQUEST_MESSAGES.holidayConflict;
    }
    if (lower.includes("overlap")) {
        return LEAVE_REQUEST_MESSAGES.overlapConflict;
    }
    if (lower.includes("quota") || lower.includes("insufficient")) {
        return LEAVE_REQUEST_MESSAGES.quotaExceeded;
    }
    if (lower.includes("half-day")) {
        return LEAVE_REQUEST_MESSAGES.halfDayMultiDate;
    }
    return LEAVE_REQUEST_MESSAGES.genericError;
};

export function useLeaveRequestFormModel({
    open = true,
    onSuccess,
    onSubmitError,
    quotas = [],
    submitRequest = submitLeaveRequest,
    canSubmit = true,
    quotaChannel = "dashboard",
}: UseLeaveRequestFormModelArgs): UseLeaveRequestFormModelResult {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [isCheckingAttachment, setIsCheckingAttachment] = useState(false);
    const [attachments, setAttachments] = useState<File[]>([]);
    const [attachmentError, setAttachmentError] = useState<string | null>(null);
    const [isMultiDay, setIsMultiDay] = useState(false);
    const [draft, setDraft] = useState<LeaveDateDraft | null>(null);
    const [activeSlot, setSlot] = useState<LeaveDateSlot>("start");
    const [rejection, setRejection] = useState<LeaveDateRejection | null>(null);
    const [hoveredDate, setHoveredDate] = useState<string | null>(null);
    const [datesAttention, setDatesAttention] = useState(0);
    const attendedRef = useRef(0);
    const takeDatesAttention = useCallback((): boolean => {
        if (attendedRef.current === datesAttention) return false;
        attendedRef.current = datesAttention;
        return true;
    }, [datesAttention]);
    const [step, setStep] = useState<LeaveRequestStep>("edit");
    const submittingRef = useRef(false);
    const idempotencyRef = useRef<{ payloadSignature: string; key: string } | null>(null);

    const form = useForm<LeaveRequestValues>({
        resolver: zodResolver(leaveRequestSchema),
        defaultValues: createDefaultLeaveRequestValues(),
        // The review button is disabled for an invalid form, so pressing it can no longer reveal the errors.
        mode: "onTouched",
    });
    const isFormDirty = form.formState.isDirty;
    const { startDate: startDateError, endDate: endDateError } = form.formState.errors;
    const requestDateError = startDateError?.message ?? endDateError?.message ?? null;

    const leaveType = useWatch({
        control: form.control,
        name: "leaveType",
    });
    const startDateValue = useWatch({
        control: form.control,
        name: "startDate",
    });
    const endDateValue = useWatch({
        control: form.control,
        name: "endDate",
    });
    const periodValue = useWatch({
        control: form.control,
        name: "period",
    });

    const draftDates = draft ?? { start: startDateValue, end: endDateValue };
    const hasPendingDates = draft !== null && (draft.start !== startDateValue || draft.end !== endDateValue);
    const isDirty = isCheckingAttachment || isFormDirty || attachments.length > 0 || hasPendingDates;
    const holidaySession = useHolidaySession(open);
    const calendar = useHolidayReference(quotaChannel, Number(startDateValue.slice(0, 4)), holidaySession);
    const draftCalendar = useHolidayReference(quotaChannel, Number(draftDates.start.slice(0, 4)), holidaySession);
    const [visibleYear, setVisibleYear] = useState<number | null>(null);
    const visible = useHolidayReference(quotaChannel, visibleYear ?? Number(startDateValue.slice(0, 4)), holidaySession, { refreshOnYearChange: true });
    const [reviewed, setReviewed] = useState<ReviewedCalendar | null>(null);
    const [reviewInvalidated, setReviewInvalidated] = useState(false);
    const [outcomeUnknown, setOutcomeUnknown] = useState(false);
    // A submission in flight, or one whose response was lost, stays tied to the calendar it was
    // reviewed with: only the identical payload and key can replay a request already committed.
    const submittedCalendar = step === "review" && (isSubmitting || outcomeUnknown) ? reviewed : null;
    const calendarConfirmed = calendar.publicDates !== null && !calendar.isValidating;
    const publicDates = submittedCalendar ? submittedCalendar.publicDates : calendar.publicDates;
    if (step === "review" && reviewed && !submittedCalendar) {
        const invalidated = calendar.error ? CALENDAR_MESSAGES.unconfirmed
            : calendar.data && calendar.data.revision !== reviewed.revision ? CALENDAR_MESSAGES.changed : null;
        if (invalidated) {
            setReviewed(null);
            setReviewInvalidated(true);
            setStep("edit");
            setErrorMsg(invalidated);
        }
    }
    const draftSelection = evaluateLeaveSelection(draftDates.start, draftDates.end, periodValue, draftCalendar.publicDates);
    const draftDateWarning = !draftDates.start ? "กรุณาเลือกวันที่เริ่มต้น" : !draftDates.end ? "กรุณาเลือกวันที่สิ้นสุด" : !draftSelection.valid ? draftSelection.message : null;
    const awaitsEnd = isMultiDay && activeSlot === "end" && draftDates.start !== "" && draftDates.end === "";
    const hoverSelection = awaitsEnd && hoveredDate && hoveredDate > draftDates.start && visible.publicDates && isWorkingDay(hoveredDate, visible.publicDates)
        ? evaluateLeaveSelection(draftDates.start, hoveredDate, "FULL_DAY", visible.publicDates)
        : null;
    const previewBreakdown = hoverSelection?.valid ? hoverSelection.breakdown : null;
    // A refreshed calendar can make the rejected day available again, unless it is too old.
    const dateRejection = rejection && visible.publicDates && (rejection.kind === "too-old" || !isWorkingDay(rejection.date, visible.publicDates)) ? rejection : null;
    const clearDateFeedback = (): void => {
        setRejection(null);
        setHoveredDate(null);
    };
    const setCalendarYear = (year: number): void => {
        setVisibleYear(year);
        clearDateFeedback();
    };
    const setActiveSlot = (slot: LeaveDateSlot): void => {
        if (isSubmitting) return;
        setSlot(isMultiDay ? slot : "start");
        clearDateFeedback();
    };
    const setHoverDate = (date: string | null): void => {
        if (date === null || awaitsEnd) setHoveredDate(date);
    };
    const restoreCommittedDates = (): void => {
        if (isSubmitting) return;
        setVisibleYear(null);
        setDraft(null);
        setErrorMsg(null);
        clearDateFeedback();
    };
    const commitDates = (dates: LeaveDateDraft): void => {
        const options = { shouldDirty: true, shouldTouch: true };
        handleStartDateChange(dates.start, (value) => form.setValue("startDate", value, options));
        form.setValue("endDate", dates.end, options);
        setDraft(null);
        setErrorMsg(null);
        // Validate after both fields are committed, so old range errors cannot linger. The reason
        // fields wait until the user leaves them.
        void form.trigger(["startDate", "endDate"]);
    };
    const selectDraftDate = (date: string): void => {
        const { publicDates } = visible;
        if (visible.data?.year && !date.startsWith(visible.data.year + "-")) return;
        if (isSubmitting || !isValidDateOnly(date) || !publicDates) return;
        const state = { isMultiDay, activeSlot, dates: draftDates };
        const rejected = rejectLeaveDate(state, date, publicDates);
        setHoveredDate(null);
        setRejection(rejected);
        if (rejected) {
            // The rejection is only a message and is cleared by navigation; the draft is what blocks the review.
            const cleared = clearRejectedSlot(state, rejected);
            setSlot(cleared.activeSlot);
            setDraft(cleared.dates);
            return;
        }
        const next = applyLeaveDate(state, date);
        setSlot(next.activeSlot);
        if (evaluateLeaveSelection(next.dates.start, next.dates.end, periodValue, publicDates).valid) commitDates(next.dates);
        else setDraft(next.dates);
    };

    const selectedYear = isValidDateOnly(startDateValue) ? Number(startDateValue.slice(0, 4)) : null;
    const suppliedQuota = findQuotaForDate(quotas, leaveType, startDateValue);
    const [quotaAttempt, setQuotaAttempt] = useState(0);
    const previewKey = useMemo(() => ({ year: selectedYear, channel: quotaChannel, attempt: quotaAttempt }), [selectedYear, quotaChannel, quotaAttempt]);
    const [preview, setPreview] = useState<{ key: typeof previewKey; quotas?: LeaveQuotaSnapshot[]; failed?: boolean } | null>(null);
    useEffect(() => {
        if (previewKey.year === null || suppliedQuota) return;
        let active = true;
        void fetchLeaveQuotaProjection(previewKey.channel, previewKey.year).then(
            (result) => { if (active) setPreview({ key: previewKey, quotas: result }); },
            () => { if (active) setPreview({ key: previewKey, failed: true }); },
        );
        return () => { active = false; };
    }, [previewKey, suppliedQuota]);
    const quota = suppliedQuota ?? (preview?.key === previewKey && !preview.failed
        ? findQuotaForDate(preview.quotas ?? [], leaveType, startDateValue) : undefined);
    const quotaStatus = quota ? "available" : preview?.key === previewKey && preview.failed ? "error"
        : selectedYear === null || (preview?.key === previewKey && preview.quotas) ? "unavailable" : "loading";
    const retryQuota = (): void => { setPreview(null); setQuotaAttempt((value) => value + 1); };
    const remainingQuota = quota?.remainingDays ?? null;
    const selection = evaluateLeaveSelection(startDateValue, endDateValue, periodValue, publicDates);
    const breakdown = selection.valid ? selection.breakdown : null;
    const isDateRangeValid = selection.valid;
    const rangeHolidayEvents = (submittedCalendar ? submittedCalendar.events : calendar.data?.events ?? [])
        .filter((event) => event.date >= startDateValue && event.date <= endDateValue);
    const requestedDays = breakdown?.requestedDays ?? 0;
    const dateWarning = startDateValue && endDateValue && !selection.valid
        ? selection.message
        : null;
    const projectedRemainingQuota = quota && isDateRangeValid
        ? quota.remainingDays - requestedDays
        : null;
    const overQuotaDays = quota
        ? calculateAdditionalOverQuotaDays(
            quota.effectiveTotalDays,
            quota.usedDays,
            requestedDays,
        )
        : null;
    const needsSpecialReason = overQuotaDays !== null && overQuotaDays > 0;
    const needsEmergencyReason = isValidDateString(startDateValue)
        ? isPastDate(startDateValue)
        : false;

    // Text in a field that is no longer shown must not block the review without a visible cause. While
    // the dates or the entitlement are unknown, the review is closed anyway and the text may still be
    // needed. The review step keeps its payload, so an identical retry stays identical.
    const { resetField } = form;
    const dropsEmergencyReason = step === "edit" && !needsEmergencyReason;
    const dropsSpecialReason = step === "edit" && quota !== undefined && isDateRangeValid && !needsSpecialReason;
    useEffect(() => { if (dropsEmergencyReason) resetField("emergencyReason"); }, [dropsEmergencyReason, resetField]);
    useEffect(() => { if (dropsSpecialReason) resetField("specialReason"); }, [dropsSpecialReason, resetField]);

    const switchToSingleDay = (): void => {
        if (isSubmitting) return;
        setIsMultiDay(false);
        setSlot("start");
        clearDateFeedback();
        setDraft(null);
        form.setValue("endDate", form.getValues("startDate"), { shouldDirty: true, shouldTouch: true, shouldValidate: true });
    };

    const switchToMultiDay = (): void => {
        if (isSubmitting) return;
        setIsMultiDay(true);
        setSlot("start");
        clearDateFeedback();
        setDraft({ start: "", end: "" });
        form.setValue("period", "FULL_DAY", { shouldDirty: true, shouldValidate: true });
    };

    const handleStartDateChange = (
        value: string,
        onFieldChange: (value: string) => void,
    ): void => {
        onFieldChange(value);
        if (!isMultiDay) {
            form.setValue("endDate", value);
        }
    };

    const addAttachments = (files: readonly File[]): void => {
        const nextAttachments = [...attachments, ...files];
        try {
            validateLeaveAttachments(nextAttachments);
        } catch (error) {
            setAttachmentError(
                error instanceof LeaveAttachmentValidationError
                    ? error.message
                    : "ไม่สามารถตรวจสอบไฟล์แนบได้",
            );
            return;
        }

        setAttachments(nextAttachments);
        setAttachmentError(null);
    };

    const removeAttachment = (index: number): void => {
        setAttachments((current) =>
            current.filter((_, currentIndex) => currentIndex !== index),
        );
        setAttachmentError(null);
    };

    const clearAttachments = (): void => {
        setIsCheckingAttachment(false);
        setAttachments([]);
        setAttachmentError(null);
    };

    const resetForm = (): void => {
        setDraft(null);
        setSlot("start");
        clearDateFeedback();
        setVisibleYear(null);
        setReviewed(null);
        setReviewInvalidated(false);
        setOutcomeUnknown(false);
        form.reset(createDefaultLeaveRequestValues());
        clearAttachments();
        setErrorMsg(null);
        setIsMultiDay(false);
        setStep("edit");
        idempotencyRef.current = null;
    };

    const hasRequiredSpecialReason = (data: LeaveRequestValues): boolean => {
        const submitQuota = findQuotaForDate(quotas, data.leaveType, data.startDate)
            ?? (data.startDate === startDateValue && data.leaveType === leaveType ? quota : undefined);
        if (!submitQuota) {
            setErrorMsg("ยังตรวจสอบสิทธิ์ลาของปีที่เลือกไม่ได้ กรุณารอหรือลองตรวจสอบอีกครั้ง");
            return false;
        }
        const submitRequestedDays = breakdown?.requestedDays ?? 0;
        const submitOverQuotaDays = submitQuota
            ? calculateAdditionalOverQuotaDays(
                submitQuota.effectiveTotalDays,
                submitQuota.usedDays,
                submitRequestedDays,
            )
            : 0;
        if (submitOverQuotaDays > 0 && !data.specialReason?.trim()) {
            form.setError("specialReason", {
                type: "manual",
                message: LEAVE_VALIDATION_MESSAGES.specialReasonRequired,
            });
            return false;
        }
        return true;
    };

    const validateSelection = (data: LeaveRequestValues): boolean => {
        if (hasPendingDates) {
            setStep("edit");
            setErrorMsg("เลือกวันที่ลาให้ครบ หรือกด “คืนค่าวันที่เดิม” ก่อนตรวจสอบคำขอ");
            setDatesAttention((count) => count + 1);
            return false;
        }
        if (!calendarConfirmed) {
            setStep("edit");
            setErrorMsg(CALENDAR_MESSAGES.unconfirmed);
            return false;
        }
        const result = evaluateLeaveSelection(data.startDate, data.endDate, data.period, calendar.publicDates);
        if (!result.valid || data.startDate !== startDateValue || data.endDate !== endDateValue || data.period !== periodValue) {
            setStep("edit");
            setDatesAttention((count) => count + 1);
            return false;
        }
        return true;
    };

    const goToReview = (data: LeaveRequestValues): void => {
        if (isCheckingAttachment) return;
        if (!validateSelection(data) || !calendar.data || !calendar.publicDates) return;
        if (!hasRequiredSpecialReason(data)) {
            return;
        }
        setErrorMsg(null);
        setVisibleYear(null);
        clearDateFeedback();
        setReviewed({ revision: calendar.data.revision, publicDates: calendar.publicDates, events: calendar.data.events });
        setReviewInvalidated(false);
        setOutcomeUnknown(false);
        setStep("review");
    };

    const backToEdit = (): void => {
        if (submittingRef.current) {
            return;
        }
        setStep("edit");
        setTimeout(() => form.setFocus("reason"), 0);
    };

    const handleInvalid = (errors: FieldErrors<LeaveRequestValues>): void => {
        if (!errors.startDate && !errors.endDate) {
            if (step === "review") backToEdit();
            return;
        }
        // These dates need no reason until they are corrected, and its field would take the focus.
        form.clearErrors("emergencyReason");
        setStep("edit");
        setDatesAttention((count) => count + 1);
    };

    const submit = async (data: LeaveRequestValues): Promise<void> => {
        if (isCheckingAttachment || !canSubmit || submittingRef.current) {
            return;
        }

        const payload = { ...data, expectedRevision: reviewed?.revision };
        const payloadSignature = JSON.stringify({
            payload,
            attachments: attachments.map((attachment) => ({
                name: attachment.name,
                type: attachment.type,
                size: attachment.size,
                lastModified: attachment.lastModified,
            })),
        });
        // The server replays a committed original before it looks at the calendar and rejects an
        // uncommitted one if its revision is outdated, so an identical retry needs no local check.
        const isIdenticalRetry = submittedCalendar !== null && idempotencyRef.current?.payloadSignature === payloadSignature;
        if (!isIdenticalRetry) {
            if (!validateSelection(data)) return;
            if (!hasRequiredSpecialReason(data)) {
                setStep("edit");
                return;
            }
            if (!reviewed || reviewed.revision !== calendar.data?.revision) {
                setStep("edit");
                setErrorMsg(CALENDAR_MESSAGES.changed);
                return;
            }
        }
        submittingRef.current = true;
        setIsSubmitting(true);
        setErrorMsg(null);
        const idempotencyRequest =
            idempotencyRef.current?.payloadSignature === payloadSignature
                ? idempotencyRef.current
                : {
                    payloadSignature,
                    key: createIdempotencyKey(),
                };
        idempotencyRef.current = idempotencyRequest;
        try {
            try {
                await submitRequest(payload, attachments, idempotencyRequest.key);
            } catch (error) {
                const rawMessage =
                    error instanceof Error && error.message
                        ? error.message
                        : "";
                const message = normalizeLeaveRequestErrorMessage(rawMessage);
                if (error instanceof HolidaySubmissionError) {
                    setReviewed(null);
                    setReviewInvalidated(true);
                    setOutcomeUnknown(false);
                    setStep("edit");
                    void calendar.mutate();
                } else {
                    setOutcomeUnknown(true);
                }
                setErrorMsg(message);
                try {
                    await onSubmitError?.(error);
                } catch {
                    // A reconciliation failure must not hide the original form error.
                }
                toast.error(message);
                return;
            }

            resetForm();
            toast.success(LEAVE_REQUEST_MESSAGES.success);
            try {
                await onSuccess();
            } catch (error) {
                console.error("รีเฟรชข้อมูลหลังส่งคำขอลาไม่สำเร็จ", {
                    errorType:
                        error instanceof Error
                            ? error.name
                            : "UnknownError",
                });
            }
        } finally {
            submittingRef.current = false;
            setIsSubmitting(false);
        }
    };

    return {
        form,
        isDirty,
        isSubmitting,
        isCheckingAttachment,
        setIsCheckingAttachment,
        errorMsg,
        attachments,
        attachmentError,
        isMultiDay,
        startDateValue,
        endDateValue,
        draftDates,
        hasPendingDates,
        canNameCommittedDates: isDateRangeValid && !requestDateError && !isTooOldLeaveDate(startDateValue),
        draftDateWarning,
        requestDateError,
        visibleCalendar: visible,
        reviewInvalidated,
        setCalendarYear,
        selectDraftDate,
        activeSlot,
        setActiveSlot,
        dateRejection,
        hoverDate: previewBreakdown ? hoveredDate : null,
        setHoverDate,
        previewBreakdown,
        restoreCommittedDates,
        datesAttention,
        takeDatesAttention,
        rangeHolidayEvents,
        needsEmergencyReason,
        needsSpecialReason,
        requestedDays,
        overQuotaDays,
        quotaStatus,
        retryQuota,
        remainingQuota,
        projectedRemainingQuota,
        selectedLeaveType: leaveType,
        calendarReady: submittedCalendar !== null || calendarConfirmed,
        isDateRangeValid,
        dateWarning,
        breakdown,
        step,
        goToReview,
        handleInvalid,
        backToEdit,
        submit,
        addAttachments,
        removeAttachment,
        clearAttachments,
        resetForm,
        switchToSingleDay,
        switchToMultiDay,
        handleStartDateChange,
    };
}

function isValidDateString(value: string): boolean {
    return value.length > 0 && isValidDateOnly(value);
}

function findQuotaForDate(
    quotas: readonly LeaveQuotaSnapshot[],
    leaveType: LeaveTypeValue,
    startDate: string,
): LeaveQuotaSnapshot | undefined {
    if (!isValidDateString(startDate)) return undefined;

    const leaveYear = Number(startDate.slice(0, 4));
    return quotas.find((item) =>
        item.leaveType === leaveType && item.year === leaveYear,
    );
}
