import { withTrustedMutation } from "@/lib/auth/csrf";
import { getRequestClientMetadata } from "@/lib/network/request-client-metadata";
import { after, NextResponse, type NextRequest } from "next/server";

import { requireActiveWorkforceSession } from "@/lib/auth/workforce";
import { WorkforceAuthorizationError } from "@/lib/auth/workforce-transaction";
import {
    buildLeaveAuthorizationContext,
    enforceLeaveJsonBodySize,
    readLeaveJsonBody,
    cancelLeaveRequest,
    confirmLeaveCancellation,
    LeaveCancellationError,
    LeaveCapabilityDeniedError,
    leaveCancelSchema,
    leaveCancellationDecisionSchema,
    rejectLeaveCancellation,
    toLeaveRequestDays,
} from "@/modules/leave";
import { processOutbox } from "@/lib/services/outbox/processor";
import { jsonError, notFound } from "@/lib/ssot/http";
import { FEATURE_KEYS, isFeatureEnabled } from "@/lib/ssot/features";
import { COMMON_API_MESSAGES } from "@/lib/ssot/messages";
import {
    enforceAuthenticatedMutationRateLimit,
    enforcePreAuthIpRateLimit,
} from "@/lib/security/mutation-rate-limit";

export const POST = withTrustedMutation(async (req: NextRequest): Promise<NextResponse> => {
    try {
        if (!isFeatureEnabled(FEATURE_KEYS.leave)) {
            return notFound();
        }

        const preAuthRateLimitResponse = enforcePreAuthIpRateLimit(req, "leave-cancel");
        if (preAuthRateLimitResponse) return preAuthRateLimitResponse;
        const bodySizeResponse = enforceLeaveJsonBodySize(req);
        if (bodySizeResponse) return bodySizeResponse;

        const auth = await requireActiveWorkforceSession({
            employeeProfileNotFoundResponse: () =>
                jsonError(COMMON_API_MESSAGES.employeeProfileNotFound, 404),
        });
        if (!auth.ok) return auth.response;

        const principalRateLimitResponse = enforceAuthenticatedMutationRateLimit(
            "leave-cancel",
            auth.user.id,
        );
        if (principalRateLimitResponse) return principalRateLimitResponse;

        const body = await readLeaveJsonBody(req);
        if (!body.ok) return body.response;
        const parsed = leaveCancelSchema.safeParse(body.body);
        if (!parsed.success) {
            return jsonError(COMMON_API_MESSAGES.invalidInput, 400, {
                details: parsed.error.flatten().fieldErrors,
            });
        }

        const result = await cancelLeaveRequest(
            {
                userId: auth.user.id,
                employeeId: auth.employeeId,
                userEmail: auth.user.email,
                authorization: buildLeaveAuthorizationContext(
                    auth.user,
                    auth.employeeId,
                    "DASHBOARD",
                ),
                requestMetadata: getRequestClientMetadata(req.headers),
            },
            parsed.data.leaveId,
            parsed.data.reason,
        );

        after(() => {
            processOutbox().catch((error: unknown) =>
                console.error("Failed to process leave cancellation outbox:", error),
            );
        });

        return NextResponse.json({
            success: true,
            data: toLeaveRequestDays(result.request),
        });
    } catch (error: unknown) {
        console.error("Cancel leave error:", error);
        if (error instanceof LeaveCancellationError) {
            return jsonError(error.message, error.statusCode);
        }
        if (error instanceof LeaveCapabilityDeniedError) {
            return jsonError("คุณไม่มีสิทธิ์ดำเนินการ", error.statusCode);
        }
        if (error instanceof WorkforceAuthorizationError) {
            return jsonError("คุณไม่มีสิทธิ์ดำเนินการ", 403);
        }
        return jsonError(COMMON_API_MESSAGES.internalServerError, 500);
    }
});

export const PUT = withTrustedMutation(async (req: NextRequest): Promise<NextResponse> => {
    try {
        if (!isFeatureEnabled(FEATURE_KEYS.leave)) {
            return notFound();
        }

        const preAuthRateLimitResponse = enforcePreAuthIpRateLimit(req, "leave-cancel");
        if (preAuthRateLimitResponse) return preAuthRateLimitResponse;
        const bodySizeResponse = enforceLeaveJsonBodySize(req);
        if (bodySizeResponse) return bodySizeResponse;

        const auth = await requireActiveWorkforceSession();
        if (!auth.ok) return auth.response;

        const principalRateLimitResponse = enforceAuthenticatedMutationRateLimit(
            "leave-cancel",
            auth.user.id,
        );
        if (principalRateLimitResponse) return principalRateLimitResponse;

        const body = await readLeaveJsonBody(req);
        if (!body.ok) return body.response;
        const parsed = leaveCancellationDecisionSchema.safeParse(body.body);
        if (!parsed.success) {
            return jsonError(COMMON_API_MESSAGES.invalidInput, 400, {
                details: parsed.error.flatten().fieldErrors,
            });
        }

        const actor = {
            userId: auth.user.id,
            employeeId: auth.employeeId,
            role: auth.user.role,
            name: auth.user.name,
            userEmail: auth.user.email,
            authorization: buildLeaveAuthorizationContext(
                auth.user,
                auth.employeeId,
                "DASHBOARD",
            ),
            requestMetadata: getRequestClientMetadata(req.headers),
        };
        const result = parsed.data.action === "REJECT"
            ? await rejectLeaveCancellation(actor, parsed.data.leaveId, parsed.data.reason)
            : await confirmLeaveCancellation(actor, parsed.data.leaveId, parsed.data.reason);

        after(() => {
            processOutbox().catch((error: unknown) =>
                console.error("Failed to process leave cancellation confirmation outbox:", error),
            );
        });

        return NextResponse.json({
            success: true,
            data: toLeaveRequestDays(result.request),
        });
    } catch (error: unknown) {
        console.error("Leave cancellation decision error:", error);
        if (error instanceof LeaveCancellationError) {
            return jsonError(error.message, error.statusCode);
        }
        if (error instanceof LeaveCapabilityDeniedError) {
            return jsonError("คุณไม่มีสิทธิ์ดำเนินการ", error.statusCode);
        }
        if (error instanceof WorkforceAuthorizationError) {
            return jsonError("คุณไม่มีสิทธิ์ดำเนินการ", 403);
        }
        return jsonError(COMMON_API_MESSAGES.operationFailed, 500);
    }
});
