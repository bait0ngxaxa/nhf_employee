"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Minus, Package, Plus, ZoomIn } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { StockItem, StockItemVariant } from "../context/types";
import {
    getBrowseImageUrl,
    getVariantAttributeSummary,
    getVariantAvailableQuantity,
} from "./stockVariant.shared";
import { StockImagePreviewSurface } from "./StockImagePreviewSurface";

type VariantSelection = {
    variant: StockItemVariant;
    quantity: number;
};

type StockVariantPickerDialogProps = {
    item: StockItem | null;
    open: boolean;
    onClose: () => void;
    onConfirm: (selections: VariantSelection[]) => void;
};

function getInitialActiveVariantId(
    variants: StockItemVariant[],
    defaultVariantId: number | null,
): number | null {
    if (defaultVariantId === null) {
        return null;
    }

    return variants.find((variant) => variant.id === defaultVariantId)?.id ?? null;
}

/**
 * On touch, Radix reports the outside press after the click, when the preview has already closed itself.
 * The pressed element still tells that the press belonged to the preview and must not close the dialog.
 */
function isInsideImagePreview(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest('[role="dialog"][aria-modal="true"]') !== null;
}

export function StockVariantPickerDialog({
    item,
    open,
    onClose,
    onConfirm,
}: StockVariantPickerDialogProps) {
    if (!open || !item) {
        return null;
    }

    return (
        <StockVariantPickerDialogSession
            key={item.id}
            item={item}
            onClose={onClose}
            onConfirm={onConfirm}
        />
    );
}

