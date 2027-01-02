import { useState, type ReactElement } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { allowDashboardNavigation } from "@/lib/ui/dashboard-navigation-guard";

import { AuthorizationAdministrationApiError } from "../api";
import type { InheritedGrant, PermissionAudience } from "../permission-model";
import { capabilityFixture, capabilityFixtures, grantFixture, invalidGrantFixture } from "../test-fixtures";
import type {
    AuthorizationAdministrationEffectiveAccessRowData,
    AuthorizationAdministrationGrantProjectionData,
    AuthorizationAdministrationOverviewData,
    AuthorizationCapabilityGrantChangesInput,
} from "../types";
import { PermissionEditor } from "./PermissionEditor";
import { UnsavedChangesProvider, useUnsavedChanges } from "./UnsavedChanges";

interface HarnessProps {
    readonly audience?: PermissionAudience;
    readonly grants?: readonly AuthorizationAdministrationGrantProjectionData[];
    readonly inheritedGrants?: readonly InheritedGrant[];
    readonly effectiveAccess?: readonly AuthorizationAdministrationEffectiveAccessRowData[];
    readonly capabilities?: AuthorizationAdministrationOverviewData["capabilities"];
    readonly onSave?: (changes: AuthorizationCapabilityGrantChangesInput) => Promise<unknown>;
    readonly onRefresh?: () => Promise<void>;
}

function LeaveButton({ onLeave }: { readonly onLeave: () => void }): ReactElement {
    const { requestLeave } = useUnsavedChanges();
    return <button type="button" onClick={() => requestLeave(onLeave)}>ไปที่อื่น</button>;
}

function Harness(props: HarnessProps): ReactElement {
    const [left, setLeft] = useState(false);
    return (
        <UnsavedChangesProvider>
            <LeaveButton onLeave={() => setLeft(true)} />
            {left ? <p>หน้าถัดไป</p> : (
                <PermissionEditor
                    audience="TEAM"
                    targetName="ทีมคลัง"
                    affected="มีผลกับ 1 คน: สมชาย"
                    capabilities={capabilityFixtures}
                    grants={[]}
                    inheritedGrants={[]}
                    onSave={async () => undefined}
                    onRefresh={async () => undefined}
                    {...props}
                />
            )}
        </UnsavedChangesProvider>
    );
}

const checkbox = (name: string): HTMLElement => screen.getByRole("checkbox", { name });
const openReview = async (): Promise<HTMLElement> => {
    fireEvent.click(screen.getByRole("button", { name: "ตรวจและบันทึก" }));
    return screen.findByRole("dialog");
};
const bar = (): HTMLElement | null =>
    screen.queryByRole("region", { name: "การเปลี่ยนแปลงที่ยังไม่บันทึก" });

beforeEach(() => {
    vi.clearAllMocks();
});

