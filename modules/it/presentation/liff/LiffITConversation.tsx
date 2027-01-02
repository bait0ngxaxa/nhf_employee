"use client";

/* eslint-disable @next/next/no-img-element -- Private attachment bytes are fetched with the authenticated LIFF session and displayed from a protected Blob URL. */

import {
    useEffect,
    useRef,
    useState,
    type ChangeEvent,
    type FormEvent,
    type ReactElement,
} from "react";
import {
    CircleAlert,
    RefreshCw,
    Send,
    X,
} from "lucide-react";
import type { ITTicketStatus } from "@prisma/client";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { createIdempotencyKey } from "@/lib/client/idempotency-key";
import { LiffApiError } from "@/modules/line/client";
import {
    IT_TICKET_ATTACHMENT_ACCEPTED_TYPES,
    IT_TICKET_ATTACHMENT_MAX_BYTES,
    IT_TICKET_ATTACHMENT_MAX_FILES,
    IT_TICKET_ATTACHMENT_MAX_TOTAL_BYTES,
    IT_TICKET_COMMENTABLE_STATUSES,
    IT_TICKET_COMMENT_MAX_LENGTH,
    IT_TICKET_STATUS_LABELS,
    type ITTicketAttachmentSummary,
    type ITTicketConversationItem,
    type ITTicketConversationPage,
} from "../../contracts";
import {
    createITTicketCommentAttemptSignature,
    validateITTicketAttachmentSelection,
    type ITTicketCommentMode,
    type SelectedITTicketAttachment,
} from "../dashboard/ticket-attachment-client";
import {
    describeITTicketReopenPeriod,
    formatITTicketDate,
    IT_TICKET_CLOSED_REQUESTER_HINT,
    IT_TICKET_MESSAGE_REFUSED_MESSAGE,
    IT_TICKET_REPLY_RESUMED_MESSAGE,
    IT_TICKET_REPLY_RESUMES_HINT,
    isITTicketMessageRefusal,
    mergeITTicketConversationItems,
} from "../dashboard/ticket-presentation";
import { isKeyboardFocusLost, useHiddenFormFocusRecovery } from "../dashboard/focus-recovery";
import { ITTicketUnsentMessage } from "../ITTicketUnsentMessage";
import { isSubmissionUnconfirmed } from "@/lib/client/unconfirmed-submission";
import { useITTicketReopen, type ITTicketResolution } from "../useITTicketReopen";
import {
    fetchLiffITAttachment,
    fetchLiffITTicketConversation,
    postLiffITTicketComment,
} from "./api";

type ConversationState =
    | {
        readonly key: string;
        readonly ticketId: number;
        readonly kind: "loaded";
        readonly page: ITTicketConversationPage;
    }
    | {
        readonly key: string;
        readonly ticketId: number;
        readonly kind: "error";
        readonly message: string;
        readonly requiresTicketRefresh: boolean;
        readonly previousPage: ITTicketConversationPage | null;
    };

/** Everything a retry sends, so that it never reads the form again. */
interface CommentAttempt {
    readonly signature: string;
    readonly key: string;
    readonly body: string;
    readonly files: readonly File[];
    readonly mode: ITTicketCommentMode;
}

function getErrorMessage(error: unknown, fallback: string): string {
    return error instanceof LiffApiError ? error.message : fallback;
}

function formatAttachmentSize(sizeBytes: number): string {
    return `${(sizeBytes / (1024 * 1024)).toLocaleString("th-TH", { maximumFractionDigits: 1 })} MiB`;
}

