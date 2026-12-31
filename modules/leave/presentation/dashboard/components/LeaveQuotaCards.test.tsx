import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LeaveQuotaCards } from "./LeaveQuotaCards";
import type { LeaveQuotaBalance } from "../hooks/useLeaveProfile";

function quota(totalDays: number, carryBalanceDays = 0, usedDays = 0, carryCreditDays = 0): LeaveQuotaBalance {
    const effectiveTotalDays = totalDays + carryBalanceDays;
    return {
        totalDays, carryBalanceDays, carryCreditDays, effectiveTotalDays, usedDays,
        remainingDays: effectiveTotalDays - usedDays,
    };
}

function renderCards({ sick = quota(30), personal = quota(10), vacation = quota(6) } = {}): HTMLElement[] {
    render(<LeaveQuotaCards sickQuota={sick} personalQuota={personal} vacationQuota={vacation} />);
    return screen.getAllByRole("listitem");
}

function getBar(column: HTMLElement): HTMLElement {
    const bar = column.querySelector("[data-slot='leave-quota-bar']");
    if (!(bar instanceof HTMLElement) || !(bar.firstElementChild instanceof HTMLElement)) throw new Error("ไม่พบแถบวันลา");
    expect(bar).toHaveAttribute("aria-hidden", "true");
    return bar.firstElementChild;
}

describe("LeaveQuotaCards", () => {
    it("shows the remaining days of sick, personal and vacation leave in that order", () => {
        const columns = renderCards({ sick: quota(30, 0, 2.5), personal: quota(10, 0, 1) });

        expect(columns.map((column) => column.textContent)).toEqual([
            "ลาป่วย27.5 วัน จาก 30 วัน", "ลากิจ9 วัน จาก 10 วัน", "ลาพักร้อน6 วัน จาก 6 วัน",
        ]);
    });

    it("fills the bar with what is left, not with what was used", () => {
        const [sick, , vacation] = renderCards({ sick: quota(30, 0, 24) });

        expect(getBar(sick)).toHaveStyle({ width: "20%" });
        expect(getBar(vacation)).toHaveStyle({ width: "100%" });
    });

    it("shows a debt as a warning only in the column that has it", () => {
        const [sick, personal, vacation] = renderCards({ sick: quota(30, -5) });

        expect(within(sick).getByText("หักวันที่ใช้เกินจากปีก่อน 5 วัน")).toHaveClass("text-status-danger-strong");
        expect(within(personal).queryByText(/ปีก่อน/)).not.toBeInTheDocument();
        expect(within(vacation).queryByText(/ปีก่อน/)).not.toBeInTheDocument();
    });

    it("shows the legacy credit and the yearly ceiling of vacation leave", () => {
        const [, , vacation] = renderCards({ vacation: quota(6, 14, 0, 14) });

        expect(within(vacation).getByText("รวมยอดสะสมเดิม 14 วัน")).toBeInTheDocument();
        expect(within(vacation).getByText("ครบเพดาน 20 วันต่อปี")).toBeInTheDocument();
    });

    it.each([
        ["a positive total", quota(10, 0, 12), "ลากิจเกินสิทธิ์ 2 วัน จาก 10 วัน"],
        ["a zero total", quota(10, -10, 2), "ลากิจเกินสิทธิ์ 2 วัน หักวันที่ใช้เกินจากปีก่อน 10 วัน"],
        ["a negative total", quota(10, -12), "ลากิจเกินสิทธิ์ 2 วัน หักวันที่ใช้เกินจากปีก่อน 12 วัน"],
    ])("replaces the number and empties the bar when over the entitlement with %s", (_case, personalQuota, text) => {
        const [, personal] = renderCards({ personal: personalQuota });

        expect(personal).toHaveTextContent(text);
        expect(within(personal).getByText("เกินสิทธิ์ 2 วัน")).toHaveClass("text-status-danger-strong");
        expect(getBar(personal)).toHaveStyle({ width: "0%" });
    });
});
