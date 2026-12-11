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
 * Nearest ancestor that actually scrolls vertically, or `null` when the document
 * scrolls (LIFF). `scrollHeight > clientHeight` is required: an ancestor whose
 * `overflow-x` is not `visible` computes `overflow-y: visible` to `auto` even
 * when it never scrolls vertically. `hidden` / `clip` ancestors are skipped.
 */
function findScrollContainer(element: HTMLElement): HTMLElement | null {
    for (let node = element.parentElement; node; node = node.parentElement) {
        const { overflowY } = window.getComputedStyle(node);
        const scrollable = overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay";
        if (scrollable && node.scrollHeight > node.clientHeight) return node;
    }
    return null; // the document scrolls (LIFF)
}

/**
 * Whether the anchor's top edge, minus its own `scroll-margin-top`, is at or
 * below the top of its scroll container's visible area. Only the top edge is
 * checked: the user pressed a control at the bottom of the section, so its top
 * is either visible or above the visible area.
 */
function isAnchorTopVisible(anchor: HTMLElement): boolean {
    const rect = anchor.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false; // not measurable → keep scrolling
    const margin = Number.parseFloat(window.getComputedStyle(anchor).scrollMarginTop) || 0;
    const container = findScrollContainer(anchor);
    const visibleTop = container ? container.getBoundingClientRect().top + container.clientTop : 0;
    return rect.top - margin >= visibleTop - 1; // 1px tolerance for subpixel layout
}

/**
 * Changes page from a user pagination action and, when the top of the list
 * section is not visible, brings it back into view.
 *
 * Scrolling lives here, in the user action, rather than in an effect on the
 * page value: programmatic page changes (clamping, filter resets, Back/Forward)
 * must not move the viewport. `scrollIntoView` scrolls whichever ancestor is the
 * scroll container, so it works for both nested containers and the document.
 *
 * The scroll is skipped when the anchor's top edge, minus its
 * `scroll-margin-top`, is already inside its scroll container's visible area
 * (the margin is the dashboard `<main>` padding or the LIFF sticky header, from
 * `lib/ui/scroll-anchor.ts`). Visibility is measured once, before
 * `onPageChange`, so it reflects what the user saw when they clicked. An anchor
 * that cannot be measured (zero-size rect: not laid out, `display: none`, jsdom)
 * is treated as not visible and scrolls.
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

            const anchor = anchorRef.current;
            const needsScroll = anchor !== null && !isAnchorTopVisible(anchor);
            onPageChange(nextPage);
            if (!needsScroll) return;
            anchor.scrollIntoView({
                block: "start",
                behavior: prefersReducedMotion() ? "auto" : "smooth",
            });
        },
        [currentPage, onPageChange, totalPages],
    );

    return { anchorRef, goToPage };
}
