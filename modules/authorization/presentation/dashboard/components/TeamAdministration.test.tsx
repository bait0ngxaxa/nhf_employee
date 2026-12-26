import { useState, type ReactElement } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({
    apiGet: vi.fn(),
    apiPatch: vi.fn(),
    apiPost: vi.fn(),
    apiRequest: vi.fn(),
}));
vi.mock("@/lib/client/api-client", () => client);

import { capabilityFixtures, teamFixture } from "../test-fixtures";
import type {
    AuthorizationAdministrationTeamDetailData,
    AuthorizationAdministrationUserSummaryData,
} from "../types";
import { TeamAdministration } from "./TeamAdministration";
import { UnsavedChangesProvider } from "./UnsavedChanges";

const directoryUser = {
    id: 8,
    name: "สุดา ใจดี",
    email: "suda@example.com",
    role: "USER",
    isActive: true,
    deletedAt: null,
    employee: null,
    teams: [],
} satisfies AuthorizationAdministrationUserSummaryData;

const onSelectUser = vi.fn();
const onRefresh = vi.fn(async () => undefined);
const onQueryChange = vi.fn();

function Harness({
    team = teamFixture,
    initialRoleId,
}: {
    readonly team?: AuthorizationAdministrationTeamDetailData;
    readonly initialRoleId?: number;
}): ReactElement {
    const [query, setQuery] = useState("คำค้นเดิม");
    return (
        <UnsavedChangesProvider>
            <TeamAdministration
                team={team}
                loading={false}
                error={undefined}
                capabilities={capabilityFixtures}
                initialRoleId={initialRoleId}
                directory={{
                    query,
                    users: [directoryUser],
                    loading: false,
                    error: undefined,
                    onQueryChange: (next) => { onQueryChange(next); setQuery(next); },
                }}
                onSelectUser={onSelectUser}
                onRefresh={onRefresh}
            />
        </UnsavedChangesProvider>
    );
}

const click = (name: string | RegExp): void => {
    fireEvent.click(screen.getByRole("button", { name }));
};
const chooseFromMenu = async (menu: string, item: string): Promise<void> => {
    fireEvent.keyDown(screen.getByRole("button", { name: menu }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: item }));
};
const saveChecklist = async (count: number): Promise<void> => {
    click("ตรวจและบันทึก");
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: `บันทึก ${count} รายการ` }));
};

beforeEach(() => {
    vi.clearAllMocks();
    client.apiPatch.mockResolvedValue({ success: true, data: {}, status: 200, requestId: "req" });
    client.apiPost.mockResolvedValue({ success: true, data: {}, status: 201, requestId: "req" });
    client.apiRequest.mockResolvedValue({ success: true, data: {}, status: 200, requestId: "req" });
});

