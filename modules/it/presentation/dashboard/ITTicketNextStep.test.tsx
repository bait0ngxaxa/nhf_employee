import { fireEvent, render, screen } from "@testing-library/react";
import type { ITTicketStatus } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

import type { ITOperatorTicket } from "../../contracts";
import { isActiveWorkITTicketStatus } from "../../domain/ticket-workflow";
import { ITTicketNextStep } from "./ITTicketNextStep";
import { formatITTicketDate } from "./ticket-presentation";

const ASSIGNEE = { userId: 51, displayName: "สมชาย ใจดี" };
const MESSAGE_AT = "2026-12-22T03:00:00.000Z";
const RESOLVED_AT = "2026-12-21T05:00:00.000Z";
const CLOSES_AT = "2026-12-28T05:00:00.000Z";
const RESOLVED_TEXT = `แก้ไขแล้ว ระบบจะปิดงานเองหลัง ${formatITTicketDate(CLOSES_AT)} ถ้าผู้แจ้งไม่แจ้งกลับ`;
const WAITING_TEXT = "รอผู้แจ้งตอบกลับ เมื่อผู้แจ้งส่งข้อความ งานจะกลับมาดำเนินการเอง";

function buildTicket(
    status: ITTicketStatus,
    assignee: ITOperatorTicket["assignee"],
    needsAssignee = assignee === null && isActiveWorkITTicketStatus(status),
): ITOperatorTicket {
    return {
        id: 19, type: "INCIDENT", title: "จอไม่ติด", description: "", status, priority: "P2",
        triagedAt: null, isTriaged: false, triagedBy: null,
        requester: { userId: 41, displayName: "อารี ใจเย็น", departmentId: 9, departmentNameSnapshot: "การเงิน" },
        assignee, needsAssignee, category: null, version: 4,
        createdAt: "2026-12-20T05:00:00.000Z", updatedAt: "2026-12-21T05:00:00.000Z",
        resolvedAt: status === "RESOLVED" || status === "CLOSED" ? RESOLVED_AT : null, latestRequesterMessage: null,
    };
}

function renderStep(ticket: ITOperatorTicket, canComment = true, loadedAt = "2026-12-22T05:00:00.000Z") {
    const handlers = { onClaim: vi.fn(), onTransition: vi.fn(), onAsk: vi.fn() };
    const view = render(
        <ITTicketNextStep
            ticket={ticket}
            loadedAtMs={Date.parse(loadedAt)}
            canComment={canComment}
            disabled={false}
            headingRef={null}
            {...handlers}
        />,
    );
    return { ...handlers, ...view };
}

const labels = (): (string | null)[] => screen.queryAllByRole("button").map(({ textContent }) => textContent);
const panelText = (): string => (screen.getByRole("region", { name: "ขั้นต่อไป" }).textContent ?? "").replace(/\u200b/g, "");

