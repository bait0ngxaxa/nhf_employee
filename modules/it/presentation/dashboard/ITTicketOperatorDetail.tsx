"use client";

import { useEffect, useRef, useState, type ReactElement, type ReactNode, type RefObject } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, CircleAlert, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DashboardNavigationLink } from "@/components/dashboard/layout/DashboardNavigationLink";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
    API_ROUTES,
    IT_DASHBOARD_TABS,
    toDashboardITTabPath,
} from "@/lib/ssot/routes";
import { withAuthMutationHeaders } from "@/lib/auth/mutation-headers";
import { getITTicketReplyFieldId, ITTicketConversation } from "./ITTicketConversation";
import { ITTicketNextStep } from "./ITTicketNextStep";
import { ITTicketTransitionDialog, type ITTicketTerminalTransition } from "./ITTicketTransitionDialog";
import {
    ITTicketTriageForm,
    type ITTicketTriageChanges,
    type ITTicketTriageDraft,
} from "./ITTicketTriageForm";
import { ITTicketActivity } from "../ITTicketActivity";
import { ITTicketPriorityBadge, ITTicketStatusBadge } from "../ITTicketBadges";
import { WordSafeName } from "../WordSafeName";

import {
    IT_TICKET_PRIORITY_LABELS,
    IT_TICKET_STATUS_LABELS,
    IT_TICKET_TYPE_LABELS,
    type ITOperatorReferenceData,
    type ITOperatorTicketDetail,
    type ITPresentationCapabilities,
} from "../../contracts";
import type { ITTicketStatus } from "@prisma/client";
import { getAllowedITTicketTransitions } from "../../domain/ticket-workflow";
import {
    formatITTicketDate,
    formatITTicketElapsed,
    isITOperatorMutationVersionConflict,
    isITTicketResponseRecord,
    parseITOperatorReferenceData,
    parseITOperatorTicketDetail,
    parseITOperatorTicketMutationSnapshot,
    readITOperatorError,
} from "./ticket-presentation";
import {
    buildITOperatorQueueHref,
    hasITOperatorQueueUrlFilters,
    parseITOperatorQueueUrlFilters,
} from "./operator-queue-url";
import { isKeyboardFocusLost } from "./focus-recovery";
import { ITTicketInitialAttachments } from "./ITTicketInitialAttachments";

interface LoadedDetail {
    readonly ticket: ITOperatorTicketDetail;
    readonly loadedAtMs: number;
}

type DetailState =
    | ({ readonly key: string; readonly kind: "loaded" } & LoadedDetail)
    | {
        readonly key: string;
        readonly kind: "error";
        readonly message: string;
        /** Stays on screen when only a refresh failed and access did not change. */
        readonly previous: LoadedDetail | null;
    };

function getKnownDetail(state: DetailState | null, ticketId: number): LoadedDetail | null {
    const detail = state?.kind === "loaded" ? state : state?.previous ?? null;
    return detail?.ticket.id === ticketId ? detail : null;
}

type ReferenceState =
    | { readonly key: number; readonly kind: "loaded"; readonly value: ITOperatorReferenceData }
    | { readonly key: number; readonly kind: "error"; readonly message: string };

type MutationReviewReason = "CONCURRENT_CHANGE" | "AMBIGUOUS_RESULT";
type MutationOutcome = "CONFIRMED" | "FAILED" | "REVIEW_REQUIRED";
/** An unsaved triage, and the Ticket version whose arrival makes it obsolete. */
interface TriageDraftState {
    readonly value: ITTicketTriageDraft;
    readonly savedInVersion: number | null;
}

interface MutationFocus {
    readonly trigger: HTMLButtonElement | null;
    readonly fallback: RefObject<HTMLHeadingElement | null>;
}

const EMPTY_TRIAGE_DRAFT: TriageDraftState = { value: {}, savedInVersion: null };