describe("TeamAdministration permissions", () => {
    it("shows who a change affects for everyone in the Team and for one role", () => {
        render(<Harness />);

        expect(screen.getByRole("button", { name: "ทุกคนในทีม 2 คน" })).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByText("มีผลกับ 2 คน: สมชาย ใจดี, วราภรณ์ แสงทอง")).toBeInTheDocument();
        click("ผู้ดูแลคลัง 1 คน");
        expect(screen.getByText("มีผลกับ 1 คน: สมชาย ใจดี")).toBeInTheDocument();
        click("หน้าที่เดิม 0 คน · ปิดใช้งาน");
        expect(screen.getByText(/ยังไม่มีใครมีหน้าที่นี้/)).toHaveTextContent("สิทธิ์ยังไม่มีผลจนกว่าจะเปิดใช้งาน");
    });

    it("saves the changes of the Team in one PATCH", async () => {
        render(<Harness />);

        fireEvent.click(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" }));
        fireEvent.click(screen.getByRole("checkbox", { name: "จัดการวัสดุและยอดคงเหลือ" }));
        fireEvent.click(screen.getByRole("checkbox", { name: "ดำเนินการคำขอเบิก" }));
        await saveChecklist(3);

        await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
        expect(client.apiPatch).toHaveBeenCalledTimes(1);
        expect(client.apiPatch).toHaveBeenCalledWith("/api/authorization/administration/teams/11/grants", {
            add: [
                { capabilityKey: "employee.create", scope: "ALL" },
                { capabilityKey: "stock.inventory.manage", scope: "ALL" },
            ],
            remove: [{ capabilityKey: "stock.request.process", scope: "ALL" }],
        });
    });

    it("locks what the role gets from its Team and saves the role in one PATCH", async () => {
        const team = {
            ...teamFixture,
            teamRoleGrants: [{
                ...teamFixture.teamGrants[0],
                capabilityKey: "employee.create",
                scope: "ALL",
                teamId: 11,
                teamRoleId: 21,
                capability: null,
                validation: { status: "VALID" },
                teamRole: { id: 21, teamId: 11, key: "operator", name: "ผู้ดูแลคลัง", isActive: true },
            }],
        } satisfies AuthorizationAdministrationTeamDetailData;
        render(<Harness team={team} initialRoleId={21} />);

        expect(screen.getByRole("heading", { name: "สิทธิ์ของหน้าที่ ผู้ดูแลคลัง" })).toBeInTheDocument();
        expect(screen.getByText("ทุกคนในทีมได้อยู่แล้ว")).toBeInTheDocument();
        expect(screen.queryByRole("checkbox", { name: "ดำเนินการคำขอเบิก" })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("checkbox", { name: "ดูคำขอเบิกของทุกคน" }));
        fireEvent.click(screen.getByRole("checkbox", { name: "จัดการวัสดุและยอดคงเหลือ" }));
        fireEvent.click(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" }));
        await saveChecklist(3);

        await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
        expect(client.apiPatch).toHaveBeenCalledTimes(1);
        expect(client.apiPatch).toHaveBeenCalledWith("/api/authorization/administration/teams/11/roles/21/grants", {
            add: [
                { capabilityKey: "stock.request.read", scope: "ALL" },
                { capabilityKey: "stock.inventory.manage", scope: "ALL" },
            ],
            remove: [{ capabilityKey: "employee.create", scope: "ALL" }],
        });
    });

    it.each([
        ["another target", "ผู้ดูแลคลัง 1 คน"],
        ["the member pane", "สมาชิก 2"],
    ])("asks before a draft is lost by opening %s", async (_case, button) => {
        render(<Harness />);
        fireEvent.click(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" }));

        click(button);
        let dialog = await screen.findByRole("alertdialog");
        fireEvent.click(within(dialog).getByRole("button", { name: "อยู่หน้านี้ต่อ" }));
        await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
        expect(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" })).toBeChecked();

        click(button);
        dialog = await screen.findByRole("alertdialog");
        fireEvent.click(within(dialog).getByRole("button", { name: "ทิ้งและไปต่อ" }));
        await waitFor(() => expect(screen.getByRole("button", { name: button })).toHaveAttribute("aria-pressed", "true"));
        expect(screen.queryByText(/ยังไม่บันทึก/)).not.toBeInTheDocument();
    });
});

describe("TeamAdministration lifecycle", () => {
    it("keeps configuration issues visible with the codes behind a disclosure", () => {
        render(<Harness team={{
            ...teamFixture,
            configurationIssues: [{ source: "TEAM_GRANT", code: "UNKNOWN_PERSISTED_CAPABILITY", capabilityKey: "old.capability", scope: "ALL" }],
        }} />);

        const warning = screen.getByRole("alert");
        expect(warning).toHaveTextContent(/พบการตั้งค่าสิทธิ์ของทีมที่ต้องตรวจสอบ \(1\)/);
        expect(warning).toHaveTextContent(/อาจใช้กำหนดการเข้าถึงอย่างปลอดภัยไม่ได้/);
        expect(screen.getByText("old.capability")).not.toBeVisible();
        const disclosure = screen.getByText("รายละเอียดทางเทคนิค");
        disclosure.focus();
        expect(disclosure).toHaveFocus();
        fireEvent.click(disclosure);
        expect(screen.getByText("old.capability")).toBeVisible();
    });

    it("says that an inactive Team has no effect and offers to enable it", async () => {
        render(<Harness team={{ ...teamFixture, isActive: false }} />);

        expect(screen.getByText(/ทีมนี้ปิดใช้งานอยู่/)).toHaveTextContent("ยังไม่มีผลจนกว่าจะเปิดใช้งานทีมอีกครั้ง");
        await chooseFromMenu("จัดการทีม ปฏิบัติการ", "เปิดใช้งานทีม");
        fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "เปิดใช้งาน" }));
        await waitFor(() => expect(client.apiPatch)
            .toHaveBeenCalledWith("/api/authorization/administration/teams/11", { isActive: true }));
    });

    it("confirms before disabling a Team, keeps a failure in the dialog, and starts clean next time", async () => {
        client.apiPatch.mockRejectedValue(new Error("request failed"));
        render(<Harness />);

        await chooseFromMenu("จัดการทีม ปฏิบัติการ", "ปิดใช้งานทีม");
        let dialog = await screen.findByRole("alertdialog");
        expect(dialog).toHaveTextContent("สมาชิกและสิทธิ์ที่ตั้งค่าไว้จะไม่ถูกลบ แต่การเข้าถึงจากทีมจะหยุดใช้งาน");
        fireEvent.click(within(dialog).getByRole("button", { name: "ปิดใช้งาน" }));
        expect(await within(dialog).findByText("ดำเนินการไม่สำเร็จ")).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole("button", { name: "ยกเลิก" }));
        await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());

        await chooseFromMenu("จัดการทีม ปฏิบัติการ", "ปิดใช้งานทีม");
        dialog = await screen.findByRole("alertdialog");
        expect(within(dialog).queryByText("ดำเนินการไม่สำเร็จ")).not.toBeInTheDocument();
    });

    it("edits the Team details without touching the draft", async () => {
        render(<Harness />);
        fireEvent.click(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" }));

        await chooseFromMenu("จัดการทีม ปฏิบัติการ", "แก้ไขข้อมูลทีม");
        const dialog = await screen.findByRole("dialog");
        fireEvent.change(within(dialog).getByLabelText("ชื่อทีม"), { target: { value: "ปฏิบัติการกลาง" } });
        fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกข้อมูล" }));

        await waitFor(() => expect(client.apiPatch).toHaveBeenCalledWith(
            "/api/authorization/administration/teams/11",
            { name: "ปฏิบัติการกลาง", description: "ทีมปฏิบัติการ" },
        ));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        expect(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" })).toBeChecked();
        expect(screen.getByRole("button", { name: "จัดการทีม ปฏิบัติการ" })).toHaveFocus();
    });

    it("creates, renames, and disables a role", async () => {
        render(<Harness initialRoleId={21} />);

        click("เพิ่มหน้าที่");
        let dialog = await screen.findByRole("dialog");
        fireEvent.change(within(dialog).getByLabelText("ชื่อหน้าที่"), { target: { value: "ผู้ช่วย" } });
        fireEvent.click(within(dialog).getByRole("button", { name: "เพิ่มหน้าที่" }));
        await waitFor(() => expect(client.apiPost).toHaveBeenCalledWith(
            "/api/authorization/administration/teams/11/roles",
            { key: expect.stringMatching(/^new-role-/), name: "ผู้ช่วย" },
        ));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

        await chooseFromMenu("จัดการหน้าที่ ผู้ดูแลคลัง", "เปลี่ยนชื่อหน้าที่");
        dialog = await screen.findByRole("dialog");
        fireEvent.change(within(dialog).getByLabelText("ชื่อหน้าที่"), { target: { value: "หัวหน้าคลัง" } });
        fireEvent.click(within(dialog).getByRole("button", { name: "บันทึกข้อมูล" }));
        await waitFor(() => expect(client.apiPatch).toHaveBeenCalledWith(
            "/api/authorization/administration/teams/11/roles/21",
            { name: "หัวหน้าคลัง" },
        ));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

        await chooseFromMenu("จัดการหน้าที่ ผู้ดูแลคลัง", "ปิดใช้งานหน้าที่");
        dialog = await screen.findByRole("alertdialog");
        expect(dialog).toHaveTextContent("จะไม่ลบสมาชิกหรือสิทธิ์ของหน้าที่นี้");
        fireEvent.click(within(dialog).getByRole("button", { name: "ปิดใช้งาน" }));
        await waitFor(() => expect(client.apiPatch).toHaveBeenLastCalledWith(
            "/api/authorization/administration/teams/11/roles/21",
            { isActive: false },
        ));
    });
});

