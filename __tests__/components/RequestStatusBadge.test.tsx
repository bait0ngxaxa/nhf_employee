import { cleanup, render, screen } from "@testing-library/react";
import { Clock3 } from "lucide-react";
import { afterEach, describe, expect, it } from "vitest";

import {
    RequestStatusBadge,
    type RequestStatusMeta,
} from "@/components/dashboard/shared/RequestStatusBadge";

const meta: RequestStatusMeta = {
    label: "ยกเลิกหลังอนุมัติ",
    colorClass: "bg-status-warning-surface",
    iconClass: "text-status-warning-icon",
    icon: Clock3,
};

describe("RequestStatusBadge", () => {
    afterEach(cleanup);

    it("renders the label and icon on one line", () => {
        const { container } = render(<RequestStatusBadge meta={meta} />);

        const badge = screen.getByText("ยกเลิกหลังอนุมัติ");
        expect(badge).toHaveClass("whitespace-nowrap", "shrink-0", "bg-status-warning-surface");
        const icon = container.querySelector("svg");
        expect(icon).not.toBeNull();
        expect(icon).toHaveClass("text-status-warning-icon");
        expect(badge).toContainElement(icon as SVGElement | null);
    });

    it("lets a caller className override the defaults", () => {
        render(<RequestStatusBadge meta={meta} className="whitespace-normal" />);

        const badge = screen.getByText("ยกเลิกหลังอนุมัติ");
        expect(badge).toHaveClass("whitespace-normal");
        expect(badge).not.toHaveClass("whitespace-nowrap");
    });
});
