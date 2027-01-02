"use client";

import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
import { toast } from "sonner";
import { apiPost } from "@/lib/client/api-client";
import { isSubmissionUnconfirmed } from "@/lib/client/unconfirmed-submission";
import { API_ROUTES } from "@/lib/ssot/routes";
import { ensureStockApiSuccess } from "./stockAdminInventory.shared";
import {
    type BrowseCartItem,
    type StockBrowseItem,
    type StockBrowseVariant,
    getPreferredVariant,
    getVariantAvailableQuantity,
} from "./stockVariant.shared";
import { normalizeStockProjectCode } from "./stockBrowseCart.shared";
import {
    buildStockRequestPayload,
    createPayloadSignature,
} from "./stockRequestSubmission";
import {
    getStockBrowseCartStorageKey,
    getStockBrowseCartStore,
    type StockBrowseCartStore,
} from "./stockBrowseCart.store";
export { clearStockBrowseCart } from "./stockBrowseCart.store";

export const STOCK_CART_LOCKED_MESSAGE =
    "ยังไม่รู้ผลการส่งคำขอเบิกเดิม กรุณายืนยันผลในตะกร้าก่อนเพิ่มรายการ";

export type StockCartAvailabilityReconciliation = {
    changed: boolean;
    adjustedCount: number;
    removedCount: number;
};

export type StockCartVariantAvailability = {
    id: number;
    availableQuantity: number;
};

const NO_RECONCILIATION: StockCartAvailabilityReconciliation = {
    changed: false,
    adjustedCount: 0,
    removedCount: 0,
};

type CartAvailabilityReconciliationOutcome = {
    nextCart: Map<number, BrowseCartItem>;
    result: StockCartAvailabilityReconciliation;
};

type UseStockBrowseCartParams = {
    userId: number | string | null | undefined;
    canCreateRequests: boolean;
    onSubmitted: () => void;
    onSubmitError?: (error: unknown) => void | Promise<void>;
    submitRequest?: StockRequestSubmitter;
};

export type StockRequestSubmitter = (
    payload: ReturnType<typeof buildStockRequestPayload>,
    idempotencyKey: string,
) => Promise<void>;

type UseStockBrowseCartResult = {
    cartCount: number;
    cartItems: BrowseCartItem[];
    cartQuantityByItemId: Map<number, number>;
    cartSize: number;
    projectCode: string;
    recentlyAddedItemId: number | null;
    submitting: boolean;
    /** The cart was sent, its result is not known, and nothing is being sent now. */
    unconfirmed: boolean;
    addDirectItem: (item: StockBrowseItem) => void;
    addVariantToCart: (
        item: StockBrowseItem,
        variant: StockBrowseVariant,
        quantity: number,
    ) => void;
    addVariantsToCart: (
        item: StockBrowseItem,
        variants: ReadonlyArray<{
            variant: StockBrowseVariant;
            quantity: number;
        }>,
    ) => void;
    /**
     * Tells the user when the cart is locked. Reads the store, so a catalog card
     * that did not render again still gets the current answer.
     */
    canAddToCart: () => boolean;
    clearCart: () => void;
    removeFromCart: (variantId: number) => void;
    reconcileAvailability: (
        catalogItems: ReadonlyArray<StockBrowseItem>,
    ) => StockCartAvailabilityReconciliation;
    reconcileVariantAvailability: (
        variants: ReadonlyArray<StockCartVariantAvailability>,
    ) => StockCartAvailabilityReconciliation;
    setProjectCode: (value: string) => void;
    submitRequest: () => Promise<void>;
    updateCartQuantity: (variantId: number, delta: number) => void;
};

function buildCartQuantityByItemId(
    cartItems: BrowseCartItem[],
): Map<number, number> {
    const quantityByItemId = new Map<number, number>();

    for (const cartItem of cartItems) {
        quantityByItemId.set(
            cartItem.item.id,
            (quantityByItemId.get(cartItem.item.id) ?? 0) + cartItem.qty,
        );
    }

    return quantityByItemId;
}

