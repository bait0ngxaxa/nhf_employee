import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LeaveQuotaCards } from "./LeaveQuotaCards";
import type { LeaveQuotaBalance } from "../hooks/useLeaveProfile";

const SICK_QUOTA: LeaveQuotaBalance = {
    totalDays: 30,
    carryBalanceDays: 0,
    carryCreditDays: 0,
    effectiveTotalDays: 30,
    usedDays: 20,
    remainingDays: 10,
};

const PERSONAL_QUOTA: LeaveQuotaBalance = {
    totalDays: 10,
    carryBalanceDays: 0,
    carryCreditDays: 0,
    effectiveTotalDays: 10,
    usedDays: 0,
    remainingDays: 10,
};

const VACATION_QUOTA: LeaveQuotaBalance = {
    totalDays: 6,
    carryBalanceDays: 0,
    carryCreditDays: 0,
    effectiveTotalDays: 6,
    usedDays: 0,
    remainingDays: 6,
};

function getCard(title: string): HTMLElement {
    const card = screen.getByText(title).closest("[data-slot='card']");
    if (!(card instanceof HTMLElement)) throw new Error(`ไม่พบการ์ดโควต้า ${title}`);
    return card;
}

function renderCards(
    personalQuota: LeaveQuotaBalance,
    vacationQuota: LeaveQuotaBalance = VACATION_QUOTA,
    sickQuota: LeaveQuotaBalance = SICK_QUOTA,
): void {
    render(
        <LeaveQuotaCards
            sickQuota={sickQuota}
            personalQuota={personalQuota}
            vacationQuota={vacationQuota}
        />,
    );
}

describe("LeaveQuotaCards", () => {
    it("shows the legacy carry credit included in the carry only when present", () => {
        renderCards(
            {
                totalDays: 10,
                carryBalanceDays: 0,
                carryCreditDays: 0,
                effectiveTotalDays: 10,
                usedDays: 0,
                remainingDays: 10,
            },
            {
                totalDays: 6,
                carryBalanceDays: 5,
                carryCreditDays: 5,
                effectiveTotalDays: 11,
                usedDays: 0,
                remainingDays: 11,
            },
        );

        const vacationCard = screen.getByText("ลาพักร้อน").closest("[data-slot='card']");
        const personalCard = screen.getByText("ลากิจ").closest("[data-slot='card']");
        if (!(vacationCard instanceof HTMLElement) || !(personalCard instanceof HTMLElement)) {
            throw new Error("ไม่พบการ์ดโควต้า");
        }
        expect(within(vacationCard).getByText("ยอดยกมา +5 วัน")).toBeInTheDocument();
        expect(within(vacationCard).getByText("รวมยอดลาสะสมเดิม +5 วัน")).toBeInTheDocument();
        expect(within(vacationCard).getByText("11")).toBeInTheDocument();
        expect(within(personalCard).queryByText(/ยอดลาสะสมเดิม/)).not.toBeInTheDocument();
    });

    it("states the yearly rule of each type and shows no carry for sick and personal without debt", () => {
        renderCards(PERSONAL_QUOTA);

        expect(within(getCard("ลาพักร้อน")).getByText("สิทธิรวมหลังยอดยกมา สูงสุด 20 วัน")).toBeInTheDocument();
        expect(within(getCard("ลาพักร้อน")).getByText("ยอดยกมา 0 วัน")).toBeInTheDocument();
        for (const title of ["ลาป่วย", "ลากิจ"]) {
            expect(within(getCard(title)).getByText("สิทธิประจำปี", { selector: "p.font-medium" })).toBeInTheDocument();
            expect(within(getCard(title)).queryByText(/ยกมา/)).not.toBeInTheDocument();
        }
    });

    it("shows the debt carried into sick leave", () => {
        renderCards(PERSONAL_QUOTA, VACATION_QUOTA, {
            totalDays: 30, carryBalanceDays: -5, carryCreditDays: 0, effectiveTotalDays: 25, usedDays: 0, remainingDays: 25,
        });

        expect(within(getCard("ลาป่วย")).getByText("ยอดเกินสิทธิ์ยกมา -5 วัน")).toBeInTheDocument();
        expect(within(getCard("ลากิจ")).queryByText(/ยกมา/)).not.toBeInTheDocument();
    });

    it("explains negative carry as prior over-quota usage", () => {
        renderCards({
            totalDays: 10,
            carryBalanceDays: -2,
            carryCreditDays: 0,
            effectiveTotalDays: 8,
            usedDays: 7,
            remainingDays: 1,
        });

        expect(screen.getByText("ยอดเกินสิทธิ์ยกมา -2 วัน")).toBeInTheDocument();
    });

    it("renders negative effective entitlement without invalid progress values", () => {
        renderCards({
            totalDays: 10,
            carryBalanceDays: -12,
            carryCreditDays: 0,
            effectiveTotalDays: -2,
            usedDays: 0,
            remainingDays: -2,
        });

        const progress = screen.getByRole("progressbar", {
            name: "ใช้วันลาไปแล้ว 0 วัน โดยสิทธิรวมไม่เป็นบวก",
        });
        expect(progress).toHaveAttribute("aria-valuenow", "100");
        expect(progress.firstElementChild).toHaveStyle({ width: "100%" });
        expect(screen.getByText("วันเกินสิทธิ์")).toBeInTheDocument();
        expect(document.body.innerHTML).not.toContain("NaN");
    });

    it("fills the secondary progress bar when usage grows from non-positive entitlement", () => {
        renderCards({
            totalDays: 10,
            carryBalanceDays: -12,
            carryCreditDays: 0,
            effectiveTotalDays: -2,
            usedDays: 1,
            remainingDays: -3,
        });

        const progress = screen.getByRole("progressbar", {
            name: "ใช้วันลาไปแล้ว 1 วัน โดยสิทธิรวมไม่เป็นบวก",
        });
        expect(progress).toHaveAttribute("aria-valuenow", "100");
        expect(progress.firstElementChild).toHaveStyle({ width: "100%" });
    });
});
