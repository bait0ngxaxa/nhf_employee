import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Search } from "lucide-react";
import type { ApproverEmployeeItem } from "../api";
import { UNUSABLE_APPROVER_FILTER } from "../hooks/useApproverManagementModel";

interface ApproverFiltersProps {
    search: string;
    filterApprover: string;
    activeApprovers: ApproverEmployeeItem[];
    hasUnusableApprovers: boolean;
    formatName: (employee: { firstName: string; lastName: string; nickname: string | null }) => string;
    onSearchChange: (value: string) => void;
    onFilterChange: (value: string) => void;
}

export function ApproverFilters({
    search,
    filterApprover,
    activeApprovers,
    hasUnusableApprovers,
    formatName,
    onSearchChange,
    onFilterChange,
}: ApproverFiltersProps) {
    return (
        <div className="flex flex-col sm:flex-row gap-3 mt-4">
            <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-muted" aria-hidden="true" />
                <Input
                    aria-label="ค้นหาพนักงาน"
                    placeholder="ค้นหาชื่อ อีเมล หรือแผนก"
                    value={search}
                    onChange={(event) => onSearchChange(event.target.value)}
                    className="pl-9"
                />
            </div>
            <Select value={filterApprover} onValueChange={onFilterChange}>
                <SelectTrigger className="w-full sm:w-[220px]" aria-label="กรองตามผู้อนุมัติ">
                    <SelectValue placeholder="กรองตามผู้อนุมัติ" />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="all">ทั้งหมด</SelectItem>
                    <SelectItem value="unassigned">ยังไม่กำหนด</SelectItem>
                    {hasUnusableApprovers || filterApprover === UNUSABLE_APPROVER_FILTER ? (
                        <SelectItem value={UNUSABLE_APPROVER_FILTER}>ผู้อนุมัติใช้งานไม่ได้</SelectItem>
                    ) : null}
                    {activeApprovers.map((approver) => (
                        <SelectItem key={approver.id} value={String(approver.id)}>
                            {formatName(approver)}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}
