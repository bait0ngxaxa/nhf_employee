"use client";

/* eslint-disable @next/next/no-img-element -- Selected attachments use local object URLs for previews. */

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactElement } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CircleAlert, Plus, RefreshCw, TicketCheck, X } from "lucide-react";

import { API_ROUTES, APP_ROUTES } from "@/lib/ssot/routes";
import { withAuthMutationHeaders } from "@/lib/auth/mutation-headers";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { usePaginationScrollAnchor } from "@/hooks/usePaginationScrollAnchor";
import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { cn } from "@/lib/ui/utils";

import {
    IT_TICKET_DESCRIPTION_MAX_LENGTH,
    IT_TICKET_ATTACHMENT_ACCEPTED_TYPES,
    IT_TICKET_ATTACHMENT_MAX_BYTES,
    IT_TICKET_ATTACHMENT_MAX_FILES,
    IT_TICKET_ATTACHMENT_MAX_TOTAL_BYTES,
    IT_TICKET_LIST_DEFAULT_LIMIT,
    IT_TICKET_TITLE_MAX_LENGTH,
    IT_TICKET_TYPE_LABELS,
    IT_TICKET_TYPE_OPTIONS,
    type ITRequesterTicketList,
    type ITPresentationCapabilities,
} from "../../contracts";
import type { ITTicketType } from "@prisma/client";
import { fetchWithConnectionMessage } from "./dashboard-fetch";
import { isKeyboardFocusLost } from "./focus-recovery";
import {
    prepareITTicketCreationAttempt,
    validateITTicketAttachmentSelection,
    type ITTicketCreationAttempt,
    type SelectedITTicketAttachment,
} from "./ticket-attachment-client";
import {
    formatITTicketDate,
    isITTicketType,
    isITTicketResponseRecord,
    parseITRequesterTicket,
    parseITRequesterTicketList,
    readITRequesterError,
} from "./ticket-presentation";
import { ITTicketStatusBadge } from "../ITTicketBadges";
import {
    IT_TICKET_CREATION_RETRY_LABEL,
    ITUnconfirmedTicketExitDialog,
    ITUnconfirmedTicketNotice,
} from "../ITUnconfirmedTicket";
import { isSubmissionUnconfirmed } from "@/lib/client/unconfirmed-submission";
import { IT_PAGE_BUTTON_CLASS, useITPagedList } from "../useITPagedList";

async function fetchRequesterTickets(page: number, signal: AbortSignal): Promise<ITRequesterTicketList> {
    const query = new URLSearchParams({ page: String(page), limit: String(IT_TICKET_LIST_DEFAULT_LIMIT) });
    const response = await fetchWithConnectionMessage(`${API_ROUTES.itTickets.list}?${query}`, { signal });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) throw new Error(readITRequesterError(payload, response.status, "list"));
    const parsed = parseITRequesterTicketList(payload);
    if (parsed === null) throw new Error("ข้อมูลรายการคำขอ ไม่ถูกต้อง กรุณาลองอีกครั้ง");
    return parsed;
}

function getListErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : "ไม่สามารถโหลดรายการคำขอได้ กรุณาลองอีกครั้ง";
}

function TicketListSkeleton(): ReactElement {
    return (
        <div role="status" aria-label="กำลังโหลดคำขอ" className="space-y-4 p-5">
            {[0, 1, 2].map((row) => (
                <div key={row} className="space-y-3 border-b border-border-neutral pb-4 last:border-b-0">
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="h-4 w-1/3" />
                </div>
            ))}
        </div>
    );
}

