import type { ReactElement } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({
    apiGet: vi.fn(),
    apiPatch: vi.fn(),
    apiPost: vi.fn(),
    apiRequest: vi.fn(),
}));
vi.mock("@/lib/client/api-client", () => client);

import { capabilityFixtures, userFixture } from "../test-fixtures";
import type { AuthorizationAdministrationUserDetailData } from "../types";
import { UnsavedChangesProvider } from "./UnsavedChanges";
import { UserAccessPanel } from "./UserAccessPanel";

type UserDetail = AuthorizationAdministrationUserDetailData;

const onSelectUser = vi.fn();
const onSelectTeam = vi.fn();
const onRefresh = vi.fn(async () => undefined);

function Panel({
    user = userFixture,
    query = "สม",
}: {
    readonly user?: UserDetail | null;
    readonly query?: string;
}): ReactElement {
    return (
        <UnsavedChangesProvider>
            <UserAccessPanel
                user={user ?? undefined}
                selectedUserId={user?.user.id ?? null}
                loading={false}
                error={undefined}
                capabilities={capabilityFixtures}
                directory={{
                    query,
                    users: [userFixture.user],
                    loading: false,
                    error: undefined,
                    onQueryChange: vi.fn(),
                }}
                onSelectUser={onSelectUser}
                onSelectTeam={onSelectTeam}
                onRefresh={onRefresh}
            />
        </UnsavedChangesProvider>
    );
}

const invalidStatus = {
    status: "INVALID_CONFIGURATION",
    error: { code: "UNKNOWN_PERSISTED_CAPABILITY", capabilityKey: "old.capability", teamId: 11 },
} as const;

beforeEach(() => {
    vi.clearAllMocks();
    client.apiPatch.mockResolvedValue({ success: true, data: {}, status: 200, requestId: "req" });
});

describe("UserAccessPanel directory", () => {
    it("explains how to start and lets a result be chosen", () => {
        const { rerender } = render(<Panel user={null} query="" />);
        expect(screen.getByText("พิมพ์ชื่อหรืออีเมลเพื่อค้นหา")).toBeInTheDocument();
        expect(screen.getByText("เลือกคนเพื่อดูสิทธิ์")).toBeInTheDocument();

        rerender(<Panel user={null} />);
        const result = screen.getByRole("button", { name: /สมชาย ใจดี/ });
        expect(result).toHaveTextContent("ทีมปฏิบัติการ");
        fireEvent.click(result);
        expect(onSelectUser).toHaveBeenCalledWith(7);
    });

    it("gives way to the chosen person when narrow, and comes back on request", () => {
        // jsdom has no layout, so the hidden directory is what a narrow workspace shows.
        render(<Panel />);

        expect(screen.getByRole("heading", { level: 2, name: "สมชาย ใจดี" })).toHaveFocus();
        fireEvent.click(screen.getByRole("button", { name: "เปลี่ยนคน" }));
        expect(screen.queryByRole("button", { name: "เปลี่ยนคน" })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /somchai@example.com/ }));
        expect(screen.getByRole("button", { name: "เปลี่ยนคน" })).toBeInTheDocument();
        expect(onSelectUser).not.toHaveBeenCalled();
    });
});

