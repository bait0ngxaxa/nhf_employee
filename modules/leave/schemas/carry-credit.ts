import { z } from "zod";

import { CARRY_CREDIT_LEAVE_TYPES } from "@/modules/leave/domain/carry-credit";

/** Single source of truth for legacy carry credit input bounds (ADR 0004). */
export const LEAVE_CARRY_CREDIT_LIMITS = Object.freeze({
    maxDays: 365,
    reasonMinLength: 5,
    reasonMaxLength: 1000,
    referenceNoMaxLength: 100,
    correctionReasonMinLength: 5,
    correctionReasonMaxLength: 500,
    carryCreditIdMaxLength: 64,
});

export const LEAVE_CARRY_CREDIT_MESSAGES = Object.freeze({
    employeeRequired: "กรุณาเลือกพนักงาน",
    leaveType: "ยอดลาสะสมเดิมใช้ได้เฉพาะลากิจและลาพักร้อน",
    days: `จำนวนวันต้องมากกว่า 0 ไม่เกิน ${LEAVE_CARRY_CREDIT_LIMITS.maxDays} วัน และเพิ่มทีละครึ่งวัน`,
    referenceNo: `กรุณาระบุเลขที่อ้างอิงไม่เกิน ${LEAVE_CARRY_CREDIT_LIMITS.referenceNoMaxLength} ตัวอักษร`,
    reason: `กรุณาระบุเหตุผล ${LEAVE_CARRY_CREDIT_LIMITS.reasonMinLength}–${LEAVE_CARRY_CREDIT_LIMITS.reasonMaxLength} ตัวอักษร`,
    correctionReason: `กรุณาระบุเหตุผลการแก้ไข ${LEAVE_CARRY_CREDIT_LIMITS.correctionReasonMinLength}–${LEAVE_CARRY_CREDIT_LIMITS.correctionReasonMaxLength} ตัวอักษร`,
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

const referenceNoSchema = z
    .string({ error: LEAVE_CARRY_CREDIT_MESSAGES.referenceNo })
    .trim()
    .min(1, { error: LEAVE_CARRY_CREDIT_MESSAGES.referenceNo })
    .max(LEAVE_CARRY_CREDIT_LIMITS.referenceNoMaxLength, {
        error: LEAVE_CARRY_CREDIT_MESSAGES.referenceNo,
    });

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

/** The year and actor are never client input: the server derives both. */
export const leaveCarryCreditGrantSchema = z.strictObject({
    employeeId: employeeIdSchema,
    leaveType: leaveCarryCreditLeaveTypeSchema,
    days: leaveCarryCreditDaysSchema,
    referenceNo: referenceNoSchema,
    reason: reasonSchema,
});

export const leaveCarryCreditUpdateSchema = z.strictObject({
    carryCreditId: z
        .string()
        .trim()
        .min(1)
        .max(LEAVE_CARRY_CREDIT_LIMITS.carryCreditIdMaxLength),
    days: leaveCarryCreditDaysSchema,
    referenceNo: referenceNoSchema,
    reason: reasonSchema,
    correctionReason: correctionReasonSchema,
});

/** Query-string preview input; numbers arrive as strings. */
export const leaveCarryCreditPreviewQuerySchema = z.strictObject({
    employeeId: z.coerce.number().pipe(employeeIdSchema),
    leaveType: leaveCarryCreditLeaveTypeSchema,
    days: z.coerce.number().pipe(leaveCarryCreditDaysSchema),
});

export type LeaveCarryCreditGrantInput = z.infer<typeof leaveCarryCreditGrantSchema>;
export type LeaveCarryCreditUpdateInput = z.infer<typeof leaveCarryCreditUpdateSchema>;
export type LeaveCarryCreditPreviewQuery = z.infer<typeof leaveCarryCreditPreviewQuerySchema>;