export function ITTicketSelfService({
    capabilities,
    embedded = false,
}: {
    capabilities: ITPresentationCapabilities;
    readonly embedded?: boolean;
}): ReactElement {
    const {
        page, list, pagination, loading, refreshing, error: listError, loadPage, refresh,
    } = useITPagedList({
        enabled: capabilities.canReadOwnTickets,
        fetchPage: fetchRequesterTickets,
        getErrorMessage: getListErrorMessage,
    });
    const listHeadingRef = useRef<HTMLHeadingElement>(null);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [ticketType, setTicketType] = useState<ITTicketType>("INCIDENT");
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [selectedAttachments, setSelectedAttachments] = useState<SelectedITTicketAttachment[]>([]);
    const [createError, setCreateError] = useState<string | null>(null);
    const [createdMessage, setCreatedMessage] = useState<string | null>(null);
    const [creating, setCreating] = useState(false);
    /** May have been saved. It locks the form until a retry tells or the person leaves. */
    const [unconfirmedAttempt, setUnconfirmedAttempt] = useState<ITTicketCreationAttempt | null>(null);
    const [exitQuestionOpen, setExitQuestionOpen] = useState(false);
    const unconfirmed = unconfirmedAttempt !== null;
    const locked = creating || unconfirmed;
    const attemptRef = useRef<ITTicketCreationAttempt | null>(null);
    const submitRef = useRef<HTMLButtonElement>(null);
    const wasCreatingRef = useRef(false);
    const createInFlightRef = useRef(false);
    const selectedAttachmentsRef = useRef<SelectedITTicketAttachment[]>([]);

    const updateSelectedAttachments = (next: SelectedITTicketAttachment[]): void => {
        selectedAttachmentsRef.current = next;
        setSelectedAttachments(next);
    };

    useEffect(() => () => {
        for (const attachment of selectedAttachmentsRef.current) {
            URL.revokeObjectURL(attachment.previewUrl);
        }
    }, []);

    // The fields and the button are disabled while sending, so they drop the focus.
    useEffect(() => {
        const settled = wasCreatingRef.current && !creating;
        wasCreatingRef.current = creating;
        if (settled && isKeyboardFocusLost()) submitRef.current?.focus();
    }, [creating]);

    const clearForm = (): void => {
        attemptRef.current = null;
        setUnconfirmedAttempt(null);
        setCreateError(null);
        setTitle("");
        setDescription("");
        setTicketType("INCIDENT");
        for (const attachment of selectedAttachmentsRef.current) {
            URL.revokeObjectURL(attachment.previewUrl);
        }
        updateSelectedAttachments([]);
    };

    /** A normal draft waits behind the closed dialog. An unconfirmed attempt must not. */
    const requestClose = (): void => {
        if (createInFlightRef.current) return;
        if (unconfirmed) setExitQuestionOpen(true);
        else setDialogOpen(false);
    };

    const leaveUnconfirmedForm = (): void => {
        clearForm();
        setExitQuestionOpen(false);
        setDialogOpen(false);
        loadPage(1);
    };

    const { anchorRef, goToPage } = usePaginationScrollAnchor<HTMLElement>({
        currentPage: page,
        totalPages: pagination?.totalPages ?? 1,
        onPageChange: loadPage,
    });

    const handleAttachmentSelection = (event: ChangeEvent<HTMLInputElement>): void => {
        const input = event.currentTarget;
        const incoming = Array.from(input.files ?? []);
        input.value = "";
        if (locked || incoming.length === 0) return;

        const error = validateITTicketAttachmentSelection(
            selectedAttachmentsRef.current.map((attachment) => attachment.file),
            incoming,
        );
        if (error !== null) {
            setCreateError(error);
            return;
        }
        setCreateError(null);
        attemptRef.current = null;
        updateSelectedAttachments([
            ...selectedAttachmentsRef.current,
            ...incoming.map((file) => ({ file, previewUrl: URL.createObjectURL(file) })),
        ]);
    };

    const removeAttachment = (previewUrl: string): void => {
        if (locked) return;
        const current = selectedAttachmentsRef.current;
        const removed = current.find((attachment) => attachment.previewUrl === previewUrl);
        if (removed) URL.revokeObjectURL(removed.previewUrl);
        attemptRef.current = null;
        updateSelectedAttachments(current.filter((attachment) => attachment.previewUrl !== previewUrl));
    };

    const handleCreate = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
        event.preventDefault();
        if (createInFlightRef.current) return;

        const payload = {
            type: ticketType,
            title: title.trim(),
            description: description.trim(),
        };
        if (!unconfirmed && (!payload.title || !payload.description)) {
            setCreateError("กรุณากรอกหัวข้อและรายละเอียดให้ครบถ้วน");
            return;
        }

        createInFlightRef.current = true;
        setCreating(true);
        setCreateError(null);
        setCreatedMessage(null);
        try {
            let attempt = unconfirmedAttempt;
            if (attempt === null) {
                const files = selectedAttachmentsRef.current.map((attachment) => attachment.file);
                try {
                    attempt = await prepareITTicketCreationAttempt(payload, files, attemptRef.current);
                } catch {
                    setCreateError("อ่านรูปภาพที่เลือกไม่ได้ กรุณาเลือกรูปภาพอีกครั้ง");
                    return;
                }
                attemptRef.current = attempt;
            }
            await sendAttempt(attempt);
        } finally {
            createInFlightRef.current = false;
            setCreating(false);
        }
    };

    const sendAttempt = async (attempt: ITTicketCreationAttempt): Promise<void> => {
        const { input, files } = attempt;
        /** Stays unknown when no answer arrives or a success answer cannot be read. */
        let refusedStatus: number | undefined;
        try {
            let body: BodyInit;
            const headers: Record<string, string> = { "Idempotency-Key": attempt.key };
            if (files.length === 0) {
                headers["Content-Type"] = "application/json";
                body = JSON.stringify(input);
            } else {
                const formData = new FormData();
                formData.set("type", input.type);
                formData.set("title", input.title);
                formData.set("description", input.description);
                for (const file of files) formData.append("attachments", file, file.name);
                body = formData;
            }
            const response = await fetchWithConnectionMessage(API_ROUTES.itTickets.list, withAuthMutationHeaders({
                method: "POST",
                headers,
                body,
            }));
            const responseBody: unknown = await response.json().catch(() => null);
            if (!response.ok) {
                refusedStatus = response.status;
                throw new Error(readITRequesterError(responseBody, response.status, "create"));
            }
            const createdTicket = isITTicketResponseRecord(responseBody) && responseBody.success === true
                ? parseITRequesterTicket(responseBody.ticket)
                : null;
            if (createdTicket === null) {
                throw new Error("ระบบตอบกลับข้อมูลไม่ครบถ้วน กรุณาลองส่งรายการเดิมอีกครั้ง");
            }

            clearForm();
            setDialogOpen(false);
            setCreatedMessage(`ส่งคำขอ #${createdTicket.id} เรียบร้อยแล้ว`);
            loadPage(1);
        } catch (error) {
            setUnconfirmedAttempt(isSubmissionUnconfirmed({ status: refusedStatus, retry: unconfirmed }) ? attempt : null);
            setCreateError(error instanceof Error
                ? error.message
                : "ไม่สามารถส่งคำขอได้ กรุณาลองอีกครั้ง");
        }
    };

    return (
        <section className={embedded ? "" : "min-h-[calc(100dvh-6rem)]"}>
            <div className="mx-auto max-w-6xl space-y-7">
                {!embedded || capabilities.canCreateOwnTickets ? (
                <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                    {!embedded ? <div className="min-w-0 space-y-1">
                        <h1 data-page-heading tabIndex={-1} className="text-2xl font-bold tracking-tight text-content-heading [overflow-wrap:anywhere] md:text-3xl">
                            คำขอของฉัน
                        </h1>
                        <p className="max-w-[70ch] text-sm font-medium leading-6 text-content-secondary">
                            แจ้งปัญหาหรือขอความช่วยเหลือ และติดตามสถานะคำขอของคุณได้ที่นี่
                        </p>
                    </div> : null}
                    {capabilities.canCreateOwnTickets ? (
                        <Button className="w-full sm:w-auto" onClick={() => {
                            setCreateError(null);
                            setCreatedMessage(null);
                            setDialogOpen(true);
                        }}>
                            <Plus aria-hidden="true" />
                            แจ้งปัญหา / ขอความช่วยเหลือ
                        </Button>
                    ) : null}
                </header>
                ) : null}

                {createdMessage ? (
                    <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">
                        {createdMessage}
                    </p>
                ) : null}

                {capabilities.canReadOwnTickets ? (
                    <section
                        ref={anchorRef}
                        aria-labelledby="it-ticket-list-heading"
                        className={cn(DASHBOARD_SCROLL_ANCHOR_CLASS, "space-y-3")}
                    >
                        <div className="flex items-end justify-between gap-3">
                            <div>
                                <h2
                                    ref={listHeadingRef}
                                    id="it-ticket-list-heading"
                                    tabIndex={-1}
                                    className="rounded-sm text-lg font-semibold text-content-heading outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                >
                                    รายการคำขอ
                                </h2>
                                {pagination ? (
                                    <p className="mt-1 text-sm text-content-secondary">
                                        ทั้งหมด {pagination.total} รายการ
                                    </p>
                                ) : null}
                            </div>
                            {listError ? (
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        // This button disappears while the page loads again.
                                        listHeadingRef.current?.focus();
                                        refresh();
                                    }}
                                >
                                    <RefreshCw aria-hidden="true" />
                                    ลองอีกครั้ง
                                </Button>
                            ) : null}
                        </div>

                        {loading ? <Card><TicketListSkeleton /></Card> : null}
                        {listError ? (
                            <div role="alert" className="flex gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
                                <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                                <p>{listError}</p>
                            </div>
                        ) : null}
                        {list?.tickets.length === 0 ? (
                            <div aria-busy={refreshing} className={cn(refreshing && "opacity-60", "rounded-xl border border-dashed border-border-neutral bg-surface-subtle px-5 py-10 text-center")}>
                                <TicketCheck aria-hidden="true" className="mx-auto size-8 text-content-muted" />
                                <h3 className="mt-3 font-semibold text-content-heading">ยังไม่มีคำขอ</h3>
                                <p className="mx-auto mt-1 max-w-[52ch] text-sm leading-6 text-content-secondary">
                                    เมื่อส่งคำขอแล้ว คุณจะกลับมาติดตามสถานะได้จากรายการนี้
                                </p>
                            </div>
                        ) : null}
                        {list && list.tickets.length > 0 ? (
                            <Card aria-busy={refreshing} className={cn("gap-0 overflow-hidden py-0", refreshing && "opacity-60")}>
                                <CardContent className="px-0 py-0">
                                    <ul aria-label="คำขอของฉัน" className="divide-y divide-border-neutral">
                                        {list.tickets.map((ticket) => (
                                            <li key={ticket.id}>
                                                <Link
                                                    href={`${APP_ROUTES.dashboardIT}/${ticket.id}`}
                                                    className="flex min-w-0 flex-col gap-3 p-4 outline-none transition-colors hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:flex-row sm:items-center sm:justify-between sm:px-5"
                                                >
                                                    <span className="min-w-0 space-y-1">
                                                        <span className="block break-words font-semibold text-content-heading [overflow-wrap:anywhere]">
                                                            #{ticket.id} · {ticket.title}
                                                        </span>
                                                        <span className="block text-sm text-content-secondary">
                                                            {IT_TICKET_TYPE_LABELS[ticket.type]} · สร้างเมื่อ {formatITTicketDate(ticket.createdAt)}
                                                        </span>
                                                    </span>
                                                    <span className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 sm:shrink-0 sm:justify-end">
                                                        <ITTicketStatusBadge status={ticket.status} />
                                                        <span className="text-xs text-content-muted">อัปเดต {formatITTicketDate(ticket.updatedAt)}</span>
                                                    </span>
                                                </Link>
                                            </li>
                                        ))}
                                    </ul>
                                </CardContent>
                            </Card>
                        ) : null}

                        {pagination && pagination.totalPages > 1 ? (
                            <nav aria-label="แบ่งหน้ารายการคำขอ" className="flex items-center justify-between gap-3 pt-2">
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    aria-disabled={page <= 1}
                                    className={IT_PAGE_BUTTON_CLASS}
                                    onClick={() => goToPage(page - 1)}
                                >
                                    <ArrowLeft aria-hidden="true" />
                                    ก่อนหน้า
                                </Button>
                                <span aria-live="polite" className="text-sm text-content-secondary">
                                    หน้า {page} จาก {pagination.totalPages}
                                </span>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    aria-disabled={page >= pagination.totalPages}
                                    className={IT_PAGE_BUTTON_CLASS}
                                    onClick={() => goToPage(page + 1)}
                                >
                                    ถัดไป
                                    <ArrowRight aria-hidden="true" />
                                </Button>
                            </nav>
                        ) : null}
                    </section>
                ) : (
                    <p className="rounded-lg border border-border-neutral bg-surface-subtle p-4 text-sm text-content-secondary">
                        บัญชีนี้ส่งคำขอได้ หากต้องการติดตามรายการ กรุณาติดต่อทีม IT
                    </p>
                )}
            </div>

            <Dialog open={dialogOpen} onOpenChange={(open) => {
                if (!open) requestClose();
            }}>
                <DialogContent
                    className="sm:max-w-2xl"
                    showCloseButton={!creating}
                    onPointerDownOutside={(event) => {
                        if (!unconfirmed) return;
                        // Ask after this press, which would otherwise take the focus from the question.
                        event.preventDefault();
                        window.setTimeout(requestClose, 0);
                    }}
                >
                    <DialogHeader>
                        <DialogTitle>แจ้งปัญหา / ขอความช่วยเหลือ</DialogTitle>
                        <DialogDescription>
                            ระบุประเภทคำขอ หัวข้อ และรายละเอียดเพื่อให้ทีม IT ดำเนินการ
                        </DialogDescription>
                    </DialogHeader>
                    <form className="min-h-0 flex flex-1 flex-col" onSubmit={handleCreate}>
                        <div className="-mx-6 min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-6 py-1">
                            <div className="space-y-2">
                                <label htmlFor="it-ticket-type" className="block text-sm font-medium text-content-heading">ประเภทคำขอ</label>
                                <select
                                    id="it-ticket-type"
                                    value={ticketType}
                                    disabled={locked}
                                    onChange={(event) => {
                                        if (isITTicketType(event.target.value)) {
                                            setTicketType(event.target.value);
                                        }
                                    }}
                                    className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-content-body outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {IT_TICKET_TYPE_OPTIONS.map((option) => (
                                        <option key={option.value} value={option.value}>{option.label}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="space-y-2">
                                <label htmlFor="it-ticket-title" className="block text-sm font-medium text-content-heading">หัวข้อ</label>
                                <Input
                                    id="it-ticket-title"
                                    autoFocus
                                    required
                                    maxLength={IT_TICKET_TITLE_MAX_LENGTH}
                                    value={title}
                                    disabled={locked}
                                    onChange={(event) => setTitle(event.target.value)}
                                    placeholder="สรุปปัญหาหรือสิ่งที่ต้องการ"
                                    aria-describedby="it-ticket-title-count"
                                />
                                <p id="it-ticket-title-count" className="text-right text-xs text-content-muted">
                                    {title.length}/{IT_TICKET_TITLE_MAX_LENGTH}
                                </p>
                            </div>
                            <div className="space-y-2">
                                <label htmlFor="it-ticket-description" className="block text-sm font-medium text-content-heading">รายละเอียด</label>
                                <Textarea
                                    id="it-ticket-description"
                                    required
                                    maxLength={IT_TICKET_DESCRIPTION_MAX_LENGTH}
                                    rows={6}
                                    value={description}
                                    disabled={locked}
                                    onChange={(event) => setDescription(event.target.value)}
                                    placeholder="อธิบายสิ่งที่เกิดขึ้นหรือความช่วยเหลือที่ต้องการ"
                                    aria-describedby="it-ticket-description-count"
                                    className="max-h-60 min-h-32 resize-y"
                                />
                                <p id="it-ticket-description-count" className="text-right text-xs text-content-muted">
                                    {description.length}/{IT_TICKET_DESCRIPTION_MAX_LENGTH}
                                </p>
                            </div>
                            <div className="space-y-2">
                                <label htmlFor="it-ticket-attachments" className="block text-sm font-medium text-content-heading">
                                    รูปภาพประกอบ <span className="font-normal text-content-muted">(ไม่บังคับ)</span>
                                </label>
                                <p id="it-ticket-attachment-limits" className="text-xs leading-5 text-content-secondary">
                                    JPG, PNG หรือ WEBP · ไม่เกิน {IT_TICKET_ATTACHMENT_MAX_FILES} รูป · รูปละ {(IT_TICKET_ATTACHMENT_MAX_BYTES / (1024 * 1024)).toLocaleString("th-TH")} MiB รวมไม่เกิน {(IT_TICKET_ATTACHMENT_MAX_TOTAL_BYTES / (1024 * 1024)).toLocaleString("th-TH")} MiB
                                </p>
                                <Input
                                    id="it-ticket-attachments"
                                    type="file"
                                    accept={IT_TICKET_ATTACHMENT_ACCEPTED_TYPES.join(",")}
                                    multiple
                                    disabled={locked || selectedAttachments.length >= IT_TICKET_ATTACHMENT_MAX_FILES}
                                    onChange={handleAttachmentSelection}
                                    aria-describedby="it-ticket-attachment-limits"
                                    className="h-auto min-h-11 cursor-pointer py-2 file:mr-3 file:min-h-8 file:rounded-md file:border-0 file:bg-surface-subtle file:px-3 file:text-sm file:font-medium file:text-content-heading"
                                />
                                {selectedAttachments.length > 0 ? (
                                    <ul aria-label="รูปภาพที่เลือก" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                                        {selectedAttachments.map((attachment) => (
                                            <li key={attachment.previewUrl} className="min-w-0 space-y-2 rounded-lg border border-border-neutral p-2">
                                                <img src={attachment.previewUrl} alt={`ตัวอย่างรูป ${attachment.file.name}`} loading="lazy" className="aspect-[4/3] max-h-40 w-full rounded-md bg-surface-subtle object-contain" />
                                                <p className="break-words text-xs leading-5 text-content-secondary">{attachment.file.name}</p>
                                                <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => removeAttachment(attachment.previewUrl)}>
                                                    <X aria-hidden="true" className="size-4" />
                                                    นำรูปออก
                                                </Button>
                                            </li>
                                        ))}
                                    </ul>
                                ) : null}
                            </div>
                            {createError && !unconfirmed ? <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300">{createError}</p> : null}
                        </div>
                        {unconfirmed ? (
                            <div className="mt-4 shrink-0">
                                <ITUnconfirmedTicketNotice error={createError} />
                            </div>
                        ) : null}
                        <DialogFooter className="mt-4 shrink-0 border-t border-border-neutral pt-4">
                            <Button type="button" variant="outline" disabled={creating} onClick={requestClose}>
                                ยกเลิก
                            </Button>
                            <Button ref={submitRef} type="submit" disabled={creating} aria-busy={creating}>
                                {creating ? "กำลังส่ง…" : unconfirmed ? IT_TICKET_CREATION_RETRY_LABEL : "ส่งคำขอ"}
                            </Button>
                        </DialogFooter>
                    </form>
                    {/* Inside the content, so that a press on the question does not close the form. */}
                    <ITUnconfirmedTicketExitDialog
                        open={exitQuestionOpen}
                        canReadOwnTickets={capabilities.canReadOwnTickets}
                        fallbackFocusRef={submitRef}
                        onOpenChange={setExitQuestionOpen}
                        onLeave={leaveUnconfirmedForm}
                    />
                </DialogContent>
            </Dialog>
        </section>
    );
}
