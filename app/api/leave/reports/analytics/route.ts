import type { NextRequest } from "next/server";

import { requireActiveWorkforceSession } from "@/lib/auth/workforce";
import { FEATURE_KEYS, isFeatureEnabled } from "@/lib/ssot/features";
import { notFound } from "@/lib/ssot/http";
import {
    buildLeaveAuthorizationContext,
    handleLeaveReportAnalytics,
} from "@/modules/leave";

export async function GET(request: NextRequest): Promise<Response> {
    if (!isFeatureEnabled(FEATURE_KEYS.leave)) return notFound();
    const auth = await requireActiveWorkforceSession();
    if (!auth.ok) return auth.response;
    return handleLeaveReportAnalytics(
        request.nextUrl.searchParams,
        buildLeaveAuthorizationContext(auth.user, auth.employeeId, "DASHBOARD"),
    );
}
