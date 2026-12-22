import type { ReactElement } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/ui/utils";

import type { ITOperatorQueueViewCounts } from "../../contracts";
import {
    IT_OPERATOR_QUEUE_VIEWS,
    type ITOperatorQueueView,
    type ITOperatorQueueViewId,
} from "./operator-queue-views";

export function ITOperatorQueueViews({ selectedId, counts, onSelect }: {
    readonly selectedId: ITOperatorQueueViewId | null;
    /** Last known counts, or `null` before the first load. */
    readonly counts: ITOperatorQueueViewCounts | null;
    readonly onSelect: (view: ITOperatorQueueView) => void;
}): ReactElement {
    return (
        <div role="group" aria-label="มุมมองคิว Ticket" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {IT_OPERATOR_QUEUE_VIEWS.map((view) => {
                const selected = view.id === selectedId;
                const count = view.countKey === null || counts === null
                    ? null
                    : counts[view.countKey].toLocaleString("th-TH");
                return (
                    <Button
                        key={view.id}
                        type="button"
                        variant="outline"
                        aria-pressed={selected}
                        aria-label={count === null ? view.label : `${view.label} ${count} รายการ`}
                        onClick={() => onSelect(view)}
                        className={cn(
                            "h-auto min-h-11 min-w-0 shrink justify-between whitespace-normal px-3 text-left leading-5 sm:justify-center",
                            selected
                                // The thicker outline marks the selection without relying on colour.
                                ? "border-brand-emphasis bg-brand-surface font-semibold text-brand-strong ring-1 ring-inset ring-brand-emphasis hover:bg-brand-surface hover:text-brand-strong dark:border-brand-emphasis dark:bg-brand-surface dark:hover:bg-brand-surface"
                                : "text-content-body",
                        )}
                    >
                        <span>{view.label}</span>
                        {count !== null ? (
                            <span className={cn(
                                "min-w-6 shrink-0 rounded-full px-1.5 text-center text-xs font-semibold leading-6 tabular-nums",
                                selected ? "bg-background" : "bg-muted text-content-body",
                            )}>
                                {count}
                            </span>
                        ) : null}
                    </Button>
                );
            })}
        </div>
    );
}
