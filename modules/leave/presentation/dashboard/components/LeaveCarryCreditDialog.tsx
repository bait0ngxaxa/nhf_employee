"use client";

import type { ReactElement, ReactNode } from "react";
import { AlertTriangle, ArrowRight, Info, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/ui/utils";

import { CARRY_CREDIT_LEAVE_TYPES, type CarryCreditLeaveType } from "../../../domain/carry-credit";
import { LEAVE_CARRY_CREDIT_LIMITS } from "../../../schemas/carry-credit";
import {
    useLeaveCarryCreditFormModel,
    type LeaveCarryCreditFormField,
    type LeaveCarryCreditFormModel,
    type LeaveCarryCreditPreviewState,
} from "../hooks/useLeaveCarryCreditFormModel";
import type { LeaveCarryCreditDialogTarget } from "../hooks/useLeaveCarryCreditModel";
import type { LeaveCarryCreditRevisionItem } from "../api";
import { LEAVE_THEME_BUTTON_CLASS } from "../leaveTheme";

export const CARRY_CREDIT_LEAVE_TYPE_LABELS: Readonly<Record<CarryCreditLeaveType, string>> = {
    PERSONAL: "ลากิจ",
    VACATION: "ลาพักร้อน",
};

const FIELD_IDS: Readonly<Record<LeaveCarryCreditFormField, string>> = {
    leaveType: "carry-credit-leave-type",
    days: "carry-credit-days",
    referenceNo: "carry-credit-reference",
    reason: "carry-credit-reason",
    correctionReason: "carry-credit-correction-reason",
};

export function formatCarryCreditDays(days: number): string {
    return days.toLocaleString("th-TH", { maximumFractionDigits: 1 });
}

interface LeaveCarryCreditDialogProps {
    target: LeaveCarryCreditDialogTarget;
    year: number | null;
    currentEmployeeId: number | undefined;
    onClose: () => void;
    onSaved: () => Promise<void>;
}

export function LeaveCarryCreditDialog({
    target,
    year,
    currentEmployeeId,
    onClose,
    onSaved,
}: LeaveCarryCreditDialogProps): ReactElement {
    const form = useLeaveCarryCreditFormModel({
        target,
        currentEmployeeId,
        onSaved: async () => {
            await onSaved();
            onClose();
        },
    });
    const isEdit = form.mode === "edit";

    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open && !form.isSubmitting) onClose();
            }}
        >
            <DialogContent scrollMode="content" closeLabel="ปิด" className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{isEdit ? "แก้ไขยอดลาสะสมเดิม" : "เพิ่มยอดลาสะสมเดิม"}</DialogTitle>
                    <DialogDescription>
                        {form.employeeName}
                        {year ? ` · รวมในยอดยกมาของปีการลา ${year}` : null}
                    </DialogDescription>
                </DialogHeader>

                <form
                    className="space-y-4"
                    noValidate
                    onSubmit={(event) => {
                        event.preventDefault();
                        void form.submit();
                    }}
                >
                    {form.isSelfGrant ? (
                        <Notice tone="warning" icon={<AlertTriangle className="h-4 w-4" aria-hidden="true" />}>
                            คุณกำลังบันทึกยอดลาสะสมเดิมให้ตนเอง ระบบอนุญาต แต่จะบันทึกว่าเป็นการเพิ่มให้ตนเองและแสดงในรายงาน
                            กรุณาตรวจเลขที่อ้างอิงและหลักฐานให้ถูกต้องก่อนบันทึก
                        </Notice>
                    ) : null}

                    <LeaveTypeField form={form} disabled={isEdit || form.isSubmitting} />

                    <Field form={form} field="days" label="จำนวนวัน" hint="เพิ่มทีละครึ่งวัน เช่น 0.5, 1, 5">
                        <Input
                            id={FIELD_IDS.days}
                            type="number"
                            inputMode="decimal"
                            min={0.5}
                            max={LEAVE_CARRY_CREDIT_LIMITS.maxDays}
                            step={0.5}
                            value={form.daysText}
                            onChange={(event) => form.setDaysText(event.target.value)}
                            disabled={form.isSubmitting}
                            {...fieldA11y("days", form)}
                        />
                    </Field>

                    <Field form={form} field="referenceNo" label="เลขที่อ้างอิง" hint="เลขที่หนังสือหรือเอกสารที่ HR ใช้ตรวจสอบ">
                        <Input
                            id={FIELD_IDS.referenceNo}
                            value={form.referenceNo}
                            maxLength={LEAVE_CARRY_CREDIT_LIMITS.referenceNoMaxLength}
                            onChange={(event) => form.setReferenceNo(event.target.value)}
                            disabled={form.isSubmitting}
                            autoComplete="off"
                            {...fieldA11y("referenceNo", form)}
                        />
                    </Field>

                    <Field form={form} field="reason" label="เหตุผลและหลักฐานที่ตรวจสอบ">
                        <Textarea
                            id={FIELD_IDS.reason}
                            value={form.reason}
                            rows={3}
                            maxLength={LEAVE_CARRY_CREDIT_LIMITS.reasonMaxLength}
                            onChange={(event) => form.setReason(event.target.value)}
                            disabled={form.isSubmitting}
                            className="resize-none"
                            {...fieldA11y("reason", form)}
                        />
                    </Field>

                    {isEdit ? (
                        <Field form={form} field="correctionReason" label="เหตุผลการแก้ไข">
                            <Textarea
                                id={FIELD_IDS.correctionReason}
                                value={form.correctionReason}
                                rows={2}
                                maxLength={LEAVE_CARRY_CREDIT_LIMITS.correctionReasonMaxLength}
                                onChange={(event) => form.setCorrectionReason(event.target.value)}
                                disabled={form.isSubmitting}
                                className="resize-none"
                                {...fieldA11y("correctionReason", form)}
                            />
                        </Field>
                    ) : null}

                    <PreviewPanel preview={form.preview} />

                    {target.mode === "edit" ? <RevisionHistory revisions={target.credit.revisions} /> : null}

                    {form.hasExistingCredit ? (
                        <Notice tone="info" icon={<Info className="h-4 w-4" aria-hidden="true" />}>
                            พนักงานคนนี้มียอดลาสะสมเดิมประเภทนี้แล้ว เพิ่มได้หนึ่งรายการต่อประเภทการลา
                            หากต้องการเปลี่ยนจำนวนวัน ให้กด “แก้ไข” ในรายการที่บันทึกแล้ว
                        </Notice>
                    ) : null}

                    {form.submitError ? (
                        <p role="alert" className="rounded-lg border border-status-danger-border bg-status-danger-surface px-3 py-2 text-sm text-status-danger-strong">
                            {form.submitError}
                        </p>
                    ) : null}

                    <DialogFooter>
                        <Button type="button" variant="outline" disabled={form.isSubmitting} onClick={onClose}>
                            ยกเลิก
                        </Button>
                        <Button type="submit" disabled={!form.canSubmit} className={LEAVE_THEME_BUTTON_CLASS}>
                            {form.isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                            {isEdit ? "บันทึกการแก้ไข" : "เพิ่มยอดลาสะสมเดิม"}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function fieldA11y(
    field: LeaveCarryCreditFormField,
    form: LeaveCarryCreditFormModel,
): { "aria-invalid": boolean; "aria-describedby": string } {
    const error = form.fieldErrors[field];
    return {
        "aria-invalid": error !== undefined,
        "aria-describedby": error ? `${FIELD_IDS[field]}-error` : `${FIELD_IDS[field]}-hint`,
    };
}

function Field({
    form,
    field,
    label,
    hint,
    children,
}: {
    form: LeaveCarryCreditFormModel;
    field: LeaveCarryCreditFormField;
    label: string;
    hint?: string;
    children: ReactNode;
}): ReactElement {
    const error = form.fieldErrors[field];
    return (
        <div className="space-y-2">
            <Label htmlFor={FIELD_IDS[field]} className="text-content-heading">{label}</Label>
            {children}
            {error ? (
                <p id={`${FIELD_IDS[field]}-error`} className="text-sm text-status-danger-strong">{error}</p>
            ) : hint ? (
                <p id={`${FIELD_IDS[field]}-hint`} className="text-xs/5 text-content-muted">{hint}</p>
            ) : null}
        </div>
    );
}

function LeaveTypeField({
    form,
    disabled,
}: {
    form: LeaveCarryCreditFormModel;
    disabled: boolean;
}): ReactElement {
    return (
        <Field form={form} field="leaveType" label="ประเภทการลา" hint="ลาป่วยไม่ยกยอดจึงเพิ่มยอดสะสมไม่ได้">
            <Select
                value={form.leaveType ?? undefined}
                onValueChange={(value) => {
                    const leaveType = CARRY_CREDIT_LEAVE_TYPES.find((type) => type === value);
                    if (leaveType) form.setLeaveType(leaveType);
                }}
                disabled={disabled}
            >
                <SelectTrigger id={FIELD_IDS.leaveType} className="w-full" {...fieldA11y("leaveType", form)}>
                    <SelectValue placeholder="เลือกประเภทการลา" />
                </SelectTrigger>
                <SelectContent>
                    {CARRY_CREDIT_LEAVE_TYPES.map((type) => (
                        <SelectItem key={type} value={type}>{CARRY_CREDIT_LEAVE_TYPE_LABELS[type]}</SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </Field>
    );
}

function PreviewPanel({ preview }: { preview: LeaveCarryCreditPreviewState }): ReactElement {
    return (
        <section
            aria-live="polite"
            aria-label="ตัวอย่างสิทธิรวมปีนี้"
            className="rounded-lg border border-border-subtle bg-surface-subtle px-4 py-3"
        >
            <p className="text-xs/5 font-semibold text-content-secondary">สิทธิรวมปีนี้ของประเภทที่เลือก</p>
            {preview.status === "idle" ? (
                <p className="mt-1 text-sm text-content-muted">เลือกประเภทการลาและระบุจำนวนวันเพื่อดูผลก่อนบันทึก</p>
            ) : null}
            {preview.status === "loading" ? (
                <p className="mt-1 flex items-center gap-2 text-sm text-content-muted">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    กำลังคำนวณจากข้อมูลในระบบ
                </p>
            ) : null}
            {preview.status === "error" ? (
                <p className="mt-1 text-sm text-status-danger-strong">{preview.message}</p>
            ) : null}
            {preview.status === "ready" ? (
                <div className={cn("mt-1 transition-opacity", preview.isRefreshing && "opacity-60")}>
                    <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums text-content-heading">
                        <span className="text-base font-semibold">{formatCarryCreditDays(preview.preview.effectiveEntitlementBeforeDays)} วัน</span>
                        <ArrowRight className="h-4 w-4 self-center text-content-muted" aria-label="เป็น" />
                        <span className="text-xl font-bold text-module-leave-badge-foreground">
                            {formatCarryCreditDays(preview.preview.effectiveEntitlementAfterDays)} วัน
                        </span>
                    </p>
                    <p className="mt-1 text-xs/5 text-content-muted">
                        สิทธิประจำปีรวมยอดยกมา ยอดที่ใช้แล้วไม่เปลี่ยน
                        {preview.isRefreshing ? " · กำลังคำนวณใหม่" : null}
                    </p>
                </div>
            ) : null}
        </section>
    );
}

const REVISION_DATE_FORMAT = new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Bangkok",
});

/** Read-only, oldest first: the last entry matches the values currently saved. */
function RevisionHistory({
    revisions,
}: {
    revisions: readonly LeaveCarryCreditRevisionItem[];
}): ReactElement | null {
    if (revisions.length === 0) return null;
    return (
        <section aria-labelledby="carry-credit-history-heading" className="space-y-2">
            <h3 id="carry-credit-history-heading" className="text-sm font-semibold text-content-heading">
                ประวัติการบันทึกและแก้ไข
            </h3>
            <ol className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
                {revisions.map((revision, index) => (
                    <li key={revision.id} className="space-y-1 px-3 py-2.5 text-sm/6">
                        <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs/5 text-content-muted">
                            <span className="font-semibold text-content-secondary">
                                {revision.correctionReason === null ? "บันทึกครั้งแรก" : `แก้ไขครั้งที่ ${index}`}
                            </span>
                            <time dateTime={revision.createdAt}>
                                {REVISION_DATE_FORMAT.format(new Date(revision.createdAt))}
                                {revision.changedByName ? ` · ${revision.changedByName}` : null}
                            </time>
                        </p>
                        <p className="tabular-nums text-content-heading">
                            {formatCarryCreditDays(revision.days)} วัน · อ้างอิง {revision.referenceNo}
                        </p>
                        <p className="break-words text-content-secondary">
                            <span className="text-content-muted">เหตุผลและหลักฐาน: </span>
                            {revision.reason}
                        </p>
                        {revision.correctionReason !== null ? (
                            <p className="break-words text-content-secondary">
                                <span className="text-content-muted">เหตุผลการแก้ไข: </span>
                                {revision.correctionReason}
                            </p>
                        ) : null}
                    </li>
                ))}
            </ol>
        </section>
    );
}

function Notice({
    tone,
    icon,
    children,
}: {
    tone: "warning" | "info";
    icon: ReactNode;
    children: ReactNode;
}): ReactElement {
    return (
        <div
            role={tone === "warning" ? "alert" : "status"}
            className={cn(
                "flex gap-2 rounded-lg border px-3 py-2.5 text-sm/6",
                tone === "warning"
                    ? "border-status-warning-border bg-status-warning-surface text-status-warning-strong"
                    : "border-status-info-border bg-status-info-surface text-status-info-strong",
            )}
        >
            <span className="mt-1 shrink-0">{icon}</span>
            <p>{children}</p>
        </div>
    );
}
