import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import type { AuthorizationDecision, AuthorizationScope } from "@/modules/authorization";
import type * as AuthorizationModule from "@/modules/authorization";
import type * as FeaturesModule from "@/lib/ssot/features";
import type * as NextServerModule from "next/server";

const mocks = vi.hoisted(() => ({
    session: vi.fn(),
    resolve: vi.fn(),
    analytics: vi.fn(),
    exportMeta: vi.fn(),
    exportXlsx: vi.fn(),
    logDataExport: vi.fn(),
    featureEnabled: vi.fn(() => true),
}));

vi.mock("@/lib/auth/workforce", () => ({ requireActiveWorkforceSession: mocks.session }));
vi.mock("@/lib/ssot/features", async (importOriginal) => ({
    ...await importOriginal<typeof FeaturesModule>(),
    isFeatureEnabled: mocks.featureEnabled,
}));
vi.mock("@/modules/authorization", async (importOriginal) => {
    const actual = await importOriginal<typeof AuthorizationModule>();
    return {
        ...actual,
        authorization: { ...actual.authorization, resolve: mocks.resolve },
    };
});
vi.mock("@/modules/leave/infrastructure/reports/analytics-query", () => ({
    readLeaveAnalytics: mocks.analytics,
}));
vi.mock("@/modules/leave/infrastructure/reports/report-export", () => ({
    getLeaveReportExportMeta: mocks.exportMeta,
    createLeaveReportExportXlsxResponse: mocks.exportXlsx,
}));
vi.mock("@/lib/server/audit", () => ({ logDataExport: mocks.logDataExport }));
vi.mock("next/server", async (importOriginal) => ({
    ...await importOriginal<typeof NextServerModule>(),
    after: (callback: () => void | Promise<void>) => { void callback(); },
}));

import { GET } from "@/app/api/leave/reports/analytics/route";
import { GET as EXPORT } from "@/app/api/leave/reports/export/route";
import { LeaveReportEmployeeNotFoundError, LeaveReportRowLimitError } from "@/modules/leave/domain/report-errors";

function decision(
    allowed: boolean,
    scopes: readonly AuthorizationScope[] = [],
    reason?: AuthorizationDecision["reason"],
): AuthorizationDecision {
    return {
        capability: "leave.report.read",
        allowed,
        scopes,
        grants: allowed
            ? scopes.map((scope) => ({ capability: "leave.report.read", scope, source: { type: "USER", userId: 7 } as const }))
            : [],
        ...(reason ? { reason } : {}),
    };
}

const request = (query = ""): NextRequest =>
    new NextRequest(`http://localhost/api/leave/reports/analytics${query}`);

