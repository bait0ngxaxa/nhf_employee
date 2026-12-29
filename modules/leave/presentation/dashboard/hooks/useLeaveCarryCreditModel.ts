import { useCallback, useMemo, useState } from "react";
import useSWR from "swr";

import { CARRY_CREDIT_LEAVE_TYPES } from "../../../domain/carry-credit";
import {
    fetchLeaveCarryCreditOverview,
    type LeaveCarryCreditEmployeeOption,
    type LeaveCarryCreditListItem,
    type LeaveCarryCreditOverview,
} from "../api";

export const LEAVE_CARRY_CREDIT_OVERVIEW_KEY = "leave-carry-credit-overview";
const CARRY_CREDIT_EMPLOYEES_PER_PAGE = 25;

export type LeaveCarryCreditDialogTarget =
    | { mode: "grant"; employee: LeaveCarryCreditEmployeeOption }
    | { mode: "edit"; credit: LeaveCarryCreditListItem };

export interface LeaveCarryCreditModel {
    isLoading: boolean;
    fetchError: boolean;
    year: number | null;
    search: string;
    setSearch: (value: string) => void;
    currentPage: number;
    totalPages: number;
    itemsPerPage: number;
    setCurrentPage: (page: number) => void;
    filteredCount: number;
    pagedEmployees: LeaveCarryCreditEmployeeOption[];
    credits: LeaveCarryCreditListItem[];
    getEmployeeCredits: (employeeId: number) => LeaveCarryCreditListItem[];
    hasAllCreditTypes: (employeeId: number) => boolean;
    dialogTarget: LeaveCarryCreditDialogTarget | null;
    openGrant: (employee: LeaveCarryCreditEmployeeOption) => void;
    openEdit: (credit: LeaveCarryCreditListItem) => void;
    closeDialog: () => void;
    refresh: () => Promise<void>;
    retry: () => void;
}

function matchesSearch(employee: LeaveCarryCreditEmployeeOption, query: string): boolean {
    if (query === "") return true;
    return [employee.name, employee.position, employee.departmentName ?? ""]
        .some((value) => value.toLowerCase().includes(query));
}

export function useLeaveCarryCreditModel(): LeaveCarryCreditModel {
    const { data, error, isLoading, mutate } = useSWR<LeaveCarryCreditOverview>(
        LEAVE_CARRY_CREDIT_OVERVIEW_KEY,
        fetchLeaveCarryCreditOverview,
        { revalidateOnFocus: false },
    );
    const [search, setSearchState] = useState("");
    const [currentPage, setCurrentPage] = useState(1);
    const [dialogTarget, setDialogTarget] = useState<LeaveCarryCreditDialogTarget | null>(null);

    const employees = useMemo(() => data?.employees ?? [], [data]);
    const credits = useMemo(() => data?.credits ?? [], [data]);

    const creditsByEmployee = useMemo(() => {
        const grouped = new Map<number, LeaveCarryCreditListItem[]>();
        for (const credit of credits) {
            const employeeCredits = grouped.get(credit.employeeId) ?? [];
            employeeCredits.push(credit);
            grouped.set(credit.employeeId, employeeCredits);
        }
        return grouped;
    }, [credits]);

    const filteredEmployees = useMemo(() => {
        const query = search.trim().toLowerCase();
        return employees.filter((employee) => matchesSearch(employee, query));
    }, [employees, search]);

    const totalPages = Math.max(1, Math.ceil(filteredEmployees.length / CARRY_CREDIT_EMPLOYEES_PER_PAGE));
    const safePage = Math.min(currentPage, totalPages);
    const pagedEmployees = useMemo(
        () => filteredEmployees.slice(
            (safePage - 1) * CARRY_CREDIT_EMPLOYEES_PER_PAGE,
            safePage * CARRY_CREDIT_EMPLOYEES_PER_PAGE,
        ),
        [filteredEmployees, safePage],
    );

    const setSearch = useCallback((value: string) => {
        setSearchState(value);
        setCurrentPage(1);
    }, []);

    const getEmployeeCredits = useCallback(
        (employeeId: number) => creditsByEmployee.get(employeeId) ?? [],
        [creditsByEmployee],
    );

    const refresh = useCallback(async () => {
        await mutate();
    }, [mutate]);

    return {
        isLoading,
        fetchError: Boolean(error),
        year: data?.year ?? null,
        search,
        setSearch,
        currentPage: safePage,
        totalPages,
        itemsPerPage: CARRY_CREDIT_EMPLOYEES_PER_PAGE,
        setCurrentPage,
        filteredCount: filteredEmployees.length,
        pagedEmployees,
        credits,
        getEmployeeCredits,
        hasAllCreditTypes: (employeeId) => {
            const recorded = new Set<string>(getEmployeeCredits(employeeId).map(({ leaveType }) => leaveType));
            return CARRY_CREDIT_LEAVE_TYPES.every((leaveType) => recorded.has(leaveType));
        },
        dialogTarget,
        openGrant: (employee) => setDialogTarget({ mode: "grant", employee }),
        openEdit: (credit) => setDialogTarget({ mode: "edit", credit }),
        closeDialog: () => setDialogTarget(null),
        refresh,
        retry: () => {
            void mutate();
        },
    };
}