describe("PermissionEditor rows", () => {
    it("groups rows by domain, counts what the target has, and never offers a base capability", () => {
        render(<Harness grants={[grantFixture("stock.request.process")]} />);

        const stock = screen.getByRole("region", { name: "คลังวัสดุ" });
        expect(within(stock).getByText("1 จาก 3")).toBeInTheDocument();
        expect(within(stock).getAllByRole("checkbox").map((item) => item.getAttribute("aria-labelledby")
            ?.split(" ").map((id) => document.getElementById(id)?.textContent).join(" "))).toEqual([
            "ดูคำขอเบิกของทุกคน", "ดำเนินการคำขอเบิก", "จัดการวัสดุและยอดคงเหลือ",
        ]);
        expect(checkbox("ดำเนินการคำขอเบิก")).toBeChecked();
        expect(checkbox("ดำเนินการคำขอเบิก")).toHaveAccessibleDescription(/จ่ายวัสดุตามคำขอ/);

        expect(screen.queryByRole("checkbox", { name: /ดูข้อมูลพนักงาน/ })).not.toBeInTheDocument();
        const base = screen.getByRole("button", { name: /อีก 1 อย่างที่พนักงานทุกคนทำได้อยู่แล้ว/ });
        expect(base).toHaveAttribute("aria-expanded", "false");
        fireEvent.click(base);
        expect(base).toHaveAttribute("aria-expanded", "true");
        expect(screen.getByText("ดูข้อมูลพนักงาน")).toBeInTheDocument();
    });

    it("keeps a domain it does not know at the end instead of dropping it", () => {
        render(<Harness capabilities={[
            { ...capabilityFixture("department.read"), defaultScopes: [] },
            capabilityFixture("email.request.create"),
        ]} />);

        expect(screen.getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent))
            .toEqual(["คำร้องพนักงานใหม่", "หน่วยงาน"]);
    });

    it("shows an inherited permission as locked, with its source and no checkbox", () => {
        render(<Harness
            audience="USER"
            inheritedGrants={[{ capabilityKey: "stock.request.process", scope: "ALL", source: "ได้จากทีมคลัง" }]}
        />);

        expect(screen.getByText("ดำเนินการคำขอเบิก")).toBeInTheDocument();
        expect(screen.getByText("ได้จากทีมคลัง")).toBeInTheDocument();
        expect(screen.queryByRole("checkbox", { name: "ดำเนินการคำขอเบิก" })).not.toBeInTheDocument();
        expect(screen.getByRole("checkbox", { name: "เฉพาะที่มีอยู่ (1)" })).toBeInTheDocument();
    });

    it("lets a personal grant that is also inherited be removed, and says it remains", async () => {
        render(<Harness
            audience="USER"
            grants={[grantFixture("stock.request.process")]}
            inheritedGrants={[{ capabilityKey: "stock.request.process", scope: "ALL", source: "ได้จากทีมคลัง" }]}
        />);

        expect(screen.getByText("ได้จากทีมคลัง ด้วย")).toBeInTheDocument();
        expect(checkbox("ดำเนินการคำขอเบิก")).toHaveAccessibleDescription(/เฉพาะคนนี้/);
        fireEvent.click(checkbox("ดำเนินการคำขอเบิก"));
        expect(checkbox("ดำเนินการคำขอเบิก")).toHaveAccessibleDescription(/จะนำออก/);

        const removed = within(await openReview()).getByRole("region", { name: "นำออก" });
        expect(within(removed).getByText("ดำเนินการคำขอเบิก")).toBeInTheDocument();
        expect(within(removed).getByText("ยังใช้ได้อยู่ ได้จากทีมคลัง")).toBeInTheDocument();
    });

    it("filters by text and by what exists, but keeps a changed row visible", () => {
        render(<Harness grants={[grantFixture("employee.create")]} />);

        fireEvent.click(checkbox("ดำเนินการคำขอเบิก"));
        fireEvent.click(checkbox("ดำเนินการคำขอเบิก"));
        fireEvent.click(checkbox("เพิ่มพนักงาน"));
        fireEvent.click(checkbox("เฉพาะที่มีอยู่ (0)"));
        expect(checkbox("เพิ่มพนักงาน")).not.toBeChecked();
        expect(screen.queryByRole("checkbox", { name: "ดำเนินการคำขอเบิก" })).not.toBeInTheDocument();

        fireEvent.click(checkbox("เฉพาะที่มีอยู่ (0)"));
        fireEvent.change(screen.getByLabelText("ค้นหาสิทธิ์"), { target: { value: "ticket" } });
        expect(checkbox("ดู Ticket ของทุกคน")).toBeInTheDocument();
        expect(screen.queryByRole("checkbox", { name: "เพิ่มพนักงาน" })).not.toBeInTheDocument();
        fireEvent.change(screen.getByLabelText("ค้นหาสิทธิ์"), { target: { value: "ไม่มีคำนี้" } });
        expect(screen.getByText("ไม่พบสิทธิ์ที่ตรงกับคำค้น")).toBeInTheDocument();
        expect(bar()).toBeInTheDocument();
    });

    it("keeps a grant without effect visible and lets it be removed and restored", () => {
        render(<Harness grants={[grantFixture("employee.read")]} />);

        const section = screen.getByRole("region", { name: "สิทธิ์ที่ให้ไว้แต่ไม่มีผล" });
        const grant = within(section).getByRole("checkbox", { name: /ดูข้อมูลพนักงาน · ทั้งหมด/ });
        expect(grant).toBeChecked();
        fireEvent.click(grant);
        expect(bar()).toHaveTextContent("ยังไม่บันทึก: นำออก 1 รายการ");
        fireEvent.click(grant);
        expect(bar()).not.toBeInTheDocument();
    });

    it("shows an invalid stored grant in plain words with no control", () => {
        render(<Harness grants={[invalidGrantFixture]} />);

        const section = screen.getByRole("region", { name: "สิทธิ์ที่ต้องตรวจสอบ" });
        expect(section).toHaveTextContent("ข้อมูลสิทธิ์นี้ต้องตรวจสอบก่อนจึงจะนำออกได้");
        expect(within(section).queryByRole("checkbox")).not.toBeInTheDocument();
        for (const technical of ["old.capability", "LEGACY", "UNKNOWN_PERSISTED_CAPABILITY", invalidGrantFixture.validation.reason]) {
            expect(document.body).not.toHaveTextContent(technical);
        }
    });

    it("warns while an IT operator would be incomplete", () => {
        render(<Harness />);
        const warning = /จะรับงานและได้รับแจ้งเตือน ต้องมีครบ/;

        fireEvent.click(checkbox("รับงานและจัดการ Ticket"));
        expect(screen.getByText(warning)).toHaveAttribute("role", "status");
        fireEvent.click(checkbox("ดู Ticket ของทุกคน"));
        expect(screen.getByText(warning)).toBeInTheDocument();
        fireEvent.click(checkbox("ตอบ Ticket ของทุกคน"));
        expect(screen.queryByText(warning)).not.toBeInTheDocument();
    });
});

