import { Badge } from "@/components/ui/badge";
import type { ApproverEmployeeItem } from "../api";

interface ApproverTableProps {
    employees: ApproverEmployeeItem[];
    allEmployees: ApproverEmployeeItem[];
    assignments: Map<number, number | null>;
    noApproverValue: string;
    formatName: (employee: { firstName: string; lastName: string; nickname: string | null }) => string;
    getManagerId: (employee: ApproverEmployeeItem) => number | null;
    hasUnusableApprover: (employee: ApproverEmployeeItem) => boolean;
    onAssign: (employeeId: number, rawValue: string) => void;
}

function EmployeeRow({
    employee,
    managerId,
    isApproverUnusable,
    hasChange,
    allEmployees,
    noApproverValue,
    formatName,
    onAssign,
}: {
    employee: ApproverEmployeeItem;
    managerId: number | null;
    isApproverUnusable: boolean;
    hasChange: boolean;
    allEmployees: ApproverEmployeeItem[];
    noApproverValue: string;
    formatName: (employee: { firstName: string; lastName: string; nickname: string | null }) => string;
    onAssign: (employeeId: number, value: string) => void;
}) {
    return (
        <div
            className={`flex flex-col gap-3 rounded-xl border p-3 transition-colors sm:flex-row sm:items-center ${
                hasChange
                    ? "border-brand-border-strong bg-brand-surface"
                    : !managerId || isApproverUnusable
                      ? "border-status-warning-border bg-status-warning-surface"
                      : "border-border-subtle bg-surface-raised hover:bg-surface-subtle"
            }`}
        >
            <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                    <span className="break-words font-medium text-content-heading">{formatName(employee)}</span>
                    {hasChange ? (
                        <Badge variant="outline" className="border-brand-border-strong text-xs text-brand-emphasis">
                            แก้ไขแล้ว
                        </Badge>
                    ) : null}
                    {!managerId && !hasChange ? (
                        <Badge variant="outline" className="border-status-warning-border-strong text-xs text-status-warning-foreground">
                            ยังไม่กำหนด
                        </Badge>
                    ) : null}
                    {isApproverUnusable && !hasChange ? (
                        <Badge variant="outline" className="border-status-warning-border-strong text-xs text-status-warning-foreground">
                            ผู้อนุมัติใช้งานไม่ได้
                        </Badge>
                    ) : null}
                </div>
                <p className="break-words text-sm text-content-secondary">
                    {employee.position} • {employee.dept?.name ?? "ไม่ระบุแผนก"}
                </p>
            </div>

            <select
                value={managerId ? String(managerId) : noApproverValue}
                onChange={(event) => onAssign(employee.id, event.target.value)}
                className="h-11 w-full rounded-md border border-border-strong bg-surface-raised px-3 text-sm text-content-body focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:w-[240px]"
                aria-label={`เลือกผู้อนุมัติสำหรับ ${formatName(employee)}`}
            >
                <option value={noApproverValue}>- ไม่ระบุ -</option>
                {managerId && isApproverUnusable ? (
                    <option value={String(managerId)} disabled>
                        ผู้อนุมัติเดิม (ใช้งานไม่ได้)
                    </option>
                ) : null}
                {allEmployees
                    .filter((candidate) => candidate.id !== employee.id && candidate.canApproveLeave)
                    .map((candidate) => (
                        <option key={candidate.id} value={String(candidate.id)}>
                            {formatName(candidate)} {candidate.dept ? `(${candidate.dept.name})` : ""}
                        </option>
                    ))}
            </select>
        </div>
    );
}

export function ApproverTable({
    employees,
    allEmployees,
    assignments,
    noApproverValue,
    formatName,
    getManagerId,
    hasUnusableApprover,
    onAssign,
}: ApproverTableProps) {
    if (employees.length === 0) {
        return (
            <div className="rounded-xl border border-dashed border-border-strong p-8 text-center">
                <p className="text-sm font-medium text-content-strong">
                    ไม่พบพนักงานที่ตรงกับการค้นหา
                </p>
                <p className="mt-1 text-sm text-content-muted">
                    ลองเปลี่ยนคำค้นหาหรือตัวกรองผู้อนุมัติ
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-2">
            {employees.map((employee) => (
                <EmployeeRow
                    key={employee.id}
                    employee={employee}
                    managerId={getManagerId(employee)}
                    isApproverUnusable={hasUnusableApprover(employee)}
                    hasChange={assignments.has(employee.id)}
                    allEmployees={allEmployees}
                    noApproverValue={noApproverValue}
                    formatName={formatName}
                    onAssign={onAssign}
                />
            ))}
        </div>
    );
}
