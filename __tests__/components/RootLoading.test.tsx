// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Loading from "@/app/loading";

describe("root loading", () => {
    it("renders the launch screen without a skeleton or visible status text", () => {
        const { container } = render(<Loading />);

        expect(container.querySelector('[data-slot="skeleton"]')).toBeNull();
        expect(screen.getByRole("main")).toHaveAttribute("id", "main");
        expect(container.querySelector("img")).toHaveAttribute("width", "72");

        const track = container.querySelector("[data-launch-progress-track]");
        expect(track).toHaveAttribute("aria-hidden", "true");
        expect(container.querySelector(".launch-reveal")).toBeNull();

        const region = screen.getByRole("status");
        expect(region.querySelector(".sr-only")).toHaveTextContent("กำลังโหลด");
        expect(region).toHaveTextContent(/^กำลังโหลด$/);
    });
});
