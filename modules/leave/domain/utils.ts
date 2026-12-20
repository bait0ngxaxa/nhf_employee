import {
    addCalendarDays,
    compareBusinessDates,
    getBusinessDayOfWeek,
    getCalendarDaysDifference,
    isValidDateOnly,
    toUtcDate,
    toDateOnlyString,
    type BusinessDateInput,
} from "@/modules/leave/domain/business-date";
import { getLeaveYearFromDateValue } from "./quota-year";

export type LeavePeriodValue = "FULL_DAY" | "MORNING" | "AFTERNOON";

interface LeaveOccupancy {
    startDate: BusinessDateInput;
    endDate: BusinessDateInput;
    period: LeavePeriodValue;
    publicDates: ReadonlySet<string>;
}

export function doLeaveRequestsOverlap(
    existing: LeaveOccupancy,
    requested: LeaveOccupancy,
): boolean {
    if (
        compareBusinessDates(existing.startDate, requested.endDate) > 0
        || compareBusinessDates(existing.endDate, requested.startDate) < 0
    ) {
        return false;
    }
    if (existing.period !== "FULL_DAY" && requested.period !== "FULL_DAY" && existing.period !== requested.period) return false;
    let date = compareBusinessDates(existing.startDate, requested.startDate) > 0 ? existing.startDate : requested.startDate;
    while (compareBusinessDates(date, existing.endDate) <= 0 && compareBusinessDates(date, requested.endDate) <= 0) {
        if (isWorkingDay(date, existing.publicDates) && isWorkingDay(date, requested.publicDates)) return true;
        date = addCalendarDays(date, 1);
    }
    return false;
}

export const EMERGENCY_BACKDATE_LIMIT_DAYS = 7;

export type { BusinessDateInput } from "@/modules/leave/domain/business-date";

export type LeaveDateRangeIssue = "invalid" | "reversed" | "cross-year";

export function getLeaveDateRangeIssue(
    startDate: string,
    endDate: string,
): LeaveDateRangeIssue | null {
    if (!isValidDateOnly(startDate) || !isValidDateOnly(endDate)) {
        return "invalid";
    }
    if (compareBusinessDates(endDate, startDate) < 0) {
        return "reversed";
    }
    if (getLeaveYearFromDateValue(startDate) !== getLeaveYearFromDateValue(endDate)) {
        return "cross-year";
    }
    return null;
}

export interface LeaveDurationBreakdown {
    calendarDays: number;
    weekendDays: number;
    workingDays: number;
    publicHolidayDays: number;
    durationHalfDays: number;
    workingDates: string[];
    requestedDays: number;
}

export type LeaveSelectionResult =
    | { valid: true; breakdown: LeaveDurationBreakdown }
    | { valid: false; issue: LeaveDateRangeIssue | "calendar" | "public-holiday" | "half-day-multi-date" | "weekend-single" | "weekend-start" | "weekend-end" | "weekend-both" | "no-working-days"; message: string };

