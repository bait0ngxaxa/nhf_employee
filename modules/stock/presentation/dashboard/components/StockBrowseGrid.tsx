"use client";

import Image from "next/image";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Package, Plus, ShoppingCart, ZoomIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from "@/components/ui/tooltip";
import type { StockItem } from "../context/types";
import {
    getBrowseCardImageUrl,
    getItemAvailableQuantity,
    getPreferredVariant,
    getSelectableVariantCount,
    getVariantAttributeSummary,
    hasSelectableVariants,
} from "./stockVariant.shared";
import { StockImagePreviewSurface } from "./StockImagePreviewSurface";

type StockBrowseGridProps = {
    items: StockItem[];
    cartQuantityByItemId: Map<number, number>;
    onAddDirect: (item: StockItem) => void;
    onOpenVariantPicker: (item: StockItem) => void;
    recentlyAddedItemId: number | null;
    canCreateRequests: boolean;
};

type ImagePreviewState = {
    imageUrl: string;
    itemName: string;
} | null;

type BrowseCardProps = {
    item: StockItem;
    totalInCart: number;
    isRecentlyAdded: boolean;
    isPriorityImage: boolean;
    onAddDirect: (item: StockItem) => void;
    onOpenVariantPicker: (item: StockItem) => void;
    onPreviewImage: (imageUrl: string, itemName: string) => void;
    canCreateRequests: boolean;
};

export function StockBrowseGrid({
    items,
    cartQuantityByItemId,
    onAddDirect,
    onOpenVariantPicker,
    recentlyAddedItemId,
    canCreateRequests,
}: StockBrowseGridProps) {
    const [imagePreview, setImagePreview] = useState<ImagePreviewState>(null);
    const handlePreviewImage = useCallback(
        (imageUrl: string, itemName: string): void => {
            setImagePreview({ imageUrl, itemName });
        },
        [],
    );
    const handleClosePreview = useCallback((): void => {
        setImagePreview(null);
    }, []);

    return (
        <>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-[repeat(2,minmax(0,1fr))] lg:grid-cols-[repeat(3,minmax(0,1fr))] xl:grid-cols-[repeat(4,minmax(0,1fr))]">
                {items.map((item, index) => {
                    const totalInCart = cartQuantityByItemId.get(item.id) ?? 0;

                    return (
                        <BrowseCard
                            key={item.id}
                            item={item}
                            totalInCart={totalInCart}
                            isRecentlyAdded={recentlyAddedItemId === item.id}
                            isPriorityImage={index === 0}
                            onAddDirect={onAddDirect}
                            onOpenVariantPicker={onOpenVariantPicker}
                            onPreviewImage={handlePreviewImage}
                            canCreateRequests={canCreateRequests}
                        />
                    );
                })}
            </div>

            {imagePreview && (
                <ImagePreviewOverlay
                    imageUrl={imagePreview.imageUrl}
                    itemName={imagePreview.itemName}
                    onClose={handleClosePreview}
                />
            )}
        </>
    );
}

