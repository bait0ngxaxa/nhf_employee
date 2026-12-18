"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import Link from "next/link";
import { ArrowDown, CircleAlert, RefreshCw, TicketCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { API_ROUTES, APP_ROUTES } from "@/lib/ssot/routes";

import {
    IT_TICKET_PRIORITY_OPTIONS,
    IT_TICKET_STATUS_LABELS,
    IT_TICKET_TYPE_LABELS,
    type ITOperatorQueueStatusFilter,
    type ITOperatorReferenceData,
    type ITOperatorTicket,
    type ITOperatorTicketList,
} from "../../contracts";
import {
    formatITTicketAge,
    formatITTicketDate,
    isITTicketPriority,
    isITTicketStatus,
    isITTicketType,
    parseITOperatorReferenceData,
    parseITOperatorTicketList,
    readITOperatorError,
} from "./ticket-presentation";
import { ITTicketPriorityBadge, ITTicketStatusBadge } from "../ITTicketBadges";
import { WordSafeName } from "../WordSafeName";
import {
    IT_OPERATOR_QUEUE_DEFAULT_FILTERS,
    type ITOperatorQueueFilters,
} from "./operator-queue-url";
import {
    isITOperatorQueueCursorStale,
    mergeITOperatorQueuePage,
} from "./operator-queue-pagination";

type QueueFilters = ITOperatorQueueFilters;

type QueueState =
    | {
        readonly key: string;
        readonly kind: "loaded";
        readonly list: ITOperatorTicketList;
        readonly loadingMore: boolean;
        readonly loadMoreError: string | null;
        /** A later page repositioned an already visible Ticket. */
        readonly reordered: boolean;
    }
    | { readonly key: string; readonly kind: "error"; readonly message: string };

const QUEUE_VIEWS = [
    { status: "ACTIVE", label: "งานที่กำลังดำเนินการ" },
    { status: "RESOLVED", label: "รอปิดงาน" },
    { status: "HISTORY", label: "ประวัติ" },
    { status: "ALL", label: "ทั้งหมด" },
] as const satisfies readonly { readonly status: ITOperatorQueueStatusFilter; readonly label: string }[];

function parseQueueStatusFilter(value: string): ITOperatorQueueStatusFilter {
    if (value === "ACTIVE" || value === "HISTORY" || value === "ALL") return value;
    return isITTicketStatus(value) ? value : "ACTIVE";
}

type ReferenceState =
    | { readonly key: number; readonly kind: "loaded"; readonly value: ITOperatorReferenceData }
    | { readonly key: number; readonly kind: "error"; readonly message: string };

function TicketTriage({ triaged }: { readonly triaged: boolean }): ReactElement {
    return triaged
        ? <span className="whitespace-nowrap text-xs font-medium text-emerald-800 dark:text-emerald-200">ประเมินแล้ว</span>
        : <span className="whitespace-nowrap text-xs font-semibold text-amber-800 dark:text-amber-200">ยังไม่ประเมิน</span>;
}

/** Age is shown only while the request is still waiting on IT. */
function isTicketAgeShown(ticket: ITOperatorTicket): boolean {
    return ticket.status !== "RESOLVED" && ticket.status !== "CLOSED" && ticket.status !== "CANCELLED";
}

function TicketAge({ ticket }: { readonly ticket: ITOperatorTicket }): ReactElement {
    if (!isTicketAgeShown(ticket)) {
        return <span className="text-xs text-content-muted">—</span>;
    }
    const age = formatITTicketAge(ticket.createdAt);
    return (
        <span
            className="whitespace-nowrap text-xs text-content-secondary"
            title="อายุคำนวณจากวันที่สร้าง ใช้เพื่อประกอบการจัดคิวเท่านั้น"
            aria-label={`อายุคำขอ ${age}`}
        >
            {age}
        </span>
    );
}

/**
 * `wordSafe` is for the desktop table: names break only between their parts
 * and fixed labels stay whole, so the automatic table layout cannot squeeze
 * the column into mid-word breaks.
 */
function TicketAssignment({ ticket, wordSafe = false }: {
    readonly ticket: ITOperatorTicket;
    readonly wordSafe?: boolean;
}): ReactElement {
    const nowrap = wordSafe ? "whitespace-nowrap " : "";
    if (ticket.assignee === null) {
        return <span className={`${nowrap}font-medium text-amber-800 dark:text-amber-200`}>ยังไม่มีผู้รับผิดชอบ</span>;
    }
    return wordSafe
        ? <span><WordSafeName value={ticket.assignee.displayName} /></span>
        : <span>{ticket.assignee.displayName}</span>;
}

function TicketCategory({ ticket, wordSafe = false }: {
    readonly ticket: ITOperatorTicket;
    readonly wordSafe?: boolean;
}): ReactElement {
    const nowrap = wordSafe ? "whitespace-nowrap " : "";
    if (ticket.category === null) {
        return <span className={`${nowrap}text-content-muted`}>ยังไม่จัดหมวดหมู่</span>;
    }
    return (
        <span>
            {ticket.category.name}
            {!ticket.category.isActive ? (
                <span className={`${nowrap}ml-1 text-xs text-content-muted`}>(ปิดใช้งาน)</span>
            ) : null}
        </span>
    );
}

function QueueSkeleton(): ReactElement {
    return (
        <div role="status" aria-label="กำลังโหลดคิว IT Ticket" className="space-y-3 p-4">
            {[0, 1, 2, 3].map((row) => (
                <div key={row} className="grid gap-3 border-b border-border-neutral pb-4 last:border-0 md:grid-cols-[2fr_1fr_1fr]">
                    <Skeleton className="h-5 w-4/5" />
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="h-5 w-1/2" />
                </div>
            ))}
        </div>
    );
}

function QueueViewSwitcher({
    status,
    awaitingClosureCount,
    onSelect,
}: {
    readonly status: ITOperatorQueueStatusFilter;
    readonly awaitingClosureCount: number | null;
    readonly onSelect: (status: ITOperatorQueueStatusFilter) => void;
}): ReactElement {
    return (
        <div role="group" aria-label="มุมมองคิว Ticket" className="flex flex-wrap gap-2">
            {QUEUE_VIEWS.map((view) => {
                const selected = view.status === status;
                const count = view.status === "RESOLVED" ? awaitingClosureCount : null;
                return (
                    <Button
                        key={view.status}
                        type="button"
                        variant="outline"
                        aria-pressed={selected}
                        aria-label={count === null ? view.label : `${view.label} ทั้งหมด ${count} รายการ`}
                        onClick={() => onSelect(view.status)}
                        className={selected
                            ? "border-brand-border-strong bg-brand-surface font-semibold text-brand-strong hover:bg-brand-surface"
                            : "font-medium text-content-secondary"}
                    >
                        {view.label}
                        {count !== null ? (
                            <span aria-hidden="true" className="tabular-nums">{count.toLocaleString("th-TH")}</span>
                        ) : null}
                    </Button>
                );
            })}
        </div>
    );
}

function QueueFiltersForm({
    draft,
    setDraft,
    reference,
    onSubmit,
}: {
    readonly draft: QueueFilters;
    readonly setDraft: (filters: QueueFilters) => void;
    readonly reference: ITOperatorReferenceData | null;
    readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}): ReactElement {
    const fieldClassName = "mt-1 h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-content-body outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50";

    return (
        <form onSubmit={onSubmit} aria-labelledby="it-ticket-queue-filters-heading" className="space-y-4 rounded-xl border border-border-neutral bg-surface-subtle p-4 md:p-5">
            <div className="space-y-1">
                <h2 id="it-ticket-queue-filters-heading" className="text-base font-semibold text-content-heading">ตัวกรองคิว Ticket</h2>
                <p className="text-sm leading-6 text-content-secondary">เลือกเงื่อนไขแล้วกดใช้ตัวกรองเพื่อค้นหารายการ</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <label className="min-w-0 text-sm font-medium text-content-secondary">
                    สถานะ
                    <select
                        aria-label="กรองตามสถานะ"
                        className={fieldClassName}
                        value={draft.status}
                        onChange={(event) => {
                            setDraft({
                                ...draft,
                                status: parseQueueStatusFilter(event.target.value),
                            });
                        }}
                    >
                        <option value="ACTIVE">งานที่กำลังดำเนินการ</option>
                        <option value="HISTORY">ประวัติ (ปิดงานแล้วและยกเลิกแล้ว)</option>
                        <option value="ALL">ทุกสถานะ</option>
                        {Object.entries(IT_TICKET_STATUS_LABELS).map(([status, label]) => (
                            <option key={status} value={status}>{label}</option>
                        ))}
                    </select>
                </label>
                <label className="min-w-0 text-sm font-medium text-content-secondary">
                    Priority
                    <select
                        aria-label="กรองตาม Priority"
                        className={fieldClassName}
                        value={draft.priority ?? ""}
                        onChange={(event) => {
                            const priority = event.target.value;
                            setDraft({
                                ...draft,
                                priority: isITTicketPriority(priority) ? priority : undefined,
                            });
                        }}
                    >
                        <option value="">ทุกระดับ</option>
                        {IT_TICKET_PRIORITY_OPTIONS.map(({ value, label }) => (
                            <option key={value} value={value}>{label}</option>
                        ))}
                    </select>
                </label>
                <label className="min-w-0 text-sm font-medium text-content-secondary">
                    การประเมิน
                    <select
                        aria-label="กรองตามการประเมิน Priority"
                        className={fieldClassName}
                        value={draft.triageState ?? ""}
                        onChange={(event) => {
                            const value = event.target.value;
                            setDraft({
                                ...draft,
                                triageState: value === "TRIAGED" || value === "UNTRIAGED"
                                    ? value
                                    : undefined,
                            });
                        }}
                    >
                        <option value="">ประเมินทุกสถานะ</option>
                        <option value="UNTRIAGED">ยังไม่ประเมิน</option>
                        <option value="TRIAGED">ประเมินแล้ว</option>
                    </select>
                </label>
                <label className="min-w-0 text-sm font-medium text-content-secondary">
                    ประเภท
                    <select
                        aria-label="กรองตามประเภท"
                        className={fieldClassName}
                        value={draft.type ?? ""}
                        onChange={(event) => {
                            const type = event.target.value;
                            setDraft({ ...draft, type: isITTicketType(type) ? type : undefined });
                        }}
                    >
                        <option value="">ทุกประเภท</option>
                        {Object.entries(IT_TICKET_TYPE_LABELS).map(([type, label]) => (
                            <option key={type} value={type}>{label}</option>
                        ))}
                    </select>
                </label>
                <label className="min-w-0 text-sm font-medium text-content-secondary">
                    หมวดหมู่
                    <select
                        aria-label="กรองตามหมวดหมู่"
                        className={fieldClassName}
                        value={draft.categoryId === undefined ? "" : String(draft.categoryId)}
                        onChange={(event) => {
                            const value = event.target.value;
                            setDraft({
                                ...draft,
                                categoryId: value === ""
                                    ? undefined
                                    : value === "uncategorized"
                                        ? "uncategorized"
                                        : Number(value),
                            });
                        }}
                    >
                        <option value="">ทุกหมวดหมู่</option>
                        <option value="uncategorized">ยังไม่จัดหมวดหมู่</option>
                        {reference?.categories.map((category) => (
                            <option key={category.id} value={category.id}>{category.name}</option>
                        ))}
                        {/* A linked filter may name an inactive category that is not a selector choice. */}
                        {typeof draft.categoryId === "number"
                            && !reference?.categories.some((category) => category.id === draft.categoryId) ? (
                                <option value={draft.categoryId}>หมวดหมู่ที่ปิดใช้งานหรือไม่อยู่ในรายการ</option>
                            ) : null}
                    </select>
                </label>
                <label className="min-w-0 text-sm font-medium text-content-secondary">
                    การมอบหมาย
                    <select
                        aria-label="กรองตามการมอบหมาย"
                        className={fieldClassName}
                        value={draft.assignmentState ?? ""}
                        onChange={(event) => {
                            const value = event.target.value;
                            const assignmentState = value === "ASSIGNED" || value === "UNASSIGNED"
                                ? value
                                : undefined;
                            setDraft({
                                ...draft,
                                assignmentState,
                                ...(value === "UNASSIGNED" ? { assigneeUserId: undefined } : {}),
                            });
                        }}
                    >
                        <option value="">ทั้งหมด</option>
                        <option value="UNASSIGNED">ยังไม่มีผู้รับผิดชอบ</option>
                        <option value="ASSIGNED">มอบหมายแล้ว</option>
                    </select>
                </label>
                <label className="min-w-0 text-sm font-medium text-content-secondary">
                    ผู้รับผิดชอบ
                    <select
                        aria-label="กรองตามผู้รับผิดชอบ"
                        className={fieldClassName}
                        value={draft.assigneeUserId === undefined ? "" : String(draft.assigneeUserId)}
                        onChange={(event) => {
                            const value = event.target.value;
                            setDraft({
                                ...draft,
                                assignmentState: value ? "ASSIGNED" : undefined,
                                assigneeUserId: value ? Number(value) : undefined,
                            });
                        }}
                    >
                        <option value="">ผู้รับผิดชอบทุกคน</option>
                        {reference?.assignableOperators.map((operator) => (
                            <option key={operator.userId} value={operator.userId}>{operator.displayName}</option>
                        ))}
                    </select>
                </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
                <Button type="submit">ใช้ตัวกรอง</Button>
                <span className="text-xs leading-5 text-content-muted">ระบบเรียงตาม Priority และแสดง Ticket เก่าก่อนในระดับเดียวกัน</span>
            </div>
        </form>
    );
}

export function ITTicketOperatorQueue({
    embedded = false,
    initialFilters = IT_OPERATOR_QUEUE_DEFAULT_FILTERS,
}: {
    readonly embedded?: boolean;
    /** Validated URL filters; the queue API still validates and authorizes them. */
    readonly initialFilters?: ITOperatorQueueFilters;
} = {}): ReactElement {
    const [filters, setFilters] = useState<QueueFilters>(initialFilters);
    const [draft, setDraft] = useState<QueueFilters>(initialFilters);
    const [refreshKey, setRefreshKey] = useState(0);
    const [queueState, setQueueState] = useState<QueueState | null>(null);
    const [referenceState, setReferenceState] = useState<ReferenceState | null>(null);
    const [staleCursorReloaded, setStaleCursorReloaded] = useState(false);
    const requestKey = `${JSON.stringify(filters)}:${refreshKey}`;
    const activeRequestKeyRef = useRef(requestKey);
    const currentQueueState = queueState?.key === requestKey ? queueState : null;
    const list = currentQueueState?.kind === "loaded" ? currentQueueState.list : null;
    const queueError = currentQueueState?.kind === "error" ? currentQueueState.message : null;
    const loading = currentQueueState === null;
    const currentReference = referenceState?.key === refreshKey ? referenceState : null;
    const reference = currentReference?.kind === "loaded" ? currentReference.value : null;
    const referenceError = currentReference?.kind === "error" ? currentReference.message : null;

    useEffect(() => {
        const controller = new AbortController();
        const query = new URLSearchParams();
        query.set("status", filters.status);
        if (filters.type) query.set("type", filters.type);
        if (filters.priority) query.set("priority", filters.priority);
        if (filters.triageState) query.set("triageState", filters.triageState);
        if (filters.categoryId !== undefined) query.set("categoryId", String(filters.categoryId));
        if (filters.assignmentState) query.set("assignmentState", filters.assignmentState);
        if (filters.assigneeUserId !== undefined) query.set("assigneeUserId", String(filters.assigneeUserId));

        const suffix = query.toString();
        const url = suffix
            ? `${API_ROUTES.itOperatorTickets.list}?${suffix}`
            : API_ROUTES.itOperatorTickets.list;
        void fetch(url, { signal: controller.signal })
            .then(async (response) => {
                const payload: unknown = await response.json().catch(() => null);
                if (!response.ok) throw new Error(readITOperatorError(payload, response.status));
                const parsed = parseITOperatorTicketList(payload);
                if (parsed === null) throw new Error("ข้อมูลคิว IT Ticket ไม่ถูกต้อง กรุณาลองอีกครั้ง");
                if (controller.signal.aborted) return;
                setQueueState({
                    key: requestKey,
                    kind: "loaded",
                    list: parsed,
                    loadingMore: false,
                    loadMoreError: null,
                    reordered: false,
                });
            })
            .catch((cause: unknown) => {
                if (controller.signal.aborted) return;
                setQueueState({
                    key: requestKey,
                    kind: "error",
                    message: cause instanceof Error
                        ? cause.message
                        : readITOperatorError(null, 500),
                });
            });
        return () => controller.abort();
    }, [filters, requestKey]);

    useEffect(() => {
        const controller = new AbortController();
        void fetch(API_ROUTES.itOperatorTickets.reference, { signal: controller.signal })
            .then(async (response) => {
                const payload: unknown = await response.json().catch(() => null);
                if (!response.ok) throw new Error(readITOperatorError(payload, response.status));
                const parsed = parseITOperatorReferenceData(payload);
                if (parsed === null) throw new Error("ข้อมูลตัวเลือกคิว IT ไม่ถูกต้อง กรุณาลองอีกครั้ง");
                if (controller.signal.aborted) return;
                setReferenceState({ key: refreshKey, kind: "loaded", value: parsed });
            })
            .catch((cause: unknown) => {
                if (controller.signal.aborted) return;
                setReferenceState({
                    key: refreshKey,
                    kind: "error",
                    message: cause instanceof Error ? cause.message : readITOperatorError(null, 500),
                });
            });
        return () => controller.abort();
    }, [refreshKey]);

    useEffect(() => {
        activeRequestKeyRef.current = requestKey;
    }, [requestKey]);

    const handleFilterSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault();
        setStaleCursorReloaded(false);
        setFilters(draft);
    };

    const handleLoadMore = async (): Promise<void> => {
        if (!list?.nextCursor || currentQueueState?.kind !== "loaded" || currentQueueState.loadingMore) return;
        const cursor = list.nextCursor;
        setQueueState({ ...currentQueueState, loadingMore: true, loadMoreError: null });
        const query = new URLSearchParams({ cursor });
        query.set("status", filters.status);
        if (filters.type) query.set("type", filters.type);
        if (filters.priority) query.set("priority", filters.priority);
        if (filters.triageState) query.set("triageState", filters.triageState);
        if (filters.categoryId !== undefined) query.set("categoryId", String(filters.categoryId));
        if (filters.assignmentState) query.set("assignmentState", filters.assignmentState);
        if (filters.assigneeUserId !== undefined) query.set("assigneeUserId", String(filters.assigneeUserId));

        try {
            const response = await fetch(`${API_ROUTES.itOperatorTickets.list}?${query}`);
            const payload: unknown = await response.json().catch(() => null);
            if (response.status === 409 && isITOperatorQueueCursorStale(payload)) {
                // The cursor anchor moved; reload from the first page instead of
                // presenting an inconsistent continuation. Ignore it if the
                // filters or a refresh already replaced this queue.
                if (activeRequestKeyRef.current === requestKey) {
                    setStaleCursorReloaded(true);
                    setRefreshKey((current) => current + 1);
                }
                return;
            }
            if (!response.ok) throw new Error(readITOperatorError(payload, response.status));
            const nextPage = parseITOperatorTicketList(payload);
            if (nextPage === null) throw new Error("ข้อมูลคิว IT Ticket ไม่ถูกต้อง กรุณาลองอีกครั้ง");
            setQueueState((current) => {
                if (
                    current?.key !== requestKey
                    || current.kind !== "loaded"
                    || current.list.nextCursor !== cursor
                ) return current;
                const merged = mergeITOperatorQueuePage(current.list.tickets, nextPage.tickets);
                return {
                    ...current,
                    list: {
                        tickets: [...merged.tickets],
                        nextCursor: nextPage.nextCursor,
                        limit: nextPage.limit,
                        awaitingClosureCount: nextPage.awaitingClosureCount,
                    },
                    loadingMore: false,
                    loadMoreError: null,
                    reordered: current.reordered || merged.repositionedTicketIds.length > 0,
                };
            });
        } catch (cause: unknown) {
            setQueueState((current) => current?.key !== requestKey || current.kind !== "loaded"
                ? current
                : {
                    ...current,
                    loadingMore: false,
                    loadMoreError: cause instanceof Error
                        ? cause.message
                        : readITOperatorError(null, 500),
                });
        }
    };

    const selectView = (status: ITOperatorQueueStatusFilter): void => {
        setStaleCursorReloaded(false);
        setDraft((current) => ({ ...current, status }));
        setFilters((current) => ({ ...current, status }));
    };

    const retry = (): void => {
        setStaleCursorReloaded(false);
        setRefreshKey((current) => current + 1);
    };
    const reordered = currentQueueState?.kind === "loaded" && currentQueueState.reordered;
    // Keep the last known count visible while a different view is loading.
    const lastAwaitingClosureCount = queueState?.kind === "loaded"
        ? queueState.list.awaitingClosureCount
        : null;

    return (
        <section className={embedded ? "" : "min-h-[calc(100dvh-6rem)]"}>
            <div className="mx-auto max-w-7xl space-y-6">
                <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                    {!embedded ? <div className="min-w-0 space-y-1">
                        <h1 data-page-heading tabIndex={-1} className="text-2xl font-bold tracking-tight text-content-heading [overflow-wrap:anywhere] md:text-3xl">
                            คิว IT Ticket
                        </h1>
                        <p className="max-w-[70ch] text-sm leading-6 text-content-secondary">
                            คิวเริ่มจากงานที่กำลังดำเนินการ เรียง P0 ถึง P3 และแสดง Ticket เก่าก่อนในระดับเดียวกัน งานที่แก้ไขแล้วอยู่ในมุมมองรอปิดงาน
                        </p>
                    </div> : null}
                    <Button type="button" variant="outline" onClick={retry}>
                        <RefreshCw aria-hidden="true" />
                        โหลดข้อมูลใหม่
                    </Button>
                </header>

                {referenceError ? (
                    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
                        <p>{referenceError}</p>
                        <Button type="button" size="sm" variant="outline" onClick={retry}>โหลดตัวเลือกอีกครั้ง</Button>
                    </div>
                ) : null}

                <QueueViewSwitcher
                    status={filters.status}
                    awaitingClosureCount={lastAwaitingClosureCount}
                    onSelect={selectView}
                />

                <QueueFiltersForm
                    draft={draft}
                    setDraft={setDraft}
                    reference={reference}
                    onSubmit={handleFilterSubmit}
                />

                <section aria-labelledby="it-ticket-queue-results-heading">
                    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <h2 id="it-ticket-queue-results-heading" className="text-lg font-semibold text-content-heading">รายการ Ticket</h2>
                        {list ? (
                            <p aria-live="polite" className="text-sm text-content-secondary">
                                แสดง {list.tickets.length} รายการ
                            </p>
                        ) : null}
                    </div>
                    {staleCursorReloaded && !queueError ? (
                        <div role="status" className="mb-3 flex gap-3 rounded-lg border border-status-info-border bg-status-info-surface px-4 py-3 text-sm leading-6 text-status-info-strong">
                            <RefreshCw aria-hidden="true" className="mt-1 size-4 shrink-0" />
                            <p>ลำดับคิวมีการเปลี่ยนแปลงระหว่างโหลดรายการถัดไป ระบบจึงโหลดคิวใหม่ตั้งแต่รายการแรก</p>
                        </div>
                    ) : null}
                    {reordered ? (
                        <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-warning-border bg-status-warning-surface px-4 py-3 text-sm leading-6 text-status-warning-strong">
                            <div className="flex min-w-0 gap-3">
                                <CircleAlert aria-hidden="true" className="mt-1 size-4 shrink-0" />
                                <p>มี Ticket เปลี่ยนลำดับระหว่างโหลด รายการที่แสดงอาจไม่ครบหรือไม่เป็นลำดับล่าสุด</p>
                            </div>
                            <Button type="button" size="sm" variant="outline" onClick={retry}>โหลดคิวใหม่</Button>
                        </div>
                    ) : null}
                    {loading ? (
                        <Card><QueueSkeleton /></Card>
                    ) : null}
                    {!loading && queueError ? (
                        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
                            <div className="flex gap-3">
                                <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                                <p>{queueError}</p>
                            </div>
                            <Button type="button" variant="outline" onClick={retry}>ลองอีกครั้ง</Button>
                        </div>
                    ) : null}
                    {!loading && !queueError && list?.tickets.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-border-neutral bg-surface-subtle px-5 py-10 text-center">
                            <TicketCheck aria-hidden="true" className="mx-auto size-8 text-content-muted" />
                            <h2 className="mt-3 font-semibold text-content-heading">
                                {filters.status === "RESOLVED" ? "ไม่มี Ticket ที่รอปิดงานในตัวกรองนี้" : "ไม่พบ Ticket ในตัวกรองนี้"}
                            </h2>
                            <p className="mx-auto mt-1 max-w-[56ch] text-sm leading-6 text-content-secondary">
                                {filters.status === "RESOLVED"
                                    ? "Ticket ที่แก้ไขแล้วจะแสดงที่นี่จนกว่าจะปิดงานหรือเปิดงานอีกครั้ง"
                                    : "ปรับตัวกรองเพื่อดูรายการอื่น หรือกลับมาตรวจสอบคิวอีกครั้ง"}
                            </p>
                        </div>
                    ) : null}
                    {!loading && !queueError && list && list.tickets.length > 0 ? (
                        <>
                            <Card className="hidden overflow-hidden py-0 2xl:block">
                                <CardContent className="overflow-x-auto px-0 py-0">
                                    <table className="w-full min-w-[1000px] border-collapse text-left text-sm">
                                        <thead className="bg-surface-subtle text-xs font-semibold text-content-secondary">
                                            <tr>
                                                <th scope="col" className="whitespace-nowrap px-3 py-3">Ticket</th>
                                                <th scope="col" className="whitespace-nowrap px-3 py-3">ผู้แจ้ง</th>
                                                <th scope="col" className="whitespace-nowrap px-3 py-3">Priority</th>
                                                <th scope="col" className="whitespace-nowrap px-3 py-3">สถานะ</th>
                                                <th scope="col" className="whitespace-nowrap px-3 py-3">ผู้รับผิดชอบ</th>
                                                <th scope="col" className="whitespace-nowrap px-3 py-3">หมวดหมู่</th>
                                                <th scope="col" className="whitespace-nowrap px-3 py-3">สร้างเมื่อ</th>
                                                <th scope="col" className="whitespace-nowrap px-3 py-3">อัปเดตล่าสุด</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-border-neutral">
                                            {list.tickets.map((ticket) => (
                                                <tr key={ticket.id} className="align-top hover:bg-surface-subtle">
                                                    <td className="break-words px-3 py-4">
                                                        <Link
                                                            href={`${APP_ROUTES.dashboardITQueue}/${ticket.id}`}
                                                            className="block min-w-40 font-semibold text-content-heading [overflow-wrap:anywhere] underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                        >
                                                            #{ticket.id} · {ticket.title}
                                                        </Link>
                                                        <p className="mt-1 text-xs text-content-secondary">{IT_TICKET_TYPE_LABELS[ticket.type]}</p>
                                                    </td>
                                                    <td className="break-words px-3 py-4">
                                                        <p className="font-medium text-content-body"><WordSafeName value={ticket.requester.displayName} /></p>
                                                        <p className="mt-1 text-xs text-content-muted">
                                                            {ticket.requester.departmentNameSnapshot ?? "ไม่ระบุแผนก"}
                                                        </p>
                                                    </td>
                                                    <td className="px-3 py-4">
                                                        <ITTicketPriorityBadge priority={ticket.priority} />
                                                        <span className="mt-1.5 block"><TicketTriage triaged={ticket.isTriaged} /></span>
                                                    </td>
                                                    <td className="px-3 py-4"><ITTicketStatusBadge status={ticket.status} /></td>
                                                    <td className="break-words px-3 py-4"><TicketAssignment ticket={ticket} wordSafe /></td>
                                                    <td className="break-words px-3 py-4"><TicketCategory ticket={ticket} wordSafe /></td>
                                                    <td className="whitespace-nowrap px-3 py-4 text-xs text-content-secondary">
                                                        {formatITTicketDate(ticket.createdAt)}
                                                        {isTicketAgeShown(ticket) ? (
                                                            <span className="mt-1 block"><TicketAge ticket={ticket} /></span>
                                                        ) : null}
                                                    </td>
                                                    <td className="whitespace-nowrap px-3 py-4 text-xs text-content-secondary">{formatITTicketDate(ticket.updatedAt)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </CardContent>
                            </Card>
                            <ul aria-label="รายการ Ticket สำหรับหน้าจอขนาดเล็ก" className="space-y-3 2xl:hidden">
                                {list.tickets.map((ticket) => (
                                    <li key={ticket.id}>
                                        <Link
                                            href={`${APP_ROUTES.dashboardITQueue}/${ticket.id}`}
                                            className="block rounded-xl border border-border-neutral bg-background p-4 outline-none transition-colors hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring"
                                        >
                                            <div className="flex flex-wrap items-start justify-between gap-3">
                                                <span className="min-w-0 font-semibold text-content-heading [overflow-wrap:anywhere]">
                                                    #{ticket.id} · {ticket.title}
                                                </span>
                                                <div className="flex flex-wrap items-center justify-end gap-2">
                                                    <ITTicketPriorityBadge priority={ticket.priority} />
                                                    <ITTicketStatusBadge status={ticket.status} />
                                                </div>
                                            </div>
                                            <p className="mt-1 text-sm text-content-secondary">{IT_TICKET_TYPE_LABELS[ticket.type]}</p>
                                            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                                                <TicketTriage triaged={ticket.isTriaged} />
                                                <TicketAge ticket={ticket} />
                                            </div>
                                            <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-3 border-t border-border-neutral pt-3 text-sm">
                                                <div className="min-w-0">
                                                    <dt className="text-xs text-content-muted">ผู้แจ้ง</dt>
                                                    <dd className="mt-1 break-words text-content-body">{ticket.requester.displayName}</dd>
                                                </div>
                                                <div className="min-w-0">
                                                    <dt className="text-xs text-content-muted">ผู้รับผิดชอบ</dt>
                                                    <dd className="mt-1 break-words text-content-body"><TicketAssignment ticket={ticket} /></dd>
                                                </div>
                                                <div className="min-w-0">
                                                    <dt className="text-xs text-content-muted">หมวดหมู่</dt>
                                                    <dd className="mt-1 break-words text-content-body"><TicketCategory ticket={ticket} /></dd>
                                                </div>
                                                <div className="min-w-0">
                                                    <dt className="text-xs text-content-muted">แผนกผู้แจ้ง</dt>
                                                    <dd className="mt-1 break-words text-content-body">{ticket.requester.departmentNameSnapshot ?? "ไม่ระบุแผนก"}</dd>
                                                </div>
                                            </dl>
                                            <div className="mt-3 flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-content-muted">
                                                <span>สร้าง {formatITTicketDate(ticket.createdAt)}</span>
                                                <span>อัปเดต {formatITTicketDate(ticket.updatedAt)}</span>
                                            </div>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </>
                    ) : null}
                    {currentQueueState?.kind === "loaded" && currentQueueState.loadMoreError ? (
                        <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
                            <p>{currentQueueState.loadMoreError}</p>
                            <Button type="button" size="sm" variant="outline" onClick={() => void handleLoadMore()}>โหลดหน้าถัดไปอีกครั้ง</Button>
                        </div>
                    ) : null}
                    {list?.nextCursor ? (
                        <div className="flex justify-center pt-4">
                            <Button
                                type="button"
                                variant="outline"
                                disabled={currentQueueState?.kind !== "loaded" || currentQueueState.loadingMore}
                                onClick={() => void handleLoadMore()}
                            >
                                <ArrowDown aria-hidden="true" />
                                {currentQueueState?.kind === "loaded" && currentQueueState.loadingMore
                                    ? "กำลังโหลดรายการถัดไป"
                                    : "โหลดรายการถัดไป"}
                            </Button>
                        </div>
                    ) : null}
                </section>
            </div>
        </section>
    );
}
