import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const useData = vi.hoisted(() => vi.fn());
const createTeam = vi.hoisted(() => vi.fn());
vi.mock("./hooks/useAuthorizationAdministration", () => ({ useAuthorizationAdministrationData: useData }));
vi.mock("./api", async (importOriginal) => ({ ...await importOriginal<object>(), createTeam }));

import { AuthorizationAdministrationWorkspace } from "./AuthorizationAdministrationWorkspace";
import { overviewFixture, teamFixture, userFixture } from "./test-fixtures";
import type { AuthorizationAdministrationOverviewData } from "./types";

const inactiveTeam = { ...teamFixture, id: 10, name: "ธุรการเดิม", isActive: false };
const otherTeam = { ...teamFixture, id: 12, name: "ไอที" };
const otherUser = {
    ...userFixture,
    user: { ...userFixture.user, id: 9, name: "วราภรณ์ แสงทอง", email: "waraporn@example.com" },
};
const overview = overviewFixture([inactiveTeam, teamFixture, otherTeam]);

const refresh = {
    refreshOverview: vi.fn(async () => undefined),
    refreshTeam: vi.fn(async () => undefined),
    refreshUser: vi.fn(async () => undefined),
    refreshDirectory: vi.fn(async () => undefined),
};

function mockData(data: AuthorizationAdministrationOverviewData = overview): void {
    useData.mockImplementation(({ selectedTeamId, selectedUserId }: {
        readonly selectedTeamId: number | null;
        readonly selectedUserId: number | null;
    }) => ({
        overview: data,
        overviewError: undefined,
        overviewLoading: false,
        team: [inactiveTeam, teamFixture, otherTeam].find((team) => team.id === selectedTeamId),
        teamError: undefined,
        teamLoading: false,
        user: [userFixture, otherUser].find(({ user }) => user.id === selectedUserId),
        userError: undefined,
        userLoading: false,
        directoryUsers: [userFixture.user, otherUser.user],
        directoryError: undefined,
        directoryLoading: false,
        ...refresh,
    }));
}

const teamNavigation = (): HTMLElement => screen.getByRole("navigation", { name: "เลือกทีม" });

beforeEach(() => {
    vi.clearAllMocks();
    mockData();
});