describe("PermissionEditor row details", () => {
    const effectiveAccess = [{
        capability: capabilityFixture("stock.request.read", ["OWN", "ALL"], ["OWN"]),
        context: { key: "dashboard", label: "Dashboard", channel: "DASHBOARD" },
        defaultAuthority: { scopes: ["OWN"] },
        additionalAuthority: {
            scopes: ["ALL"],
            grants: [{
                capability: "stock.request.read",
                scope: "ALL",
                source: { type: "TEAM", teamId: 1 },
                origin: { type: "TEAM", teamId: 1, team: { id: 1, key: "stock", name: "คลัง", isActive: true } },
            }],
        },
        effectiveAuthority: { state: "AVAILABLE", scopes: ["ALL"], redundant: false },
        limitations: [{ code: "stock.request.relationship", label: "raw limitation label" }],
    }, {
        capability: capabilityFixture("stock.request.read", ["OWN", "ALL"], ["OWN"]),
        context: { key: "liff.self-service", label: "LIFF · Self service", channel: "LIFF_SELF_SERVICE" },
        defaultAuthority: { scopes: [] },
        additionalAuthority: { scopes: [], grants: [] },
        effectiveAuthority: { state: "UNSUPPORTED", scopes: [], redundant: true },
        limitations: [],
    }] satisfies readonly AuthorizationAdministrationEffectiveAccessRowData[];

    it("shows contexts, scopes, sources and limitations without technical names", () => {
        render(<Harness audience="USER" effectiveAccess={effectiveAccess} />);

        const button = screen.getByRole("button", { name: "รายละเอียด ดูคำขอเบิกของทุกคน" });
        expect(button).toHaveAttribute("aria-expanded", "false");
        fireEvent.click(button);
        expect(button).toHaveAttribute("aria-expanded", "true");

        const panel = screen.getByRole("region", { name: "รายละเอียด ดูคำขอเบิกของทุกคน" });
        for (const text of [
            "ใช้งานได้", "ช่องทางนี้ไม่รองรับ", "การใช้งานผ่าน LINE", "สิทธิ์พื้นฐาน", "สิทธิ์ที่เพิ่มให้",
            "คำขอเบิกทั้งหมด", "สิทธิ์พื้นฐานของระบบ", "จากทีม คลัง", "คำขอเบิกยังขึ้นอยู่กับเจ้าของและสถานะ",
            "มีขอบเขตเดียวกันจากแหล่งอื่นอยู่แล้ว",
        ]) {
            expect(panel).toHaveTextContent(text);
        }
        for (const technical of ["LIFF · Self service", "raw limitation label", "stock.request", "OWN"]) {
            expect(panel).not.toHaveTextContent(technical);
        }
        fireEvent.click(button);
        expect(screen.queryByRole("region", { name: /รายละเอียด/ })).not.toBeInTheDocument();
    });

    it("also explains base capabilities, and only on the person view", () => {
        const { unmount } = render(<Harness audience="USER" effectiveAccess={effectiveAccess} />);
        fireEvent.click(screen.getByRole("button", { name: /อย่างที่พนักงานทุกคนทำได้อยู่แล้ว/ }));
        expect(screen.getByRole("button", { name: "รายละเอียด ดูข้อมูลพนักงาน" })).toBeInTheDocument();
        unmount();

        render(<Harness />);
        expect(screen.queryByRole("button", { name: /รายละเอียด/ })).not.toBeInTheDocument();
    });
});

