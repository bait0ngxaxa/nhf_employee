"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { LeaveReportView } from "../../../domain/analytics-response";
import type { LeaveReportScopeAvailability } from "../../../application/types";
import { getLeaveTypeLabel, type LeaveTypeValue } from "../../../application/notifications/notification-format";
import {
    downloadLeaveExportFile,
    fetchLeaveExportMeta,
    type LeaveExportMetaResponse,
} from "../api";
import { LEAVE_THEME_BUTTON_CLASS } from "../leaveTheme";
import {
    initialLeaveReportFilters,
    LeaveReportFilterFields,
    LeaveReportViewSwitch,
    readLeaveReportFilterForm,
    withoutDepartment,
} from "./LeaveReportFilters";
import { formatMonthRange, formatUnassignedNote, LEAVE_REPORT_VIEW_LABELS } from "./leaveReportLabels";

const VIEW_DESCRIPTION: Record<LeaveReportView, string> = {
    assigned: "คำขอที่ยื่นถึงคุณในฐานะผู้อนุมัติ พร้อมยอดคงเหลือของสมาชิกทีมปัจจุบัน ชีตรายละเอียดคำขอมีข้อความเหตุผลการลา",
    organization: "ข้อมูลการลาทั้งองค์กร ชีตรายละเอียดคำขอแสดงเหตุผลเป็นเพียง ใช่/ไม่ใช่ เพื่อไม่เปิดเผยข้อความส่วนบุคคล",
};

const LEAVE_TYPES: readonly LeaveTypeValue[] = ["SICK", "PERSONAL", "VACATION"];

function toLeaveType(value: string | null): LeaveTypeValue | undefined {
    return LEAVE_TYPES.find((type) => type === value);
}

function exportState(meta: LeaveExportMetaResponse | null, isLoading: boolean, isExporting: boolean): string {
    if (isExporting) return "กำลังเริ่มดาวน์โหลด";
    if (isLoading) return "กำลังตรวจสอบ";
    if (!meta) return "ตรวจสอบข้อมูลไม่สำเร็จ";
    if (meta.employeeCount === 0 && meta.requestCount === 0) return "ไม่มีข้อมูลในขอบเขตนี้";
    if (meta.requestCount > meta.maxRows) return `เกิน ${meta.maxRows.toLocaleString("th-TH")} รายการ`;
    return "พร้อมดาวน์โหลด";
}

function describeEmployees(meta: LeaveExportMetaResponse | null): string {
    const excluded = formatUnassignedNote(meta?.unassignedCount ?? null);
    return `พนักงาน ${meta?.employeeCount ?? 0} คน${excluded ? ` (${excluded})` : ""}`;
}

