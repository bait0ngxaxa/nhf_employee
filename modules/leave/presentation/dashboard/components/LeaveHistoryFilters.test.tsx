import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ALL_LEAVE_STATUSES, APPROVER_LEAVE_HISTORY_STATUSES } from "../../../domain/constants";
import {
    LeaveHistoryFilters,
    type LeaveHistoryFiltersProps,
} from "./LeaveHistoryFilters";

function createProps(
    overrides: Partial<LeaveHistoryFiltersProps> = {},
): LeaveHistoryFiltersProps {
    return {
        query: "",
        queryPlaceholder: "ค้นหาชื่อพนักงาน...",
        queryLabel: "ค้นหาชื่อพนักงานในประวัติการพิจารณา",
        leaveType: "",
        status: "",
        year: "",
        yearOptions: [2026, 2025],
        statusOptions: APPROVER_LEAVE_HISTORY_STATUSES,
        hasActiveFilters: false,
        onQueryChange: vi.fn(),
        onLeaveTypeChange: vi.fn(),
        onStatusChange: vi.fn(),
        onYearChange: vi.fn(),
        onReset: vi.fn(),
        ...overrides,
    };
}

function openPanel(): void {
    fireEvent.click(screen.getByRole("button", { name: /^ค้นหาและกรอง/ }));
}

