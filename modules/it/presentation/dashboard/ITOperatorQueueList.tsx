import { useId, type ReactElement } from "react";
import Link from "next/link";
import type { ITTicketPriority, ITTicketStatus } from "@prisma/client";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

import { IT_TICKET_TYPE_LABELS, usesITOperatorQueueHistoryOrder, type ITOperatorTicket } from "../../contracts";
import { IT_TICKET_ACTIONABLE_STATUSES, isActiveWorkITTicketStatus } from "../../domain/ticket-workflow";
import { ITTicketPriorityBadge, ITTicketStatusBadge } from "../ITTicketBadges";
import { WordSafeName } from "../WordSafeName";
import { buildITOperatorQueueTicketHref, type ITOperatorQueueFilters } from "./operator-queue-url";
import { findITOperatorQueueView, type ITOperatorQueueViewId } from "./operator-queue-views";
import {
    formatITTicketDate,
    formatITTicketDay,
    formatITTicketElapsed,
    getITTicketRequesterMessageLabel,
} from "./ticket-presentation";

interface TicketGroup {
    /** `null` for the history: one list in time order, where each row shows its own priority. */
    readonly priority: ITTicketPriority | null;
    readonly tickets: readonly ITOperatorTicket[];
}

/** Groups by priority in the order the server returned them. */
function groupByPriority(tickets: readonly ITOperatorTicket[]): readonly TicketGroup[] {
    const groups = new Map<ITTicketPriority, ITOperatorTicket[]>();
    for (const ticket of tickets) {
        const group = groups.get(ticket.priority);
        if (group) group.push(ticket);
        else groups.set(ticket.priority, [ticket]);
    }
    return Array.from(groups, ([priority, grouped]) => ({ priority, tickets: grouped }));
}

function getTimeHeading(viewId: ITOperatorQueueViewId | null): string {
    if (viewId === null) return "เวลา";
    if (viewId === "awaitingClosure") return "แก้ไขมาแล้ว";
    return viewId === "history" ? "อัปเดตล่าสุด" : "ค้างมา";
}

interface TicketTimeProps {
    readonly ticket: ITOperatorTicket;
    readonly viewId: ITOperatorQueueViewId | null;
    readonly nowMs: number;
}

function TicketTime({ ticket, viewId, nowMs }: TicketTimeProps): ReactElement {
    const elapsedSince = viewId === "awaitingClosure"
        ? ticket.resolvedAt ?? ""
        : viewId !== "history" && isActiveWorkITTicketStatus(ticket.status) ? ticket.createdAt : null;
    const value = elapsedSince ?? ticket.updatedAt;
    const text = elapsedSince === null ? formatITTicketDay(value) : formatITTicketElapsed(value, nowMs);
    const time = Number.isNaN(Date.parse(value))
        ? <span className="whitespace-nowrap">{text}</span>
        : <time dateTime={value} title={formatITTicketDate(value)} className="whitespace-nowrap">{text}</time>;
    if (viewId !== null) return time;
    // Mixed statuses share one column, so each value says what it measures.
    return <><span className="whitespace-nowrap">{elapsedSince === null ? "อัปเดต" : "ค้างมา"}</span> {time}</>;
}

function TicketAssignee({ ticket }: { readonly ticket: ITOperatorTicket }): ReactElement {
    if (ticket.assignee === null) {
        return <span className="whitespace-nowrap font-medium text-status-warning-strong">ยังไม่มีผู้รับผิดชอบ</span>;
    }
    return (
        <>
            <WordSafeName value={ticket.assignee.displayName} />
            {ticket.needsAssignee
                ? <p className="whitespace-nowrap text-xs font-semibold text-status-warning-strong">ดูแลงานต่อไม่ได้แล้ว</p>
                : null}
        </>
    );
}

/** Informational, so it does not look like the untriaged warning beside it. */
function RequesterMessageNotice({ ticket }: { readonly ticket: ITOperatorTicket }): ReactElement | null {
    const message = ticket.latestRequesterMessage;
    return message === null ? null : (
        <p title={formatITTicketDate(message.createdAt)} className="whitespace-nowrap text-xs font-semibold text-status-info-strong">
            {getITTicketRequesterMessageLabel(message)}
        </p>
    );
}