describe("GET /api/leave/reports/analytics", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.featureEnabled.mockReturnValue(true);
        mocks.session.mockResolvedValue({ ok: true, user: { id: 7, role: "USER" }, employeeId: 9 });
        // No grant: only the Leave domain default ASSIGNED applies.
        mocks.resolve.mockResolvedValue(decision(false, [], "NO_APPLICABLE_GRANT"));
        mocks.analytics.mockResolvedValue({ view: "assigned", kpis: { usedDays: 2 } });
    });

    it("returns 404 when the Leave feature is disabled, before any session work", async () => {
        mocks.featureEnabled.mockReturnValue(false);
        expect((await GET(request())).status).toBe(404);
        expect(mocks.session).not.toHaveBeenCalled();
    });

    it("requires an active workforce session before authorization or data access", async () => {
        mocks.session.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) });
        expect((await GET(request())).status).toBe(401);
        expect(mocks.resolve).not.toHaveBeenCalled();
        expect(mocks.analytics).not.toHaveBeenCalled();
    });

    it("defaults an ASSIGNED-only actor to the assigned view with a private no-store response", async () => {
        const response = await GET(request("?year=2031&fromMonth=2&toMonth=4"));

        expect(response.status).toBe(200);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");
        expect(mocks.resolve).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 7, employeeId: 9, channel: "DASHBOARD" }),
            "leave.report.read",
        );
        expect(mocks.analytics).toHaveBeenCalledWith(
            expect.objectContaining({ view: "assigned", year: 2031, fromMonth: 2, toMonth: 4, page: 1 }),
            9,
        );
    });

    it("rejects the organization view for an ASSIGNED-only actor instead of downgrading", async () => {
        const response = await GET(request("?view=organization"));

        expect(response.status).toBe(403);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");
        expect(mocks.analytics).not.toHaveBeenCalled();
    });

    it("defaults an ALL holder to the organization view and still allows the assigned view", async () => {
        mocks.resolve.mockResolvedValue(decision(true, ["ALL"]));

        expect((await GET(request())).status).toBe(200);
        expect(mocks.analytics).toHaveBeenLastCalledWith(expect.objectContaining({ view: "organization" }), 9);

        expect((await GET(request("?view=assigned"))).status).toBe(200);
        expect(mocks.analytics).toHaveBeenLastCalledWith(expect.objectContaining({ view: "assigned" }), 9);
    });

    it("denies the capability when the resolver reports an unsupported channel", async () => {
        mocks.resolve.mockResolvedValue(decision(false, [], "CHANNEL_NOT_SUPPORTED"));
        expect((await GET(request())).status).toBe(403);
        expect(mocks.analytics).not.toHaveBeenCalled();
    });

    it.each([
        ["?view=team", 400],
        ["?view=assigned&view=organization", 400],
        ["?fromMonth=12&toMonth=1", 400],
        ["?year=1999", 400],
        ["?leaveType=MATERNITY", 400],
        ["?departmentId=3", 400],
        ["?employeeIds=1,2", 400],
        ["?scope=ALL", 400],
        ["?page=0", 400],
    ])("rejects invalid filters %s with %s", async (query, status) => {
        const response = await GET(request(query));
        expect(response.status).toBe(status);
        expect(mocks.analytics).not.toHaveBeenCalled();
    });

    it("accepts a department filter only in the organization view", async () => {
        mocks.resolve.mockResolvedValue(decision(true, ["ALL"]));
        expect((await GET(request("?departmentId=3"))).status).toBe(200);
        expect(mocks.analytics).toHaveBeenCalledWith(expect.objectContaining({ departmentId: 3 }), 9);

        const assigned = await GET(request("?view=assigned&departmentId=3"));
        expect(assigned.status).toBe(400);
        expect((await assigned.json()).error).toContain("แผนก");
    });

    it("returns Thai filter refinement messages, never schema internals", async () => {
        const response = await GET(request("?fromMonth=9&toMonth=3"));
        expect((await response.json()).error).toBe("เดือนเริ่มต้นต้องไม่เกินเดือนสิ้นสุด");

        const typeError = await GET(request("?year=abc"));
        expect((await typeError.json()).error).toBe("ตัวกรองรายงานไม่ถูกต้อง กรุณาตรวจสอบปี ช่วงเดือน และแผนก");
    });

    it("maps the row cap to a 400 with counts and an out-of-view drill-down to 404", async () => {
        mocks.analytics.mockRejectedValueOnce(new LeaveReportRowLimitError(3001, 3000));
        const capped = await GET(request());
        expect(capped.status).toBe(400);
        expect(await capped.json()).toMatchObject({ maxRows: 3000, recordCount: 3001 });

        mocks.analytics.mockRejectedValueOnce(new LeaveReportEmployeeNotFoundError());
        expect((await GET(request("?employeeId=44"))).status).toBe(404);
    });

    it("sanitizes unexpected failures", async () => {
        const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
        mocks.analytics.mockRejectedValue(new Error("SELECT secret FROM leave_requests"));

        const response = await GET(request());

        expect(response.status).toBe(500);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");
        expect(await response.text()).not.toContain("leave_requests");
        spy.mockRestore();
    });
});

const exportRequest = (query = ""): NextRequest =>
    new NextRequest(`http://localhost/api/leave/reports/export${query}`);

const META = {
    view: "assigned",
    year: 2031,
    fromMonth: 1,
    toMonth: 12,
    requestCount: 5,
    employeeCount: 2,
    unassignedCount: null,
    maxRows: 3000,
    options: { years: [2031], departments: [] },
};

