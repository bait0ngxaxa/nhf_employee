import type { ReactElement } from "react";

import { cn } from "@/lib/ui/utils";
import { ALL_LEAVE_TYPES } from "../../domain/constants";
import { LeaveQuotaBar } from "../LeaveQuotaBar";
import { describeLeaveQuota } from "../quota-display";
import type { LiffLeaveQuotaSummary } from "../types";

interface LiffLeaveQuotaCardsProps {
    quotas: LiffLeaveQuotaSummary[];
}

export function LiffLeaveQuotaCards({ quotas }: LiffLeaveQuotaCardsProps): ReactElement {
    const descriptions = ALL_LEAVE_TYPES.map((type) =>
        describeLeaveQuota(type, quotas.find((quota) => quota.leaveType === type)));
    const lines = descriptions.flatMap(({ typeLabel, lines: typeLines }) =>
        typeLines.map((line) => ({ ...line, text: `${typeLabel}${line.text}` })));

    return (
        <div className="space-y-2">
            <ul
                aria-label="วันลาคงเหลือแต่ละประเภท"
                className="grid grid-cols-3 divide-x divide-border-subtle rounded-xl border border-border-subtle bg-surface-raised"
            >
                {descriptions.map((quota) => (
                    <li key={quota.typeLabel} className="flex min-w-0 flex-col px-2.5 py-3">
                        <p className="text-sm/5 font-medium text-content-body">{quota.typeLabel}</p>
                        <p className="mb-2 text-xs/5 text-content-secondary">
                            {quota.overText === null ? (
                                <span className="block text-3xl/10 font-bold tracking-tight tabular-nums text-content-heading">
                                    {quota.remainingDays}
                                </span>
                            ) : (
                                <span className="flex min-h-10 items-center text-sm/5 font-bold tabular-nums text-status-danger-strong">
                                    {quota.overText}
                                </span>
                            )}{" "}
                            {quota.totalText}
                        </p>
                        <div className="mt-auto">
                            <LeaveQuotaBar remainingPercent={quota.remainingPercent} />
                        </div>
                    </li>
                ))}
            </ul>
            {lines.length > 0 ? (
                <ul className="space-y-0.5">
                    {lines.map((line) => (
                        <li
                            key={line.text}
                            className={cn(
                                "text-sm/6",
                                line.tone === "danger" ? "text-status-danger-strong" : "text-content-secondary",
                            )}
                        >
                            {line.text}
                        </li>
                    ))}
                </ul>
            ) : null}
        </div>
    );
}
