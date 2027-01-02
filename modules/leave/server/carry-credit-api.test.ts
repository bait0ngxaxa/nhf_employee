import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET, PATCH, POST } from "@/app/api/leave/carry-credits/route";
import { GET as PREVIEW } from "@/app/api/leave/carry-credits/preview/route";
import { trustedNextRequest } from "@/__tests__/helpers/trusted-mutation";
import { requireActiveWorkforceSession } from "@/lib/auth/workforce";
import { resetMutationRateLimit } from "@/lib/security/mutation-rate-limit";
import { LEAVE_CARRY_CREDIT_JSON_MAX_REQUEST_BYTES } from "@/lib/ssot/request-limits";
import type * as AuthorizationModule from "@/modules/leave/application/authorization";
import {
    assertLeaveCapability,
    LeaveCapabilityDeniedError,
} from "@/modules/leave/application/authorization";
import { grantLeaveCarryCredit } from "@/modules/leave/application/carry-credit/grant";
import { updateLeaveCarryCredit } from "@/modules/leave/application/carry-credit/update";
import {
    getLeaveCarryCreditOverview,
    previewLeaveCarryCredit,
} from "@/modules/leave/application/carry-credit/queries";
import { LeaveCarryCreditError } from "@/modules/leave/application/carry-credit/shared";

vi.mock("@/lib/auth/workforce", () => ({ requireActiveWorkforceSession: vi.fn() }));
vi.mock("@/modules/leave/application/authorization", async (original) => ({
    ...await original<typeof AuthorizationModule>(),
    assertLeaveCapability: vi.fn(),
}));
vi.mock("@/modules/leave/application/carry-credit/grant", () => ({ grantLeaveCarryCredit: vi.fn() }));
vi.mock("@/modules/leave/application/carry-credit/update", () => ({ updateLeaveCarryCredit: vi.fn() }));
vi.mock("@/modules/leave/application/carry-credit/queries", () => ({
    getLeaveCarryCreditOverview: vi.fn(),
    previewLeaveCarryCredit: vi.fn(),
}));

const URL_BASE = "http://localhost/api/leave/carry-credits";
const OUTDATED_PAGE = "หน้านี้เป็นรุ่นเก่า กรุณารีเฟรชหน้าแล้วลองใหม่";
const INVALID_BODY = "ข้อมูลที่ส่งมาไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่";
const validGrant = {
    employeeId: 42,
    leaveType: "VACATION",
    days: 5,
    reason: "ยืนยันจากสมุดลาเดิม",
};

function jsonRequest(method: "POST" | "PATCH", body: unknown): NextRequest {
    return trustedNextRequest(URL_BASE, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
    });
}

function allowCapability(): void {
    vi.mocked(assertLeaveCapability).mockResolvedValue({
        capability: "leave.carry_credit.manage",
        scopes: ["ALL"],
    } as never);
}

beforeEach(() => {
    vi.clearAllMocks();
    resetMutationRateLimit();
    vi.mocked(requireActiveWorkforceSession).mockResolvedValue({
        ok: true,
        user: { id: 10, role: "ADMIN", email: "hr@example.test", name: "HR" },
        employeeId: 1,
    } as never);
    allowCapability();
});

