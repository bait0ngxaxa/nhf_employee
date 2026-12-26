import type { ComponentProps, ReactElement } from "react";

import { cn } from "@/lib/ui/utils";

const variants = {
    /** One of a few views inside a shared track. */
    segment: {
        base: "rounded-lg px-4 text-[15px] font-semibold",
        on: "bg-surface-raised text-action-primary-foreground shadow-xs",
        off: "text-content-body hover:text-content-heading",
    },
    /** A pane or an item of a list. */
    item: {
        base: "rounded-lg px-3 text-[15px] font-semibold",
        on: "bg-action-primary-surface text-action-primary-foreground",
        off: "text-content-secondary hover:bg-surface-subtle hover:text-content-heading",
    },
    pill: {
        base: "rounded-full border px-4 py-1.5 text-sm font-semibold",
        on: "border-action-primary-solid bg-action-primary-solid text-content-on-brand",
        off: "border-border-strong bg-surface-raised text-content-heading hover:bg-surface-subtle",
    },
} as const;

/** A choice whose current state is announced through aria-pressed. */
export function ToggleButton({
    pressed,
    variant,
    className,
    ...props
}: ComponentProps<"button"> & {
    readonly pressed: boolean;
    readonly variant: keyof typeof variants;
}): ReactElement {
    const style = variants[variant];
    return (
        <button
            type="button"
            aria-pressed={pressed}
            className={cn(
                "min-h-11 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-surface-raised disabled:opacity-50",
                style.base,
                pressed ? style.on : style.off,
                className,
            )}
            {...props}
        />
    );
}
