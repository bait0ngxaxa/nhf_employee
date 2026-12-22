import { useRef, useState } from "react";
import { toast } from "sonner";

import { withAuthMutationHeaders } from "@/lib/auth/mutation-headers";
import { API_ROUTES } from "@/lib/ssot/routes";

import type { ITOperatorTicket } from "../../contracts";
import { parseITOperatorTicketMutationSnapshot, readITOperatorError } from "./ticket-presentation";

const AMBIGUOUS_CLAIM_MESSAGE = "ยืนยันผลการรับงานไม่ได้ กำลังโหลดคิวล่าสุด";

export interface ITTicketClaimState {
    readonly claimingTicketId: number | null;
    /** The server refused this account; it stays refused until the page reloads. */
    readonly denied: boolean;
    readonly claim: (ticket: ITOperatorTicket) => void;
}

/** Claims one queue Ticket at a time; every settled result reports itself through a toast. */
export function useITTicketClaim(onSettled: (result: { readonly reload: boolean }) => void): ITTicketClaimState {
    const [claimingTicketId, setClaimingTicketId] = useState<number | null>(null);
    const [denied, setDenied] = useState(false);
    const inFlightRef = useRef(false);

    const submit = async (ticket: ITOperatorTicket): Promise<{ readonly reload: boolean }> => {
        try {
            const response = await fetch(
                API_ROUTES.itOperatorTickets.claimById(ticket.id),
                withAuthMutationHeaders({
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ expectedVersion: ticket.version }),
                }),
            );
            const payload: unknown = await response.json().catch(() => null);
            if (response.ok) {
                if (parseITOperatorTicketMutationSnapshot(payload)?.ticket.id === ticket.id) {
                    toast.success(`รับงาน #${ticket.id} แล้ว`);
                } else {
                    toast.error(AMBIGUOUS_CLAIM_MESSAGE);
                }
                return { reload: true };
            }
            if (response.status >= 500) {
                toast.error(AMBIGUOUS_CLAIM_MESSAGE);
                return { reload: true };
            }
            toast.error(readITOperatorError(payload, response.status, "update"));
            if (response.status === 403) setDenied(true);
            return { reload: response.status !== 401 && response.status !== 403 };
        } catch {
            toast.error(AMBIGUOUS_CLAIM_MESSAGE);
            return { reload: true };
        }
    };

    const claim = async (ticket: ITOperatorTicket): Promise<void> => {
        if (inFlightRef.current || denied) return;
        inFlightRef.current = true;
        setClaimingTicketId(ticket.id);
        const result = await submit(ticket);
        inFlightRef.current = false;
        setClaimingTicketId(null);
        onSettled(result);
    };

    return { claimingTicketId, denied, claim: (ticket) => void claim(ticket) };
}
