"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import { Info, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/state";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/ui/utils";
import type { LeaveAnalyticsResponse, LeaveReportView } from "../../../domain/analytics-response";
import { getLeaveTypeLabel } from "../../../application/notifications/notification-format";
import { getCurrentLeaveYear } from "../../../domain/quota-year";
import type { LeaveReportScopeAvailability } from "../../../application/types";
import { LEAVE_THEME_BUTTON_CLASS } from "../leaveTheme";
import { useLeaveReportAnalytics } from "./useLeaveReportAnalytics";
import {
    LeaveDepartmentChart,
    LeaveMonthlyChart,
    LeaveTopEmployeesChart,
    LeaveTypeShareChart,
} from "./LeaveReportCharts";
import { LeaveReportBalances } from "./LeaveReportBalances";
import { LeaveReportDetail } from "./LeaveReportDetail";
import {
    formatMonthRange,
    formatReportDays,
    LEAVE_REPORT_TYPES,
    LEAVE_REPORT_VIEW_LABELS,
    THAI_MONTHS,
} from "./leaveReportLabels";

const selectClass = "h-11 w-full min-w-0 rounded-md border border-input bg-surface-raised px-3 text-sm text-content-strong focus-visible:outline-2 focus-visible:outline-ring";
const labelClass = "space-y-2 text-sm text-content-secondary";

export function getDefaultLeaveReportView(availability: LeaveReportScopeAvailability): LeaveReportView {
    return availability.organization ? "organization" : "assigned";
}

function initialFilters(): string {
    return new URLSearchParams({ year: String(getCurrentLeaveYear()), fromMonth: "1", toMonth: "12" }).toString();
}

function ViewSwitch({ value, onChange }: { value: LeaveReportView; onChange: (view: LeaveReportView) => void }): ReactElement {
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

function KpiGrid({ data }: { data: LeaveAnalyticsResponse }): ReactElement {
    const { kpis } = data;
    const items: readonly { label: string; value: string; note: string }[] = [
        { label: "วันลาที่ใช้", value: `${formatReportDays(kpis.usedDays)} วัน`, note: "อนุมัติแล้วและรอยืนยันยกเลิก เฉพาะวันที่อยู่ในช่วงเดือนที่เลือก" },
        { label: "พนักงานที่ลา", value: `${kpis.employeesOnLeave.toLocaleString("th-TH")} คน`, note: "มีวันลาที่ใช้มากกว่า 0 ในช่วงที่เลือก" },
        { label: "เฉลี่ยต่อคน", value: `${formatReportDays(kpis.averageDaysPerEmployee)} วัน`, note: `หารด้วยพนักงานที่ทำงานอยู่ปัจจุบัน ${kpis.headcount.toLocaleString("th-TH")} คน ไม่ใช่จำนวนในอดีต` },
        { label: "รออนุมัติ", value: `${kpis.pendingCount.toLocaleString("th-TH")} คำขอ`, note: `${formatReportDays(kpis.pendingDays)} วันในช่วงที่เลือก` },
        { label: "ไม่อนุมัติ / ยกเลิก", value: `${kpis.inactiveCount.toLocaleString("th-TH")} คำขอ`, note: "ไม่อนุมัติ ยกเลิก และยกเลิกหลังอนุมัติ" },
        { label: "ไม่ได้ใช้วันลา", value: `${kpis.notTakenCount.toLocaleString("th-TH")} คำขอ`, note: "ผู้อนุมัติยืนยันแล้วว่าไม่ได้ลาจริง" },
        { label: "วันเกินสิทธิ์", value: `${formatReportDays(kpis.overQuotaDays)} วัน`, note: "จากคำขอที่อนุมัติแล้วในช่วงที่เลือก" },
        { label: "พักร้อนคงเหลือรวม", value: `${formatReportDays(kpis.vacationRemainingDays)} วัน`, note: "ทั้งปีการลา ยกยอดได้ไม่มีเพดาน จึงใช้ดูภาระวันลาสะสม" },
    ];
    return (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {items.map((item) => (
                <div key={item.label} className="min-w-0 rounded-2xl border border-border-subtle bg-surface-raised p-3 sm:p-4">
                    <dt className="text-sm font-medium text-content-secondary">{item.label}</dt>
                    <dd className="mt-2 text-xl font-bold tabular-nums text-content-strong sm:text-2xl">{item.value}</dd>
                    <dd className="mt-2 text-xs leading-5 text-content-muted">{item.note}</dd>
                </div>
            ))}
        </dl>
    );
}

function AnalyticsSkeleton(): ReactElement {
    return (
        <div role="status" aria-live="polite" aria-busy="true" aria-label="กำลังโหลดรายงานการลา" className="space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {Array.from({ length: 8 }, (_, index) => (
                    <div key={index} className="space-y-3 rounded-2xl border border-border-subtle bg-surface-raised p-4">
                        <Skeleton className="h-4 w-24" />
                        <Skeleton className="h-7 w-28" />
                        <Skeleton className="h-3 w-full" />
                    </div>
                ))}
            </div>
            <Skeleton className="h-80 w-full rounded-2xl" />
            <div className="grid gap-5 lg:grid-cols-2">
                <Skeleton className="h-72 w-full rounded-2xl" />
                <Skeleton className="h-72 w-full rounded-2xl" />
            </div>
        </div>
    );
}

