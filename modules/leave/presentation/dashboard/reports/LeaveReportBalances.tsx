"use client";

import { useMemo, useState, type ReactElement } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";

import type {
    LeaveAnalyticsBalanceRow,
    LeaveBalanceDays,
} from "../../../domain/analytics-response";
import { formatReportDays } from "./leaveReportLabels";

type SortKey = "name" | "departmentName" | "SICK" | "PERSONAL" | "VACATION";
type SortDirection = "asc" | "desc";

const COLUMNS: readonly { key: SortKey; label: string; numeric: boolean }[] = [
    { key: "name", label: "พนักงาน", numeric: false },
    { key: "departmentName", label: "แผนก", numeric: false },
    { key: "SICK", label: "ลาป่วย คงเหลือ", numeric: true },
    { key: "PERSONAL", label: "ลากิจ คงเหลือ", numeric: true },
    { key: "VACATION", label: "ลาพักร้อน คงเหลือ", numeric: true },
];

function compareRows(left: LeaveAnalyticsBalanceRow, right: LeaveAnalyticsBalanceRow, key: SortKey): number {
    if (key === "name" || key === "departmentName") {
        return left[key].localeCompare(right[key], "th");
    }
    return left.balances[key].remainingDays - right.balances[key].remainingDays;
}

export function sortLeaveBalanceRows(
    rows: readonly LeaveAnalyticsBalanceRow[],
    key: SortKey,
    direction: SortDirection,
): LeaveAnalyticsBalanceRow[] {
    const factor = direction === "asc" ? 1 : -1;
    return [...rows].sort((left, right) =>
        compareRows(left, right, key) * factor || left.employeeId - right.employeeId);
}

function BalanceCell({ balance }: { balance: LeaveBalanceDays }): ReactElement {
    const over = balance.remainingDays < 0;
    return (
        <td className="px-3 py-3 text-right align-top">
            <span className={over ? "font-semibold tabular-nums text-status-danger-strong" : "font-semibold tabular-nums text-content-strong"}>
                {over ? `เกิน ${formatReportDays(Math.abs(balance.remainingDays))}` : formatReportDays(balance.remainingDays)}
            </span>
            <span className="block text-xs tabular-nums text-content-muted">
                ใช้ {formatReportDays(balance.usedDays)} / {formatReportDays(balance.entitlementDays)}
            </span>
        </td>
    );
}

export function LeaveReportBalances({
    rows,
    year,
    onSelect,
}: {
    rows: readonly LeaveAnalyticsBalanceRow[];
    year: number;
    onSelect: (employeeId: number) => void;
}): ReactElement {
    const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({ key: "name", direction: "asc" });
    const sorted = useMemo(() => sortLeaveBalanceRows(rows, sort.key, sort.direction), [rows, sort]);

    function toggle(key: SortKey, numeric: boolean): void {
        setSort((previous) => previous.key === key
            ? { key, direction: previous.direction === "asc" ? "desc" : "asc" }
            : { key, direction: numeric ? "desc" : "asc" });
    }

    return (
        <section className="min-w-0 rounded-2xl border border-border-subtle bg-surface-raised p-5">
            <h3 className="text-lg font-bold text-content-strong">ยอดวันลาคงเหลือ ปี {year}</h3>
            <p className="mt-1 text-sm leading-6 text-content-muted">
                สถานะปัจจุบันของพนักงานที่ยังทำงานอยู่ทั้งปีการลา ไม่ขึ้นกับช่วงเดือนหรือประเภทการลาที่เลือก · สิทธิรวมยอดยกมาและยอดลาสะสมเดิม
            </p>
            {rows.length === 0 ? (
                <p className="py-8 text-center text-sm text-content-muted">ไม่มีพนักงานในขอบเขตนี้</p>
            ) : (
                <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-2xl text-sm">
                        <caption className="sr-only">ยอดวันลาคงเหลือรายคน เลือกหัวคอลัมน์เพื่อเรียงลำดับ</caption>
                        <thead>
                            <tr>
                                {COLUMNS.map((column) => {
                                    const active = sort.key === column.key;
                                    const Icon = active ? (sort.direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
                                    return (
                                        <th
                                            key={column.key}
                                            scope="col"
                                            aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}
                                            className={column.numeric ? "px-1 text-right" : "px-1 text-left"}
                                        >
                                            <button
                                                type="button"
                                                onClick={() => toggle(column.key, column.numeric)}
                                                className={`inline-flex min-h-11 items-center gap-1 rounded-md px-2 font-medium text-content-muted hover:text-content-strong focus-visible:outline-2 focus-visible:outline-ring ${column.numeric ? "flex-row-reverse" : ""}`}
                                            >
                                                {column.label}
                                                <Icon className={active ? "size-4 text-content-strong" : "size-4 opacity-60"} aria-hidden="true" />
                                            </button>
                                        </th>
                                    );
                                })}
                            </tr>
                        </thead>
                        <tbody>
                            {sorted.map((row) => (
                                <tr key={row.employeeId} className="border-t border-border-subtle">
                                    <td className="px-3 py-3 align-top">
                                        <button
                                            type="button"
                                            className="flex min-h-11 flex-col items-start text-left focus-visible:outline-2 focus-visible:outline-ring"
                                            onClick={() => onSelect(row.employeeId)}
                                        >
                                            <span className="font-medium text-content-strong underline-offset-4 hover:underline">{row.name}</span>
                                            <span className="text-xs text-content-muted">{row.position}</span>
                                        </button>
                                    </td>
                                    <td className="px-3 py-3 align-top text-content-secondary">{row.departmentName}</td>
                                    <BalanceCell balance={row.balances.SICK} />
                                    <BalanceCell balance={row.balances.PERSONAL} />
                                    <BalanceCell balance={row.balances.VACATION} />
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}
