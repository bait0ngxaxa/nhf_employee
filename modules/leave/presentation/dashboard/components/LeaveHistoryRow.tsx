import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactElement, type ReactNode } from "react";

import { cn } from "@/lib/ui/utils";
import type { LeaveStatusValue } from "../../types";
import { LeaveStatusBadge } from "./LeaveStatusBadge";

/** One closed request: a summary, its status and a chevron. It opens its details in place. */
export function LeaveHistoryRow({
    summary,
    status,
    statusClassName,
    children,
}: {
    summary: ReactNode;
    status: LeaveStatusValue;
    /** A fixed width keeps the columns of all rows aligned, whatever the status says. */
    statusClassName?: string;
    children: ReactNode;
}): ReactElement {
    const [isOpen, setIsOpen] = useState(false);
    const [hasBeenOpened, setHasBeenOpened] = useState(false);
    const detailsId = useId();

    const toggle = (): void => {
        setIsOpen((current) => !current);
        setHasBeenOpened(true);
    };

    return (
        <li>
            <h3>
                <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={detailsId}
                    onClick={toggle}
                    className="grid min-h-18 w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 px-5 py-3 text-left @max-[18rem]:grid-cols-[minmax(0,1fr)_auto] @max-[18rem]:px-4 text-sm/6 outline-none transition-colors hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset @2xl:gap-x-4"
                >
                    {summary}{" "}
                    {/* On the narrowest phones a long status goes below, so the dates keep one line. */}
                    <span
                        className={cn(
                            "flex @max-[18rem]:col-start-1 @max-[18rem]:row-start-2 @max-[18rem]:mt-1",
                            statusClassName,
                        )}
                    >
                        <LeaveStatusBadge status={status} />
                    </span>
                    <ChevronDown
                        className={cn(
                            "size-4 text-content-muted transition-transform motion-reduce:transition-none @max-[18rem]:col-start-2 @max-[18rem]:row-start-1",
                            isOpen && "rotate-180",
                        )}
                        aria-hidden="true"
                    />
                </button>
            </h3>
            {/* Stays mounted once opened, so that a reason being typed survives closing the row. */}
            <div id={detailsId} hidden={!isOpen} className="space-y-4 px-5 pb-5 pt-1">
                {hasBeenOpened ? children : null}
            </div>
        </li>
    );
}

export function LeaveFact({ label, value }: { label: string; value: string }): ReactElement {
    return (
        <div className="min-w-0">
            <dt className="text-sm/6 text-content-muted">{label}</dt>
            <dd className="text-sm/6 text-content-heading [overflow-wrap:anywhere]">{value}</dd>
        </div>
    );
}

export function LeaveNote({
    label,
    text,
    tone = "neutral",
}: {
    label: string;
    text: string;
    tone?: "neutral" | "danger" | "info" | "warning";
}): ReactElement {
    const toneClassName = {
        neutral: "border-border-subtle bg-surface-subtle text-content-body",
        danger: "border-status-danger-border bg-status-danger-surface text-status-danger-heading",
        info: "border-brand-border-default bg-brand-surface text-brand-heading",
        warning: "border-status-warning-border bg-status-warning-surface text-status-warning-strong",
    }[tone];

    return (
        <p className={`rounded-lg border px-3 py-2 text-sm/6 ${toneClassName}`}>
            <span className="font-medium">{label}: </span>
            <span className="[overflow-wrap:anywhere]">{text}</span>
        </p>
    );
}
