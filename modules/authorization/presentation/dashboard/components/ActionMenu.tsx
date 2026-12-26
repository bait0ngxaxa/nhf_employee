"use client";

import type { ReactElement } from "react";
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
    // Not modal: the items open dialogs, which manage focus and scrolling themselves.
    return (
        <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon" aria-label={label} disabled={disabled}>
                    <Ellipsis aria-hidden="true" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                {items.map((item) => (
                    <DropdownMenuItem
                        key={item.label}
                        variant={item.destructive ? "destructive" : "default"}
                        onSelect={item.onSelect}
                    >
                        {item.label}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
