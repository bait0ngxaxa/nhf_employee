import { withTrustedMutation } from "@/lib/auth/csrf";
import { type NextRequest, NextResponse, after } from "next/server";

import { requireApiSession } from "@/lib/auth/api";
import { createAuditLog } from "@/lib/server/audit";
import { processOutbox } from "@/lib/services/outbox/processor";
import {
    buildEmailRequestCreationAuditEvent,
    assertEmailRequestCapability,
    buildEmailRequestAuthorizationContext,
    createEmailRequest,
    EmailRequestIdempotencyConflictError,
    EmailRequestCapabilityDeniedError,
    emailRequestFiltersSchema,
    emailRequestSchema,
    getEmailRequests,
    getEmailRequestPresentationCapabilities,
    toEmailRequestReadAuthorization,
    type EmailRequestFilters,
} from "@/modules/it";
import { forbidden, jsonError, operationFailed, unauthorized } from "@/lib/ssot/http";
import { COMMON_API_MESSAGES } from "@/lib/ssot/messages";
import { idempotencyKeySchema } from "@/lib/validations/idempotency";
import { readRouteJsonBody } from "@/lib/server/route-json-body";
import { DEFAULT_JSON_MUTATION_MAX_BYTES } from "@/lib/ssot/request-limits";
import {
    enforceAuthenticatedMutationRateLimit,
    enforcePreAuthIpRateLimit,
} from "@/lib/security/mutation-rate-limit";

export const POST = withTrustedMutation(async (req: NextRequest): Promise<NextResponse> => {
    try {
        const preAuthLimit = enforcePreAuthIpRateLimit(req, "email-request-create");
        if (preAuthLimit) return preAuthLimit;

        const auth = await requireApiSession({
            unauthorizedResponse: () => unauthorized({ success: false }),
            forbiddenResponse: () => forbidden({ success: false }),
        });
        if (!auth.ok) return auth.response;

        const principalLimit = enforceAuthenticatedMutationRateLimit(
            "email-request-create",
            auth.user.id,
        );
        if (principalLimit) return principalLimit;

        const createAuthorization = await assertEmailRequestCapability(
            buildEmailRequestAuthorizationContext(auth.user),
            "email.request.create",
        );
        if (!createAuthorization.scopes.includes("ALL")) {
            throw new EmailRequestCapabilityDeniedError(
                "email.request.create",
                createAuthorization.decision.reason ?? "NO_APPLICABLE_GRANT",
            );
        }

        const parsedIdempotencyKey = idempotencyKeySchema.safeParse(
            req.headers.get("Idempotency-Key"),
        );
        if (!parsedIdempotencyKey.success) {
            return jsonError("กรุณาระบุ Idempotency-Key ที่ถูกต้อง", 400);
        }

        const bodyResult = await readRouteJsonBody(req, {
            maxBytes: DEFAULT_JSON_MUTATION_MAX_BYTES,
            invalidJsonDetails: { success: false },
            tooLargeDetails: { success: false },
        });
        if (!bodyResult.ok) return bodyResult.response;
        const validation = emailRequestSchema.safeParse(bodyResult.body);

        if (!validation.success) {
            const errorMessages = validation.error.issues.map((issue) => issue.message).join(", ");
            return NextResponse.json(
                { success: false, error: errorMessages },
                { status: 400 },
            );
        }

        const result = await createEmailRequest(
            validation.data,
            auth.user,
            { idempotencyKey: parsedIdempotencyKey.data },
        );

        if (!result.success) {
            return NextResponse.json(
                { success: false, error: result.error },
                { status: result.status || 500 },
            );
        }

        if (!result.emailRequest) {
            throw new Error("Created email request data is missing");
        }

        if (!result.replayed) {
            await createAuditLog(buildEmailRequestCreationAuditEvent(
                validation.data,
                auth.user,
                result.emailRequest.id,
            ));

            after(async () => {
                processOutbox().catch((err) =>
                    console.error("Outbox processor failed:", err),
                );
            });
        }

        return NextResponse.json(
            {
                success: true,
                message: COMMON_API_MESSAGES.operationCompleted,
                data: {
                    id: result.emailRequest.id,
                    thaiName: result.emailRequest.thaiName,
                    englishName: result.emailRequest.englishName,
                    nickname: result.emailRequest.nickname,
                    position: result.emailRequest.position,
                    department: result.emailRequest.department,
                    needsDocumentSystem: result.emailRequest.needsDocumentSystem,
                    documentSystemDecision: result.emailRequest.documentSystemDecision,
                    sharedDriveDecision: result.emailRequest.sharedDriveDecision,
                    accessVersion: result.emailRequest.accessVersion,
                    sharedDriveAccess: result.emailRequest.sharedDriveAccess,
                    requestedAt: result.emailRequest.createdAt.toISOString(),
                },
            },
            { status: result.replayed ? 200 : 201 },
        );
    } catch (error) {
        if (error instanceof EmailRequestCapabilityDeniedError) {
            return forbidden({ success: false });
        }
        if (error instanceof EmailRequestIdempotencyConflictError) {
            return jsonError(error.message, 409, { success: false });
        }
        console.error("Error processing email request:", error);
        return operationFailed(500, { success: false });
    }
});

export async function GET(req: NextRequest): Promise<NextResponse> {
    try {
        const auth = await requireApiSession({
            unauthorizedResponse: () => unauthorized({ success: false }),
        });
        if (!auth.ok) return auth.response;

        const readAuthorization = toEmailRequestReadAuthorization(
            await assertEmailRequestCapability(
                buildEmailRequestAuthorizationContext(auth.user),
                "email.request.read",
            ),
        );

        const { searchParams } = new URL(req.url);
        const parsedFilters = emailRequestFiltersSchema.safeParse({
            page: searchParams.get("page") ?? "1",
            limit: searchParams.get("limit") ?? "10",
        });
        if (!parsedFilters.success) {
            return operationFailed(400, {
                success: false,
                details: parsedFilters.error.flatten().fieldErrors,
            });
        }
        const filters: EmailRequestFilters = parsedFilters.data;

        const result = await getEmailRequests(
            filters,
            readAuthorization,
        );

        const capabilities = await getEmailRequestPresentationCapabilities(buildEmailRequestAuthorizationContext(auth.user));
        return NextResponse.json({
            success: true,
            ...result,
            capabilities,
            emailRequests: result.emailRequests.map((row) => ({
                ...row,
                canUpdateAccessRequirements: capabilities.canUpdateAllRequests
                    || (capabilities.canUpdateOwnRequests && row.requestedBy === auth.user.id),
            })),
        });
    } catch (error) {
        if (error instanceof EmailRequestCapabilityDeniedError) {
            return forbidden({ success: false });
        }
        console.error("Error fetching email requests:", error);
        return operationFailed(500, { success: false });
    }
}