describe("GET /api/leave/reports/export", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.featureEnabled.mockReturnValue(true);
        mocks.session.mockResolvedValue({ ok: true, user: { id: 7, role: "USER", email: "approver@example.com" }, employeeId: 9 });
        mocks.resolve.mockResolvedValue({ ...decision(false, [], "NO_APPLICABLE_GRANT"), capability: "leave.report.export" });
        mocks.exportMeta.mockResolvedValue(META);
        mocks.exportXlsx.mockResolvedValue(new Response("xlsx", {
            status: 200,
            headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
        }));
    });

    it("returns 404 when the feature is disabled and 401 without a session", async () => {
        mocks.featureEnabled.mockReturnValue(false);
        expect((await EXPORT(exportRequest())).status).toBe(404);
        mocks.featureEnabled.mockReturnValue(true);
        mocks.session.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) });
        expect((await EXPORT(exportRequest())).status).toBe(401);
        expect(mocks.exportMeta).not.toHaveBeenCalled();
    });

    it("returns metadata for the server-resolved assigned view with no-store", async () => {
        const response = await EXPORT(exportRequest("?metaOnly=1&year=2031&fromMonth=3&toMonth=4"));

        expect(response.status).toBe(200);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");
        expect(mocks.resolve).toHaveBeenCalledWith(expect.objectContaining({ employeeId: 9 }), "leave.report.export");
        expect(mocks.exportMeta).toHaveBeenCalledWith({
            view: "assigned",
            actorEmployeeId: 9,
            filters: { view: "assigned", year: 2031, fromMonth: 3, toMonth: 4 },
        });
        expect(mocks.exportXlsx).not.toHaveBeenCalled();
    });

    it("rejects the organization export without an ALL grant", async () => {
        expect((await EXPORT(exportRequest("?view=organization&format=xlsx"))).status).toBe(403);
        expect(mocks.exportXlsx).not.toHaveBeenCalled();
    });

    it("downloads the workbook and audits view and filters only", async () => {
        mocks.resolve.mockResolvedValue({ ...decision(true, ["ALL"]), capability: "leave.report.export" });

        const response = await EXPORT(exportRequest("?format=xlsx&departmentId=3&leaveType=SICK"));

        expect(response.status).toBe(200);
        expect(mocks.exportXlsx).toHaveBeenCalledWith(expect.objectContaining({
            view: "organization",
            filters: expect.objectContaining({ departmentId: 3, leaveType: "SICK" }),
        }));
        await vi.waitFor(() => expect(mocks.logDataExport).toHaveBeenCalledTimes(1));
        const [entity, userId, email, payload] = mocks.logDataExport.mock.calls[0] ?? [];
        expect([entity, userId, email]).toEqual(["LeaveRequest", 7, "approver@example.com"]);
        expect(payload).toMatchObject({
            metadata: {
                recordCount: 5,
                employeeCount: 2,
                filters: { view: "organization", year: expect.any(Number), departmentId: 3, leaveType: "SICK", format: "xlsx" },
            },
        });
    });

    it("refuses an oversized export with counts and does not audit", async () => {
        mocks.exportMeta.mockResolvedValue({ ...META, requestCount: 3001 });

        const response = await EXPORT(exportRequest("?format=xlsx"));

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ maxRows: 3000, recordCount: 3001 });
        expect(mocks.exportXlsx).not.toHaveBeenCalled();
        expect(mocks.logDataExport).not.toHaveBeenCalled();
    });

    it.each(["?format=csv", "?metaOnly=true", "?scope=current-team", "?employeeId=4", "?fromMonth=7&toMonth=2"])(
        "rejects invalid export parameters %s",
        async (query) => {
            expect((await EXPORT(exportRequest(query))).status).toBe(400);
            expect(mocks.exportMeta).not.toHaveBeenCalled();
        },
    );

    it("sanitizes unexpected export failures", async () => {
        const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
        mocks.exportMeta.mockRejectedValue(new Error("Table leave_requests is locked"));

        const response = await EXPORT(exportRequest("?metaOnly=1"));

        expect(response.status).toBe(500);
        expect(await response.text()).not.toContain("leave_requests");
        spy.mockRestore();
    });
});
