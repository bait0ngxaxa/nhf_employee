import { useRef, useState, type FormEvent, type ReactElement, type Ref } from "react";
import type { ITTicketPriority } from "@prisma/client";

import { Button } from "@/components/ui/button";

import {
    IT_TICKET_PRIORITY_OPTIONS,
    type ITOperatorReferenceData,
    type ITOperatorTicket,
} from "../../contracts";
import { isTerminalITTicketStatus } from "../../domain/ticket-workflow";
import { formatITTicketDate, isITTicketPriority } from "./ticket-presentation";

const REASON_MAX_LENGTH = 500;
const FIELD_CLASS = "mt-1 h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-content-body outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60";

/** Choices the operator has not saved; an absent field follows the Ticket. */
export interface ITTicketTriageDraft {
    readonly priority?: ITTicketPriority;
    readonly reason?: string;
    readonly categoryId?: number | null;
    readonly assigneeUserId?: number | null;
}

export type ITTicketTriageChanges = Readonly<Record<string, string | number | null>>;

/**
 * The fields to send: whatever differs from the Ticket, plus the priority of an
 * untriaged Ticket because saving confirms it. `null` means nothing to send.
 */
export function getITTicketTriageChanges(
    ticket: ITOperatorTicket,
    draft: ITTicketTriageDraft,
): { readonly changes: ITTicketTriageChanges | null; readonly dirty: boolean; readonly reasonMissing: boolean } {
    const terminal = isTerminalITTicketStatus(ticket.status);
    const priority = draft.priority ?? ticket.priority;
    const reason = draft.reason?.trim() ?? "";
    const priorityChanged = !terminal && priority !== ticket.priority;
    const categoryChanged = draft.categoryId !== undefined
        && draft.categoryId !== (ticket.category?.id ?? null);
    const assigneeChanged = !terminal
        && draft.assigneeUserId !== undefined
        && draft.assigneeUserId !== (ticket.assignee?.userId ?? null);

    const changes: Record<string, string | number | null> = {};
    if (priorityChanged || (!terminal && !ticket.isTriaged)) changes.priority = priority;
    if (priorityChanged && reason !== "") changes.reason = reason;
    if (categoryChanged) changes.categoryId = draft.categoryId ?? null;
    if (assigneeChanged) changes.assigneeUserId = draft.assigneeUserId ?? null;
    return {
        changes: Object.keys(changes).length === 0 ? null : changes,
        dirty: priorityChanged || categoryChanged || assigneeChanged,
        reasonMissing: priorityChanged && reason === "",
    };
}

function toSelectedId(value: string): number | null {
    return value === "" ? null : Number(value);
}

