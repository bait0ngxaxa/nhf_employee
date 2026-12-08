import { after, type NextRequest } from "next/server";

import { requireActiveWorkforceSession } from "@/lib/auth/workforce";
import { logDataExport } from "@/lib/server/audit";
import { FEATURE_KEYS, isFeatureEnabled } from "@/lib/ssot/features";
import { notFound } from "@/lib/ssot/http";
import {
    buildLeaveAuthorizationContext,
    handleLeaveReportExport,
} from "@/modules/leave";

export async function GET(request: NextRequest): Promise<Response> {
    if (!isFeatureEnabled(FEATURE_KEYS.leave)) return notFound();
    const auth = await requireActiveWorkforceSession();
    if (!auth.ok) return auth.response;

    const userId = auth.user.id;
    const userEmail = auth.user.email;
    return handleLeaveReportExport(
        request.nextUrl.searchParams,
        buildLeaveAuthorizationContext(auth.user, auth.employeeId, "DASHBOARD"),
        (event) => {
            after(async () => {
                try {
                    await logDataExport("LeaveRequest", userId, userEmail, {
                        metadata: {
                            entityType: "LeaveRequest",
                            recordCount: event.recordCount,
                            employeeCount: event.employeeCount,
                            filters: { ...event.filters, view: event.view, format: "xlsx" },
                            exportedAt: new Date().toISOString(),
                        },
                    });
                } catch (error) {
                    console.error("Failed to log leave export audit:", error);
                }
            });
        },
    );
}
