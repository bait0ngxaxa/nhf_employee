"use client";

import type { ReactElement, ReactNode } from "react";
import {
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    Legend,
    Pie,
    PieChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";

import type { LeaveAnalyticsResponse } from "../../../domain/analytics-response";
import { getLeaveTypeLabel } from "../../../application/notifications/notification-format";
import {
    formatReportDays,
    LEAVE_REPORT_TYPES,
    LEAVE_TYPE_SERIES_COLOR,
    THAI_MONTHS,
    THAI_MONTHS_SHORT,
} from "./leaveReportLabels";

const tooltipStyle = {
    background: "var(--surface-raised)",
    borderColor: "var(--border-subtle)",
    color: "var(--content-strong)",
    borderRadius: "var(--radius-lg)",
    maxWidth: "min(80vw, 320px)",
    whiteSpace: "normal",
} as const;
const axisTick = { fill: "var(--content-muted)", fontSize: 12 };
const panelClass = "min-w-0 rounded-2xl border border-border-subtle bg-surface-raised p-5";

function ChartPanel({ title, description, children }: { title: string; description: string; children: ReactNode }): ReactElement {
    return (
        <section className={panelClass}>
            <h3 className="text-lg font-bold text-content-strong">{title}</h3>
            <p className="mt-1 text-sm leading-6 text-content-muted">{description}</p>
            {children}
        </section>
    );
}

function NoChartData({ children }: { children: ReactNode }): ReactElement {
    return <p className="py-12 text-center text-sm text-content-muted">{children}</p>;
}

function daysTooltip(value: unknown): string {
    return `${formatReportDays(typeof value === "number" ? value : Number(value))} วัน`;
}

export function LeaveMonthlyChart({ data }: { data: LeaveAnalyticsResponse }): ReactElement {
    const rows = data.monthly.map(({ month, days }) => ({
        month: THAI_MONTHS_SHORT[month - 1],
        fullMonth: THAI_MONTHS[month - 1],
        ...days,
    }));
    const hasData = data.kpis.usedDays > 0;
    return (
        <ChartPanel
            title="วันลาที่ใช้รายเดือน"
            description="แยกตามประเภทการลา · คำขอที่คร่อมเดือนแบ่งตามวันทำงานจันทร์–ศุกร์ของแต่ละเดือน"
        >
            {hasData ? (
                <>
                    <div className="mt-4 h-72 w-full min-w-0" role="img" aria-label="กราฟแท่งซ้อนวันลาที่ใช้รายเดือนแยกตามประเภทการลา">
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                            <BarChart data={rows} margin={{ left: -16, right: 8, top: 8, bottom: 0 }} accessibilityLayer>
                                <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
                                <XAxis dataKey="month" tick={axisTick} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={4} />
                                <YAxis tick={axisTick} tickLine={false} axisLine={false} allowDecimals />
                                <Tooltip
                                    contentStyle={tooltipStyle}
                                    cursor={{ fill: "var(--surface-subtle)" }}
                                    labelFormatter={(_label, payload) => payload[0]?.payload?.fullMonth ?? ""}
                                    formatter={(value, name) => [daysTooltip(value), getLeaveTypeLabel(name as (typeof LEAVE_REPORT_TYPES)[number])]}
                                />
                                <Legend
                                    formatter={(value) => <span className="text-sm text-content-secondary">{getLeaveTypeLabel(value as (typeof LEAVE_REPORT_TYPES)[number])}</span>}
                                    iconType="square"
                                />
                                {LEAVE_REPORT_TYPES.map((leaveType, index) => (
                                    <Bar
                                        key={leaveType}
                                        dataKey={leaveType}
                                        stackId="days"
                                        fill={LEAVE_TYPE_SERIES_COLOR[leaveType]}
                                        isAnimationActive={false}
                                        radius={index === LEAVE_REPORT_TYPES.length - 1 ? [4, 4, 0, 0] : 0}
                                    />
                                ))}
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="sr-only"><table>
                        <caption>วันลาที่ใช้รายเดือน</caption>
                        <thead><tr><th scope="col">เดือน</th>{LEAVE_REPORT_TYPES.map((type) => <th key={type} scope="col">{getLeaveTypeLabel(type)}</th>)}</tr></thead>
                        <tbody>{rows.map((row) => <tr key={row.fullMonth}><th scope="row">{row.fullMonth}</th>{LEAVE_REPORT_TYPES.map((type) => <td key={type}>{formatReportDays(row[type])}</td>)}</tr>)}</tbody>
                    </table></div>
                </>
            ) : (
                <NoChartData>ไม่มีวันลาที่ใช้ในช่วงที่เลือก</NoChartData>
            )}
        </ChartPanel>
    );
}

export function LeaveTypeShareChart({ data }: { data: LeaveAnalyticsResponse }): ReactElement {
    const rows = data.typeShare.filter((row) => row.days > 0);
    return (
        <ChartPanel title="สัดส่วนตามประเภทการลา" description="วันลาที่ใช้ในช่วงที่เลือก">
            {rows.length === 0 ? (
                <NoChartData>ไม่มีข้อมูลสำหรับแสดงสัดส่วน</NoChartData>
            ) : (
                <div className="mt-2 h-52" role="img" aria-label={`สัดส่วนประเภทการลา รวม ${formatReportDays(data.kpis.usedDays)} วัน`}>
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                        <PieChart accessibilityLayer>
                            <Pie data={rows} dataKey="days" nameKey="leaveType" innerRadius="58%" outerRadius="82%" isAnimationActive={false}>
                                {rows.map((row) => <Cell key={row.leaveType} fill={LEAVE_TYPE_SERIES_COLOR[row.leaveType]} stroke="var(--surface-raised)" />)}
                            </Pie>
                            <Tooltip contentStyle={tooltipStyle} formatter={(value, name) => [daysTooltip(value), getLeaveTypeLabel(name as (typeof LEAVE_REPORT_TYPES)[number])]} />
                        </PieChart>
                    </ResponsiveContainer>
                </div>
            )}
            <ul className="mt-2 space-y-2 text-sm" aria-label="สัดส่วนประเภทการลา ค่าข้อมูล">
                {data.typeShare.map((row) => (
                    <li key={row.leaveType} className="flex items-center gap-2">
                        <span className="size-3 shrink-0 rounded-sm" style={{ background: LEAVE_TYPE_SERIES_COLOR[row.leaveType] }} aria-hidden="true" />
                        <span className="min-w-0 flex-1 text-content-secondary">{getLeaveTypeLabel(row.leaveType)}</span>
                        <span className="shrink-0 tabular-nums text-content-strong">
                            {formatReportDays(row.days)} วัน · {row.percentage.toFixed(1)}%
                        </span>
                    </li>
                ))}
            </ul>
        </ChartPanel>
    );
}

export function LeaveDepartmentChart({ rows }: { rows: NonNullable<LeaveAnalyticsResponse["departments"]> }): ReactElement {
    const chartRows = rows.slice(0, 12).map((row) => ({
        ...row,
        label: row.name.length > 18 ? `${row.name.slice(0, 18)}…` : row.name,
    }));
    return (
        <ChartPanel title="วันลาที่ใช้ตามแผนก" description="แผนกปัจจุบันของพนักงาน ไม่ใช่แผนก ณ วันที่ลา · แสดงสูงสุด 12 แผนก">
            {chartRows.length === 0 ? (
                <NoChartData>ไม่มีวันลาที่ใช้ในช่วงที่เลือก</NoChartData>
            ) : (
                <>
                    <div className="mt-4 w-full min-w-0" style={{ height: Math.max(160, chartRows.length * 36 + 40) }} role="img" aria-label="กราฟแท่งวันลาที่ใช้ตามแผนก เรียงจากมากไปน้อย">
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                            <BarChart layout="vertical" data={chartRows} margin={{ left: 0, right: 24, top: 4, bottom: 4 }} accessibilityLayer>
                                <XAxis type="number" tick={axisTick} tickLine={false} axisLine={false} />
                                <YAxis dataKey="label" type="category" width={128} tick={{ fill: "var(--content-strong)", fontSize: 12 }} tickLine={false} axisLine={false} />
                                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--surface-subtle)" }} labelFormatter={(_label, payload) => payload[0]?.payload?.name ?? ""} formatter={(value) => [daysTooltip(value), "วันลาที่ใช้"]} />
                                <Bar dataKey="days" fill="var(--module-leave-solid)" isAnimationActive={false} radius={[0, 4, 4, 0]} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="sr-only"><table>
                        <caption>วันลาที่ใช้ตามแผนก</caption>
                        <tbody>{rows.map((row) => <tr key={row.departmentId}><th scope="row">{row.name}</th><td>{formatReportDays(row.days)} วัน</td></tr>)}</tbody>
                    </table></div>
                </>
            )}
        </ChartPanel>
    );
}

