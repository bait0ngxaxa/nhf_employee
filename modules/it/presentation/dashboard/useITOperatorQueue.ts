import { useEffect, useRef, useState } from "react";

import { API_ROUTES } from "@/lib/ssot/routes";

import type {
    ITOperatorQueueViewCounts,
    ITOperatorReferenceData,
    ITOperatorTicket,
    ITOperatorTicketList,
} from "../../contracts";
import {
    isITOperatorQueueCursorStale,
    mergeITOperatorQueuePage,
} from "./operator-queue-pagination";
import { toITOperatorQueueApiQuery, type ITOperatorQueueFilters } from "./operator-queue-url";
import { findITOperatorQueueView } from "./operator-queue-views";
import {
    parseITOperatorReferenceData,
    parseITOperatorTicketList,
    readITOperatorError,
} from "./ticket-presentation";

/** A queue older than this reloads when the browser tab becomes visible again. */
export const IT_OPERATOR_QUEUE_STALE_AFTER_MS = 60_000;

/** Tickets on screen, together with the filters they were loaded for. */
export interface ITLoadedOperatorQueue {
    readonly requestKey: string;
    readonly filters: ITOperatorQueueFilters;
    readonly tickets: readonly ITOperatorTicket[];
    readonly nextCursor: string | null;
    readonly viewCounts: ITOperatorQueueViewCounts;
    readonly loadedAtMs: number;
    readonly pageCount: number;
    /** Increases once per completed load, so each one can be announced. */
    readonly loadSequence: number;
    readonly loadingMore: boolean;
    readonly loadMoreError: string | null;
    /** A later page repositioned an already visible Ticket. */
    readonly reordered: boolean;
}

export interface ITOperatorQueueState {
    readonly queue: ITLoadedOperatorQueue | null;
    /** `queue` still shows the previous result while a new one loads. */
    readonly refreshing: boolean;
    readonly loading: boolean;
    readonly error: string | null;
    /** Last known counts; kept while another view is loading. */
    readonly viewCounts: ITOperatorQueueViewCounts | null;
    readonly staleCursorReloaded: boolean;
    readonly reference: ITOperatorReferenceData | null;
    readonly referenceError: string | null;
    readonly reload: () => void;
    readonly loadMore: () => void;
}

interface KeyedError<Key> {
    readonly key: Key;
    readonly message: string;
}

class QueueCursorStaleError extends Error {}

function toErrorMessage(cause: unknown): string {
    return cause instanceof Error ? cause.message : readITOperatorError(null, 500);
}

async function fetchQueuePage(query: string, signal?: AbortSignal): Promise<ITOperatorTicketList> {
    const url = `${API_ROUTES.itOperatorTickets.list}?${query}`;
    const response = await (signal ? fetch(url, { signal }) : fetch(url));
    const payload: unknown = await response.json().catch(() => null);
    if (response.status === 409 && isITOperatorQueueCursorStale(payload)) throw new QueueCursorStaleError();
    if (!response.ok) throw new Error(readITOperatorError(payload, response.status));
    const parsed = parseITOperatorTicketList(payload);
    if (parsed === null) throw new Error("ข้อมูลคิว IT Ticket ไม่ถูกต้อง กรุณาลองอีกครั้ง");
    return parsed;
}

function getViewKey(filters: ITOperatorQueueFilters): string {
    return findITOperatorQueueView(filters)?.id ?? `status:${filters.status}`;
}

