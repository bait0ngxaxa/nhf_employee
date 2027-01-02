"use client";

import { useEffect, useRef, useState, type ReactElement } from "react";
import { ArrowDown, CircleAlert, RefreshCw, TicketCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

import { usesITOperatorQueueHistoryOrder } from "../../contracts";
import { ITOperatorQueueList } from "./ITOperatorQueueList";
import { ITOperatorQueueToolbar } from "./ITOperatorQueueToolbar";
import { ITOperatorQueueViews } from "./ITOperatorQueueViews";
import { isKeyboardFocusLost } from "./focus-recovery";
import {
    clearITOperatorQueueFilters,
    getITOperatorQueueFilterChips,
} from "./operator-queue-filter-chips";
import { getITOperatorQueueFiltersKey, type ITOperatorQueueFilters } from "./operator-queue-url";
import {
    findITOperatorQueueView,
    selectITOperatorQueueView,
    withoutITOperatorQueueAssignment,
} from "./operator-queue-views";
import { useITTicketClaim } from "./useITTicketClaim";
import { useITOperatorQueue, type ITLoadedOperatorQueue } from "./useITOperatorQueue";

const UNMATCHED_VIEW_LABEL = "ผลการค้นหา";

function hasExtraFilters(filters: ITOperatorQueueFilters): boolean {
    return filters.search !== undefined || getITOperatorQueueFilterChips(filters, null).length > 0;
}

/** The loaded number is never presented as a total; only an unfiltered view knows its size. */
function getQueueHeading({ filters, tickets, nextCursor, viewCounts }: ITLoadedOperatorQueue): {
    readonly title: string;
    readonly more: string | null;
} {
    const view = findITOperatorQueueView(filters);
    const name = view?.label ?? UNMATCHED_VIEW_LABEL;
    const countKey = hasExtraFilters(filters) ? null : view?.countKey ?? null;
    return countKey !== null
        ? { title: `${name} · ${viewCounts[countKey].toLocaleString("th-TH")} รายการ`, more: null }
        : {
            title: `${name} · แสดง ${tickets.length.toLocaleString("th-TH")} รายการ`,
            more: nextCursor === null ? null : "ยังมีรายการถัดไป",
        };
}

function QueueSkeleton(): ReactElement {
    return (
        <Card className="py-0">
            <div role="status" aria-label="กำลังโหลดคิว IT Ticket" className="space-y-3 p-4">
                {[0, 1, 2, 3].map((row) => (
                    <div key={row} className="grid gap-3 border-b border-border-neutral-default pb-4 last:border-0 md:grid-cols-[2fr_1fr_1fr]">
                        <Skeleton className="h-5 w-4/5" />
                        <Skeleton className="h-5 w-2/3" />
                        <Skeleton className="h-5 w-1/2" />
                    </div>
                ))}
            </div>
        </Card>
    );
}

function QueueError({ message, action, onRetry }: {
    readonly message: string;
    readonly action: string;
    readonly onRetry: () => void;
}): ReactElement {
    return (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-danger-border bg-status-danger-surface px-4 py-3 text-sm text-status-danger-strong">
            <div className="flex min-w-0 gap-3">
                <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                <p>{message}</p>
            </div>
            <Button type="button" variant="outline" onClick={onRetry}>{action}</Button>
        </div>
    );
}

function QueueEmpty({ filters, onClear, onSearchAll }: {
    readonly filters: ITOperatorQueueFilters;
    readonly onClear: () => void;
    readonly onSearchAll: () => void;
}): ReactElement {
    const filtered = hasExtraFilters(filters);
    return (
        <div className="rounded-xl border border-dashed border-border-neutral-strong bg-surface-subtle px-5 py-10 text-center">
            <TicketCheck aria-hidden="true" className="mx-auto size-8 text-content-muted" />
            <p className="mt-3 font-semibold text-content-heading">
                {filtered ? "ไม่พบ Ticket ที่ตรงกับเงื่อนไข" : findITOperatorQueueView(filters)?.emptyMessage}
            </p>
            {filtered ? (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <Button type="button" variant="outline" className="h-auto min-h-11 whitespace-normal" onClick={onClear}>
                        ล้างคำค้นและตัวกรอง
                    </Button>
                    {filters.search !== undefined && filters.status !== "ALL" ? (
                        <Button type="button" variant="outline" className="h-auto min-h-11 whitespace-normal" onClick={onSearchAll}>
                            ค้นหาในทุกสถานะ
                        </Button>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

export function ITTicketOperatorQueue({
    embedded = false,
    canClaimTickets = false,
    filters,
    onFiltersChange,
}: {
    readonly embedded?: boolean;
    /** Manage and comment ALL, which an assignee needs; the claim API still authorizes every request. */
    readonly canClaimTickets?: boolean;
    /** Validated URL filters; the queue API still validates and authorizes them. */
    readonly filters: ITOperatorQueueFilters;
    readonly onFiltersChange: (next: ITOperatorQueueFilters, history: "push" | "replace") => void;
}): ReactElement {
    const {
        queue, refreshing, loading, error, viewCounts, staleCursorReloaded,
        reference, referenceError, reload, loadMore,
    } = useITOperatorQueue(filters);
    const [searchKey, setSearchKey] = useState(0);
    const headingRef = useRef<HTMLHeadingElement>(null);
    const { claimingTicketId, denied: claimDenied, claim } = useITTicketClaim((result) => {
        // The pressed button was disabled while pending and its row may be gone.
        if (isKeyboardFocusLost()) headingRef.current?.focus();
        if (result.reload) reload();
    });
    // The URL follows a change asynchronously; the next change builds on the latest request.
    const latestFiltersRef = useRef(filters);
    useEffect(() => {
        latestFiltersRef.current = filters;
    }, [filters]);

    const changeFilters = (
        update: (current: ITOperatorQueueFilters) => ITOperatorQueueFilters,
        history: "push" | "replace" = "push",
    ): void => {
        const next = update(latestFiltersRef.current);
        if (getITOperatorQueueFiltersKey(next) === getITOperatorQueueFiltersKey(latestFiltersRef.current)) return;
        latestFiltersRef.current = next;
        onFiltersChange(next, history);
    };
    const applySearch = (search: string): void => changeFilters(({ search: _search, ...rest }) =>
        search === "" ? rest : { ...rest, search }, "replace");
    const clearFilters = (): void => {
        setSearchKey((current) => current + 1);
        changeFilters(clearITOperatorQueueFilters);
    };

    const view = findITOperatorQueueView(filters);
    const heading = queue ? getQueueHeading(queue) : null;

    return (
        <section data-navigation-submitting={claimingTicketId !== null} className={embedded ? "" : "min-h-[calc(100dvh-6rem)]"}>
            <div className="mx-auto max-w-7xl space-y-4">
                {!embedded ? (
                    <h1 data-page-heading tabIndex={-1} className="text-2xl font-bold tracking-tight text-content-heading [overflow-wrap:anywhere] md:text-3xl">
                        คิว IT Ticket
                    </h1>
                ) : null}

                <ITOperatorQueueViews
                    selectedId={view?.id ?? null}
                    counts={viewCounts}
                    onSelect={(next) => changeFilters((current) => selectITOperatorQueueView(current, next))}
                />

                <ITOperatorQueueToolbar
                    filters={filters}
                    chips={getITOperatorQueueFilterChips(filters, reference)}
                    reference={reference}
                    searchKey={searchKey}
                    onSearch={applySearch}
                    onFiltersChange={changeFilters}
                    onClear={clearFilters}
                    onReload={reload}
                />

                {referenceError ? (
                    <QueueError message={referenceError} action="โหลดตัวเลือกอีกครั้ง" onRetry={reload} />
                ) : null}

                <section aria-labelledby="it-ticket-queue-results-heading" className="space-y-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <h2
                            ref={headingRef}
                            id="it-ticket-queue-results-heading"
                            tabIndex={-1}
                            className="rounded-sm text-lg font-semibold text-content-heading outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                        >
                            {heading?.title ?? view?.label ?? UNMATCHED_VIEW_LABEL}
                            {heading?.more ? <span className="ml-2 text-sm font-normal text-content-secondary">{heading.more}</span> : null}
                        </h2>
                        <p className="text-sm text-content-secondary">
                            {usesITOperatorQueueHistoryOrder(filters.status) ? "เรียงตามอัปเดตล่าสุด" : "เรียงตาม Priority แล้วงานเก่าก่อน"}
                        </p>
                    </div>
                    {/* A new child per completed load makes equal results announce again. */}
                    <p role="status" className="sr-only">
                        {heading ? (
                            <span key={queue?.loadSequence}>{[heading.title, heading.more].filter(Boolean).join(" ")}</span>
                        ) : null}
                    </p>

                    {staleCursorReloaded && !error ? (
                        <div role="status" className="flex gap-3 rounded-lg border border-status-info-border bg-status-info-surface px-4 py-3 text-sm leading-6 text-status-info-strong">
                            <RefreshCw aria-hidden="true" className="mt-1 size-4 shrink-0" />
                            <p>ลำดับคิวมีการเปลี่ยนแปลงระหว่างโหลดรายการถัดไป ระบบจึงโหลดคิวใหม่ตั้งแต่รายการแรก</p>
                        </div>
                    ) : null}
                    {queue?.reordered ? (
                        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-warning-border bg-status-warning-surface px-4 py-3 text-sm leading-6 text-status-warning-strong">
                            <div className="flex min-w-0 gap-3">
                                <CircleAlert aria-hidden="true" className="mt-1 size-4 shrink-0" />
                                <p>มี Ticket เปลี่ยนลำดับระหว่างโหลด รายการที่แสดงอาจไม่ครบหรือไม่เป็นลำดับล่าสุด</p>
                            </div>
                            <Button type="button" variant="outline" onClick={reload}>โหลดคิวใหม่</Button>
                        </div>
                    ) : null}

                    {loading ? <QueueSkeleton /> : null}
                    {error ? <QueueError message={error} action="ลองอีกครั้ง" onRetry={reload} /> : null}
                    {queue ? (
                        <div aria-busy={refreshing} className={refreshing ? "opacity-60" : undefined}>
                            {queue.tickets.length === 0 ? (
                                <QueueEmpty
                                    filters={queue.filters}
                                    onClear={() => {
                                        headingRef.current?.focus();
                                        clearFilters();
                                    }}
                                    onSearchAll={() => {
                                        headingRef.current?.focus();
                                        changeFilters((current) => ({
                                            ...withoutITOperatorQueueAssignment(current),
                                            status: "ALL",
                                        }));
                                    }}
                                />
                            ) : (
                                <ITOperatorQueueList
                                    tickets={queue.tickets}
                                    filters={queue.filters}
                                    nowMs={queue.loadedAtMs}
                                    claim={canClaimTickets && !claimDenied ? {
                                        claimingTicketId,
                                        disabled: claimingTicketId !== null || refreshing,
                                        onClaim: claim,
                                    } : undefined}
                                />
                            )}
                        </div>
                    ) : null}

                    {queue?.loadMoreError ? (
                        <QueueError message={queue.loadMoreError} action="โหลดหน้าถัดไปอีกครั้ง" onRetry={loadMore} />
                    ) : null}
                    {queue?.nextCursor ? (
                        <div className="flex justify-center pt-1">
                            <Button
                                type="button"
                                variant="outline"
                                disabled={refreshing || queue.loadingMore}
                                onClick={loadMore}
                            >
                                <ArrowDown aria-hidden="true" />
                                {queue.loadingMore ? "กำลังโหลดรายการถัดไป" : "โหลดรายการถัดไป"}
                            </Button>
                        </div>
                    ) : null}
                </section>
            </div>
        </section>
    );
}
