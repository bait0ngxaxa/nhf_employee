// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppLaunchScreen } from "@/components/brand/AppLaunchScreen";
import { APP_LOGO } from "@/constants/brand";

function getProgressTrack(container: HTMLElement): HTMLElement {
    const track = container.querySelector<HTMLElement>("[data-launch-progress-track]");
    if (!track) throw new Error("Missing progress track");
    return track;
}

describe("AppLaunchScreen", () => {
    it("renders the main landmark, the launch logo and the wordmark", () => {
        const { container } = render(<AppLaunchScreen status="กำลังตรวจสอบการเข้าสู่ระบบ" />);

        const main = screen.getByRole("main");
        expect(main).toHaveAttribute("id", "main");
        expect(main).toHaveClass("app-shell-background", "min-h-svh");

        const logo = container.querySelector("img");
        expect(logo).toHaveAttribute("alt", APP_LOGO.alt);
        expect(logo).toHaveAttribute("width", "72");
        expect(logo).toHaveAttribute("sizes", "72px");
        expect(logo?.parentElement).toHaveClass("size-16", "sm:size-[72px]");

        const wordmark = screen.getByText("NHFapp");
        expect(wordmark.tagName).toBe("P");
        expect(screen.queryByRole("heading")).toBeNull();
    });

    it("shows the given status in a polite status region", () => {
        render(<AppLaunchScreen status="กำลังตรวจสอบการเข้าสู่ระบบ" />);

        const region = screen.getByRole("status");
        expect(region).toHaveAttribute("aria-live", "polite");
        expect(region).toHaveTextContent("กำลังตรวจสอบการเข้าสู่ระบบ");
        expect(region.querySelector(".sr-only")).toBeNull();
    });

    it("keeps the status region and holds the screen-reader text visually hidden without a status", () => {
        render(<AppLaunchScreen srStatus="กำลังโหลด" />);

        const region = screen.getByRole("status");
        const hidden = region.querySelector(".sr-only");
        expect(hidden).toHaveTextContent("กำลังโหลด");
        expect(region).toHaveTextContent(/^กำลังโหลด$/);
    });

    it("hides the decorative progress track from assistive technology", () => {
        const { container } = render(<AppLaunchScreen srStatus="กำลังโหลด" />);

        const track = getProgressTrack(container);
        expect(track).toHaveAttribute("aria-hidden", "true");
        expect(track.firstElementChild).toHaveClass("launch-progress-bar");
    });

    it("delays the reveal by default and shows the status block at once when disabled", () => {
        const { container, rerender } = render(<AppLaunchScreen srStatus="กำลังโหลด" />);
        expect(getProgressTrack(container).parentElement).toHaveClass("launch-reveal");

        rerender(<AppLaunchScreen srStatus="กำลังโหลด" revealDelay={false} />);
        expect(getProgressTrack(container).parentElement).not.toHaveClass("launch-reveal");
        expect(container.querySelector(".launch-reveal")).toBeNull();
    });
});
