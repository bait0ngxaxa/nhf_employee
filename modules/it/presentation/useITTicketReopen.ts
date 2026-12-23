import { useEffect, useRef, useState, type RefObject } from "react";

/** The resolution on screen: what a requester would reopen, judged at the load time. */
export interface ITTicketResolution {
    readonly resolvedAt: string | null;
    readonly loadedAtMs: number;
}

type ReopenView = "OPEN" | "CLOSED" | "SENT";

/**
 * The reopen form of one resolution. A Ticket that is resolved again starts over,
 * so neither an open form nor a sent message carries over to the next resolution.
 */
export function useITTicketReopen(resolvedAt: string | null): {
    readonly formOpen: boolean;
    /** The requester closed the form; its text waits for the next opening. */
    readonly formClosed: boolean;
    /** A confirmed message reopened this resolution, even if the Ticket has not reloaded yet. */
    readonly sent: boolean;
    readonly fieldRef: RefObject<HTMLTextAreaElement | null>;
    readonly buttonRef: RefObject<HTMLButtonElement | null>;
    readonly openForm: () => void;
    readonly closeForm: () => void;
    readonly finish: (replayed: boolean) => void;
} {
    const [state, setState] = useState<{
        readonly resolvedAt: string | null;
        readonly view: ReopenView;
    } | null>(null);
    const fieldRef = useRef<HTMLTextAreaElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const view = state?.resolvedAt === resolvedAt ? state.view : null;

    useEffect(() => {
        const field = fieldRef.current;
        if (view === "OPEN" && field) {
            field.focus();
            field.setSelectionRange(field.value.length, field.value.length);
        }
        if (view === "CLOSED") buttonRef.current?.focus();
    }, [view]);

    return {
        formOpen: view === "OPEN",
        formClosed: view === "CLOSED",
        sent: view === "SENT",
        fieldRef,
        buttonRef,
        openForm: () => setState({ resolvedAt, view: "OPEN" }),
        closeForm: () => setState({ resolvedAt, view: "CLOSED" }),
        // A replayed message may belong to an earlier resolution than the one on screen.
        finish: (replayed) => setState(replayed ? null : { resolvedAt, view: "SENT" }),
    };
}
