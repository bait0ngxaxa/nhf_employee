"use client";

import {
    buildStockRequestPayload,
    createPayloadSignature,
    createPendingRequestIdempotency,
    parsePendingIdempotency,
    type PendingRequestIdempotency,
} from "./stockRequestSubmission";
import { normalizeStockProjectCode } from "./stockBrowseCart.shared";
import type {
    BrowseCartItem,
    StockVariantAttributeValueLike,
} from "./stockVariant.shared";

const STOCK_BROWSE_CART_STORAGE_KEY_PREFIX = "stock:browse-cart:v1:user:";
const STOCK_BROWSE_CART_LEGACY_KEY = "stock:browse-cart:v1";

interface PersistedStockBrowseCartState {
    projectCode: string;
    cartItems: PersistedStockBrowseCartItem[];
    pendingIdempotency?: PendingRequestIdempotency | null;
}

interface PersistedStockBrowseCartItem {
    itemId: number;
    itemName: string;
    itemImageUrl: string | null;
    variantId: number;
    variantSku: string;
    variantUnit: string;
    variantImageUrl: string | null;
    variantAvailableQuantity: number;
    variantAttributeValues?: StockVariantAttributeValueLike[];
    qty: number;
}

export type StockBrowseCartSnapshot = {
    cart: Map<number, BrowseCartItem>;
    projectCode: string;
    /** This cart was sent and its result is not known. It locks the cart. */
    pendingIdempotency: PendingRequestIdempotency | null;
    /** A request of this page is running. It is not stored. */
    sending: boolean;
};

export type StockSubmissionAttempt = {
    key: string;
    /** The cart was already sent before, with an unknown result. */
    retry: boolean;
};

/** `refused` means that the server proved that the cart was not saved. */
export type StockSubmissionResult = "saved" | "refused" | "unconfirmed";

export type StockBrowseCartStore = {
    /** Stores the key before the request is sent. `null` when nothing may be sent. */
    beginSubmission: (payloadSignature: string) => StockSubmissionAttempt | null;
    ensureClientReady: () => void;
    isLocked: () => boolean;
    /**
     * Applies the answer to the attempt with this key. A late answer finds another
     * key, or none, and changes nothing. Tells whether the answer was applied.
     */
    settleSubmission: (key: string, result: StockSubmissionResult) => boolean;
    getServerSnapshot: () => StockBrowseCartSnapshot;
    getSnapshot: () => StockBrowseCartSnapshot;
    setEmpty: () => void;
    clearPersisted: () => void;
    subscribe: (listener: () => void) => () => void;
    /**
     * Changes the cart or the project code. Changes nothing and returns `false`
     * while the cart is locked.
     */
    update: (
        updater: (snapshot: StockBrowseCartSnapshot) => StockBrowseCartSnapshot,
    ) => boolean;
};

const EMPTY_CART = new Map<number, BrowseCartItem>();
const EMPTY_SNAPSHOT: StockBrowseCartSnapshot = {
    cart: EMPTY_CART,
    projectCode: "",
    pendingIdempotency: null,
    sending: false,
};

const stores = new Map<string, StockBrowseCartStore>();

export function getStockBrowseCartStorageKey(
    userId: number | string | null | undefined,
): string | null {
    if (typeof userId === "string") {
        const normalizedUserId = userId.trim();
        return normalizedUserId.length > 0
            ? `${STOCK_BROWSE_CART_STORAGE_KEY_PREFIX}${normalizedUserId}`
            : null;
    }

    if (typeof userId === "number") {
        return `${STOCK_BROWSE_CART_STORAGE_KEY_PREFIX}${userId}`;
    }

    return null;
}

function serializeCartItems(
    cart: ReadonlyMap<number, BrowseCartItem>,
): PersistedStockBrowseCartItem[] {
    return Array.from(cart.values()).map((cartItem) => ({
        itemId: cartItem.item.id,
        itemName: cartItem.item.name,
        itemImageUrl: cartItem.item.imageUrl ?? null,
        variantId: cartItem.variant.id,
        variantSku: cartItem.variant.sku,
        variantUnit: cartItem.variant.unit,
        variantImageUrl: cartItem.variant.imageUrl ?? null,
        variantAvailableQuantity: cartItem.variant.availableQuantity,
        variantAttributeValues: cartItem.variant.attributeValues,
        qty: cartItem.qty,
    }));
}