function PrivateAttachment({
    attachment,
}: {
    readonly attachment: ITTicketAttachmentSummary;
}): ReactElement {
    const [opened, setOpened] = useState(false);
    const [retry, setRetry] = useState(0);
    const [imageState, setImageState] = useState<
        | { readonly key: string; readonly kind: "loaded"; readonly url: string }
        | { readonly key: string; readonly kind: "error"; readonly message: string }
        | null
    >(null);
    const requestKey = `${attachment.id}:${retry}`;
    const currentState = imageState?.key === requestKey ? imageState : null;

    useEffect(() => {
        if (!opened) return;

        const controller = new AbortController();
        let objectUrl: string | null = null;
        void fetchLiffITAttachment(attachment.id, controller.signal)
            .then((blob) => {
                if (controller.signal.aborted) return;
                objectUrl = URL.createObjectURL(blob);
                setImageState({ key: requestKey, kind: "loaded", url: objectUrl });
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return;
                setImageState({
                    key: requestKey,
                    kind: "error",
                    message: getErrorMessage(error, "ไม่สามารถเปิดรูปภาพนี้ได้ กรุณาลองอีกครั้ง"),
                });
            });
        return () => {
            controller.abort();
            if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
        };
    }, [attachment.id, opened, requestKey]);

    const hideImage = (): void => {
        setOpened(false);
        setImageState(null);
    };

    return (
        <figure className="min-w-0 space-y-2">
            <div className="flex min-h-28 items-center justify-center overflow-hidden rounded-lg border border-border-neutral bg-surface-subtle">
                {!opened ? (
                    <div className="space-y-2 px-3 py-4 text-center">
                        <p className="text-xs leading-5 text-content-muted">รูปภาพส่วนตัว จะแสดงเมื่อคุณเลือกเปิดดู</p>
                        <Button type="button" variant="outline" className="min-h-11" onClick={() => setOpened(true)}>
                            ดูรูปภาพ
                        </Button>
                    </div>
                ) : null}
                {opened && currentState === null ? (
                    <p role="status" className="px-3 py-4 text-center text-xs leading-5 text-content-muted">กำลังโหลดรูปภาพ…</p>
                ) : null}
                {opened && currentState?.kind === "loaded" ? (
                    <div className="w-full space-y-2 p-2">
                        <img
                            src={currentState.url}
                            alt={`รูปภาพประกอบ: ${attachment.originalName}`}
                            width={attachment.width}
                            height={attachment.height}
                            className="max-h-64 w-full object-contain"
                        />
                        <Button type="button" variant="outline" className="min-h-11 w-full" onClick={hideImage}>
                            ซ่อนรูปภาพ
                        </Button>
                    </div>
                ) : null}
                {opened && currentState?.kind === "error" ? (
                    <div className="space-y-2 px-3 py-4 text-center">
                        <p role="alert" className="text-xs leading-5 text-rose-800 dark:text-rose-200">{currentState.message}</p>
                        <Button type="button" variant="outline" className="min-h-11" onClick={() => {
                            setImageState(null);
                            setRetry((value) => value + 1);
                        }}>
                            <RefreshCw aria-hidden="true" className="size-4" />
                            ลองอีกครั้ง
                        </Button>
                    </div>
                ) : null}
            </div>
            <figcaption className="space-y-0.5 text-xs leading-5 text-content-muted">
                <span className="block break-words font-medium text-content-body">{attachment.originalName}</span>
                <span className="block">{attachment.width} × {attachment.height} px · {formatAttachmentSize(attachment.sizeBytes)}</span>
            </figcaption>
        </figure>
    );
}

