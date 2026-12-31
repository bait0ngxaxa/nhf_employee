import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { LeaveAnalyticsResponse } from "../../../domain/analytics-response";
import { LeaveReportsDashboard } from "../LeaveReportsDashboard";
import { LeaveReportAnalytics } from "./LeaveReportAnalytics";
import { sortLeaveBalanceRows } from "./LeaveReportBalances";

const mocks = vi.hoisted(() => ({ query: vi.fn(), mutate: vi.fn() }));

vi.mock("./useLeaveReportAnalytics", () => ({
    useLeaveReportAnalytics: (params: URLSearchParams) => mocks.query(params),
}));
vi.mock("./LeaveReportCharts", () => ({
    LeaveMonthlyChart: () => <h3>วันลาที่ใช้รายเดือน</h3>,
    LeaveTypeShareChart: () => <h3>สัดส่วนตามประเภทการลา</h3>,
    LeaveDepartmentChart: () => <h3>วันลาที่ใช้ตามแผนก</h3>,
    LeaveTopEmployeesChart: ({ rows, onSelect }: { rows: { employeeId: number; name: string }[]; onSelect: (id: number) => void }) => (
        <ol aria-label="อันดับพนักงาน">
            {rows.map((row) => <li key={row.employeeId}><button type="button" onClick={() => onSelect(row.employeeId)}>{row.name}</button></li>)}
        </ol>
    ),
}));
vi.mock("./LeaveReportExportPanel", () => ({ LeaveReportExportPanel: () => <p>แผงส่งออก Excel</p> }));

const balance = (remaining: number) => ({
    SICK: { entitlementDays: 30, usedDays: 30 - remaining, remainingDays: remaining },
    PERSONAL: { entitlementDays: 6, usedDays: 1, remainingDays: 5 },
    VACATION: { entitlementDays: 6, usedDays: 0, remainingDays: 6 },
});

function response(overrides: Partial<LeaveAnalyticsResponse> = {}): LeaveAnalyticsResponse {
    return {
        view: "assigned",
        filters: { year: 2031, fromMonth: 1, toMonth: 12 },
        period: { start: "2030-12-31T17:00:00.000Z", end: "2031-12-31T17:00:00.000Z", timezone: "Asia/Bangkok" },
        kpis: {
            usedDays: 7.5,
            employeesOnLeave: 3,
            headcount: 2,
            unassignedCount: null,
            averageDaysPerEmployee: 3.75,
            pendingCount: 1,
            pendingDays: 1,
            inactiveCount: 1,
            notTakenCount: 1,
            overQuotaDays: 1,
            vacationRemainingDays: 12,
        },
        monthly: [],
        typeShare: [],
        departments: null,
        topEmployees: [{ employeeId: 11, name: "สมชาย ใจดี", departmentName: "การเงิน", position: "เจ้าหน้าที่", days: 5 }],
        balances: [
            { employeeId: 11, name: "สมชาย ใจดี", departmentName: "การเงิน", position: "เจ้าหน้าที่", balances: balance(28) },
            { employeeId: 12, name: "กมล บุญมา", departmentName: "บุคคล", position: "เจ้าหน้าที่", balances: balance(-1) },
        ],
        detail: null,
        dataQuality: { mismatchedRequests: 0 },
        options: { departments: [{ id: 3, name: "การเงิน" }], years: [2031, 2030] },
        freshness: { generatedAt: "2031-06-20T08:00:00.000Z" },
        ...overrides,
    };
}

beforeAll(() => {
    // jsdom has no matchMedia; tabs and the drill-down focus read the reduced-motion preference.
    Object.defineProperty(window, "matchMedia", {
        configurable: true,
        value: (query: string) => ({
            matches: false,
            media: query,
            onchange: null,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            addListener: vi.fn(),
            removeListener: vi.fn(),
            dispatchEvent: vi.fn(),
        }),
    });
    Element.prototype.scrollIntoView = vi.fn();
});

