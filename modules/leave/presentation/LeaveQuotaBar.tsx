import type { ReactElement } from "react";

/** Shows what is left. The text beside it says the same, so it is hidden from screen readers. */
export function LeaveQuotaBar({ remainingPercent }: { remainingPercent: number }): ReactElement {
    return (
        <div
            aria-hidden="true"
            data-slot="leave-quota-bar"
            className="h-1.5 overflow-hidden rounded-full bg-surface-muted"
        >
            <div
                className="h-full rounded-full bg-module-leave-solid"
                style={{ width: `${remainingPercent}%` }}
            />
        </div>
    );
}
