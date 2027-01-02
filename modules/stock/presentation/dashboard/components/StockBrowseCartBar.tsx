"use client";

import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { ChevronRight, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { STOCK_REQUEST_WAITING_LABEL } from "../../StockUnconfirmedRequest";
import type { BrowseCartItem } from "./stockVariant.shared";
import {
    StockBrowseCartPanel,
    isStockCartQuantityInput,
} from "./StockBrowseCartPanel";

type StockBrowseCartBarProps = {
    items: BrowseCartItem[];
    cartSize: number;
    cartCount: number;
    projectCode: string;
    submitting: boolean;
    unconfirmed: boolean;
    canReadOwnRequests: boolean;
    onProjectCodeChange: (value: string) => void;
    onRemove: (variantId: number) => void;
    onChangeQuantity: (variantId: number, delta: number) => void;
    onClear: () => void;
    onSubmit: () => void;
};

const CART_BUMP_HALF_DURATION_MS = 100;

function prefersReducedMotion(): boolean {
    return (
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
}

/**
 * Plays a short scale bump on the trigger when the piece count grows. It
 * writes a data attribute on the element instead of state, so the bump does
 * not re-render the bar; the CSS only scales under motion-safe.
 */
function useCartBump(cartCount: number): RefObject<HTMLButtonElement | null> {
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const previousCountRef = useRef(cartCount);

    useEffect(() => {
        const previousCount = previousCountRef.current;
        previousCountRef.current = cartCount;
        const trigger = triggerRef.current;

        if (!trigger || cartCount <= previousCount || prefersReducedMotion()) {
            return;
        }

        trigger.dataset.bump = "true";
        const timeoutId = window.setTimeout(() => {
            delete trigger.dataset.bump;
        }, CART_BUMP_HALF_DURATION_MS);

        return () => {
            window.clearTimeout(timeoutId);
            delete trigger.dataset.bump;
        };
    }, [cartCount]);

    return triggerRef;
}

export function StockBrowseCartBar(props: StockBrowseCartBarProps) {
    const [open, setOpen] = useState(false);
    const triggerRef = useCartBump(props.cartCount);
    const titleRef = useRef<HTMLHeadingElement | null>(null);

    function handleOpenChange(nextOpen: boolean): void {
        if (props.submitting && !nextOpen) {
            return;
        }

        setOpen(nextOpen);
    }

    return (
        <>
            <div className="dashboard-floating-action fixed bottom-[calc(var(--dashboard-mobile-nav-height,0px)+1rem+env(safe-area-inset-bottom))] left-[calc(1rem+env(safe-area-inset-left))] right-[calc(1rem+env(safe-area-inset-right))] z-30 sm:left-auto sm:right-[calc(1.5rem+env(safe-area-inset-right))] sm:w-auto">
                <Button
                    ref={triggerRef}
                    type="button"
                    onClick={() => setOpen(true)}
                    className="group/cart-bar flex h-auto min-h-15 w-full items-center justify-between gap-3 rounded-2xl border border-action-primary-border bg-action-primary-solid py-2 pl-2.5 pr-3.5 text-left text-content-on-brand shadow-lg shadow-action-primary-shadow/20 transition-[color,background-color,border-color,scale] duration-100 ease-out hover:border-action-primary-border-strong hover:bg-action-primary-solid-hover motion-safe:data-[bump=true]:scale-[1.04] sm:w-auto sm:rounded-full"
                >
                    <div className="flex min-w-0 items-center gap-3">
                        <div
                            aria-hidden="true"
                            className="relative flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface-raised/15 text-content-on-brand transition-colors duration-200 group-hover/cart-bar:bg-surface-raised/20 sm:rounded-full"
                        >
                            <ShoppingCart className="size-5" />
                            <span
                                data-testid="stock-cart-bar-badge"
                                className="absolute -right-1.5 -top-1.5 flex h-5.5 min-w-5.5 items-center justify-center rounded-full bg-surface-raised px-1 text-xs font-bold tabular-nums leading-none text-action-primary-foreground ring-2 ring-action-primary-solid"
                            >
                                {props.cartSize}
                            </span>
                        </div>
                        <div className="min-w-0">
                            <div className="truncate text-[15px] font-bold leading-5">
                                รายการเบิก {props.cartSize} รายการ
                            </div>
                            <div className="truncate text-[13px] font-medium leading-5 text-action-primary-on-solid/85">
                                {props.unconfirmed
                                    ? STOCK_REQUEST_WAITING_LABEL
                                    : `รวม ${props.cartCount} ชิ้น`}
                            </div>
                        </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 text-sm font-bold sm:ml-1 sm:border-l sm:border-content-on-brand/25 sm:pl-3.5">
                        ดูตะกร้า
                        <ChevronRight className="size-4" aria-hidden="true" />
                    </div>
                </Button>
            </div>

            <Sheet open={open} onOpenChange={handleOpenChange}>
                <SheetContent
                    side="right"
                    scrollMode="area"
                    closeButtonLabel="ปิดตะกร้า"
                    onOpenAutoFocus={(event) => {
                        event.preventDefault();
                        titleRef.current?.focus();
                    }}
                    onEscapeKeyDown={(event) => {
                        if (isStockCartQuantityInput(event.target)) {
                            event.preventDefault();
                        }
                    }}
                    className="gap-0 w-full border-l-0 bg-surface-raised p-0 sm:max-w-[30rem]"
                >
                    <StockBrowseCartPanel
                        {...props}
                        titleRef={titleRef}
                        onClear={() => {
                            props.onClear();
                            setOpen(false);
                        }}
                        onSubmit={() => {
                            props.onSubmit();
                        }}
                    />
                </SheetContent>
            </Sheet>
        </>
    );
}