const lastParams = (): URLSearchParams => mocks.query.mock.lastCall?.[0] as URLSearchParams;

describe("Leave report capability visibility", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.query.mockReturnValue({ data: response(), isLoading: false, isValidating: false, mutate: mocks.mutate });
    });

    const none = { assigned: false, organization: false };
    const assigned = { assigned: true, organization: false };

    it("renders nothing without any report capability", () => {
        const { container } = render(<LeaveReportsDashboard capabilities={{ canReadLeaveReports: none, canExportLeaveReports: none }} />);
        expect(container).toBeEmptyDOMElement();
    });

    it("shows only the Excel view to an export-only actor", () => {
        render(<LeaveReportsDashboard capabilities={{ canReadLeaveReports: none, canExportLeaveReports: assigned }} />);
        expect(screen.getByText("แผงส่งออก Excel")).toBeInTheDocument();
        expect(screen.queryByRole("tab")).not.toBeInTheDocument();
        expect(mocks.query).not.toHaveBeenCalled();
    });

    it("shows only the overview to a read-only actor", () => {
        render(<LeaveReportsDashboard capabilities={{ canReadLeaveReports: assigned, canExportLeaveReports: none }} />);
        expect(screen.getByRole("heading", { name: "ภาพรวมการลา" })).toBeInTheDocument();
        expect(screen.queryByText("แผงส่งออก Excel")).not.toBeInTheDocument();
    });

    it("(c) shows only the organization overview, without a view switch, to an ALL reader without a relationship", () => {
        mocks.query.mockReturnValue({ data: response({ view: "organization", departments: [] }), isLoading: false, isValidating: false, mutate: mocks.mutate });
        const organizationOnly = { assigned: false, organization: true };
        render(<LeaveReportsDashboard capabilities={{ canReadLeaveReports: organizationOnly, canExportLeaveReports: none }} />);

        expect(screen.queryByRole("tab")).not.toBeInTheDocument();
        expect(screen.queryByText("แผงส่งออก Excel")).not.toBeInTheDocument();
        expect(screen.queryByRole("radiogroup", { name: "ขอบเขตรายงาน" })).not.toBeInTheDocument();
        expect(lastParams().get("view")).toBe("organization");
    });

    it("(d) offers both tabs, organization only, to an ALL reader and exporter without a relationship", () => {
        mocks.query.mockReturnValue({ data: response({ view: "organization", departments: [] }), isLoading: false, isValidating: false, mutate: mocks.mutate });
        const organizationOnly = { assigned: false, organization: true };
        render(<LeaveReportsDashboard capabilities={{ canReadLeaveReports: organizationOnly, canExportLeaveReports: organizationOnly }} />);

        expect(screen.getByRole("tab", { name: "ภาพรวม" })).toBeInTheDocument();
        expect(screen.getByRole("tab", { name: "รายงาน Excel" })).toBeInTheDocument();
        expect(screen.queryByRole("radiogroup", { name: "ขอบเขตรายงาน" })).not.toBeInTheDocument();
        expect(lastParams().get("view")).toBe("organization");
    });

    it("offers both views as tabs to an actor with both capabilities", () => {
        render(<LeaveReportsDashboard capabilities={{ canReadLeaveReports: assigned, canExportLeaveReports: assigned }} />);
        expect(screen.getByRole("tab", { name: "ภาพรวม" })).toBeInTheDocument();
        expect(screen.getByRole("tab", { name: "รายงาน Excel" })).toBeInTheDocument();
    });
});

