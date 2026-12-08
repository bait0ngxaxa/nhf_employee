"use client";

import { useEffect, useRef, type ReactElement } from "react";

import { Button } from "@/components/ui/button";
import { RequestStatusBadge } from "@/components/dashboard/shared/RequestStatusBadge";
import type { LeaveAnalyticsDetail } from "../../../domain/analytics-response";
import {
    formatLeaveDateRange,
    getLeavePeriodLabel,
    getLeaveTypeLabel,
} from "../../../application/notifications/notification-format";
import { getLeaveRequestStatusMeta } from "../../status-meta";
import { formatReportDays, LEAVE_REPORT_TYPES } from "./leaveReportLabels";

const th = "px-3 py-3 text-left font-medium text-content-muted";
const td = "px-3 py-3 align-top text-content-strong";

export function LeaveReportDetail({
    detail,
    onClose,
    onPage,
}: {
    detail: LeaveAnalyticsDetail;
    onClose: () => void;
    onPage: (page: number) => void;
}): ReactElement {
    const heading = useRef<HTMLHeadingElement>(null);
    const employeeId = detail.employee.employeeId;
    useEffect(() => {
        heading.current?.focus({ preventScroll: true });
        heading.current?.scrollIntoView({
            block: "start",
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        });
    }, [employeeId, detail.page]);

    return (
        <section className="rounded-2xl border border-module-leave-badge-border bg-surface-raised p-5" aria-label="รายละเอียดการลารายบุคคล">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h3 ref={heading} tabIndex={-1} className="scroll-mt-24 break-words text-lg font-bold text-content-strong focus-visible:outline-2 focus-visible:outline-ring">
                        {detail.employee.name}
                    </h3>
                    <p className="mt-1 text-sm text-content-muted">
                        {detail.employee.position} · {detail.employee.departmentName}
                    </p>
                </div>
                <Button variant="outline" onClick={onClose}>ปิดรายละเอียด</Button>
            </div>

            {detail.balances ? (
                <dl className="mt-4 grid gap-3 sm:grid-cols-3">
                    {LEAVE_REPORT_TYPES.map((leaveType) => {
                        const balance = detail.balances?.[leaveType];
                        if (!balance) return null;
                        const over = balance.remainingDays < 0;
                        return (
                            <div key={leaveType} className="rounded-xl border border-border-subtle bg-surface-subtle p-4">
                                <dt className="text-sm font-medium text-content-secondary">{getLeaveTypeLabel(leaveType)}</dt>
                                <dd className={over ? "mt-1 text-2xl font-bold tabular-nums text-status-danger-strong" : "mt-1 text-2xl font-bold tabular-nums text-content-strong"}>
                                    {formatReportDays(Math.abs(balance.remainingDays))}
                                    <span className="ml-1 text-sm font-semibold text-content-secondary">{over ? "วันเกินสิทธิ์" : "วันคงเหลือ"}</span>
                                </dd>
                                <dd className="mt-1 text-xs tabular-nums text-content-muted">
                                    ใช้ {formatReportDays(balance.usedDays)} จากสิทธิ {formatReportDays(balance.entitlementDays)} วัน
                                </dd>
                            </div>
                        );
                    })}
                </dl>
            ) : (
                <p className="mt-4 rounded-xl border border-border-subtle bg-surface-subtle p-4 text-sm leading-6 text-content-secondary">
                    ไม่แสดงยอดคงเหลือ เพราะพนักงานคนนี้ไม่ได้อยู่ในทีมปัจจุบันของคุณหรือไม่ได้ทำงานอยู่แล้ว รายการด้านล่างคือคำขอที่ยื่นถึงคุณในช่วงที่เลือก
                </p>
            )}

            <h4 className="mt-5 text-base font-semibold text-content-strong">คำขอลาในช่วงที่เลือก · {detail.total.toLocaleString("th-TH")} รายการ</h4>
            {detail.requests.length === 0 ? (
                <p className="py-4 text-sm text-content-muted">ไม่มีคำขอลาในช่วงที่เลือก</p>
            ) : (
                <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-2xl text-sm">
                        <caption className="sr-only">คำขอลาของ {detail.employee.name} หน้า {detail.page}</caption>
                        <thead>
                            <tr>
                                <th scope="col" className={th}>ประเภท</th>
                                <th scope="col" className={th}>วันที่ลา</th>
                                <th scope="col" className={th}>ช่วงเวลา</th>
                                <th scope="col" className={`${th} text-right`}>จำนวนวัน</th>
                                <th scope="col" className={th}>สถานะ</th>
                            </tr>
                        </thead>
                        <tbody>
                            {detail.requests.map((request) => (
                                <tr key={request.id} className="border-t border-border-subtle">
                                    <td className={td}>{getLeaveTypeLabel(request.leaveType)}</td>
                                    <td className={td}>{formatLeaveDateRange(request.startDate, request.endDate)}</td>
                                    <td className={td}>{getLeavePeriodLabel(request.period)}</td>
                                    <td className={`${td} text-right tabular-nums`}>
                                        {formatReportDays(request.durationDays)}
                                        {request.overQuotaDays > 0 ? (
                                            <span className="block text-xs text-status-danger-strong">เกินสิทธิ์ {formatReportDays(request.overQuotaDays)}</span>
                                        ) : null}
                                    </td>
                                    <td className={td}><RequestStatusBadge meta={getLeaveRequestStatusMeta(request.status)} /></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {detail.total > 0 ? (
                <div className="mt-3 flex items-center justify-end gap-3">
                    <Button variant="outline" disabled={detail.page <= 1} onClick={() => onPage(detail.page - 1)}>ก่อนหน้า</Button>
                    <span className="text-sm tabular-nums text-content-muted">หน้า {detail.page}</span>
                    <Button variant="outline" disabled={!detail.hasMore} onClick={() => onPage(detail.page + 1)}>ถัดไป</Button>
                </div>
            ) : null}
        </section>
    );
}
