"use client";

import { Button } from "@/components/ui/button";
import { EmployeeTable } from "./EmployeeTable";
import { EmployeeSearchControls } from "./EmployeeSearchControls";
import { EmployeeModals } from "./EmployeeModals";
import { Pagination } from "@/components/Pagination";
import { usePaginationScrollAnchor } from "@/hooks/usePaginationScrollAnchor";
import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { cn } from "@/lib/ui/utils";
import type { EmployeeListProps } from "./types";
import { AlertCircle, SearchX, Sparkles, UsersRound } from "lucide-react";

import { getEmployeeStatusLabel } from "./formatters";
import { useCallback, useState, type RefObject } from "react";
import { useEmployeeDataContext, useEmployeeUIContext } from "./context/EmployeeContext";
import { EmployeeListSkeleton } from "./EmployeeSkeletons";
import type { Employee } from "./types";

export function EmployeeList({ employeeCapabilities }: EmployeeListProps) {
    const {
        employees,
        currentEmployees,
        totalEmployees,
        totalPages,
        isLoading,
        error,
        triggerRefresh,
    } = useEmployeeDataContext();

    const {
        debouncedSearchTerm,

        statusFilter,

        currentPage,
        itemsPerPage,
        handlePageChange,
        handleExportXlsx,
    } = useEmployeeUIContext();
    // The directory region is both the pagination scroll anchor and the
    // details dialogs' focus fallback, so it carries the hook's ref only.
    const { anchorRef: directoryRef, goToPage } = usePaginationScrollAnchor<HTMLDivElement>({
        currentPage,
        totalPages,
        onPageChange: handlePageChange,
    });
    const canReadEmployees = employeeCapabilities?.canReadEmployees === true;
    const canUpdateEmployees = employeeCapabilities?.canUpdateEmployees === true;

    if (!canReadEmployees) {
        return null;
    }

    // Show full skeleton only for the very first unfiltered load.
    // Keep search controls mounted during filtering/searching to avoid input focus loss.
    const isInitialLoading =
        isLoading
        && employees.length === 0
        && totalEmployees === 0
        && debouncedSearchTerm.trim().length === 0
        && statusFilter === "all";

    // Request an XLSX export using the current filters.
    const onExportClick = async (): Promise<void> => {
        await handleExportXlsx();
    };

    // Calculate display range
    const hasActiveFilters =
        debouncedSearchTerm.trim().length > 0 || statusFilter !== "all";
    const startIndex =
        totalEmployees === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1;
    const endIndex =
        totalEmployees === 0
            ? 0
            : Math.min((currentPage - 1) * itemsPerPage + employees.length, totalEmployees);
    const emptyTitle = error
        ? "โหลดรายชื่อพนักงานไม่สำเร็จ"
        : hasActiveFilters
          ? "ไม่พบพนักงานที่ตรงกับเงื่อนไข"
          : "ยังไม่มีข้อมูลพนักงาน";
    const emptyMessage = error
        ? error
        : hasActiveFilters
          ? "ลองปรับคำค้นหา สถานะ หรือเคลียร์ตัวกรองเพื่อดูรายชื่อทั้งหมด"
          : "เมื่อเพิ่มพนักงานแล้ว รายชื่อและข้อมูลติดต่อจะแสดงที่นี่";

    return (
        <div
            ref={directoryRef}
            role="region"
            aria-label="รายชื่อพนักงาน"
            tabIndex={-1}
            className={cn(
                DASHBOARD_SCROLL_ANCHOR_CLASS,
                "rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            )}
        >
            {isInitialLoading ? <EmployeeListSkeleton /> : null}
            {/* Keep the edit session mounted even when the directory shows its loading shell. */}
            <div className={isInitialLoading ? "hidden" : "space-y-6"}>
            {/* Search, Filter and Export Controls */}
            <EmployeeSearchControls
                canExportEmployees={employeeCapabilities?.canExportEmployees === true}
                onExportClick={onExportClick}
            />

            {/* Results Summary */}
            <div className="flex flex-col gap-3 rounded-xl border border-border-subtle bg-surface-subtle/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm text-content-body">
                    <span className="font-semibold text-content-heading">
                        แสดงผล {startIndex}-{endIndex}
                    </span>{" "}
                    จาก {totalEmployees} คน
                    <div className="mt-2 flex flex-wrap gap-2">
                        {statusFilter !== "all" ? (
                            <span className="inline-flex max-w-full items-center rounded-full bg-brand-surface-strong px-2.5 py-1 text-xs font-medium text-brand-heading">
                                <span className="truncate">
                                    สถานะ: {getEmployeeStatusLabel(statusFilter)}
                                </span>
                            </span>
                        ) : null}
                        {debouncedSearchTerm ? (
                            <span className="inline-flex max-w-full items-center rounded-full bg-status-success-surface-strong px-2.5 py-1 text-xs font-medium text-status-success-strong">
                                <span className="truncate">
                                    ค้นหา: &quot;{debouncedSearchTerm}&quot;
                                </span>
                            </span>
                        ) : null}
                    </div>
                </div>
                {totalPages > 1 ? (
                    <div className="shrink-0 text-sm font-medium text-content-secondary">
                        หน้า {currentPage} จาก {totalPages}
                    </div>
                ) : null}
            </div>

            {/* Employee Table */}
            {employees.length === 0 ? (
                <EmployeeEmptyState
                    title={emptyTitle}
                    message={emptyMessage}
                    type={
                        error
                            ? "error"
                            : hasActiveFilters
                              ? "filtered"
                              : "empty"
                    }
                    onRetry={error ? triggerRefresh : undefined}
                />
            ) : null}
            {canUpdateEmployees ? (
                    <EmployeeEditCapabilitySession
                        tableKey={JSON.stringify([debouncedSearchTerm, statusFilter, currentPage, itemsPerPage])}
                        employees={currentEmployees}
                        detailsFocusFallbackRef={directoryRef}
                    />
                ) : (
                    <EmployeeTable
                        key={JSON.stringify([debouncedSearchTerm, statusFilter, currentPage, itemsPerPage])}
                        employees={currentEmployees}
                        detailsFocusFallbackRef={directoryRef}
                        canUpdateEmployees={false}
                    />
                )}

            {/* Pagination Controls */}
            <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                itemsPerPage={itemsPerPage}
                onPageChange={goToPage}
                onPreviousPage={() => goToPage(currentPage - 1)}
                onNextPage={() => goToPage(currentPage + 1)}
            />
            </div>
        </div>
    );
}

function EmployeeEditCapabilitySession({
    employees,
    tableKey,
    detailsFocusFallbackRef,
}: {
    employees: Employee[];
    tableKey: string;
    detailsFocusFallbackRef: RefObject<HTMLDivElement | null>;
}) {
    const { handleEmployeeUpdate } = useEmployeeUIContext();
    const [employeeToEdit, setEmployeeToEdit] = useState<Employee | null>(null);

    const handleEditEmployee = useCallback((employee: Employee): void => {
        setEmployeeToEdit(employee);
    }, []);
    const handleCloseEditForm = useCallback((): void => {
        setEmployeeToEdit(null);
    }, []);
    const handleEditSuccess = useCallback((): void => {
        if (!employeeToEdit) {
            return;
        }

        handleEmployeeUpdate(employeeToEdit);
        setEmployeeToEdit(null);
    }, [employeeToEdit, handleEmployeeUpdate]);

    return (
        <>
            <EmployeeTable
                key={tableKey}
                employees={employees}
                detailsFocusFallbackRef={detailsFocusFallbackRef}
                canUpdateEmployees
                onEditEmployee={handleEditEmployee}
            />
            <EmployeeModals
                employee={employeeToEdit}
                isOpen={employeeToEdit !== null}
                onClose={handleCloseEditForm}
                onSuccess={handleEditSuccess}
            />
        </>
    );
}

function EmployeeEmptyState({
    title,
    message,
    type,
    onRetry,
}: {
    title: string;
    message: string;
    type: "empty" | "filtered" | "error";
    onRetry?: () => Promise<void>;
}) {
    const Icon =
        type === "error" ? AlertCircle : type === "filtered" ? SearchX : UsersRound;
    const toneClass =
        type === "error"
            ? "border-status-error-border bg-status-error-surface text-status-error-foreground"
            : "border-border-subtle bg-surface-raised text-content-body";
    const iconClass =
        type === "error"
            ? "bg-status-error-surface-strong text-status-error-foreground"
            : type === "filtered"
              ? "bg-status-warning-surface-strong text-status-warning-foreground"
              : "bg-brand-surface-strong text-brand-emphasis";

    return (
        <div className={`rounded-xl border p-8 text-center ${toneClass}`}>
            <div className="mx-auto flex max-w-md flex-col items-center">
                <div
                    className={`mb-4 flex h-12 w-12 items-center justify-center rounded-xl ${iconClass}`}
                >
                    <Icon className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3 className="text-base font-semibold text-content-heading">
                    {title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-current [overflow-wrap:anywhere]">
                    {message}
                </p>
                {type === "empty" ? (
                    <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-brand-surface px-3 py-1.5 text-xs font-medium text-brand-heading">
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        พร้อมจัดระเบียบทีมเมื่อมีข้อมูลแรก
                    </div>
                ) : null}
                {onRetry ? (
                    <Button
                        type="button"
                        variant="outline"
                        className="mt-5 rounded-lg border-status-error-border bg-surface-raised text-status-error-foreground hover:bg-status-error-surface hover:text-status-error-strong"
                        onClick={() => void onRetry()}
                    >
                        โหลดอีกครั้ง
                    </Button>
                ) : null}
            </div>
        </div>
    );
}