function isPersistedBrowseCartItem(
    value: unknown,
): value is PersistedStockBrowseCartItem {
    if (!value || typeof value !== "object") {
        return false;
    }

    const maybeItem = value as Record<string, unknown>;
    const maybeQty = maybeItem.qty;
    const itemImageUrl = maybeItem.itemImageUrl;
    const variantImageUrl = maybeItem.variantImageUrl;
    const itemId = maybeItem.itemId;
    const variantId = maybeItem.variantId;
    const variantAvailableQuantity = maybeItem.variantAvailableQuantity;

    if (
        typeof maybeQty !== "number"
        || !Number.isInteger(maybeQty)
        || maybeQty <= 0
    ) {
        return false;
    }
    if (
        typeof itemId !== "number"
        || !Number.isInteger(itemId)
        || itemId <= 0
    ) {
        return false;
    }
    if (
        typeof variantId !== "number"
        || !Number.isInteger(variantId)
        || variantId <= 0
    ) {
        return false;
    }

    return (
        typeof maybeItem.itemName === "string"
        && (
            itemImageUrl === null
            || itemImageUrl === undefined
            || typeof itemImageUrl === "string"
        )
        && typeof maybeItem.variantSku === "string"
        && typeof maybeItem.variantUnit === "string"
        && (
            variantImageUrl === null
            || variantImageUrl === undefined
            || typeof variantImageUrl === "string"
        )
        && typeof variantAvailableQuantity === "number"
        && Number.isFinite(variantAvailableQuantity)
    );
}

function parsePersistedStockBrowseCartState(
    rawValue: string | null,
): PersistedStockBrowseCartState | null {
    if (!rawValue) {
        return null;
    }

    try {
        const parsed: unknown = JSON.parse(rawValue);
        if (!parsed || typeof parsed !== "object") {
            return null;
        }

        const typedParsed = parsed as Record<string, unknown>;
        const rawProjectCode = typedParsed.projectCode;
        const rawCartItems = typedParsed.cartItems;
        const projectCode = typeof rawProjectCode === "string"
            ? normalizeStockProjectCode(rawProjectCode)
            : "";
        const pendingIdempotency = parsePendingIdempotency(
            typedParsed.pendingIdempotency,
        );

        if (!Array.isArray(rawCartItems)) {
            return { projectCode, cartItems: [], pendingIdempotency };
        }

        return {
            projectCode,
            cartItems: rawCartItems.filter(isPersistedBrowseCartItem),
            pendingIdempotency,
        };
    } catch {
        return null;
    }
}

function readPersistedCart(
    storageKey: string,
): PersistedStockBrowseCartState | null {
    try {
        return parsePersistedStockBrowseCartState(
            window.localStorage.getItem(storageKey),
        );
    } catch {
        return null;
    }
}

function writePersistedCart(
    storageKey: string,
    snapshot: StockBrowseCartSnapshot,
): void {
    try {
        window.localStorage.setItem(
            storageKey,
            JSON.stringify({
                projectCode: snapshot.projectCode,
                cartItems: serializeCartItems(snapshot.cart),
                pendingIdempotency: snapshot.pendingIdempotency,
            } satisfies PersistedStockBrowseCartState),
        );
    } catch {
        // Storage can be unavailable or full; the active in-memory cart still works.
    }
}

function hydrateCartItem(
    persistedCartItem: PersistedStockBrowseCartItem,
): BrowseCartItem {
    return {
        item: {
            id: persistedCartItem.itemId,
            name: persistedCartItem.itemName,
            imageUrl: persistedCartItem.itemImageUrl ?? null,
        },
        variant: {
            id: persistedCartItem.variantId,
            sku: persistedCartItem.variantSku,
            unit: persistedCartItem.variantUnit,
            imageUrl: persistedCartItem.variantImageUrl ?? null,
            availableQuantity: persistedCartItem.variantAvailableQuantity,
            attributeValues: persistedCartItem.variantAttributeValues,
        },
        qty: persistedCartItem.qty,
    };
}

