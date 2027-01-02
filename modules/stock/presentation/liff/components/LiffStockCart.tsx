"use client";

import { Loader2, Minus, Plus, ShoppingCart, Trash2 } from "lucide-react";
import { useRef, useState, type ReactElement } from "react";

import type { BrowseCartItem } from "../../dashboard/components/stockVariant.shared";
import {
    getVariantAttributeSummary,
} from "../../dashboard/components/stockVariant.shared";
import { STOCK_PROJECT_CODE_MAX_LENGTH } from "../../dashboard/components/stockBrowseCart.shared";
import {
    STOCK_REQUEST_RETRY_LABEL,
    StockUnconfirmedClearDialog,
    StockUnconfirmedRequestNotice,
    useRetryButtonFocus,
} from "../../StockUnconfirmedRequest";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogScrollArea,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface LiffStockCartProps {
    open: boolean;
    items: BrowseCartItem[];
    totalQuantity: number;
    projectCode: string;
    submitting: boolean;
    /** The cart may already be a saved request: it cannot change, only be sent again. */
    unconfirmed: boolean;
    canReadOwnRequests: boolean;
    onOpenChange: (open: boolean) => void;
    onProjectCodeChange: (value: string) => void;
    onChangeQuantity: (variantId: number, delta: number) => void;
    onRemove: (variantId: number) => void;
    onClear: () => void;
    onSubmit: () => void;
    canCreateRequests: boolean;
}

