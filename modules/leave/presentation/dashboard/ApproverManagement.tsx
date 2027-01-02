"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Loader2, Save, TriangleAlert } from "lucide-react";
import { useApproverManagementModel } from "./hooks/useApproverManagementModel";
import { LEAVE_THEME_BUTTON_CLASS } from "./leaveTheme";
import { ApproverStats } from "./components/ApproverStats";
import { ApproverFilters } from "./components/ApproverFilters";
import { ApproverTable } from "./components/ApproverTable";
import { Pagination } from "@/components/Pagination";
import { usePaginationScrollAnchor } from "@/hooks/usePaginationScrollAnchor";
import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { cn } from "@/lib/ui/utils";

export function ApproverManagement() {
    const model = useApproverManagementModel();
    const { anchorRef, goToPage } = usePaginationScrollAnchor<HTMLDivElement>({
        currentPage: model.currentPage,
        totalPages: model.totalPages,
        onPageChange: model.setCurrentPage,
    });

    if (model.isLoading) {
        return (
            <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {[1, 2, 3].map((item) => (
                        <Skeleton key={item} className="h-20 rounded-xl" />
                    ))}
                </div>
                <Skeleton className="h-12 rounded-xl" />
                {[1, 2, 3, 4, 5].map((item) => (
                    <Skeleton key={item} className="h-16 rounded-xl" />
                ))}
            </div>
        );
    }

    if (model.fetchError) {
        return (
            <Card className="border-status-danger-border bg-status-danger-surface p-8 text-center shadow-none">
                <p className="text-sm font-medium text-status-danger-heading">
                    ไม่สามารถโหลดข้อมูลผู้อนุมัติได้
                </p>
                <p className="mt-1 text-sm text-status-danger-strong">
                    กรุณาลองรีเฟรชหน้าอีกครั้ง หากยังพบปัญหาให้ติดต่อผู้ดูแลระบบ
                </p>
            </Card>
        );
    }

    return (
        <div className="space-y-6" data-navigation-dirty={model.assignments.size > 0} data-navigation-submitting={model.isSaving} data-navigation-unresolved={model.assignments.size > 0 && model.saveMsg?.type === "err"} data-navigation-recovery="ยังยืนยันผลการกำหนดผู้อนุมัติไม่ได้ กรุณาลองบันทึกรายการเดิมอีกครั้งก่อนเปลี่ยนหน้า">
            <ApproverStats
                totalEmployees={model.employees.length}
                activeApprovers={model.activeApprovers.length}
                unassignedCount={model.unassignedCount}
            />

            <Card ref={anchorRef} className={cn(DASHBOARD_SCROLL_ANCHOR_CLASS, "border-border-subtle shadow-sm")}>
                <CardHeader className="pb-4">
                    <div className="min-w-0">
                        <CardTitle className="text-lg text-content-heading">
                            กำหนดผู้อนุมัติ
                        </CardTitle>
                        <p className="mt-1 text-sm text-content-secondary">
                            เลือกผู้อนุมัติการลาของพนักงานแต่ละคน
                        </p>
                    </div>

                    {model.saveMsg ? (
                        <div
                            role="status"
                            className={`px-4 py-2 rounded-lg text-sm mt-2 border ${
                                model.saveMsg.type === "ok"
                                    ? "bg-status-success-surface border-status-success-border text-status-success-foreground"
                                    : "bg-status-error-surface border-status-error-border text-status-error-foreground"
                            }`}
                        >
                            {model.saveMsg.text}
                        </div>
                    ) : null}

                    <ApproverFilters
                        search={model.search}
                        filterApprover={model.filterApprover}
                        activeApprovers={model.activeApprovers}
                        hasUnusableApprovers={model.unusableApproverCount > 0}
                        formatName={model.formatName}
                        onSearchChange={model.setSearch}
                        onFilterChange={model.setFilterApprover}
                    />
                </CardHeader>

                <CardContent>
                    {model.unusableApproverCount > 0 ? (
                        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-status-warning-border bg-status-warning-surface p-4">
                            <div role="status" className="flex min-w-0 flex-[1_1_16rem] gap-3 text-status-warning-strong">
                                <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-status-warning-foreground" />
                                <p className="min-w-0 text-sm/6 font-medium">
                                    มี {model.unusableApproverCount} คนที่ผู้อนุมัติใช้งานไม่ได้ จึงยื่นคำขอลาไม่ได้
                                </p>
                            </div>
                            <Button type="button" variant="outline" onClick={model.showUnusableApprovers}>
                                ดูรายชื่อ
                            </Button>
                        </div>
                    ) : null}
                    <ApproverTable
                        employees={model.pagedEmployees}
                        allEmployees={model.employees}
                        assignments={model.assignments}
                        noApproverValue={model.NO_APPROVER_VALUE}
                        formatName={model.formatName}
                        getManagerId={model.getManagerId}
                        hasUnusableApprover={model.hasUnusableApprover}
                        onAssign={model.handleAssign}
                    />

                    <div className="mt-4">
                        <Pagination
                            currentPage={model.currentPage}
                            totalPages={model.totalPages}
                            itemsPerPage={model.itemsPerPage}
                            onPageChange={goToPage}
                            onPreviousPage={() => goToPage(model.currentPage - 1)}
                            onNextPage={() => goToPage(model.currentPage + 1)}
                        />
                    </div>
                </CardContent>
            </Card>

            {model.assignments.size > 0 ? (
                <div className="dashboard-floating-action fixed bottom-[calc(var(--dashboard-mobile-nav-height,0px)+1rem+env(safe-area-inset-bottom))] left-1/2 z-30 w-[calc(100vw-1.5rem)] max-w-3xl -translate-x-1/2 lg:bottom-4 lg:z-50">
                    <div
                        role="status"
                        className="flex items-center justify-between gap-3 rounded-lg border border-module-leave-border bg-surface-raised px-4 py-3 shadow-md"
                    >
                        <div className="min-w-0">
                            <p className="text-sm font-semibold text-module-leave-badge-foreground">
                                มีรายการที่ยังไม่บันทึก {model.assignments.size} รายการ
                            </p>
                            <p className="text-xs text-content-secondary">
                                กดบันทึกเพื่ออัปเดตผู้อนุมัติลา
                            </p>
                        </div>
                        <Button
                            onClick={model.handleSave}
                            disabled={model.isSaving}
                            className={`shrink-0 ${LEAVE_THEME_BUTTON_CLASS}`}
                        >
                            {model.isSaving ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ) : (
                                <Save className="h-4 w-4" aria-hidden="true" />
                            )}
                            บันทึก ({model.assignments.size})
                        </Button>
                    </div>
                </div>
            ) : null}
        </div>
    );
}