export function ITTicketTriageForm({
    ticket,
    reference,
    draft,
    saved,
    disabled,
    headingRef,
    onDraftChange,
    onSave,
}: {
    readonly ticket: ITOperatorTicket;
    readonly reference: ITOperatorReferenceData | null;
    readonly draft: ITTicketTriageDraft;
    /** The draft is stored and only waits for the refreshed Ticket. */
    readonly saved: boolean;
    readonly disabled: boolean;
    readonly headingRef: Ref<HTMLHeadingElement>;
    readonly onDraftChange: (draft: ITTicketTriageDraft) => void;
    readonly onSave: (changes: ITTicketTriageChanges, trigger: HTMLButtonElement | null) => void;
}): ReactElement {
    const [reasonRequested, setReasonRequested] = useState(false);
    const reasonRef = useRef<HTMLTextAreaElement>(null);
    const saveRef = useRef<HTMLButtonElement>(null);
    const terminal = isTerminalITTicketStatus(ticket.status);
    const { changes, dirty, reasonMissing } = getITTicketTriageChanges(ticket, draft);
    const priority = terminal ? ticket.priority : draft.priority ?? ticket.priority;
    const priorityChanged = priority !== ticket.priority;
    const reason = draft.reason ?? "";
    const reasonError = reasonRequested && reasonMissing;
    const assigneeUserId = terminal || draft.assigneeUserId === undefined
        ? ticket.assignee?.userId ?? null
        : draft.assigneeUserId;
    const categoryId = draft.categoryId === undefined ? ticket.category?.id ?? null : draft.categoryId;

    const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault();
        if (disabled || changes === null) return;
        if (reasonMissing) {
            setReasonRequested(true);
            reasonRef.current?.focus();
            return;
        }
        setReasonRequested(false);
        onSave(changes, saveRef.current);
    };

    return (
        <form
            noValidate
            aria-labelledby="it-ticket-triage-heading"
            data-navigation-dirty={dirty && !saved}
            onSubmit={handleSubmit}
            className="space-y-4 rounded-xl border border-border-neutral bg-surface-raised p-4 md:p-5"
        >
            <div className="space-y-1">
                <h2
                    ref={headingRef}
                    id="it-ticket-triage-heading"
                    tabIndex={-1}
                    className="rounded-sm text-base font-semibold text-content-heading outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                    ประเมินและมอบหมาย
                </h2>
                {ticket.isTriaged ? (
                    <p className="text-sm leading-6 text-content-secondary">
                        ประเมินแล้วโดย {ticket.triagedBy?.displayName ?? "ไม่ระบุชื่อ"}
                        {ticket.triagedAt ? ` · ${formatITTicketDate(ticket.triagedAt)}` : ""}
                    </p>
                ) : terminal ? null : (
                    <p className="text-sm font-medium leading-6 text-status-warning-strong">
                        ยังไม่ประเมิน — เมื่อบันทึก จะถือว่ายืนยัน Priority นี้
                    </p>
                )}
                {terminal ? (
                    <p className="text-sm leading-6 text-content-secondary">
                        Ticket สิ้นสุดแล้ว แก้ไขได้เฉพาะหมวดหมู่เพื่อให้รายงานถูกต้อง
                    </p>
                ) : null}
            </div>

            <label className="block text-sm font-medium text-content-secondary">
                Priority
                <select
                    className={FIELD_CLASS}
                    value={priority}
                    disabled={disabled || terminal}
                    onChange={(event) => {
                        if (!isITTicketPriority(event.target.value)) return;
                        setReasonRequested(false);
                        onDraftChange({ ...draft, priority: event.target.value });
                    }}
                >
                    {IT_TICKET_PRIORITY_OPTIONS.map(({ value, label }) => (
                        <option key={value} value={value}>{label}</option>
                    ))}
                </select>
            </label>
            {priorityChanged ? (
                <div>
                    <label htmlFor="it-ticket-priority-reason" className="block text-sm font-medium text-content-secondary">
                        เหตุผลที่เปลี่ยน Priority
                    </label>
                    <textarea
                        ref={reasonRef}
                        id="it-ticket-priority-reason"
                        rows={3}
                        required
                        maxLength={REASON_MAX_LENGTH}
                        value={reason}
                        disabled={disabled}
                        aria-invalid={reasonError}
                        aria-describedby={`${reasonError ? "it-ticket-priority-reason-error " : ""}it-ticket-priority-reason-help`}
                        onChange={(event) => onDraftChange({ ...draft, reason: event.target.value })}
                        className={`${FIELD_CLASS} h-auto min-h-20 resize-y py-2 leading-6 aria-invalid:border-destructive`}
                    />
                    {reasonError ? (
                        <p id="it-ticket-priority-reason-error" role="alert" className="mt-1 text-sm text-status-danger-strong">
                            กรุณาระบุเหตุผลที่เปลี่ยน Priority ก่อนบันทึก
                        </p>
                    ) : null}
                    <p id="it-ticket-priority-reason-help" className="mt-1 text-xs leading-5 tabular-nums text-content-secondary">
                        {reason.length}/{REASON_MAX_LENGTH} ตัวอักษร
                    </p>
                </div>
            ) : null}

            <div>
                <label className="block text-sm font-medium text-content-secondary">
                    หมวดหมู่
                    <select
                        className={FIELD_CLASS}
                        disabled={disabled}
                        value={categoryId ?? ""}
                        onChange={(event) => onDraftChange({
                            ...draft,
                            categoryId: toSelectedId(event.target.value),
                        })}
                    >
                        <option value="">ไม่จัดหมวดหมู่</option>
                        {ticket.category && !reference?.categories.some(({ id }) => id === ticket.category?.id) ? (
                            <option value={ticket.category.id}>
                                {ticket.category.name}{ticket.category.isActive ? "" : " · ปิดใช้งานแล้ว"}
                            </option>
                        ) : null}
                        {reference?.categories.map((category) => (
                            <option key={category.id} value={category.id}>{category.name}</option>
                        ))}
                    </select>
                </label>
                {reference?.categories.length === 0 ? (
                    <p className="mt-1 text-xs leading-5 text-content-secondary">
                        ยังไม่มีหมวดหมู่ที่เปิดใช้งาน คุณยังบันทึก Ticket แบบไม่จัดหมวดหมู่ได้
                    </p>
                ) : null}
            </div>

            <label className="block text-sm font-medium text-content-secondary">
                ผู้รับผิดชอบ
                <select
                    className={FIELD_CLASS}
                    disabled={disabled || terminal}
                    value={assigneeUserId ?? ""}
                    onChange={(event) => onDraftChange({
                        ...draft,
                        assigneeUserId: toSelectedId(event.target.value),
                    })}
                >
                    <option value="">ยังไม่มีผู้รับผิดชอบ</option>
                    {ticket.assignee && !reference?.assignableOperators.some(
                        ({ userId }) => userId === ticket.assignee?.userId,
                    ) ? (
                        <option value={ticket.assignee.userId}>
                            {ticket.assignee.displayName} · ผู้รับผิดชอบปัจจุบัน
                        </option>
                    ) : null}
                    {reference?.assignableOperators.map((operator) => (
                        <option key={operator.userId} value={operator.userId}>{operator.displayName}</option>
                    ))}
                </select>
            </label>

            <Button ref={saveRef} type="submit" variant="outline" disabled={disabled || changes === null} className="w-full">
                บันทึก
            </Button>
        </form>
    );
}
