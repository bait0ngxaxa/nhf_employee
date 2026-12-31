import useSWR from "swr";

import { apiGet } from "@/lib/client/api-client";

export interface LoadedAnswer<T> {
    /** Tells the answer of the current request from the one kept from the previous page or filter. */
    url: string;
    data: T;
}

export interface BridgedLeaveQuery<T> {
    data: T | undefined;
    /**
     * The newest answer, also after the current request failed. Only for what the
     * changed filter or page does not touch; it is not the result of that filter.
     */
    last: LoadedAnswer<T> | undefined;
    error: unknown;
    /** The first load: there is nothing to show yet. */
    isLoading: boolean;
    /** Another page or filter is loading and the previous answer is still shown. */
    isRefreshing: boolean;
    /** The current request failed and has no answer. A failed refresh of a shown list does not count. */
    isFailed: boolean;
    mutate: () => Promise<unknown>;
}

const fetcher = async <T>(url: string): Promise<LoadedAnswer<T>> => {
    const res = await apiGet<T>(url);
    if (!res.success) throw new Error(res.errorThai || res.error);
    return { url, data: res.data };
};

/**
 * Loads a filtered or paginated leave list and keeps the previous answer while
 * the next one loads, so that a page never replaces its own open filters with a
 * skeleton. Pass `null` when reading is not allowed: then nothing is returned.
 */
export function useBridgedLeaveQuery<T>(url: string | null): BridgedLeaveQuery<T> {
    const { data: loaded, error, isLoading, mutate } = useSWR<LoadedAnswer<T>, unknown>(
        url,
        fetcher,
        {
            revalidateOnFocus: false,
            shouldRetryOnError: false,
            keepPreviousData: true,
        },
    );
    // The previous answer bridges a load only. After a failure it would pass for the new filter's result.
    const last = url === null ? undefined : loaded;
    const data = last && (last.url === url || isLoading) ? last.data : undefined;

    return {
        data,
        last,
        error,
        isLoading: isLoading && data === undefined,
        isRefreshing: isLoading && data !== undefined,
        isFailed: url !== null && !isLoading && error !== undefined && data === undefined,
        mutate: () => mutate(),
    };
}
