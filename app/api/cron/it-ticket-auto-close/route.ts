import { NextResponse } from "next/server";

import { verifySharedSecret } from "@/lib/security/shared-secret";
import { forbidden, jsonError, serverError } from "@/lib/ssot/http";
import { closeExpiredResolvedITTickets } from "@/modules/it";

const IT_TICKET_AUTO_CLOSE_SECRET_HEADER = "x-it-ticket-secret";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request): Promise<NextResponse> {
    const secretCheck = verifySharedSecret(request, {
        envName: "IT_TICKET_AUTO_CLOSE_CRON_SECRET",
        headerName: IT_TICKET_AUTO_CLOSE_SECRET_HEADER,
    });
    if (secretCheck.status === "not_configured") {
        return jsonError("ยังไม่ได้กำหนดค่าการปิด IT Ticket อัตโนมัติ", 503);
    }
    if (secretCheck.status === "invalid") {
        return forbidden();
    }

    try {
        const result = await closeExpiredResolvedITTickets();
        return NextResponse.json(
            { success: result.errors === 0, ...result },
            { status: result.errors === 0 ? 200 : 500 },
        );
    } catch {
        return serverError();
    }
}
