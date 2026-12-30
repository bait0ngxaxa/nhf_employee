import { withTrustedMutation } from "@/lib/auth/csrf";
import { getRequestClientMetadata } from "@/lib/network/request-client-metadata";
import { after, type NextRequest, type NextResponse } from "next/server";

import { requireLiffWorkforceSession } from "@/modules/line";
import {
    assertLeaveRequestBodySize,
    buildLeaveAuthorizationContext,
    createLeaveRequestErrorResponse,
    handleLeaveRequestSubmission,
    toLiffLeaveMutationResponse,
} from "@/modules/leave";
import { processOutbox } from "@/lib/services/outbox/processor";
import {
    enforceAuthenticatedMutationRateLimit,
    enforcePreAuthIpRateLimit,
} from "@/lib/security/mutation-rate-limit";
import { API_ROUTES } from "@/lib/ssot/routes";
import { FEATURE_KEYS, isFeatureEnabled } from "@/lib/ssot/features";
import { notFound } from "@/lib/ssot/http";

function scheduleLeaveOutbox(): void {
    after(() => {
        processOutbox().catch((error: unknown) =>
            console.error("ประมวลผล outbox หลังสร้างคำขอลาไม่สำเร็จ", {
                errorType: error instanceof Error ? error.name : "UnknownError",
            }),
        );
    });
}

export const POST = withTrustedMutation(async (request: NextRequest): Promise<NextResponse> => {
    if (!isFeatureEnabled(FEATURE_KEYS.leave)) return notFound();

    const preAuthRateLimitResponse = enforcePreAuthIpRateLimit(
        request,
        "leave-request-create",
    );
    if (preAuthRateLimitResponse) return preAuthRateLimitResponse;
    try {
        assertLeaveRequestBodySize(request);
    } catch (error) {
        return createLeaveRequestErrorResponse(error);
    }

    const auth = await requireLiffWorkforceSession();
    if (!auth.ok) return auth.response;
    const principalRateLimitResponse = enforceAuthenticatedMutationRateLimit(
        "leave-request-create",
        auth.user.id,
    );
    if (principalRateLimitResponse) return principalRateLimitResponse;

    return handleLeaveRequestSubmission(
        request,
        {
            userId: auth.user.id,
            employeeId: auth.employeeId,
            userEmail: auth.user.email,
            authorization: buildLeaveAuthorizationContext(
                auth.user,
                auth.employeeId,
                "LIFF_SELF_SERVICE",
            ),
            requestMetadata: getRequestClientMetadata(request.headers),
        },
        API_ROUTES.line.leaveAttachmentById,
        toLiffLeaveMutationResponse,
        scheduleLeaveOutbox,
    );
});
