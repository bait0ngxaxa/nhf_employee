"use client";

import type { ReactElement } from "react";
import {
    FormControl,
    FormDescription,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { useLeaveRequestFormModel } from "../hooks/useLeaveRequestFormModel";
import { LeaveEvidenceUploadField } from "./LeaveEvidenceUploadField";
import { formatLeaveDays } from "../../liff/leave-format";
import { LeaveDateCalendar } from "../../LeaveDateCalendar";
import { LEAVE_REASON_MIN_LENGTH, LEAVE_VALIDATION_MESSAGES } from "../../../schemas/leave";

type LeaveRequestFormModel = ReturnType<typeof useLeaveRequestFormModel>;

const REASON_HINT = `(อย่างน้อย ${LEAVE_REASON_MIN_LENGTH} ตัวอักษร)`;

export function LeaveDialogFields({ model }: { model: LeaveRequestFormModel }): ReactElement {
    return (
        <div className="flex flex-col gap-5">
            <LeaveTypeField model={model} />
            <LeaveDateCalendar key={model.step} model={model} />
            {model.quotaStatus !== "available" ? <div role="status" className="space-y-2 text-sm text-content-secondary">
                <p>{model.quotaStatus === "loading" ? "กำลังตรวจสอบสิทธิ์ลาของปีที่เลือก..." : model.quotaStatus === "error" ? "ตรวจสอบสิทธิ์ลาไม่สำเร็จ กรุณาลองใหม่ก่อนส่งคำขอ" : "ไม่มีข้อมูลสิทธิ์ลาของปีที่เลือก ยังส่งคำขอไม่ได้"}</p>
                {model.quotaStatus !== "loading" ? <button type="button" className="min-h-11 underline focus-visible:ring-2 focus-visible:ring-ring" onClick={model.retryQuota}>ตรวจสอบสิทธิ์ลาอีกครั้ง</button> : null}
            </div> : null}
            <LeaveReasonField model={model} />
            {model.needsEmergencyReason ? <EmergencyReasonField model={model} /> : null}
            {model.needsSpecialReason ? <SpecialReasonField model={model} /> : null}
            <LeaveEvidenceUploadField
                attachments={model.attachments}
                checking={model.isCheckingAttachment}
                setChecking={model.setIsCheckingAttachment}
                attachmentError={model.attachmentError}
                disabled={model.isSubmitting}
                addAttachments={model.addAttachments}
                removeAttachment={model.removeAttachment}
            />
        </div>
    );
}

function LeaveTypeField({ model }: { model: LeaveRequestFormModel }) {
    return (
        <FormField
            control={model.form.control}
            name="leaveType"
            render={({ field }) => (
                <FormItem>
                    <FormLabel>ประเภทการลา</FormLabel>
                    <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={model.isSubmitting}
                    >
                        <FormControl>
                            <SelectTrigger className="w-full">
                                <SelectValue placeholder="เลือกประเภทการลา" />
                            </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                            <SelectItem value="SICK">ลาป่วย</SelectItem>
                            <SelectItem value="PERSONAL">ลากิจ</SelectItem>
                            <SelectItem value="VACATION">ลาพักร้อน</SelectItem>
                        </SelectContent>
                    </Select>
                    <FormMessage />
                </FormItem>
            )}
        />
    );
}

function LeaveReasonField({ model }: { model: LeaveRequestFormModel }) {
    return (
        <FormField
            control={model.form.control}
            name="reason"
            render={({ field }) => (
                <FormItem>
                    <FormLabel>เหตุผลการลา {REASON_HINT}</FormLabel>
                    <FormControl>
                        <Textarea
                            placeholder="ระบุเหตุผลการลาของคุณ"
                            className="min-h-24 resize-none"
                            rows={4}
                            maxLength={1000}
                            disabled={model.isSubmitting}
                            {...field}
                        />
                    </FormControl>
                    <FormMessage />
                </FormItem>
            )}
        />
    );
}

function EmergencyReasonField({ model }: { model: LeaveRequestFormModel }) {
    return (
        <FormField
            control={model.form.control}
            name="emergencyReason"
            render={({ field }) => (
                <FormItem>
                    <FormLabel>เหตุผลในการลาย้อนหลัง {REASON_HINT}</FormLabel>
                    <FormControl>
                        <Textarea
                            placeholder="ระบุเหตุผลที่ทำให้ยื่นคำขอลาหลังวันที่ลา"
                            className="min-h-24 resize-none"
                            rows={4}
                            maxLength={1000}
                            disabled={model.isSubmitting}
                            {...field}
                            value={field.value ?? ""}
                        />
                    </FormControl>
                    <FormDescription>
                        ใช้เมื่อวันที่ลาเป็นวันที่ผ่านมาแล้ว และต้องให้ผู้อนุมัติพิจารณาเหตุผลประกอบ
                    </FormDescription>
                    <FormMessage />
                </FormItem>
            )}
        />
    );
}

function SpecialReasonField({ model }: { model: LeaveRequestFormModel }) {
    return (
        <FormField
            control={model.form.control}
            name="specialReason"
            render={({ field, fieldState }) => {
                // The schema cannot know the entitlement, so it accepts an empty special reason.
                const isMissing = fieldState.isTouched && !field.value?.trim();
                return <FormItem>
                    <FormLabel>เหตุผลพิเศษ {REASON_HINT}</FormLabel>
                    <FormControl>
                        <Textarea
                            placeholder="ระบุเหตุผลที่ควรอนุมัติให้เกินโควต้า"
                            aria-invalid={isMissing || fieldState.invalid}
                            className="min-h-24 resize-none"
                            rows={4}
                            maxLength={1000}
                            disabled={model.isSubmitting}
                            {...field}
                            value={field.value ?? ""}
                        />
                    </FormControl>
                    <FormDescription>
                        คำขอนี้เกินสิทธิ์ {model.overQuotaDays === null ? "ยังคำนวณไม่ได้" : formatLeaveDays(model.overQuotaDays)} วัน กรุณาระบุเหตุผลประกอบ
                    </FormDescription>
                    <FormMessage>{isMissing ? LEAVE_VALIDATION_MESSAGES.specialReasonRequired : null}</FormMessage>
                </FormItem>;
            }}
        />
    );
}