export function LiffStockCart({
    open,
    items,
    totalQuantity,
    projectCode,
    submitting,
    unconfirmed,
    canReadOwnRequests,
    onOpenChange,
    onProjectCodeChange,
    onChangeQuantity,
    onRemove,
    onClear,
    onSubmit,
    canCreateRequests,
}: LiffStockCartProps): ReactElement {
    const titleRef = useRef<HTMLHeadingElement>(null);
    const [clearQuestionOpen, setClearQuestionOpen] = useState(false);
    const submitButtonRef = useRetryButtonFocus(submitting, unconfirmed);
    const canEdit = canCreateRequests && !submitting && !unconfirmed;
    const canSubmit = canCreateRequests
        && items.length > 0
        && projectCode.trim().length > 0;

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!submitting) onOpenChange(nextOpen);
            }}
        >
            <DialogContent
                closeLabel="ปิดตะกร้า"
                scrollMode="area"
                className="bottom-0 left-0 top-auto max-h-[90vh] supports-[height:100dvh]:max-h-[90dvh] max-w-none translate-x-0 translate-y-0 gap-0 rounded-b-none rounded-t-xl border-x-0 border-b-0 p-0 sm:left-1/2 sm:max-w-lg sm:-translate-x-1/2"
                aria-busy={submitting}
                onOpenAutoFocus={(event) => {
                    // The first button removes an item.
                    event.preventDefault();
                    titleRef.current?.focus();
                }}
            >
                <div className="shrink-0 border-b border-border-subtle bg-module-stock-badge-surface px-4 py-4 pr-12">
                    <DialogTitle
                        ref={titleRef}
                        tabIndex={-1}
                        className="flex items-center gap-2 rounded-sm text-lg leading-7 text-content-heading outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <ShoppingCart className="size-5 text-module-stock-solid" aria-hidden="true" />
                        ตะกร้าเบิกวัสดุ
                    </DialogTitle>
                    <DialogDescription className="mt-1 leading-6 text-content-secondary">
                        {items.length} ตัวเลือก · รวม {totalQuantity} ชิ้น
                    </DialogDescription>
                </div>

                <DialogScrollArea className="space-y-4 px-4 py-4 scroll-pb-4">
                    {items.length === 0 ? (
                        <div className="py-10 text-center text-sm text-content-secondary">
                            ยังไม่มีวัสดุในตะกร้า
                        </div>
                    ) : (
                        <div className="divide-y divide-border-subtle border-y border-border-subtle">
                            {items.map((item) => {
                                const variantLabel = getVariantAttributeSummary(
                                    item.variant.attributeValues,
                                );
                                return (
                                    <article
                                        key={item.variant.id}
                                        className="py-4 first:pt-0 last:pb-0"
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="min-w-0">
                                                <h3 className="break-words text-sm font-bold leading-6 text-content-heading">
                                                    {item.item.name}
                                                </h3>
                                                <p className="break-words text-xs leading-5 text-content-secondary">
                                                    {variantLabel || item.variant.sku}
                                                </p>
                                                <p className="text-xs tabular-nums leading-5 text-content-muted">
                                                    พร้อมเบิก {item.variant.availableQuantity} {item.variant.unit}
                                                </p>
                                            </div>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => onRemove(item.variant.id)}
                                                disabled={!canEdit}
                                                aria-label={`นำ ${item.item.name} ออกจากตะกร้า`}
                                                className="size-11 shrink-0 text-status-danger-foreground"
                                            >
                                                <Trash2 className="size-4" aria-hidden="true" />
                                            </Button>
                                        </div>
                                        <div className="mt-3 flex items-center justify-end gap-2">
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="icon"
                                                onClick={() => onChangeQuantity(item.variant.id, -1)}
                                                disabled={!canEdit}
                                                aria-label={`ลดจำนวน ${item.item.name}`}
                                                className="size-11"
                                            >
                                                <Minus className="size-4" aria-hidden="true" />
                                            </Button>
                                            <span className="min-w-10 text-center text-base font-bold tabular-nums text-content-heading">
                                                {item.qty}
                                            </span>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="icon"
                                                onClick={() => onChangeQuantity(item.variant.id, 1)}
                                                disabled={
                                                    !canEdit
                                                    || item.qty >= item.variant.availableQuantity
                                                }
                                                aria-label={`เพิ่มจำนวน ${item.item.name}`}
                                                className="size-11"
                                            >
                                                <Plus className="size-4" aria-hidden="true" />
                                            </Button>
                                        </div>
                                    </article>
                                );
                            })}
                        </div>
                    )}

                    <div className="space-y-2">
                        <Label htmlFor="liff-stock-project-code" className="font-semibold">
                            ชื่อย่อโครงการ
                        </Label>
                        <Input
                            id="liff-stock-project-code"
                            name="stock-project-code"
                            autoComplete="off"
                            value={projectCode}
                            onChange={(event) => onProjectCodeChange(event.target.value)}
                            maxLength={STOCK_PROJECT_CODE_MAX_LENGTH}
                            placeholder="เช่น NHF-2569"
                            disabled={!canEdit}
                            className="h-12 border-border-subtle bg-surface"
                        />
                        <p className="text-xs leading-5 text-content-muted">
                            ระบบจะปรับเป็นตัวพิมพ์ใหญ่และตัดช่องว่างให้อัตโนมัติ
                        </p>
                    </div>

                    {items.length > 0 ? (
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => setClearQuestionOpen(true)}
                            disabled={submitting || !canCreateRequests}
                            className="min-h-11 w-full text-status-danger-foreground"
                        >
                            ล้างตะกร้าทั้งหมด
                        </Button>
                    ) : null}
                </DialogScrollArea>

                <div className="shrink-0 space-y-3 border-t border-border-subtle bg-surface-raised px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
                    {unconfirmed ? <StockUnconfirmedRequestNotice /> : null}
                    <Button
                        ref={submitButtonRef}
                        type="button"
                        onClick={() => {
                            if (canCreateRequests) onSubmit();
                        }}
                        disabled={!canSubmit || submitting}
                        className="min-h-12 w-full bg-module-stock-solid font-bold text-content-on-brand hover:bg-module-stock-solid-hover"
                    >
                        {submitting ? (
                            <>
                                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                                กำลังส่งคำขอ…
                            </>
                        ) : unconfirmed ? (
                            STOCK_REQUEST_RETRY_LABEL
                        ) : (
                            `ส่งคำขอเบิก ${totalQuantity} ชิ้น`
                        )}
                    </Button>
                </div>

                {/* Inside the content, so that a press on the question does not close the cart. */}
                <StockUnconfirmedClearDialog
                    open={clearQuestionOpen && unconfirmed}
                    ownRequestsTab={canReadOwnRequests ? "คำขอของฉัน" : null}
                    fallbackFocusRef={titleRef}
                    onOpenChange={setClearQuestionOpen}
                    onClear={onClear}
                />
                <Dialog open={clearQuestionOpen && !unconfirmed} onOpenChange={setClearQuestionOpen}>
                    <DialogContent
                        scrollMode="content"
                        className="sm:max-w-md"
                        fallbackFocusRef={titleRef}
                    >
                        <DialogHeader>
                            <DialogTitle className="text-status-danger-strong">
                                ล้างตะกร้า?
                            </DialogTitle>
                            <DialogDescription>
                                ลบทั้ง {items.length} รายการและชื่อย่อโครงการออกจากตะกร้า ย้อนกลับไม่ได้
                            </DialogDescription>
                        </DialogHeader>
                        <DialogFooter>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setClearQuestionOpen(false)}
                                className="min-h-11"
                            >
                                ไม่ล้าง
                            </Button>
                            <Button
                                type="button"
                                variant="destructive"
                                onClick={() => {
                                    onClear();
                                    setClearQuestionOpen(false);
                                }}
                                className="min-h-11"
                            >
                                ล้างตะกร้า
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            </DialogContent>
        </Dialog>
    );
}
