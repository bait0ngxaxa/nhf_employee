import { useEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import type { ITTicketStatus } from "@prisma/client";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

import {
    IT_TICKET_AUTO_CLOSE_DAYS,
    IT_TICKET_CANCEL_MESSAGE_MAX_LENGTH,
    IT_TICKET_STATUS_LABELS,
    type ITOperatorTicket,
} from "../../contracts";

export interface ITTicketTerminalTransition {
    readonly ticketId: number;
    readonly ticketVersion: number;
    readonly targetStatus: ITTicketStatus;
}

export function ITTicketTransitionDialog({
    ticket,
    transition,
    stale,
    loading,
    disabled,
    cancelButtonRef,
    triggerRef,
    fallbackFocusRef,
    restoreFallbackRef,
    message,
    onMessageChange,
    onClose,
    onConfirm,
}: {
    ticket: ITOperatorTicket | null;
    transition: ITTicketTerminalTransition | null;
    stale: boolean;
    loading: boolean;
    disabled: boolean;
    cancelButtonRef: RefObject<HTMLButtonElement | null>;
    triggerRef: RefObject<HTMLButtonElement | null>;
    fallbackFocusRef: RefObject<HTMLHeadingElement | null>;
    restoreFallbackRef: RefObject<boolean>;
    /** The reason sent to the requester; used only when cancelling. */
    message: string;
    onMessageChange: (message: string) => void;
    onClose: () => void;
    onConfirm: () => void;
}): ReactElement | null {
    const [messageRequested, setMessageRequested] = useState(false);
    const messageRef = useRef<HTMLTextAreaElement>(null);
    const confirmRef = useRef<HTMLButtonElement>(null);
    const wasLoadingRef = useRef(false);

    useEffect(() => {
        const finished = wasLoadingRef.current && !loading;
        wasLoadingRef.current = loading;
        // A failed request leaves the dialog open with the pressed button re-enabled.
        if (finished && confirmRef.current && !confirmRef.current.disabled) confirmRef.current.focus();
    }, [loading]);

    if (!ticket || !transition) return null;

    const isClosing = transition.targetStatus === "CLOSED";
    const actionLabel = isClosing ? "ปิดงาน" : "ยกเลิก Ticket";
    const messageError = !isClosing && messageRequested && message.trim() === "";
    const handleConfirm = (): void => {
        if (!isClosing && message.trim() === "") {
            setMessageRequested(true);
            messageRef.current?.focus();
            return;
        }
        setMessageRequested(false);
        onConfirm();
    };
    const consequence = isClosing
        ? `การปิด Ticket จะบันทึกว่างานเสร็จสิ้นและเป็นสถานะสิ้นสุด ไม่สามารถดำเนินการ Ticket นี้ต่อได้ ผู้แจ้งจะแจ้งกลับใน Ticket นี้ไม่ได้อีก ถ้าไม่ปิดเอง ระบบจะปิดให้เมื่อครบ ${IT_TICKET_AUTO_CLOSE_DAYS} วันหลังแก้ไข`
        : "การยกเลิกจะบันทึกว่าไม่ดำเนินการกับคำขอนี้ต่อ และ Ticket นี้จะเป็นสถานะสิ้นสุด";

    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (open || loading) return;
                setMessageRequested(false);
                onClose();
            }}
        >
            <DialogContent
                closeLabel="ปิดหน้าต่าง"
                showCloseButton={!loading}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    cancelButtonRef.current?.focus();
                }}
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    const trigger = triggerRef.current;
                    if (!restoreFallbackRef.current && trigger?.isConnected && !trigger.disabled) {
                        trigger.focus();
                    } else {
                        fallbackFocusRef.current?.focus();
                    }
                    restoreFallbackRef.current = false;
                }}
                className="gap-5 sm:max-w-lg"
            >
                <div className="space-y-2 pr-9">
                    <DialogTitle className="text-content-heading">
                        {isClosing ? "ยืนยันปิด Ticket" : "ยืนยันยกเลิก Ticket"} #{ticket.id}
                    </DialogTitle>
                    <DialogDescription className="leading-6 text-content-secondary">
                        {consequence}
                    </DialogDescription>
                </div>

                <dl className="grid gap-3 rounded-lg border border-border-subtle bg-surface-subtle p-4 text-sm">
                    <div className="min-w-0">
                        <dt className="text-xs font-semibold text-content-muted">Ticket</dt>
                        <dd className="mt-1 break-words font-semibold text-content-body">
                            #{ticket.id} · {ticket.title}
                        </dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="text-xs font-semibold text-content-muted">ผู้แจ้ง</dt>
                        <dd className="mt-1 break-words font-semibold text-content-body">
                            {ticket.requester.displayName}
                        </dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="text-xs font-semibold text-content-muted">สถานะหลังยืนยัน</dt>
                        <dd className="mt-1 font-semibold text-content-body">
                            {IT_TICKET_STATUS_LABELS[transition.targetStatus]}
                        </dd>
                    </div>
                </dl>

                {isClosing ? null : (
                    <div>
                        <label htmlFor="it-ticket-cancel-message" className="block text-sm font-semibold text-content-heading">
                            เหตุผลที่แจ้งผู้แจ้ง
                        </label>
                        <p id="it-ticket-cancel-message-help" className="mt-1 text-sm leading-6 text-content-secondary">
                            ผู้แจ้งจะเห็นข้อความนี้ในการสนทนาและได้รับการแจ้งเตือน
                        </p>
                        <Textarea
                            ref={messageRef}
                            id="it-ticket-cancel-message"
                            rows={3}
                            required
                            maxLength={IT_TICKET_CANCEL_MESSAGE_MAX_LENGTH}
                            value={message}
                            disabled={loading}
                            aria-invalid={messageError}
                            aria-describedby={`${messageError ? "it-ticket-cancel-message-error " : ""}it-ticket-cancel-message-help it-ticket-cancel-message-limit`}
                            onChange={(event) => onMessageChange(event.target.value)}
                            className="mt-2 min-h-24 resize-y"
                        />
                        {messageError ? (
                            <p id="it-ticket-cancel-message-error" role="alert" className="mt-1 text-sm text-status-danger-strong">
                                กรุณาระบุเหตุผลก่อนยกเลิก Ticket
                            </p>
                        ) : null}
                        <p id="it-ticket-cancel-message-limit" className="mt-1 text-xs leading-5 tabular-nums text-content-secondary">
                            {message.length}/{IT_TICKET_CANCEL_MESSAGE_MAX_LENGTH} ตัวอักษร
                        </p>
                    </div>
                )}

                {stale ? (
                    <p role="alert" className="rounded-lg border border-status-warning-border bg-status-warning-surface px-3 py-2 text-sm text-status-warning-foreground">
                        Ticket นี้มีการเปลี่ยนแปลงแล้ว กรุณากลับไปตรวจสอบข้อมูลล่าสุดก่อนดำเนินการ
                    </p>
                ) : null}

                {loading ? (
                    <p role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-content-secondary">
                        <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
                        กำลังบันทึกการเปลี่ยนสถานะ
                    </p>
                ) : null}

                <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                    <Button
                        ref={cancelButtonRef}
                        type="button"
                        variant="outline"
                        disabled={loading}
                        onClick={() => {
                            setMessageRequested(false);
                            onClose();
                        }}
                        className="min-h-11 px-5"
                    >
                        กลับไปตรวจสอบ
                    </Button>
                    <Button
                        ref={confirmRef}
                        type="button"
                        variant={isClosing ? "default" : "destructive"}
                        disabled={disabled || loading || stale}
                        aria-busy={loading}
                        onClick={handleConfirm}
                        className="min-h-11 px-5"
                    >
                        {loading ? "กำลังดำเนินการ…" : `ยืนยัน${actionLabel}`}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