function ConversationItem({ item }: { readonly item: ITTicketConversationItem }): ReactElement {
    const requesterMessage = item.authorSide === "REQUESTER";
    return (
        <li className={`flex py-2 ${requesterMessage ? "justify-end" : "justify-start"}`}>
            <article className={`min-w-0 max-w-[90%] rounded-2xl px-3.5 py-3 ${requesterMessage ? "rounded-br-md bg-sky-100 text-sky-950 dark:bg-sky-950/50 dark:text-sky-50" : "rounded-bl-md border border-border-neutral bg-surface-raised text-content-body"}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <p className="break-words text-xs font-semibold leading-5">
                        {item.authorDisplayName}
                        <span className="ml-2 font-medium opacity-75">{requesterMessage ? "ผู้แจ้ง" : "เจ้าหน้าที่ IT"}</span>
                    </p>
                    <time dateTime={item.createdAt} className="text-xs tabular-nums opacity-75">{formatITTicketDate(item.createdAt)}</time>
                </div>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-7">{item.body}</p>
                {item.attachments.length > 0 ? (
                    <ul aria-label="รูปภาพที่แนบมากับข้อความ" className="mt-3 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
                        {item.attachments.map((attachment) => (
                            <li key={attachment.id} className="min-w-0">
                                <PrivateAttachment attachment={attachment} />
                            </li>
                        ))}
                    </ul>
                ) : null}
            </article>
        </li>
    );
}

export function LiffITConversation({
    ticketId,
    status,
    refreshVersion,
    ticketRefreshing,
    ticketUnavailable = false,
    resolution,
    onTicketRefresh,
    onUnresolvedChange,
}: {
    readonly ticketId: number;
    readonly status: ITTicketStatus;
    readonly refreshVersion: number;
    readonly ticketRefreshing: boolean;
    /** The Ticket can no longer be shown: only the result of the last message stays. */
    readonly ticketUnavailable?: boolean;
    /** Lets the requester reopen a resolved Ticket. */
    readonly resolution?: ITTicketResolution;
    readonly onTicketRefresh: () => void;
    /** Tells whether a message is being sent or its result is unknown. */
    readonly onUnresolvedChange?: (unresolved: boolean) => void;
}): ReactElement {
    const [conversationState, setConversationState] = useState<ConversationState | null>(null);
    const [retry, setRetry] = useState(0);
    const [olderBusy, setOlderBusy] = useState(false);
    const [olderErrorState, setOlderErrorState] = useState<{ readonly key: string; readonly message: string } | null>(null);
    const [draft, setDraft] = useState("");
    const [selectedAttachments, setSelectedAttachments] = useState<SelectedITTicketAttachment[]>([]);
    const [attachmentError, setAttachmentError] = useState<string | null>(null);
    const [postErrorState, setPostErrorState] = useState<{
        /** The refresh that makes the error obsolete; a refusal outlives its own refresh. */
        readonly refreshVersion: number | null;
        readonly message: string;
    } | null>(null);
    /** May have been saved. It locks the form until a retry tells, and outlives every refresh. */
    const [unconfirmedAttempt, setUnconfirmedAttempt] = useState<CommentAttempt | null>(null);
    const [postMessage, setPostMessage] = useState<string | null>(null);
    const [posting, setPosting] = useState(false);
    const [postingDeniedAt, setPostingDeniedAt] = useState<number | null>(null);
    const [refreshAfterConflictAt, setRefreshAfterConflictAt] = useState<number | null>(null);
    const selectedAttachmentsRef = useRef<SelectedITTicketAttachment[]>([]);
    const postInFlightRef = useRef(false);
    const olderInFlightRef = useRef(false);
    const olderControllerRef = useRef<AbortController | null>(null);
    const commentAttemptRef = useRef<CommentAttempt | null>(null);
    const mountedRef = useRef(false);
    const outcomeRef = useRef<HTMLDivElement>(null);
    const submitRef = useRef<HTMLButtonElement>(null);
    const wasPostingRef = useRef(false);

    const requestKey = `${ticketId}:${refreshVersion}:${retry}`;
    const ticketConversationState = conversationState?.ticketId === ticketId ? conversationState : null;
    const conversation = ticketConversationState?.kind === "loaded"
        ? ticketConversationState.page
        : ticketConversationState?.previousPage ?? null;
    const conversationError = ticketConversationState?.key === requestKey && ticketConversationState.kind === "error"
        ? ticketConversationState.message
        : null;
    const requiresTicketRefresh = ticketConversationState?.key === requestKey
        && ticketConversationState.kind === "error"
        && ticketConversationState.requiresTicketRefresh;
    const conversationRequestCurrent = ticketConversationState?.key === requestKey;
    const olderError = olderErrorState?.key === requestKey ? olderErrorState.message : null;
    const postError = postErrorState !== null
        && (postErrorState.refreshVersion === null || postErrorState.refreshVersion === refreshVersion)
        ? postErrorState.message
        : null;
    const loading = conversation === null && conversationError === null && !ticketRefreshing;
    const refreshingConversation = conversation !== null
        && !conversationRequestCurrent
        && !ticketRefreshing;
    const commentable = IT_TICKET_COMMENTABLE_STATUSES.some((candidate) => candidate === status);
    const postingDenied = postingDeniedAt === refreshVersion;
    const ticketCurrent = !ticketRefreshing && !requiresTicketRefresh && !ticketUnavailable;
    const unconfirmed = unconfirmedAttempt !== null;
    const locked = posting || unconfirmed;
    const canReply = commentable && !postingDenied && ticketCurrent;
    const canReopen = resolution !== undefined && status === "RESOLVED" && !postingDenied;
    const { fieldRef: draftRef, buttonRef: reopenButtonRef, ...reopen } = useITTicketReopen(resolution?.resolvedAt ?? null);
    const reopening = canReopen && reopen.formOpen && ticketCurrent;
    const formVisible = canReply || reopening;
    const formFocus = useHiddenFormFocusRecovery(formVisible, outcomeRef);
    const unsentMessage = formVisible || unconfirmed || (canReopen && reopen.formClosed)
        ? ""
        : draft.trim();

    const updateSelectedAttachments = (next: SelectedITTicketAttachment[]): void => {
        selectedAttachmentsRef.current = next;
        setSelectedAttachments(next);
    };

    useEffect(() => {
        const controller = new AbortController();
        void fetchLiffITTicketConversation(ticketId, { signal: controller.signal })
            .then((page) => {
                if (!controller.signal.aborted) {
                    setConversationState({ key: requestKey, ticketId, kind: "loaded", page });
                }
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return;
                const status = error instanceof LiffApiError ? error.status : undefined;
                const accessOrStateChanged = status === 401
                    || status === 403
                    || status === 404
                    || status === 409;
                setConversationState((current) => {
                    const previousPage = current?.ticketId === ticketId
                        ? current.kind === "loaded" ? current.page : current.previousPage
                        : null;
                    return {
                        key: requestKey,
                        ticketId,
                        kind: "error",
                        message: getErrorMessage(error, "ไม่สามารถโหลดบทสนทนาได้ กรุณาลองอีกครั้ง"),
                        requiresTicketRefresh: accessOrStateChanged,
                        previousPage: accessOrStateChanged ? null : previousPage,
                    };
                });
            });
        return () => {
            controller.abort();
            olderControllerRef.current?.abort();
        };
    }, [requestKey, ticketId]);

    useEffect(() => {
        onUnresolvedChange?.(locked);
    }, [locked, onUnresolvedChange]);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            olderControllerRef.current?.abort();
            for (const attachment of selectedAttachmentsRef.current) {
                URL.revokeObjectURL(attachment.previewUrl);
            }
        };
    }, []);

    // The pressed button is disabled while sending and may not exist for the next status.
    useEffect(() => {
        const settled = wasPostingRef.current && !posting;
        wasPostingRef.current = posting;
        if (!settled || !isKeyboardFocusLost()) return;
        if (submitRef.current && !submitRef.current.disabled) submitRef.current.focus();
        else outcomeRef.current?.focus();
    }, [posting]);

    const loadOlder = async (): Promise<void> => {
        const cursor = conversation?.olderCursor;
        if (!cursor || olderInFlightRef.current) return;
        const controller = new AbortController();
        olderControllerRef.current = controller;
        olderInFlightRef.current = true;
        setOlderBusy(true);
        setOlderErrorState(null);
        try {
            const olderPage = await fetchLiffITTicketConversation(ticketId, {
                cursor,
                signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            setConversationState((current) => {
                if (current?.key !== requestKey || current.kind !== "loaded") return current;
                return {
                    key: requestKey,
                    ticketId,
                    kind: "loaded",
                    page: {
                        items: mergeITTicketConversationItems(olderPage.items, current.page.items),
                        olderCursor: olderPage.olderCursor,
                        hasMore: olderPage.hasMore,
                    },
                };
            });
        } catch (error) {
            if (controller.signal.aborted) return;
            setOlderErrorState({
                key: requestKey,
                message: getErrorMessage(error, "ไม่สามารถโหลดประวัติก่อนหน้าได้ กรุณาลองอีกครั้ง"),
            });
        } finally {
            if (olderControllerRef.current === controller) {
                olderControllerRef.current = null;
                olderInFlightRef.current = false;
                if (mountedRef.current) setOlderBusy(false);
            }
        }
    };

    const handleAttachmentSelection = (event: ChangeEvent<HTMLInputElement>): void => {
        const input = event.currentTarget;
        const incoming = Array.from(input.files ?? []);
        input.value = "";
        if (locked || incoming.length === 0) return;

        const validationError = validateITTicketAttachmentSelection(
            selectedAttachmentsRef.current.map((attachment) => attachment.file),
            incoming,
        );
        if (validationError !== null) {
            setAttachmentError(validationError);
            return;
        }

        commentAttemptRef.current = null;
        setAttachmentError(null);
        setPostErrorState(null);
        setPostMessage(null);
        updateSelectedAttachments([
            ...selectedAttachmentsRef.current,
            ...incoming.map((file) => ({ file, previewUrl: URL.createObjectURL(file) })),
        ]);
    };

    const removeAttachment = (index: number): void => {
        if (locked) return;
        const current = selectedAttachmentsRef.current;
        const removed = current[index];
        if (!removed) return;
        URL.revokeObjectURL(removed.previewUrl);
        commentAttemptRef.current = null;
        updateSelectedAttachments(current.filter((_, currentIndex) => currentIndex !== index));
        setAttachmentError(null);
        setPostErrorState(null);
        setPostMessage(null);
    };

    const handleDraftChange = (nextDraft: string): void => {
        if (locked) return;
        if (nextDraft.trim() !== draft.trim()) commentAttemptRef.current = null;
        setDraft(nextDraft);
        setPostErrorState(null);
        setPostMessage(null);
    };

    const prepareAttempt = async (body: string): Promise<CommentAttempt> => {
        const files = selectedAttachmentsRef.current.map((attachment) => attachment.file);
        const mode: ITTicketCommentMode = reopening ? "REOPEN" : "MESSAGE";
        const signature = await createITTicketCommentAttemptSignature(ticketId, false, body, files, mode);
        const existingAttempt = commentAttemptRef.current;
        return existingAttempt?.signature === signature
            ? existingAttempt
            : { signature, key: createIdempotencyKey(), body, files, mode };
    };

    /** Sends the form, or repeats the unconfirmed attempt exactly as it was sent before. */
    const sendMessage = async (): Promise<void> => {
        const body = draft.trim();
        if (postInFlightRef.current || (!unconfirmed && (!body || !formVisible))) return;

        postInFlightRef.current = true;
        setPosting(true);
        setPostErrorState(null);
        setPostMessage(null);
        try {
            let attempt = unconfirmedAttempt;
            if (attempt === null) {
                try {
                    attempt = await prepareAttempt(body);
                } catch {
                    // Nothing was sent yet.
                    if (mountedRef.current) {
                        setPostErrorState({ refreshVersion, message: "อ่านรูปภาพที่เลือกไม่ได้ กรุณาเลือกรูปภาพอีกครั้ง" });
                    }
                    return;
                }
                if (!mountedRef.current) return;
                commentAttemptRef.current = attempt;
            }
            await postAttempt(attempt);
        } finally {
            postInFlightRef.current = false;
            if (mountedRef.current) setPosting(false);
        }
    };

    const postAttempt = async (attempt: CommentAttempt): Promise<void> => {
        const reopens = attempt.mode === "REOPEN";
        try {
            const result = await postLiffITTicketComment(ticketId, attempt.body, attempt.files, attempt.key, reopens);
            if (!mountedRef.current) return;
            if (conversation !== null
                && conversationRequestCurrent
                && ticketConversationState?.kind === "loaded") {
                setConversationState((current) => {
                    if (current?.key !== requestKey || current.kind !== "loaded") return current;
                    return {
                        key: requestKey,
                        ticketId,
                        kind: "loaded",
                        page: {
                            ...current.page,
                            items: mergeITTicketConversationItems(current.page.items, [result.comment]),
                        },
                    };
                });
            } else {
                setRetry((value) => value + 1);
            }

            setDraft("");
            setUnconfirmedAttempt(null);
            setPostingDeniedAt(null);
            setRefreshAfterConflictAt(null);
            for (const attachment of selectedAttachmentsRef.current) {
                URL.revokeObjectURL(attachment.previewUrl);
            }
            updateSelectedAttachments([]);
            setAttachmentError(null);
            commentAttemptRef.current = null;
            const resumed = reopens || status === "WAITING_REQUESTER";
            if (reopens) reopen.finish(result.replayed);
            setPostMessage(result.replayed
                ? "ข้อความนี้ส่งเรียบร้อยแล้ว"
                : resumed ? IT_TICKET_REPLY_RESUMED_MESSAGE : "ส่งข้อความเรียบร้อยแล้ว");
            if (resumed || ticketUnavailable) onTicketRefresh();
        } catch (error) {
            if (!mountedRef.current) return;
            const status = error instanceof LiffApiError ? error.status : undefined;
            const refused = status === 409
                && error instanceof LiffApiError
                && isITTicketMessageRefusal(error.details);
            setUnconfirmedAttempt(isSubmissionUnconfirmed({ status, refused, retry: unconfirmed }) ? attempt : null);
            if (refused) {
                // Nothing was saved; the text stays for the status the Ticket has now.
                setPostErrorState({ refreshVersion: null, message: IT_TICKET_MESSAGE_REFUSED_MESSAGE });
                onTicketRefresh();
                return;
            }
            if (status === 403 || status === 404 || status === 409) {
                setPostingDeniedAt(refreshVersion);
                setRefreshAfterConflictAt(status === 409 ? refreshVersion : null);
            }
            setPostErrorState({
                refreshVersion,
                message: getErrorMessage(error, "ไม่สามารถส่งข้อความได้ กรุณาลองอีกครั้ง"),
            });
        }
    };

    return (
        <div className="space-y-4">
            {loading ? (
                <div role="status" aria-label="กำลังโหลดการสนทนา" className="space-y-3 rounded-xl border border-border-neutral bg-surface-raised p-4">
                    <span className="sr-only">กำลังโหลดบทสนทนา</span>
                    <div className="h-16 animate-pulse motion-reduce:animate-none rounded-xl bg-surface-subtle" />
                    <div className="ml-auto h-16 w-4/5 animate-pulse motion-reduce:animate-none rounded-xl bg-surface-subtle" />
                </div>
            ) : null}
            {refreshingConversation && !ticketUnavailable ? (
                <p role="status" className="text-sm text-content-secondary">กำลังอัปเดตบทสนทนา…</p>
            ) : null}
            {conversationError && !ticketUnavailable ? (
                <div role="alert" className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
                    <p className="flex items-start gap-2"><CircleAlert aria-hidden="true" className="mt-1 size-4 shrink-0" />{conversationError}</p>
                    <Button
                        type="button"
                        variant="outline"
                        className="min-h-11 w-full"
                        onClick={() => {
                            if (requiresTicketRefresh) onTicketRefresh();
                            else setRetry((value) => value + 1);
                        }}
                    >
                        <RefreshCw aria-hidden="true" className="size-4" />
                        {requiresTicketRefresh ? "โหลดสถานะคำขอล่าสุด" : "โหลดบทสนทนาอีกครั้ง"}
                    </Button>
                </div>
            ) : null}
            {conversation && !ticketUnavailable ? (
                <>
                    {conversation.hasMore ? (
                        <div className="space-y-2">
                            {olderError ? <p role="alert" className="text-sm leading-6 text-rose-800 dark:text-rose-200">{olderError}</p> : null}
                            <Button type="button" variant="outline" className="min-h-11 w-full" disabled={olderBusy} onClick={() => void loadOlder()}>
                                <RefreshCw aria-hidden="true" className={`size-4 motion-reduce:animate-none ${olderBusy ? "animate-spin" : ""}`} />
                                {olderBusy ? "กำลังโหลดข้อความเก่า…" : olderError ? "ลองโหลดข้อความเก่าอีกครั้ง" : "ดูข้อความก่อนหน้า"}
                            </Button>
                        </div>
                    ) : null}
                    {conversation.items.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-border-neutral bg-surface-raised px-4 py-6 text-center text-sm leading-6 text-content-secondary">
                            ยังไม่มีข้อความในบทสนทนา
                        </p>
                    ) : (
                        <ol aria-label="ข้อความในการสนทนา" className="space-y-1">
                            {conversation.items.map((item) => (
                                <ConversationItem key={item.id} item={item} />
                            ))}
                        </ol>
                    )}
                </>
            ) : null}

            {!commentable && !canReopen && !ticketUnavailable ? (
                <p className="rounded-xl border border-border-neutral bg-surface-subtle p-4 text-sm leading-6 text-content-secondary">
                    คำขอนี้อยู่ในสถานะ {IT_TICKET_STATUS_LABELS[status]} จึงอ่านบทสนทนาได้ แต่ไม่สามารถส่งข้อความตอบกลับได้
                    {status === "CLOSED" ? ` ${IT_TICKET_CLOSED_REQUESTER_HINT}` : null}
                </p>
            ) : null}
            {canReopen && !reopen.sent && !ticketUnavailable && (!unconfirmed || reopening) ? (
                <div className="space-y-3 rounded-xl border border-border-neutral bg-surface-subtle p-4">
                    <p className="text-sm leading-6 text-content-secondary">
                        {describeITTicketReopenPeriod(resolution.resolvedAt, resolution.loadedAtMs)}
                    </p>
                    {reopening || !ticketCurrent ? null : (
                        <Button ref={reopenButtonRef} type="button" variant="outline" onClick={reopen.openForm} className="min-h-12 w-full text-base">
                            ยังไม่หาย
                        </Button>
                    )}
                </div>
            ) : null}
            {canReply && status === "WAITING_REQUESTER" ? (
                <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
                    {IT_TICKET_REPLY_RESUMES_HINT}
                </p>
            ) : null}
            {formVisible ? (
                <form {...formFocus} onSubmit={(event: FormEvent<HTMLFormElement>) => {
                    event.preventDefault();
                    if (!unconfirmed) void sendMessage();
                }} className="space-y-3 rounded-xl border border-border-neutral bg-surface-raised p-4">
                    <label htmlFor={`liff-it-comment-${ticketId}`} className="block text-sm font-semibold text-content-heading">{reopening ? "อาการที่ยังพบ" : "ตอบกลับ"}</label>
                    <Textarea
                        ref={draftRef}
                        id={`liff-it-comment-${ticketId}`}
                        value={draft}
                        onChange={(event) => handleDraftChange(event.currentTarget.value)}
                        maxLength={IT_TICKET_COMMENT_MAX_LENGTH}
                        rows={4}
                        disabled={locked}
                        placeholder="พิมพ์ข้อความที่ต้องการส่งถึงเจ้าหน้าที่ IT"
                        aria-describedby={`liff-it-comment-count-${ticketId}`}
                        className="min-h-28 resize-y text-base leading-7"
                    />
                    <p id={`liff-it-comment-count-${ticketId}`} className="text-right text-xs tabular-nums text-content-muted">{draft.length}/{IT_TICKET_COMMENT_MAX_LENGTH}</p>

                    <div className="space-y-2">
                        <label htmlFor={`liff-it-attachments-${ticketId}`} className="block text-sm font-semibold text-content-heading">รูปภาพประกอบ (ไม่บังคับ)</label>
                        <input
                            id={`liff-it-attachments-${ticketId}`}
                            type="file"
                            multiple
                            accept={`${IT_TICKET_ATTACHMENT_ACCEPTED_TYPES.join(",")},.jpg,.jpeg,.png,.webp`}
                            disabled={locked || selectedAttachments.length >= IT_TICKET_ATTACHMENT_MAX_FILES}
                            onChange={handleAttachmentSelection}
                            aria-describedby={`liff-it-attachments-help-${ticketId}`}
                            aria-invalid={attachmentError ? true : undefined}
                            className="block min-h-12 w-full cursor-pointer rounded-md border border-border-neutral bg-surface-raised text-sm text-content-body file:mr-3 file:min-h-11 file:cursor-pointer file:border-0 file:bg-surface-subtle file:px-3 file:font-medium file:text-content-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                        />
                        <p id={`liff-it-attachments-help-${ticketId}`} className="text-xs leading-5 text-content-muted">
                            JPG, PNG หรือ WEBP · สูงสุด {IT_TICKET_ATTACHMENT_MAX_FILES} รูป · ไม่เกิน {formatAttachmentSize(IT_TICKET_ATTACHMENT_MAX_BYTES)} ต่อรูป และ {formatAttachmentSize(IT_TICKET_ATTACHMENT_MAX_TOTAL_BYTES)} รวม
                        </p>
                    </div>

                    {attachmentError ? <p role="alert" className="text-sm leading-6 text-rose-800 dark:text-rose-200">{attachmentError}</p> : null}
                    {selectedAttachments.length > 0 ? (
                        <ul aria-label="รูปภาพที่เลือก" className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
                            {selectedAttachments.map((attachment, index) => (
                                <li key={`${attachment.file.name}:${attachment.previewUrl}`} className="min-w-0 space-y-2">
                                    <div className="relative overflow-hidden rounded-lg border border-border-neutral bg-surface-subtle">
                                        <img src={attachment.previewUrl} alt={`ตัวอย่างรูปภาพ ${attachment.file.name}`} className="max-h-48 w-full object-contain" />
                                        <button
                                            type="button"
                                            aria-label={`นำรูปภาพ ${attachment.file.name} ออก`}
                                            disabled={locked}
                                            onClick={() => removeAttachment(index)}
                                            className="absolute right-2 top-2 inline-flex size-11 items-center justify-center rounded-full bg-surface-raised text-content-heading shadow-sm hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                                        >
                                            <X aria-hidden="true" className="size-4" />
                                        </button>
                                    </div>
                                    <p className="break-words text-xs leading-5 text-content-secondary">{attachment.file.name} · {formatAttachmentSize(attachment.file.size)}</p>
                                </li>
                            ))}
                        </ul>
                    ) : null}

                    {postError && !unconfirmed ? (
                        <div role="alert" className="space-y-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm leading-6 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
                            <p className="flex items-start gap-2"><CircleAlert aria-hidden="true" className="mt-1 size-4 shrink-0" />{postError}</p>
                            {refreshAfterConflictAt === refreshVersion ? (
                                <Button type="button" variant="outline" className="min-h-11 w-full" onClick={onTicketRefresh} disabled={ticketRefreshing} aria-busy={ticketRefreshing}>
                                    <RefreshCw aria-hidden="true" className="size-4" />
                                    {ticketRefreshing ? "กำลังโหลดสถานะคำขอ…" : "โหลดสถานะคำขอล่าสุด"}
                                </Button>
                            ) : null}
                        </div>
                    ) : null}
                    {unconfirmed ? null : (
                        <Button ref={submitRef} type="submit" disabled={posting || !draft.trim()} className="min-h-12 w-full text-base">
                            {posting ? <RefreshCw aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : <Send aria-hidden="true" className="size-4" />}
                            {posting ? "กำลังส่งข้อความ…" : reopening ? "ส่งและเปิดงานอีกครั้ง" : "ส่งข้อความ"}
                        </Button>
                    )}
                    {reopening && !unconfirmed ? (
                        <Button type="button" variant="outline" disabled={posting} onClick={reopen.closeForm} className="min-h-12 w-full text-base">
                            ไม่ส่งแล้ว
                        </Button>
                    ) : null}
                </form>
            ) : null}
            {/* Outside the form, which is hidden while the Ticket refreshes and after a failed refresh. */}
            {unconfirmed || (postError && !formVisible) || postMessage || unsentMessage.length > 0 ? (
                <div ref={outcomeRef} tabIndex={-1} className="space-y-4 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                    {postError && (unconfirmed || !formVisible) ? (
                        <div role="alert" className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
                            <p className="flex items-start gap-2"><CircleAlert aria-hidden="true" className="mt-1 size-4 shrink-0" />{postError}</p>
                            {refreshAfterConflictAt === refreshVersion ? (
                                <Button type="button" variant="outline" className="min-h-11 w-full" onClick={onTicketRefresh} disabled={ticketRefreshing} aria-busy={ticketRefreshing}>
                                    <RefreshCw aria-hidden="true" className="size-4" />
                                    {ticketRefreshing ? "กำลังโหลดสถานะคำขอ…" : "โหลดสถานะคำขอล่าสุด"}
                                </Button>
            ) : null}
                    </div>
                ) : null}
                {unconfirmed ? (
                    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
                        <p role="status">ยังไม่รู้ว่าข้อความนี้ส่งสำเร็จหรือไม่ กรุณากด &quot;ส่งข้อความเดิมอีกครั้ง&quot; เพื่อยืนยันผล ระบบจะไม่สร้างข้อความซ้ำ</p>
                        <Button ref={submitRef} type="button" disabled={posting} aria-busy={posting} onClick={() => void sendMessage()} className="min-h-12 w-full text-base">
                            {posting ? <RefreshCw aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : <Send aria-hidden="true" className="size-4" />}
                            {posting ? "กำลังส่งข้อความ…" : "ส่งข้อความเดิมอีกครั้ง"}
                        </Button>
                    </div>
                ) : null}
                {postMessage ? <p role="status" className="text-sm font-medium leading-6 text-emerald-800 dark:text-emerald-200">{postMessage}</p> : null}
                {unsentMessage.length > 0 ? <ITTicketUnsentMessage body={unsentMessage} /> : null}
            </div>
            ) : null}
        </div>
    );
}
