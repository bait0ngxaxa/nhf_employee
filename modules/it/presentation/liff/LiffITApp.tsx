"use client";

/* eslint-disable @next/next/no-img-element -- Selected attachments use local object URLs for previews. */

import { WorkspaceHeading } from "@/components/ui/workspace-heading";
import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type FormEvent,
    type ReactElement,
    type ChangeEvent,
} from "react";
import Link from "next/link";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
    ArrowLeft,
    ArrowRight,
    CircleAlert,
    MessageSquareText,
    Plus,
    RefreshCw,
    TicketCheck,
    X,
} from "lucide-react";
import type { ITTicketType } from "@prisma/client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { usePaginationScrollAnchor } from "@/hooks/usePaginationScrollAnchor";
import { LIFF_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { cn } from "@/lib/ui/utils";
import { APP_ROUTES } from "@/lib/ssot/routes";
import { LiffApiError } from "@/modules/line/client";
import {
    IT_TICKET_DESCRIPTION_MAX_LENGTH,
    IT_TICKET_ATTACHMENT_ACCEPTED_TYPES,
    IT_TICKET_ATTACHMENT_MAX_BYTES,
    IT_TICKET_ATTACHMENT_MAX_FILES,
    IT_TICKET_ATTACHMENT_MAX_TOTAL_BYTES,
    IT_TICKET_TITLE_MAX_LENGTH,
    IT_TICKET_TYPE_LABELS,
    IT_TICKET_TYPE_OPTIONS,
    type ITRequesterTicket,
    type ITRequesterTicketDetail,
    type ITRequesterTicketList,
} from "../../contracts";
import {
    fetchLiffITTicket,
    fetchLiffITAttachment,
    fetchLiffITTicketActivity,
    fetchLiffITTickets,
    createLiffITTicket,
} from "./api";
import { LiffITConversation } from "./LiffITConversation";
import { ITTicketActivity } from "../ITTicketActivity";
import { ITTicketInitialAttachments } from "../dashboard/ITTicketInitialAttachments";
import { isKeyboardFocusLost } from "../dashboard/focus-recovery";
import {
    prepareITTicketCreationAttempt,
    validateITTicketAttachmentSelection,
    type ITTicketCreationAttempt,
    type SelectedITTicketAttachment,
} from "../dashboard/ticket-attachment-client";
import { formatITTicketDate } from "../dashboard/ticket-presentation";
import { ITTicketStatusBadge } from "../ITTicketBadges";
import {
    IT_TICKET_CREATION_RETRY_LABEL,
    ITUnconfirmedTicketExitDialog,
    ITUnconfirmedTicketNotice,
} from "../ITUnconfirmedTicket";
import { isSubmissionUnconfirmed } from "@/lib/client/unconfirmed-submission";
import { IT_PAGE_BUTTON_CLASS, useITPagedList } from "../useITPagedList";

type TicketState =
    | {
        readonly kind: "loaded";
        readonly ticket: ITRequesterTicketDetail;
        readonly loadedAtMs: number;
        readonly refreshError?: string;
    }
    | {
        readonly kind: "error";
        readonly message: string;
        /** Keeps a message with an unknown result on the screen; the Ticket itself is not shown. */
        readonly unresolvedTicket: ITRequesterTicketDetail | null;
    };

function getErrorMessage(error: unknown, fallback: string): string {
    return error instanceof LiffApiError ? error.message : fallback;
}

function getListErrorMessage(error: unknown): string {
    return getErrorMessage(error, "ไม่สามารถโหลดรายการคำขอได้ กรุณาลองอีกครั้ง");
}

function TicketListLoading(): ReactElement {
    return (
        <div role="status" aria-label="กำลังโหลดรายการคำขอ" className="space-y-3">
            <span className="sr-only">กำลังโหลดรายการคำขอของคุณ</span>
            {[0, 1, 2].map((row) => (
                <div key={row} className="animate-pulse motion-reduce:animate-none space-y-3 rounded-xl border border-border-neutral bg-surface-raised p-4">
                    <div className="h-5 w-2/3 rounded bg-surface-subtle" />
                    <div className="h-4 w-1/3 rounded bg-surface-subtle" />
                    <div className="h-4 w-1/2 rounded bg-surface-subtle" />
                </div>
            ))}
        </div>
    );
}

function LiffITTicketList(): ReactElement {
    const {
        page, list, pagination, loading, refreshing, error: listError, loadPage, refresh, updateList,
    } = useITPagedList<ITRequesterTicketList>({
        fetchPage: fetchLiffITTickets,
        getErrorMessage: getListErrorMessage,
    });
    const listHeadingRef = useRef<HTMLHeadingElement>(null);
    const [creating, setCreating] = useState(false);
    const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
    const [ticketType, setTicketType] = useState<ITTicketType>("INCIDENT");
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [selectedAttachments, setSelectedAttachments] = useState<SelectedITTicketAttachment[]>([]);
    const [createError, setCreateError] = useState<string | null>(null);
    const [createdTicket, setCreatedTicket] = useState<ITRequesterTicket | null>(null);
    const [submitting, setSubmitting] = useState(false);
    /** May have been saved. It locks the form until a retry tells or the person leaves. */
    const [unconfirmedAttempt, setUnconfirmedAttempt] = useState<ITTicketCreationAttempt | null>(null);
    const unconfirmed = unconfirmedAttempt !== null;
    const locked = submitting || unconfirmed;
    const createAttemptRef = useRef<ITTicketCreationAttempt | null>(null);
    const submitRef = useRef<HTMLButtonElement>(null);
    const wasSubmittingRef = useRef(false);
    const createInFlightRef = useRef(false);
    const selectedAttachmentsRef = useRef<SelectedITTicketAttachment[]>([]);
    const pendingAttachmentRevocationsRef = useRef(new Set<string>());
    const mountedRef = useRef(false);

    const updateSelectedAttachments = (next: SelectedITTicketAttachment[]): void => {
        selectedAttachmentsRef.current = next;
        setSelectedAttachments(next);
    };

    useEffect(() => {
        const activePreviewUrls = new Set(selectedAttachments.map((attachment) => attachment.previewUrl));
        for (const previewUrl of pendingAttachmentRevocationsRef.current) {
            if (activePreviewUrls.has(previewUrl)) continue;
            URL.revokeObjectURL(previewUrl);
            pendingAttachmentRevocationsRef.current.delete(previewUrl);
        }
    }, [selectedAttachments]);

    useEffect(() => {
        mountedRef.current = true;
        const pendingAttachmentRevocations = pendingAttachmentRevocationsRef.current;
        return () => {
            mountedRef.current = false;
            const previewUrls = new Set([
                ...selectedAttachmentsRef.current.map((attachment) => attachment.previewUrl),
                ...pendingAttachmentRevocations,
            ]);
            for (const previewUrl of previewUrls) URL.revokeObjectURL(previewUrl);
            pendingAttachmentRevocations.clear();
        };
    }, []);

    // The fields and the button are disabled while sending, so they drop the focus.
    useEffect(() => {
        const settled = wasSubmittingRef.current && !submitting;
        wasSubmittingRef.current = submitting;
        if (settled && isKeyboardFocusLost()) submitRef.current?.focus();
    }, [submitting]);

    const isCreateFormDirty = ticketType !== "INCIDENT"
        || title.trim().length > 0
        || description.trim().length > 0
        || selectedAttachments.length > 0;

    const resetCreateDraft = (): void => {
        createAttemptRef.current = null;
        setUnconfirmedAttempt(null);
        setTicketType("INCIDENT");
        setTitle("");
        setDescription("");
        setCreateError(null);
        for (const attachment of selectedAttachmentsRef.current) {
            pendingAttachmentRevocationsRef.current.add(attachment.previewUrl);
        }
        updateSelectedAttachments([]);
    };

    const closeCreateForm = (): void => {
        if (createInFlightRef.current) return;
        resetCreateDraft();
        setDiscardConfirmOpen(false);
        setCreating(false);
    };

    const leaveUnconfirmedForm = (): void => {
        closeCreateForm();
        loadPage(1);
    };

    const requestCreateFormExit = (): void => {
        if (createInFlightRef.current) return;
        if (unconfirmed || isCreateFormDirty) {
            setDiscardConfirmOpen(true);
            return;
        }
        closeCreateForm();
    };

    const { anchorRef, goToPage } = usePaginationScrollAnchor<HTMLElement>({
        currentPage: page,
        totalPages: pagination?.totalPages ?? 1,
        onPageChange: loadPage,
    });
    const retryList = (): void => {
        // The retry buttons disappear while the page loads again.
        listHeadingRef.current?.focus();
        refresh();
    };

    const currentPayload = (): { readonly type: ITTicketType; readonly title: string; readonly description: string } => ({
        type: ticketType,
        title: title.trim(),
        description: description.trim(),
    });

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
            setCreateError(validationError);
            return;
        }
        createAttemptRef.current = null;
        setCreateError(null);
        updateSelectedAttachments([
            ...selectedAttachmentsRef.current,
            ...incoming.map((file) => ({ file, previewUrl: URL.createObjectURL(file) })),
        ]);
    };

    const removeAttachment = (previewUrl: string): void => {
        if (locked) return;
        const current = selectedAttachmentsRef.current;
        const removed = current.find((attachment) => attachment.previewUrl === previewUrl);
        if (removed) pendingAttachmentRevocationsRef.current.add(removed.previewUrl);
        createAttemptRef.current = null;
        updateSelectedAttachments(current.filter((attachment) => attachment.previewUrl !== previewUrl));
    };

    const handleCreate = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
        event.preventDefault();
        if (createInFlightRef.current) return;

        const payload = currentPayload();
        if (!unconfirmed && (!payload.title || !payload.description)) {
            setCreateError("กรุณากรอกหัวข้อและรายละเอียดให้ครบถ้วน");
            return;
        }

        createInFlightRef.current = true;
        setSubmitting(true);
        setCreateError(null);
        try {
            let attempt = unconfirmedAttempt;
            if (attempt === null) {
                const files = selectedAttachmentsRef.current.map((attachment) => attachment.file);
                try {
                    attempt = await prepareITTicketCreationAttempt(payload, files, createAttemptRef.current);
                } catch {
                    if (mountedRef.current) setCreateError("อ่านรูปภาพที่เลือกไม่ได้ กรุณาเลือกรูปภาพอีกครั้ง");
                    return;
                }
                if (!mountedRef.current) return;
                createAttemptRef.current = attempt;
            }
            await sendAttempt(attempt);
        } finally {
            createInFlightRef.current = false;
            if (mountedRef.current) setSubmitting(false);
        }
    };

    const sendAttempt = async (attempt: ITTicketCreationAttempt): Promise<void> => {
        try {
            const created = await createLiffITTicket(attempt.input, attempt.files, attempt.key);
            if (!mountedRef.current) return;
            resetCreateDraft();
            setCreating(false);
            setCreatedTicket(created);

            if (page === 1 && list !== null && !refreshing) {
                updateList((current) => {
                    const alreadyPresent = current.tickets.some((ticket) => ticket.id === created.id);
                    const total = current.pagination.total + (alreadyPresent ? 0 : 1);
                    return {
                        tickets: [
                            created,
                            ...current.tickets.filter((ticket) => ticket.id !== created.id),
                        ].slice(0, current.pagination.limit),
                        pagination: {
                            ...current.pagination,
                            total,
                            totalPages: Math.ceil(total / current.pagination.limit),
                        },
                    };
                });
            } else {
                loadPage(1);
            }
        } catch (error) {
            if (!mountedRef.current) return;
            const status = error instanceof LiffApiError ? error.status : undefined;
            setUnconfirmedAttempt(isSubmissionUnconfirmed({ status, retry: unconfirmed }) ? attempt : null);
            setCreateError(getErrorMessage(error, "ไม่สามารถส่งคำขอได้ กรุณาลองอีกครั้ง"));
        }
    };

    const listHeading = (
        <header>
            <WorkspaceHeading asset="it-ticket" size="liff" className="space-y-2">
                <h1 className="text-2xl font-bold leading-tight tracking-tight text-content-heading">คำขอ IT ของฉัน</h1>
                <p className="text-sm leading-6 text-content-secondary">
                    แจ้งปัญหาหรือขอความช่วยเหลือ แล้วติดตามความคืบหน้าได้ที่นี่
                </p>
            </WorkspaceHeading>
        </header>
    );

    if (creating) {
        return (
            <main className="space-y-5 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-5">
                <button
                    type="button"
                    onClick={requestCreateFormExit}
                    disabled={submitting}
                    className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-content-secondary underline-offset-4 hover:text-content-heading hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <ArrowLeft aria-hidden="true" className="size-4" />
                    กลับรายการคำขอ
                </button>
                <section className="space-y-5">
                    <div className="space-y-2">
                        <h1 className="text-2xl font-bold leading-tight tracking-tight text-content-heading">แจ้งปัญหา / ขอความช่วยเหลือ</h1>
                        <p className="text-sm leading-6 text-content-secondary">
                            แจ้งรายละเอียดที่ช่วยให้เจ้าหน้าที่ IT เข้าใจเรื่องที่ต้องการให้ช่วยได้ชัดเจน
                        </p>
                    </div>
                    <form className="space-y-5" onSubmit={(event) => void handleCreate(event)}>
                        <div className="space-y-2">
                            <label htmlFor="liff-it-ticket-type" className="block text-sm font-semibold text-content-heading">ประเภทคำขอ</label>
                            <select
                                id="liff-it-ticket-type"
                                value={ticketType}
                                onChange={(event) => {
                                    const nextType = event.currentTarget.value as ITTicketType;
                                    createAttemptRef.current = null;
                                    setTicketType(nextType);
                                    setCreateError(null);
                                }}
                                disabled={locked}
                                className="min-h-12 w-full rounded-md border border-input bg-background px-3 py-2 text-base text-content-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60"
                            >
                                {IT_TICKET_TYPE_OPTIONS.map((option) => (
                                    <option key={option.value} value={option.value}>{option.label}</option>
                                ))}
                            </select>
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="liff-it-ticket-title" className="block text-sm font-semibold text-content-heading">หัวข้อ</label>
                            <Input
                                id="liff-it-ticket-title"
                                value={title}
                                onChange={(event) => {
                                    const nextTitle = event.currentTarget.value;
                                    createAttemptRef.current = null;
                                    setTitle(nextTitle);
                                    setCreateError(null);
                                }}
                                maxLength={IT_TICKET_TITLE_MAX_LENGTH}
                                required
                                disabled={locked}
                                autoComplete="off"
                                aria-describedby="liff-it-ticket-title-count"
                                placeholder="เช่น เข้าใช้งานระบบไม่ได้"
                                className="min-h-12 text-base"
                            />
                            <p id="liff-it-ticket-title-count" className="text-right text-xs tabular-nums text-content-muted">{title.length}/{IT_TICKET_TITLE_MAX_LENGTH}</p>
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="liff-it-ticket-description" className="block text-sm font-semibold text-content-heading">รายละเอียด</label>
                            <Textarea
                                id="liff-it-ticket-description"
                                value={description}
                                onChange={(event) => {
                                    const nextDescription = event.currentTarget.value;
                                    createAttemptRef.current = null;
                                    setDescription(nextDescription);
                                    setCreateError(null);
                                }}
                                maxLength={IT_TICKET_DESCRIPTION_MAX_LENGTH}
                                rows={6}
                                required
                                disabled={locked}
                                aria-describedby="liff-it-ticket-description-count"
                                placeholder="อธิบายสิ่งที่พบหรือบริการที่ต้องการ"
                                className="min-h-36 resize-y text-base leading-7"
                            />
                            <p id="liff-it-ticket-description-count" className="text-right text-xs tabular-nums text-content-muted">{description.length}/{IT_TICKET_DESCRIPTION_MAX_LENGTH}</p>
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="liff-it-ticket-attachments" className="block text-sm font-semibold text-content-heading">
                                รูปภาพประกอบ <span className="font-normal text-content-muted">(ไม่บังคับ)</span>
                            </label>
                            <p id="liff-it-ticket-attachment-limits" className="text-xs leading-5 text-content-secondary">
                                JPG, PNG หรือ WEBP · ไม่เกิน {IT_TICKET_ATTACHMENT_MAX_FILES} รูป · รูปละ {(IT_TICKET_ATTACHMENT_MAX_BYTES / (1024 * 1024)).toLocaleString("th-TH")} MiB รวมไม่เกิน {(IT_TICKET_ATTACHMENT_MAX_TOTAL_BYTES / (1024 * 1024)).toLocaleString("th-TH")} MiB
                            </p>
                            <Input
                                id="liff-it-ticket-attachments"
                                type="file"
                                accept={IT_TICKET_ATTACHMENT_ACCEPTED_TYPES.join(",")}
                                multiple
                                disabled={locked || selectedAttachments.length >= IT_TICKET_ATTACHMENT_MAX_FILES}
                                onChange={handleAttachmentSelection}
                                aria-describedby="liff-it-ticket-attachment-limits"
                                className="min-h-12 text-base file:mr-3 file:min-h-9 file:rounded-md file:border-0 file:bg-surface-subtle file:px-3 file:text-sm file:font-medium"
                            />
                            {selectedAttachments.length > 0 ? (
                                <ul aria-label="รูปภาพที่เลือก" className="grid grid-cols-2 gap-3">
                                    {selectedAttachments.map((attachment) => (
                                        <li key={attachment.previewUrl} className="min-w-0 space-y-2 rounded-lg border border-border-neutral p-2">
                                            <img src={attachment.previewUrl} alt={`ตัวอย่างรูป ${attachment.file.name}`} loading="lazy" className="aspect-[4/3] max-h-40 w-full rounded-md bg-surface-subtle object-contain" />
                                            <p className="break-words text-xs leading-5 text-content-secondary">{attachment.file.name}</p>
                                            <Button type="button" variant="outline" className="min-h-11 w-full" disabled={locked} onClick={() => removeAttachment(attachment.previewUrl)}>
                                                <X aria-hidden="true" className="size-4" />
                                                นำรูปออก
                                            </Button>
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                        </div>
                        {unconfirmed ? <ITUnconfirmedTicketNotice error={createError} /> : null}
                        {createError && !unconfirmed ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">{createError}</p> : null}
                        <div className="flex flex-col gap-3 pt-1">
                            <Button ref={submitRef} type="submit" disabled={submitting} aria-busy={submitting} className="min-h-12 w-full text-base">
                                {submitting ? <RefreshCw aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : <Plus aria-hidden="true" className="size-4" />}
                                {submitting ? "กำลังส่งคำขอ…" : unconfirmed ? IT_TICKET_CREATION_RETRY_LABEL : "ส่งคำขอ"}
                            </Button>
                        </div>
                    </form>
                </section>
                <ITUnconfirmedTicketExitDialog
                    open={discardConfirmOpen && unconfirmed}
                    fallbackFocusRef={listHeadingRef}
                    onOpenChange={setDiscardConfirmOpen}
                    onLeave={leaveUnconfirmedForm}
                />
                <AlertDialog
                    open={discardConfirmOpen && !unconfirmed}
                    onOpenChange={(open) => {
                        if (!createInFlightRef.current) setDiscardConfirmOpen(open);
                    }}
                >
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>มีข้อมูลที่ยังไม่ได้ส่ง</AlertDialogTitle>
                            <AlertDialogDescription>
                                หากกลับไปยังรายการคำขอ ข้อมูลที่กรอกและรูปภาพที่เลือกจะหายไป ต้องการทิ้งข้อมูลหรือไม่
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>กลับไปแก้ไข</AlertDialogCancel>
                            <AlertDialogAction variant="destructive" onClick={closeCreateForm}>
                                ทิ้งข้อมูลและกลับรายการ
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </main>
        );
    }

    return (
        <main className="space-y-5 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-5">
            {listHeading}
            <Button type="button" className="min-h-12 w-full text-base" onClick={() => {
                setCreatedTicket(null);
                setCreateError(null);
                setCreating(true);
            }}>
                <Plus aria-hidden="true" className="size-5" />
                แจ้งปัญหา / ขอความช่วยเหลือ
            </Button>

            {createdTicket ? (
                <div role="status" className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm leading-6 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">
                    <TicketCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                    <div className="min-w-0">
                        <p className="font-semibold">ส่งคำขอ #{createdTicket.id} เรียบร้อยแล้ว</p>
                        <Link href={APP_ROUTES.line.itTicket(createdTicket.id)} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            เปิดรายละเอียดและการสนทนา
                        </Link>
                    </div>
                </div>
            ) : null}

            <section
                ref={anchorRef}
                aria-labelledby="liff-it-ticket-list-heading"
                className={cn(LIFF_SCROLL_ANCHOR_CLASS, "space-y-3")}
            >
                <div className="flex items-end justify-between gap-3">
                    <div className="space-y-1">
                        <h2 ref={listHeadingRef} id="liff-it-ticket-list-heading" tabIndex={-1} className="rounded-sm text-lg font-semibold text-content-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">รายการคำขอ</h2>
                        {pagination ? <p className="text-sm text-content-secondary">ทั้งหมด {pagination.total} รายการ</p> : null}
                    </div>
                    {listError ? (
                        <Button type="button" size="sm" variant="outline" onClick={retryList}>
                            <RefreshCw aria-hidden="true" className="size-4" />
                            ลองอีกครั้ง
                        </Button>
                    ) : null}
                </div>

                {loading ? <TicketListLoading /> : null}
                {listError ? (
                    <div role="alert" className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
                        <div className="flex items-start gap-2">
                            <CircleAlert aria-hidden="true" className="mt-1 size-4 shrink-0" />
                            <p>{listError}</p>
                        </div>
                        <Button type="button" variant="outline" className="min-h-11 w-full" onClick={retryList}>
                            <RefreshCw aria-hidden="true" className="size-4" />
                            โหลดรายการอีกครั้ง
                        </Button>
                    </div>
                ) : null}
                {list?.tickets.length === 0 ? (
                    <div aria-busy={refreshing} className={cn("space-y-3 rounded-xl border border-dashed border-border-neutral bg-surface-raised px-5 py-8 text-center", refreshing && "opacity-60")}>
                        <TicketCheck aria-hidden="true" className="mx-auto size-8 text-content-muted" />
                        <h3 className="font-semibold text-content-heading">ยังไม่มีคำขอ</h3>
                        <p className="text-sm leading-6 text-content-secondary">เมื่อส่งคำขอแล้ว รายการและสถานะจะแสดงที่นี่</p>
                    </div>
                ) : null}
                {list && list.tickets.length > 0 ? (
                    <ul aria-busy={refreshing} className={cn("space-y-3", refreshing && "opacity-60")}>
                        {list.tickets.map((ticket) => (
                            <li key={ticket.id}>
                                <Link
                                    href={APP_ROUTES.line.itTicket(ticket.id)}
                                    aria-label={`เปิดคำขอ #${ticket.id}: ${ticket.title}`}
                                    className="block rounded-xl border border-border-neutral bg-surface-raised p-4 transition-colors hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                >
                                    <div className="space-y-3">
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <div className="min-w-0 space-y-1">
                                                <p className="text-xs font-semibold tabular-nums text-content-muted">คำขอ #{ticket.id}</p>
                                                <h3 className="break-words text-base font-semibold leading-6 text-content-heading">{ticket.title}</h3>
                                            </div>
                                            <ITTicketStatusBadge status={ticket.status} />
                                        </div>
                                        <p className="text-sm text-content-secondary">{IT_TICKET_TYPE_LABELS[ticket.type]}</p>
                                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border-neutral pt-3 text-xs leading-5 text-content-muted">
                                            <span>สร้างเมื่อ <time dateTime={ticket.createdAt}>{formatITTicketDate(ticket.createdAt)}</time></span>
                                            <span>ปรับปรุงล่าสุด <time dateTime={ticket.updatedAt}>{formatITTicketDate(ticket.updatedAt)}</time></span>
                                        </div>
                                        <span className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-foreground">
                                            ดูรายละเอียด <ArrowRight aria-hidden="true" className="size-4" />
                                        </span>
                                    </div>
                                </Link>
                            </li>
                        ))}
                    </ul>
                ) : null}

                {pagination && pagination.totalPages > 1 ? (
                    <nav aria-label="แบ่งหน้ารายการคำขอ" className="flex items-center justify-between gap-3 pt-2">
                        <Button type="button" variant="outline" className={cn(IT_PAGE_BUTTON_CLASS, "min-h-11 flex-1")} aria-disabled={page <= 1} onClick={() => goToPage(page - 1)}>
                            <ArrowLeft aria-hidden="true" className="size-4" />
                            ก่อนหน้า
                        </Button>
                        <span aria-live="polite" className="shrink-0 text-sm tabular-nums text-content-secondary">หน้า {page} จาก {pagination.totalPages}</span>
                        <Button type="button" variant="outline" className={cn(IT_PAGE_BUTTON_CLASS, "min-h-11 flex-1")} aria-disabled={page >= pagination.totalPages} onClick={() => goToPage(page + 1)}>
                            ถัดไป
                            <ArrowRight aria-hidden="true" className="size-4" />
                        </Button>
                    </nav>
                ) : null}
            </section>
        </main>
    );
}

function LiffITTicketDetail({ ticketId }: { readonly ticketId: string }): ReactElement {
    const numericId = /^\d+$/.test(ticketId) ? Number(ticketId) : Number.NaN;
    const validId = Number.isSafeInteger(numericId) && numericId > 0;
    const [refreshVersion, setRefreshVersion] = useState(0);
    const [refreshing, setRefreshing] = useState(false);
    const [ticketState, setTicketState] = useState<TicketState | null>(null);
    const messageUnresolvedRef = useRef(false);
    const handleUnresolvedChange = useCallback((unresolved: boolean): void => {
        messageUnresolvedRef.current = unresolved;
    }, []);

    useEffect(() => {
        if (!validId) return;
        const controller = new AbortController();
        void fetchLiffITTicket(numericId, controller.signal)
            .then((ticket) => {
                if (!controller.signal.aborted) {
                    setTicketState({ kind: "loaded", ticket, loadedAtMs: Date.now() });
                    setRefreshing(false);
                }
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return;
                setRefreshing(false);
                const message = getErrorMessage(error, "ไม่สามารถโหลดคำขอได้ กรุณาลองอีกครั้ง");
                const status = error instanceof LiffApiError ? error.status : undefined;
                const transientFailure = status === undefined
                    || status === 408
                    || status === 429
                    || status >= 500;
                const messageUnresolved = messageUnresolvedRef.current;
                setTicketState((current) => {
                    if (current?.kind === "loaded" && transientFailure) {
                        return { ...current, refreshError: message };
                    }
                    const unresolvedTicket = current?.kind === "error"
                        ? current.unresolvedTicket
                        : messageUnresolved ? current?.ticket ?? null : null;
                    return { kind: "error", message, unresolvedTicket };
                });
            });
        return () => controller.abort();
    }, [numericId, refreshVersion, validId]);

    const ticket = ticketState?.kind === "loaded" ? ticketState.ticket : null;
    const conversationTicket = ticketState?.kind === "error" ? ticketState.unresolvedTicket : ticket;
    const error = ticketState?.kind === "error" ? ticketState.message : null;
    const loadedAtMs = ticketState?.kind === "loaded" ? ticketState.loadedAtMs : 0;
    const refreshError = ticketState?.kind === "loaded" ? ticketState.refreshError ?? null : null;

    return (
        <main className="space-y-5 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-5">
            <Link href={APP_ROUTES.line.it} className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-content-secondary underline-offset-4 hover:text-content-heading hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <ArrowLeft aria-hidden="true" className="size-4" />
                กลับรายการคำขอ
            </Link>

            {!validId ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-900">หมายเลขคำขอไม่ถูกต้อง</p> : null}
            {validId && ticketState === null ? (
                <div role="status" aria-label="กำลังโหลดคำขอ" className="space-y-4 rounded-xl border border-border-neutral bg-surface-raised p-5">
                    <span className="sr-only">กำลังโหลดรายละเอียดคำขอ</span>
                    <div className="h-5 w-1/3 animate-pulse motion-reduce:animate-none rounded bg-surface-subtle" />
                    <div className="h-7 w-4/5 animate-pulse motion-reduce:animate-none rounded bg-surface-subtle" />
                    <div className="h-24 animate-pulse motion-reduce:animate-none rounded bg-surface-subtle" />
                </div>
            ) : null}
            {refreshing ? <p role="status" className="text-sm text-content-secondary">กำลังโหลดสถานะคำขอล่าสุด…</p> : null}
            {error ? (
                <div role="alert" className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
                    <p className="flex items-start gap-2"><CircleAlert aria-hidden="true" className="mt-1 size-4 shrink-0" />{error}</p>
                    <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => {
                        setRefreshing(true);
                        setRefreshVersion((value) => value + 1);
                    }} disabled={refreshing} aria-busy={refreshing}>
                        <RefreshCw aria-hidden="true" className="size-4" />
                        {refreshing ? "กำลังโหลดคำขอ…" : "โหลดคำขออีกครั้ง"}
                    </Button>
                </div>
            ) : null}
            {ticket && refreshError && !refreshing ? (
                <div role="alert" className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
                    <p className="flex items-start gap-2"><CircleAlert aria-hidden="true" className="mt-1 size-4 shrink-0" />{refreshError}</p>
                    <p>ยังยืนยันสถานะล่าสุดไม่ได้ จึงพักการตอบกลับไว้จนกว่าจะโหลดข้อมูลสำเร็จ</p>
                    <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => {
                        setRefreshing(true);
                        setRefreshVersion((value) => value + 1);
                    }} disabled={refreshing} aria-busy={refreshing}>
                        <RefreshCw aria-hidden="true" className="size-4" />
                        {refreshing ? "กำลังโหลดคำขอ…" : "ลองโหลดคำขออีกครั้ง"}
                    </Button>
                </div>
            ) : null}
            {ticket ? (
                <article className="space-y-5 rounded-xl border border-border-neutral bg-surface-raised p-4">
                    <header className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-semibold tabular-nums text-content-muted">คำขอ #{ticket.id}</p>
                            <ITTicketStatusBadge status={ticket.status} />
                        </div>
                        <div className="space-y-1">
                            <p className="text-sm text-content-secondary">{IT_TICKET_TYPE_LABELS[ticket.type]}</p>
                            <h1 className="break-words text-xl font-bold leading-7 tracking-tight text-content-heading">{ticket.title}</h1>
                        </div>
                    </header>
                    <section aria-labelledby="liff-it-ticket-description-heading" className="space-y-2 border-t border-border-neutral pt-4">
                        <h2 id="liff-it-ticket-description-heading" className="text-sm font-semibold text-content-heading">รายละเอียด</h2>
                        <p className="whitespace-pre-wrap break-words text-sm leading-7 text-content-body">{ticket.description}</p>
                        <ITTicketInitialAttachments
                            attachments={ticket.initialAttachments}
                            loadBlob={fetchLiffITAttachment}
                        />
                    </section>
                    <dl className="grid grid-cols-1 gap-3 border-t border-border-neutral pt-4 text-sm sm:grid-cols-2">
                        <div className="space-y-1">
                            <dt className="text-xs font-medium text-content-muted">สร้างเมื่อ</dt>
                            <dd><time dateTime={ticket.createdAt}>{formatITTicketDate(ticket.createdAt)}</time></dd>
                        </div>
                        <div className="space-y-1">
                            <dt className="text-xs font-medium text-content-muted">ปรับปรุงล่าสุด</dt>
                            <dd><time dateTime={ticket.updatedAt}>{formatITTicketDate(ticket.updatedAt)}</time></dd>
                        </div>
                        {ticket.resolvedAt ? (
                            <div className="space-y-1 sm:col-span-2">
                                <dt className="text-xs font-medium text-content-muted">ดำเนินการเสร็จสิ้น</dt>
                                <dd><time dateTime={ticket.resolvedAt}>{formatITTicketDate(ticket.resolvedAt)}</time></dd>
                            </div>
                        ) : null}
                    </dl>
                </article>
            ) : null}
            {conversationTicket ? (
                <section aria-labelledby="liff-it-conversation-heading" className="space-y-3">
                    <header className="space-y-1">
                        <h2 id="liff-it-conversation-heading" className="flex items-center gap-2 text-lg font-semibold text-content-heading">
                            <MessageSquareText aria-hidden="true" className="size-5 text-brand-foreground" />
                            การสนทนา
                        </h2>
                        <p className="text-sm leading-6 text-content-secondary">ข้อความระหว่างคุณกับเจ้าหน้าที่ IT</p>
                    </header>
                    <LiffITConversation
                        key={conversationTicket.id}
                        ticketId={conversationTicket.id}
                        status={conversationTicket.status}
                        refreshVersion={refreshVersion}
                        ticketRefreshing={refreshing || refreshError !== null}
                        ticketUnavailable={ticket === null}
                        resolution={{ resolvedAt: conversationTicket.resolvedAt, loadedAtMs }}
                        onTicketRefresh={() => {
                            setRefreshing(true);
                            setRefreshVersion((value) => value + 1);
                        }}
                        onUnresolvedChange={handleUnresolvedChange}
                    />
                </section>
            ) : null}
            {ticket ? (
                <ITTicketActivity
                    key={`activity:${ticket.id}`}
                    ticketId={ticket.id}
                    ticketCreatedAt={ticket.createdAt}
                    audience="REQUESTER"
                    surface="LIFF"
                    revision={refreshVersion}
                    collapsible
                    pageLoader={fetchLiffITTicketActivity}
                />
            ) : null}
        </main>
    );
}

export function LiffITApp({ ticketId }: { readonly ticketId?: string }): ReactElement {
    return ticketId === undefined
        ? <LiffITTicketList />
        : <LiffITTicketDetail key={ticketId} ticketId={ticketId} />;
}
