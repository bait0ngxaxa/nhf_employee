import Image from "next/image";
import { useRef, useState } from "react";
import type { KeyboardEvent, RefObject } from "react";
import {
    AlertCircle,
    CheckCircle2,
    Loader2,
    Minus,
    Package,
    Plus,
    Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/ui/utils";
import {
    STOCK_REQUEST_RETRY_LABEL,
    StockUnconfirmedClearDialog,
    StockUnconfirmedRequestNotice,
    useRetryButtonFocus,
} from "../../StockUnconfirmedRequest";
import type { BrowseCartItem } from "./stockVariant.shared";
import {
    getVariantAttributeSummary,
    getVariantAvailableQuantity,
    getVariantDisplayName,
} from "./stockVariant.shared";
import {
    STOCK_PROJECT_CODE_MAX_LENGTH,
    normalizeStockProjectCode,
} from "./stockBrowseCart.shared";

type StockBrowseCartPanelProps = {
    items: BrowseCartItem[];
    cartSize: number;
    cartCount: number;
    projectCode: string;
    submitting: boolean;
    /** The cart may already be a saved request: it cannot change, only be sent again. */
    unconfirmed: boolean;
    canReadOwnRequests: boolean;
    /** The cart opens with the focus here: its first button clears it. */
    titleRef?: RefObject<HTMLHeadingElement | null>;
    onProjectCodeChange: (value: string) => void;
    onRemove: (variantId: number) => void;
    onChangeQuantity: (variantId: number, delta: number) => void;
    onClear: () => void;
    onSubmit: () => void;
};

/**
 * Marks the typed quantity inputs, so the Sheet can let Escape there revert
 * the value instead of closing the drawer.
 */
export const STOCK_CART_QUANTITY_INPUT_ATTRIBUTE = "data-stock-cart-quantity-input";

export function isStockCartQuantityInput(target: EventTarget | null): boolean {
    return (
        target instanceof HTMLElement &&
        target.hasAttribute(STOCK_CART_QUANTITY_INPUT_ATTRIBUTE)
    );
}

const PROJECT_CODE_INPUT_ID = "stock-project-code";
const PROJECT_CODE_HINT_ID = "stock-project-code-hint";

export function StockBrowseCartPanel({
    items,
    cartSize,
    cartCount,
    projectCode,
    submitting,
    unconfirmed,
    canReadOwnRequests,
    titleRef,
    onProjectCodeChange,
    onRemove,
    onChangeQuantity,
    onClear,
    onSubmit,
}: StockBrowseCartPanelProps) {
    const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);
    const [projectCodeErrorRequested, setProjectCodeErrorRequested] =
        useState(false);
    const projectCodeInputRef = useRef<HTMLInputElement | null>(null);
    const submitButtonRef = useRetryButtonFocus(submitting, unconfirmed);
    const isLocked = submitting || unconfirmed;
    const trimmedProjectCode = projectCode.trim();
    const showProjectCodeError =
        projectCodeErrorRequested && trimmedProjectCode.length === 0;

    function handleProjectCodeChange(rawValue: string): void {
        const nextValue = normalizeStockProjectCode(rawValue);
        if (nextValue.length > 0) {
            setProjectCodeErrorRequested(false);
        }
        onProjectCodeChange(nextValue);
    }

    function handleSubmit(): void {
        if (trimmedProjectCode.length === 0) {
            setProjectCodeErrorRequested(true);
            projectCodeInputRef.current?.focus();
            return;
        }

        onSubmit();
    }

    return (
        <>
            <div className="flex h-full min-h-0 flex-col bg-surface-raised">
                <SheetHeader className="flex-row items-center gap-2 border-b border-border-subtle pb-3.5 pl-[calc(1.25rem+env(safe-area-inset-left))] pr-[calc(4rem+env(safe-area-inset-right))] pt-[calc(0.875rem+env(safe-area-inset-top))]">
                    <div className="min-w-0 flex-1">
                        <SheetTitle
                            ref={titleRef}
                            tabIndex={-1}
                            className="rounded-sm text-lg font-bold leading-6 text-content-heading outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            ตะกร้ารายการเบิก
                        </SheetTitle>
                        <SheetDescription className="text-sm leading-5 tabular-nums text-content-muted">
                            {cartSize} รายการ · รวม {cartCount} ชิ้น
                        </SheetDescription>
                    </div>
                    <Button
                        type="button"
                        variant="ghost"
                        onClick={() => setIsClearConfirmOpen(true)}
                        disabled={submitting}
                        className="min-h-11 shrink-0 px-3 text-sm font-semibold text-status-danger-foreground hover:bg-status-danger-surface hover:text-status-danger-strong"
                    >
                        ล้างตะกร้า
                    </Button>
                </SheetHeader>

                <ul
                    aria-label="รายการในตะกร้า"
                    className="min-h-0 flex-1 space-y-2.5 overflow-y-auto py-3 pl-[calc(1.25rem+env(safe-area-inset-left))] pr-[calc(1.25rem+env(safe-area-inset-right))]"
                >
                    {items.map((cartItem) => (
                        <CartRow
                            key={cartItem.variant.id}
                            item={cartItem}
                            onRemove={() => onRemove(cartItem.variant.id)}
                            onChangeQuantity={(delta) =>
                                onChangeQuantity(cartItem.variant.id, delta)
                            }
                            disabled={isLocked}
                        />
                    ))}
                </ul>

                <div className="space-y-3 border-t border-border-subtle bg-surface-subtle pb-[calc(1.125rem+env(safe-area-inset-bottom))] pl-[calc(1.25rem+env(safe-area-inset-left))] pr-[calc(1.25rem+env(safe-area-inset-right))] pt-3.5">
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-3">
                            <Label
                                htmlFor={PROJECT_CODE_INPUT_ID}
                                className="gap-1 text-sm font-semibold leading-5 text-content-strong"
                            >
                                ชื่อย่อโครงการ
                                <span
                                    aria-hidden="true"
                                    className="text-status-danger-foreground"
                                >
                                    *
                                </span>
                            </Label>
                            <span
                                aria-hidden="true"
                                className="text-xs tabular-nums text-content-muted"
                            >
                                {projectCode.length}/{STOCK_PROJECT_CODE_MAX_LENGTH}
                            </span>
                        </div>
                        <Input
                            ref={projectCodeInputRef}
                            id={PROJECT_CODE_INPUT_ID}
                            name={PROJECT_CODE_INPUT_ID}
                            autoComplete="off"
                            value={projectCode}
                            maxLength={STOCK_PROJECT_CODE_MAX_LENGTH}
                            onChange={(event) =>
                                handleProjectCodeChange(event.target.value)
                            }
                            placeholder="ระบุชื่อย่อโครงการ"
                            disabled={isLocked}
                            aria-required="true"
                            aria-invalid={showProjectCodeError ? true : undefined}
                            aria-describedby={PROJECT_CODE_HINT_ID}
                            className={cn(
                                "h-11 border-border-subtle bg-surface-raised font-medium uppercase tracking-normal text-content-primary placeholder:text-content-muted focus-visible:border-action-primary-border-strong focus-visible:ring-action-primary-border",
                                showProjectCodeError &&
                                    "border-2 border-status-danger-solid aria-invalid:border-status-danger-solid focus-visible:border-status-danger-solid focus-visible:ring-status-danger-focus",
                            )}
                        />
                        {showProjectCodeError ? (
                            <p
                                id={PROJECT_CODE_HINT_ID}
                                className="flex items-center gap-1.5 text-[13px] font-semibold leading-5 text-status-danger-foreground"
                            >
                                <AlertCircle
                                    className="size-4 shrink-0"
                                    aria-hidden="true"
                                />
                                กรอกชื่อย่อโครงการก่อนยืนยันการเบิก
                            </p>
                        ) : (
                            <p
                                id={PROJECT_CODE_HINT_ID}
                                className="text-[13px] leading-5 text-content-muted"
                            >
                                ใช้อ้างอิงคำขอเบิก ตัวพิมพ์ใหญ่ ไม่เกิน{" "}
                                {STOCK_PROJECT_CODE_MAX_LENGTH} ตัวอักษร
                            </p>
                        )}
                    </div>
                    {unconfirmed ? <StockUnconfirmedRequestNotice /> : null}
                    <Button
                        ref={submitButtonRef}
                        type="button"
                        onClick={handleSubmit}
                        disabled={submitting || cartSize === 0}
                        className="h-12 w-full bg-action-primary-solid text-base font-bold text-content-on-brand shadow-sm transition-colors duration-200 hover:bg-action-primary-solid-hover"
                    >
                        {submitting ? (
                            <>
                                <Loader2
                                    className="size-5 animate-spin"
                                    aria-hidden="true"
                                />
                                กำลังส่งคำขอเบิก…
                            </>
                        ) : unconfirmed ? (
                            STOCK_REQUEST_RETRY_LABEL
                        ) : (
                            <>
                                <CheckCircle2
                                    className="size-5"
                                    aria-hidden="true"
                                />
                                ยืนยันการเบิก · {cartCount} ชิ้น
                            </>
                        )}
                    </Button>
                </div>
            </div>

            <StockUnconfirmedClearDialog
                open={isClearConfirmOpen && unconfirmed}
                ownRequestsTab={canReadOwnRequests ? "ประวัติการเบิก" : null}
                fallbackFocusRef={titleRef}
                onOpenChange={setIsClearConfirmOpen}
                onClear={onClear}
            />

            <Dialog
                open={isClearConfirmOpen && !unconfirmed}
                onOpenChange={(open) => {
                    if (!submitting) {
                        setIsClearConfirmOpen(open);
                    }
                }}
            >
                <DialogContent scrollMode="content" className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="text-status-danger-strong">
                            ล้างตะกร้า?
                        </DialogTitle>
                        <DialogDescription>
                            ลบทั้ง {cartSize} รายการและชื่อย่อโครงการออกจากตะกร้า ย้อนกลับไม่ได้
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                        <Button
                            variant="outline"
                            onClick={() => setIsClearConfirmOpen(false)}
                            disabled={submitting}
                        >
                            ไม่ล้าง
                        </Button>
                        <Button
                            variant="destructive"
                            onClick={() => {
                                onClear();
                                setIsClearConfirmOpen(false);
                            }}
                            disabled={submitting}
                        >
                            ล้างตะกร้า
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

const QUANTITY_DIGITS_PATTERN = /^\d+$/;

function parseQuantityDraft(draft: string): number | null {
    const trimmed = draft.trim();
    if (!QUANTITY_DIGITS_PATTERN.test(trimmed)) {
        return null;
    }

    const parsed = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

const stepperButtonClassName =
    "h-11 w-11 rounded-none text-content-body transition-colors duration-200 hover:bg-action-primary-surface hover:text-action-primary-foreground";

function CartRow(props: {
    item: BrowseCartItem;
    onRemove: () => void;
    onChangeQuantity: (delta: number) => void;
    disabled: boolean;
}) {
    const { item, onChangeQuantity } = props;
    const [draft, setDraft] = useState(String(item.qty));
    const [isEditing, setIsEditing] = useState(false);
    const [showClampNotice, setShowClampNotice] = useState(false);
    const skipNextBlurCommitRef = useRef(false);
    const imageUrl = item.variant.imageUrl ?? item.item.imageUrl ?? null;
    const availableQuantity = getVariantAvailableQuantity(item.variant);
    const displayName = getVariantDisplayName(item.item.name, item.variant);
    const attributeSummary = getVariantAttributeSummary(
        item.variant.attributeValues,
    );
    const unit = item.variant.unit;
    const isAtLimit = item.qty >= availableQuantity;

    function commitDraft(): void {
        const parsed = parseQuantityDraft(draft);
        if (parsed === null) {
            setDraft(String(item.qty));
            return;
        }

        const target = Math.max(1, Math.min(parsed, availableQuantity));
        setShowClampNotice(parsed > availableQuantity);
        setDraft(String(target));
        if (target !== item.qty) {
            onChangeQuantity(target - item.qty);
        }
    }

    function handleStep(delta: number): void {
        setShowClampNotice(false);
        onChangeQuantity(delta);
    }

    function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
        if (event.key === "Enter") {
            event.preventDefault();
            commitDraft();
            return;
        }

        if (event.key === "Escape") {
            // The Sheet ignores this Escape (see STOCK_CART_QUANTITY_INPUT_ATTRIBUTE):
            // here it only cancels the typed value.
            skipNextBlurCommitRef.current = true;
            setDraft(String(item.qty));
            event.currentTarget.blur();
        }
    }

    return (
        <li className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-3 rounded-xl border border-border-subtle bg-surface-raised p-3">
            <div className="size-14 overflow-hidden rounded-lg ring-1 ring-border-subtle">
                {imageUrl ? (
                    <Image
                        src={imageUrl}
                        alt={item.item.name}
                        width={56}
                        height={56}
                        sizes="56px"
                        loading="lazy"
                        unoptimized
                        className="size-14 object-cover"
                    />
                ) : (
                    <div
                        aria-hidden="true"
                        data-testid="stock-cart-row-image-fallback"
                        className="flex size-14 items-center justify-center bg-surface-subtle"
                    >
                        <Package className="size-6 text-content-muted" />
                    </div>
                )}
            </div>

            <div className="min-w-0 space-y-2.5">
                <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                        <p className="break-words text-[15px] font-bold leading-6 text-content-heading">
                            {item.item.name}
                        </p>
                        {attributeSummary ? (
                            <p className="break-words text-[13px] leading-5 text-content-body">
                                {attributeSummary}
                            </p>
                        ) : null}
                    </div>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={props.onRemove}
                        disabled={props.disabled}
                        className="-mr-1.5 -mt-1.5 size-11 shrink-0 rounded-lg text-content-muted transition-colors duration-200 hover:bg-status-danger-surface hover:text-status-danger-foreground"
                        aria-label={`ลบ ${displayName} ออกจากตะกร้า`}
                    >
                        <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                    <div className="flex items-center gap-2">
                        <div
                            role="group"
                            aria-label={`จำนวนที่เบิก ${displayName}`}
                            className="inline-flex h-11 overflow-hidden rounded-lg border border-input"
                        >
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => handleStep(-1)}
                                disabled={props.disabled || item.qty <= 1}
                                className={stepperButtonClassName}
                                aria-label={`ลดจำนวน ${displayName}`}
                            >
                                <Minus className="size-4" aria-hidden="true" />
                            </Button>
                            <input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                autoComplete="off"
                                {...{ [STOCK_CART_QUANTITY_INPUT_ATTRIBUTE]: "" }}
                                value={isEditing ? draft : String(item.qty)}
                                disabled={props.disabled}
                                onFocus={() => {
                                    setDraft(String(item.qty));
                                    setIsEditing(true);
                                }}
                                onChange={(event) =>
                                    setDraft(event.target.value.replace(/\D/g, ""))
                                }
                                onBlur={() => {
                                    if (skipNextBlurCommitRef.current) {
                                        skipNextBlurCommitRef.current = false;
                                    } else {
                                        commitDraft();
                                    }
                                    setIsEditing(false);
                                }}
                                onKeyDown={handleKeyDown}
                                aria-label={`จำนวนที่เบิก ${displayName} (${unit})`}
                                className="h-full w-14 border-x border-border-subtle bg-transparent text-center text-base font-bold tabular-nums text-content-heading outline-none transition-colors focus-visible:bg-action-primary-surface focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-action-primary-ring disabled:cursor-not-allowed disabled:opacity-50"
                            />
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => handleStep(1)}
                                disabled={props.disabled || isAtLimit}
                                className={stepperButtonClassName}
                                aria-label={`เพิ่มจำนวน ${displayName}`}
                            >
                                <Plus className="size-4" aria-hidden="true" />
                            </Button>
                        </div>
                        <span className="text-sm font-semibold text-content-body">
                            {unit}
                        </span>
                    </div>

                    <p aria-live="polite" className="text-[13px] leading-5 tabular-nums">
                        {showClampNotice ? (
                            <span className="font-semibold text-status-warning-foreground">
                                เบิกได้สูงสุด {availableQuantity} {unit}
                            </span>
                        ) : isAtLimit ? (
                            <span className="font-semibold text-status-warning-foreground">
                                เบิกครบจำนวนคงเหลือแล้ว
                            </span>
                        ) : (
                            <span className="text-content-muted">
                                คงเหลือ {availableQuantity} {unit}
                            </span>
                        )}
                    </p>
                </div>
            </div>
        </li>
    );
}