export function LeaveReportExportPanel({ availability }: { availability: LeaveReportScopeAvailability }): ReactElement {
    // Both views must be usable; an organization-only reader never sees an empty team view.
    const canSwitchView = availability.organization && availability.assigned;
    const [view, setView] = useState<LeaveReportView>(availability.organization ? "organization" : "assigned");
    const [filters, setFilters] = useState(initialLeaveReportFilters);
    const [formVersion, setFormVersion] = useState(0);
    const [meta, setMeta] = useState<LeaveExportMetaResponse | null>(null);
    const [isLoadingMeta, setIsLoadingMeta] = useState(true);
    const [isExporting, setIsExporting] = useState(false);
    const exportLockRef = useRef(false);

    const params = new URLSearchParams(filters);
    params.set("view", view);
    const query = params.toString();

    useEffect(() => {
        let cancelled = false;
        async function load(): Promise<void> {
            setIsLoadingMeta(true);
            try {
                const data = await fetchLeaveExportMeta(new URLSearchParams(query));
                if (!cancelled) setMeta(data);
            } catch (error) {
                if (!cancelled) {
                    setMeta(null);
                    toast.error("ไม่สามารถตรวจสอบข้อมูลรายงานการลาได้", {
                        description: error instanceof Error ? error.message : undefined,
                    });
                }
            } finally {
                if (!cancelled) setIsLoadingMeta(false);
            }
        }
        void load();
        return () => {
            cancelled = true;
        };
    }, [query]);

    const isDisabled = isLoadingMeta
        || isExporting
        || !meta
        || (meta.employeeCount === 0 && meta.requestCount === 0)
        || meta.requestCount > meta.maxRows;

    function changeView(next: LeaveReportView): void {
        if (next === view) return;
        setView(next);
        setFilters(withoutDepartment(filters));
        setFormVersion((version) => version + 1);
    }

    function applyFilters(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        setFilters(readLeaveReportFilterForm(event.currentTarget).toString());
    }

    async function handleExport(): Promise<void> {
        if (exportLockRef.current) return;
        exportLockRef.current = true;
        setIsExporting(true);
        try {
            const latest = await fetchLeaveExportMeta(new URLSearchParams(query));
            if (latest.employeeCount === 0 && latest.requestCount === 0) {
                toast.error("ไม่มีข้อมูลการลาในขอบเขตนี้สำหรับรายงาน");
                return;
            }
            if (latest.requestCount > latest.maxRows) {
                toast.error("ข้อมูลเกินขนาดที่กำหนด", {
                    description: `ส่งออกข้อมูลการลาได้ไม่เกิน ${latest.maxRows} รายการต่อครั้ง กรุณาเลือกช่วงเดือน ประเภทการลา หรือแผนกให้แคบลง`,
                });
                return;
            }
            await downloadLeaveExportFile(new URLSearchParams(query));
            toast.info("เริ่มดาวน์โหลดไฟล์ Excel แล้ว", {
                description: `${describeEmployees(latest)} / คำขอ ${latest.requestCount} รายการ (ปี ${latest.year})`,
            });
        } catch (error) {
            toast.error("เกิดข้อผิดพลาดในการดาวน์โหลด", {
                description: error instanceof Error ? error.message : "กรุณาลองใหม่อีกครั้ง",
            });
        } finally {
            exportLockRef.current = false;
            setIsExporting(false);
        }
    }

    const leaveType = toLeaveType(params.get("leaveType"));
    const fromMonth = Number(params.get("fromMonth") ?? 1);
    const toMonth = Number(params.get("toMonth") ?? 12);
    const stats: readonly { label: string; value: string }[] = [
        { label: "ขอบเขต", value: `${LEAVE_REPORT_VIEW_LABELS[view]} · ปี ${params.get("year") ?? "-"} · ${formatMonthRange(fromMonth, toMonth)}${leaveType ? ` · ${getLeaveTypeLabel(leaveType)}` : ""}` },
        { label: "ข้อมูลรายงาน", value: isLoadingMeta ? "กำลังโหลด..." : `${describeEmployees(meta)} / คำขอ ${meta?.requestCount ?? 0} รายการ` },
        { label: "สถานะการส่งออก", value: exportState(meta, isLoadingMeta, isExporting) },
    ];

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-xl font-bold text-content-strong">รายงาน Excel</h2>
                    <p className="mt-1 max-w-prose text-sm text-content-muted">{VIEW_DESCRIPTION[view]}</p>
                </div>
                {canSwitchView ? <LeaveReportViewSwitch value={view} onChange={changeView} /> : null}
            </div>

            <form key={`${view}-${formVersion}`} onSubmit={applyFilters} className="rounded-2xl border border-border-subtle bg-surface-raised p-5" aria-label="ตัวกรองรายงาน Excel">
                <LeaveReportFilterFields
                    current={params}
                    years={meta?.options.years ?? []}
                    departments={meta?.options.departments ?? []}
                    showDepartment={view === "organization"}
                />
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="max-w-prose text-xs leading-5 text-content-muted">
                        ชีต: สรุปรายคน (ยอดคงเหลือทั้งปีการลา) · รายเดือน · รายละเอียดคำขอ · ยอดลาสะสมเดิม (เมื่อมี)
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <Button type="submit" variant="outline" disabled={isExporting}>ใช้ตัวกรอง</Button>
                        <Button type="button" variant="outline" disabled={isExporting} onClick={() => { setFilters(initialLeaveReportFilters()); setFormVersion((version) => version + 1); }}>ล้างตัวกรอง</Button>
                    </div>
                </div>
            </form>

            <section className="rounded-2xl border border-border-subtle bg-surface-raised p-5" aria-label="สถานะการส่งออก">
                <dl className="grid gap-3 md:grid-cols-3">
                    {stats.map((stat) => (
                        <div key={stat.label} className="min-w-0 rounded-xl border border-border-subtle bg-surface-subtle p-4">
                            <dt className="text-xs font-medium text-content-muted">{stat.label}</dt>
                            <dd className="mt-1 break-words text-sm font-semibold text-content-strong">{stat.value}</dd>
                        </div>
                    ))}
                </dl>
                <div className="mt-4 flex justify-end">
                    <Button
                        type="button"
                        className={`h-11 ${LEAVE_THEME_BUTTON_CLASS}`}
                        disabled={isDisabled}
                        aria-busy={isExporting}
                        onClick={() => void handleExport()}
                    >
                        {isExporting
                            ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                            : <Download className="mr-2 size-4" aria-hidden="true" />}
                        ดาวน์โหลด Excel
                    </Button>
                </div>
            </section>
        </div>
    );
}
