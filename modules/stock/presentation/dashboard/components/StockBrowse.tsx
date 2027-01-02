"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Package } from "lucide-react";
import { Pagination } from "@/components/Pagination";
import { usePaginationScrollAnchor } from "@/hooks/usePaginationScrollAnchor";
import { useAuth } from "@/modules/auth/client";
import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { cn } from "@/lib/ui/utils";
import { useStockDataContext, useStockUIContext } from "../context";
import { STOCK_BROWSE_LIMIT as ITEMS_PER_PAGE } from "../context/provider.shared";
import type { StockItem } from "../context/types";
import { StockBrowseFilters } from "./StockBrowseFilters";
import { StockBrowseGrid } from "./StockBrowseGrid";
import { StockEmptyState } from "./StockLoadingState";
import { StockBrowseSkeleton } from "./StockSkeletons";
import { useStockBrowseCart } from "./useStockBrowseCart";
import type { StockBrowseItem, StockBrowseVariant } from "./stockVariant.shared";

const StockBrowseCartBar = dynamic(
    () => import("./StockBrowseCartBar").then((mod) => mod.StockBrowseCartBar),
    { ssr: false },
);
const StockVariantPickerDialog = dynamic(
    () =>
        import("./StockVariantPickerDialog").then(
            (mod) => mod.StockVariantPickerDialog,
        ),
    { ssr: false },
);

export function StockBrowse() {
    const { user } = useAuth();
    const {
        items,
        categories,
        isLoading,
        refreshRequests,
        totalItems,
        stockCapabilities,
    } = useStockDataContext();
    const canReadCatalog = stockCapabilities.canReadCatalog;
    const canCreateRequests = stockCapabilities.canCreateRequests;
    const {
        searchQuery,
        setSearchQuery,
        selectedCategoryId,
        setSelectedCategoryId,
        itemsPage,
        setItemsPage,
    } = useStockUIContext();
    const {
        cartCount,
        cartItems,
        cartQuantityByItemId,
        cartSize,
        projectCode,
        recentlyAddedItemId,
        submitting,
        unconfirmed,
        addDirectItem,
        addVariantsToCart,
        canAddToCart,
        clearCart,
        removeFromCart,
        setProjectCode,
        submitRequest,
        updateCartQuantity,
    } = useStockBrowseCart({
        userId: user?.id,
        canCreateRequests,
        onSubmitted: refreshRequests,
    });
    const totalPages = Math.max(1, Math.ceil(totalItems / ITEMS_PER_PAGE));
    const { anchorRef, goToPage } = usePaginationScrollAnchor<HTMLDivElement>({
        currentPage: itemsPage,
        totalPages,
        onPageChange: setItemsPage,
    });

    if (!canReadCatalog) {
        return (
            <div
                className="border-y border-status-warning-border bg-status-warning-surface px-4 py-5 text-sm leading-6 text-status-warning-strong"
                role="status"
            >
                บัญชีนี้เปิดรายการวัสดุไม่ได้
            </div>
        );
    }
    const isInitialLoading = isLoading && items.length === 0;

    return (
        <div
            ref={anchorRef}
            className={cn(
                DASHBOARD_SCROLL_ANCHOR_CLASS,
                "space-y-6",
                cartCount > 0 &&
                    "pb-[calc(6rem+env(safe-area-inset-bottom))]",
            )}
        >
            <StockBrowseFilters
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                selectedCategoryId={selectedCategoryId}
                onCategoryChange={setSelectedCategoryId}
                categories={categories}
            />

            {isInitialLoading ? (
                <StockBrowseSkeleton />
            ) : items.length === 0 ? (
                <EmptyState />
            ) : (
                <StockBrowseVariantCapabilitySession
                    key={canCreateRequests ? "can-create-requests" : "read-only-catalog"}
                    items={items}
                    cartQuantityByItemId={cartQuantityByItemId}
                    onAddDirect={addDirectItem}
                    recentlyAddedItemId={recentlyAddedItemId}
                    canCreateRequests={canCreateRequests}
                    canAddToCart={canAddToCart}
                    addVariantsToCart={addVariantsToCart}
                />
            )}

            {!isInitialLoading ? (
                <Pagination
                    currentPage={itemsPage}
                    totalPages={totalPages}
                    itemsPerPage={ITEMS_PER_PAGE}
                    onPageChange={goToPage}
                    onPreviousPage={() => goToPage(itemsPage - 1)}
                    onNextPage={() => goToPage(itemsPage + 1)}
                />
            ) : null}

            {cartCount > 0 && canCreateRequests && (
                <StockBrowseCartBar
                    items={cartItems}
                    cartSize={cartSize}
                    cartCount={cartCount}
                    projectCode={projectCode}
                    submitting={submitting}
                    unconfirmed={unconfirmed}
                    canReadOwnRequests={stockCapabilities.canReadOwnRequests}
                    onProjectCodeChange={setProjectCode}
                    onRemove={removeFromCart}
                    onChangeQuantity={updateCartQuantity}
                    onClear={() => {
                        clearCart();
                        if (unconfirmed) refreshRequests();
                    }}
                    onSubmit={() => void submitRequest()}
                />
            )}

        </div>
    );
}

type StockBrowseVariantCapabilitySessionProps = {
    items: StockItem[];
    cartQuantityByItemId: Map<number, number>;
    onAddDirect: (item: StockItem) => void;
    recentlyAddedItemId: number | null;
    canCreateRequests: boolean;
    canAddToCart: () => boolean;
    addVariantsToCart: (
        item: StockBrowseItem,
        variants: ReadonlyArray<{
            variant: StockBrowseVariant;
            quantity: number;
        }>,
    ) => void;
};

function StockBrowseVariantCapabilitySession({
    items,
    cartQuantityByItemId,
    onAddDirect,
    recentlyAddedItemId,
    canCreateRequests,
    canAddToCart,
    addVariantsToCart,
}: StockBrowseVariantCapabilitySessionProps) {
    const [variantPickerItem, setVariantPickerItem] = useState<StockItem | null>(null);

    return (
        <>
            <StockBrowseGrid
                items={items}
                cartQuantityByItemId={cartQuantityByItemId}
                onAddDirect={onAddDirect}
                onOpenVariantPicker={(item) => {
                    if (canAddToCart()) {
                        setVariantPickerItem(item);
                    }
                }}
                recentlyAddedItemId={recentlyAddedItemId}
                canCreateRequests={canCreateRequests}
            />

            <StockVariantPickerDialog
                item={variantPickerItem}
                open={variantPickerItem !== null && canCreateRequests}
                onClose={() => setVariantPickerItem(null)}
                onConfirm={(selections) => {
                    if (!variantPickerItem || !canCreateRequests) {
                        return;
                    }
                    addVariantsToCart(variantPickerItem, selections);
                    setVariantPickerItem(null);
                }}
            />
        </>
    );
}

function EmptyState() {
    return (
        <StockEmptyState
            icon={<Package className="h-6 w-6" aria-hidden="true" />}
            message="ไม่พบวัสดุที่ค้นหา"
        />
    );
}
