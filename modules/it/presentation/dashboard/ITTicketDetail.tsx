"use client";

import { allowDashboardNavigation } from "@/lib/ui/dashboard-navigation-guard";

import { useEffect, useState, type ReactElement } from "react";
import Link from "next/link";
import { ArrowLeft, CircleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { API_ROUTES, APP_ROUTES } from "@/lib/ssot/routes";
import { ITTicketConversation } from "./ITTicketConversation";
import { ITTicketActivity } from "../ITTicketActivity";
import { ITTicketStatusBadge } from "../ITTicketBadges";

import {
    IT_TICKET_TYPE_LABELS,
    type ITRequesterTicketDetail,
} from "../../contracts";
import {
    formatITTicketDate,
    isITTicketResponseRecord,
    parseITRequesterTicketDetail,
    readITRequesterError,
} from "./ticket-presentation";
import { ITTicketInitialAttachments } from "./ITTicketInitialAttachments";

interface LoadedDetail {
    readonly ticket: ITRequesterTicketDetail;
    readonly loadedAtMs: number;
}

type ITRequesterDetailState =
    | ({ readonly key: string; readonly kind: "loaded" } & LoadedDetail)
    | {
        readonly key: string;
        readonly kind: "error";
        readonly message: string;
        readonly status?: number;
        /** Stays on screen when only a refresh failed and access did not change. */
        readonly previous: LoadedDetail | null;
    };

function getKnownDetail(
    state: ITRequesterDetailState | null,
    ticketId: number,
): LoadedDetail | null {
    const detail = state?.kind === "loaded" ? state : state?.previous ?? null;
    return detail?.ticket.id === ticketId ? detail : null;
}

export function ITTicketDetail({
    ticketId,
    canCommentOwnTickets,
}: {
    readonly ticketId: number;
    readonly canCommentOwnTickets: boolean;
}): ReactElement {
    const [detailState, setDetailState] = useState<ITRequesterDetailState | null>(null);
    const [refreshKey, setRefreshKey] = useState(0);
    const requestKey = `${ticketId}:${refreshKey}`;
    const currentDetailState = detailState?.key === requestKey ? detailState : null;
    // The page stays mounted during a refresh, so the conversation keeps its draft and confirmation.
    const knownDetail = getKnownDetail(detailState, ticketId);
    const ticket = knownDetail?.ticket ?? null;
    const error = currentDetailState?.kind === "error" ? currentDetailState : null;
    const loading = currentDetailState === null;
    const refreshTicket = (): void => setRefreshKey((current) => current + 1);

    useEffect(() => {
        const controller = new AbortController();
        const showError = (message: string, status?: number): void => setDetailState((current) => ({
            key: requestKey,
            kind: "error",
            message,
            status,
            previous: status === 401 || status === 403 || status === 404
                ? null
                : getKnownDetail(current, ticketId),
        }));
        void fetch(API_ROUTES.itTickets.byId(ticketId), { signal: controller.signal })
            .then(async (response) => {
                const payload: unknown = await response.json().catch(() => null);
                if (controller.signal.aborted) return;
                if (!response.ok) {
                    showError(readITRequesterError(payload, response.status, "detail"), response.status);
                    return;
                }
                const parsed = isITTicketResponseRecord(payload) && payload.success === true
                    ? parseITRequesterTicketDetail(payload.ticket)
                    : null;
                if (parsed === null) {
                    showError("โหลดรายละเอียดคำขอไม่สำเร็จ กรุณาลองอีกครั้ง");
                    return;
                }
                setDetailState({ key: requestKey, kind: "loaded", ticket: parsed, loadedAtMs: Date.now() });
            })
            .catch(() => {
                if (controller.signal.aborted) return;
                showError(readITRequesterError(null, 500, "detail"));
            });

        return () => controller.abort();
    }, [ticketId, requestKey]);

    return (
        <section className="min-h-[calc(100dvh-6rem)]">
            <div className="mx-auto max-w-4xl space-y-5">
                <Link onNavigate={(event) => { if (!allowDashboardNavigation()) event.preventDefault(); }} href={APP_ROUTES.dashboardIT} className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-brand-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                    <ArrowLeft aria-hidden="true" className="size-4" />
                    กลับไปยังรายการคำขอ
                </Link>

                {loading && !ticket ? (
                    <div role="status" aria-label="กำลังโหลดคำขอ" className="space-y-5">
                        <Skeleton className="h-8 w-1/2" />
                        <Skeleton className="h-64 w-full rounded-xl" />
                    </div>
                ) : null}
                {error && !ticket ? (
                    <div role="alert" className="space-y-4 rounded-xl border border-rose-200 bg-rose-50 p-5 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
                        <div className="flex gap-3">
                            <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                            <p>{error.message}</p>
                        </div>
                        {error.status === 401 ? (
                            <Button asChild variant="outline">
                                <Link href={APP_ROUTES.login}>เข้าสู่ระบบอีกครั้ง</Link>
                            </Button>
                        ) : error.status !== 403 && error.status !== 404 ? (
                            <Button type="button" variant="outline" onClick={refreshTicket}>
                                ลองอีกครั้ง
                            </Button>
                        ) : null}
                    </div>
                ) : null}
                {knownDetail && ticket ? (
                    <>
                        <header className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-border-neutral bg-surface-raised p-4 sm:flex-row sm:items-start sm:p-6">
                            <div className="min-w-0 space-y-2">
                                <h1 data-page-heading tabIndex={-1} className="text-2xl font-bold leading-tight tracking-tight text-content-heading [overflow-wrap:anywhere] md:text-3xl">
                                    {ticket.title}
                                </h1>
                                <p className="text-sm font-medium leading-6 text-content-secondary">
                                    คำขอ #{ticket.id}<span aria-hidden="true" className="mx-2">·</span>{IT_TICKET_TYPE_LABELS[ticket.type]}
                                </p>
                            </div>
                            <ITTicketStatusBadge status={ticket.status} />
                        </header>

                        <Card>
                            <CardContent className="space-y-6">
                                <div>
                                    <h2 className="text-base font-semibold text-content-heading">รายละเอียด</h2>
                                    <p className="mt-2 max-w-[70ch] whitespace-pre-wrap break-words text-base leading-7 text-content-body">
                                        {ticket.description}
                                    </p>
                                </div>
                                <ITTicketInitialAttachments attachments={ticket.initialAttachments} />
                                <dl className="grid gap-x-6 gap-y-4 border-t border-border-neutral pt-5 sm:grid-cols-2">
                                    <div>
                                        <dt className="text-xs font-semibold text-content-muted">สร้างเมื่อ</dt>
                                        <dd className="mt-1 text-sm text-content-body">{formatITTicketDate(ticket.createdAt)}</dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs font-semibold text-content-muted">อัปเดตล่าสุด</dt>
                                        <dd className="mt-1 text-sm text-content-body">{formatITTicketDate(ticket.updatedAt)}</dd>
                                    </div>
                                    {ticket.resolvedAt ? (
                                        <div>
                                            <dt className="text-xs font-semibold text-content-muted">แก้ไขเมื่อ</dt>
                                            <dd className="mt-1 text-sm text-content-body">{formatITTicketDate(ticket.resolvedAt)}</dd>
                                        </div>
                                    ) : null}
                                </dl>
                            </CardContent>
                        </Card>
                        <ITTicketConversation
                            ticketId={ticket.id}
                            status={ticket.status}
                            canComment={canCommentOwnTickets}
                            operator={false}
                            resolution={{ resolvedAt: ticket.resolvedAt, loadedAtMs: knownDetail.loadedAtMs }}
                            onTicketOutdated={refreshTicket}
                        />
                        {error ? (
                            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-danger-border bg-status-danger-surface px-4 py-3 text-sm leading-6 text-status-danger-strong">
                                <div className="flex min-w-0 gap-3">
                                    <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                                    <div>
                                        <p className="font-medium">ยังโหลดสถานะล่าสุดไม่ได้ ข้อมูลที่แสดงอาจไม่เป็นปัจจุบัน</p>
                                        <p>{error.message}</p>
                                    </div>
                                </div>
                                <Button type="button" variant="outline" onClick={refreshTicket}>ลองอีกครั้ง</Button>
                            </div>
                        ) : null}
                        <ITTicketActivity
                            ticketId={ticket.id}
                            ticketCreatedAt={ticket.createdAt}
                            audience="REQUESTER"
                            revision={refreshKey}
                            collapsible
                        />
                    </>
                ) : null}
            </div>
        </section>
    );
}
