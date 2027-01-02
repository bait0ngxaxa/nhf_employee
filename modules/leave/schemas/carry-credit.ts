import { z } from "zod";

import { CARRY_CREDIT_LEAVE_TYPES } from "@/modules/leave/domain/carry-credit";
import { MAX_VACATION_CARRY_DAYS } from "@/modules/leave/domain/constants";

/** Single source of truth for legacy carry credit input bounds (ADR 0004). */
export const LEAVE_CARRY_CREDIT_LIMITS = Object.freeze({
    maxDays: MAX_VACATION_CARRY_DAYS,
    reasonMinLength: 5,
    reasonMaxLength: 1000,
    correctionReasonMinLength: 5,
    correctionReasonMaxLength: 500,
    carryCreditIdMaxLength: 64,
});

export const LEAVE_CARRY_CREDIT_MESSAGES = Object.freeze({
    employeeRequired: "กรุณาเลือกพนักงาน",
    leaveType: "ยอดลาสะสมเดิมใช้ได้เฉพาะลาพักร้อน",
    days: `จำนวนวันต้องมากกว่า 0 ไม่เกิน ${LEAVE_CARRY_CREDIT_LIMITS.maxDays} วัน และเพิ่มทีละครึ่งวัน`,
    reason: `กรุณาระบุเหตุผล ${LEAVE_CARRY_CREDIT_LIMITS.reasonMinLength}–${LEAVE_CARRY_CREDIT_LIMITS.reasonMaxLength} ตัวอักษร`,
    correctionReason: `กรุณาระบุเหตุผลการแก้ไข ${LEAVE_CARRY_CREDIT_LIMITS.correctionReasonMinLength}–${LEAVE_CARRY_CREDIT_LIMITS.correctionReasonMaxLength} ตัวอักษร`,
    carryCreditId: "รายการยอดลาสะสมเดิมไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่",
    invalidBody: "ข้อมูลที่ส่งมาไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่",
    outdatedPage: "หน้านี้เป็นรุ่นเก่า กรุณารีเฟรชหน้าแล้วลองใหม่",
});

export function isHalfDayStep(days: number): boolean {
    return Number.isSafeInteger(days * 2);
}

export const leaveCarryCreditDaysSchema = z
    .number({ error: LEAVE_CARRY_CREDIT_MESSAGES.days })
    .positive({ error: LEAVE_CARRY_CREDIT_MESSAGES.days })
    .max(LEAVE_CARRY_CREDIT_LIMITS.maxDays, { error: LEAVE_CARRY_CREDIT_MESSAGES.days })
    .refine(isHalfDayStep, { error: LEAVE_CARRY_CREDIT_MESSAGES.days });

export const leaveCarryCreditLeaveTypeSchema = z.enum(CARRY_CREDIT_LEAVE_TYPES, {
    error: LEAVE_CARRY_CREDIT_MESSAGES.leaveType,
});

const employeeIdSchema = z
    .number({ error: LEAVE_CARRY_CREDIT_MESSAGES.employeeRequired })
    .int({ error: LEAVE_CARRY_CREDIT_MESSAGES.employeeRequired })
    .positive({ error: LEAVE_CARRY_CREDIT_MESSAGES.employeeRequired });

const reasonSchema = z
    .string({ error: LEAVE_CARRY_CREDIT_MESSAGES.reason })
    .trim()
    .min(LEAVE_CARRY_CREDIT_LIMITS.reasonMinLength, { error: LEAVE_CARRY_CREDIT_MESSAGES.reason })
    .max(LEAVE_CARRY_CREDIT_LIMITS.reasonMaxLength, { error: LEAVE_CARRY_CREDIT_MESSAGES.reason });

const correctionReasonSchema = z
    .string({ error: LEAVE_CARRY_CREDIT_MESSAGES.correctionReason })
    .trim()
    .min(LEAVE_CARRY_CREDIT_LIMITS.correctionReasonMinLength, {
        error: LEAVE_CARRY_CREDIT_MESSAGES.correctionReason,
    })
    .max(LEAVE_CARRY_CREDIT_LIMITS.correctionReasonMaxLength, {
        error: LEAVE_CARRY_CREDIT_MESSAGES.correctionReason,
    });

/** Messages of the object itself. The fields keep their own. */
const OBJECT_ERROR = {
    error: (issue: { code?: string }): string | undefined => {
        if (issue.code === "unrecognized_keys") return LEAVE_CARRY_CREDIT_MESSAGES.outdatedPage;
        if (issue.code === "invalid_type") return LEAVE_CARRY_CREDIT_MESSAGES.invalidBody;
        return undefined;
    },
};

/** The year and actor are never client input: the server derives both. */
export const leaveCarryCreditGrantSchema = z.strictObject({
    employeeId: employeeIdSchema,
    leaveType: leaveCarryCreditLeaveTypeSchema,
    days: leaveCarryCreditDaysSchema,
    reason: reasonSchema,
}, OBJECT_ERROR);

export const leaveCarryCreditUpdateSchema = z.strictObject({
    carryCreditId: z
        .string({ error: LEAVE_CARRY_CREDIT_MESSAGES.carryCreditId })
        .trim()
        .min(1, { error: LEAVE_CARRY_CREDIT_MESSAGES.carryCreditId })
        .max(LEAVE_CARRY_CREDIT_LIMITS.carryCreditIdMaxLength, {
            error: LEAVE_CARRY_CREDIT_MESSAGES.carryCreditId,
        }),
    days: leaveCarryCreditDaysSchema,
    reason: reasonSchema,
    correctionReason: correctionReasonSchema,
}, OBJECT_ERROR);

/** Query-string preview input; numbers arrive as strings. */
export const leaveCarryCreditPreviewQuerySchema = z.strictObject({
    employeeId: z.coerce.number().pipe(employeeIdSchema),
    leaveType: leaveCarryCreditLeaveTypeSchema,
    days: z.coerce.number().pipe(leaveCarryCreditDaysSchema),
}, OBJECT_ERROR);

export type LeaveCarryCreditGrantInput = z.infer<typeof leaveCarryCreditGrantSchema>;
export type LeaveCarryCreditUpdateInput = z.infer<typeof leaveCarryCreditUpdateSchema>;
export type LeaveCarryCreditPreviewQuery = z.infer<typeof leaveCarryCreditPreviewQuerySchema>;