/** Owns every operator-queue request; responses for replaced filters are discarded. */
export function useITOperatorQueue(filters: ITOperatorQueueFilters): ITOperatorQueueState {
    const query = toITOperatorQueueApiQuery(filters);
    const [refreshKey, setRefreshKey] = useState(0);
    const requestKey = `${refreshKey}:${query}`;
    const activeRequestKeyRef = useRef(requestKey);
    const latestFiltersRef = useRef(filters);
    const [loaded, setLoaded] = useState<ITLoadedOperatorQueue | null>(null);
    const [loadError, setLoadError] = useState<KeyedError<string> | null>(null);
    const [staleReloadKey, setStaleReloadKey] = useState<string | null>(null);
    const [reference, setReference] = useState<ITOperatorReferenceData | null>(null);
    const [referenceError, setReferenceError] = useState<KeyedError<number> | null>(null);

    const error = loadError?.key === requestKey ? loadError.message : null;
    const isCurrent = loaded?.requestKey === requestKey;
    const keepsPreviousRows = loaded !== null && getViewKey(loaded.filters) === getViewKey(filters);
    const queue = error === null && (isCurrent || keepsPreviousRows) ? loaded : null;

    useEffect(() => {
        activeRequestKeyRef.current = requestKey;
        latestFiltersRef.current = filters;
    }, [filters, requestKey]);

    useEffect(() => {
        const controller = new AbortController();
        void fetchQueuePage(query, controller.signal)
            .then((page) => {
                if (controller.signal.aborted) return;
                setLoaded((current) => toLoadedQueue(page, requestKey, latestFiltersRef.current, current));
                setLoadError(null);
                setStaleReloadKey((current) => current === requestKey ? current : null);
            })
            .catch((cause: unknown) => {
                if (controller.signal.aborted) return;
                setLoadError({ key: requestKey, message: toErrorMessage(cause) });
            });
        return () => controller.abort();
    }, [query, requestKey]);

    useEffect(() => {
        const controller = new AbortController();
        void fetch(API_ROUTES.itOperatorTickets.reference, { signal: controller.signal })
            .then(async (response) => {
                const payload: unknown = await response.json().catch(() => null);
                if (!response.ok) throw new Error(readITOperatorError(payload, response.status));
                const parsed = parseITOperatorReferenceData(payload);
                if (parsed === null) throw new Error("ข้อมูลตัวเลือกคิว IT ไม่ถูกต้อง กรุณาลองอีกครั้ง");
                if (!controller.signal.aborted) setReference(parsed);
            })
            .catch((cause: unknown) => {
                if (controller.signal.aborted) return;
                setReferenceError({ key: refreshKey, message: toErrorMessage(cause) });
            });
        return () => controller.abort();
    }, [refreshKey]);

    // Returning to the browser tab refreshes an old first page silently. Any
    // change to the loaded queue, including a load-more, cancels it.
    useEffect(() => {
        if (loaded === null || loaded.requestKey !== requestKey || loaded.loadingMore || loaded.pageCount > 1) return;
        const controller = new AbortController();
        let refreshing = false;
        const refreshWhenVisible = (): void => {
            if (
                refreshing
                || document.visibilityState !== "visible"
                || Date.now() - loaded.loadedAtMs <= IT_OPERATOR_QUEUE_STALE_AFTER_MS
            ) return;
            refreshing = true;
            void fetchQueuePage(query, controller.signal)
                .then((page) => {
                    if (controller.signal.aborted) return;
                    setLoaded((current) => current === loaded
                        ? toLoadedQueue(page, requestKey, loaded.filters, current)
                        : current);
                })
                .catch(() => undefined)
                .finally(() => {
                    refreshing = false;
                });
        };
        document.addEventListener("visibilitychange", refreshWhenVisible);
        return () => {
            controller.abort();
            document.removeEventListener("visibilitychange", refreshWhenVisible);
        };
    }, [loaded, query, requestKey]);

    const loadMore = async (): Promise<void> => {
        if (loaded === null || !isCurrent || loaded.nextCursor === null || loaded.loadingMore) return;
        const cursor = loaded.nextCursor;
        setLoaded({ ...loaded, loadingMore: true, loadMoreError: null });
        try {
            const page = await fetchQueuePage(toITOperatorQueueApiQuery(filters, cursor));
            setLoaded((current) => {
                if (current?.requestKey !== requestKey || current.nextCursor !== cursor) return current;
                const merged = mergeITOperatorQueuePage(current.tickets, page.tickets);
                return {
                    ...current,
                    tickets: merged.tickets,
                    nextCursor: page.nextCursor,
                    viewCounts: page.viewCounts,
                    loadedAtMs: Date.now(),
                    pageCount: current.pageCount + 1,
                    loadSequence: current.loadSequence + 1,
                    loadingMore: false,
                    reordered: current.reordered || merged.repositionedTicketIds.length > 0,
                };
            });
        } catch (cause: unknown) {
            if (cause instanceof QueueCursorStaleError) {
                // The cursor anchor moved; reload from the first page instead of
                // presenting an inconsistent continuation. Ignore it if the
                // filters or a refresh already replaced this queue.
                if (activeRequestKeyRef.current === requestKey) {
                    setStaleReloadKey(`${refreshKey + 1}:${query}`);
                    setRefreshKey(refreshKey + 1);
                }
                return;
            }
            setLoaded((current) => current?.requestKey !== requestKey
                ? current
                : { ...current, loadingMore: false, loadMoreError: toErrorMessage(cause) });
        }
    };

    return {
        queue,
        refreshing: queue !== null && !isCurrent,
        loading: queue === null && error === null,
        error,
        viewCounts: loaded?.viewCounts ?? null,
        staleCursorReloaded: staleReloadKey === requestKey,
        reference,
        referenceError: referenceError?.key === refreshKey ? referenceError.message : null,
        reload: () => setRefreshKey((current) => current + 1),
        loadMore: () => void loadMore(),
    };
}

function toLoadedQueue(
    page: ITOperatorTicketList,
    requestKey: string,
    filters: ITOperatorQueueFilters,
    previous: ITLoadedOperatorQueue | null,
): ITLoadedOperatorQueue {
    return {
        requestKey,
        filters,
        tickets: page.tickets,
        nextCursor: page.nextCursor,
        viewCounts: page.viewCounts,
        loadedAtMs: Date.now(),
        pageCount: 1,
        loadSequence: (previous?.loadSequence ?? 0) + 1,
        loadingMore: false,
        loadMoreError: null,
        reordered: false,
    };
}
