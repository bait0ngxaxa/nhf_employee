import type { ReactElement, ReactNode, Ref } from "react";
import type { ITTicketStatus } from "@prisma/client";

import { Button } from "@/components/ui/button";

import {
    getITTicketAutoCloseAt,
    IT_TICKET_STATUS_LABELS,
    type ITOperatorTicket,
} from "../../contracts";
import { getAllowedITTicketTransitions } from "../../domain/ticket-workflow";
import { WordSafeName } from "../WordSafeName";
import { formatITTicketDate, getITTicketRequesterMessageLabel } from "./ticket-presentation";

const TRANSITION_LABELS: Readonly<Partial<Record<ITTicketStatus, string>>> = {
    RESOLVED: "ทำเครื่องหมายว่าแก้ไขแล้ว",
    CLOSED: "ปิดงาน",
};

function getTransitionLabel(from: ITTicketStatus, to: ITTicketStatus): string {
    if (to === "IN_PROGRESS") {
        if (from === "RESOLVED") return "เปิดงานอีกครั้ง";
        return from === "WAITING_REQUESTER" ? "กลับมาดำเนินการ" : "เริ่มดำเนินการ";
    }
    return TRANSITION_LABELS[to] ?? IT_TICKET_STATUS_LABELS[to];
}

function describeAutomaticClosure(resolvedAt: string | null, nowMs: number): string {
    const closesAt = resolvedAt === null ? null : getITTicketAutoCloseAt(new Date(resolvedAt));
    return closesAt !== null && nowMs < closesAt.getTime()
        ? `แก้ไขแล้ว ระบบจะปิดงานเองหลัง ${formatITTicketDate(closesAt.toISOString())} ถ้าผู้แจ้งไม่แจ้งกลับ`
        : "แก้ไขแล้ว ครบกำหนดแล้ว ระบบจะปิดงานในรอบถัดไป";
}

function describeNextStep(
    { status, assignee, needsAssignee, latestRequesterMessage, resolvedAt }: ITOperatorTicket,
    nowMs: number,
): ReactNode {
    const assigneeGone = needsAssignee && assignee !== null
        ? <><WordSafeName value={assignee.displayName} /> ดูแลงานนี้ต่อไม่ได้แล้ว กรุณารับงานหรือมอบหมายใหม่</>
        : null;
    switch (status) {
        case "OPEN":
            return assigneeGone ?? (assignee === null
                ? "ยังไม่มีผู้รับผิดชอบ"
                : <>มอบหมายให้ <WordSafeName value={assignee.displayName} /> แล้ว ยังไม่เริ่มดำเนินการ</>);
        case "IN_PROGRESS":
            return assigneeGone ?? (assignee === null
                ? "กำลังดำเนินการ แต่ยังไม่มีผู้รับผิดชอบ"
                : <><WordSafeName value={assignee.displayName} /> กำลังดำเนินการ</>);
        case "WAITING_REQUESTER":
            // A reply resumes the Ticket by itself; an unanswered one here predates that rule.
            return (
                <>
                    {latestRequesterMessage === null
                        ? "รอผู้แจ้งตอบกลับ เมื่อผู้แจ้งส่งข้อความ งานจะกลับมาดำเนินการเอง"
                        : "ผู้แจ้งตอบแล้ว ให้กด “กลับมาดำเนินการ”"}
                    {assigneeGone ? <span className="mt-1 block">{assigneeGone}</span> : null}
                </>
            );
        case "RESOLVED":
            return describeAutomaticClosure(resolvedAt, nowMs);
        case "CLOSED":
        case "CANCELLED":
            return "Ticket นี้สิ้นสุดแล้ว";
    }
}

interface NextStepAction {
    readonly key: string;
    readonly label: string;
    readonly run: (trigger: HTMLButtonElement) => void;
}

