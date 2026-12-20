import type { ReactElement } from "react";
import type { LeavePeriodValue } from "./types";

// History projections carry the stored net duration, without historical calendar events.
export function LeaveStoredDurationExplanation({ startDate, endDate, period }: {
    startDate: string;
    endDate: string;
    period: LeavePeriodValue;
    durationDays: number;
}): ReactElement | null {
    if (period !== "FULL_DAY" || startDate === endDate) return null;
    return <p className="mt-1 text-xs leading-5 text-content-secondary">จำนวนวันลาสุทธิตามปฏิทิน ณ วันที่ยื่นคำขอ</p>;
}
