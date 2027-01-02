import { useCallback } from "react";
import { apiGet } from "@/lib/client/api-client";
import { API_ROUTES } from "@/lib/ssot/routes";
import type { EmailRequest, Pagination } from "../../../domain/email-request/contracts";
import { useITPagedList } from "../../useITPagedList";

interface EmailRequestPage {
    emailRequests: EmailRequest[];
    pagination: Pagination;
}

interface UseEmailRequestHistoryReturn extends EmailRequestPage {
    /** The first load: there is nothing to show yet. */
    isLoading: boolean;
    /** Another page or a refresh loads, and the previous rows are still shown. */
    isRefreshing: boolean;
    error: string | null;
    currentPage: number;
    setCurrentPage: (page: number) => void;
    refresh: () => void;
}

const INITIAL_PAGINATION: Pagination = {
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 0,
};

/** An answer of the API, whose message is safe to show. */
class EmailRequestHistoryError extends Error {}

async function fetchEmailRequests(page: number): Promise<EmailRequestPage> {
    const params = new URLSearchParams({ page: page.toString(), limit: "10" });
    const result = await apiGet<EmailRequestPage>(`${API_ROUTES.emailRequest.list}?${params}`);
    if (!result.success) throw new EmailRequestHistoryError(result.error);
    return result.data;
}

function getErrorMessage(error: unknown): string {
    if (error instanceof EmailRequestHistoryError) return error.message;
    console.error("Error fetching email requests:", error);
    return "เกิดข้อผิดพลาดในการเชื่อมต่อ";
}

export function useEmailRequestHistory(): UseEmailRequestHistoryReturn {
    const { page, list, pagination: loadedPagination, loading, refreshing, error, loadPage, refresh } =
        useITPagedList({ fetchPage: fetchEmailRequests, getErrorMessage });
    const pagination = loadedPagination ?? INITIAL_PAGINATION;

    const setCurrentPage = useCallback((next: number): void => {
        const maxPage = Math.max(1, pagination.totalPages);
        loadPage(Math.min(Math.max(1, next), maxPage));
    }, [loadPage, pagination.totalPages]);

    return {
        emailRequests: list?.emailRequests ?? [],
        pagination,
        isLoading: loading,
        isRefreshing: refreshing,
        error,
        currentPage: page,
        setCurrentPage,
        refresh,
    };
}
