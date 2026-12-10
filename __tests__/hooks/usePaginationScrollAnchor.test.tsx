import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

import { usePaginationScrollAnchor } from "@/hooks/usePaginationScrollAnchor";

const originalScrollIntoView = Element.prototype.scrollIntoView;

interface HarnessProps {
    currentPage: number;
    totalPages: number;
    onPageChange: (page: number) => void;
    attachAnchor?: boolean;
}

function Harness({
    currentPage,
    totalPages,
    onPageChange,
    attachAnchor = true,
}: HarnessProps): ReactElement {
    const { anchorRef, goToPage } = usePaginationScrollAnchor<HTMLDivElement>({
        currentPage,
        totalPages,
        onPageChange,
    });

    return (
        <div ref={attachAnchor ? anchorRef : undefined} data-testid="anchor">
            <button type="button" onClick={() => goToPage(currentPage - 1)}>
                previous
            </button>
            <button type="button" onClick={() => goToPage(currentPage + 1)}>
                next
            </button>
            <button type="button" onClick={() => goToPage(4)}>
                page 4
            </button>
            <button type="button" onClick={() => goToPage(currentPage)}>
                same
            </button>
            <button type="button" onClick={() => goToPage(99)}>
                beyond last
            </button>
            <button type="button" onClick={() => goToPage(-3)}>
                before first
            </button>
        </div>
    );
}

function stubReducedMotion(matches: boolean): void {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches })));
}

describe("usePaginationScrollAnchor", () => {
    let scrollIntoView: Mock<(arg?: boolean | ScrollIntoViewOptions) => void>;

    beforeEach(() => {
        scrollIntoView = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>();
        Element.prototype.scrollIntoView = scrollIntoView;
        stubReducedMotion(false);
    });

    afterEach(() => {
        Element.prototype.scrollIntoView = originalScrollIntoView;
        vi.unstubAllGlobals();
    });

    it.each([
        ["next", 3],
        ["previous", 1],
        ["page 4", 4],
    ])("%s changes page and scrolls the anchor once", (label, expectedPage) => {
        const onPageChange = vi.fn();
        render(<Harness currentPage={2} totalPages={5} onPageChange={onPageChange} />);

        fireEvent.click(screen.getByRole("button", { name: label }));

        expect(onPageChange).toHaveBeenCalledTimes(1);
        expect(onPageChange).toHaveBeenCalledWith(expectedPage);
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollIntoView.mock.contexts[0]).toBe(screen.getByTestId("anchor"));
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    });

    it("clamps an out-of-range page to the nearest valid page", () => {
        const onPageChange = vi.fn();
        render(<Harness currentPage={2} totalPages={5} onPageChange={onPageChange} />);

        fireEvent.click(screen.getByRole("button", { name: "beyond last" }));
        expect(onPageChange).toHaveBeenLastCalledWith(5);

        fireEvent.click(screen.getByRole("button", { name: "before first" }));
        expect(onPageChange).toHaveBeenLastCalledWith(1);
        expect(scrollIntoView).toHaveBeenCalledTimes(2);
    });

    it("does nothing for the current page or a page that clamps to it", () => {
        const onPageChange = vi.fn();
        const view = render(
            <Harness currentPage={5} totalPages={5} onPageChange={onPageChange} />,
        );

        fireEvent.click(screen.getByRole("button", { name: "same" }));
        fireEvent.click(screen.getByRole("button", { name: "next" }));
        fireEvent.click(screen.getByRole("button", { name: "beyond last" }));

        view.rerender(<Harness currentPage={1} totalPages={0} onPageChange={onPageChange} />);
        fireEvent.click(screen.getByRole("button", { name: "previous" }));
        fireEvent.click(screen.getByRole("button", { name: "next" }));

        expect(onPageChange).not.toHaveBeenCalled();
        expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it("jumps instantly when the user prefers reduced motion", () => {
        stubReducedMotion(true);
        render(<Harness currentPage={1} totalPages={3} onPageChange={vi.fn()} />);

        fireEvent.click(screen.getByRole("button", { name: "next" }));

        expect(window.matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "auto" });
    });

    it("scrolls smoothly when matchMedia is unavailable", () => {
        vi.stubGlobal("matchMedia", undefined);
        render(<Harness currentPage={1} totalPages={3} onPageChange={vi.fn()} />);

        fireEvent.click(screen.getByRole("button", { name: "next" }));

        expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    });

    it("still changes page when no anchor is attached", () => {
        const onPageChange = vi.fn();
        render(
            <Harness
                currentPage={1}
                totalPages={3}
                onPageChange={onPageChange}
                attachAnchor={false}
            />,
        );

        expect(() => fireEvent.click(screen.getByRole("button", { name: "next" }))).not.toThrow();
        expect(onPageChange).toHaveBeenCalledWith(2);
        expect(scrollIntoView).not.toHaveBeenCalled();
    });
});