describe("POST /api/leave/carry-credits", () => {
    it("rejects a request without the CSRF contract before any work", async () => {
        const response = await POST(new NextRequest(URL_BASE, {
            method: "POST",
            body: JSON.stringify(validGrant),
        }));

        expect(response.status).toBe(403);
        expect(requireActiveWorkforceSession).not.toHaveBeenCalled();
        expect(grantLeaveCarryCredit).not.toHaveBeenCalled();
    });

    it("grants with the session actor and returns 201", async () => {
        vi.mocked(grantLeaveCarryCredit).mockResolvedValue({ changed: true } as never);

        const response = await POST(jsonRequest("POST", validGrant));

        expect(response.status).toBe(201);
        expect(grantLeaveCarryCredit).toHaveBeenCalledWith(
            {
                userEmail: "hr@example.test",
                requestMetadata: { ipAddress: null, userAgent: null },
                authorization: expect.objectContaining({
                    authorizationActor: expect.objectContaining({ userId: 10, employeeId: 1, channel: "DASHBOARD" }),
                }),
            },
            validGrant,
        );
    });

    it.each([
        ["a non half-day step", { ...validGrant, days: 1.3 }, "เพิ่มทีละครึ่งวัน"],
        ["more than the 14-day maximum", { ...validGrant, days: 14.5 }, "ไม่เกิน 14 วัน"],
        ["a removed referenceNo field (strict schema)", { ...validGrant, referenceNo: "HR-2027-001" }, OUTDATED_PAGE],
        ["a client-supplied year", { ...validGrant, year: 2020 }, OUTDATED_PAGE],
        ["an unknown field together with a wrong one", { ...validGrant, referenceNo: "HR-2027-001", days: 1.3 }, OUTDATED_PAGE],
        ["sick leave", { ...validGrant, leaveType: "SICK" }, "เฉพาะลาพักร้อน"],
        ["personal leave", { ...validGrant, leaveType: "PERSONAL" }, "เฉพาะลาพักร้อน"],
    ])("returns 400 for %s without calling the command", async (_label, body, message) => {
        const response = await POST(jsonRequest("POST", body));
        const payload = await response.json() as { error: string };

        expect(response.status).toBe(400);
        expect(payload.error).toContain(message);
        expect(grantLeaveCarryCredit).not.toHaveBeenCalled();
    });

    it.each([["null", null], ["a list", [validGrant]], ["text", "VACATION"], ["a number", 5]])(
        "returns 400 in Thai for a body that is %s",
        async (_label, body) => {
            for (const [method, handler] of [["POST", POST], ["PATCH", PATCH]] as const) {
                const response = await handler(jsonRequest(method, body));

                expect(response.status).toBe(400);
                expect(await response.json()).toMatchObject({ error: INVALID_BODY });
            }
            expect(grantLeaveCarryCredit).not.toHaveBeenCalled();
            expect(updateLeaveCarryCredit).not.toHaveBeenCalled();
        },
    );

    it("returns 403 with a Thai message when the capability is missing", async () => {
        vi.mocked(grantLeaveCarryCredit).mockRejectedValue(
            new LeaveCapabilityDeniedError("leave.carry_credit.manage", "NO_APPLICABLE_GRANT"),
        );

        const response = await POST(jsonRequest("POST", validGrant));

        expect(response.status).toBe(403);
        expect(await response.json()).toMatchObject({ error: "คุณไม่มีสิทธิ์จัดการยอดลาสะสมเดิม" });
    });

    it("returns the deterministic 409 for a duplicate grant", async () => {
        vi.mocked(grantLeaveCarryCredit).mockRejectedValue(
            new LeaveCarryCreditError("เคยเพิ่มยอดลาสะสมเดิมประเภทนี้ให้พนักงานคนนี้แล้ว", 409),
        );

        const response = await POST(jsonRequest("POST", validGrant));

        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({ error: "เคยเพิ่มยอดลาสะสมเดิมประเภทนี้ให้พนักงานคนนี้แล้ว" });
    });

    it("hides technical errors behind a safe Thai message", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
        vi.mocked(grantLeaveCarryCredit).mockRejectedValue(new Error("SQL syntax near leave_carry_credits"));

        const response = await POST(jsonRequest("POST", validGrant));
        const text = await response.text();

        expect(response.status).toBe(500);
        expect(text).toContain("บันทึกยอดลาสะสมเดิมไม่สำเร็จ");
        expect(text).not.toContain("SQL");
        consoleError.mockRestore();
    });

    it("rejects an oversized body with 413", async () => {
        const response = await POST(jsonRequest("POST", {
            ...validGrant,
            reason: "ก".repeat(LEAVE_CARRY_CREDIT_JSON_MAX_REQUEST_BYTES),
        }));

        expect(response.status).toBe(413);
        expect(grantLeaveCarryCredit).not.toHaveBeenCalled();
    });
});

