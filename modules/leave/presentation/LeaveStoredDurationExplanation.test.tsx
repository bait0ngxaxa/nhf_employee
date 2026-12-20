import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LeaveStoredDurationExplanation } from "./LeaveStoredDurationExplanation";

describe("stored leave duration explanation", () => {
    it("does not infer historical working days from weekdays", () => {
        render(<LeaveStoredDurationExplanation startDate="2027-04-09" endDate="2027-04-19" period="FULL_DAY" durationDays={4} />);
        expect(screen.getByText(/จำนวนวันลาสุทธิ/)).toBeInTheDocument();
        expect(screen.queryByText(/จำนวนวันตามปฏิทิน/)).toBeNull();
    });
    it("omits full-day arithmetic for a half-day", () => {
        const { container } = render(<LeaveStoredDurationExplanation startDate="2027-04-09" endDate="2027-04-09" period="MORNING" durationDays={0.5} />);
        expect(container).toBeEmptyDOMElement();
    });
});
