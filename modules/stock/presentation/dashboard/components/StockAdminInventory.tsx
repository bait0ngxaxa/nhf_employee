"use client";

import { useState } from "react";
import { PackageSearch, PackagePlus, Plus } from "lucide-react";
import { Pagination } from "@/components/Pagination";
import { Button } from "@/components/ui/button";
import { usePaginationScrollAnchor } from "@/hooks/usePaginationScrollAnchor";
import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { cn } from "@/lib/ui/utils";
import { toast } from "sonner";
import { useStockDataContext, useStockUIContext } from "../context";
import { STOCK_ADMIN_ITEMS_LIMIT as ITEMS_PER_PAGE } from "../context/provider.shared";
import type { StockCategory, StockItem } from "../context/types";
import { AddItemDialog } from "./StockInventoryAddItemDialog";
import { AddCategoryDialog } from "./StockInventoryDialogs";
import { EditItemDialog } from "./StockInventoryEditDialog";
import { StockBrowseFilters } from "./StockBrowseFilters";
import { StockInventoryTable } from "./StockInventoryTable";
import { StockEmptyState } from "./StockLoadingState";
import { StockInventorySkeleton } from "./StockSkeletons";
import { STOCK_ADMIN_TEXT } from "./stockAdminInventory.shared";

export function StockAdminInventory() {
    const {
        items,
        categories,
        isLoading,
        refreshItems,
        refreshCategories,
        totalItems,
        stockCapabilities,
    } = useStockDataContext();
    const canManageInventory = stockCapabilities.canManageInventory;
    const {
        itemsPage,
        setItemsPage,
        searchQuery,
        setSearchQuery,
        selectedCategoryId,
        setSelectedCategoryId,
    } = useStockUIContext();
    const totalPages = Math.max(1, Math.ceil(totalItems / ITEMS_PER_PAGE));
    const { anchorRef, goToPage } = usePaginationScrollAnchor<HTMLDivElement>({
        currentPage: itemsPage,
        totalPages,
        onPageChange: setItemsPage,
    });
    const isInitialLoading = isLoading && items.length === 0;

    return (
        <div ref={anchorRef} className={cn(DASHBOARD_SCROLL_ANCHOR_CLASS, "space-y-4")}>
            <StockBrowseFilters
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                selectedCategoryId={selectedCategoryId}
                onCategoryChange={setSelectedCategoryId}
                categories={categories}
            />

            <StockInventoryCapabilitySession
                key={canManageInventory ? "can-manage-inventory" : "read-only-inventory"}
                items={items}
                categories={categories}
                isInitialLoading={isInitialLoading}
                canManageInventory={canManageInventory}
                totalPages={totalPages}
                itemsPage={itemsPage}
                onPageChange={goToPage}
                onPreviousPage={() => goToPage(itemsPage - 1)}
                onNextPage={() => goToPage(itemsPage + 1)}
                refreshItems={refreshItems}
                refreshCategories={refreshCategories}
            />
        </div>
    );
}

type StockInventoryCapabilitySessionProps = {
    items: StockItem[];
    categories: StockCategory[];
    isInitialLoading: boolean;
    canManageInventory: boolean;
    totalPages: number;
    itemsPage: number;
    onPageChange: (page: number) => void;
    onPreviousPage: () => void;
    onNextPage: () => void;
    refreshItems: () => void;
    refreshCategories: () => void;
};

function StockInventoryCapabilitySession({
    items,
    categories,
    isInitialLoading,
    canManageInventory,
    totalPages,
    itemsPage,
    onPageChange,
    onPreviousPage,
    onNextPage,
    refreshItems,
    refreshCategories,
}: StockInventoryCapabilitySessionProps) {
    const [showAddItem, setShowAddItem] = useState(false);
    const [addItemSessionId, setAddItemSessionId] = useState(0);
    const [editingItem, setEditingItem] = useState<StockItem | null>(null);
    const [showAddCategory, setShowAddCategory] = useState(false);

    return (
        <>
            <div className="flex flex-wrap gap-3">
                <Button
                    className="h-11 bg-action-primary-solid px-5 font-semibold text-content-on-brand shadow-sm transition-colors hover:bg-action-primary-solid-hover"
                    onClick={() => {
                        if (canManageInventory) {
                            setAddItemSessionId((current) => current + 1);
                            setShowAddItem(true);
                        }
                    }}
                    disabled={!canManageInventory}
                >
                    <Plus className="mr-1.5 h-4 w-4" /> {STOCK_ADMIN_TEXT.addItem}
                </Button>
                <Button
                    variant="outline"
                    className="h-11 border-border-subtle px-5 font-medium text-content-secondary transition-colors hover:border-action-primary-border hover:bg-action-primary-surface hover:text-action-primary-foreground"
                    onClick={() => {
                        if (canManageInventory) setShowAddCategory(true);
                    }}
                    disabled={!canManageInventory}
                >
                    <PackagePlus className="mr-1.5 h-4 w-4" />
                    {STOCK_ADMIN_TEXT.addCategory}
                </Button>
            </div>

            {isInitialLoading ? (
                <StockInventorySkeleton />
            ) : items.length === 0 ? (
                <StockEmptyState
                    icon={<PackageSearch className="h-6 w-6" aria-hidden="true" />}
                    message="ไม่พบรายการวัสดุตามเงื่อนไขที่เลือก"
                />
            ) : (
                <>
                    <StockInventoryTable
                        items={items}
                        canManageInventory={canManageInventory}
                        onAdjust={(item) => {
                            if (canManageInventory) setEditingItem(item);
                        }}
                        onDeleted={(message) => {
                            toast.success(message);
                            refreshItems();
                        }}
                        onDeleteError={(message) => {
                            toast.error(message);
                        }}
                    />

                    <Pagination
                        currentPage={itemsPage}
                        totalPages={totalPages}
                        itemsPerPage={ITEMS_PER_PAGE}
                        onPageChange={onPageChange}
                        onPreviousPage={onPreviousPage}
                        onNextPage={onNextPage}
                    />
                </>
            )}

            <AddItemDialog
                open={showAddItem}
                sessionId={addItemSessionId}
                onClose={() => setShowAddItem(false)}
                categories={categories}
                canManageInventory={canManageInventory}
                onSuccess={() => {
                    refreshItems();
                    setShowAddItem(false);
                }}
            />

            {editingItem && (
                <EditItemDialog
                    item={editingItem}
                    categories={categories}
                    canManageInventory={canManageInventory}
                    onClose={() => setEditingItem(null)}
                    onSuccess={() => {
                        refreshItems();
                        setEditingItem(null);
                    }}
                />
            )}

            <AddCategoryDialog
                open={showAddCategory}
                onClose={() => setShowAddCategory(false)}
                canManageInventory={canManageInventory}
                onSuccess={() => {
                    refreshCategories();
                    setShowAddCategory(false);
                }}
            />
        </>
    );
}
