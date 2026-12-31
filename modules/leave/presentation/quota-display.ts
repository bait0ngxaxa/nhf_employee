import { getLeaveTypeLabel } from "../application/notifications/notification-format";
import { MAX_VACATION_ENTITLEMENT_DAYS } from "../domain/constants";
import { formatBuddhistYear } from "./holiday-display";
import type { LeaveQuotaSummary, LeaveTypeValue } from "./types";

export type LeaveQuotaAmounts = Pick<
    LeaveQuotaSummary,
    "carryBalanceDays" | "carryCreditDays" | "effectiveTotalDays" | "remainingDays"
>;

export interface LeaveQuotaLine {
    text: string;
    tone: "neutral" | "danger";
}

export interface LeaveQuotaDescription {
    typeLabel: string;
    /** Days left; null when the entitlement is exceeded and `overText` takes its place. */
    remainingDays: number | null;
    overText: string | null;
    /** What follows the number: "วัน จาก 30 วัน", or null when there is nothing to say. */
    totalText: string | null;
    /** Share of the entitlement that is left, 0–100. */
    remainingPercent: number;
    lines: LeaveQuotaLine[];
}

const NO_QUOTA: LeaveQuotaAmounts = {
    carryBalanceDays: 0,
    carryCreditDays: 0,
    effectiveTotalDays: 0,
    remainingDays: 0,
};

/** The year comes from the rows, so the heading never disagrees with the numbers. */
export function getLeaveQuotaHeading(quotas: readonly Pick<LeaveQuotaSummary, "year">[]): string {
    const year = quotas[0]?.year;
    return year === undefined ? "วันลาคงเหลือ" : `วันลาคงเหลือ ปี ${formatBuddhistYear(year)}`;
}

/** The one place that decides what a quota says, for the Dashboard and LIFF. */
export function describeLeaveQuota(
    leaveType: LeaveTypeValue,
    quota: LeaveQuotaAmounts = NO_QUOTA,
): LeaveQuotaDescription {
    const { effectiveTotalDays, remainingDays } = quota;
    const isOver = remainingDays < 0;
    const entitlement = effectiveTotalDays > 0 ? `จาก ${effectiveTotalDays} วัน` : null;
    const lines = describeCarry(quota);
    if (leaveType === "VACATION" && effectiveTotalDays === MAX_VACATION_ENTITLEMENT_DAYS) {
        lines.push({ text: `ครบเพดาน ${MAX_VACATION_ENTITLEMENT_DAYS} วันต่อปี`, tone: "neutral" });
    }

    return {
        typeLabel: getLeaveTypeLabel(leaveType),
        remainingDays: isOver ? null : remainingDays,
        overText: isOver ? `เกินสิทธิ์ ${-remainingDays} วัน` : null,
        totalText: isOver ? entitlement : ["วัน", entitlement].filter(Boolean).join(" "),
        remainingPercent: effectiveTotalDays > 0
            ? Math.min(100, Math.max(0, (remainingDays / effectiveTotalDays) * 100))
            : 0,
        lines,
    };
}

function describeCarry({ carryBalanceDays: carry, carryCreditDays: credit }: LeaveQuotaAmounts): LeaveQuotaLine[] {
    if (credit > 0 && credit === carry) {
        return [{ text: `รวมยอดสะสมเดิม ${credit} วัน`, tone: "neutral" }];
    }
    if (credit > 0) {
        return [
            {
                text: `${carry < 0 ? "ยอดเกินสิทธิ์ยกมา" : "ยอดยกมา"} ${formatSignedDays(carry)} วัน`,
                tone: carry < 0 ? "danger" : "neutral",
            },
            { text: `รวมยอดลาสะสมเดิม ${formatSignedDays(credit)} วัน`, tone: "neutral" },
        ];
    }
    if (carry < 0) return [{ text: `หักวันที่ใช้เกินจากปีก่อน ${-carry} วัน`, tone: "danger" }];
    if (carry > 0) return [{ text: `รวมยกมาจากปีก่อน ${carry} วัน`, tone: "neutral" }];
    return [];
}

function formatSignedDays(days: number): string {
    return days > 0 ? `+${days}` : String(days);
}