describe("ITTicketNextStep", () => {
    // The first button is the only primary action, except while waiting for an answer or for the automatic closure; the last active-work button is the cancellation.
    it.each<[ITTicketStatus, boolean, string, readonly string[]]>([
        ["OPEN", false, "ยังไม่มีผู้รับผิดชอบ", ["รับงานและเริ่มดำเนินการ", "ยกเลิก Ticket"]],
        ["OPEN", true, "มอบหมายให้ สมชาย ใจดี แล้ว ยังไม่เริ่มดำเนินการ", ["เริ่มดำเนินการ", "ยกเลิก Ticket"]],
        ["IN_PROGRESS", false, "กำลังดำเนินการ แต่ยังไม่มีผู้รับผิดชอบ",
            ["รับงาน", "ทำเครื่องหมายว่าแก้ไขแล้ว", "ถามผู้แจ้ง", "ยกเลิก Ticket"]],
        ["IN_PROGRESS", true, "สมชาย ใจดี กำลังดำเนินการ",
            ["ทำเครื่องหมายว่าแก้ไขแล้ว", "ถามผู้แจ้ง", "ยกเลิก Ticket"]],
        ["WAITING_REQUESTER", false, WAITING_TEXT, ["กลับมาดำเนินการ", "รับงาน", "ยกเลิก Ticket"]],
        ["WAITING_REQUESTER", true, WAITING_TEXT, ["กลับมาดำเนินการ", "ยกเลิก Ticket"]],
        ["RESOLVED", false, RESOLVED_TEXT, ["ปิดงาน", "เปิดงานอีกครั้ง"]],
        ["RESOLVED", true, RESOLVED_TEXT, ["ปิดงาน", "เปิดงานอีกครั้ง"]],
        ["CLOSED", true, "Ticket นี้สิ้นสุดแล้ว", []],
        ["CANCELLED", false, "Ticket นี้สิ้นสุดแล้ว", []],
    ])("shows the step for %s with an assignee: %s", (status, assigned, text, actions) => {
        renderStep(buildTicket(status, assigned ? ASSIGNEE : null));
        expect(panelText()).toContain(text);
        expect(labels()).toEqual(actions);
        const primary = screen.queryAllByRole("button").filter((button) => button.dataset.variant === "default");
        expect(primary.map(({ textContent }) => textContent))
            .toEqual(status === "WAITING_REQUESTER" || status === "RESOLVED" ? [] : actions.slice(0, 1));
        expect(screen.queryByText(/ไม่มีสิทธิ์ตอบกลับ/)).not.toBeInTheDocument();
    });

    it.each<[ITTicketStatus, string, readonly string[]]>([
        ["OPEN", "", ["รับงานและเริ่มดำเนินการ", "ยกเลิก Ticket"]],
        ["IN_PROGRESS", "", ["รับงาน", "ทำเครื่องหมายว่าแก้ไขแล้ว", "ถามผู้แจ้ง", "ยกเลิก Ticket"]],
        ["WAITING_REQUESTER", WAITING_TEXT, ["กลับมาดำเนินการ", "รับงาน", "ยกเลิก Ticket"]],
    ])("offers %s when its assignee can no longer work on it", (status, before, actions) => {
        const { onClaim } = renderStep(buildTicket(status, ASSIGNEE, true));
        expect(panelText())
            .toContain(`ขั้นต่อไป${before}สมชาย ใจดี ดูแลงานนี้ต่อไม่ได้แล้ว กรุณารับงานหรือมอบหมายใหม่`);
        expect(panelText()).not.toMatch(/มอบหมายให้|สมชาย ใจดี กำลังดำเนินการ/);
        expect(labels()).toEqual(actions);
        fireEvent.click(screen.getByRole("button", { name: /^รับงาน/ }));
        expect(onClaim).toHaveBeenCalledTimes(1);
    });

    it.each<[ITTicketStatus, boolean, readonly string[], string]>([
        ["OPEN", false, ["เริ่มดำเนินการ"], "รับงาน, ยกเลิก Ticket"],
        ["IN_PROGRESS", false, ["ทำเครื่องหมายว่าแก้ไขแล้ว"], "รับงาน, ถามผู้แจ้ง, ยกเลิก Ticket"],
        ["IN_PROGRESS", true, ["ทำเครื่องหมายว่าแก้ไขแล้ว"], "ถามผู้แจ้ง, ยกเลิก Ticket"],
        ["WAITING_REQUESTER", true, ["กลับมาดำเนินการ"], "ยกเลิก Ticket"],
    ])("hides the actions that need comment ALL for %s (assignee: %s) and says why", (status, assigned, actions, hidden) => {
        renderStep(buildTicket(status, assigned ? ASSIGNEE : null), false);
        expect(labels()).toEqual(actions);
        expect(screen.getByText(`บัญชีนี้ไม่มีสิทธิ์ตอบกลับ จึงใช้ ${hidden} ไม่ได้`)).toBeInTheDocument();
    });

    it.each([
        [ASSIGNEE, ["กลับมาดำเนินการ", "ยกเลิก Ticket"]],
        [null, ["กลับมาดำเนินการ", "รับงาน", "ยกเลิก Ticket"]],
    ])("asks to resume by hand when an earlier answer left the Ticket waiting", (assignee, actions) => {
        renderStep({
            ...buildTicket("WAITING_REQUESTER", assignee),
            latestRequesterMessage: { createdAt: MESSAGE_AT, isReply: true },
        });
        expect(panelText()).toContain("ผู้แจ้งตอบแล้ว ให้กด “กลับมาดำเนินการ”");
        expect(panelText()).toContain(`ผู้แจ้งตอบแล้ว · ${formatITTicketDate(MESSAGE_AT)}`);
        expect(panelText()).not.toContain(WAITING_TEXT);
        expect(labels()).toEqual(actions);
        expect(screen.queryAllByRole("button")
            .filter((button) => button.dataset.variant === "default")
            .map(({ textContent }) => textContent)).toEqual(["กลับมาดำเนินการ"]);
    });

    it.each([
        [true, "ผู้แจ้งตอบแล้ว"],
        [false, "ผู้แจ้งส่งข้อความเพิ่ม"],
    ])("dates the requester's last message under the status (reply: %s)", (isReply, label) => {
        renderStep({
            ...buildTicket("IN_PROGRESS", ASSIGNEE),
            latestRequesterMessage: { createdAt: MESSAGE_AT, isReply },
        });
        expect(panelText()).toContain(`สมชาย ใจดี กำลังดำเนินการ${label} · ${formatITTicketDate(MESSAGE_AT)}`);
    });

    it("announces the next run once the closing time has come", () => {
        const almost = new Date(Date.parse(CLOSES_AT) - 1).toISOString();
        const { unmount } = renderStep(buildTicket("RESOLVED", ASSIGNEE), true, almost);
        expect(panelText()).toContain(RESOLVED_TEXT);
        unmount();
        renderStep(buildTicket("RESOLVED", ASSIGNEE), true, CLOSES_AT);
        expect(panelText()).toContain("แก้ไขแล้ว ครบกำหนดแล้ว ระบบจะปิดงานในรอบถัดไป");
        expect(labels()).toEqual(["ปิดงาน", "เปิดงานอีกครั้ง"]);
    });

    it("has nothing to explain without comment ALL once work is resolved", () => {
        renderStep(buildTicket("RESOLVED", ASSIGNEE), false);
        expect(labels()).toEqual(["ปิดงาน", "เปิดงานอีกครั้ง"]);
        expect(screen.queryByText(/ไม่มีสิทธิ์ตอบกลับ/)).not.toBeInTheDocument();
    });

    it("maps every action to its command", () => {
        const { onAsk, onClaim, onTransition } = renderStep(buildTicket("IN_PROGRESS", null));
        const click = (name: string): HTMLElement => {
            const button = screen.getByRole("button", { name });
            fireEvent.click(button);
            return button;
        };
        const claim = click("รับงาน");
        expect(onClaim).toHaveBeenCalledWith(claim);
        const resolve = click("ทำเครื่องหมายว่าแก้ไขแล้ว");
        expect(onTransition).toHaveBeenLastCalledWith("RESOLVED", resolve);
        const cancel = click("ยกเลิก Ticket");
        expect(onTransition).toHaveBeenLastCalledWith("CANCELLED", cancel);
        click("ถามผู้แจ้ง");
        expect(onAsk).toHaveBeenCalledOnce();
        expect(onTransition).toHaveBeenCalledTimes(2);
    });
});