export function ITTicketOperatorDetail({
    ticketId,
    capabilities,
}: {
    readonly ticketId: number;
    readonly capabilities: ITPresentationCapabilities;
}): ReactElement {
    const searchParams = useSearchParams();
    const [detailState, setDetailState] = useState<DetailState | null>(null);
    const [referenceState, setReferenceState] = useState<ReferenceState | null>(null);
    const [refreshKey, setRefreshKey] = useState(0);
    const [referenceRefreshKey, setReferenceRefreshKey] = useState(0);
    const [busy, setBusy] = useState(false);
    const [mutationReviewReason, setMutationReviewReason] = useState<MutationReviewReason | null>(null);
    const [mutationAccessDenied, setMutationAccessDenied] = useState(false);
    const [pendingTerminalTransition, setPendingTerminalTransition] =
        useState<ITTicketTerminalTransition | null>(null);
    const [cancelMessage, setCancelMessage] = useState("");
    const [conversationReloadKey, setConversationReloadKey] = useState(0);
    const [triageDraft, setTriageDraft] = useState<TriageDraftState>(EMPTY_TRIAGE_DRAFT);
    const inFlightRef = useRef(false);
    const requiredVersionRef = useRef(0);
    const mutationFocusRef = useRef<MutationFocus | null>(null);
    const nextStepHeadingRef = useRef<HTMLHeadingElement>(null);
    const triageHeadingRef = useRef<HTMLHeadingElement>(null);
    const terminalTransitionTriggerRef = useRef<HTMLButtonElement | null>(null);
    const terminalTransitionCancelRef = useRef<HTMLButtonElement>(null);
    const terminalTransitionFallbackRef = useRef<HTMLHeadingElement>(null);
    const restoreTerminalTransitionFallbackRef = useRef(false);

    const detailKey = `${ticketId}:${refreshKey}`;
    const currentDetail = detailState?.key === detailKey ? detailState : null;
    // The page stays mounted when a refresh fails, so the conversation keeps its draft and confirmation.
    const knownDetail = getKnownDetail(detailState, ticketId);
    const ticket = knownDetail?.ticket ?? null;
    const detailError = currentDetail?.kind === "error" ? currentDetail.message : null;
    const loading = currentDetail === null;
    const currentReference = referenceState?.key === referenceRefreshKey ? referenceState : null;
    const reference = currentReference?.kind === "loaded" ? currentReference.value : null;
    const referenceError = currentReference?.kind === "error" ? currentReference.message : null;

    useEffect(() => {
        const controller = new AbortController();
        const showError = (message: string, status?: number): void => setDetailState((current) => ({
            key: detailKey,
            kind: "error",
            message,
            previous: status === 401 || status === 403 || status === 404
                ? null
                : getKnownDetail(current, ticketId),
        }));
        void fetch(API_ROUTES.itOperatorTickets.byId(ticketId), { signal: controller.signal })
            .then(async (response) => {
                const payload: unknown = await response.json().catch(() => null);
                if (controller.signal.aborted) return;
                if (!response.ok) {
                    showError(readITOperatorError(payload, response.status, "detail"), response.status);
                    return;
                }
                if (!isITTicketResponseRecord(payload) || payload.success !== true) {
                    throw new Error("ข้อมูล Ticket ไม่ถูกต้อง กรุณาลองอีกครั้ง");
                }
                const parsed = parseITOperatorTicketDetail(payload.ticket);
                if (parsed === null) throw new Error("ข้อมูล Ticket ไม่ถูกต้อง กรุณาลองอีกครั้ง");
                if (parsed.version < requiredVersionRef.current) {
                    showError("ข้อมูล Ticket ยังไม่ตรงกับผลการบันทึกล่าสุด กรุณาโหลดข้อมูลใหม่");
                    return;
                }
                requiredVersionRef.current = 0;
                setDetailState({ key: detailKey, kind: "loaded", ticket: parsed, loadedAtMs: Date.now() });
            })
            .catch((cause: unknown) => {
                if (controller.signal.aborted) return;
                showError(cause instanceof Error
                    ? cause.message
                    : readITOperatorError(null, 500, "detail"));
            });
        return () => controller.abort();
    }, [ticketId, detailKey]);

    useEffect(() => {
        const controller = new AbortController();
        void fetch(API_ROUTES.itOperatorTickets.reference, { signal: controller.signal })
            .then(async (response) => {
                const payload: unknown = await response.json().catch(() => null);
                if (!response.ok) throw new Error(readITOperatorError(payload, response.status));
                const parsed = parseITOperatorReferenceData(payload);
                if (parsed === null) throw new Error("ข้อมูลตัวเลือก Ticket ไม่ถูกต้อง กรุณาลองอีกครั้ง");
                if (controller.signal.aborted) return;
                setReferenceState({ key: referenceRefreshKey, kind: "loaded", value: parsed });
            })
            .catch((cause: unknown) => {
                if (controller.signal.aborted) return;
                setReferenceState({
                    key: referenceRefreshKey,
                    kind: "error",
                    message: cause instanceof Error ? cause.message : readITOperatorError(null, 500),
                });
            });
        return () => controller.abort();
    }, [referenceRefreshKey]);

    // Once a command settles, keyboard focus returns to its button or to its section.
    useEffect(() => {
        const pending = mutationFocusRef.current;
        if (pending === null || busy || loading) return;
        mutationFocusRef.current = null;
        if (!isKeyboardFocusLost()) return;
        if (pending.trigger?.isConnected && !pending.trigger.disabled) pending.trigger.focus();
        else pending.fallback.current?.focus();
    }, [busy, loading]);

    const refreshTicket = (): void => setRefreshKey((current) => current + 1);
    // The pressed button is gone while loading.
    const retryRefresh = (): void => {
        mutationFocusRef.current = {
            trigger: null,
            fallback: canManage ? nextStepHeadingRef : terminalTransitionFallbackRef,
        };
        refreshTicket();
    };

    const dropTriageDraftField = (field: "assigneeUserId" | "categoryId"): void =>
        setTriageDraft(({ value, savedInVersion }) => ({
            value: { ...value, [field]: undefined },
            savedInVersion,
        }));

    const runMutation = async (
        route: string,
        body: Readonly<Record<string, number | string | null>>,
        successMessage: string,
        onConfirmed?: (savedVersion: number) => void,
    ): Promise<MutationOutcome> => {
        if (!ticket || loading || detailError !== null || inFlightRef.current || mutationReviewReason !== null || mutationAccessDenied) {
            return "FAILED";
        }
        inFlightRef.current = true;
        setBusy(true);

        try {
            const response = await fetch(route, withAuthMutationHeaders({
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...body, expectedVersion: ticket.version }),
            }));
            const payload: unknown = await response.json().catch(() => null);
            if (!response.ok) {
                const message = readITOperatorError(payload, response.status, "update");
                if (response.status === 409) {
                    if (isITOperatorMutationVersionConflict(payload)) {
                        setMutationReviewReason("CONCURRENT_CHANGE");
                        setTriageDraft(EMPTY_TRIAGE_DRAFT);
                        toast.error("Ticket มีการเปลี่ยนแปลง กรุณาตรวจสอบข้อมูลล่าสุด");
                        refreshTicket();
                        return "REVIEW_REQUIRED";
                    } else {
                        toast.error(message);
                        if (isITTicketResponseRecord(payload)) {
                            if (payload.code === "ASSIGNEE_NOT_ELIGIBLE") {
                                dropTriageDraftField("assigneeUserId");
                                setReferenceRefreshKey((key) => key + 1);
                            } else if (payload.code === "CATEGORY_INACTIVE") {
                                dropTriageDraftField("categoryId");
                                setReferenceRefreshKey((key) => key + 1);
                            }
                        }
                    }
                    refreshTicket();
                } else if (response.status === 401 || response.status === 403) {
                    toast.error(message);
                    setMutationAccessDenied(true);
                    return "REVIEW_REQUIRED";
                } else if (response.status >= 500) {
                    setMutationReviewReason("AMBIGUOUS_RESULT");
                    toast.error("ไม่สามารถยืนยันผลการบันทึกได้ กำลังโหลดข้อมูลล่าสุด");
                    refreshTicket();
                    return "REVIEW_REQUIRED";
                } else {
                    toast.error(message);
                }
                return "FAILED";
            }

            const result = parseITOperatorTicketMutationSnapshot(payload);
            if (result === null || result.ticket.id !== ticket.id
                || result.ticket.version < ticket.version) {
                setMutationReviewReason("AMBIGUOUS_RESULT");
                toast.error("ไม่สามารถยืนยันผลการบันทึกได้ กำลังโหลดข้อมูลล่าสุด");
                refreshTicket();
                return "REVIEW_REQUIRED";
            }

            requiredVersionRef.current = result.ticket.version;
            onConfirmed?.(result.ticket.version);
            toast.success(successMessage);
            refreshTicket();
            return "CONFIRMED";
        } catch {
            setMutationReviewReason("AMBIGUOUS_RESULT");
            toast.error("ไม่สามารถยืนยันผลการบันทึกได้ กำลังโหลดข้อมูลล่าสุด");
            refreshTicket();
            return "REVIEW_REQUIRED";
        } finally {
            inFlightRef.current = false;
            setBusy(false);
        }
    };

    const canManage = capabilities.canManageTickets && !mutationAccessDenied;
    const actionsDisabled = busy || loading || detailError !== null || mutationReviewReason !== null || !ticket;
    // A saved draft stays on screen until the Ticket that contains it arrives.
    const triageDraftValue = ticket !== null
        && triageDraft.savedInVersion !== null
        && ticket.version >= triageDraft.savedInVersion
        ? EMPTY_TRIAGE_DRAFT.value
        : triageDraft.value;
    const allowedTransitions = ticket
        ? getAllowedITTicketTransitions(ticket.status)
        : [];

    const handleTriage = (changes: ITTicketTriageChanges, trigger: HTMLButtonElement | null): void => {
        if (!ticket) return;
        mutationFocusRef.current = { trigger, fallback: triageHeadingRef };
        void runMutation(
            API_ROUTES.itOperatorTickets.triageById(ticket.id),
            changes,
            "บันทึกการประเมินและมอบหมายแล้ว",
            (savedVersion) => setTriageDraft((current) => ({
                value: current.value,
                savedInVersion: savedVersion,
            })),
        );
    };

    const handleClaim = (trigger: HTMLButtonElement): void => {
        if (!ticket) return;
        mutationFocusRef.current = { trigger, fallback: nextStepHeadingRef };
        void runMutation(API_ROUTES.itOperatorTickets.claimById(ticket.id), {}, "รับงานแล้ว");
    };

    const handleTransition = (
        targetStatus: ITTicketStatus,
        trigger: HTMLButtonElement,
    ): void => {
        if (!ticket || !allowedTransitions.includes(targetStatus)) return;

        if (targetStatus === "CLOSED" || targetStatus === "CANCELLED") {
            terminalTransitionTriggerRef.current = trigger;
            restoreTerminalTransitionFallbackRef.current = false;
            setPendingTerminalTransition({
                ticketId: ticket.id,
                ticketVersion: ticket.version,
                targetStatus,
            });
            return;
        }

        mutationFocusRef.current = { trigger, fallback: nextStepHeadingRef };
        void runMutation(
            API_ROUTES.itOperatorTickets.statusById(ticket.id),
            { targetStatus },
            `เปลี่ยนสถานะเป็น${IT_TICKET_STATUS_LABELS[targetStatus]}แล้ว`,
        );
    };

    const activeTerminalTransition = pendingTerminalTransition?.ticketId === ticket?.id
        ? pendingTerminalTransition
        : null;
    const isTerminalTransitionStale = activeTerminalTransition !== null
        && ticket !== null
        && (activeTerminalTransition.ticketVersion !== ticket.version
            || !allowedTransitions.includes(activeTerminalTransition.targetStatus));

    const confirmTerminalTransition = async (): Promise<void> => {
        const transition = activeTerminalTransition;
        if (!transition || !ticket) return;

        if (transition.ticketVersion !== ticket.version
            || !allowedTransitions.includes(transition.targetStatus)) {
            restoreTerminalTransitionFallbackRef.current = true;
            setPendingTerminalTransition(null);
            setMutationReviewReason("CONCURRENT_CHANGE");
            refreshTicket();
            return;
        }

        const successMessage = transition.targetStatus === "CLOSED"
            ? "ปิด Ticket เรียบร้อยแล้ว"
            : "ยกเลิก Ticket เรียบร้อยแล้ว";
        const outcome = await runMutation(
            API_ROUTES.itOperatorTickets.statusById(transition.ticketId),
            {
                targetStatus: transition.targetStatus,
                ...(transition.targetStatus === "CANCELLED" ? { message: cancelMessage.trim() } : {}),
            },
            successMessage,
            () => setCancelMessage(""),
        );

        if (outcome !== "FAILED") {
            restoreTerminalTransitionFallbackRef.current = true;
            setPendingTerminalTransition(null);
            // The cancellation reason is (or may be) a new message.
            if (transition.targetStatus === "CANCELLED") setConversationReloadKey((key) => key + 1);
        }
    };

    const queueHref = hasITOperatorQueueUrlFilters(searchParams)
        ? buildITOperatorQueueHref(parseITOperatorQueueUrlFilters(searchParams))
        : toDashboardITTabPath(IT_DASHBOARD_TABS.queue);
    return (
        <section
            data-navigation-submitting={busy}
            data-navigation-unresolved={mutationReviewReason !== null}
            data-navigation-recovery={mutationReviewReason === "CONCURRENT_CHANGE"
                ? "Ticket มีการเปลี่ยนแปลง กรุณาตรวจสอบข้อมูลล่าสุดให้เสร็จก่อนเปลี่ยนหน้า"
                : "ยังยืนยันผลการบันทึกไม่ได้ กรุณาตรวจสอบข้อมูล Ticket ล่าสุดให้เสร็จก่อนเปลี่ยนหน้า"}
            className="min-h-[calc(100dvh-6rem)]"
        >
            <div className="mx-auto max-w-6xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-x-4">
                    <DashboardNavigationLink href={queueHref} className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-brand-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                        <ArrowLeft aria-hidden="true" className="size-4" />
                        กลับไปยังคิว IT Ticket
                    </DashboardNavigationLink>
                    {loading && ticket ? (
                        <p role="status" className="text-sm text-content-secondary">
                            กำลังโหลดข้อมูล Ticket ล่าสุด การดำเนินการถูกพักไว้ชั่วคราว
                        </p>
                    ) : null}
                </div>

                {loading && !ticket ? (
                    <div role="status" aria-label="กำลังโหลด Ticket" className="space-y-4">
                        <Skeleton className="h-8 w-2/5" />
                        <Skeleton className="h-72 w-full rounded-xl" />
                        <Skeleton className="h-48 w-full rounded-xl" />
                    </div>
                ) : null}

                {detailError && !ticket ? (
                    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
                        <div className="flex gap-3">
                            <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                            <p>{detailError}</p>
                        </div>
                        <Button type="button" variant="outline" onClick={refreshTicket}>
                            <RefreshCw aria-hidden="true" />
                            โหลดอีกครั้ง
                        </Button>
                    </div>
                ) : null}

                {knownDetail && ticket ? (
                    <>
                        <header className="space-y-2">
                            <h1 ref={terminalTransitionFallbackRef} data-page-heading tabIndex={-1} className="rounded-sm text-2xl font-bold leading-tight tracking-tight text-content-heading outline-none [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:text-3xl">
                                {ticket.title}
                            </h1>
                            <p className="text-sm leading-6 text-content-secondary">
                                #{ticket.id} · {IT_TICKET_TYPE_LABELS[ticket.type]} · <WordSafeName value={ticket.requester.displayName} />
                                {" · "}{ticket.requester.departmentNameSnapshot ?? "ไม่ระบุแผนก"}
                                {" · "}<span className="whitespace-nowrap">แจ้งมาแล้ว {formatITTicketElapsed(ticket.createdAt, knownDetail.loadedAtMs)}</span>
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                                <ITTicketStatusBadge status={ticket.status} />
                                <ITTicketPriorityBadge priority={ticket.priority} />
                            </div>
                        </header>

                        {mutationReviewReason !== null && detailError === null ? (
                            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
                                <p>
                                    {mutationReviewReason === "CONCURRENT_CHANGE"
                                        ? "Ticket นี้มีการเปลี่ยนแปลงจากผู้ใช้อื่น ระบบโหลดข้อมูลล่าสุดแล้ว กรุณาตรวจสอบข้อมูลก่อนดำเนินการต่อ"
                                        : "ไม่สามารถยืนยันผลการบันทึกล่าสุดได้ ระบบโหลดข้อมูล Ticket ล่าสุดแล้ว กรุณาตรวจสอบข้อมูลก่อนดำเนินการต่อ"}
                                </p>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={busy || loading || !ticket}
                                    onClick={() => setMutationReviewReason(null)}
                                >
                                    ตรวจสอบข้อมูลล่าสุดแล้ว
                                </Button>
                            </div>
                        ) : null}
                        {mutationAccessDenied ? (
                            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
                                สิทธิ์หรือสถานะพนักงานเปลี่ยนแปลง จึงปิดการดำเนินการไว้ กรุณาโหลดหน้าใหม่เพื่อตรวจสอบสิทธิ์ปัจจุบัน
                            </div>
                        ) : null}
                        {referenceError ? (
                            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
                                <p>{referenceError}</p>
                                <Button type="button" size="sm" variant="outline" onClick={() => setReferenceRefreshKey((key) => key + 1)}>
                                    โหลดตัวเลือกอีกครั้ง
                                </Button>
                            </div>
                        ) : null}

                        <div className="@container">
                            {/* The flexible last row absorbs a tall actions column, so the cards keep their own height. */}
                            <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_20rem] @4xl:grid-rows-[auto_auto_1fr] @4xl:gap-x-6">
                                <Card className="gap-0 py-5">
                                    <CardContent className="space-y-5 px-4 md:px-6">
                                        <div>
                                            <h2 className="text-base font-semibold text-content-heading">รายละเอียด</h2>
                                            <p className="mt-2 max-w-[70ch] whitespace-pre-wrap break-words text-base leading-7 text-content-body">
                                                {ticket.description}
                                            </p>
                                        </div>
                                        <ITTicketInitialAttachments attachments={ticket.initialAttachments} />
                                        <dl className="flex flex-wrap gap-x-6 gap-y-2 border-t border-border-neutral pt-4 text-sm">
                                            <TicketFact label="สร้างเมื่อ">{formatITTicketDate(ticket.createdAt)}</TicketFact>
                                            <TicketFact label="อัปเดตล่าสุด">{formatITTicketDate(ticket.updatedAt)}</TicketFact>
                                            {ticket.resolvedAt ? (
                                                <TicketFact label="แก้ไขเมื่อ">{formatITTicketDate(ticket.resolvedAt)}</TicketFact>
                                            ) : null}
                                            {ticket.triagedAt ? (
                                                <TicketFact label="ประเมินเมื่อ">
                                                    {formatITTicketDate(ticket.triagedAt)}
                                                    {ticket.triagedBy ? <> โดย <WordSafeName value={ticket.triagedBy.displayName} /></> : null}
                                                </TicketFact>
                                            ) : null}
                                        </dl>
                                    </CardContent>
                                </Card>

                                <section aria-label="ดำเนินการกับ Ticket" className="space-y-4 @4xl:col-start-2 @4xl:row-span-3 @4xl:row-start-1">
                                    {detailError ? (
                                        <div role="alert" className="space-y-3 rounded-lg border border-status-danger-border bg-status-danger-surface px-4 py-3 text-sm leading-6 text-status-danger-strong">
                                            <div className="flex gap-3">
                                                <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                                                <div className="min-w-0">
                                                    <p className="font-medium">ยังโหลดข้อมูลล่าสุดไม่ได้ การดำเนินการถูกพักไว้จนกว่าจะโหลดสำเร็จ</p>
                                                    <p>{detailError}</p>
                                                </div>
                                            </div>
                                            <Button type="button" variant="outline" onClick={retryRefresh}>
                                                <RefreshCw aria-hidden="true" />
                                                โหลดอีกครั้ง
                                            </Button>
                                        </div>
                                    ) : null}
                                    {canManage ? (
                                        <>
                                            <ITTicketNextStep
                                                ticket={ticket}
                                                loadedAtMs={knownDetail.loadedAtMs}
                                                canComment={capabilities.canCommentAllTickets}
                                                disabled={actionsDisabled}
                                                headingRef={nextStepHeadingRef}
                                                onClaim={handleClaim}
                                                onTransition={handleTransition}
                                                onAsk={() => document.getElementById(getITTicketReplyFieldId(ticket.id))?.focus()}
                                            />
                                            <ITTicketTriageForm
                                                ticket={ticket}
                                                reference={reference}
                                                draft={triageDraftValue}
                                                saved={triageDraft.savedInVersion !== null}
                                                disabled={actionsDisabled}
                                                headingRef={triageHeadingRef}
                                                onDraftChange={(value) => setTriageDraft({ value, savedInVersion: null })}
                                                onSave={handleTriage}
                                            />
                                        </>
                                    ) : (
                                        <div className="space-y-4 rounded-xl border border-border-neutral bg-surface-subtle p-4 md:p-5">
                                            <p className="text-sm leading-6 text-content-secondary">
                                                บัญชีนี้มีสิทธิ์อ่านคิว แต่ไม่มีสิทธิ์ดำเนินการกับ Ticket
                                            </p>
                                            <dl className="space-y-3 text-sm">
                                                <TicketFact label="Priority">{IT_TICKET_PRIORITY_LABELS[ticket.priority]}</TicketFact>
                                                <TicketFact label="หมวดหมู่">
                                                    {ticket.category?.name ?? "ยังไม่จัดหมวดหมู่"}
                                                    {ticket.category && !ticket.category.isActive ? " (ปิดใช้งาน)" : ""}
                                                </TicketFact>
                                                <TicketFact label="ผู้รับผิดชอบ">
                                                    {ticket.assignee
                                                        ? <WordSafeName value={ticket.assignee.displayName} />
                                                        : "ยังไม่มีผู้รับผิดชอบ"}
                                                </TicketFact>
                                            </dl>
                                        </div>
                                    )}
                                </section>

                                <ITTicketConversation
                                    ticketId={ticket.id}
                                    status={ticket.status}
                                    canComment={capabilities.canCommentAllTickets}
                                    operator
                                    canManage={canManage}
                                    reloadKey={conversationReloadKey}
                                    onTicketOutdated={refreshTicket}
                                />
                                <ITTicketActivity
                                    ticketId={ticket.id}
                                    ticketCreatedAt={ticket.createdAt}
                                    audience="OPERATOR"
                                    revision={ticket.version}
                                />
                            </div>
                        </div>
                    </>
                ) : null}
            </div>

            <ITTicketTransitionDialog
                ticket={ticket}
                transition={activeTerminalTransition}
                stale={isTerminalTransitionStale}
                loading={busy}
                disabled={actionsDisabled || isTerminalTransitionStale}
                cancelButtonRef={terminalTransitionCancelRef}
                triggerRef={terminalTransitionTriggerRef}
                fallbackFocusRef={terminalTransitionFallbackRef}
                restoreFallbackRef={restoreTerminalTransitionFallbackRef}
                message={cancelMessage}
                onMessageChange={setCancelMessage}
                onClose={() => setPendingTerminalTransition(null)}
                onConfirm={() => void confirmTerminalTransition()}
            />
        </section>
    );
}

function TicketFact({ label, children }: {
    readonly label: string;
    readonly children: ReactNode;
}): ReactElement {
    return (
        <div className="min-w-0">
            <dt className="text-xs text-content-secondary">{label}</dt>
            <dd className="break-words text-content-body">{children}</dd>
        </div>
    );
}
