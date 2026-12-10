"use client";

import { type ReactElement } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Card,
    CardContent,
    CardDescription,
    CardTitle,
} from "@/components/ui/card";
import { Search, RefreshCw, X } from "lucide-react";
import { Pagination } from "@/components/Pagination";
import { ErrorState } from "@/components/ui/state";
import { useAuditLogsContext } from "./AuditLogsContext";
import type { AuditLog } from "./types";
import {
    AUDIT_ACTION_FILTER_OPTIONS,
    AUDIT_ENTITY_TYPE_OPTIONS,
} from "./registry";
import {
    formatAuditLogDisplay,
    type AuditLogDisplay,
} from "./display";
import { usePaginationScrollAnchor } from "@/hooks/usePaginationScrollAnchor";
import { formatThaiDateTime } from "@/lib/helpers/date-helpers";
import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { cn } from "@/lib/ui/utils";
import { getUserDisplayName } from "@/shared/identity/display";
import { AuditActionBadge } from "./AuditActionBadge";
import { AuditLogViewerSkeleton } from "./AuditLogSkeletons";

interface AuditLogViewerProps {
    className?: string;
}

interface AuditLogMobileCardProps {
    log: AuditLog;
    display: AuditLogDisplay;
}

function AuditChangedDetails({
    changedFields,
}: Pick<AuditLogDisplay, "changedFields">): ReactElement | null {
    if (changedFields.length === 0) return null;

    return (
        <details className="group text-sm text-content-neutral-secondary">
            <summary className="w-fit cursor-pointer rounded-sm font-medium text-content-neutral-primary outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                ดูรายละเอียด ({changedFields.length.toLocaleString("th-TH")})
            </summary>
            <ul className="mt-2 space-y-1 border-l border-border-neutral-default pl-3">
                {changedFields.map((field) => (
                    <li
                        key={field}
                        className="leading-6 [overflow-wrap:anywhere]"
                    >
                        {field}
                    </li>
                ))}
            </ul>
        </details>
    );
}

function AuditLogMobileCard({
    log,
    display,
}: AuditLogMobileCardProps): ReactElement {
    return (
        <article className="space-y-4 rounded-xl border border-border-neutral-default bg-surface-raised p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <AuditActionBadge
                    action={log.action}
                    className="max-w-full"
                />
                <time
                    dateTime={log.createdAt}
                    className="text-xs font-medium text-content-neutral-secondary"
                >
                    {formatThaiDateTime(log.createdAt)}
                </time>
            </div>
            <p className="text-sm leading-6 text-content-neutral-strong [overflow-wrap:anywhere]">
                {display.summary}
            </p>
            <AuditChangedDetails changedFields={display.changedFields} />
            <dl className="grid gap-3 border-t border-border-neutral-muted pt-3 sm:grid-cols-2">
                <div className="min-w-0">
                    <dt className="text-xs font-semibold text-content-neutral-muted">
                        ผู้ดำเนินการ
                    </dt>
                    <dd className="mt-1 min-w-0 text-sm text-content-neutral-primary [overflow-wrap:anywhere]">
                        <span className="font-medium">
                            {log.user
                                ? getUserDisplayName(log.user, "-")
                                : "-"}
                        </span>
                        <span className="mt-0.5 block text-xs text-content-neutral-secondary [overflow-wrap:anywhere]">
                            {log.userEmail || "-"}
                        </span>
                    </dd>
                </div>
                <div className="min-w-0">
                    <dt className="text-xs font-semibold text-content-neutral-muted">
                        ข้อมูลที่เกี่ยวข้อง
                    </dt>
                    <dd className="mt-1 text-sm text-content-neutral-strong [overflow-wrap:anywhere]">
                        {display.entityReference}
                    </dd>
                </div>
                <div className="min-w-0 sm:col-span-2">
                    <dt className="text-xs font-semibold text-content-neutral-muted">
                        ที่อยู่ IP
                    </dt>
                    <dd className="mt-1 text-sm text-content-neutral-secondary [overflow-wrap:anywhere]">
                        {log.ipAddress || "-"}
                    </dd>
                </div>
            </dl>
        </article>
    );
}


