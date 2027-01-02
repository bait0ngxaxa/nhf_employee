import { useMemo, useState } from "react";
import type { LeaveStatusValue as LeaveStatus, LeaveTypeValue as LeaveType } from "../../types";
import { toast } from "sonner";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
    useLeaveProfile,
    type LeaveQuota,
    type LeaveQuotaBalance,
    type LeaveProfileResponse,
    type LeaveRequest,
} from "./useLeaveProfile";
import type { LeaveHistoryFilters } from "../../../application/queries/history-filters";
import type { LeavePresentationCapabilities } from "../../../application/types";
import { getEmployeeLeaveActions } from "../../../domain/action-availability";

const EMPTY_LEAVE_QUOTA: LeaveQuotaBalance = {
    totalDays: 0,
    carryBalanceDays: 0,
    carryCreditDays: 0,
    effectiveTotalDays: 0,
    usedDays: 0,
    remainingDays: 0,
};

export interface EmployeeLeaveDashboardModel {
    canReadOwnRequests: boolean;
    canCreateOwnRequests: boolean;
    canCancelOwnRequests: boolean;
    canRequestOwnNotTaken: boolean;
    isLoading: boolean;
    isRefreshing: boolean;
    /** The current filter or page could not be loaded and there is nothing to show for it. */
    isFailed: boolean;
    /** False until the first load succeeds: then the quota is unknown as well. */
    hasAnswer: boolean;
    retry: () => void;
    quotas: LeaveQuota[];
    history: LeaveRequest[];
    metadata: LeaveProfileResponse["metadata"] | undefined;
    /** Undefined when it is not known: then the page stays as it is for `READY`. */
    submissionState?: LeaveProfileResponse["submissionState"];
    page: number;
    isSubmitting: boolean;
    historyQuery: string;
    historyLeaveType: LeaveType | "";
    historyStatus: LeaveStatus | "";
    historyYear: string;
    historyFilters: LeaveHistoryFilters;
    hasHistoryFilters: boolean;
    sickQuota: LeaveQuotaBalance;
    personalQuota: LeaveQuotaBalance;
    vacationQuota: LeaveQuotaBalance;
    setPage: (page: number) => void;
    setHistoryQuery: (value: string) => void;
    setHistoryLeaveType: (value: LeaveType | "") => void;
    setHistoryStatus: (value: LeaveStatus | "") => void;
    setHistoryYear: (value: string) => void;
    resetHistoryFilters: () => void;
    onRequestSuccess: () => Promise<void>;
    confirmCancelLeave: (request: LeaveRequest, reason: string) => Promise<void>;
    confirmNotTakenRequest: (leaveId: string, note: string) => Promise<void>;
}

