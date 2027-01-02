import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApproverEmployeeItem } from "./api";
import { ApproverManagement } from "./ApproverManagement";

const mocks = vi.hoisted(() => ({ save: vi.fn(), mutate: vi.fn(), data: [] as unknown[] }));
vi.mock("./api", () => ({ saveApproverAssignments: mocks.save, fetchApproverEmployees: vi.fn() }));
vi.mock("swr", () => ({
    default: () => ({ data: mocks.data, isLoading: false, error: null, mutate: mocks.mutate }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const WARNING = /คนที่ผู้อนุมัติใช้งานไม่ได้ จึงยื่นคำขอลาไม่ได้/;
const BADGE = "ผู้อนุมัติใช้งานไม่ได้";
const PREVIOUS = "ผู้อนุมัติเดิม (ใช้งานไม่ได้)";

function employee(id: number, firstName: string, managerId: number | null, canApproveLeave = false): ApproverEmployeeItem {
    return {
        id, firstName, lastName: "ทดสอบ", nickname: null, email: `${id}@example.test`,
        position: "เจ้าหน้าที่", managerId, canApproveLeave, dept: null,
    };
}

// The server lists active employees with an active account only, so an inactive approver is not in the answer.
const BOSS = employee(1, "หัวหน้า", null, true);
const NO_EMAIL = employee(2, "ไร้อีเมล", 1);
const VALID = employee(3, "ปกติ", 1);
const INACTIVE_APPROVER = employee(4, "พ้นสภาพ", 999);
const UNUSABLE_ACCOUNT = employee(5, "บัญชีเสีย", 2);
const OWN_APPROVER = employee(6, "ตนเอง", 6, true);
const ALL = [BOSS, NO_EMAIL, VALID, INACTIVE_APPROVER, UNUSABLE_ACCOUNT, OWN_APPROVER];

function selectOf(firstName: string): HTMLSelectElement {
    return screen.getByRole("combobox", { name: `เลือกผู้อนุมัติสำหรับ ${firstName} ทดสอบ` });
}
function rowOf(firstName: string): HTMLElement {
    const row = selectOf(firstName).parentElement;
    if (!row) throw new Error("missing row");
    return row;
}
function shownNames(): string[] {
    return screen.queryAllByRole("combobox", { name: /^เลือกผู้อนุมัติสำหรับ/ })
        .map((select) => select.getAttribute("aria-label")?.split(" ")[1] ?? "");
}
function filterOptions(): (string | null)[] {
    fireEvent.keyDown(screen.getByRole("combobox", { name: "กรองตามผู้อนุมัติ" }), { key: "Enter" });
    return within(screen.getByRole("listbox")).getAllByRole("option").map((option) => option.textContent);
}
const filter = (): HTMLElement => screen.getByRole("combobox", { name: "กรองตามผู้อนุมัติ" });

beforeEach(() => {
    vi.clearAllMocks();
    mocks.data = ALL;
    mocks.save.mockResolvedValue({ message: "ok" });
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: vi.fn(), configurable: true });
});
afterEach(() => { Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView"); });

describe("approvers that cannot approve", () => {
    it.each([
        ["inactive", "พ้นสภาพ", "999"],
        ["without a usable account or email", "บัญชีเสีย", "2"],
        ["the employee", "ตนเอง", "6"],
    ])("marks an approver that is %s and keeps it as the current value", (_case, name, managerId) => {
        render(<ApproverManagement />);

        expect(within(rowOf(name)).getByText(BADGE)).toBeVisible();
        expect(rowOf(name)).toHaveClass("border-status-warning-border", "bg-status-warning-surface");
        expect(selectOf(name)).toHaveValue(managerId);
        expect(within(rowOf(name)).getByRole("option", { name: PREVIOUS, selected: true })).toBeDisabled();
    });

    it("leaves a valid and an empty approver as they are", () => {
        render(<ApproverManagement />);

        expect(rowOf("ปกติ")).not.toHaveClass("bg-status-warning-surface");
        expect(within(rowOf("หัวหน้า")).getByText("ยังไม่กำหนด")).toBeVisible();
        for (const name of ["ปกติ", "หัวหน้า"]) {
            expect(within(rowOf(name)).queryByText(BADGE)).not.toBeInTheDocument();
            expect(within(rowOf(name)).queryByRole("option", { name: PREVIOUS })).not.toBeInTheDocument();
        }
    });

    it("opens the whole list of the warning, also over a search", () => {
        render(<ApproverManagement />);
        fireEvent.change(screen.getByRole("textbox", { name: "ค้นหาพนักงาน" }), { target: { value: "ปกติ" } });
        expect(shownNames()).toEqual(["ปกติ"]);
        expect(screen.getByText(WARNING)).toHaveTextContent("มี 3 คนที่");

        fireEvent.click(screen.getByRole("button", { name: "ดูรายชื่อ" }));

        expect(shownNames()).toEqual(["พ้นสภาพ", "บัญชีเสีย", "ตนเอง"]);
        expect(filter()).toHaveTextContent(BADGE);
    });

    it("offers the filter after the empty one, which keeps its meaning", () => {
        render(<ApproverManagement />);
        expect(filterOptions().slice(0, 3)).toEqual(["ทั้งหมด", "ยังไม่กำหนด", BADGE]);

        fireEvent.keyDown(screen.getByRole("option", { name: "ยังไม่กำหนด" }), { key: "Enter" });

        expect(shownNames()).toEqual(["หัวหน้า"]);
    });

    it("says nothing when every approver works", () => {
        mocks.data = [BOSS, VALID];
        render(<ApproverManagement />);

        expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
        expect(filterOptions()).not.toContain(BADGE);
    });

    it("counts the draft, drops the warning after the last choice and saves it", async () => {
        mocks.data = [BOSS, NO_EMAIL, INACTIVE_APPROVER, UNUSABLE_ACCOUNT];
        render(<ApproverManagement />);
        fireEvent.click(screen.getByRole("button", { name: "ดูรายชื่อ" }));

        fireEvent.change(selectOf("พ้นสภาพ"), { target: { value: "1" } });
        expect(screen.getByText(WARNING)).toHaveTextContent("มี 1 คนที่");
        expect(shownNames()).toEqual(["บัญชีเสีย"]);

        fireEvent.change(selectOf("บัญชีเสีย"), { target: { value: "" } });
        expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
        // The selected filter keeps its name although nobody is left in it.
        expect(filter()).toHaveTextContent(BADGE);

        fireEvent.click(screen.getByRole("button", { name: "บันทึก (2)" }));
        await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({
            assignments: [{ employeeId: 4, managerId: 1 }, { employeeId: 5, managerId: null }],
        }));
        await waitFor(() => expect(screen.queryByRole("button", { name: /^บันทึก/ })).not.toBeInTheDocument());
    });

    it("does not send an untouched unusable approver when another row is saved", async () => {
        render(<ApproverManagement />);
        fireEvent.change(selectOf("ปกติ"), { target: { value: "" } });
        fireEvent.click(screen.getByRole("button", { name: "บันทึก (1)" }));

        await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({
            assignments: [{ employeeId: 3, managerId: null }],
        }));
    });
});