function hydratePersistedCart(
    persistedState: PersistedStockBrowseCartState,
): Map<number, BrowseCartItem> {
    const restoredCart = new Map<number, BrowseCartItem>();

    for (const cartItem of persistedState.cartItems) {
        const hydratedCartItem = hydrateCartItem(cartItem);
        restoredCart.set(hydratedCartItem.variant.id, hydratedCartItem);
    }

    return restoredCart;
}

function createSnapshot(
    cart: Map<number, BrowseCartItem>,
    projectCode: string,
    pendingIdempotency: PendingRequestIdempotency | null,
): StockBrowseCartSnapshot {
    if (cart.size === 0 && projectCode === "" && pendingIdempotency === null) {
        return EMPTY_SNAPSHOT;
    }

    return { cart, projectCode, pendingIdempotency, sending: false };
}

function buildPersistedSnapshot(
    persistedState: PersistedStockBrowseCartState,
): StockBrowseCartSnapshot {
    const cart = hydratePersistedCart(persistedState);
    const payloadSignature = createPayloadSignature(
        buildStockRequestPayload(persistedState.projectCode, cart),
    );
    // An empty cart shows no button that could confirm or clear it.
    const pendingIdempotency = cart.size > 0
        && persistedState.pendingIdempotency?.payloadSignature === payloadSignature
        ? persistedState.pendingIdempotency
        : null;

    return createSnapshot(
        cart,
        persistedState.projectCode,
        pendingIdempotency,
    );
}

function arePendingIdempotenciesEqual(
    left: PendingRequestIdempotency | null,
    right: PendingRequestIdempotency | null,
): boolean {
    return left?.payloadSignature === right?.payloadSignature
        && left?.key === right?.key;
}

function areCartsEqual(
    left: ReadonlyMap<number, BrowseCartItem>,
    right: ReadonlyMap<number, BrowseCartItem>,
): boolean {
    if (left.size !== right.size) {
        return false;
    }

    for (const [variantId, cartItem] of left) {
        if (right.get(variantId) !== cartItem) {
            return false;
        }
    }

    return true;
}

function areSnapshotsEqual(
    left: StockBrowseCartSnapshot,
    right: StockBrowseCartSnapshot,
): boolean {
    return left.projectCode === right.projectCode
        && left.sending === right.sending
        && arePendingIdempotenciesEqual(
            left.pendingIdempotency,
            right.pendingIdempotency,
        )
        && areCartsEqual(left.cart, right.cart);
}

