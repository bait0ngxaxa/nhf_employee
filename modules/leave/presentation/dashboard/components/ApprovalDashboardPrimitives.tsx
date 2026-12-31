import type { ReactElement, ReactNode } from "react";

import { Pagination } from "@/components/Pagination";
import { usePaginationScrollAnchor } from "@/hooks/usePaginationScrollAnchor";
import type { LeaveApprovalPaginationMetadata } from "../hooks/useLeaveApprovals";
import { DASHBOARD_SCROLL_ANCHOR_CLASS } from "@/lib/ui/scroll-anchor";
import { cn } from "@/lib/ui/utils";

/**
 * One paginated approval section: its own scroll anchor wraps the header,
 * filters and list (`children`), with the pagination rendered last. Sections
 * that sit side by side each scroll back to their own top.
 */
export function ApprovalPaginatedSection({
    metadata,
    isFailed = false,
    onPageChange,
    className,
    children,
}: {
    metadata?: LeaveApprovalPaginationMetadata;
    /** `children` show an error. The pagination then stays only as the way back to an earlier page. */
    isFailed?: boolean;
    onPageChange: (page: number) => void;
    className?: string;
    children: ReactNode;
}): ReactElement {
    const { anchorRef, goToPage } = usePaginationScrollAnchor<HTMLDivElement>({
        currentPage: metadata?.currentPage ?? 1,
        totalPages: metadata?.totalPages ?? 1,
        onPageChange,
    });

    return (
        <div ref={anchorRef} className={cn(DASHBOARD_SCROLL_ANCHOR_CLASS, className)}>
            {children}
            {isFailed && metadata?.currentPage === 1 ? null : (
                <ApprovalPagination metadata={metadata} onPageChange={goToPage} />
            )}
        </div>
    );
}

function ApprovalPagination({
    metadata,
    onPageChange,
}: {
    metadata?: LeaveApprovalPaginationMetadata;
    onPageChange: (page: number) => void;
}): ReactElement | null {
    if (!metadata || metadata.totalPages <= 1) {
        return null;
    }

    return (
        <div className="pt-1">
            <Pagination
                currentPage={metadata.currentPage}
                totalPages={metadata.totalPages}
                itemsPerPage={metadata.itemsPerPage}
                onPageChange={onPageChange}
                onPreviousPage={() => onPageChange(metadata.currentPage - 1)}
                onNextPage={() => onPageChange(metadata.currentPage + 1)}
            />
        </div>
    );
}

export function ApprovalSectionHeader({
    title,
    description,
    count,
    tone,
}: {
    title: string;
    description: string;
    count: number;
    tone: "attention" | "info" | "neutral";
}): ReactElement {
    const toneClassName = {
        attention: "border-module-leave-badge-border bg-module-leave-badge-surface text-module-leave-badge-foreground",
        info: "border-status-info-border-subtle bg-status-info-surface text-status-info-strong",
        neutral: "border-border-subtle bg-surface-subtle text-content-body",
    }[tone];

    return (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
                <h2 className="text-xl/7 font-semibold tracking-tight text-content-heading">{title}</h2>
                <p className="mt-1 max-w-2xl text-sm/6 text-content-secondary">{description}</p>
            </div>
            <span className={cn("w-fit rounded-full border px-3 py-1 text-sm font-medium", toneClassName)}>
                {count} รายการ
            </span>
        </div>
    );
}
