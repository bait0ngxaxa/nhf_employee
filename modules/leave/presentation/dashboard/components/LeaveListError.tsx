import type { ReactElement } from "react";

import { Pagination } from "@/components/Pagination";
import { ErrorState } from "@/components/ui/state";
import type { LeavePaginationMetadata } from "../../types";

interface LeaveListErrorProps {
    title: string;
    /** Where the user is now: a page that failed still offers the way back. */
    metadata?: LeavePaginationMetadata;
    onRetry: () => void;
    onPageChange: (page: number) => void;
}

/** Takes the place of a list whose filter or page could not be loaded. */
export function LeaveListError({
    title,
    metadata,
    onRetry,
    onPageChange,
}: LeaveListErrorProps): ReactElement {
    return (
        <div className="space-y-4">
            <ErrorState
                compact
                title={title}
                action={{ label: "ลองใหม่", onClick: onRetry }}
            />
            {metadata && metadata.currentPage > 1 ? (
                <Pagination
                    currentPage={metadata.currentPage}
                    totalPages={metadata.totalPages}
                    itemsPerPage={metadata.itemsPerPage}
                    onPageChange={onPageChange}
                    onPreviousPage={() => onPageChange(metadata.currentPage - 1)}
                    onNextPage={() => onPageChange(metadata.currentPage + 1)}
                />
            ) : null}
        </div>
    );
}
