import { withTrustedMutation } from "@/lib/auth/csrf";
import { getRequestClientMetadata } from "@/lib/network/request-client-metadata";
import { after, NextResponse, type NextRequest } from "next/server";

import { requireLiffWorkforceSession } from "@/modules/line";
import { WorkforceAuthorizationError } from "@/lib/auth/workforce-transaction";
import {
    buildLeaveAuthorizationContext,
    enforceLeaveJsonBodySize,
    readLeaveJsonBody,
    decideLeaveRequest,
    LeaveApprovalError,
    LeaveCapabilityDeniedError,
    leaveActionSchema,
    toLiffLeaveMutationResponse,
} from "@/modules/leave";
import { processOutbox } from "@/lib/services/outbox/processor";
import {
    enforceAuthenticatedMutationRateLimit,
    enforcePreAuthIpRateLimit,
} from "@/lib/security/mutation-rate-limit";
import { FEATURE_KEYS, isFeatureEnabled } from "@/lib/ssot/features";
import { jsonError, notFound } from "@/lib/ssot/http";
import { COMMON_API_MESSAGES } from "@/lib/ssot/messages";

export const POST = withTrustedMutation(async (req: NextRequest): Promise<NextResponse> => {
    try {
        if (!isFeatureEnabled(FEATURE_KEYS.leave)) return notFound();
        const preAuthRateLimitResponse = enforcePreAuthIpRateLimit(
            req,
            "leave-decision",
        );
        if (preAuthRateLimitResponse) return preAuthRateLimitResponse;
        const bodySizeResponse = enforceLeaveJsonBodySize(req);
        if (bodySizeResponse) return bodySizeResponse;

        const auth = await requireLiffWorkforceSession();
        if (!auth.ok) return auth.response;
        const principalRateLimitResponse = enforceAuthenticatedMutationRateLimit(
            "leave-decision",
            auth.user.id,
        );
        if (principalRateLimitResponse) return principalRateLimitResponse;

        const body = await readLeaveJsonBody(req);
        if (!body.ok) return body.response;
        const parsed = leaveActionSchema.safeParse(body.body);
        if (!parsed.success) {
            return jsonError(COMMON_API_MESSAGES.invalidActionParameters, 400, {
                details: parsed.error.flatten().fieldErrors,
            });
        }
        const result = await decideLeaveRequest(
            {
                userId: auth.user.id,
                employeeId: auth.employeeId,
                userEmail: auth.user.email,
                name: auth.user.name,
                authorization: buildLeaveAuthorizationContext(
                    auth.user,
                    auth.employeeId,
                    "LIFF_SELF_SERVICE",
                ),
                requestMetadata: getRequestClientMetadata(req.headers),
            },
            parsed.data,
        );
        after(() => {
            processOutbox().catch((error: unknown) =>
                console.error("Process LIFF leave decision outbox failed", {
                    errorType: error instanceof Error ? error.name : "UnknownError",
                }),
            );
        });
        return NextResponse.json({
            success: true,
            data: toLiffLeaveMutationResponse(result),
        });
    } catch (error) {
        if (error instanceof LeaveApprovalError) {
            return jsonError(error.message, error.statusCode);
        }
        if (error instanceof LeaveCapabilityDeniedError) {
            return jsonError("คุณไม่มีสิทธิ์ดำเนินการ", error.statusCode);
        }
        if (error instanceof WorkforceAuthorizationError) {
            return jsonError("คุณไม่มีสิทธิ์ดำเนินการ", 403);
        }
        console.error("LIFF leave decision failed", {
            errorType: error instanceof Error ? error.name : "UnknownError",
        });
        return jsonError(COMMON_API_MESSAGES.failedToProcessLeaveApproval, 500);
    }
});