function reconcileCartVariantAvailability(
    cart: Map<number, BrowseCartItem>,
    variants: ReadonlyArray<StockCartVariantAvailability>,
): CartAvailabilityReconciliationOutcome {
    const availabilityByVariantId = new Map<number, number>();
    for (const variant of variants) {
        if (Number.isFinite(variant.availableQuantity)) {
            availabilityByVariantId.set(
                variant.id,
                Math.max(0, variant.availableQuantity),
            );
        }
    }

    let nextCart = cart;
    let changed = false;
    let adjustedCount = 0;
    let removedCount = 0;

    for (const cartItem of cart.values()) {
        const latestAvailableQuantity = availabilityByVariantId.get(
            cartItem.variant.id,
        );
        if (latestAvailableQuantity === undefined) {
            continue;
        }

        if (latestAvailableQuantity === 0) {
            if (!changed) nextCart = new Map(cart);
            nextCart.delete(cartItem.variant.id);
            changed = true;
            removedCount += 1;
            continue;
        }

        const nextQuantity = Math.min(cartItem.qty, latestAvailableQuantity);
        if (
            cartItem.variant.availableQuantity === latestAvailableQuantity
            && cartItem.qty === nextQuantity
        ) {
            continue;
        }

        if (!changed) nextCart = new Map(cart);
        nextCart.set(cartItem.variant.id, {
            ...cartItem,
            variant: {
                ...cartItem.variant,
                availableQuantity: latestAvailableQuantity,
            },
            qty: nextQuantity,
        });
        changed = true;
        if (cartItem.qty !== nextQuantity) {
            adjustedCount += 1;
        }
    }

    return {
        nextCart,
        result: { changed, adjustedCount, removedCount },
    };
}

function reconcileCartAvailability(
    cart: Map<number, BrowseCartItem>,
    catalogItems: ReadonlyArray<StockBrowseItem>,
): CartAvailabilityReconciliationOutcome {
    const variants: StockCartVariantAvailability[] = [];
    for (const catalogItem of catalogItems) {
        for (const variant of catalogItem.variants ?? []) {
            variants.push({
                id: variant.id,
                availableQuantity: variant.availableQuantity,
            });
        }
    }

    return reconcileCartVariantAvailability(cart, variants);
}

function readErrorStatus(error: unknown): number | undefined {
    return error instanceof Error
        && "status" in error
        && typeof error.status === "number"
        ? error.status
        : undefined;
}

