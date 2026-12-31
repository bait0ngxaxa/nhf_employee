import type { ReactElement } from "react";

import { cn } from "@/lib/ui/utils";
import type { LeaveQuotaBalance } from "../hooks/useLeaveProfile";
import { LeaveQuotaBar } from "../../LeaveQuotaBar";
import { describeLeaveQuota, type LeaveQuotaDescription } from "../../quota-display";

interface LeaveQuotaCardsProps {
    sickQuota: LeaveQuotaBalance;
    personalQuota: LeaveQuotaBalance;
    vacationQuota: LeaveQuotaBalance;
}

/** Three columns or one stack, never two and one. */
export function LeaveQuotaCards({ sickQuota, personalQuota, vacationQuota }: LeaveQuotaCardsProps): ReactElement {
    return (
        <div className="@container">
            <ul
                aria-label="วันลาคงเหลือแต่ละประเภท"
                className="grid divide-y divide-border-subtle rounded-xl border border-border-subtle bg-surface-raised @2xl:grid-cols-3 @2xl:divide-x @2xl:divide-y-0"
            >
                <QuotaColumn quota={describeLeaveQuota("SICK", sickQuota)} />
                <QuotaColumn quota={describeLeaveQuota("PERSONAL", personalQuota)} />
                <QuotaColumn quota={describeLeaveQuota("VACATION", vacationQuota)} />
            </ul>
        </div>
    );
}

function QuotaColumn({ quota }: { quota: LeaveQuotaDescription }): ReactElement {
    return (
        <li className="min-w-0 p-5">
            <p className="text-sm/6 font-medium text-content-body">{quota.typeLabel}</p>
            <p className="mb-2 flex min-h-10 flex-wrap items-baseline gap-x-2 text-sm/6 text-content-secondary">
                {quota.overText === null ? (
                    <span className="text-4xl/10 font-bold tracking-tight tabular-nums text-content-heading">
                        {quota.remainingDays}
                    </span>
                ) : (
                    <span className="text-2xl/10 font-bold tracking-tight tabular-nums text-status-danger-strong">
                        {quota.overText}
                    </span>
                )}{" "}
                {quota.totalText}
            </p>
            <LeaveQuotaBar remainingPercent={quota.remainingPercent} />
            {quota.lines.map((line) => (
                <p
                    key={line.text}
                    className={cn(
                        "mt-2 text-sm/5",
                        line.tone === "danger" ? "text-status-danger-strong" : "text-content-secondary",
                    )}
                >
                    {line.text}
                </p>
            ))}
        </li>
    );
}