function StockVariantPickerDialogSession({
    item,
    onClose,
    onConfirm,
}: {
    readonly item: StockItem;
    readonly onClose: () => void;
    readonly onConfirm: (selections: VariantSelection[]) => void;
}) {
    const variants = useMemo(() => item.variants ?? [], [item.variants]);
    const [activeVariantId, setActiveVariantId] = useState<number | null>(
        () => getInitialActiveVariantId(variants, item.defaultVariantId),
    );
    const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
    const [selectedQuantities, setSelectedQuantities] = useState<Record<number, number>>({});

    useEffect(() => {
        if (!previewImageUrl) {
            return undefined;
        }

        function handleKeyDown(event: KeyboardEvent): void {
            if (event.key === "Escape") {
                setPreviewImageUrl(null);
            }
        }

        document.addEventListener("keydown", handleKeyDown);

        return () => {
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [previewImageUrl]);

    const activeVariant = useMemo(
        () => variants.find((variant) => variant.id === activeVariantId) ?? null,
        [activeVariantId, variants],
    );

    const selections = useMemo(
        () =>
            variants.flatMap((variant) => {
                const quantity = Math.min(
                    getVariantAvailableQuantity(variant),
                    selectedQuantities[variant.id] ?? 0,
                );

                if (quantity <= 0) {
                    return [];
                }

                return [{ variant, quantity }];
            }),
        [selectedQuantities, variants],
    );

    const selectedVariantCount = selections.length;
    const selectedTotalQuantity = selections.reduce(
        (total, selection) => total + selection.quantity,
        0,
    );

    const activeImageUrl = getBrowseImageUrl(item, activeVariant);

    function focusVariant(variant: StockItemVariant): void {
        setActiveVariantId(variant.id);
    }

    function updateVariantQuantity(variant: StockItemVariant, delta: number): void {
        const maxQuantity = getVariantAvailableQuantity(variant);

        focusVariant(variant);
        setSelectedQuantities((current) => {
            const existingQuantity = current[variant.id] ?? 0;
            const nextQuantity = Math.min(
                maxQuantity,
                Math.max(0, existingQuantity + delta),
            );

            if (nextQuantity === existingQuantity) {
                return current;
            }

            if (nextQuantity === 0) {
                const next = { ...current };
                delete next[variant.id];
                return next;
            }

            return {
                ...current,
                [variant.id]: nextQuantity,
            };
        });
    }

    function handleVariantCardClick(variant: StockItemVariant): void {
        focusVariant(variant);

        if (getVariantAvailableQuantity(variant) === 0) {
            return;
        }

        setSelectedQuantities((current) => {
            if ((current[variant.id] ?? 0) > 0) {
                return current;
            }

            return {
                ...current,
                [variant.id]: 1,
            };
        });
    }

    return (
        <>
            <Dialog
                open
                onOpenChange={(nextOpen) => {
                    if (nextOpen) {
                        return;
                    }

                    if (previewImageUrl) {
                        setPreviewImageUrl(null);
                        return;
                    }

                    onClose();
                }}
            >
                <DialogContent
                    scrollMode="area"
                    className="flex flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(720px,calc(100%-2rem))] md:max-w-[min(900px,calc(100%-2rem))]"
                    onInteractOutside={(event) => {
                        if (previewImageUrl || isInsideImagePreview(event.detail.originalEvent.target)) {
                            event.preventDefault();
                        }
                    }}
                >
                    <div className="shrink-0 border-b border-border-subtle bg-surface-raised px-4 py-3 pr-12 sm:px-6 sm:py-4">
                        <DialogTitle className="text-base font-semibold text-content-primary sm:text-lg">
                            เลือกรายการย่อยสำหรับเบิก
                        </DialogTitle>
                    </div>

                    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
                        <aside className="shrink-0 border-b border-border-subtle bg-surface-subtle p-4 sm:px-6 md:w-[18.75rem] md:overflow-y-auto md:border-b-0 md:border-r md:p-6">
                            <div className="flex items-start gap-3 md:flex-col md:items-stretch md:gap-3.5">
                                {activeImageUrl ? (
                                    <button
                                        type="button"
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            setPreviewImageUrl(activeImageUrl);
                                        }}
                                        className="group/preview relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-border-subtle bg-surface-raised text-left outline-none focus-visible:ring-2 focus-visible:ring-action-primary-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-subtle sm:h-24 sm:w-24 md:aspect-square md:h-auto md:w-full md:rounded-2xl"
                                        aria-label={`ดูรูป ${item.name} แบบพรีวิว`}
                                    >
                                        <Image
                                            src={activeImageUrl}
                                            alt={item.name}
                                            width={300}
                                            height={300}
                                            sizes="(min-width: 768px) 252px, (min-width: 640px) 96px, 64px"
                                            loading="lazy"
                                            unoptimized
                                            className="h-full w-full object-contain p-1.5 transition-transform duration-200 group-hover/preview:scale-[1.03] md:p-4"
                                        />
                                        <span className="absolute inset-0 bg-surface-inverted/0 transition-colors duration-300 group-hover/preview:bg-surface-inverted/20" />
                                        <span className="absolute bottom-1 right-1 flex h-6 w-6 items-center justify-center rounded-full border border-border-subtle bg-surface-raised/95 text-content-body shadow-sm transition-colors duration-200 group-hover/preview:text-action-primary-foreground group-focus-visible/preview:text-action-primary-foreground md:bottom-2.5 md:right-2.5 md:h-8 md:w-8">
                                            <ZoomIn className="h-3.5 w-3.5 md:h-4 md:w-4" aria-hidden="true" />
                                        </span>
                                    </button>
                                ) : (
                                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface-raised text-content-border sm:h-24 sm:w-24 md:aspect-square md:h-auto md:w-full md:rounded-2xl">
                                        <Package className="h-8 w-8 md:h-11 md:w-11" aria-hidden="true" />
                                    </div>
                                )}
                                <div className="min-w-0 flex-1 space-y-2 md:flex-none">
                                    <h3 className="line-clamp-2 text-base font-bold leading-normal text-content-primary [overflow-wrap:anywhere] sm:text-lg md:line-clamp-none">
                                        {item.name}
                                    </h3>
                                    {item.description && (
                                        <p className="hidden text-sm leading-6 text-content-muted sm:line-clamp-2 md:line-clamp-none">
                                            {item.description}
                                        </p>
                                    )}
                                    <Badge
                                        variant="secondary"
                                        className="justify-start rounded-full border-border-subtle bg-surface-raised px-2.5 text-left font-semibold text-content-body"
                                    >
                                        {item.category.name}
                                    </Badge>
                                    <p className="hidden text-xs leading-5 text-content-muted sm:block">
                                        เลือกจำนวนของแต่ละตัวเลือกได้หลายรายการ แล้วเพิ่มเข้าตะกร้าครั้งเดียว
                                    </p>
                                </div>
                            </div>
                        </aside>

                        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:px-6 sm:py-5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="text-sm font-bold text-content-primary">
                                    ตัวเลือกที่มี
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge
                                        variant="secondary"
                                        className="shrink-0 whitespace-nowrap rounded-full border-border-subtle bg-surface-muted px-2.5 font-semibold text-content-body"
                                    >
                                        เลือกแล้ว {selectedVariantCount} รายการ
                                    </Badge>
                                    <Badge
                                        variant="secondary"
                                        className="shrink-0 whitespace-nowrap rounded-full border-status-success-border bg-status-success-surface px-2.5 font-semibold text-status-success-strong"
                                    >
                                        รวม {selectedTotalQuantity} ชิ้น
                                    </Badge>
                                </div>
                            </div>
                            <div className="grid gap-2.5">
                                {variants.map((variant) => {
                                    const availableQuantity = getVariantAvailableQuantity(variant);
                                    const quantity = selectedQuantities[variant.id] ?? 0;
                                    const isActive = variant.id === activeVariantId;
                                    const isSelected = quantity > 0;
                                    const summary = getVariantAttributeSummary(
                                        variant.attributeValues,
                                    );

                                    return (
                                        <div
                                            key={variant.id}
                                            onClick={() => focusVariant(variant)}
                                            className={`flex flex-col gap-3 rounded-xl border p-3 text-left transition-[border-color,background-color,box-shadow] duration-200 sm:flex-row sm:items-center sm:px-3.5 ${
                                                isSelected
                                                    ? "border-status-success-border-strong bg-status-success-surface"
                                                    : isActive
                                                        ? "border-action-primary-border-strong bg-action-primary-surface/60 ring-[3px] ring-action-primary-ring/15"
                                                        : availableQuantity === 0
                                                            ? "border-border-subtle bg-surface-subtle"
                                                            : "border-border-subtle bg-surface-raised hover:border-action-primary-border hover:bg-action-primary-surface/35"
                                            } ${availableQuantity === 0 ? "" : "cursor-pointer"}`}
                                        >
                                            <div className="min-w-0 flex-1 space-y-0.5">
                                                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => focusVariant(variant)}
                                                        className={`min-w-0 rounded-md text-left text-[15px] font-bold outline-none transition-colors duration-200 [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-action-primary-ring focus-visible:ring-offset-2 ${
                                                            isSelected
                                                                ? "text-status-success-emphasis"
                                                                : availableQuantity === 0
                                                                    ? "text-content-secondary dark:text-content-muted"
                                                                    : "text-content-strong hover:text-content-heading"
                                                        }`}
                                                        aria-label={`ดูรูปและรายละเอียด ${summary || variant.sku}`}
                                                    >
                                                        {summary || variant.sku}
                                                    </button>
                                                    <span
                                                        className={`whitespace-nowrap text-sm font-bold tabular-nums ${
                                                            availableQuantity === 0
                                                                ? "text-content-secondary dark:text-content-muted"
                                                                : isSelected
                                                                    ? "text-status-success-strong"
                                                                    : "text-content-strong"
                                                        }`}
                                                    >
                                                        คงเหลือ {availableQuantity} {variant.unit}
                                                    </span>
                                                </div>
                                                <div className="text-xs text-content-muted [overflow-wrap:anywhere]">
                                                    SKU: {variant.sku}
                                                </div>
                                                <div
                                                    className={`text-xs ${
                                                        availableQuantity === 0
                                                            ? "text-status-danger-foreground"
                                                            : isSelected
                                                                ? "text-status-success-foreground"
                                                                : "text-content-muted"
                                                    }`}
                                                >
                                                    {availableQuantity === 0
                                                        ? "สินค้าหมดชั่วคราว"
                                                        : isSelected
                                                            ? "เลือกตัวเลือกนี้แล้ว"
                                                            : "กด + / - เพื่อกำหนดจำนวนของตัวเลือกนี้"}
                                                </div>
                                            </div>

                                            <div className="flex shrink-0 items-center justify-between gap-2">
                                                {availableQuantity > 0 && quantity === 0 && (
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        className="h-11 rounded-lg border border-action-primary-border-subtle bg-action-primary-surface px-3.5 text-sm font-semibold text-action-primary-foreground hover:border-action-primary-border-strong hover:bg-action-primary-surface-strong hover:text-action-primary-strong dark:border-action-primary-border-subtle dark:bg-action-primary-surface dark:hover:bg-action-primary-surface-strong"
                                                        onClick={() =>
                                                            handleVariantCardClick(variant)
                                                        }
                                                        aria-label={`เลือก ${summary || variant.sku}`}
                                                    >
                                                        เลือก
                                                    </Button>
                                                )}
                                                <div className="ml-auto flex items-center gap-2">
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-11 w-11 rounded-lg border border-border-subtle bg-surface-raised text-content-body shadow-sm transition-colors duration-200 hover:border-action-primary-border hover:bg-action-primary-surface hover:text-action-primary-foreground"
                                                        onClick={() =>
                                                            updateVariantQuantity(variant, -1)
                                                        }
                                                        disabled={quantity === 0}
                                                        aria-label={`ลดจำนวน ${summary || variant.sku}`}
                                                    >
                                                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                                                    </Button>
                                                    <div className={`w-11 rounded-lg py-1 text-center text-sm font-bold tabular-nums ${quantity > 0 ? "bg-status-success-surface-strong text-status-success-strong" : "text-content-body"}`}>
                                                        {quantity}
                                                    </div>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-11 w-11 rounded-lg border border-border-subtle bg-surface-raised text-content-body shadow-sm transition-colors duration-200 hover:border-action-primary-border hover:bg-action-primary-surface hover:text-action-primary-foreground"
                                                        onClick={() =>
                                                            updateVariantQuantity(variant, 1)
                                                        }
                                                        disabled={
                                                            availableQuantity === 0
                                                            || quantity >= availableQuantity
                                                        }
                                                        aria-label={`เพิ่มจำนวน ${summary || variant.sku}`}
                                                    >
                                                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                                    </Button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-border-subtle bg-surface-subtle px-4 py-3.5 sm:flex-row sm:justify-end sm:px-6">
                        <Button
                            variant="ghost"
                            onClick={onClose}
                            className="h-11 border border-border-muted transition-colors duration-200 hover:border-border-subtle hover:bg-surface-subtle"
                        >
                            ยกเลิก
                        </Button>
                        <Button
                            className="h-11 bg-action-primary-solid font-bold text-content-on-brand shadow-sm transition-colors duration-200 hover:bg-action-primary-solid-hover"
                            onClick={() => onConfirm(selections)}
                            disabled={selections.length === 0}
                        >
                            <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
                            เพิ่ม {selectedVariantCount} รายการ ({selectedTotalQuantity} ชิ้น)
                        </Button>
                    </div>
                </DialogContent>
                {previewImageUrl &&
                    createPortal(
                        <StockImagePreviewSurface
                            imageUrl={previewImageUrl}
                            itemName={item.name}
                            onClose={() => setPreviewImageUrl(null)}
                            ariaLabel="พรีวิวรูปวัสดุ"
                        />,
                        document.body,
                    )}
            </Dialog>
        </>
    );
}