export function ITTicketNextStep({
    ticket,
    loadedAtMs,
    canComment,
    disabled,
    headingRef,
    onClaim,
    onTransition,
    onAsk,
}: {
    readonly ticket: ITOperatorTicket;
    /** The clock for "due" texts; render itself never reads the time. */
    readonly loadedAtMs: number;
    readonly canComment: boolean;
    readonly disabled: boolean;
    readonly headingRef: Ref<HTMLHeadingElement>;
    readonly onClaim: (trigger: HTMLButtonElement) => void;
    readonly onTransition: (targetStatus: ITTicketStatus, trigger: HTMLButtonElement) => void;
    /** Moves focus to the reply box; asking itself happens there. */
    readonly onAsk: () => void;
}): ReactElement {
    const allowed = getAllowedITTicketTransitions(ticket.status);
    // An assignee must be able to answer the requester, so claiming needs comment ALL too.
    const canClaim = canComment && ticket.needsAssignee;
    const claimStarts = canClaim && ticket.status === "OPEN";

    const claim: NextStepAction | null = canClaim ? {
        key: "claim",
        label: claimStarts ? "รับงานและเริ่มดำเนินการ" : "รับงาน",
        run: onClaim,
    } : null;
    // Closing by hand comes first; reopening is the exception.
    const transitions = allowed
        .filter((status) => status !== "WAITING_REQUESTER" && status !== "CANCELLED"
            && !(claimStarts && status === "IN_PROGRESS"))
        .sort((left, right) => Number(right === "CLOSED") - Number(left === "CLOSED"))
        .map((status): NextStepAction => ({
            key: status,
            label: getTransitionLabel(ticket.status, status),
            run: (trigger) => onTransition(status, trigger),
        }));
    // Work that waits on the requester continues with the answer, whoever owns it.
    const actions = [
        ...(ticket.status === "WAITING_REQUESTER" ? transitions : []),
        ...(claim ? [claim] : []),
        ...(ticket.status === "WAITING_REQUESTER" ? [] : transitions),
    ];

    // While IT waits for an answer, or for the automatic closure, nothing is expected of the operator.
    const hasPrimary = ticket.status !== "RESOLVED"
        && (ticket.status !== "WAITING_REQUESTER" || ticket.latestRequesterMessage !== null);

    const canWait = allowed.includes("WAITING_REQUESTER");
    const canCancel = allowed.includes("CANCELLED");
    const needsComment = [
        ...(ticket.needsAssignee ? ["รับงาน"] : []),
        ...(canWait ? ["ถามผู้แจ้ง"] : []),
        ...(canCancel ? ["ยกเลิก Ticket"] : []),
    ];

    return (
        <section aria-labelledby="it-ticket-next-step-heading" className="space-y-3 rounded-xl border border-brand-border-strong bg-brand-surface p-4 md:p-5">
            <div className="space-y-1">
                <h2
                    ref={headingRef}
                    id="it-ticket-next-step-heading"
                    tabIndex={-1}
                    className="rounded-sm text-base font-semibold text-content-heading outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                    ขั้นต่อไป
                </h2>
                <p className="text-sm leading-6 text-content-body">{describeNextStep(ticket, loadedAtMs)}</p>
                {ticket.latestRequesterMessage ? (
                    <p className="text-sm font-semibold leading-6 text-status-info-strong">
                        {getITTicketRequesterMessageLabel(ticket.latestRequesterMessage)}
                        {" · "}
                        <time dateTime={ticket.latestRequesterMessage.createdAt} className="whitespace-nowrap">
                            {formatITTicketDate(ticket.latestRequesterMessage.createdAt)}
                        </time>
                    </p>
                ) : null}
            </div>
            {actions.length > 0 ? (
                <div className="grid gap-2">
                    {/* Keyed by action: focus never carries over to a different command. */}
                    {actions.map((action, index) => (
                        <Button
                            key={action.key}
                            type="button"
                            variant={hasPrimary && index === 0 ? "default" : "outline"}
                            disabled={disabled}
                            onClick={(event) => action.run(event.currentTarget)}
                            className="h-auto min-h-11 whitespace-normal"
                        >
                            {action.label}
                        </Button>
                    ))}
                    {canWait && canComment ? (
                        <Button type="button" variant="outline" disabled={disabled} onClick={onAsk}>
                            ถามผู้แจ้ง
                        </Button>
                    ) : null}
                </div>
            ) : null}
            {!canComment && needsComment.length > 0 ? (
                <p className="text-xs leading-5 text-content-secondary">
                    บัญชีนี้ไม่มีสิทธิ์ตอบกลับ จึงใช้ {needsComment.join(", ")} ไม่ได้
                </p>
            ) : null}
            {canCancel && canComment ? (
                <div className="border-t border-brand-border-default pt-2">
                    <Button
                        type="button"
                        variant="ghost"
                        disabled={disabled}
                        onClick={(event) => onTransition("CANCELLED", event.currentTarget)}
                        className="w-full text-status-danger-strong hover:bg-status-danger-surface hover:text-status-danger-strong"
                    >
                        ยกเลิก Ticket
                    </Button>
                </div>
            ) : null}
        </section>
    );
}