describe("PermissionEditor saving", () => {
    it("reviews the staged changes and saves them in one call", async () => {
        const onSave = vi.fn(async () => undefined);
        const onRefresh = vi.fn(async () => undefined);
        render(<Harness grants={[grantFixture("stock.request.process")]} onSave={onSave} onRefresh={onRefresh} />);

        fireEvent.click(checkbox("ดูคำขอเบิกของทุกคน"));
        fireEvent.click(checkbox("เพิ่มพนักงาน"));
        fireEvent.click(checkbox("ดำเนินการคำขอเบิก"));
        expect(bar()).toHaveTextContent("ยังไม่บันทึก: เพิ่ม 2 · นำออก 1 รายการ");

        const dialog = await openReview();
        expect(within(dialog).getByRole("heading", { name: "เปลี่ยนสิทธิ์ของทีมคลัง" })).toBeInTheDocument();
        expect(dialog).toHaveTextContent("มีผลกับ 1 คน: สมชาย");
        expect(within(within(dialog).getByRole("region", { name: "เพิ่ม" })).getAllByRole("listitem")).toHaveLength(2);
        expect(within(dialog).getByRole("region", { name: "นำออก" })).toHaveTextContent("ดำเนินการคำขอเบิก");
        expect(within(dialog).queryByRole("region", { name: "เปลี่ยน" })).not.toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole("button", { name: "บันทึก 3 รายการ" }));

        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        expect(onSave).toHaveBeenCalledTimes(1);
        expect(onSave).toHaveBeenCalledWith({
            add: [
                { capabilityKey: "stock.request.read", scope: "ALL" },
                { capabilityKey: "employee.create", scope: "ALL" },
            ],
            remove: [{ capabilityKey: "stock.request.process", scope: "ALL" }],
        });
        expect(onRefresh).toHaveBeenCalledTimes(1);
        expect(toast.success).toHaveBeenCalledWith("บันทึกแล้ว 3 รายการ", undefined);
        expect(bar()).not.toBeInTheDocument();
        await waitFor(() => expect(screen.getByRole("heading", { name: "สิทธิ์ของทีมคลัง" })).toHaveFocus());
    });

    it("sends OWN when the narrower scope is chosen", async () => {
        const onSave = vi.fn(async () => undefined);
        render(<Harness onSave={onSave} />);

        expect(screen.queryByLabelText("ขอบเขตของ ดูคำร้อง")).not.toBeInTheDocument();
        fireEvent.click(checkbox("ดูคำร้อง"));
        expect(screen.getByLabelText("ขอบเขตของ ดูคำร้อง")).toHaveValue("ALL");
        fireEvent.change(screen.getByLabelText("ขอบเขตของ ดูคำร้อง"), { target: { value: "OWN" } });
        const dialog = await openReview();
        expect(dialog).toHaveTextContent("ดูคำร้อง (ของตัวเอง)");
        fireEvent.click(within(dialog).getByRole("button", { name: "บันทึก 1 รายการ" }));

        await waitFor(() => expect(onSave).toHaveBeenCalledWith({
            add: [{ capabilityKey: "email.request.read", scope: "OWN" }],
            remove: [],
        }));
    });

    it("counts a scope change as one change that sends one remove and one add", async () => {
        const onSave = vi.fn(async () => undefined);
        render(<Harness grants={[grantFixture("email.request.read")]} onSave={onSave} />);

        fireEvent.change(screen.getByLabelText("ขอบเขตของ ดูคำร้อง"), { target: { value: "OWN" } });
        expect(checkbox("ดูคำร้อง")).toHaveAccessibleDescription(/จะเปลี่ยน/);
        expect(bar()).toHaveTextContent("ยังไม่บันทึก: เปลี่ยน 1 รายการ");
        const dialog = await openReview();
        expect(within(dialog).getByRole("region", { name: "เปลี่ยน" }))
            .toHaveTextContent("ดูคำร้อง (จากของทุกคน เป็นของตัวเอง)");
        fireEvent.click(within(dialog).getByRole("button", { name: "บันทึก 1 รายการ" }));

        await waitFor(() => expect(onSave).toHaveBeenCalledWith({
            add: [{ capabilityKey: "email.request.read", scope: "OWN" }],
            remove: [{ capabilityKey: "email.request.read", scope: "ALL" }],
        }));
    });

    it("keeps the draft and shows the request ID after a failed save", async () => {
        const onRefresh = vi.fn(async () => undefined);
        const onSave = vi.fn(async () => {
            throw new AuthorizationAdministrationApiError({
                success: false,
                code: "UNKNOWN_ERROR",
                errorThai: "ชนกัน",
                error: "conflict",
                status: 409,
                requestId: "req-409",
                details: { code: "CONFLICT" },
            });
        });
        render(<Harness onSave={onSave} onRefresh={onRefresh} />);

        fireEvent.click(checkbox("เพิ่มพนักงาน"));
        const dialog = await openReview();
        fireEvent.click(within(dialog).getByRole("button", { name: "บันทึก 1 รายการ" }));

        expect(await within(dialog).findByText("Request ID: req-409")).toBeInTheDocument();
        expect(within(dialog).getByText("ข้อมูลชนกับการเปลี่ยนแปลงอื่น")).toBeInTheDocument();
        expect(onRefresh).toHaveBeenCalledTimes(1);
        fireEvent.click(within(dialog).getByRole("button", { name: "กลับไปแก้" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        expect(checkbox("เพิ่มพนักงาน")).toBeChecked();
        await waitFor(() => expect(screen.getByRole("button", { name: "ตรวจและบันทึก" })).toHaveFocus());

        const reopened = await openReview();
        expect(within(reopened).queryByText(/Request ID/)).not.toBeInTheDocument();
        expect(toast.success).not.toHaveBeenCalled();
    });

    it("cannot be closed or edited while saving", async () => {
        let finish: () => void = () => undefined;
        const onSave = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
        render(<Harness onSave={onSave} />);

        fireEvent.click(checkbox("เพิ่มพนักงาน"));
        const dialog = await openReview();
        fireEvent.click(within(dialog).getByRole("button", { name: "บันทึก 1 รายการ" }));
        fireEvent.keyDown(dialog, { key: "Escape" });

        expect(screen.getByRole("dialog")).toBeInTheDocument();
        expect(within(dialog).getByRole("button", { name: "กลับไปแก้" })).toBeDisabled();
        expect(screen.getByRole("checkbox", { name: "เพิ่มพนักงาน", hidden: true })).toBeDisabled();
        finish();
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("says that the save worked when only the refresh fails", async () => {
        render(<Harness onRefresh={async () => { throw new Error("offline"); }} />);

        fireEvent.click(checkbox("เพิ่มพนักงาน"));
        fireEvent.click(within(await openReview()).getByRole("button", { name: "บันทึก 1 รายการ" }));

        await waitFor(() => expect(toast.success).toHaveBeenCalledWith("บันทึกแล้ว 1 รายการ", {
            description: expect.stringContaining("โหลดข้อมูลล่าสุดไม่สำเร็จ"),
        }));
        expect(bar()).not.toBeInTheDocument();
    });

    it("drops an item that a refresh shows as already granted", () => {
        const { rerender } = render(<Harness />);
        fireEvent.click(checkbox("เพิ่มพนักงาน"));
        fireEvent.click(checkbox("ดำเนินการคำขอเบิก"));

        rerender(<Harness grants={[grantFixture("employee.create")]} />);

        expect(bar()).toHaveTextContent("ยังไม่บันทึก: เพิ่ม 1 รายการ");
    });

    it("clears the draft on request", () => {
        render(<Harness />);
        fireEvent.click(checkbox("เพิ่มพนักงาน"));
        fireEvent.click(screen.getByRole("button", { name: "ล้าง" }));

        expect(checkbox("เพิ่มพนักงาน")).not.toBeChecked();
        expect(bar()).not.toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "สิทธิ์ของทีมคลัง" })).toHaveFocus();
    });
});

describe("Leaving with unsaved changes", () => {
    const unload = (): boolean => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

    it("does not ask when there is nothing to lose", () => {
        render(<Harness />);
        fireEvent.click(checkbox("เพิ่มพนักงาน"));
        fireEvent.click(checkbox("เพิ่มพนักงาน"));

        expect(unload()).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: "ไปที่อื่น" }));
        expect(screen.getByText("หน้าถัดไป")).toBeInTheDocument();
    });

    it("asks first, keeps the draft on staying, and drops it on leaving", async () => {
        render(<Harness />);
        fireEvent.click(checkbox("เพิ่มพนักงาน"));
        expect(unload()).toBe(false);

        fireEvent.click(screen.getByRole("button", { name: "ไปที่อื่น" }));
        let dialog = await screen.findByRole("alertdialog", { name: "ทิ้งการเปลี่ยนแปลงที่ยังไม่บันทึก?" });
        fireEvent.click(within(dialog).getByRole("button", { name: "อยู่หน้านี้ต่อ" }));
        await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
        expect(checkbox("เพิ่มพนักงาน")).toBeChecked();

        fireEvent.click(screen.getByRole("button", { name: "ไปที่อื่น" }));
        dialog = await screen.findByRole("alertdialog");
        fireEvent.click(within(dialog).getByRole("button", { name: "ทิ้งและไปต่อ" }));
        await waitFor(() => expect(screen.getByText("หน้าถัดไป")).toBeInTheDocument());
        expect(unload()).toBe(true);
        expect(bar()).not.toBeInTheDocument();
    });
});

