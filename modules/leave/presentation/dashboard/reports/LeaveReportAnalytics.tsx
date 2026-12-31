"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import { Info, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/state";
import { Skeleton } from "@/components/ui/skeleton";
import type { LeaveAnalyticsResponse, LeaveReportView } from "../../../domain/analytics-response";
import { getLeaveTypeLabel } from "../../../application/notifications/notification-format";
import type { LeaveReportScopeAvailability } from "../../../application/types";
import { MAX_VACATION_ENTITLEMENT_DAYS } from "../../../domain/constants";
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
    initialLeaveReportFilters,
    LeaveReportFilterFields,
    LeaveReportViewSwitch,
    readLeaveReportFilterForm,
    withoutDepartment,
} from "./LeaveReportFilters";
import {
    formatMonthRange,
    formatReportDays,
    formatUnassignedNote,
    LEAVE_REPORT_VIEW_LABELS,
} from "./leaveReportLabels";

export function getDefaultLeaveReportView(availability: LeaveReportScopeAvailability): LeaveReportView {
    return availability.organization ? "organization" : "assigned";
}

function KpiGrid({ data }: { data: LeaveAnalyticsResponse }): ReactElement {
    const { kpis } = data;
    const isAssigned = data.view === "assigned";
    const averageNote = [
        `ตัวหารคือ${isAssigned ? "พนักงานที่ทำงานอยู่ปัจจุบัน" : "พนักงานปัจจุบันที่มีผู้อนุมัติ"} ${kpis.headcount.toLocaleString("th-TH")} คน`,
        formatUnassignedNote(kpis.unassignedCount),
        `ส่วนวันลาที่ใช้รวมวันลาของ${isAssigned ? "คนที่ย้ายออกจากทีมแล้ว" : "คนที่พ้นสภาพพนักงานแล้วหรือไม่มีผู้อนุมัติแล้ว"}ด้วย`,
    ].filter(Boolean).join(" ");
    const items: readonly { label: string; formula?: string; value: string; note: string }[] = [
        { label: "วันลาที่ใช้", value: `${formatReportDays(kpis.usedDays)} วัน`, note: "อนุมัติแล้วและรอยืนยันยกเลิก เฉพาะวันที่อยู่ในช่วงเดือนที่เลือก" },
        { label: "พนักงานที่ลา", value: `${kpis.employeesOnLeave.toLocaleString("th-TH")} คน`, note: "มีวันลาที่ใช้มากกว่า 0 ในช่วงที่เลือก" },
        {
            label: "เฉลี่ยต่อคน",
            formula: "วันลาที่ใช้ ÷ จำนวนพนักงานปัจจุบันในมุมมองนี้",
            value: `${formatReportDays(kpis.averageDaysPerEmployee)} วัน`,
            note: averageNote,
        },
        { label: "รออนุมัติ", value: `${kpis.pendingCount.toLocaleString("th-TH")} คำขอ`, note: `${formatReportDays(kpis.pendingDays)} วันในช่วงที่เลือก` },
        { label: "ไม่อนุมัติ / ยกเลิก", value: `${kpis.inactiveCount.toLocaleString("th-TH")} คำขอ`, note: "ไม่อนุมัติ ยกเลิก และยกเลิกหลังอนุมัติ" },
        { label: "ไม่ได้ใช้วันลา", value: `${kpis.notTakenCount.toLocaleString("th-TH")} คำขอ`, note: "ผู้อนุมัติยืนยันแล้วว่าไม่ได้ลาจริง" },
        { label: "วันเกินสิทธิ์", value: `${formatReportDays(kpis.overQuotaDays)} วัน`, note: "จากคำขอที่อนุมัติแล้วในช่วงที่เลือก" },
        { label: "พักร้อนคงเหลือรวม", value: `${formatReportDays(kpis.vacationRemainingDays)} วัน`, note: `ทั้งปีการลา สิทธิรวมสูงสุดคนละ ${MAX_VACATION_ENTITLEMENT_DAYS} วัน ใช้ดูภาระวันลาสะสม` },
    ];
    return (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {items.map((item) => (
                <div key={item.label} className="min-w-0 rounded-2xl border border-border-subtle bg-surface-raised p-3 sm:p-4">
                    <dt className="text-sm font-medium text-content-secondary">
                        {item.label}
                        {item.formula ? <span className="block text-xs font-normal leading-5 text-content-muted">({item.formula})</span> : null}
                    </dt>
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
    // Both views must be usable; an organization-only reader never sees an empty team view.
    const canSwitchView = availability.organization && availability.assigned;
    const [view, setView] = useState<LeaveReportView>(() => getDefaultLeaveReportView(availability));
    const [filters, setFilters] = useState(initialLeaveReportFilters);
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
    const years = data?.options.years ?? [];

    function changeView(next: LeaveReportView): void {
        if (next === view) return;
        setView(next);
        setDetail(null);
        setFilters(withoutDepartment(filters));
        setFormVersion((version) => version + 1);
    }

    function applyFilters(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        setDetail(null);
        setFilters(readLeaveReportFilterForm(event.currentTarget).toString());
    }

    function reset(): void {
        setDetail(null);
        setFilters(initialLeaveReportFilters());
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
                    {canSwitchView ? <LeaveReportViewSwitch value={view} onChange={changeView} /> : null}
                    <Button variant="outline" disabled={isValidating} aria-busy={isValidating} onClick={() => void mutate()}>
                        <RefreshCw className="mr-2 size-4" aria-hidden="true" />รีเฟรชข้อมูล
                    </Button>
                </div>
            </div>

            <form key={`${view}-${formVersion}`} onSubmit={applyFilters} className="rounded-2xl border border-border-subtle bg-surface-raised p-5" aria-label="ตัวกรองรายงานการลา">
                <LeaveReportFilterFields
                    current={current}
                    years={years}
                    departments={data?.options.departments ?? []}
                    showDepartment={isOrganization}
                />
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
                            ตรวจสอบการแบ่งวันลารายเดือนไม่ได้ {data.dataQuality.mismatchedRequests.toLocaleString("th-TH")} รายการ จึงไม่นำวันลาเหล่านี้มารวมในยอดรายเดือน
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