function UntriagedNotice({ ticket }: { readonly ticket: ITOperatorTicket }): ReactElement | null {
    return ticket.isTriaged || !isActiveWorkITTicketStatus(ticket.status)
        ? null
        : <p className="whitespace-nowrap text-xs font-semibold text-status-warning-strong">ยังไม่ประเมิน Priority</p>;
}

function TicketCategory({ ticket }: { readonly ticket: ITOperatorTicket }): ReactElement | null {
    return ticket.category === null ? null : (
        <>
            {ticket.category.name}
            {!ticket.category.isActive ? <span className="whitespace-nowrap"> (ปิดใช้งาน)</span> : null}
        </>
    );
}

function TicketRequester({ ticket }: { readonly ticket: ITOperatorTicket }): ReactElement {
    return (
        <>
            #{ticket.id} · <WordSafeName value={ticket.requester.displayName} />
            {" · "}{ticket.requester.departmentNameSnapshot ?? "ไม่ระบุแผนก"}
        </>
    );
}

export interface ITOperatorQueueClaim {
    readonly claimingTicketId: number | null;
    readonly disabled: boolean;
    readonly onClaim: (ticket: ITOperatorTicket) => void;
}

function isClaimable(ticket: ITOperatorTicket): boolean {
    return ticket.needsAssignee
        && (IT_TICKET_ACTIONABLE_STATUSES as readonly ITTicketStatus[]).includes(ticket.status);
}

/** `relative` keeps the button above the title link's pseudo-element in a card. */
function ClaimButton({ ticket, claim, className }: {
    readonly ticket: ITOperatorTicket;
    readonly claim: ITOperatorQueueClaim;
    readonly className?: string;
}): ReactElement {
    const pending = claim.claimingTicketId === ticket.id;
    return (
        <Button
            type="button"
            variant="outline"
            aria-label={`รับงาน #${ticket.id} ${ticket.title}`}
            aria-busy={pending}
            disabled={claim.disabled}
            onClick={() => claim.onClaim(ticket)}
            className={`relative min-h-11 ${className ?? ""}`}
        >
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            รับงาน
        </Button>
    );
}

/** The pseudo-element extends the target over the whole cell or card. */
const TITLE_LINK_CLASS = "block font-semibold text-content-heading underline-offset-4 outline-none [overflow-wrap:anywhere] after:absolute after:inset-0 hover:underline focus-visible:after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring";