export function AuditLogViewer({ className }: AuditLogViewerProps) {
    const {
        filteredLogs,
        isLoading,
        error,
        currentPage,
        setCurrentPage,
        totalPages,
        actionFilter,
        setActionFilter,
        entityTypeFilter,
        setEntityTypeFilter,
        searchTerm,
        setSearchTerm,
        refresh,
    } = useAuditLogsContext();
    const { anchorRef, goToPage } = usePaginationScrollAnchor<HTMLDivElement>({
        currentPage,
        totalPages,
        onPageChange: setCurrentPage,
    });

    const isInitialLoading =
        isLoading
        && filteredLogs.length === 0
        && currentPage === 1
        && actionFilter === "all"
        && entityTypeFilter === "all"
        && searchTerm.trim().length === 0;

    if (isInitialLoading) {
        return <AuditLogViewerSkeleton />;
    }

    if (error) {
        return (
            <ErrorState
                title="โหลดบันทึกการใช้งานไม่สำเร็จ"
                description={error}
                action={{
                    label: "โหลดใหม่",
                    onClick: refresh,
                    icon: <RefreshCw className="h-4 w-4" aria-hidden="true" />,
                }}
            />
        );
    }

    const hasActiveFilters =
        searchTerm.trim().length > 0
        || actionFilter !== "all"
        || entityTypeFilter !== "all";

    const clearFilters = (): void => {
        setSearchTerm("");
        setActionFilter("all");
        setEntityTypeFilter("all");
    };

    return (
        <Card
            ref={anchorRef}
            className={cn(DASHBOARD_SCROLL_ANCHOR_CLASS, className ?? "rounded-xl border-border-subtle shadow-none")}
        >
            <CardContent className="space-y-5 pt-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                        <CardTitle className="text-lg [overflow-wrap:anywhere]">รายการกิจกรรม</CardTitle>
                        <CardDescription className="mt-1">
                            ค้นหาและตรวจสอบการดำเนินการที่เกิดขึ้นในระบบ
                        </CardDescription>
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={refresh}
                        className="flex w-full items-center gap-2 sm:w-auto"
                    >
                        <RefreshCw className="h-4 w-4" />
                        รีเฟรช
                    </Button>
                </div>

                {/* Filters */}
                <div className="flex flex-col gap-3 border-y border-border-subtle py-4 sm:flex-row sm:flex-wrap sm:items-center">
                    <div className="relative min-w-0 flex-1 sm:min-w-[200px]">
                        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-content-neutral-subtle h-4 w-4" />
                        <Input
                            id="audit-search"
                            type="text"
                            aria-label="ค้นหาในบันทึกการใช้งาน"
                            placeholder="ค้นหาผู้ดำเนินการหรือรายละเอียดเหตุการณ์"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="pl-10"
                        />
                    </div>
                    <Select
                        value={actionFilter}
                        onValueChange={setActionFilter}
                    >
                        <SelectTrigger className="w-full sm:w-[180px]">
                            <SelectValue placeholder="ประเภทการดำเนินการ" />
                        </SelectTrigger>
                        <SelectContent>
                            {AUDIT_ACTION_FILTER_OPTIONS.map((option) => (
                                <SelectItem
                                    key={option.value}
                                    value={option.value}
                                >
                                    {option.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Select
                        value={entityTypeFilter}
                        onValueChange={setEntityTypeFilter}
                    >
                        <SelectTrigger className="w-full sm:w-[150px]">
                            <SelectValue placeholder="ประเภทข้อมูล" />
                        </SelectTrigger>
                        <SelectContent>
                            {AUDIT_ENTITY_TYPE_OPTIONS.map((option) => (
                                <SelectItem
                                    key={option.value}
                                    value={option.value}
                                >
                                    {option.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {hasActiveFilters ? (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={clearFilters}
                            className="w-full text-content-secondary sm:w-auto"
                        >
                            <X className="h-4 w-4" aria-hidden="true" />
                            ล้างตัวกรอง
                        </Button>
                    ) : null}
                </div>

                {/* Mobile list */}
                <div className="space-y-3 xl:hidden">
                    {isLoading && filteredLogs.length === 0 ? (
                        <div className="rounded-xl border border-border-neutral-muted px-4 py-8 text-center text-sm text-content-neutral-muted">
                            กำลังโหลดข้อมูล...
                        </div>
                    ) : filteredLogs.length === 0 ? (
                        <div className="rounded-xl border border-border-neutral-muted px-4 py-8 text-center text-sm text-content-neutral-muted">
                            ไม่พบข้อมูล
                        </div>
                    ) : (
                        filteredLogs.map((log) => (
                            <AuditLogMobileCard
                                key={log.id}
                                log={log}
                                display={formatAuditLogDisplay(log)}
                            />
                        ))
                    )}
                </div>

                {/* Desktop table */}
                <div className="hidden overflow-x-auto rounded-lg border xl:block">
                    <table className="min-w-full divide-y divide-border-neutral-default tabular-nums">
                        <thead className="bg-surface-neutral-subtle">
                            <tr>
                                <th className="px-4 py-3 text-left text-xs font-medium text-content-neutral-muted">
                                    เวลา
                                </th>
                                <th className="px-4 py-3 text-left text-xs font-medium text-content-neutral-muted">
                                    เหตุการณ์
                                </th>
                                <th className="px-4 py-3 text-left text-xs font-medium text-content-neutral-muted">
                                    ผู้ดำเนินการ
                                </th>
                                <th className="px-4 py-3 text-left text-xs font-medium text-content-neutral-muted">
                                    ข้อมูลที่เกี่ยวข้อง
                                </th>
                                <th className="px-4 py-3 text-left text-xs font-medium text-content-neutral-muted">
                                    ที่อยู่ IP
                                </th>
                            </tr>
                        </thead>
                        <tbody className="bg-surface-raised divide-y divide-border-neutral-default">
                            {isLoading && filteredLogs.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="px-4 py-8 text-center text-content-neutral-muted"
                                    >
                                        กำลังโหลดข้อมูล...
                                    </td>
                                </tr>
                            ) : filteredLogs.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="px-4 py-8 text-center text-content-neutral-muted"
                                    >
                                        ไม่พบข้อมูล
                                    </td>
                                </tr>
                            ) : (
                                filteredLogs.map((log) => {
                                    const display = formatAuditLogDisplay(log);

                                    return (
                                        <tr
                                            key={log.id}
                                            className="hover:bg-surface-neutral-subtle"
                                        >
                                            <td className="px-4 py-3 text-sm text-content-neutral-secondary whitespace-nowrap align-top">
                                                {formatThaiDateTime(log.createdAt)}
                                            </td>
                                            <td className="px-4 py-3 align-top min-w-[320px]">
                                                <div className="flex flex-col gap-2">
                                                    <AuditActionBadge
                                                        action={log.action}
                                                        className="w-fit"
                                                    />
                                                    <p className="max-w-[64ch] text-sm leading-6 text-content-neutral-strong">
                                                        {display.summary}
                                                    </p>
                                                    <AuditChangedDetails
                                                        changedFields={display.changedFields}
                                                    />
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 text-sm align-top">
                                                <div className="font-medium text-content-neutral-primary">
                                                    {log.user
                                                        ? getUserDisplayName(log.user, "-")
                                                        : "-"}
                                                </div>
                                                <div className="text-content-neutral-secondary text-xs">
                                                    {log.userEmail || "-"}
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 text-sm align-top">
                                                <span className="text-content-neutral-strong">
                                                    {display.entityReference}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-sm text-content-neutral-secondary align-top">
                                                {log.ipAddress || "-"}
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                    <Pagination
                        currentPage={currentPage}
                        totalPages={totalPages}
                        itemsPerPage={15}
                        onPageChange={goToPage}
                        onPreviousPage={() => goToPage(currentPage - 1)}
                        onNextPage={() => goToPage(currentPage + 1)}
                    />
                )}
            </CardContent>
        </Card>
    );
}
