import { useCallback, useRef } from "react";
import type { RefObject } from "react";

interface PaginationScrollAnchorOptions {
    currentPage: number;
    totalPages: number;
    onPageChange: (page: number) => void;
}

interface PaginationScrollAnchor<T extends HTMLElement> {
    anchorRef: RefObject<T | null>;
    goToPage: (page: number) => void;
}

function prefersReducedMotion(): boolean {
    if (typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Changes page from a user pagination action and brings the top of the list
 * section back into view.
 *
 * Scrolling lives here, in the user action, rather than in an effect on the
 * page value: programmatic page changes (clamping, filter resets, Back/Forward)
 * must not move the viewport. `scrollIntoView` scrolls whichever ancestor is the
 * scroll container, so it works for both nested containers and the document.
 */
export function usePaginationScrollAnchor<T extends HTMLElement>({
    currentPage,
    totalPages,
    onPageChange,
}: PaginationScrollAnchorOptions): PaginationScrollAnchor<T> {
    const anchorRef = useRef<T | null>(null);

    const goToPage = useCallback(
        (page: number): void => {
            const lastPage = Math.max(1, totalPages);
            const nextPage = Math.min(lastPage, Math.max(1, page));
            if (nextPage === currentPage) return;

            onPageChange(nextPage);
            anchorRef.current?.scrollIntoView({
                block: "start",
                behavior: prefersReducedMotion() ? "auto" : "smooth",
            });
        },
        [currentPage, onPageChange, totalPages],
    );

    return { anchorRef, goToPage };
}
