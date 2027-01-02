import { NextResponse } from "next/server";

import { WorkforceAuthorizationError } from "@/lib/auth/workforce-transaction";
import { readRouteJsonBody } from "@/lib/server/route-json-body";
import { jsonError } from "@/lib/ssot/http";
import { LEAVE_CARRY_CREDIT_JSON_MAX_REQUEST_BYTES } from "@/lib/ssot/request-limits";
import {
    assertLeaveCapability,
    assertLeaveCapabilityScope,
    LeaveCapabilityDeniedError,
    type LeaveAuthorizationContext,
} from "../application/authorization";
import { grantLeaveCarryCredit } from "../application/carry-credit/grant";
import {
    getLeaveCarryCreditOverview,
    previewLeaveCarryCredit,
} from "../application/carry-credit/queries";
import {
    LEAVE_CARRY_CREDIT_CAPABILITY,
    LEAVE_CARRY_CREDIT_ERROR_MESSAGES,
    LeaveCarryCreditError,
    type LeaveCarryCreditActor,
} from "../application/carry-credit/shared";
import { updateLeaveCarryCredit } from "../application/carry-credit/update";
import {
    leaveCarryCreditGrantSchema,
    leaveCarryCreditPreviewQuerySchema,
    leaveCarryCreditUpdateSchema,
} from "../schemas/carry-credit";

/**
 * An unknown field comes from a page of an older release, where a wrong or missing
 * field is often only the result of that, so it is answered first.
 */
function toIssueMessage(issues: readonly { code?: string; message: string }[]): string {
    const issue = issues.find(({ code }) => code === "unrecognized_keys") ?? issues[0];
    return issue?.message ?? LEAVE_CARRY_CREDIT_ERROR_MESSAGES.failed;
}

function toCarryCreditErrorResponse(
    error: unknown,
    operation: string,
    fallbackMessage: string,
): NextResponse {
    if (error instanceof LeaveCarryCreditError) {
        return jsonError(error.message, error.statusCode);
    }
    if (
        error instanceof LeaveCapabilityDeniedError
        || error instanceof WorkforceAuthorizationError
    ) {
        return jsonError(LEAVE_CARRY_CREDIT_ERROR_MESSAGES.forbidden, 403);
    }
    console.error("Leave carry credit request failed", {
        operation,
        errorType: error instanceof Error ? error.name : "UnknownError",
        errorMessage: error instanceof Error ? error.message : undefined,
    });
    return jsonError(fallbackMessage, 500);
}

async function assertCarryCreditReader(
    context: LeaveAuthorizationContext,
): Promise<void> {
    assertLeaveCapabilityScope(
        await assertLeaveCapability(context, LEAVE_CARRY_CREDIT_CAPABILITY),
        "ALL",
    );
}

export async function handleLeaveCarryCreditOverview(
    context: LeaveAuthorizationContext,
): Promise<NextResponse> {
    try {
        await assertCarryCreditReader(context);
        return NextResponse.json({ success: true, data: await getLeaveCarryCreditOverview() });
    } catch (error) {
        return toCarryCreditErrorResponse(error, "overview", LEAVE_CARRY_CREDIT_ERROR_MESSAGES.loadFailed);
    }
}

export async function handleLeaveCarryCreditPreview(
    request: Request,
    context: LeaveAuthorizationContext,
): Promise<NextResponse> {
    try {
        await assertCarryCreditReader(context);
        const searchParams = new URL(request.url).searchParams;
        const parsed = leaveCarryCreditPreviewQuerySchema.safeParse(
            Object.fromEntries(searchParams.entries()),
        );
        if (!parsed.success) {
            return jsonError(toIssueMessage(parsed.error.issues), 400);
        }
        const preview = await previewLeaveCarryCredit(
            context.authorizationActor.employeeId,
            parsed.data,
        );
        return NextResponse.json({ success: true, data: preview });
    } catch (error) {
        return toCarryCreditErrorResponse(error, "preview", LEAVE_CARRY_CREDIT_ERROR_MESSAGES.loadFailed);
    }
}

export async function handleLeaveCarryCreditGrant(
    request: Request,
    actor: LeaveCarryCreditActor,
): Promise<NextResponse> {
    try {
        const body = await readRouteJsonBody(request, {
            maxBytes: LEAVE_CARRY_CREDIT_JSON_MAX_REQUEST_BYTES,
        });
        if (!body.ok) return body.response;
        const parsed = leaveCarryCreditGrantSchema.safeParse(body.body);
        if (!parsed.success) {
            return jsonError(toIssueMessage(parsed.error.issues), 400);
        }
        const result = await grantLeaveCarryCredit(actor, parsed.data);
        return NextResponse.json({ success: true, data: result }, { status: 201 });
    } catch (error) {
        return toCarryCreditErrorResponse(error, "grant", LEAVE_CARRY_CREDIT_ERROR_MESSAGES.failed);
    }
}

export async function handleLeaveCarryCreditUpdate(
    request: Request,
    actor: LeaveCarryCreditActor,
): Promise<NextResponse> {
    try {
        const body = await readRouteJsonBody(request, {
            maxBytes: LEAVE_CARRY_CREDIT_JSON_MAX_REQUEST_BYTES,
        });
        if (!body.ok) return body.response;
        const parsed = leaveCarryCreditUpdateSchema.safeParse(body.body);
        if (!parsed.success) {
            return jsonError(toIssueMessage(parsed.error.issues), 400);
        }
        const result = await updateLeaveCarryCredit(actor, parsed.data);
        return NextResponse.json({ success: true, data: result });
    } catch (error) {
        return toCarryCreditErrorResponse(error, "update", LEAVE_CARRY_CREDIT_ERROR_MESSAGES.failed);
    }
}