describe("LeaveHistoryFilters", () => {
    beforeEach(() => {
        Element.prototype.scrollIntoView = vi.fn();
    });

    it("opens an accessible search control and three filter selects", () => {
        render(<LeaveHistoryFilters {...createProps()} />);
        const toggle = screen.getByRole("button", { name: "ค้นหาและกรอง" });
        expect(toggle).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
        expect(screen.queryByRole("combobox")).not.toBeInTheDocument();

        fireEvent.click(toggle);

        expect(toggle).toHaveAttribute("aria-expanded", "true");
        expect(
            screen.getByRole("searchbox", {
                name: "ค้นหาชื่อพนักงานในประวัติการพิจารณา",
            }),
        ).toBeInTheDocument();
        expect(screen.getAllByRole("combobox")).toHaveLength(3);
        expect(screen.getByRole("combobox", { name: "ประเภทการลา" })).toHaveTextContent("ทุกประเภท");
        expect(screen.getByRole("combobox", { name: "สถานะการลา" })).toHaveTextContent("ทุกสถานะ");
        expect(screen.getByRole("combobox", { name: "ปีที่ลา" })).toHaveTextContent("ทุกปี");
        expect(screen.queryByRole("button", { name: "ล้างตัวกรอง" })).not.toBeInTheDocument();
    });

    it("offers a quick button only for a status of the list", () => {
        const view = render(<LeaveHistoryFilters {...createProps()} />);
        const names = () => within(screen.getByRole("group", { name: "กรองตามสถานะ" }))
            .getAllByRole("button").map((button) => button.textContent);
        expect(names()).toEqual(["ทั้งหมด", "อนุมัติแล้ว", "ไม่อนุมัติ"]);

        view.rerender(<LeaveHistoryFilters {...createProps({ statusOptions: ALL_LEAVE_STATUSES })} />);
        expect(names()).toEqual(["ทั้งหมด", "รออนุมัติ", "อนุมัติแล้ว", "ไม่อนุมัติ"]);
    });

    it("keeps the quick buttons and the status select on the same value", () => {
        function Host(): ReactElement {
            const [status, setStatus] = useState<LeaveHistoryFiltersProps["status"]>("");
            return (
                <LeaveHistoryFilters
                    {...createProps({ statusOptions: ALL_LEAVE_STATUSES, status, onStatusChange: setStatus })}
                />
            );
        }
        render(<Host />);
        const pressed = () => screen.queryAllByRole("button", { pressed: true }).map((button) => button.textContent);
        const select = () => screen.getByRole("combobox", { name: "สถานะการลา" });
        openPanel();
        expect(pressed()).toEqual(["ทั้งหมด"]);

        fireEvent.click(screen.getByRole("button", { name: "ไม่อนุมัติ" }));
        expect(pressed()).toEqual(["ไม่อนุมัติ"]);
        expect(select()).toHaveTextContent("ไม่อนุมัติ");

        fireEvent.click(select());
        fireEvent.click(screen.getByRole("option", { name: "รออนุมัติ" }));
        expect(pressed()).toEqual(["รออนุมัติ"]);

        fireEvent.click(select());
        fireEvent.click(screen.getByRole("option", { name: "ไม่ได้ใช้วันลา" }));
        expect(pressed()).toEqual([]);
        fireEvent.click(screen.getByRole("button", { name: "ค้นหาและกรอง" }));
        expect(screen.getByRole("button", { name: "ค้นหาและกรอง · 1" })).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "ทั้งหมด" }));
        expect(pressed()).toEqual(["ทั้งหมด"]);
        expect(screen.getByRole("button", { name: "ค้นหาและกรอง" })).toBeInTheDocument();
    });

    it.each<[string, Partial<LeaveHistoryFiltersProps>, string]>([
        ["nothing", {}, "ค้นหาและกรอง"],
        ["every hidden filter", { query: "พัก", leaveType: "SICK", status: "NOT_TAKEN", year: "2026" }, "ค้นหาและกรอง · 4"],
        ["not a status that a quick button shows", { status: "APPROVED", year: "2026" }, "ค้นหาและกรอง · 1"],
        ["not a search that stays visible", { query: "สมชาย", isSearchAlwaysVisible: true }, "ค้นหาและกรอง"],
    ])("counts %s while closed", (_case, overrides, name) => {
        render(<LeaveHistoryFilters {...createProps({ hasActiveFilters: true, ...overrides })} />);

        expect(screen.getByRole("button", { name })).toBeInTheDocument();
    });

    it("keeps the search by name of the approver page outside the closed part", () => {
        const props = createProps({ isSearchAlwaysVisible: true });
        render(<LeaveHistoryFilters {...props} />);

        fireEvent.change(screen.getByRole("searchbox"), { target: { value: "สมชาย" } });
        expect(props.onQueryChange).toHaveBeenCalledWith("สมชาย");
        expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
        openPanel();
        expect(screen.getAllByRole("searchbox")).toHaveLength(1);
        expect(screen.getAllByRole("combobox")).toHaveLength(3);
    });

    it("resets from the closed state and keeps the keyboard on the filters", () => {
        const props = createProps({ year: "2026", hasActiveFilters: true });
        const view = render(<LeaveHistoryFilters {...props} />);

        fireEvent.click(screen.getByRole("button", { name: "ล้างตัวกรอง" }));
        view.rerender(<LeaveHistoryFilters {...createProps()} />);

        expect(props.onReset).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole("button", { name: "ล้างตัวกรอง" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "ค้นหาและกรอง" })).toHaveFocus();
    });

    it("renders only the years supplied by the authorized history metadata", () => {
        render(<LeaveHistoryFilters {...createProps({ yearOptions: [2026, 2024] })} />);
        openPanel();

        fireEvent.click(screen.getByRole("combobox", { name: "ปีที่ลา" }));

        expect(screen.getByRole("option", { name: "2569" })).toBeInTheDocument();
        expect(screen.getByRole("option", { name: "2567" })).toBeInTheDocument();
        expect(screen.queryByRole("option", { name: "2543" })).not.toBeInTheDocument();
    });

    it("clears only the leave type when selecting all types", () => {
        const props = createProps({
            leaveType: "SICK",
            status: "APPROVED",
            year: "2026",
            hasActiveFilters: true,
        });
        render(<LeaveHistoryFilters {...props} />);
        openPanel();

        fireEvent.click(screen.getByRole("combobox", { name: "ประเภทการลา" }));
        fireEvent.click(screen.getByRole("option", { name: "ทุกประเภท" }));

        expect(props.onLeaveTypeChange).toHaveBeenCalledWith("");
        expect(props.onStatusChange).not.toHaveBeenCalled();
        expect(props.onYearChange).not.toHaveBeenCalled();
    });

    it("clears only the status when selecting all statuses", () => {
        const props = createProps({
            leaveType: "SICK",
            status: "APPROVED",
            year: "2026",
            hasActiveFilters: true,
        });
        render(<LeaveHistoryFilters {...props} />);
        openPanel();

        fireEvent.click(screen.getByRole("combobox", { name: "สถานะการลา" }));
        fireEvent.click(screen.getByRole("option", { name: "ทุกสถานะ" }));

        expect(props.onStatusChange).toHaveBeenCalledWith("");
        expect(props.onLeaveTypeChange).not.toHaveBeenCalled();
        expect(props.onYearChange).not.toHaveBeenCalled();
    });

    it("clears only the year when selecting all years", () => {
        const props = createProps({
            leaveType: "SICK",
            status: "APPROVED",
            year: "2026",
            hasActiveFilters: true,
        });
        render(<LeaveHistoryFilters {...props} />);
        openPanel();

        fireEvent.click(screen.getByRole("combobox", { name: "ปีที่ลา" }));
        fireEvent.click(screen.getByRole("option", { name: "ทุกปี" }));

        expect(props.onYearChange).toHaveBeenCalledWith("");
        expect(props.onLeaveTypeChange).not.toHaveBeenCalled();
        expect(props.onStatusChange).not.toHaveBeenCalled();
    });

    it("forwards search and select changes, and resets active filters", () => {
        const props = createProps({ hasActiveFilters: true });
        const { rerender } = render(<LeaveHistoryFilters {...props} />);
        openPanel();

        fireEvent.change(
            screen.getByRole("searchbox", {
                name: "ค้นหาชื่อพนักงานในประวัติการพิจารณา",
            }),
            { target: { value: "สมชาย" } },
        );
        expect(props.onQueryChange).toHaveBeenCalledWith("สมชาย");

        fireEvent.click(screen.getByRole("combobox", { name: "ประเภทการลา" }));
        fireEvent.click(screen.getByRole("option", { name: "ลาป่วย" }));
        expect(props.onLeaveTypeChange).toHaveBeenCalledWith("SICK");

        fireEvent.click(screen.getByRole("button", { name: "ล้างตัวกรอง" }));
        expect(props.onReset).toHaveBeenCalledTimes(1);

        rerender(
            <LeaveHistoryFilters
                {...createProps({ query: "สมชาย", hasActiveFilters: true })}
            />,
        );
        expect(screen.getByRole("searchbox")).toHaveValue("สมชาย");
    });
});
