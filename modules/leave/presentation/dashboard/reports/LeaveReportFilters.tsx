"use client";

import type { ReactElement } from "react";

import { cn } from "@/lib/ui/utils";
import type { LeaveReportView } from "../../../domain/analytics-response";
import { getLeaveTypeLabel } from "../../../application/notifications/notification-format";
import { getCurrentLeaveYear } from "../../../domain/quota-year";
import { LEAVE_REPORT_TYPES, LEAVE_REPORT_VIEW_LABELS, THAI_MONTHS } from "./leaveReportLabels";

const selectClass = "h-11 w-full min-w-0 rounded-md border border-input bg-surface-raised px-3 text-sm text-content-strong focus-visible:outline-2 focus-visible:outline-ring";
const labelClass = "space-y-2 text-sm text-content-secondary";

export function initialLeaveReportFilters(): string {
    return new URLSearchParams({ year: String(getCurrentLeaveYear()), fromMonth: "1", toMonth: "12" }).toString();
}

/** Reads the non-empty values of a filter form into query parameters. */
export function readLeaveReportFilterForm(form: HTMLFormElement): URLSearchParams {
    const next = new URLSearchParams();
    for (const [key, value] of new FormData(form)) {
        if (typeof value === "string" && value.trim()) next.set(key, value.trim());
    }
    return next;
}

export function withoutDepartment(filters: string): string {
    const next = new URLSearchParams(filters);
    next.delete("departmentId");
    return next.toString();
}

export function LeaveReportViewSwitch({
    value,
    onChange,
}: {
    value: LeaveReportView;
    onChange: (view: LeaveReportView) => void;
}): ReactElement {
    return (
        <div role="radiogroup" aria-label="ขอบเขตรายงาน" className="inline-flex rounded-lg border border-border-subtle bg-surface-subtle p-1">
            {(["assigned", "organization"] as const).map((view) => {
                const checked = value === view;
                return (
                    <button
                        key={view}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        onClick={() => onChange(view)}
                        className={cn(
                            "min-h-11 rounded-md px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                            checked
                                ? "bg-surface-raised text-module-leave-strong shadow-sm"
                                : "text-content-secondary hover:text-content-strong",
                        )}
                    >
                        {LEAVE_REPORT_VIEW_LABELS[view]}
                    </button>
                );
            })}
        </div>
    );
}

export function LeaveReportFilterFields({
    current,
    years,
    departments,
    showDepartment,
}: {
    current: URLSearchParams;
    years: readonly number[];
    departments: readonly { id: number; name: string }[];
    showDepartment: boolean;
}): ReactElement {
    const selectedYear = current.get("year") ?? String(getCurrentLeaveYear());
    // The selected year is always an option, so the control never shows a different year than the query.
    const yearOptions = Array.from(new Set([...years, Number(selectedYear)])).sort((left, right) => right - left);
    return (
        <div className={cn("grid gap-4 sm:grid-cols-2", showDepartment ? "xl:grid-cols-5" : "xl:grid-cols-4")}>
            <label className={labelClass}>
                <span>ปีการลา</span>
                <select name="year" defaultValue={selectedYear} className={selectClass}>
                    {yearOptions.map((year) => <option key={year} value={year}>{year}</option>)}
                </select>
            </label>
            <label className={labelClass}>
                <span>ตั้งแต่เดือน</span>
                <select name="fromMonth" defaultValue={current.get("fromMonth") ?? "1"} className={selectClass}>
                    {THAI_MONTHS.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}
                </select>
            </label>
            <label className={labelClass}>
                <span>ถึงเดือน</span>
                <select name="toMonth" defaultValue={current.get("toMonth") ?? "12"} className={selectClass}>
                    {THAI_MONTHS.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}
                </select>
            </label>
            <label className={labelClass}>
                <span>ประเภทการลา</span>
                <select name="leaveType" defaultValue={current.get("leaveType") ?? ""} className={selectClass}>
                    <option value="">ทุกประเภท</option>
                    {LEAVE_REPORT_TYPES.map((type) => <option key={type} value={type}>{getLeaveTypeLabel(type)}</option>)}
                </select>
            </label>
            {showDepartment ? (
                <label className={labelClass}>
                    <span>แผนก</span>
                    <select name="departmentId" defaultValue={current.get("departmentId") ?? ""} className={selectClass}>
                        <option value="">ทุกแผนก</option>
                        {departments.map((department) => (
                            <option key={department.id} value={department.id}>{department.name}</option>
                        ))}
                    </select>
                </label>
            ) : null}
        </div>
    );
}
