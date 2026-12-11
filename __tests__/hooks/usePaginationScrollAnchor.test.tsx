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

    describe("when the section top may already be visible", () => {
        const originalGetComputedStyle = window.getComputedStyle;
        let styles: Map<Element, Partial<CSSStyleDeclaration>>;

        function rect(top: number, height = 400): DOMRect {
            return {
                top,
                bottom: top + height,
                left: 0,
                right: 800,
                width: 800,
                height,
                x: 0,
                y: top,
                toJSON: () => ({}),
            } as DOMRect;
        }

        function setStyle(element: Element, style: Partial<CSSStyleDeclaration>): void {
            styles.set(element, style);
        }

        function setRect(element: Element, value: DOMRect): void {
            vi.spyOn(element, "getBoundingClientRect").mockReturnValue(value);
        }

        function makeScrollable(element: Element, scrollHeight: number, clientHeight: number): void {
            setStyle(element, { overflowY: "auto" });
            Object.defineProperty(element, "scrollHeight", { configurable: true, value: scrollHeight });
            Object.defineProperty(element, "clientHeight", { configurable: true, value: clientHeight });
        }

        function renderInContainer(onPageChange: (page: number) => void): {
            anchor: HTMLElement;
            container: HTMLElement;
            inner: HTMLElement;
        } {
            render(
                <div data-testid="container">
                    <div data-testid="inner">
                        <Harness currentPage={1} totalPages={3} onPageChange={onPageChange} />
                    </div>
                </div>,
            );
            return {
                anchor: screen.getByTestId("anchor"),
                container: screen.getByTestId("container"),
                inner: screen.getByTestId("inner"),
            };
        }

        beforeEach(() => {
            styles = new Map();
            vi.spyOn(window, "getComputedStyle").mockImplementation(
                (element: Element, pseudo?: string | null): CSSStyleDeclaration => {
                    const computed = originalGetComputedStyle(element, pseudo);
                    const override = styles.get(element);
                    if (!override) return computed;
                    return new Proxy(computed, {
                        get: (target, key) =>
                            typeof key === "string" && key in override
                                ? override[key as keyof CSSStyleDeclaration]
                                : Reflect.get(target, key),
                    });
                },
            );
        });

        afterEach(() => {
            vi.restoreAllMocks();
        });

        it("changes page without scrolling when the anchor top is visible in the container", () => {
            const onPageChange = vi.fn();
            const { anchor, container } = renderInContainer(onPageChange);
            makeScrollable(container, 2000, 800);
            setRect(container, rect(64, 800));
            setRect(anchor, rect(64 + 40));
            setStyle(anchor, { scrollMarginTop: "16px" });

            fireEvent.click(screen.getByRole("button", { name: "next" }));

            expect(onPageChange).toHaveBeenCalledWith(2);
            expect(scrollIntoView).not.toHaveBeenCalled();
        });

        it("scrolls once when the anchor top is above the container's visible top", () => {
            const { anchor, container } = renderInContainer(vi.fn());
            makeScrollable(container, 2000, 800);
            setRect(container, rect(64, 800));
            setRect(anchor, rect(-300));
            setStyle(anchor, { scrollMarginTop: "16px" });

            fireEvent.click(screen.getByRole("button", { name: "next" }));

            expect(scrollIntoView).toHaveBeenCalledTimes(1);
            expect(scrollIntoView.mock.contexts[0]).toBe(anchor);
            expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
        });

        it("scrolls when the anchor top is inside the container but within its scroll margin", () => {
            const { anchor, container } = renderInContainer(vi.fn());
            makeScrollable(container, 2000, 800);
            setRect(container, rect(64, 800));
            setRect(anchor, rect(64 + 8));
            setStyle(anchor, { scrollMarginTop: "16px" });

            fireEvent.click(screen.getByRole("button", { name: "next" }));

            expect(scrollIntoView).toHaveBeenCalledTimes(1);
        });

        it("adds the container's top border to its visible top", () => {
            const { anchor, container } = renderInContainer(vi.fn());
            makeScrollable(container, 2000, 800);
            Object.defineProperty(container, "clientTop", { configurable: true, value: 4 });
            setRect(container, rect(64, 800));
            setRect(anchor, rect(64 + 16 + 2));
            setStyle(anchor, { scrollMarginTop: "16px" });

            fireEvent.click(screen.getByRole("button", { name: "next" }));

            expect(scrollIntoView).toHaveBeenCalledTimes(1);
        });

        it("uses the viewport top when the document scrolls and the anchor is visible", () => {
            const onPageChange = vi.fn();
            const { anchor } = renderInContainer(onPageChange);
            setRect(anchor, rect(120));
            setStyle(anchor, { scrollMarginTop: "76px" });

            fireEvent.click(screen.getByRole("button", { name: "next" }));

            expect(onPageChange).toHaveBeenCalledWith(2);
            expect(scrollIntoView).not.toHaveBeenCalled();
        });

        it("scrolls when the document scrolls and the anchor top is under a sticky header margin", () => {
            const { anchor } = renderInContainer(vi.fn());
            setRect(anchor, rect(40));
            setStyle(anchor, { scrollMarginTop: "76px" });

            fireEvent.click(screen.getByRole("button", { name: "next" }));

            expect(scrollIntoView).toHaveBeenCalledTimes(1);
        });

        it("skips an auto-overflow ancestor that does not scroll vertically", () => {
            const { anchor, container, inner } = renderInContainer(vi.fn());
            makeScrollable(inner, 600, 600);
            setRect(inner, rect(-500, 600));
            makeScrollable(container, 2000, 800);
            setRect(container, rect(64, 800));
            setRect(anchor, rect(64 + 40));
            setStyle(anchor, { scrollMarginTop: "16px" });

            fireEvent.click(screen.getByRole("button", { name: "next" }));

            expect(scrollIntoView).not.toHaveBeenCalled();
            expect(inner.getBoundingClientRect).not.toHaveBeenCalled();
            expect(container.getBoundingClientRect).toHaveBeenCalled();
        });

        it("scrolls when the anchor cannot be measured", () => {
            const { anchor, container } = renderInContainer(vi.fn());
            makeScrollable(container, 2000, 800);
            setRect(container, rect(64, 800));
            setRect(anchor, { ...rect(0, 0), width: 0, right: 0 });

            fireEvent.click(screen.getByRole("button", { name: "next" }));

            expect(scrollIntoView).toHaveBeenCalledTimes(1);
        });

        it("decides from the layout before onPageChange runs", () => {
            let anchor: HTMLElement | null = null;
            const movedAway = vi.fn(() => {
                if (anchor) setRect(anchor, rect(-300));
            });
            const rendered = renderInContainer(movedAway);
            anchor = rendered.anchor;
            makeScrollable(rendered.container, 2000, 800);
            setRect(rendered.container, rect(64, 800));
            setRect(anchor, rect(64 + 40));
            setStyle(anchor, { scrollMarginTop: "16px" });

            fireEvent.click(screen.getByRole("button", { name: "next" }));

            expect(movedAway).toHaveBeenCalledWith(2);
            expect(scrollIntoView).not.toHaveBeenCalled();
        });

        it("scrolls from the layout before onPageChange even if the page change reveals the top", () => {
            let anchor: HTMLElement | null = null;
            const movedIntoView = vi.fn(() => {
                if (anchor) setRect(anchor, rect(64 + 40));
            });
            const rendered = renderInContainer(movedIntoView);
            anchor = rendered.anchor;
            makeScrollable(rendered.container, 2000, 800);
            setRect(rendered.container, rect(64, 800));
            setRect(anchor, rect(-300));
            setStyle(anchor, { scrollMarginTop: "16px" });

            fireEvent.click(screen.getByRole("button", { name: "next" }));

            expect(scrollIntoView).toHaveBeenCalledTimes(1);
        });
    });
});