describe("UserAccessPanel person", () => {
    it("shows identity without normal states or technical roles", () => {
        render(<Panel />);

        expect(screen.getAllByText("somchai@example.com").length).toBeGreaterThan(0);
        for (const text of ["ใช้งานอยู่", "พนักงานใช้งานอยู่", "USER", "ADMIN"]) {
            expect(screen.queryByText(text)).not.toBeInTheDocument();
        }
        fireEvent.click(screen.getByRole("button", { name: "ปฏิบัติการ · ผู้ดูแลคลัง" }));
        expect(onSelectTeam).toHaveBeenCalledWith(11, 21);
    });

    it("warns when the account or the employee cannot be used", () => {
        render(<Panel user={{
            ...userFixture,
            user: {
                ...userFixture.user,
                isActive: false,
                employee: { id: 7, displayName: "สมชาย", status: "SUSPENDED", deletedAt: null },
            },
        }} />);

        expect(screen.getByText("พนักงานถูกระงับ")).toBeInTheDocument();
        expect(screen.getByText(/บัญชีนี้ไม่พร้อมใช้งาน/)).toBeInTheDocument();
    });

    it("saves the changes of the person in one PATCH", async () => {
        render(<Panel />);

        expect(screen.getByText("ได้จากทีมปฏิบัติการ")).toBeInTheDocument();
        expect(screen.queryByRole("checkbox", { name: "ดำเนินการคำขอเบิก" })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("checkbox", { name: "ดูคำขอเบิกของทุกคน" }));
        fireEvent.click(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" }));
        fireEvent.click(screen.getByRole("checkbox", { name: "รับงานและจัดการ Ticket" }));
        fireEvent.click(screen.getByRole("button", { name: "ตรวจและบันทึก" }));
        const dialog = await screen.findByRole("dialog", { name: "เปลี่ยนสิทธิ์ของสมชาย ใจดี" });
        expect(dialog).toHaveTextContent("มีผลกับ 1 คน: สมชาย ใจดี");
        fireEvent.click(within(dialog).getByRole("button", { name: "บันทึก 3 รายการ" }));

        await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
        expect(client.apiPatch).toHaveBeenCalledTimes(1);
        expect(client.apiPatch).toHaveBeenCalledWith("/api/authorization/administration/users/7/grants", {
            add: [
                { capabilityKey: "stock.request.read", scope: "ALL" },
                { capabilityKey: "employee.create", scope: "ALL" },
            ],
            remove: [{ capabilityKey: "it.ticket.manage", scope: "ALL" }],
        });
    });

    it("shows a direct it.ticket.manage grant with its limitation, and lets it be removed", () => {
        render(<Panel />);

        const manage = screen.getByRole("checkbox", { name: "รับงานและจัดการ Ticket" });
        expect(manage).toBeChecked();
        expect(manage).toHaveAccessibleDescription("เฉพาะคนนี้");
        fireEvent.click(screen.getByRole("button", { name: "รายละเอียด รับงานและจัดการ Ticket" }));
        const panel = screen.getByRole("region", { name: "รายละเอียด รับงานและจัดการ Ticket" });
        expect(panel).toHaveTextContent("การรับงานต้องมีครบสามสิทธิ์");
        expect(panel).toHaveTextContent("สิทธิ์เฉพาะบุคคล");
        expect(panel).not.toHaveTextContent("raw limitation label");

        fireEvent.click(manage);
        expect(screen.getByText(/ยังไม่บันทึก/)).toHaveTextContent("นำออก 1 รายการ");
    });
});

describe("UserAccessPanel invalid configuration", () => {
    it.each([
        ["resolver", { resolverEffectivePermissionStatus: invalidStatus, resolverEffectivePermissions: [] }],
        ["effective access", { effectiveAccessStatus: invalidStatus, effectiveAccess: [] }],
    ])("shows no checklist when the %s is invalid", (_source, change) => {
        render(<Panel user={{
            ...userFixture,
            ...change,
            configurationIssues: [{ source: "EFFECTIVE_RESOLUTION", ...invalidStatus.error }],
        }} />);

        expect(screen.getByText(/บางสิทธิ์ของผู้ใช้นี้ไม่สามารถนำมาใช้งานได้อย่างปลอดภัย/)).toBeInTheDocument();
        expect(screen.getByText("พบสิทธิ์ที่ไม่มีอยู่ในรายการระบบปัจจุบัน")).toBeVisible();
        expect(screen.getByText("UNKNOWN_PERSISTED_CAPABILITY")).not.toBeVisible();
        expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
        expect(screen.queryByLabelText("ค้นหาสิทธิ์")).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /รายละเอียด|ตรวจและบันทึก/ })).not.toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "ผู้ดูแลหน้าจัดการสิทธิ์" })).toBeInTheDocument();
    });

    it("discards an open draft and dialog when a refresh turns out invalid", async () => {
        const { rerender } = render(<Panel />);
        fireEvent.click(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" }));
        fireEvent.click(screen.getByRole("button", { name: "ตรวจและบันทึก" }));
        await screen.findByRole("dialog");

        rerender(<Panel user={{ ...userFixture, resolverEffectivePermissionStatus: invalidStatus }} />);
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

        rerender(<Panel />);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน" })).not.toBeChecked();
    });
});

