import { useCallback, useEffect, useState } from "react";

/**
 * For page buttons with `aria-disabled` at the first and last page. `disabled`
 * would drop the focus of the button that was just pressed to get there.
 */
export const IT_PAGE_BUTTON_CLASS = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

interface ITPagedListAnswer {
    readonly pagination: { readonly page: number; readonly total: number; readonly totalPages: number };
}

/** A new object for every request, so that equal pages are still different requests. */
interface PageRequest {
    readonly page: number;
}

interface SettledRequest {
    readonly request: PageRequest;
    /** `null` when it succeeded. */
    readonly error: string | null;
}

export interface ITPagedList<T extends ITPagedListAnswer> {
    /** The requested page, also while it loads and after it failed. */
    readonly page: number;
    /** The rows to show. While `refreshing` they belong to the previous request; `null` after a failure. */
    readonly list: T | null;
    /** From the last loaded page, also after a failure, so that the page buttons stay. */
    readonly pagination: T["pagination"] | null;
    /** There is nothing to show yet. */
    readonly loading: boolean;
    readonly refreshing: boolean;
    readonly error: string | null;
    /** Loads a page, also when it is the current one. */
    readonly loadPage: (page: number) => void;
    readonly refresh: () => void;
    /** Changes the rows of the current page without a request. */
    readonly updateList: (update: (list: T) => T) => void;
}

/**
 * Loads a numbered list and keeps the previous rows, total and page buttons while
 * the next request runs. The answer of a replaced request is discarded.
 *
 * `fetchPage` and `getErrorMessage` must be stable: a new `fetchPage` loads again.
 */
export function useITPagedList<T extends ITPagedListAnswer>({ enabled = true, fetchPage, getErrorMessage }: {
    readonly enabled?: boolean;
    readonly fetchPage: (page: number, signal: AbortSignal) => Promise<T>;
    readonly getErrorMessage: (error: unknown) => string;
}): ITPagedList<T> {
    const [request, setRequest] = useState<PageRequest>({ page: 1 });
    const [settled, setSettled] = useState<SettledRequest | null>(null);
    const [lastList, setLastList] = useState<T | null>(null);

    useEffect(() => {
        if (!enabled) return;
        const controller = new AbortController();
        void fetchPage(request.page, controller.signal)
            .then((list) => {
                if (controller.signal.aborted) return;
                setLastList(list);
                setSettled({ request, error: null });
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return;
                setSettled({ request, error: getErrorMessage(error) });
            });
        return () => controller.abort();
    }, [enabled, fetchPage, getErrorMessage, request]);

    const pending = enabled && settled?.request !== request;
    const error = pending ? null : settled?.error ?? null;

    return {
        page: request.page,
        list: error === null ? lastList : null,
        pagination: lastList?.pagination ?? null,
        loading: pending && lastList === null,
        refreshing: pending && lastList !== null,
        error,
        loadPage: useCallback((page) => setRequest({ page }), []),
        refresh: useCallback(() => setRequest(({ page }) => ({ page })), []),
        updateList: useCallback((update) => setLastList((list) => list && update(list)), []),
    };
}