describe("TeamAdministration members", () => {
    it("opens a member, changes a role at once, and confirms a removal", async () => {
        render(<Harness />);
        click("สมาชิก 2");

        click(/^สมชาย ใจดี/);
        expect(onSelectUser).toHaveBeenCalledWith(7, "สมชาย ใจดี");

        fireEvent.change(screen.getByLabelText("หน้าที่ในทีมของ วราภรณ์ แสงทอง"), { target: { value: "21" } });
        await waitFor(() => expect(client.apiPatch).toHaveBeenCalledWith(
            "/api/authorization/administration/teams/11/members/9",
            { teamRoleId: 21 },
        ));
        await waitFor(() => expect(screen.getByRole("button", { name: "เพิ่มสมาชิก" })).toBeEnabled());

        click("นำ สมชาย ใจดี ออกจากทีม");
        const dialog = await screen.findByRole("alertdialog");
        expect(client.apiRequest).not.toHaveBeenCalled();
        fireEvent.click(within(dialog).getByRole("button", { name: "นำออกจากทีม" }));
        await waitFor(() => expect(client.apiRequest).toHaveBeenCalledWith(
            "/api/authorization/administration/teams/11/members/7",
            { method: "DELETE" },
        ));
    });

    it("shows account and employee state only when it is not normal", () => {
        const [first, second] = teamFixture.memberships;
        if (!first || !second) throw new Error("fixture");
        render(<Harness team={{
            ...teamFixture,
            memberships: [first, { ...second, user: { ...second.user, isActive: false, employee: null } }],
        }} />);
        click("สมาชิก 2");

        const [normal, blocked] = screen.getAllByRole("listitem");
        expect(normal).not.toHaveTextContent(/ปิดใช้งาน$|ใช้งานอยู่|ไม่เชื่อม/);
        expect(blocked).toHaveTextContent("ไม่เชื่อมกับข้อมูลพนักงาน");
        expect(within(blocked as HTMLElement).getAllByText("ปิดใช้งาน").length).toBeGreaterThan(0);
    });

    it("starts and ends an Add Member session with an empty query", async () => {
        render(<Harness />);
        click("สมาชิก 2");
        click("เพิ่มสมาชิก");
        expect(screen.getByLabelText("ค้นหาผู้ใช้")).toHaveValue("");
        fireEvent.change(screen.getByLabelText("ค้นหาผู้ใช้"), { target: { value: "suda" } });

        click("ปิดแบบฟอร์มเพิ่มสมาชิก");
        fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "ทิ้งข้อมูล" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

        click("เพิ่มสมาชิก");
        expect(screen.getByLabelText("ค้นหาผู้ใช้")).toHaveValue("");
        expect(onQueryChange).toHaveBeenLastCalledWith("");
    });
});