export function LeaveReportAnalytics({ availability }: { availability: LeaveReportScopeAvailability }): ReactElement {
    const canSwitchView = availability.organization;
    const [view, setView] = useState<LeaveReportView>(() => getDefaultLeaveReportView(availability));
    const [filters, setFilters] = useState(initialFilters);
    const [formVersion, setFormVersion] = useState(0);
    const [detail, setDetail] = useState<{ employeeId: number; page: number } | null>(null);

    const params = new URLSearchParams(filters);
    params.set("view", view);
    if (detail) {
        params.set("employeeId", String(detail.employeeId));
        params.set("page", String(detail.page));
    }
    const { data, error, isLoading, isValidating, mutate } = useLeaveReportAnalytics(params);
    const isOrganization = view === "organization";
    const selectedYear = Number(new URLSearchParams(filters).get("year")) || getCurrentLeaveYear();
    const years = data?.options.years.length ? data.options.years : [selectedYear];

    function changeView(next: LeaveReportView): void {
        if (next === view) return;
        const nextFilters = new URLSearchParams(filters);
        nextFilters.delete("departmentId");
        setView(next);
        setDetail(null);
        setFilters(nextFilters.toString());
        setFormVersion((version) => version + 1);
    }

    function applyFilters(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        const next = new URLSearchParams();
        for (const [key, value] of new FormData(event.currentTarget)) {
            if (typeof value === "string" && value.trim()) next.set(key, value.trim());
        }
        setDetail(null);
        setFilters(next.toString());
    }

    function reset(): void {
        setDetail(null);
        setFilters(initialFilters());
        setFormVersion((version) => version + 1);
    }

    const current = new URLSearchParams(filters);

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-xl font-bold text-content-strong">ภาพรวมการลา</h2>
                    <p className="mt-1 text-sm text-content-muted">
                        {isOrganization
                            ? "ข้อมูลการลาของพนักงานทั้งองค์กร"
                            : "คำขอที่ยื่นถึงคุณในฐานะผู้อนุมัติ และยอดคงเหลือของสมาชิกทีมปัจจุบัน"}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    {canSwitchView ? <ViewSwitch value={view} onChange={changeView} /> : null}
                    <Button variant="outline" disabled={isValidating} aria-busy={isValidating} onClick={() => void mutate()}>
                        <RefreshCw className="mr-2 size-4" aria-hidden="true" />รีเฟรชข้อมูล
                    </Button>
                </div>
            </div>

            <form key={`${view}-${formVersion}`} onSubmit={applyFilters} className="rounded-2xl border border-border-subtle bg-surface-raised p-5" aria-label="ตัวกรองรายงานการลา">
                <div className={cn("grid gap-4 sm:grid-cols-2", isOrganization ? "xl:grid-cols-5" : "xl:grid-cols-4")}>
                    <label className={labelClass}>
                        <span>ปีการลา</span>
                        <select name="year" defaultValue={current.get("year") ?? String(selectedYear)} className={selectClass}>
                            {years.map((year) => <option key={year} value={year}>{year}</option>)}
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
                    {isOrganization ? (
                        <label className={labelClass}>
                            <span>แผนก</span>
                            <select name="departmentId" defaultValue={current.get("departmentId") ?? ""} className={selectClass}>
                                <option value="">ทุกแผนก</option>
                                {data?.options.departments.map((department) => (
                                    <option key={department.id} value={department.id}>{department.name}</option>
                                ))}
                            </select>
                        </label>
                    ) : null}
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="max-w-prose text-xs leading-5 text-content-muted">
                        นับเฉพาะวันทำงานจันทร์–ศุกร์ตามเวลาไทย · แผนกคือแผนกปัจจุบันของพนักงาน · ไม่แสดงข้อความเหตุผลการลา
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <Button type="submit" disabled={isValidating} className={LEAVE_THEME_BUTTON_CLASS}>ใช้ตัวกรอง</Button>
                        <Button type="button" variant="outline" onClick={reset}>ล้างตัวกรอง</Button>
                    </div>
                </div>
            </form>

            {error ? (
                <ErrorState
                    title="โหลดรายงานการลาไม่สำเร็จ"
                    description={error.message}
                    action={{ label: "ลองใหม่", onClick: () => void mutate() }}
                />
            ) : isLoading || !data ? (
                <AnalyticsSkeleton />
            ) : (
                <>
                    <p className="text-xs text-content-muted" aria-live="polite">
                        {LEAVE_REPORT_VIEW_LABELS[data.view]} · ปี {data.filters.year} · {formatMonthRange(data.filters.fromMonth, data.filters.toMonth)}
                        {data.filters.leaveType ? ` · ${getLeaveTypeLabel(data.filters.leaveType)}` : ""}
                        {" · "}อัปเดตล่าสุด {new Date(data.freshness.generatedAt).toLocaleString("th-TH-u-ca-gregory", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" })}
                    </p>
                    {data.dataQuality.mismatchedRequests > 0 ? (
                        <p role="note" className="flex items-start gap-2 rounded-xl border border-status-info-border bg-status-info-surface p-3 text-sm text-status-info-foreground">
                            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                            มีคำขอข้อมูลเดิม {data.dataQuality.mismatchedRequests.toLocaleString("th-TH")} รายการที่จำนวนวันไม่ตรงกับวันทำงานในช่วงวันที่ ระบบนับวันทั้งหมดไว้ที่เดือนเริ่มลาโดยไม่ตัดวันทิ้ง
                        </p>
                    ) : null}
                    <KpiGrid data={data} />
                    {data.detail ? (
                        <LeaveReportDetail
                            detail={data.detail}
                            onClose={() => setDetail(null)}
                            onPage={(page) => setDetail((previous) => previous ? { ...previous, page } : null)}
                        />
                    ) : null}
                    <LeaveMonthlyChart data={data} />
                    <div className="grid gap-5 lg:grid-cols-2">
                        <LeaveTypeShareChart data={data} />
                        {data.departments ? (
                            <LeaveDepartmentChart rows={data.departments} />
                        ) : (
                            <LeaveTopEmployeesChart rows={data.topEmployees} onSelect={(employeeId) => setDetail({ employeeId, page: 1 })} />
                        )}
                    </div>
                    {data.departments ? (
                        <LeaveTopEmployeesChart rows={data.topEmployees} onSelect={(employeeId) => setDetail({ employeeId, page: 1 })} />
                    ) : null}
                    <LeaveReportBalances rows={data.balances} year={data.filters.year} onSelect={(employeeId) => setDetail({ employeeId, page: 1 })} />
                </>
            )}
        </div>
    );
}
