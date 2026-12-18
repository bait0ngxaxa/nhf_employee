import type { ReactElement } from "react";
import type { ITTicketPriority, ITTicketStatus } from "@prisma/client";

import { IT_TICKET_PRIORITY_LABELS, IT_TICKET_STATUS_LABELS } from "../contracts";
import {
    IT_TICKET_PRIORITY_STYLES,
    IT_TICKET_STATUS_STYLES,
} from "./dashboard/ticket-presentation";

/**
 * Fixed-vocabulary chips never wrap: they are identity tokens read at a
 * glance, so the surrounding layout (table scroll, flex-wrap rows) adapts.
 */
const CHIP_BASE_CLASS = "inline-flex min-h-7 w-fit shrink-0 items-center whitespace-nowrap rounded-full py-1 text-xs font-semibold";

export function ITTicketStatusBadge({ status }: { readonly status: ITTicketStatus }): ReactElement {
    return (
        <span className={`${CHIP_BASE_CLASS} px-3 ${IT_TICKET_STATUS_STYLES[status]}`}>
            {IT_TICKET_STATUS_LABELS[status]}
        </span>
    );
}

export function ITTicketPriorityBadge({ priority }: { readonly priority: ITTicketPriority }): ReactElement {
    return (
        <span className={`${CHIP_BASE_CLASS} px-2.5 ${IT_TICKET_PRIORITY_STYLES[priority]}`}>
            {IT_TICKET_PRIORITY_LABELS[priority]}
        </span>
    );
}
