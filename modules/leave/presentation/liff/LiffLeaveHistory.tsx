"use client";

import { ChevronLeft, ChevronRight, Filter, Loader2 } from "lucide-react";
import { useState, type ReactElement } from "react";

import { RequestStatusBadge } from "@/components/dashboard/shared/RequestStatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetScrollArea,
    SheetTitle,
} from "@/components/ui/sheet";
import { usePaginationScrollAnchor } from "@/hooks/usePaginationScrollAnchor";
import { LIFF_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { cn } from "@/lib/ui/utils";
import { ALL_LEAVE_STATUSES } from "../../domain/constants";
import type { LeaveHistoryFilters } from "../../application/queries/history-filters";
import type { LiffEmployeeLeaveRequest, LiffLeaveProfileResponse, LeaveStatusValue, LeaveTypeValue } from "../types";

import { describeLeaveRequestRow } from "../leave-request-row";
import { formatBuddhistYear } from "../holiday-display";
import { getLeaveRequestStatusMeta } from "../status-meta";

interface LiffLeaveHistoryProps {
    profile: LiffLeaveProfileResponse;
    filters: LeaveHistoryFilters;
    isLoading: boolean;
    onApplyFilters: (filters: LeaveHistoryFilters) => void;
    onPageChange: (page: number) => void;
    /** The request whose detail is loading; its row stays marked until the sheet opens or fails. */
    openingRequestId?: string | null;
    onOpenDetail: (requestId: string) => void;
}

export function LiffLeaveHistory({
    profile,
    filters,
    isLoading,
    onApplyFilters,
    onPageChange,
    openingRequestId = null,
    onOpenDetail,
}: LiffLeaveHistoryProps): ReactElement {
    const [filterOpen, setFilterOpen] = useState(false);
    const [filterSessionId, setFilterSessionId] = useState(0);
    const { anchorRef, goToPage } = usePaginationScrollAnchor<HTMLElement>({
        currentPage: profile.metadata.currentPage,
        totalPages: profile.metadata.totalPages,
        onPageChange,
    });
    const hasFilters = Boolean(
        filters.query || filters.leaveType || filters.status || filters.year,
    );

    const openFilterSheet = (): void => {
        setFilterSessionId((current) => current + 1);
        setFilterOpen(true);
    };

    return (
        <section
            ref={anchorRef}
            aria-labelledby="liff-leave-history-heading"
            className={cn(LIFF_SCROLL_ANCHOR_CLASS, "space-y-3")}
        >
            <div className="flex items-center justify-between gap-3">
                <h2
                    id="liff-leave-history-heading"
                    className="text-lg font-bold tracking-tight text-content-heading"
                >
                    ประวัติการลา
                </h2>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11 rounded-full border-border-strong bg-surface-raised px-4"
                    onClick={openFilterSheet}
                >
                    <Filter className="size-4" aria-hidden="true" />
                    กรอง{hasFilters ? " · ใช้งาน" : ""}
                </Button>
            </div>

            <p role="status" className="sr-only">
                {openingRequestId ? "กำลังเปิดรายละเอียดคำขอลา" : ""}
            </p>

            {profile.history.length === 0 ? (
                <div className="border-y border-dashed border-border-strong px-1 py-8 text-center">
                    <p className="font-semibold text-content-heading">
                        {hasFilters ? "ไม่พบรายการตามตัวกรอง" : "ยังไม่มีคำขอลา"}
                    </p>
                    <p className="mt-1 text-sm leading-6 text-content-muted">
                        {hasFilters
                            ? "ลองปรับตัวกรองเพื่อดูรายการอื่น"
                            : "เมื่อส่งคำขอแล้ว สถานะจะแสดงที่นี่"}
                    </p>
                </div>
            ) : (
                <ul
                    aria-busy={isLoading}
                    className={cn(
                        "divide-y divide-border-subtle overflow-hidden rounded-xl border border-border-subtle bg-surface-raised",
                        isLoading && "opacity-60",
                    )}
                >
                    {profile.history.map((request) => (
                        <HistoryRow
                            key={request.id}
                            request={request}
                            disabled={isLoading}
                            isOpening={request.id === openingRequestId}
                            onOpenDetail={onOpenDetail}
                        />
                    ))}
                </ul>
            )}

            {profile.metadata.totalPages > 1 ? (
                <div className="flex items-center justify-between gap-3 pt-1">
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="หน้าก่อนหน้า"
                        disabled={isLoading || profile.metadata.currentPage <= 1}
                        onClick={() => goToPage(profile.metadata.currentPage - 1)}
                    >
                        <ChevronLeft aria-hidden="true" />
                    </Button>
                    <span className="text-sm font-semibold tabular-nums text-content-secondary">
                        หน้า {profile.metadata.currentPage} / {profile.metadata.totalPages}
                    </span>
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="หน้าถัดไป"
                        disabled={isLoading || profile.metadata.currentPage >= profile.metadata.totalPages}
                        onClick={() => goToPage(profile.metadata.currentPage + 1)}
                    >
                        <ChevronRight aria-hidden="true" />
                    </Button>
                </div>
            ) : null}

            <LeaveFilterSheet
                key={filterOpen ? `open:${filterSessionId}` : "closed"}
                open={filterOpen}
                filters={filters}
                years={profile.metadata.availableYears}
                onOpenChange={setFilterOpen}
                onApply={onApplyFilters}
            />
        </section>
    );
}

function HistoryRow({
    request,
    disabled,
    isOpening,
    onOpenDetail,
}: {
    request: LiffEmployeeLeaveRequest;
    disabled: boolean;
    isOpening: boolean;
    onOpenDetail: (requestId: string) => void;
}): ReactElement {
    const row = describeLeaveRequestRow(request);
    return (
        <li>
            <button
                type="button"
                disabled={disabled}
                aria-busy={isOpening}
                onClick={() => {
                    if (!isOpening) onOpenDetail(request.id);
                }}
                className="flex min-h-17 w-full items-center gap-2.5 px-3.5 py-3 text-left outline-none transition-colors hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:bg-surface-subtle aria-busy:bg-surface-subtle"
            >
                <span className="min-w-0 flex-1 text-sm/5">
                    <span className="block font-semibold text-content-heading">{row.title}</span>{" "}
                    <span className="mt-0.5 block tabular-nums text-content-secondary">{row.dates}</span>{" "}
                    {row.note ? (
                        <span
                            className={cn(
                                "block truncate",
                                row.note.tone === "danger"
                                    ? "text-status-danger-strong"
                                    : "text-content-secondary",
                            )}
                        >
                            {row.note.text}
                        </span>
                    ) : null}
                </span>{" "}
                <RequestStatusBadge meta={getLeaveRequestStatusMeta(request.status)} />
                {isOpening ? (
                    <Loader2
                        className="size-4 shrink-0 animate-spin text-module-leave-icon"
                        aria-hidden="true"
                    />
                ) : (
                    <ChevronRight className="size-4 shrink-0 text-content-muted" aria-hidden="true" />
                )}
            </button>
        </li>
    );
}

function LeaveFilterSheet({
    open,
    filters,
    years,
    onOpenChange,
    onApply,
}: {
    open: boolean;
    filters: LeaveHistoryFilters;
    years: number[];
    onOpenChange: (open: boolean) => void;
    onApply: (filters: LeaveHistoryFilters) => void;
}): ReactElement {
    const [draft, setDraft] = useState<LeaveHistoryFilters>(() => filters);

    const selectClassName = "min-h-12 w-full rounded-md border border-input bg-surface px-3 text-sm text-content-body outline-none focus-visible:ring-2 focus-visible:ring-brand-focus/40";

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent
                side="bottom"
                scrollMode="area"
                closeButtonLabel="ปิดตัวกรองประวัติการลา"
                className="max-h-[88vh] supports-[height:100dvh]:max-h-[88dvh] gap-0 rounded-t-xl border-0 p-0 sm:left-1/2 sm:max-w-lg sm:-translate-x-1/2"
            >
                <SheetHeader className="shrink-0 border-b border-border-subtle bg-surface px-4 py-4 pr-12 text-left">
                    <SheetTitle>กรองคำขอลา</SheetTitle>
                    <SheetDescription>ค้นหาและเลือกเฉพาะรายการที่ต้องการดู</SheetDescription>
                </SheetHeader>
                <SheetScrollArea className="space-y-4 px-4 py-4">
                    <label className="grid gap-2 text-sm font-medium text-content-heading">
                        ค้นหาเหตุผล
                        <Input
                            value={draft.query ?? ""}
                            maxLength={200}
                            placeholder="พิมพ์คำค้นหา"
                            onChange={(event) => setDraft((current) => ({
                                ...current,
                                query: event.target.value || undefined,
                            }))}
                        />
                    </label>
                    <FilterSelect
                        label="ประเภทการลา"
                        value={draft.leaveType ?? ""}
                        className={selectClassName}
                        onChange={(value) => setDraft((current) => ({
                            ...current,
                            leaveType: value as LeaveTypeValue || undefined,
                        }))}
                        options={[
                            ["", "ทุกประเภท"],
                            ["SICK", "ลาป่วย"],
                            ["PERSONAL", "ลากิจ"],
                            ["VACATION", "ลาพักร้อน"],
                        ]}
                    />
                    <FilterSelect
                        label="สถานะ"
                        value={draft.status ?? ""}
                        className={selectClassName}
                        onChange={(value) => setDraft((current) => ({
                            ...current,
                            status: value as LeaveStatusValue || undefined,
                        }))}
                        options={[
                            ["", "ทุกสถานะ"],
                            ...ALL_LEAVE_STATUSES.map((status) => [
                                status,
                                getLeaveRequestStatusMeta(status).label,
                            ] as const),
                        ]}
                    />
                    <FilterSelect
                        label="ปี"
                        value={draft.year ? String(draft.year) : ""}
                        className={selectClassName}
                        onChange={(value) => setDraft((current) => ({
                            ...current,
                            year: value ? Number(value) : undefined,
                        }))}
                        options={[
                            ["", "ทุกปี"],
                            ...years.map((year) => [String(year), formatBuddhistYear(year)] as const),
                        ]}
                    />
                </SheetScrollArea>
                <div className="shrink-0 border-t border-border-subtle bg-surface px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
                    <div className="grid grid-cols-2 gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            className="min-h-12"
                            onClick={() => setDraft({})}
                        >
                            ล้างตัวกรอง
                        </Button>
                        <Button
                            type="button"
                            className="min-h-12 bg-module-leave-solid text-content-on-brand hover:bg-module-leave-solid-hover"
                            onClick={() => {
                                onApply(draft);
                                onOpenChange(false);
                            }}
                        >
                            แสดงผล
                        </Button>
                    </div>
                </div>
            </SheetContent>
        </Sheet>
    );
}

function FilterSelect({
    label,
    value,
    className,
    options,
    onChange,
}: {
    label: string;
    value: string;
    className: string;
    options: ReadonlyArray<readonly [string, string]>;
    onChange: (value: string) => void;
}): ReactElement {
    return (
        <label className="grid gap-2 text-sm font-medium text-content-heading">
            {label}
            <select
                value={value}
                className={className}
                onChange={(event) => onChange(event.target.value)}
            >
                {options.map(([optionValue, optionLabel]) => (
                    <option key={optionValue || "all"} value={optionValue}>
                        {optionLabel}
                    </option>
                ))}
            </select>
        </label>
    );
}
