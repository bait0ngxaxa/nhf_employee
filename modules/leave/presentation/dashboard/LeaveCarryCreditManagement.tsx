"use client";

import type { ReactElement } from "react";
import { Pencil, Plus, Search } from "lucide-react";

import { Pagination } from "@/components/Pagination";
import { useDashboardDataContext } from "@/components/dashboard/context/dashboard/DashboardContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/state";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { usePaginationScrollAnchor } from "@/hooks/usePaginationScrollAnchor";
import { formatThaiDate } from "@/lib/helpers/date-helpers";
import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { cn } from "@/lib/ui/utils";

import type { LeaveCarryCreditEmployeeOption, LeaveCarryCreditListItem } from "./api";
import {
    CARRY_CREDIT_LEAVE_TYPE_LABELS,
    LeaveCarryCreditDialog,
    formatCarryCreditDays,
} from "./components/LeaveCarryCreditDialog";
import { useLeaveCarryCreditModel, type LeaveCarryCreditModel } from "./hooks/useLeaveCarryCreditModel";

export function LeaveCarryCreditManagement(): ReactElement {
    const model = useLeaveCarryCreditModel();
    const { user } = useDashboardDataContext();
    const { anchorRef, goToPage } = usePaginationScrollAnchor<HTMLDivElement>({
        currentPage: model.currentPage,
        totalPages: model.totalPages,
        onPageChange: model.setCurrentPage,
    });

    if (model.isLoading) {
        return (
            <div className="space-y-4" aria-busy="true" aria-label="กำลังโหลดยอดลาสะสมเดิม">
                <Skeleton className="h-28 rounded-xl" />
                {[1, 2, 3, 4].map((item) => (
                    <Skeleton key={item} className="h-16 rounded-xl" />
                ))}
            </div>
        );
    }

    if (model.fetchError) {
        return (
            <ErrorState
                title="โหลดข้อมูลยอดลาสะสมเดิมไม่สำเร็จ"
                description="กรุณาลองใหม่อีกครั้ง หากยังพบปัญหาให้ติดต่อผู้ดูแลระบบ"
                action={{ label: "ลองใหม่", onClick: model.retry }}
            />
        );
    }

    return (
        <div className="space-y-6">
            <Card ref={anchorRef} className={cn(DASHBOARD_SCROLL_ANCHOR_CLASS, "border-border-subtle shadow-sm")}>
                <CardHeader className="pb-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                            <CardTitle className="text-lg text-content-heading">เพิ่มยอดลาสะสมเดิม</CardTitle>
                            <p className="mt-1 max-w-prose text-sm text-content-secondary">
                                สำหรับวันลากิจหรือลาพักร้อนที่พนักงานยังเหลือจากก่อนใช้ระบบ หลัง HR ตรวจสอบหลักฐานแล้ว
                                เพิ่มได้หนึ่งรายการต่อพนักงานต่อประเภทการลา
                            </p>
                        </div>
                        {model.year ? (
                            <Badge variant="outline" className="shrink-0 border-module-leave-badge-border bg-module-leave-badge-surface text-module-leave-badge-foreground">
                                ปีการลา {model.year}
                            </Badge>
                        ) : null}
                    </div>
                    <div className="relative mt-4">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-muted" aria-hidden="true" />
                        <Input
                            type="search"
                            aria-label="ค้นหาพนักงาน"
                            placeholder="ค้นหาชื่อ ตำแหน่ง หรือแผนก"
                            value={model.search}
                            onChange={(event) => model.setSearch(event.target.value)}
                            className="pl-9"
                        />
                    </div>
                </CardHeader>
                <CardContent>
                    <EmployeeList model={model} onPageChange={goToPage} />
                </CardContent>
            </Card>

            <RecordedCredits credits={model.credits} onEdit={model.openEdit} />

            {model.dialogTarget ? (
                <LeaveCarryCreditDialog
                    key={model.dialogTarget.mode === "edit" ? model.dialogTarget.credit.id : `grant-${model.dialogTarget.employee.id}`}
                    target={model.dialogTarget}
                    year={model.year}
                    currentEmployeeId={user?.employeeId}
                    onClose={model.closeDialog}
                    onSaved={model.refresh}
                />
            ) : null}
        </div>
    );
}

function EmployeeList({
    model,
    onPageChange,
}: {
    model: LeaveCarryCreditModel;
    onPageChange: (page: number) => void;
}): ReactElement {
    if (model.filteredCount === 0) {
        return (
            <EmptyState
                compact
                title={model.search ? "ไม่พบพนักงานที่ค้นหา" : "ไม่มีพนักงานที่ใช้งานอยู่"}
                description={model.search ? "ลองค้นหาด้วยชื่อ ตำแหน่ง หรือแผนกอื่น" : undefined}
            />
        );
    }

    return (
        <div className="space-y-2">
            <ul className="space-y-2" aria-label="รายชื่อพนักงาน">
                {model.pagedEmployees.map((employee) => (
                    <EmployeeRow
                        key={employee.id}
                        employee={employee}
                        credits={model.getEmployeeCredits(employee.id)}
                        isComplete={model.hasAllCreditTypes(employee.id)}
                        onGrant={model.openGrant}
                    />
                ))}
            </ul>
            <div className="pt-2">
                <Pagination
                    currentPage={model.currentPage}
                    totalPages={model.totalPages}
                    itemsPerPage={model.itemsPerPage}
                    onPageChange={onPageChange}
                    onPreviousPage={() => onPageChange(model.currentPage - 1)}
                    onNextPage={() => onPageChange(model.currentPage + 1)}
                />
            </div>
        </div>
    );
}