export function evaluateLeaveSelection(
    startDate: string,
    endDate: string,
    period: LeavePeriodValue,
    publicDates: ReadonlySet<string> | null,
): LeaveSelectionResult {
    const rangeIssue = getLeaveDateRangeIssue(startDate, endDate);
    if (rangeIssue) {
        const messages = {
            invalid: "กรุณาระบุวันที่ลาให้ถูกต้อง",
            reversed: "วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น",
            "cross-year": "ไม่สามารถลาข้ามปีได้ กรุณาแยกคำขอเป็นคนละปี",
        };
        return { valid: false, issue: rangeIssue, message: messages[rangeIssue] };
    }
    if (period !== "FULL_DAY" && startDate !== endDate) {
        return { valid: false, issue: "half-day-multi-date", message: "การลาครึ่งวันต้องเลือกวันลาเพียงวันเดียว" };
    }
    if (!publicDates) return { valid: false, issue: "calendar", message: "กรุณารอข้อมูลวันหยุด หรือโหลดปฏิทินอีกครั้ง" };
    const workingDates: string[] = [];
    let publicHolidayDays = 0;
    const calendarDays = getCalendarDaysDifference(endDate, startDate) + 1;
    for (let i = 0; i < calendarDays; i++) {
        const date = toDateOnlyString(addCalendarDays(startDate, i));
        if (!isWeekday(date)) continue;
        if (publicDates.has(date)) publicHolidayDays++;
        else workingDates.push(date);
    }
    const workingDays = workingDates.length;
    const startWeekend = !isWeekday(startDate);
    const endWeekend = !isWeekday(endDate);
    if ((!startWeekend && publicDates.has(startDate)) || (!endWeekend && publicDates.has(endDate))) {
        const label = startDate === endDate ? "วันที่ลา" : publicDates.has(startDate) && !startWeekend ? "วันเริ่มต้น" : "วันสิ้นสุด";
        return { valid: false, issue: "public-holiday", message: label + "ตรงกับวันหยุดนักขัตฤกษ์ กรุณาเลือกวันทำงาน" };
    }
    if (startDate === endDate && startWeekend) {
        return { valid: false, issue: "weekend-single", message: "วันที่ลาเป็นวันเสาร์หรือวันอาทิตย์ กรุณาเลือกวันทำงาน" };
    }
    if (workingDays === 0) {
        return { valid: false, issue: "no-working-days", message: "ช่วงวันที่เลือกไม่มีวันทำงาน กรุณาเลือกวันใหม่" };
    }
    if (startWeekend && endWeekend) {
        return { valid: false, issue: "weekend-both", message: "วันเริ่มต้นและวันสิ้นสุดเป็นวันเสาร์หรือวันอาทิตย์ กรุณาเลือกวันทำงาน" };
    }
    if (startWeekend || endWeekend) {
        return {
            valid: false,
            issue: startWeekend ? "weekend-start" : "weekend-end",
            message: startWeekend ? "วันเริ่มต้นเป็นวันเสาร์หรือวันอาทิตย์ กรุณาเลือกวันทำงาน" : "วันสิ้นสุดเป็นวันเสาร์หรือวันอาทิตย์ กรุณาเลือกวันทำงาน",
        };
    }
    const durationHalfDays = period === "FULL_DAY" ? workingDays * 2 : 1;
    return {
        valid: true,
        breakdown: {
            calendarDays,
            weekendDays: calendarDays - workingDays - publicHolidayDays,
            publicHolidayDays, workingDates, durationHalfDays,
            workingDays,
            requestedDays: durationHalfDays / 2,
        },
    };
}

export function getStartOfDay(date: BusinessDateInput): Date {
    return toUtcDate(date);
}

export function isWorkingDay(date: BusinessDateInput, publicDates: ReadonlySet<string>): boolean {
    return isWeekday(date) && !publicDates.has(toDateOnlyString(date));
}

export function isWeekday(date: BusinessDateInput): boolean {
    const dayOfWeek = getBusinessDayOfWeek(date);
    return dayOfWeek !== 0 && dayOfWeek !== 6;
}

export function isPastDate(
    date: BusinessDateInput,
    today: BusinessDateInput = new Date(),
): boolean {
    return compareBusinessDates(date, today) < 0;
}

export function isBeforeLeaveStart(
    date: BusinessDateInput,
    today: BusinessDateInput = new Date(),
): boolean {
    return compareBusinessDates(date, today) > 0;
}

export function isAfterLeaveEnd(
    endDate: BusinessDateInput,
    today: BusinessDateInput = new Date(),
): boolean {
    return compareBusinessDates(today, endDate) > 0;
}

export function getCalendarDaysAgo(
    date: BusinessDateInput,
    today: BusinessDateInput = new Date(),
): number {
    return getCalendarDaysDifference(today, date);
}

export function isWithinEmergencyBackdateWindow(
    date: BusinessDateInput,
    today: BusinessDateInput = new Date(),
): boolean {
    const daysAgo = getCalendarDaysAgo(date, today);
    return daysAgo >= 1 && daysAgo <= EMERGENCY_BACKDATE_LIMIT_DAYS;
}