export function LeaveTopEmployeesChart({
    rows,
    onSelect,
}: {
    rows: LeaveAnalyticsResponse["topEmployees"];
    onSelect: (employeeId: number) => void;
}): ReactElement {
    const chartRows = rows.map((row, index) => ({
        ...row,
        rank: `${index + 1}. ${row.name.length > 16 ? `${row.name.slice(0, 16)}…` : row.name}`,
    }));
    return (
        <ChartPanel title="10 อันดับพนักงานที่ลามากที่สุด" description="นับวันลาที่ใช้ทุกประเภทรวมลาป่วย · ค่าเท่ากันเรียงตามรหัสพนักงาน · เลือกชื่อเพื่อดูรายละเอียด">
            {chartRows.length === 0 ? (
                <NoChartData>ไม่มีวันลาที่ใช้ในช่วงที่เลือก</NoChartData>
            ) : (
                <>
                    <div className="mt-4 w-full min-w-0" style={{ height: chartRows.length * 36 + 40 }} role="img" aria-label="กราฟแท่งพนักงานที่ลามากที่สุด เรียงจากมากไปน้อย">
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                            <BarChart layout="vertical" data={chartRows} margin={{ left: 0, right: 24, top: 4, bottom: 4 }} accessibilityLayer>
                                <XAxis type="number" tick={axisTick} tickLine={false} axisLine={false} />
                                <YAxis dataKey="rank" type="category" width={136} tick={{ fill: "var(--content-strong)", fontSize: 12 }} tickLine={false} axisLine={false} />
                                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--surface-subtle)" }} labelFormatter={(_label, payload) => payload[0]?.payload?.name ?? ""} formatter={(value) => [daysTooltip(value), "วันลาที่ใช้"]} />
                                <Bar
                                    dataKey="days"
                                    fill="var(--module-leave-solid)"
                                    isAnimationActive={false}
                                    radius={[0, 4, 4, 0]}
                                    className="cursor-pointer"
                                    onClick={(rectangle) => {
                                        const employee: unknown = rectangle.payload;
                                        if (typeof employee === "object" && employee !== null && "employeeId" in employee && typeof employee.employeeId === "number") {
                                            onSelect(employee.employeeId);
                                        }
                                    }}
                                />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <ol className="mt-2 grid gap-x-6 divide-y divide-border-subtle text-sm md:grid-cols-2 md:divide-y-0" aria-label="อันดับพนักงานและรายละเอียด">
                        {chartRows.map((row, index) => (
                            <li key={row.employeeId} className="flex min-w-0 items-start gap-3 md:border-b md:border-border-subtle">
                                <span className="w-5 shrink-0 pt-3 text-right tabular-nums text-content-muted">{index + 1}</span>
                                <button
                                    type="button"
                                    className="min-h-11 min-w-0 flex-1 rounded-md py-2 text-left text-content-strong underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                                    onClick={() => onSelect(row.employeeId)}
                                >
                                    <span className="block break-words font-medium">{row.name}</span>
                                    <span className="text-xs text-content-muted">
                                        {row.departmentName} · {formatReportDays(row.days)} วัน · ดูรายละเอียด
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ol>
                </>
            )}
        </ChartPanel>
    );
}
