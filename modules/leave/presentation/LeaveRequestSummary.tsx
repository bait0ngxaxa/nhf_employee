import type { ReactElement } from "react";
import { CalendarDays } from "lucide-react";

import { cn } from "@/lib/ui/utils";
import type { LeaveDurationBreakdown } from "../domain/utils";
import type { LeaveRequestValues } from "../schemas/leave";
import { formatLeaveDateRange, formatLeaveDays, getLeavePeriodLabel, getLeaveTypeLabel } from "./liff/leave-format";

export interface LeaveRequestSummaryProps {
    leaveType: LeaveRequestValues["leaveType"];
    startDate: string;
    endDate: string;
    period: LeaveRequestValues["period"];
    breakdown: LeaveDurationBreakdown;
    remainingQuota: number | null;
    projectedRemainingQuota: number | null;
    overQuotaDays: number | null;
    isBackdated: boolean;
}

const CHIP_CLASS_NAME = "whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold leading-5";
const WARNING_CHIP_CLASS_NAME = cn(CHIP_CLASS_NAME, "border-status-warning-border bg-status-warning-surface text-status-warning-foreground");

/** The one module-tinted surface on this screen: it carries the number the employee came to check. */
export function LeaveRequestSummary({
    leaveType,
    startDate,
    endDate,
    period,
    breakdown,
    remainingQuota,
    projectedRemainingQuota,
    overQuotaDays,
    isBackdated,
}: LeaveRequestSummaryProps): ReactElement {
    const typeLabel = getLeaveTypeLabel(leaveType);
    const periodLabel = getLeavePeriodLabel(period);

    return (
        <section
            aria-label="สรุปคำขอลา"
            className="flex flex-wrap gap-x-6 gap-y-4 rounded-xl border border-module-leave-border bg-module-leave-badge-surface p-4 sm:p-5"
        >
            <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-2.5">
                <div className="flex flex-wrap gap-1.5">
                    <span className={cn(CHIP_CLASS_NAME, "border-module-leave-border bg-module-leave-badge-surface-strong text-module-leave-badge-foreground")}>
                        {typeLabel}
                    </span>
                    {overQuotaDays !== null && overQuotaDays > 0 ? (
                        <span className={WARNING_CHIP_CLASS_NAME}>เกินสิทธิ์ {formatLeaveDays(overQuotaDays)} วัน</span>
                    ) : null}
                    {isBackdated ? <span className={WARNING_CHIP_CLASS_NAME}>ลาย้อนหลัง</span> : null}
                </div>
                <dl>
                    <dt className="text-sm font-semibold text-module-leave-strong">วันลาสุทธิที่ใช้สิทธิ์</dt>
                    <dd className="flex flex-wrap items-baseline gap-x-2 text-content-heading">
                        <span className="text-5xl font-bold tabular-nums leading-tight">{formatLeaveDays(breakdown.requestedDays)}</span>
                        {" "}
                        <span className="text-xl font-bold">วัน</span>
                        {" "}
                        <span className="text-sm text-content-secondary">
                            {period === "FULL_DAY" ? `จาก ${breakdown.calendarDays} วันตามปฏิทิน` : periodLabel}
                        </span>
                    </dd>
                </dl>
                <p className="flex items-start gap-2 text-base font-semibold text-content-heading">
                    <CalendarDays className="mt-1 size-4.5 shrink-0 text-module-leave-icon" aria-hidden="true" />
                    <span className="min-w-0">{formatLeaveDateRange(startDate, endDate)} · {periodLabel}</span>
                </p>
            </div>
            <QuotaImpact
                typeLabel={typeLabel}
                netDays={breakdown.requestedDays}
                before={remainingQuota}
                after={projectedRemainingQuota}
                overDays={overQuotaDays ?? 0}
            />
        </section>
    );
}

function QuotaImpact({ typeLabel, netDays, before, after, overDays }: {
    typeLabel: string;
    netDays: number;
    before: number | null;
    after: number | null;
    overDays: number;
}): ReactElement {
    return (
        <div className="flex min-w-0 flex-[1_1_14rem] flex-col justify-center gap-2 rounded-lg border border-border-subtle bg-surface-raised p-3.5">
            <p className="text-sm font-semibold text-content-secondary">ยอด{typeLabel}คงเหลือ</p>
            {before === null || after === null ? (
                <div className="text-sm leading-6 text-content-heading">
                    <p>{before === null ? "ไม่ทราบยอดคงเหลือของปีที่เลือก" : `${formatLeaveDays(before)} วัน`}</p>
                    <p className="text-content-muted">หลังอนุมัติ: ยังคำนวณไม่ได้</p>
                </div>
            ) : (
                <>
                    <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
                        <span className="text-xl font-bold text-content-body">{formatLeaveDays(before)}</span>
                        {" "}
                        <span aria-hidden="true" className="text-content-muted">→</span>
                        <span className="sr-only">วัน เหลือ</span>
                        {" "}
                        <span className={cn("text-xl font-bold", after < 0 ? "text-status-warning-foreground" : "text-content-heading")}>
                            {formatLeaveDays(after)} วัน
                        </span>
                        {" "}
                        <span className="text-sm text-content-muted">หลังอนุมัติ</span>
                    </p>
                    <QuotaBar after={after} netDays={netDays} overDays={overDays} />
                    <p className="text-xs leading-5 text-content-muted">
                        {overDays > 0
                            ? `ใช้สิทธิ์ที่เหลือ ${formatLeaveDays(Math.max(0, before))} วัน + เกินสิทธิ์ ${formatLeaveDays(overDays)} วัน`
                            : `ใช้ ${formatLeaveDays(netDays)} จาก ${formatLeaveDays(before)} วัน · ยอดประมาณการ ตัดจริงเมื่ออนุมัติ`}
                    </p>
                </>
            )}
        </div>
    );
}

/** Decorative: the text around it states the same amounts. */
function QuotaBar({ after, netDays, overDays }: { after: number; netDays: number; overDays: number }): ReactElement {
    const segments = [
        { key: "remaining", days: Math.max(0, after), className: "bg-border-strong" },
        { key: "used", days: Math.max(0, netDays - overDays), className: "bg-module-leave-icon" },
        { key: "over", days: overDays, className: "bg-[repeating-linear-gradient(135deg,var(--status-warning-icon)_0_4px,var(--status-warning-solid)_4px_8px)]" },
    ];
    return (
        <div aria-hidden="true" data-testid="leave-quota-bar" className="flex h-2 overflow-hidden rounded-full bg-surface-muted">
            {segments.map(({ key, days, className }) => days > 0
                ? <span key={key} data-segment={key} className={className} style={{ flexGrow: days, flexBasis: 0 }} /> : null)}
        </div>
    );
}