function createStore(storageKey: string | null): StockBrowseCartStore {
    let clientReady = storageKey === null;
    let snapshot = EMPTY_SNAPSHOT;
    const listeners = new Set<() => void>();
    const notify = (): void => {
        for (const listener of listeners) {
            listener();
        }
    };

    const ensureClientReady = (): void => {
        if (
            clientReady
            || storageKey === null
            || typeof window === "undefined"
        ) {
            return;
        }

        clientReady = true;
        const persistedState = readPersistedCart(storageKey);
        const nextSnapshot = persistedState === null
            ? EMPTY_SNAPSHOT
            : buildPersistedSnapshot(persistedState);

        if (areSnapshotsEqual(snapshot, nextSnapshot)) {
            return;
        }

        snapshot = nextSnapshot;
        notify();
    };

    /**
     * A running request keeps the store, so that a screen that opens again shares
     * it instead of reading a second copy that the late answer would overwrite.
     */
    const releaseWhenUnused = (): void => {
        if (
            storageKey !== null
            && listeners.size === 0
            && !snapshot.sending
            && stores.get(storageKey) === store
        ) {
            stores.delete(storageKey);
        }
    };

    /** A released store must not write: another one may have changed the cart since. */
    const isWritable = (): boolean => storageKey !== null
        && typeof window !== "undefined"
        && stores.get(storageKey) === store;

    const commit = (nextSnapshot: StockBrowseCartSnapshot): void => {
        if (storageKey === null || areSnapshotsEqual(snapshot, nextSnapshot)) {
            return;
        }

        snapshot = nextSnapshot;
        writePersistedCart(storageKey, snapshot);
        notify();
    };

    const getSnapshot = (): StockBrowseCartSnapshot => snapshot;
    const getServerSnapshot = (): StockBrowseCartSnapshot => EMPTY_SNAPSHOT;

    const update = (
        updater: (currentSnapshot: StockBrowseCartSnapshot) => StockBrowseCartSnapshot,
    ): boolean => {
        if (!isWritable() || isLocked()) {
            return false;
        }

        commit(updater(snapshot));
        return true;
    };

    const isLocked = (): boolean => {
        ensureClientReady();
        return snapshot.pendingIdempotency !== null;
    };

    const beginSubmission = (
        payloadSignature: string,
    ): StockSubmissionAttempt | null => {
        ensureClientReady();
        if (!isWritable() || snapshot.sending) {
            return null;
        }

        const pending = snapshot.pendingIdempotency;
        const attempt = pending ?? createPendingRequestIdempotency(payloadSignature);
        commit({ ...snapshot, pendingIdempotency: attempt, sending: true });
        return { key: attempt.key, retry: pending !== null };
    };

    const settleSubmission = (
        key: string,
        result: StockSubmissionResult,
    ): boolean => {
        if (!snapshot.sending || snapshot.pendingIdempotency?.key !== key) {
            return false;
        }

        commit(result === "saved" ? EMPTY_SNAPSHOT : {
            ...snapshot,
            pendingIdempotency: result === "refused"
                ? null
                : snapshot.pendingIdempotency,
            sending: false,
        });
        releaseWhenUnused();
        return true;
    };

    const setEmpty = (): void => {
        ensureClientReady();
        if (isWritable() && !snapshot.sending) {
            commit(EMPTY_SNAPSHOT);
        }
    };

    const clearPersisted = (): void => {
        if (storageKey === null || typeof window === "undefined") {
            return;
        }

        clientReady = true;
        const changed = !areSnapshotsEqual(snapshot, EMPTY_SNAPSHOT);
        snapshot = EMPTY_SNAPSHOT;
        try {
            window.localStorage.removeItem(storageKey);
        } catch {
            // Logout must continue even when storage is unavailable.
        }
        if (changed) {
            notify();
        }
        releaseWhenUnused();
    };

    const subscribe = (listener: () => void): (() => void) => {
        ensureClientReady();
        listeners.add(listener);
        // StrictMode unsubscribes and subscribes again with the same store.
        if (storageKey !== null && !stores.has(storageKey)) {
            stores.set(storageKey, store);
        }

        return () => {
            listeners.delete(listener);
            releaseWhenUnused();
        };
    };

    const store: StockBrowseCartStore = {
        beginSubmission,
        ensureClientReady,
        isLocked,
        settleSubmission,
        getServerSnapshot,
        getSnapshot,
        setEmpty,
        clearPersisted,
        subscribe,
        update,
    };

    return store;
}

const anonymousStore = createStore(null);

export function getStockBrowseCartStore(
    storageKey: string | null,
): StockBrowseCartStore {
    if (storageKey === null) {
        return anonymousStore;
    }

    const existingStore = stores.get(storageKey);
    if (existingStore) {
        return existingStore;
    }

    const newStore = createStore(storageKey);
    stores.set(storageKey, newStore);
    return newStore;
}

export function clearStockBrowseCart(userId: string): void {
    if (typeof window === "undefined") {
        return;
    }

    const storageKey = getStockBrowseCartStorageKey(userId);
    if (storageKey !== null) {
        const store = stores.get(storageKey);
        if (store) {
            store.clearPersisted();
        } else {
            try {
                window.localStorage.removeItem(storageKey);
            } catch {
                // Logout must continue even when storage is unavailable.
            }
        }
    }

    try {
        window.localStorage.removeItem(STOCK_BROWSE_CART_LEGACY_KEY);
    } catch {
        // Logout must continue even when storage is unavailable.
    }
}