describe("Leave report analytics overview", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.query.mockReturnValue({ data: response(), isLoading: false, isValidating: false, mutate: mocks.mutate });
    });

    it("requests the assigned view without a view switch or department filter for ASSIGNED-only actors", () => {
        render(<LeaveReportAnalytics availability={{ assigned: true, organization: false }} />);

        expect(lastParams().get("view")).toBe("assigned");
        expect(screen.queryByRole("radiogroup", { name: "ขอบเขตรายงาน" })).not.toBeInTheDocument();
        expect(screen.queryByLabelText("แผนก")).not.toBeInTheDocument();
        expect(screen.getByText("3.75 วัน")).toBeInTheDocument();
        const average = screen.getByText("เฉลี่ยต่อคน").closest("div");
        expect(average).toHaveTextContent("(วันลาที่ใช้ ÷ จำนวนพนักงานปัจจุบันในมุมมองนี้)");
        expect(average).toHaveTextContent("ตัวหารคือพนักงานที่ทำงานอยู่ปัจจุบัน 2 คน ส่วนวันลาที่ใช้รวมวันลาของคนที่ย้ายออกจากทีมแล้วด้วย");
        expect(average).not.toHaveTextContent("ยังไม่กำหนดผู้อนุมัติ");
    });

    it.each([
        [1234, "ตัวหารคือพนักงานปัจจุบันที่มีผู้อนุมัติ 4 คน ไม่รวม 1,234 คนที่ยังไม่กำหนดผู้อนุมัติ ส่วนวันลาที่ใช้"],
        [0, "ตัวหารคือพนักงานปัจจุบันที่มีผู้อนุมัติ 4 คน ส่วนวันลาที่ใช้"],
    ])("says who the organization average leaves out (%i without an approver)", (unassignedCount, note) => {
        mocks.query.mockReturnValue({
            data: response({ view: "organization", departments: [], kpis: { ...response().kpis, headcount: 4, unassignedCount } }),
            isLoading: false, isValidating: false, mutate: mocks.mutate,
        });
        render(<LeaveReportAnalytics availability={{ assigned: false, organization: true }} />);
        expect(screen.getByText("เฉลี่ยต่อคน").closest("div")).toHaveTextContent(note);
    });

    it("(e) defaults an ALL holder who is also an approver to the organization view and switches views, dropping the department filter", () => {
        mocks.query.mockReturnValue({ data: response({ view: "organization", departments: [] }), isLoading: false, isValidating: false, mutate: mocks.mutate });
        render(<LeaveReportAnalytics availability={{ assigned: true, organization: true }} />);

        expect(lastParams().get("view")).toBe("organization");
        expect(screen.getByText("เฉลี่ยต่อคน").closest("div")).toHaveTextContent("คนที่พ้นสภาพพนักงานแล้ว");
        fireEvent.change(screen.getByLabelText("แผนก"), { target: { value: "3" } });
        fireEvent.submit(screen.getByRole("form", { name: "ตัวกรองรายงานการลา" }));
        expect(lastParams().get("departmentId")).toBe("3");

        fireEvent.click(screen.getByRole("radio", { name: "ทีมที่ฉันอนุมัติ" }));
        expect(lastParams().get("view")).toBe("assigned");
        expect(lastParams().has("departmentId")).toBe(false);
        expect(screen.getByRole("radio", { name: "ทีมที่ฉันอนุมัติ" })).toHaveAttribute("aria-checked", "true");
    });

    it("applies year, month range and leave type filters and resets them", () => {
        render(<LeaveReportAnalytics availability={{ assigned: true, organization: false }} />);

        fireEvent.change(screen.getByLabelText("ปีการลา"), { target: { value: "2030" } });
        fireEvent.change(screen.getByLabelText("ตั้งแต่เดือน"), { target: { value: "3" } });
        fireEvent.change(screen.getByLabelText("ถึงเดือน"), { target: { value: "6" } });
        fireEvent.change(screen.getByLabelText("ประเภทการลา"), { target: { value: "SICK" } });
        fireEvent.submit(screen.getByRole("form", { name: "ตัวกรองรายงานการลา" }));
        expect(Object.fromEntries(lastParams())).toMatchObject({ view: "assigned", year: "2030", fromMonth: "3", toMonth: "6", leaveType: "SICK" });

        fireEvent.click(screen.getByRole("button", { name: "ล้างตัวกรอง" }));
        expect(lastParams().has("leaveType")).toBe(false);
        expect(lastParams().get("fromMonth")).toBe("1");
    });

    it("drills down from the Top 10 and the balance table, then closes", () => {
        const view = render(<LeaveReportAnalytics availability={{ assigned: true, organization: false }} />);

        fireEvent.click(within(screen.getByRole("list", { name: "อันดับพนักงาน" })).getByRole("button", { name: "สมชาย ใจดี" }));
        expect(lastParams().get("employeeId")).toBe("11");
        expect(lastParams().get("page")).toBe("1");

        fireEvent.click(screen.getByRole("button", { name: /กมล บุญมา/ }));
        expect(lastParams().get("employeeId")).toBe("12");

        mocks.query.mockReturnValue({
            data: response({
                detail: {
                    employee: { employeeId: 12, name: "กมล บุญมา", departmentName: "บุคคล", position: "เจ้าหน้าที่" },
                    balances: null,
                    requests: [],
                    page: 1,
                    hasMore: false,
                    total: 0,
                },
            }),
            isLoading: false,
            isValidating: false,
            mutate: mocks.mutate,
        });
        view.rerender(<LeaveReportAnalytics availability={{ assigned: true, organization: false }} />);
        expect(screen.getByRole("heading", { name: "กมล บุญมา" })).toHaveFocus();
        expect(screen.getByText(/ไม่แสดงยอดคงเหลือ/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "ปิดรายละเอียด" }));
        expect(lastParams().has("employeeId")).toBe(false);
    });

    it("shows over-quota balances as text, not colour alone, and sorts by a column", () => {
        render(<LeaveReportAnalytics availability={{ assigned: true, organization: false }} />);

        expect(screen.getByText("เกิน 1")).toBeInTheDocument();
        const header = screen.getByRole("columnheader", { name: /ลาป่วย คงเหลือ/ });
        fireEvent.click(within(header).getByRole("button"));
        expect(header).toHaveAttribute("aria-sort", "descending");
        const rows = screen.getAllByRole("row").slice(1);
        expect(within(rows[0]).getByText("สมชาย ใจดี")).toBeInTheDocument();
    });

    it("shows a skeleton while loading and the server's Thai message with retry on error", () => {
        mocks.query.mockReturnValue({ data: undefined, isLoading: true, isValidating: true, mutate: mocks.mutate });
        const { rerender } = render(<LeaveReportAnalytics availability={{ assigned: true, organization: false }} />);
        expect(screen.getByRole("status", { name: "กำลังโหลดรายงานการลา" })).toBeInTheDocument();

        mocks.query.mockReturnValue({ data: undefined, error: new Error("เกินกว่าที่รายงานรองรับ กรุณาเลือกช่วงให้แคบลง"), isLoading: false, isValidating: false, mutate: mocks.mutate });
        rerender(<LeaveReportAnalytics availability={{ assigned: true, organization: false }} />);
        expect(screen.getByRole("alert")).toHaveTextContent("เกินกว่าที่รายงานรองรับ");
        fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
        expect(mocks.mutate).toHaveBeenCalledOnce();
    });

    it("explains legacy rows whose duration does not match the working days", () => {
        mocks.query.mockReturnValue({ data: response({ dataQuality: { mismatchedRequests: 2 } }), isLoading: false, isValidating: false, mutate: mocks.mutate });
        render(<LeaveReportAnalytics availability={{ assigned: true, organization: false }} />);
        expect(screen.getByRole("note")).toHaveTextContent("2 รายการ");
    });
});

describe("sortLeaveBalanceRows", () => {
    it("sorts by remaining days with a stable employee-id tie-break", () => {
        const rows = response().balances;
        expect(sortLeaveBalanceRows(rows, "SICK", "asc").map(({ employeeId }) => employeeId)).toEqual([12, 11]);
        expect(sortLeaveBalanceRows(rows, "VACATION", "desc").map(({ employeeId }) => employeeId)).toEqual([11, 12]);
    });
});
