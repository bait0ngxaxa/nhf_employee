"use client";

import type { ReactElement } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
    AsyncFormDialog,
    AsyncFormDialogClose,
    AsyncFormDialogContent,
} from "@/components/ui/async-form-dialog";
import { Button } from "@/components/ui/button";
import {
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import { FEATURE_KEYS, isFeatureEnabled } from "@/lib/ssot/features";
import { Separator } from "@/components/ui/separator";
import { LEAVE_THEME_BUTTON_CLASS } from "./leaveTheme";
import { useLeaveRequestFormModel } from "./hooks/useLeaveRequestFormModel";
import type { LeaveQuota } from "./hooks/useLeaveProfile";
import { LeaveDialogFields } from "./components/LeaveRequestFormFields";
import { LeaveRequestReview } from "./components/LeaveRequestReview";
import { LeaveFormError } from "../LeaveFormError";

interface Props {
    open: boolean;
    onSuccess: () => void | Promise<void>;
    onCancel: () => void;
    quotas: LeaveQuota[];
    canCreateRequests?: boolean;
}

type LeaveRequestFormModel = ReturnType<typeof useLeaveRequestFormModel>;

export function LeaveRequestForm({
    open,
    onSuccess,
    onCancel,
    quotas,
    canCreateRequests = true,
}: Props): ReactElement {
    const model = useLeaveRequestFormModel({
        open,
        onSuccess,
        quotas,
        canSubmit: canCreateRequests,
    });
    const busy = model.isSubmitting || model.isCheckingAttachment;
    const isReview = model.step === "review";

    return (
        <AsyncFormDialog
            open={open && isFeatureEnabled(FEATURE_KEYS.leave)}
            busy={model.isSubmitting}
            dirty={model.isDirty}
            onClose={onCancel}
            onDiscard={model.resetForm}
        >
            <AsyncFormDialogContent
                scrollMode="area"
                className="flex flex-col gap-0 overflow-hidden rounded-xl p-0 max-sm:left-0 max-sm:top-0 max-sm:h-screen max-sm:max-h-screen max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0 max-sm:supports-[height:100dvh]:h-[100dvh] max-sm:supports-[height:100dvh]:max-h-[100dvh] sm:max-w-[720px]"
            >
                <AsyncFormDialogClose
                    variant="ghost"
                    size="icon-sm"
                    className="absolute right-3 top-[calc(0.5rem+env(safe-area-inset-top))] sm:right-4 sm:top-4"
                    aria-label="ปิดแบบฟอร์มยื่นคำขอลา"
                />
                <DialogHeader className="shrink-0 gap-1 border-b border-border bg-muted/30 pb-2 pl-4 pr-16 pt-[calc(0.5rem+env(safe-area-inset-top))] text-left sm:py-3 sm:pl-6">
                    <p className="text-xs font-medium text-muted-foreground" aria-live="polite">
                        {isReview ? "ขั้นตอน 2 จาก 2 · ตรวจสอบก่อนส่ง" : "ขั้นตอน 1 จาก 2 · กรอกข้อมูล"}
                    </p>
                    <DialogTitle className="text-lg font-semibold leading-6 text-foreground">
                        ยื่นคำขอลา
                    </DialogTitle>
                    <DialogDescription className="max-w-[64ch] text-sm leading-6 text-muted-foreground max-sm:sr-only">
                        {isReview
                            ? "ตรวจสอบรายละเอียดให้ถูกต้องก่อนยืนยันส่งคำขอ"
                            : "เลือกวันลาและระบุเหตุผล ระบบจะตรวจเงื่อนไขก่อนส่งคำขอ"}
                    </DialogDescription>
                </DialogHeader>

                <Form {...model.form}>
                    <form
                        onSubmit={model.form.handleSubmit(isReview ? model.submit : model.goToReview, model.handleInvalid)}
                        className="flex min-h-0 flex-1 flex-col"
                    >
                        <div className="relative min-h-0 flex-1 overflow-y-auto [overflow-anchor:none] px-4 py-5 sm:px-6">
                            <div className="flex flex-col gap-5">
                                <LeaveFormError message={model.errorMsg} takeFocus={model.reviewInvalidated} />
                                {isReview ? <LeaveRequestReview model={model} /> : null}
                                <div className="flex flex-col gap-5" hidden={isReview}>
                                    <LeaveExceptionNotice model={model} />
                                    <LeaveDialogFields model={model} />
                                </div>
                            </div>
                        </div>
                        <Separator />
                        <DialogFooter className="grid shrink-0 grid-cols-[0.8fr_1.2fr] gap-2 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 sm:flex sm:px-6 sm:pb-3">
                            {isReview ? (
                                <Button
                                    type="button"
                                    variant="outline"
                                    disabled={model.isSubmitting}
                                    onClick={model.backToEdit}
                                >
                                    แก้ไข
                                </Button>
                            ) : (
                                <AsyncFormDialogClose
                                    variant="outline"
                                >
                                    ยกเลิก
                                </AsyncFormDialogClose>
                            )}
                            <Button
                                type="submit"
                                className={LEAVE_THEME_BUTTON_CLASS}
                                disabled={busy || !canCreateRequests || !model.calendarReady}
                                aria-busy={busy}
                            >
                                {busy ? (
                                    <Loader2
                                        data-icon="inline-start"
                                        className="animate-spin"
                                        aria-hidden="true"
                                    />
                                ) : null}
                                {model.isCheckingAttachment ? "กำลังตรวจสอบไฟล์…" : getSubmitLabel(isReview, model.isSubmitting)}
                            </Button>
                        </DialogFooter>
                    </form>
                </Form>
            </AsyncFormDialogContent>
        </AsyncFormDialog>
    );
}

function getSubmitLabel(isReview: boolean, isSubmitting: boolean): string {
    if (!isReview) return "ตรวจสอบคำขอ";
    return isSubmitting ? "กำลังส่งคำขอ" : "ยืนยันส่งคำขอลา";
}

function LeaveExceptionNotice({ model }: { model: LeaveRequestFormModel }) {
    if (!model.needsEmergencyReason) {
        return null;
    }

    return (
        <Alert className="border-status-warning-border bg-status-warning-surface text-status-warning-heading [&>svg]:text-status-warning-foreground">
            <AlertCircle className="size-4" />
            <AlertTitle>รายการนี้ต้องระบุเหตุผลเพิ่มเติม</AlertTitle>
            <AlertDescription className="flex flex-col gap-1 leading-6">
                <span>
                    ลาย้อนหลัง: ระบุเหตุผลในการลาย้อนหลัง เพื่อให้ผู้อนุมัติเห็นว่าทำไมจึงยื่นไม่ทัน
                </span>
            </AlertDescription>
        </Alert>
    );
}