describe("AuthorizationAdministrationWorkspace", () => {
    it("opens the first active Team and lists active Teams first", () => {
        const { container } = render(<AuthorizationAdministrationWorkspace initialOverview={overview} />);

        expect(screen.getByRole("heading", { level: 1, name: "การจัดการสิทธิ์" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { level: 2, name: "ปฏิบัติการ" })).toBeInTheDocument();
        expect(within(teamNavigation()).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
            "ปฏิบัติการ2 คน", "ไอที2 คน", "ธุรการเดิม2 คน · ปิดใช้งาน",
        ]);
        expect(screen.queryByLabelText("ค้นหาทีม")).not.toBeInTheDocument();
        expect(container.querySelector("main")).toBeNull();
    });

    it("switches Teams from the list and from the narrow select", () => {
        render(<AuthorizationAdministrationWorkspace initialOverview={overview} />);

        fireEvent.click(within(teamNavigation()).getByRole("button", { name: /ไอที/ }));
        expect(screen.getByRole("heading", { level: 2, name: "ไอที" })).toBeInTheDocument();
        fireEvent.change(screen.getByRole("combobox", { name: "ทีม" }), { target: { value: "10" } });
        expect(screen.getByRole("heading", { level: 2, name: "ธุรการเดิม" })).toBeInTheDocument();
    });

    it("offers a Team search only for a long list", () => {
        const teams = Array.from({ length: 9 }, (_, index) => ({ ...teamFixture, id: 100 + index, name: `ทีมที่ ${index + 1}` }));
        const many = overviewFixture(teams);
        mockData(many);
        render(<AuthorizationAdministrationWorkspace initialOverview={many} />);

        fireEvent.change(screen.getByLabelText("ค้นหาทีม"), { target: { value: "ที่ 7" } });
        expect(within(teamNavigation()).getAllByRole("listitem")).toHaveLength(1);
        fireEvent.change(screen.getByLabelText("ค้นหาทีม"), { target: { value: "ไม่มี" } });
        expect(screen.getByText("ไม่พบทีมที่ตรงกับคำค้น")).toBeInTheDocument();
    });

    it("shows the empty state when there is no Team", () => {
        const empty = overviewFixture([]);
        mockData(empty);
        render(<AuthorizationAdministrationWorkspace initialOverview={empty} />);

        expect(screen.getByText("ยังไม่มีทีม")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "สร้างทีม" }));
        expect(screen.getByRole("dialog", { name: "สร้างทีม" })).toBeInTheDocument();
    });

    it("asks before the view or the Team changes, and keeps the draft on staying", async () => {
        render(<AuthorizationAdministrationWorkspace initialOverview={overview} />);
        fireEvent.click(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" }));

        for (const leave of [
            screen.getByRole("button", { name: "รายบุคคล" }),
            within(teamNavigation()).getByRole("button", { name: /ไอที/ }),
        ]) {
            fireEvent.click(leave);
            const dialog = await screen.findByRole("alertdialog");
            fireEvent.click(within(dialog).getByRole("button", { name: "อยู่หน้านี้ต่อ" }));
            await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
            expect(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" })).toBeChecked();
        }

        fireEvent.click(within(teamNavigation()).getByRole("button", { name: /ไอที/ }));
        fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "ทิ้งและไปต่อ" }));
        await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: "ไอที" })).toBeInTheDocument());
        expect(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" })).not.toBeChecked();
    });

    it("refreshes everything from the one button and keeps the draft", async () => {
        render(<AuthorizationAdministrationWorkspace initialOverview={overview} />);
        fireEvent.click(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" }));

        fireEvent.click(screen.getByRole("button", { name: /โหลด/ }));
        await waitFor(() => expect(refresh.refreshTeam).toHaveBeenCalledTimes(1));
        expect(refresh.refreshOverview).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(screen.getByRole("button", { name: /โหลด/ })).toBeEnabled());
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
        expect(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" })).toBeChecked();
    });

    it("opens a new Team only after asking about the draft", async () => {
        createTeam.mockResolvedValue({ ...otherTeam });
        render(<AuthorizationAdministrationWorkspace initialOverview={overview} />);
        fireEvent.click(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" }));

        fireEvent.click(within(teamNavigation()).getByRole("button", { name: "สร้างทีม" }));
        const form = await screen.findByRole("dialog", { name: "สร้างทีม" });
        fireEvent.change(within(form).getByLabelText("ชื่อทีม"), { target: { value: "ไอที" } });
        fireEvent.click(within(form).getByRole("button", { name: "สร้างทีม" }));

        const confirmation = await screen.findByRole("alertdialog", { name: /ทิ้งการเปลี่ยนแปลง/ });
        expect(createTeam).toHaveBeenCalledWith({ key: expect.stringMatching(/^new-team-/), name: "ไอที", description: null });
        fireEvent.click(within(confirmation).getByRole("button", { name: "ทิ้งและไปต่อ" }));
        await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: "ไอที" })).toBeInTheDocument());
    });

    it("opens a member with their name in the search, and their Team with the role selected", async () => {
        render(<AuthorizationAdministrationWorkspace initialOverview={overview} />);
        fireEvent.click(screen.getByRole("button", { name: "สมาชิก 2" }));
        fireEvent.click(screen.getByRole("button", { name: /^สมชาย ใจดี/ }));

        expect(screen.getByRole("button", { name: "รายบุคคล" })).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByLabelText("ค้นหาพนักงาน")).toHaveValue("สมชาย ใจดี");
        expect(screen.getByRole("heading", { level: 2, name: "สมชาย ใจดี" })).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "ปฏิบัติการ · ผู้ดูแลคลัง" }));
        expect(screen.getByRole("heading", { level: 2, name: "ปฏิบัติการ" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "ผู้ดูแลคลัง 1 คน" })).toHaveAttribute("aria-pressed", "true");
    });

    it("asks before another person is opened over a draft, but not while searching", async () => {
        render(<AuthorizationAdministrationWorkspace initialOverview={overview} />);
        fireEvent.click(screen.getByRole("button", { name: "รายบุคคล" }));
        expect(screen.getByText("พิมพ์ชื่อหรืออีเมลเพื่อค้นหา")).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText("ค้นหาพนักงาน"), { target: { value: "ส" } });
        fireEvent.click(screen.getByRole("button", { name: /somchai@example.com/ }));
        fireEvent.click(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" }));

        fireEvent.change(screen.getByLabelText("ค้นหาพนักงาน"), { target: { value: "วรา" } });
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /waraporn@example.com/ }));
        fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "ทิ้งและไปต่อ" }));

        await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: "วราภรณ์ แสงทอง" })).toBeInTheDocument());
        expect(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" })).not.toBeChecked();
    });
});
