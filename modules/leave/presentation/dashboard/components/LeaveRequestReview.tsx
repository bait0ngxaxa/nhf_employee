"use client";

import { useEffect, useRef, type ReactElement } from "react";
import { TriangleAlert } from "lucide-react";
import type { useLeaveRequestFormModel } from "../hooks/useLeaveRequestFormModel";
import { LeaveDayStrip, LeaveDurationSteps } from "../../LeaveDayBreakdown";
import { LeaveRequestSummary } from "../../LeaveRequestSummary";
import { formatLeaveDays } from "../../liff/leave-format";

type LeaveRequestFormModel = ReturnType<typeof useLeaveRequestFormModel>;

function ReviewItem({
    label,
    children,
}: {
    readonly label: string;
    readonly children: ReactElement | string;
}): ReactElement {
    return (
        <div className="min-w-0 space-y-1">
            <dt className="text-xs leading-5 text-content-secondary">{label}</dt>
            <dd className="whitespace-pre-line break-words text-sm leading-6 text-content-heading [overflow-wrap:anywhere]">
                {children}
            </dd>
        </div>
    );
}

export function LeaveRequestReview({ model }: { readonly model: LeaveRequestFormModel }): ReactElement {
    const containerRef = useRef<HTMLDivElement>(null);
    const values = model.form.getValues();
    const emergencyReason = model.needsEmergencyReason ? values.emergencyReason?.trim() : undefined;
    const specialReason = model.needsSpecialReason ? values.specialReason?.trim() : undefined;

    useEffect(() => {
        // The step reuses the form's scroll position, which would otherwise hide the leave-day total.
        containerRef.current?.scrollIntoView({ block: "start" });
        containerRef.current?.focus({ preventScroll: true });
    }, []);

    return (
        <div
            ref={containerRef}
            role="group"
            aria-label="ตรวจสอบคำขอลา"
            tabIndex={-1}
            className="flex scroll-mt-5 flex-col gap-5 outline-none"
        >
            {model.breakdown ? <LeaveCalculation model={model} breakdown={model.breakdown} /> : null}
            {model.overQuotaDays !== null && model.overQuotaDays > 0 ? (
                <div className="flex gap-2.5 rounded-lg border border-status-warning-border bg-status-warning-surface px-3 py-2.5 text-sm leading-6 text-status-warning-foreground">
                    <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                        <p className="font-semibold">คำขอนี้เกินสิทธิ์ {formatLeaveDays(model.overQuotaDays)} วัน</p>
                        <p>ผู้อนุมัติจะพิจารณาจากเหตุผลพิเศษที่ระบุ</p>
                    </div>
                </div>
            ) : null}
            <dl className="grid gap-4 rounded-xl border border-border-subtle p-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                    <ReviewItem label="เหตุผลการลา">{values.reason.trim()}</ReviewItem>
                </div>
                {emergencyReason ? (
                    <div className="sm:col-span-2">
                        <ReviewItem label="เหตุผลในการลาย้อนหลัง">{emergencyReason}</ReviewItem>
                    </div>
                ) : null}
                {specialReason ? (
                    <div className="sm:col-span-2">
                        <ReviewItem label="เหตุผลพิเศษ">{specialReason}</ReviewItem>
                    </div>
                ) : null}
                <div className="sm:col-span-2">
                    <ReviewItem label="รูปภาพประกอบ">
                        {model.attachments.length === 0 ? (
                            "ไม่มี"
                        ) : (
                            <ul className="space-y-0.5">
                                {model.attachments.map((file, index) => (
                                    <li key={`${file.name}-${index}`}>{file.name}</li>
                                ))}
                            </ul>
                        )}
                    </ReviewItem>
                </div>
            </dl>
        </div>
    );
}

function LeaveCalculation({ model, breakdown }: {
    readonly model: LeaveRequestFormModel;
    readonly breakdown: NonNullable<LeaveRequestFormModel["breakdown"]>;
}): ReactElement {
    const request = {
        startDate: model.startDateValue,
        endDate: model.endDateValue,
        period: model.form.getValues("period"),
        breakdown,
    };
    return (
        <>
            <LeaveRequestSummary
                {...request}
                leaveType={model.selectedLeaveType}
                remainingQuota={model.remainingQuota}
                projectedRemainingQuota={model.projectedRemainingQuota}
                overQuotaDays={model.overQuotaDays}
                isBackdated={model.needsEmergencyReason}
            />
            <LeaveDayStrip {...request} events={model.rangeHolidayEvents} />
            <LeaveDurationSteps {...request} events={model.rangeHolidayEvents} />
        </>
    );
}
