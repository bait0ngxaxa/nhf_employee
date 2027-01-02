import { useCallback, useMemo, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { getEmployeeDisplayName } from "@/modules/employee/client";
import {
    fetchApproverEmployees,
    saveApproverAssignments,
    type ApproverEmployeeItem,
} from "../api";

const NO_APPROVER_VALUE = "";
export const UNUSABLE_APPROVER_FILTER = "unusable";
const APPROVER_SAVE_SUCCESS_MESSAGE = "บันทึกการกำหนดผู้อนุมัติเรียบร้อยแล้ว";
const APPROVER_SAVE_ERROR_MESSAGE = "บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
const APPROVER_ITEMS_PER_PAGE = 25;

export function useApproverManagementModel() {
    const { data, error: fetchError, isLoading, mutate } = useSWR<ApproverEmployeeItem[]>(
        "leave-approver-employees",
        fetchApproverEmployees,
        { revalidateOnFocus: false },
    );

    const employees = useMemo(() => data ?? [], [data]);
    const [assignments, setAssignments] = useState<Map<number, number | null>>(new Map());
    const [isSaving, setIsSaving] = useState(false);
    const [search, setSearch] = useState("");
    const [filterApprover, setFilterApprover] = useState("all");
    const [currentPage, setCurrentPage] = useState(1);
    const [saveMsg, setSaveMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

    const getManagerId = useCallback(
        (employee: ApproverEmployeeItem): number | null =>
            assignments.has(employee.id) ? (assignments.get(employee.id) ?? null) : employee.managerId,
        [assignments],
    );

    const usableApproverIds = useMemo(
        () => new Set(employees.filter((employee) => employee.canApproveLeave).map((employee) => employee.id)),
        [employees],
    );

    /** Somebody is assigned but cannot approve, so the employee cannot submit a request. */
    const hasUnusableApprover = useCallback(
        (employee: ApproverEmployeeItem): boolean => {
            const managerId = getManagerId(employee);
            return managerId !== null && (managerId === employee.id || !usableApproverIds.has(managerId));
        },
        [getManagerId, usableApproverIds],
    );

    const activeApprovers = useMemo(() => {
        const ids = new Set<number>();
        for (const employee of employees) {
            const managerId = getManagerId(employee);
            if (managerId) ids.add(managerId);
        }
        return employees.filter((employee) => ids.has(employee.id) && employee.canApproveLeave);
    }, [employees, getManagerId]);

    const filteredEmployees = useMemo(() => {
        const query = search.toLowerCase();
        return employees.filter((employee) => {
            const matchSearch =
                query === "" ||
                getEmployeeDisplayName(employee).toLowerCase().includes(query) ||
                employee.email.toLowerCase().includes(query) ||
                (employee.dept?.name ?? "").toLowerCase().includes(query);

            const managerId = getManagerId(employee);
            const matchFilter =
                filterApprover === "all" ||
                (filterApprover === "unassigned" && !managerId) ||
                (filterApprover === UNUSABLE_APPROVER_FILTER && hasUnusableApprover(employee)) ||
                managerId === Number(filterApprover);

            return matchSearch && matchFilter;
        });
    }, [employees, search, filterApprover, getManagerId, hasUnusableApprover]);

    const unassignedCount = useMemo(
        () => employees.filter((employee) => !getManagerId(employee)).length,
        [employees, getManagerId],
    );

    const unusableApproverCount = useMemo(
        () => employees.filter(hasUnusableApprover).length,
        [employees, hasUnusableApprover],
    );

    const totalPages = useMemo(
        () => Math.max(1, Math.ceil(filteredEmployees.length / APPROVER_ITEMS_PER_PAGE)),
        [filteredEmployees.length],
    );

    const [paginationTotalPages, setPaginationTotalPages] = useState(totalPages);
    if (paginationTotalPages !== totalPages) {
        setPaginationTotalPages(totalPages);
        if (currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }

    const pagedEmployees = useMemo(() => {
        const startIndex = (currentPage - 1) * APPROVER_ITEMS_PER_PAGE;
        return filteredEmployees.slice(startIndex, startIndex + APPROVER_ITEMS_PER_PAGE);
    }, [currentPage, filteredEmployees]);

    const handleSearchChange = useCallback((value: string) => {
        setSearch(value);
        setCurrentPage(1);
    }, []);

    const handleFilterApproverChange = useCallback((value: string) => {
        setFilterApprover(value);
        setCurrentPage(1);
    }, []);

    /** Clears the search too, so that the list shows everybody the warning counts. */
    const showUnusableApprovers = useCallback(() => {
        setSearch("");
        handleFilterApproverChange(UNUSABLE_APPROVER_FILTER);
    }, [handleFilterApproverChange]);

    const handleAssign = (employeeId: number, rawValue: string): void => {
        const managerId = rawValue === NO_APPROVER_VALUE ? null : Number(rawValue);
        const original = employees.find((employee) => employee.id === employeeId)?.managerId ?? null;
        setAssignments((prev) => {
            const next = new Map(prev);
            if (managerId === original) {
                next.delete(employeeId);
            } else {
                next.set(employeeId, managerId);
            }
            if (prev.size === 0 && next.size > 0) {
                toast.info("มีการเปลี่ยนแปลงที่ยังไม่บันทึก", {
                    description: "อย่าลืมกดปุ่มบันทึกเพื่อยืนยันการแก้ไข",
                });
            }
            return next;
        });
    };

    const handleSave = async (): Promise<void> => {
        if (assignments.size === 0) return;
        try {
            setIsSaving(true);
            setSaveMsg(null);

            const payload = Array.from(assignments.entries()).map(([employeeId, managerId]) => ({
                employeeId,
                managerId,
            }));

            await saveApproverAssignments({ assignments: payload });
            setSaveMsg({ type: "ok", text: APPROVER_SAVE_SUCCESS_MESSAGE });
            toast.success(APPROVER_SAVE_SUCCESS_MESSAGE);
            setAssignments(new Map());
            await mutate();
        } catch (error) {
            const message = error instanceof Error && error.message
                ? error.message
                : APPROVER_SAVE_ERROR_MESSAGE;
            setSaveMsg({ type: "err", text: message });
            toast.error(message);
        } finally {
            setIsSaving(false);
        }
    };

    return {
        NO_APPROVER_VALUE,
        employees,
        activeApprovers,
        filteredEmployees,
        pagedEmployees,
        unassignedCount,
        unusableApproverCount,
        hasUnusableApprover,
        showUnusableApprovers,
        currentPage,
        totalPages,
        itemsPerPage: APPROVER_ITEMS_PER_PAGE,
        assignments,
        isSaving,
        isLoading,
        fetchError,
        search,
        filterApprover,
        saveMsg,
        setSearch: handleSearchChange,
        setFilterApprover: handleFilterApproverChange,
        setCurrentPage,
        handleAssign,
        getManagerId,
        handleSave,
        formatName: getEmployeeDisplayName,
    };
}