function ImagePreviewOverlay({
    imageUrl,
    itemName,
    onClose,
}: {
    imageUrl: string;
    itemName: string;
    onClose: () => void;
}) {
    useEffect(() => {
        function handleKeyDown(event: KeyboardEvent): void {
            if (event.key === "Escape") {
                onClose();
            }
        }

        document.addEventListener("keydown", handleKeyDown);

        return () => {
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [onClose]);

    return createPortal(
        <StockImagePreviewSurface
            imageUrl={imageUrl}
            itemName={itemName}
            onClose={onClose}
            ariaLabel={`พรีวิวรูป ${itemName}`}
        />,
        document.body,
    );
}

function BrowseCardBase(props: BrowseCardProps) {
    const { item } = props;
    const defaultVariant = getPreferredVariant(item);
    const imageUrl = getBrowseCardImageUrl(item);
    const availableQuantity = getItemAvailableQuantity(item);
    const variantCount = getSelectableVariantCount(item);
    const { isRecentlyAdded, totalInCart } = props;
    const variantSummary = getVariantAttributeSummary(defaultVariant?.attributeValues);

    return (
        <Card className={`group relative h-full gap-0 overflow-hidden rounded-xl border bg-surface-raised py-0 transition-colors duration-200 ${
            isRecentlyAdded
                ? "border-status-success-border-strong ring-2 ring-status-success-focus/70"
                : "border-border-subtle"
        }`}>
            <CardContent className="flex h-full flex-col p-0">
                <div className={`relative aspect-[3/2] w-full shrink-0 ${imageUrl ? "bg-surface-muted" : "bg-surface-subtle"}`}>
                    {imageUrl ? (
                        <button
                            type="button"
                            onClick={() => props.onPreviewImage(imageUrl, item.name)}
                            className="group/preview absolute inset-0 overflow-hidden text-left outline-none"
                            aria-label={`ดูรูป ${item.name} แบบพรีวิว`}
                        >
                            <Image
                                src={imageUrl}
                                alt={item.name}
                                width={400}
                                height={280}
                                priority={props.isPriorityImage}
                                fetchPriority={props.isPriorityImage ? "high" : "auto"}
                                sizes="(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                                unoptimized
                                className="h-full w-full object-cover transition-transform duration-200 group-hover/preview:scale-[1.03]"
                            />
                            {/* The inset focus ring sits on this overlay: on the button itself the image would cover it. */}
                            <span className="absolute inset-0 bg-surface-inverted/0 transition-colors duration-300 group-hover/preview:bg-surface-inverted/20 group-focus-visible/preview:ring-3 group-focus-visible/preview:ring-inset group-focus-visible/preview:ring-action-primary-ring" />
                            <span className="absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-full border border-border-subtle bg-surface-raised/95 text-content-body shadow-sm transition-colors duration-200 group-hover/preview:text-action-primary-foreground group-focus-visible/preview:text-action-primary-foreground">
                                <ZoomIn className="h-4 w-4" aria-hidden="true" />
                            </span>
                        </button>
                    ) : (
                        <div className="flex h-full items-center justify-center text-content-border">
                            <Package className="h-11 w-11" aria-hidden="true" />
                        </div>
                    )}
                    {/* Outside the button: its aria-label would hide the category from screen readers. */}
                    <span
                        className="pointer-events-none absolute left-2.5 top-2.5 max-w-[calc(100%-1.25rem)] rounded-full border border-border-subtle bg-surface-raised/95 px-2.5 py-0.5 text-xs font-semibold leading-5 text-content-body [overflow-wrap:anywhere]"
                        title={item.category.name}
                    >
                        {/* Clamp inside the padding, so a third line cannot show through it. */}
                        <span className="line-clamp-2">{item.category.name}</span>
                    </span>
                </div>

                <div className="flex flex-1 flex-col gap-2.5 px-4 pb-4 pt-3.5">
                    <StockItemName name={item.name} />

                    <div className="flex min-h-6 flex-wrap items-center gap-1.5">
                        <p
                            title={item.sku}
                            className="max-w-full rounded-md bg-surface-muted px-1.5 py-0.5 font-mono text-xs font-medium leading-5 text-content-secondary [overflow-wrap:anywhere]"
                        >
                            {item.sku}
                        </p>
                        {hasSelectableVariants(item) ? (
                            <span className="whitespace-nowrap rounded-full border border-action-primary-border-subtle bg-action-primary-surface px-2.5 text-xs font-semibold leading-5 text-action-primary-foreground">
                                มี {variantCount} ตัวเลือก
                            </span>
                        ) : variantSummary ? (
                            <span className="text-sm font-semibold text-content-body">
                                {variantSummary}
                            </span>
                        ) : null}
                    </div>

                    {item.description ? (
                        <p className="line-clamp-2 min-h-11 text-sm leading-[1.375rem] text-content-muted">
                            {item.description}
                        </p>
                    ) : (
                        <div className="min-h-11" aria-hidden="true" />
                    )}

                    <div className="flex items-end justify-between gap-2 border-t border-border-subtle pt-3">
                        <div className="min-w-0">
                            <div className="text-xs font-semibold text-content-muted">
                                คงเหลือ
                            </div>
                            <div
                                className={`text-xl font-bold tabular-nums ${
                                    availableQuantity === 0
                                        ? "text-content-secondary dark:text-content-muted"
                                        : "text-content-strong"
                                }`}
                            >
                                {availableQuantity}{" "}
                                <span className="text-sm font-semibold">{item.unit}</span>
                            </div>
                        </div>
                        {item.reservedQuantity > 0 && (
                            <div className="pb-1 text-right text-xs font-semibold text-status-warning-accent">
                                รอจ่าย {item.reservedQuantity} {item.unit}
                            </div>
                        )}
                    </div>

                    <div className="mt-auto space-y-2">
                        {totalInCart > 0 && (
                            <div className="flex min-h-9 items-center gap-2 rounded-lg border border-status-warning-border bg-status-warning-surface px-2.5 py-1.5 text-sm font-medium leading-5 text-status-warning-strong">
                                <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                                อยู่ในรายการเบิกแล้ว {totalInCart} {item.unit}
                            </div>
                        )}
                        <Button
                            variant="default"
                            className={`group/button relative isolate w-full overflow-hidden rounded-lg ring-offset-2 transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-action-primary-ring active:translate-y-0.5 ${
                                availableQuantity === 0
                                    ? "border-border-subtle bg-surface-subtle/50 text-content-subtle"
                                    : isRecentlyAdded
                                      ? "border border-status-success-solid bg-status-success-solid text-content-on-brand hover:bg-status-success-solid-hover"
                                    : "border border-action-primary-solid bg-action-primary-solid text-content-on-brand hover:border-action-primary-solid-hover hover:bg-action-primary-solid-hover"
                            }`}
                            onClick={() => {
                                if (!props.canCreateRequests) return;
                                if (hasSelectableVariants(item)) {
                                    props.onOpenVariantPicker(item);
                                } else {
                                    props.onAddDirect(item);
                                }
                            }}
                            disabled={availableQuantity === 0 || !props.canCreateRequests}
                        >
                            {availableQuantity > 0 && (
                                <span className="pointer-events-none absolute inset-x-3 bottom-0 h-px bg-surface-raised/45 opacity-60 transition-opacity duration-300 group-hover/button:opacity-100" />
                            )}
                            {availableQuantity === 0 ? null : isRecentlyAdded ? (
                                <Check className="relative z-10 mr-1 h-4 w-4" aria-hidden="true" />
                            ) : (
                                <Plus className="relative z-10 mr-1 h-4 w-4" aria-hidden="true" />
                            )}
                            <span className="relative z-10 text-sm font-semibold leading-5">
                                {availableQuantity === 0
                                    ? "วัสดุหมด"
                                    : isRecentlyAdded
                                      ? "เพิ่มแล้ว"
                                    : hasSelectableVariants(item)
                                      ? "เลือกแล้วเพิ่ม"
                                      : "เพิ่มรายการ"}
                            </span>
                        </Button>
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}

const BrowseCard = memo(BrowseCardBase, areBrowseCardPropsEqual);

function StockItemName({ name }: { name: string }) {
    const titleRef = useRef<HTMLHeadingElement | null>(null);
    const [isTooltipOpen, setIsTooltipOpen] = useState(false);

    function isNameClamped(): boolean {
        const titleElement = titleRef.current;

        if (!titleElement) {
            return false;
        }

        return (
            titleElement.scrollHeight > titleElement.clientHeight
            || titleElement.scrollWidth > titleElement.clientWidth
        );
    }

    function handleTooltipOpenChange(open: boolean): void {
        if (!open) {
            setIsTooltipOpen(false);
            return;
        }

        setIsTooltipOpen(isNameClamped());
    }

    return (
        <div className="min-w-0 space-y-1">
            <Tooltip open={isTooltipOpen} onOpenChange={handleTooltipOpenChange}>
                <TooltipTrigger asChild>
                    <span className="block min-w-0">
                        <h3
                            ref={titleRef}
                            className="line-clamp-2 min-h-11 text-base font-bold leading-[1.35] text-content-primary [overflow-wrap:anywhere] transition-colors group-hover:text-content-heading"
                        >
                            {name}
                        </h3>
                    </span>
                </TooltipTrigger>
                <TooltipContent
                    side="top"
                    align="start"
                    hideArrow
                    className="max-w-72 whitespace-normal border border-border-subtle bg-surface-raised text-left leading-6 text-content-primary shadow-lg"
                >
                    {name}
                </TooltipContent>
            </Tooltip>
        </div>
    );
}

function areBrowseCardPropsEqual(
    prev: BrowseCardProps,
    next: BrowseCardProps,
): boolean {
    return (
        prev.item === next.item
        && prev.totalInCart === next.totalInCart
        && prev.isRecentlyAdded === next.isRecentlyAdded
        && prev.isPriorityImage === next.isPriorityImage
        && prev.canCreateRequests === next.canCreateRequests
    );
}