describe("PATCH /api/leave/carry-credits", () => {
    const validUpdate = {
        carryCreditId: "credit-1",
        days: 4.5,
        reason: "ยืนยันจากสมุดลาเดิม",
        correctionReason: "บันทึกจำนวนวันผิด",
    };

    it("updates through the command and returns 200", async () => {
        vi.mocked(updateLeaveCarryCredit).mockResolvedValue({ changed: true } as never);

        const response = await PATCH(jsonRequest("PATCH", validUpdate));

        expect(response.status).toBe(200);
        expect(updateLeaveCarryCredit).toHaveBeenCalledWith(expect.anything(), validUpdate);
    });

    it.each([
        ["alone", {}],
        ["together with a wrong field", { correctionReason: "" }],
    ])("rejects an update that still sends the removed referenceNo field, %s", async (_label, wrong) => {
        const response = await PATCH(jsonRequest("PATCH", { ...validUpdate, ...wrong, referenceNo: "HR-2027-002" }));

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ error: OUTDATED_PAGE });
        expect(updateLeaveCarryCredit).not.toHaveBeenCalled();
    });

    it.each([["missing", undefined], ["empty", " "], ["too long", "x".repeat(65)], ["a number", 7]])(
        "answers in Thai when the credit id is %s",
        async (_label, carryCreditId) => {
            const response = await PATCH(jsonRequest("PATCH", { ...validUpdate, carryCreditId }));

            expect(response.status).toBe(400);
            expect(await response.json()).toMatchObject({
                error: "รายการยอดลาสะสมเดิมไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่",
            });
            expect(updateLeaveCarryCredit).not.toHaveBeenCalled();
        },
    );

    it("requires a correction reason", async () => {
        const response = await PATCH(jsonRequest("PATCH", { ...validUpdate, correctionReason: "" }));

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ error: "กรุณาระบุเหตุผลการแก้ไข 5–500 ตัวอักษร" });
        expect(updateLeaveCarryCredit).not.toHaveBeenCalled();
    });
});

describe("GET /api/leave/carry-credits and preview", () => {
    it("denies the overview without the capability", async () => {
        vi.mocked(assertLeaveCapability).mockRejectedValue(
            new LeaveCapabilityDeniedError("leave.carry_credit.manage", "NO_APPLICABLE_GRANT"),
        );

        const response = await GET();

        expect(response.status).toBe(403);
        expect(getLeaveCarryCreditOverview).not.toHaveBeenCalled();
    });

    it("returns the overview with the capability", async () => {
        vi.mocked(getLeaveCarryCreditOverview).mockResolvedValue({ year: 2027, employees: [], credits: [] });

        const response = await GET();

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ success: true, data: { year: 2027, employees: [], credits: [] } });
    });

    it("previews with the session employee as the self-grant reference", async () => {
        vi.mocked(previewLeaveCarryCredit).mockResolvedValue({ isSelfGrant: true } as never);

        const response = await PREVIEW(new Request(`${URL_BASE}/preview?employeeId=1&leaveType=VACATION&days=5`));

        expect(response.status).toBe(200);
        expect(previewLeaveCarryCredit).toHaveBeenCalledWith(1, { employeeId: 1, leaveType: "VACATION", days: 5 });
    });

    it.each(["5", "0.3"])("rejects a preview with an unknown field and days=%s as an outdated page", async (days) => {
        const response = await PREVIEW(
            new Request(`${URL_BASE}/preview?employeeId=1&leaveType=VACATION&days=${days}&year=2026`),
        );

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ error: OUTDATED_PAGE });
        expect(previewLeaveCarryCredit).not.toHaveBeenCalled();
    });

    it("rejects an invalid preview query with 400", async () => {
        const response = await PREVIEW(new Request(`${URL_BASE}/preview?employeeId=1&leaveType=VACATION&days=0.3`));

        expect(response.status).toBe(400);
        expect(previewLeaveCarryCredit).not.toHaveBeenCalled();
    });
});
