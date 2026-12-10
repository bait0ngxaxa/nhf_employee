/**
 * Scroll margins for pagination scroll anchors (see `usePaginationScrollAnchor`).
 *
 * `scrollIntoView({ block: "start" })` aligns the anchor to the edge of its
 * scroll container and ignores that container's padding, so each anchor carries
 * a scroll margin instead. Kept here as the single source of truth; full
 * Tailwind class names so automatic source detection picks them up.
 */

/**
 * Dashboard lists scroll inside `<main id="main">`. Matches its top padding at
 * each breakpoint (`py-4`, `lg:p-6`, `2xl:p-8` in
 * `components/dashboard/layout/DashboardLayoutClient.tsx`); keep the two in sync.
 */
export const DASHBOARD_SCROLL_ANCHOR_CLASS = "scroll-mt-4 lg:scroll-mt-6 2xl:scroll-mt-8";

/**
 * LIFF lists scroll the document under the sticky `LiffHeader`
 * (`components/liff/LiffHeader.tsx`): `min-h-11` link (2.75rem) + `py-2` (1rem)
 * + 1px border + `env(safe-area-inset-top)`, plus about 1rem breathing room.
 */
export const LIFF_SCROLL_ANCHOR_CLASS = "scroll-mt-[calc(4.75rem+env(safe-area-inset-top))]";
