import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ITTicketPriority, ITTicketStatus } from "@prisma/client";

import { IT_TICKET_PRIORITY_LABELS, IT_TICKET_STATUS_LABELS } from "../../contracts";
import { ITTicketPriorityBadge, ITTicketStatusBadge } from "../ITTicketBadges";
import { IT_TICKET_PRIORITY_STYLES, IT_TICKET_STATUS_STYLES } from "./ticket-presentation";

const STATUSES = Object.keys(IT_TICKET_STATUS_LABELS) as ITTicketStatus[];
const PRIORITIES = Object.keys(IT_TICKET_PRIORITY_LABELS) as ITTicketPriority[];

function expectStyleClasses(element: HTMLElement, styles: string): void {
    for (const className of styles.split(/\s+/).filter(Boolean)) {
        expect(element).toHaveClass(className);
    }
}

describe("IT ticket badges", () => {
    afterEach(cleanup);

    it.each(STATUSES)("renders the %s status as a single-line chip", (status) => {
        render(<ITTicketStatusBadge status={status} />);

        const chip = screen.getByText(IT_TICKET_STATUS_LABELS[status]);
        expect(chip).toHaveClass("whitespace-nowrap", "shrink-0", "w-fit");
        expectStyleClasses(chip, IT_TICKET_STATUS_STYLES[status]);
    });

    it.each(PRIORITIES)("renders the %s priority as a single-line chip", (priority) => {
        render(<ITTicketPriorityBadge priority={priority} />);

        const chip = screen.getByText(IT_TICKET_PRIORITY_LABELS[priority]);
        expect(chip).toHaveClass("whitespace-nowrap", "shrink-0", "w-fit");
        expectStyleClasses(chip, IT_TICKET_PRIORITY_STYLES[priority]);
    });

    it("keeps the longest Thai labels intact", () => {
        render(
            <>
                <ITTicketStatusBadge status="WAITING_REQUESTER" />
                <ITTicketPriorityBadge priority="P0" />
            </>,
        );

        expect(screen.getByText("รอข้อมูลจากผู้แจ้ง")).toBeInTheDocument();
        expect(screen.getByText(IT_TICKET_PRIORITY_LABELS.P0)).toBeInTheDocument();
    });
});