describe("Leaving through the menus of the Dashboard", () => {
    beforeEach(() => {
        vi.spyOn(window, "confirm").mockReturnValue(false);
        vi.spyOn(window, "alert").mockImplementation(() => undefined);
    });
    afterEach(() => vi.restoreAllMocks());

    it("asks while there is a draft and not after it is cleared", () => {
        render(<Harness />);
        expect(allowDashboardNavigation()).toBe(true);

        fireEvent.click(checkbox("เพิ่มพนักงาน"));
        expect(allowDashboardNavigation()).toBe(false);
        expect(window.confirm).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole("button", { name: "ล้าง" }));
        expect(allowDashboardNavigation()).toBe(true);
        expect(window.confirm).toHaveBeenCalledTimes(1);
    });

    it("refuses while saving, also once the refresh has emptied the draft, and not afterwards", async () => {
        let finishSave: () => void = () => undefined;
        let finishRefresh: () => void = () => undefined;
        const props = {
            onSave: () => new Promise<void>((resolve) => { finishSave = resolve; }),
            onRefresh: () => new Promise<void>((resolve) => { finishRefresh = resolve; }),
        };
        const { rerender } = render(<Harness {...props} />);
        fireEvent.click(checkbox("เพิ่มพนักงาน"));
        fireEvent.click(within(await openReview()).getByRole("button", { name: "บันทึก 1 รายการ" }));
        expect(allowDashboardNavigation()).toBe(false);

        await act(async () => finishSave());
        rerender(<Harness {...props} grants={[grantFixture("employee.create")]} />);
        expect(allowDashboardNavigation()).toBe(false);
        expect(window.alert).toHaveBeenCalledTimes(2);

        await act(async () => finishRefresh());
        expect(allowDashboardNavigation()).toBe(true);
        expect(window.confirm).not.toHaveBeenCalled();
    });

    it("keeps the draft guarded after a failed save", async () => {
        render(<Harness onSave={async () => { throw new Error("offline"); }} />);
        fireEvent.click(checkbox("เพิ่มพนักงาน"));
        const dialog = await openReview();
        fireEvent.click(within(dialog).getByRole("button", { name: "บันทึก 1 รายการ" }));
        await waitFor(() => expect(within(dialog).getByRole("button", { name: "กลับไปแก้" })).toBeEnabled());

        expect(allowDashboardNavigation()).toBe(false);
        expect(window.confirm).toHaveBeenCalledTimes(1);
        expect(window.alert).not.toHaveBeenCalled();
    });

    it("leaves a change inside the page to its own dialog", async () => {
        render(<Harness />);
        fireEvent.click(checkbox("เพิ่มพนักงาน"));
        fireEvent.click(screen.getByRole("button", { name: "ไปที่อื่น" }));
        fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "ทิ้งและไปต่อ" }));

        expect(await screen.findByText("หน้าถัดไป")).toBeInTheDocument();
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
        expect(window.confirm).not.toHaveBeenCalled();
        expect(allowDashboardNavigation()).toBe(true);
    });
});
