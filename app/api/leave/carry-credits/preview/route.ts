import type { NextResponse } from "next/server";

import { requireActiveWorkforceSession } from "@/lib/auth/workforce";
import { FEATURE_KEYS, isFeatureEnabled } from "@/lib/ssot/features";
import { forbidden, notFound } from "@/lib/ssot/http";
import {
    buildLeaveAuthorizationContext,
    handleLeaveCarryCreditPreview,
} from "@/modules/leave";

export async function GET(request: Request): Promise<NextResponse> {
    if (!isFeatureEnabled(FEATURE_KEYS.leave)) return notFound();
    const auth = await requireActiveWorkforceSession();
    if (!auth.ok) return auth.response.status === 401 ? forbidden() : auth.response;
    return handleLeaveCarryCreditPreview(
        request,
        buildLeaveAuthorizationContext(auth.user, auth.employeeId, "DASHBOARD"),
    );
}