export function useEmployeeLeaveDashboardModel(
    leaveCapabilities?: LeavePresentationCapabilities,
): EmployeeLeaveDashboardModel {
    const canReadOwnRequests = leaveCapabilities?.canReadOwnRequests === true;
    const canCreateOwnRequests = leaveCapabilities?.canCreateOwnRequests === true;
    const canCancelOwnRequests = leaveCapabilities?.canCancelOwnRequests === true;
    const canRequestOwnNotTaken = leaveCapabilities?.canRequestOwnNotTaken === true;
    const [page, setPage] = useState(1);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [historyQuery, setHistoryQuery] = useState("");
    const [historyLeaveType, setHistoryLeaveType] = useState<LeaveType | "">("");
    const [historyStatus, setHistoryStatus] = useState<LeaveStatus | "">("");
    const [historyYear, setHistoryYear] = useState("");
    const debouncedHistoryQuery = useDebouncedValue(historyQuery.trim());
    const historyFilters = useMemo<LeaveHistoryFilters>(() => {
        const filters: LeaveHistoryFilters = {};

        if (debouncedHistoryQuery) {
            filters.query = debouncedHistoryQuery;
        }
        if (historyLeaveType) {
            filters.leaveType = historyLeaveType;
        }
        if (historyStatus) {
            filters.status = historyStatus;
        }
        if (historyYear) {
            filters.year = Number(historyYear);
        }

        return filters;
    }, [debouncedHistoryQuery, historyLeaveType, historyStatus, historyYear]);
    const hasHistoryFilters = Boolean(
        historyQuery.trim()
        || historyLeaveType
        || historyStatus
        || historyYear,
    );
    const {
        quotas,
        history,
        metadata,
        submissionState,
        isLoading,
        isRefreshing,
        isFailed,
        hasAnswer,
        mutate,
        cancelLeave,
        requestApprovedCancellation,
        requestNotTaken,
    } = useLeaveProfile({
        page,
        filters: historyFilters,
        enabled: canReadOwnRequests,
    });

    const getQuota = (type: LeaveType): LeaveQuotaBalance =>
        quotas.find((quota) => quota.leaveType === type) ?? EMPTY_LEAVE_QUOTA;

    const handleHistoryQueryChange = (value: string): void => {
        setHistoryQuery(value);
        setPage(1);
    };

    const handleHistoryLeaveTypeChange = (value: LeaveType | ""): void => {
        setHistoryLeaveType(value);
        setPage(1);
    };

    const handleHistoryStatusChange = (value: LeaveStatus | ""): void => {
        setHistoryStatus(value);
        setPage(1);
    };

    const handleHistoryYearChange = (value: string): void => {
        setHistoryYear(value);
        setPage(1);
    };

    const resetHistoryFilters = (): void => {
        setHistoryQuery("");
        setHistoryLeaveType("");
        setHistoryStatus("");
        setHistoryYear("");
        setPage(1);
    };

    const onRequestSuccess = async (): Promise<void> => {
        if (canReadOwnRequests) {
            await mutate();
        }
    };

    const confirmCancelLeave = async (
        request: LeaveRequest,
        cancelReason: string,
    ): Promise<void> => {
        const availableActions = getEmployeeLeaveActions(request);
        if (
            !canCancelOwnRequests
            || (!availableActions.includes("CANCEL")
                && !availableActions.includes("REQUEST_CANCELLATION"))
        ) {
            return;
        }

        try {
            setIsSubmitting(true);
            if (request.status === "PENDING") {
                await cancelLeave(request.id);
                toast.success("ยกเลิกคำขอลาเรียบร้อยแล้ว");
            } else {
                await requestApprovedCancellation(request.id, cancelReason);
                toast.success("ส่งคำขอยกเลิกวันลาแล้ว รอผู้อนุมัติยืนยัน");
            }
        } catch (error: unknown) {
            toast.error(
                error instanceof Error && error.message
                    ? error.message
                    : "เกิดข้อผิดพลาดในการยกเลิกคำขอลา",
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    const confirmNotTakenRequest = async (leaveId: string, notTakenNote: string): Promise<void> => {
        const request = history.find((item) => item.id === leaveId);
        if (
            !canRequestOwnNotTaken
            || !leaveId
            || !request
            || !getEmployeeLeaveActions(request).includes("REQUEST_NOT_TAKEN")
            || !notTakenNote.trim()
        ) {
            return;
        }

        try {
            setIsSubmitting(true);
            await requestNotTaken(leaveId, notTakenNote);
            toast.success("ส่งคำขอแจ้งไม่ได้ใช้วันลาแล้ว");
        } catch (error: unknown) {
            toast.error(
                error instanceof Error && error.message
                    ? error.message
                    : "เกิดข้อผิดพลาดในการแจ้งไม่ได้ใช้วันลา",
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    return {
        canReadOwnRequests,
        canCreateOwnRequests,
        canCancelOwnRequests,
        canRequestOwnNotTaken,
        isLoading: canReadOwnRequests && isLoading,
        isRefreshing,
        isFailed,
        hasAnswer,
        retry: () => void mutate(),
        quotas,
        history,
        metadata,
        submissionState,
        page,
        isSubmitting,
        historyQuery,
        historyLeaveType,
        historyStatus,
        historyYear,
        historyFilters,
        hasHistoryFilters,
        sickQuota: getQuota("SICK"),
        personalQuota: getQuota("PERSONAL"),
        vacationQuota: getQuota("VACATION"),
        setPage,
        setHistoryQuery: handleHistoryQueryChange,
        setHistoryLeaveType: handleHistoryLeaveTypeChange,
        setHistoryStatus: handleHistoryStatusChange,
        setHistoryYear: handleHistoryYearChange,
        resetHistoryFilters,
        onRequestSuccess,
        confirmCancelLeave,
        confirmNotTakenRequest,
    };
}
