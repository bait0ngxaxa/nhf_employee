"use client";

import type { ReactElement, ReactNode } from "react";
import { useId, useRef, useState } from "react";
import type { LeaveStatusValue as LeaveStatus, LeaveTypeValue as LeaveType } from "../../types";
import { ListFilter, RotateCcw, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { ALL_LEAVE_TYPES } from "../../../domain/constants";
import { LEAVE_HISTORY_QUERY_MAX_LENGTH } from "../../../application/queries/history-filters";
import { getLeaveTypeLabel } from "../../../application/notifications/notification-format";
import { formatBuddhistYear } from "../../holiday-display";
import { getLeaveRequestStatusMeta } from "../../status-meta";
import { cn } from "@/lib/ui/utils";

const ALL_FILTER_VALUE = "__ALL__";

/** The statuses people look for most; the select keeps every status. */
const QUICK_STATUSES: readonly LeaveStatus[] = ["PENDING", "APPROVED", "REJECTED"];

export interface LeaveHistoryFiltersProps {
    query: string;
    queryPlaceholder: string;
    queryLabel: string;
    leaveType: LeaveType | "";
    status: LeaveStatus | "";
    year: string;
    yearOptions: readonly number[];
    statusOptions: readonly LeaveStatus[];
    hasActiveFilters: boolean;
    /** Shown beside the quick buttons when there is room. */
    heading?: ReactNode;
    /** Keeps the search outside the part that opens, for a list searched by name. */
    isSearchAlwaysVisible?: boolean;
    onQueryChange: (value: string) => void;
    onLeaveTypeChange: (value: LeaveType | "") => void;
    onStatusChange: (value: LeaveStatus | "") => void;
    onYearChange: (value: string) => void;
    onReset: () => void;
}

export function LeaveHistoryFilters({
    query,
    queryPlaceholder,
    queryLabel,
    leaveType,
    status,
    year,
    yearOptions,
    statusOptions,
    hasActiveFilters,
    heading,
    isSearchAlwaysVisible = false,
    onQueryChange,
    onLeaveTypeChange,
    onStatusChange,
    onYearChange,
    onReset,
}: LeaveHistoryFiltersProps): ReactElement {
    const idPrefix = useId();
    const queryId = `${idPrefix}-query`;
    const leaveTypeId = `${idPrefix}-leave-type`;
    const statusId = `${idPrefix}-status`;
    const yearId = `${idPrefix}-year`;
    const panelId = `${idPrefix}-panel`;
    const [isOpen, setIsOpen] = useState(false);
    const toggleRef = useRef<HTMLButtonElement>(null);
    const quickStatuses = QUICK_STATUSES.filter((quickStatus) => statusOptions.includes(quickStatus));
    // A pressed quick button already shows its status, so only what stays out of sight is counted.
    const hiddenFilterCount = [
        !isSearchAlwaysVisible && query.trim() !== "",
        leaveType !== "",
        status !== "" && !quickStatuses.includes(status),
        year !== "",
    ].filter(Boolean).length;

    const search = (
        <div className="min-w-0">
            <Label htmlFor={queryId} className="sr-only">
                {queryLabel}
            </Label>
            <div className="relative">
                <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-content-subtle"
                    aria-hidden="true"
                />
                <Input
                    id={queryId}
                    type="search"
                    name={queryId}
                    autoComplete="off"
                    maxLength={LEAVE_HISTORY_QUERY_MAX_LENGTH}
                    aria-label={queryLabel}
                    placeholder={queryPlaceholder}
                    value={query}
                    onChange={(event) => onQueryChange(event.target.value)}
                    className="h-11 rounded-lg border-border-subtle bg-surface-raised pl-10 text-content-primary placeholder:text-content-muted"
                />
            </div>
        </div>
    );

    return (
        <fieldset className="flex min-w-0 flex-col gap-3">
            <legend className="sr-only">ตัวกรองประวัติการลา</legend>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                {heading}
                <div className="flex flex-wrap items-center gap-2">
                    <div role="group" aria-label="กรองตามสถานะ" className="contents">
                        <QuickStatusButton isPressed={status === ""} onClick={() => onStatusChange("")}>
                            ทั้งหมด
                        </QuickStatusButton>
                        {quickStatuses.map((quickStatus) => (
                            <QuickStatusButton
                                key={quickStatus}
                                isPressed={status === quickStatus}
                                onClick={() => onStatusChange(quickStatus)}
                            >
                                {getLeaveRequestStatusMeta(quickStatus).label}
                            </QuickStatusButton>
                        ))}
                    </div>
                    <Button
                        ref={toggleRef}
                        type="button"
                        variant="outline"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => setIsOpen((current) => !current)}
                        className="rounded-full border-border-strong bg-surface-raised text-content-body"
                    >
                        <ListFilter aria-hidden="true" />
                        ค้นหาและกรอง{!isOpen && hiddenFilterCount > 0 ? ` · ${hiddenFilterCount}` : ""}
                    </Button>
                    {hasActiveFilters ? (
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => {
                                onReset();
                                // This button is about to disappear; keep the keyboard position.
                                toggleRef.current?.focus();
                            }}
                            className="rounded-full text-content-secondary"
                        >
                            <RotateCcw aria-hidden="true" />
                            ล้างตัวกรอง
                        </Button>
                    ) : null}
                </div>
            </div>

            {isSearchAlwaysVisible ? search : null}

            <div
                id={panelId}
                hidden={!isOpen}
                className={cn(
                    "grid grid-cols-1 gap-3 rounded-xl border border-border-subtle bg-surface-subtle p-3 sm:grid-cols-2",
                    isSearchAlwaysVisible
                        ? "lg:grid-cols-3"
                        : "lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(8rem,1fr))]",
                )}
            >
                {isSearchAlwaysVisible ? null : search}

                <div className="min-w-0">
                    <Label htmlFor={leaveTypeId} className="sr-only">
                        ประเภทการลา
                    </Label>
                    <Select
                        value={leaveType || ALL_FILTER_VALUE}
                        onValueChange={(value) => {
                            if (value === ALL_FILTER_VALUE) {
                                onLeaveTypeChange("");
                                return;
                            }
                            if (isLeaveType(value)) {
                                onLeaveTypeChange(value);
                            }
                        }}
                    >
                        <SelectTrigger
                            id={leaveTypeId}
                            className="h-11 w-full rounded-lg border-border-subtle bg-surface-raised text-content-primary"
                            aria-label="ประเภทการลา"
                        >
                            <SelectValue placeholder="ทุกประเภท" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL_FILTER_VALUE}>ทุกประเภท</SelectItem>
                            {ALL_LEAVE_TYPES.map((type) => (
                                <SelectItem key={type} value={type}>
                                    {getLeaveTypeLabel(type)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>

                <div className="min-w-0">
                    <Label htmlFor={statusId} className="sr-only">
                        สถานะการลา
                    </Label>
                    <Select
                        value={status || ALL_FILTER_VALUE}
                        onValueChange={(value) => {
                            if (value === ALL_FILTER_VALUE) {
                                onStatusChange("");
                                return;
                            }
                            if (isOptionValue(value, statusOptions)) {
                                onStatusChange(value);
                            }
                        }}
                    >
                        <SelectTrigger
                            id={statusId}
                            className="h-11 w-full rounded-lg border-border-subtle bg-surface-raised text-content-primary"
                            aria-label="สถานะการลา"
                        >
                            <SelectValue placeholder="ทุกสถานะ" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL_FILTER_VALUE}>ทุกสถานะ</SelectItem>
                            {statusOptions.map((statusOption) => (
                                <SelectItem key={statusOption} value={statusOption}>
                                    {getLeaveRequestStatusMeta(statusOption).label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>

                <div className="min-w-0">
                    <Label htmlFor={yearId} className="sr-only">
                        ปีที่ลา
                    </Label>
                    <Select
                        value={year || ALL_FILTER_VALUE}
                        onValueChange={(value) => {
                            if (value === ALL_FILTER_VALUE) {
                                onYearChange("");
                                return;
                            }
                            if (isYearOption(value, yearOptions)) {
                                onYearChange(value);
                            }
                        }}
                    >
                        <SelectTrigger
                            id={yearId}
                            className="h-11 w-full rounded-lg border-border-subtle bg-surface-raised text-content-primary"
                            aria-label="ปีที่ลา"
                        >
                            <SelectValue placeholder="ทุกปี" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL_FILTER_VALUE}>ทุกปี</SelectItem>
                            {yearOptions.map((yearOption) => (
                                <SelectItem key={yearOption} value={String(yearOption)}>
                                    {formatBuddhistYear(yearOption)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>
        </fieldset>
    );
}

function QuickStatusButton({
    isPressed,
    onClick,
    children,
}: {
    isPressed: boolean;
    onClick: () => void;
    children: ReactNode;
}): ReactElement {
    return (
        <Button
            type="button"
            variant="outline"
            aria-pressed={isPressed}
            onClick={onClick}
            className={cn(
                "rounded-full",
                isPressed
                    ? "border-module-leave-solid bg-module-leave-solid text-content-on-brand hover:bg-module-leave-solid-hover hover:text-content-on-brand dark:border-module-leave-solid dark:bg-module-leave-solid dark:hover:bg-module-leave-solid-hover"
                    : "border-border-strong bg-surface-raised text-content-body",
            )}
        >
            {children}
        </Button>
    );
}

function isLeaveType(value: string): value is LeaveType {
    return isOptionValue(value, ALL_LEAVE_TYPES);
}

function isOptionValue<T extends string>(
    value: string,
    options: readonly T[],
): value is T {
    return options.some((option) => option === value);
}

function isYearOption(value: string, options: readonly number[]): boolean {
    return options.some((option) => String(option) === value);
}