describe("UserAccessPanel system role", () => {
    it("confirms promotion and says that it adds no business permission", async () => {
        render(<Panel />);

        fireEvent.click(screen.getByRole("button", { name: "อนุญาตให้จัดการสิทธิ์" }));
        const dialog = await screen.findByRole("alertdialog", { name: "อนุญาตให้จัดการสิทธิ์หรือไม่?" });
        expect(dialog).toHaveTextContent("ไม่ได้เพิ่มสิทธิ์ในงาน Stock, Leave, Routine หรือโมดูลอื่น");
        expect(client.apiPatch).not.toHaveBeenCalled();
        fireEvent.click(within(dialog).getByRole("button", { name: "อนุญาตให้จัดการสิทธิ์" }));

        await waitFor(() => expect(client.apiPatch).toHaveBeenCalledWith(
            "/api/authorization/administration/users/7/system-role",
            { systemRole: "ADMIN" },
        ));
        await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
    });

    it("confirms demotion and says that business grants remain", async () => {
        render(<Panel user={{ ...userFixture, systemRole: "ADMIN" }} />);

        fireEvent.click(screen.getByRole("button", { name: "ยกเลิกการเข้าถึง" }));
        const dialog = await screen.findByRole("alertdialog", { name: "ยกเลิกการเข้าถึงการจัดการสิทธิ์หรือไม่?" });
        expect(dialog).toHaveTextContent("จะไม่ลบสมาชิกทีม หน้าที่ในทีม หรือสิทธิ์เฉพาะบุคคล");
        fireEvent.click(within(dialog).getByRole("button", { name: "ยกเลิกการเข้าถึง" }));

        await waitFor(() => expect(client.apiPatch).toHaveBeenCalledWith(
            "/api/authorization/administration/users/7/system-role",
            { systemRole: "USER" },
        ));
    });

    it.each([
        ["LAST_ELIGIBLE_ADMIN", "ไม่สามารถยกเลิกการเข้าถึงการจัดการสิทธิ์ของบัญชีสุดท้ายได้"],
        ["SELF_DEMOTION", "ยังยกเลิกการเข้าถึงของตนเองไม่ได้"],
    ])("shows the %s copy in the dialog and clears it next time", async (code, title) => {
        client.apiPatch.mockResolvedValue({
            success: false,
            code: "UNKNOWN_ERROR",
            error: "rejected",
            errorThai: "ถูกปฏิเสธ",
            status: 409,
            requestId: "req-409",
            details: { code },
        });
        render(<Panel user={{ ...userFixture, systemRole: "ADMIN" }} />);

        fireEvent.click(screen.getByRole("button", { name: "ยกเลิกการเข้าถึง" }));
        let dialog = await screen.findByRole("alertdialog");
        fireEvent.click(within(dialog).getByRole("button", { name: "ยกเลิกการเข้าถึง" }));
        expect(await within(dialog).findByText(title)).toBeInTheDocument();
        expect(within(dialog).getByText("Request ID: req-409")).toBeInTheDocument();

        fireEvent.click(within(dialog).getByRole("button", { name: "ยกเลิก" }));
        await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
        fireEvent.click(screen.getByRole("button", { name: "ยกเลิกการเข้าถึง" }));
        dialog = await screen.findByRole("alertdialog");
        expect(within(dialog).queryByText(title)).not.toBeInTheDocument();
    });
});
