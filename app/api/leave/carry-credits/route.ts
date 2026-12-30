import type { NextRequest, NextResponse } from "next/server";

import { withTrustedMutation } from "@/lib/auth/csrf";
import { getRequestClientMetadata } from "@/lib/network/request-client-metadata";
import { requireActiveWorkforceSession } from "@/lib/auth/workforce";
import {
    enforceAuthenticatedMutationRateLimit,
    enforcePreAuthIpRateLimit,
} from "@/lib/security/mutation-rate-limit";
import { FEATURE_KEYS, isFeatureEnabled } from "@/lib/ssot/features";
import { forbidden, notFound } from "@/lib/ssot/http";
import {
    buildLeaveAuthorizationContext,
    handleLeaveCarryCreditGrant,
    handleLeaveCarryCreditOverview,
    handleLeaveCarryCreditUpdate,
} from "@/modules/leave";

export async function GET(): Promise<NextResponse> {
    if (!isFeatureEnabled(FEATURE_KEYS.leave)) return notFound();
    const auth = await requireActiveWorkforceSession();
    if (!auth.ok) return auth.response.status === 401 ? forbidden() : auth.response;
    return handleLeaveCarryCreditOverview(
        buildLeaveAuthorizationContext(auth.user, auth.employeeId, "DASHBOARD"),
    );
}

type CarryCreditMutationHandler = typeof handleLeaveCarryCreditGrant;

async function runCarryCreditMutation(
    request: NextRequest,
    handler: CarryCreditMutationHandler,
): Promise<NextResponse> {
    if (!isFeatureEnabled(FEATURE_KEYS.leave)) return notFound();
    const preAuth = enforcePreAuthIpRateLimit(request, "leave-carry-credit");
    if (preAuth) return preAuth;
    const auth = await requireActiveWorkforceSession();
    if (!auth.ok) return auth.response;
    const rateLimit = enforceAuthenticatedMutationRateLimit("leave-carry-credit", auth.user.id);
    if (rateLimit) return rateLimit;
    return handler(request, {
        userEmail: auth.user.email,
        authorization: buildLeaveAuthorizationContext(auth.user, auth.employeeId, "DASHBOARD"),
        requestMetadata: getRequestClientMetadata(request.headers),
    });
}

export const POST = withTrustedMutation(
    (request: NextRequest): Promise<NextResponse> =>
        runCarryCreditMutation(request, handleLeaveCarryCreditGrant),
);

export const PATCH = withTrustedMutation(
    (request: NextRequest): Promise<NextResponse> =>
        runCarryCreditMutation(request, handleLeaveCarryCreditUpdate),
);
