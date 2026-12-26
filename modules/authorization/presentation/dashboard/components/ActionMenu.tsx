"use client";

import { useRef, type ReactElement } from "react";
import { Ellipsis } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface ActionMenuItem {
    readonly label: string;
    readonly destructive?: boolean;
    readonly onSelect: () => void;
}

export function ActionMenu({
    label,
    items,
    disabled,
}: {
    readonly label: string;
    readonly items: readonly ActionMenuItem[];
    readonly disabled: boolean;
}): ReactElement {
    const triggerRef = useRef<HTMLButtonElement>(null);
    const selectedRef = useRef<ActionMenuItem | null>(null);

    // Not modal, and the item runs only after focus is back on the trigger: the
    // items open dialogs, which lock the page and return focus themselves.
    return (
        <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
                <Button ref={triggerRef} type="button" variant="ghost" size="icon" aria-label={label} disabled={disabled}>
                    <Ellipsis aria-hidden="true" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="end"
                onCloseAutoFocus={(event) => {
                    const selected = selectedRef.current;
                    if (!selected) return;
                    event.preventDefault();
                    selectedRef.current = null;
                    triggerRef.current?.focus();
                    selected.onSelect();
                }}
            >
                {items.map((item) => (
                    <DropdownMenuItem
                        key={item.label}
                        variant={item.destructive ? "destructive" : "default"}
                        onSelect={() => { selectedRef.current = item; }}
                    >
                        {item.label}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
