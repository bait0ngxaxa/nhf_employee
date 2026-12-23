import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const closeExpiredMock = vi.hoisted(() => vi.fn());

vi.mock("@/modules/it", () => ({ closeExpiredResolvedITTickets: closeExpiredMock }));

import { POST } from "@/app/api/cron/it-ticket-auto-close/route";

const SECRET = "expected-secret-0123456789abcdef0123";
const RESULT = { considered: 3, closed: 2, skipped: 1, errors: 0 };

function buildRequest(secret?: string): NextRequest {
    return new NextRequest("http://localhost/api/cron/it-ticket-auto-close", {
        method: "POST",
        headers: secret ? { "x-it-ticket-secret": secret } : undefined,
    });
}

describe("IT Ticket automatic closure cron route", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv("IT_TICKET_AUTO_CLOSE_CRON_SECRET", SECRET);
        closeExpiredMock.mockResolvedValue(RESULT);
    });
    afterEach(() => vi.unstubAllEnvs());

    it.each(["", "too-short"])("returns 503 when the secret is not configured (%j)", async (secret) => {
        vi.stubEnv("IT_TICKET_AUTO_CLOSE_CRON_SECRET", secret);
        expect((await POST(buildRequest(SECRET))).status).toBe(503);
        expect(closeExpiredMock).not.toHaveBeenCalled();
    });

    it.each([undefined, "wrong-secret"])("returns 403 for the secret %j", async (secret) => {
        expect((await POST(buildRequest(secret))).status).toBe(403);
        expect(closeExpiredMock).not.toHaveBeenCalled();
    });

    it("runs once and returns the counters", async () => {
        const response = await POST(buildRequest(SECRET));
        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toEqual({ success: true, ...RESULT });
        expect(closeExpiredMock).toHaveBeenCalledExactlyOnceWith();
    });

    it("returns 500 with the counters when some Tickets failed", async () => {
        closeExpiredMock.mockResolvedValue({ ...RESULT, errors: 1 });
        const response = await POST(buildRequest(SECRET));
        expect(response.status).toBe(500);
        await expect(response.json()).resolves.toEqual({ success: false, ...RESULT, errors: 1 });
    });

    it("hides the reason when the whole run fails", async () => {
        closeExpiredMock.mockRejectedValue(new Error("SELECT it_tickets failed"));
        const response = await POST(buildRequest(SECRET));
        expect(response.status).toBe(500);
        expect(await response.text()).not.toContain("it_tickets");
    });
});