export function useStockBrowseCart({
    userId,
    canCreateRequests,
    onSubmitted,
    onSubmitError,
    submitRequest: submitRequestTransport = submitDashboardStockRequest,
}: UseStockBrowseCartParams): UseStockBrowseCartResult {
    const storageKey = getStockBrowseCartStorageKey(userId);
    const store = useMemo(
        () => getStockBrowseCartStore(storageKey),
        [storageKey],
    );
    const snapshot = useSyncExternalStore(
        store.subscribe,
        store.getSnapshot,
        store.getServerSnapshot,
    );
    const [recentlyAddedItemId, setRecentlyAddedItemId] = useState<number | null>(null);
    const activeStoreRef = useRef<StockBrowseCartStore>(store);
    const isCurrentStore = useCallback(
        (): boolean => activeStoreRef.current === store,
        [store],
    );
    const submitting = snapshot.sending;
    const unconfirmed = snapshot.pendingIdempotency !== null && !submitting;

    useEffect(() => {
        activeStoreRef.current = store;
    }, [store]);

    useEffect(() => {
        if (recentlyAddedItemId === null) {
            return;
        }

        const timeoutId = window.setTimeout(() => {
            setRecentlyAddedItemId(null);
        }, 1100);

        return () => {
            window.clearTimeout(timeoutId);
        };
    }, [recentlyAddedItemId]);

    function canAddToCart(): boolean {
        if (!canCreateRequests || !isCurrentStore()) {
            return false;
        }
        if (store.isLocked()) {
            toast.error(STOCK_CART_LOCKED_MESSAGE);
            return false;
        }
        return true;
    }

    function addVariantsToCart(
        item: StockBrowseItem,
        variants: ReadonlyArray<{
            variant: StockBrowseVariant;
            quantity: number;
        }>,
    ): void {
        if (variants.length === 0 || !canAddToCart()) {
            return;
        }

        store.update((currentSnapshot) => {
            const next = new Map(currentSnapshot.cart);

            for (const entry of variants) {
                if (entry.quantity <= 0) {
                    continue;
                }

                const existing = next.get(entry.variant.id);
                const maxQuantity = getVariantAvailableQuantity(entry.variant);
                const nextQuantity = Math.min(
                    maxQuantity,
                    (existing?.qty ?? 0) + Math.max(1, entry.quantity),
                );

                if (nextQuantity === 0) {
                    next.delete(entry.variant.id);
                    continue;
                }

                next.set(entry.variant.id, {
                    item,
                    variant: entry.variant,
                    qty: nextQuantity,
                });
            }

            return { ...currentSnapshot, cart: next };
        });
        setRecentlyAddedItemId(item.id);
    }

    function addVariantToCart(
        item: StockBrowseItem,
        variant: StockBrowseVariant,
        quantity: number,
    ): void {
        addVariantsToCart(item, [{ variant, quantity }]);
    }

    function addDirectItem(item: StockBrowseItem): void {
        if (!canAddToCart()) {
            return;
        }
        const defaultVariant = getPreferredVariant(item);
        if (!defaultVariant || getVariantAvailableQuantity(defaultVariant) === 0) {
            toast.error("รายการนี้ไม่มีสต็อกพร้อมเบิก");
            return;
        }

        addVariantToCart(item, defaultVariant, 1);
    }

    function removeFromCart(variantId: number): void {
        if (!canCreateRequests || !isCurrentStore()) {
            return;
        }
        store.update((currentSnapshot) => {
            if (!currentSnapshot.cart.has(variantId)) {
                return currentSnapshot;
            }

            const next = new Map(currentSnapshot.cart);
            next.delete(variantId);
            return { ...currentSnapshot, cart: next };
        });
    }

    function updateCartQuantity(variantId: number, delta: number): void {
        if (!canCreateRequests || !isCurrentStore()) {
            return;
        }
        store.update((currentSnapshot) => {
            const existing = currentSnapshot.cart.get(variantId);

            if (!existing) {
                return currentSnapshot;
            }

            const nextQuantity = Math.min(
                getVariantAvailableQuantity(existing.variant),
                Math.max(0, existing.qty + delta),
            );
            if (nextQuantity === existing.qty) {
                return currentSnapshot;
            }

            const next = new Map(currentSnapshot.cart);

            if (nextQuantity === 0) {
                next.delete(variantId);
                return { ...currentSnapshot, cart: next };
            }

            next.set(variantId, {
                ...existing,
                qty: nextQuantity,
            });
            return { ...currentSnapshot, cart: next };
        });
    }

    function clearCart(): void {
        if (!isCurrentStore()) {
            return;
        }
        store.setEmpty();
    }

    function updateProjectCode(value: string): void {
        if (!isCurrentStore()) {
            return;
        }
        const nextProjectCode = normalizeStockProjectCode(value);
        store.update((currentSnapshot) => {
            if (currentSnapshot.projectCode === nextProjectCode) {
                return currentSnapshot;
            }

            return {
                ...currentSnapshot,
                projectCode: nextProjectCode,
            };
        });
    }

    const reconcileAvailability = useCallback(
        (catalogItems: ReadonlyArray<StockBrowseItem>): StockCartAvailabilityReconciliation => {
            if (!isCurrentStore()) {
                return NO_RECONCILIATION;
            }
            store.ensureClientReady();
            const outcome = reconcileCartAvailability(
                store.getSnapshot().cart,
                catalogItems,
            );
            const applied = outcome.result.changed
                && store.update((currentSnapshot) => ({
                    ...currentSnapshot,
                    cart: outcome.nextCart,
                }));
            return applied ? outcome.result : NO_RECONCILIATION;
        },
        [isCurrentStore, store],
    );
    const reconcileVariantAvailability = useCallback(
        (
            variants: ReadonlyArray<StockCartVariantAvailability>,
        ): StockCartAvailabilityReconciliation => {
            if (!isCurrentStore()) {
                return NO_RECONCILIATION;
            }
            store.ensureClientReady();
            const outcome = reconcileCartVariantAvailability(
                store.getSnapshot().cart,
                variants,
            );
            const applied = outcome.result.changed
                && store.update((currentSnapshot) => ({
                    ...currentSnapshot,
                    cart: outcome.nextCart,
                }));
            return applied ? outcome.result : NO_RECONCILIATION;
        },
        [isCurrentStore, store],
    );

    async function submitRequest(): Promise<void> {
        if (!canCreateRequests || !isCurrentStore() || submitting) {
            return;
        }

        store.ensureClientReady();
        const currentSnapshot = store.getSnapshot();
        if (currentSnapshot.cart.size === 0) {
            return;
        }

        const normalizedProjectCode = normalizeStockProjectCode(
            currentSnapshot.projectCode,
        );
        if (!normalizedProjectCode) {
            toast.error("กรุณาระบุชื่อย่อโครงการ");
            return;
        }

        const payload = buildStockRequestPayload(
            normalizedProjectCode,
            currentSnapshot.cart,
        );
        const attempt = store.beginSubmission(createPayloadSignature(payload));
        if (!attempt) {
            return;
        }

        try {
            await submitRequestTransport(payload, attempt.key);
        } catch (error: unknown) {
            // Stock saves the whole request or nothing, so its 409 is a refusal too.
            const mayBeSaved = isSubmissionUnconfirmed({
                status: readErrorStatus(error),
                refused: true,
                retry: attempt.retry,
            });
            // Settled first: `onSubmitError` adjusts an unlocked cart to the stock.
            const settled = store.settleSubmission(
                attempt.key,
                mayBeSaved ? "unconfirmed" : "refused",
            );
            if (!settled || !isCurrentStore()) {
                return;
            }
            try {
                await onSubmitError?.(error);
            } catch {
                // A reconciliation failure must not hide the original mutation error.
            }
            if (isCurrentStore()) {
                toast.error(error instanceof Error ? error.message : "เกิดข้อผิดพลาด");
            }
            return;
        }

        if (store.settleSubmission(attempt.key, "saved") && isCurrentStore()) {
            toast.success("ส่งคำขอเบิกวัสดุเรียบร้อยแล้ว");
            onSubmitted();
        }
    }

    const cartItems = useMemo(
        () => Array.from(snapshot.cart.values()),
        [snapshot.cart],
    );
    const cartCount = useMemo(
        () => cartItems.reduce((sum, cartItem) => sum + cartItem.qty, 0),
        [cartItems],
    );
    const cartQuantityByItemId = useMemo(
        () => buildCartQuantityByItemId(cartItems),
        [cartItems],
    );

    return {
        cartCount,
        cartItems,
        cartQuantityByItemId,
        cartSize: snapshot.cart.size,
        projectCode: snapshot.projectCode,
        recentlyAddedItemId,
        submitting,
        unconfirmed,
        addDirectItem,
        addVariantToCart,
        addVariantsToCart,
        canAddToCart,
        clearCart,
        removeFromCart,
        reconcileAvailability,
        reconcileVariantAvailability,
        setProjectCode: updateProjectCode,
        submitRequest,
        updateCartQuantity,
    };
}

async function submitDashboardStockRequest(
    payload: ReturnType<typeof buildStockRequestPayload>,
    idempotencyKey: string,
): Promise<void> {
    ensureStockApiSuccess(
        await apiPost(API_ROUTES.stock.requests, payload, {
            headers: { "Idempotency-Key": idempotencyKey },
        }),
        "เกิดข้อผิดพลาด",
    );
}