function EmployeeRow({
    employee,
    credits,
    isComplete,
    onGrant,
}: {
    employee: LeaveCarryCreditEmployeeOption;
    credits: LeaveCarryCreditListItem[];
    isComplete: boolean;
    onGrant: (employee: LeaveCarryCreditEmployeeOption) => void;
}): ReactElement {
    return (
        <li className="flex flex-col gap-3 rounded-xl border border-border-subtle bg-surface-raised p-3 transition-colors hover:bg-surface-subtle sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
                <p className="break-words font-medium text-content-heading">{employee.name}</p>
                <p className="break-words text-sm text-content-secondary">
                    {employee.position} • {employee.departmentName ?? "ไม่ระบุแผนก"}
                </p>
                {credits.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                        {credits.map((credit) => (
                            <Badge
                                key={credit.id}
                                variant="outline"
                                className="border-module-leave-badge-border bg-module-leave-badge-surface tabular-nums text-module-leave-badge-foreground"
                            >
                                {CARRY_CREDIT_LEAVE_TYPE_LABELS[credit.leaveType]} +{formatCarryCreditDays(credit.days)} วัน
                            </Badge>
                        ))}
                    </div>
                ) : null}
            </div>
            <Button
                type="button"
                variant="outline"
                className="shrink-0"
                disabled={isComplete}
                onClick={() => onGrant(employee)}
                aria-label={isComplete ? `${employee.name} มียอดลาสะสมเดิมครบทุกประเภทแล้ว` : `เพิ่มยอดลาสะสมเดิมให้ ${employee.name}`}
            >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {isComplete ? "เพิ่มครบแล้ว" : "เพิ่มยอด"}
            </Button>
        </li>
    );
}

function RecordedCredits({
    credits,
    onEdit,
}: {
    credits: LeaveCarryCreditListItem[];
    onEdit: (credit: LeaveCarryCreditListItem) => void;
}): ReactElement {
    return (
        <Card className="border-border-subtle shadow-sm">
            <CardHeader className="pb-3">
                <CardTitle className="text-lg text-content-heading">รายการที่บันทึกแล้ว</CardTitle>
                <p className="mt-1 text-sm text-content-secondary">
                    แก้ไขได้เฉพาะรายการของปีการลาปัจจุบัน รายการของปีที่ผ่านมาอ่านอย่างเดียว และไม่มีการลบ
                </p>
            </CardHeader>
            <CardContent>
                {credits.length === 0 ? (
                    <EmptyState compact title="ยังไม่มีรายการยอดลาสะสมเดิม" description="เมื่อบันทึกแล้ว รายการจะแสดงที่นี่พร้อมผู้บันทึกและประวัติการแก้ไข" />
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>พนักงาน</TableHead>
                                <TableHead>ประเภท</TableHead>
                                <TableHead className="text-right">จำนวนวัน</TableHead>
                                <TableHead>ปีการลา</TableHead>
                                <TableHead>ผู้บันทึก</TableHead>
                                <TableHead>วันที่บันทึก</TableHead>
                                <TableHead><span className="sr-only">การดำเนินการ</span></TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {credits.map((credit) => (
                                <TableRow key={credit.id}>
                                    <TableCell className="min-w-40 font-medium text-content-heading">{credit.employeeName}</TableCell>
                                    <TableCell className="whitespace-nowrap">{CARRY_CREDIT_LEAVE_TYPE_LABELS[credit.leaveType]}</TableCell>
                                    <TableCell className="text-right tabular-nums">{formatCarryCreditDays(credit.days)}</TableCell>
                                    <TableCell className="tabular-nums">{credit.year}</TableCell>
                                    <TableCell className="min-w-32">
                                        <span className="break-words">{credit.createdByName ?? "ไม่พบผู้ใช้"}</span>
                                        {credit.isSelfGrant ? (
                                            <Badge variant="outline" className="ml-1.5 border-status-warning-border bg-status-warning-surface text-status-warning-strong">
                                                เพิ่มให้ตนเอง
                                            </Badge>
                                        ) : null}
                                    </TableCell>
                                    <TableCell className="whitespace-nowrap tabular-nums">{formatThaiDate(credit.createdAt)}</TableCell>
                                    <TableCell className="text-right">
                                        {credit.isEditable ? (
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                onClick={() => onEdit(credit)}
                                                aria-label={`แก้ไขยอดลาสะสมเดิมของ ${credit.employeeName}`}
                                            >
                                                <Pencil className="h-4 w-4" aria-hidden="true" />
                                                แก้ไข
                                            </Button>
                                        ) : (
                                            <span className="text-xs text-content-muted">อ่านอย่างเดียว</span>
                                        )}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </CardContent>
        </Card>
    );
}