export function ITOperatorQueueList({ tickets, filters, nowMs, claim }: {
    readonly tickets: readonly ITOperatorTicket[];
    /** The filters these Tickets were loaded with. */
    readonly filters: ITOperatorQueueFilters;
    readonly nowMs: number;
    /** Present only for an operator who can claim Tickets. */
    readonly claim?: ITOperatorQueueClaim;
}): ReactElement {
    const headingId = useId();
    const groups: readonly TicketGroup[] = usesITOperatorQueueHistoryOrder(filters.status)
        ? [{ priority: null, tickets }]
        : groupByPriority(tickets);
    const viewId = findITOperatorQueueView(filters)?.id ?? null;
    const timeHeading = getTimeHeading(viewId);

    return (
        <div className="@container">
            <Card className="hidden overflow-hidden py-0 @3xl:block">
                <CardContent className="overflow-x-auto px-0">
                    <table className="w-full border-collapse text-left text-sm">
                        <thead className="border-b border-border-neutral-default text-xs text-content-secondary">
                            <tr>
                                <th scope="col" className="w-full whitespace-nowrap px-4 py-1.5 font-semibold">Ticket</th>
                                <th scope="col" className="whitespace-nowrap px-3 py-1.5 font-semibold">สถานะ</th>
                                <th scope="col" className="whitespace-nowrap px-3 py-1.5 font-semibold">ผู้รับผิดชอบ</th>
                                <th scope="col" className="whitespace-nowrap px-3 py-1.5 pr-4 font-semibold">{timeHeading}</th>
                                {claim ? <th scope="col" className="whitespace-nowrap px-3 py-1.5 pr-4 font-semibold">ทำต่อ</th> : null}
                            </tr>
                        </thead>
                        {groups.map((group) => (
                            <tbody key={group.priority ?? "history"} className="border-b border-border-neutral-default last:border-b-0">
                                {group.priority === null ? null : (
                                    <tr className="bg-surface-subtle">
                                        <th scope="rowgroup" colSpan={claim ? 5 : 4} className="px-4 py-1 font-normal">
                                            <ITTicketPriorityBadge priority={group.priority} />
                                        </th>
                                    </tr>
                                )}
                                {group.tickets.map((ticket) => (
                                    <tr key={ticket.id} className="border-t border-border-neutral-default align-top hover:bg-surface-subtle">
                                        <td className="relative break-words px-4 py-2">
                                            <Link href={buildITOperatorQueueTicketHref(ticket.id, filters)} prefetch={false} className={`${TITLE_LINK_CLASS} min-w-48 leading-5`}>
                                                {ticket.title}
                                            </Link>
                                            <p className="text-xs leading-5 text-content-secondary">
                                                <TicketRequester ticket={ticket} /> · {IT_TICKET_TYPE_LABELS[ticket.type]}
                                                {ticket.category !== null ? <> · <TicketCategory ticket={ticket} /></> : null}
                                            </p>
                                        </td>
                                        <td className="space-y-1 px-3 py-2">
                                            <ITTicketStatusBadge status={ticket.status} />
                                            {group.priority === null ? <div><ITTicketPriorityBadge priority={ticket.priority} /></div> : null}
                                            <RequesterMessageNotice ticket={ticket} />
                                            <UntriagedNotice ticket={ticket} />
                                        </td>
                                        <td className="min-w-36 break-words px-3 py-2 text-content-body"><TicketAssignee ticket={ticket} /></td>
                                        <td className="px-3 py-2 pr-4 tabular-nums text-content-body">
                                            <TicketTime ticket={ticket} viewId={viewId} nowMs={nowMs} />
                                        </td>
                                        {claim ? (
                                            <td className="px-3 py-2 pr-4">
                                                {isClaimable(ticket) ? <ClaimButton ticket={ticket} claim={claim} /> : null}
                                            </td>
                                        ) : null}
                                    </tr>
                                ))}
                            </tbody>
                        ))}
                    </table>
                </CardContent>
            </Card>

            <div className="space-y-5 @3xl:hidden">
                {groups.map((group) => (
                    <section key={group.priority ?? "history"} aria-labelledby={group.priority === null ? undefined : `${headingId}-${group.priority}`}>
                        {group.priority === null ? null : (
                            <h3 id={`${headingId}-${group.priority}`} className="mb-2"><ITTicketPriorityBadge priority={group.priority} /></h3>
                        )}
                        <ul className="space-y-3">
                            {group.tickets.map((ticket) => (
                                <li key={ticket.id} className="relative rounded-xl border border-border-neutral-default bg-surface-raised p-4 hover:bg-surface-subtle">
                                    <Link href={buildITOperatorQueueTicketHref(ticket.id, filters)} prefetch={false} className={`${TITLE_LINK_CLASS} leading-6`}>
                                        {ticket.title}
                                    </Link>
                                    <p className="mt-0.5 text-sm leading-6 text-content-secondary"><TicketRequester ticket={ticket} /></p>
                                    <p className="text-sm leading-6 text-content-secondary">
                                        {IT_TICKET_TYPE_LABELS[ticket.type]}
                                        {ticket.category !== null ? <> · <TicketCategory ticket={ticket} /></> : null}
                                    </p>
                                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                                        <ITTicketStatusBadge status={ticket.status} />
                                        {group.priority === null ? <ITTicketPriorityBadge priority={ticket.priority} /> : null}
                                        <RequesterMessageNotice ticket={ticket} />
                                        <UntriagedNotice ticket={ticket} />
                                    </div>
                                    <dl className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-2 text-sm">
                                        <div className="min-w-0">
                                            <dt className="text-xs text-content-secondary">ผู้รับผิดชอบ</dt>
                                            <dd className="text-content-body"><TicketAssignee ticket={ticket} /></dd>
                                        </div>
                                        <div>
                                            <dt className="text-xs text-content-secondary">{timeHeading}</dt>
                                            <dd className="tabular-nums text-content-body">
                                                <TicketTime ticket={ticket} viewId={viewId} nowMs={nowMs} />
                                            </dd>
                                        </div>
                                    </dl>
                                    {claim && isClaimable(ticket)
                                        ? <ClaimButton ticket={ticket} claim={claim} className="mt-3 w-full" />
                                        : null}
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}
            </div>
        </div>
    );
}
