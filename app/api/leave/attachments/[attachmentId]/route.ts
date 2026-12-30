import { leaveAttachmentHeaders } from "@/modules/leave/infrastructure/attachments/headers";
import { NextResponse } from "next/server";

import { requireActiveWorkforceSession } from "@/lib/auth/workforce";
import {
    getAuthorizedLeaveAttachmentForViewer,
    leaveAttachmentIdParamSchema,
    readLeaveAttachment,
} from "@/modules/leave";
import { FEATURE_KEYS, isFeatureEnabled } from "@/lib/ssot/features";
import { notFound, serverError } from "@/lib/ssot/http";

interface AttachmentRouteContext {
    params: Promise<{ attachmentId: string }>;
}

function getErrorCode(error: unknown): string | undefined {
    if (
        typeof error !== "object"
        || error === null
        || !("code" in error)
        || typeof error.code !== "string"
    ) {
        return undefined;
    }

    return error.code;
}

function logReadError(error: unknown): void {
    console.error("อ่านไฟล์หลักฐานการลาไม่สำเร็จ", {
        errorType: error instanceof Error ? error.name : "UnknownError",
        errorCode: getErrorCode(error),
    });
}

export async function GET(
    _request: Request,
    { params }: AttachmentRouteContext,
): Promise<NextResponse> {
    if (!isFeatureEnabled(FEATURE_KEYS.leave)) {
        return notFound();
    }

    const auth = await requireActiveWorkforceSession();
    if (!auth.ok) {
        return auth.response;
    }

    const { attachmentId: rawAttachmentId } = await params;
    const parsedAttachmentId =
        leaveAttachmentIdParamSchema.safeParse(rawAttachmentId);
    if (!parsedAttachmentId.success) {
        return notFound();
    }

    try {
        const attachment = await getAuthorizedLeaveAttachmentForViewer(
            parsedAttachmentId.data,
            {
                employeeId: auth.employeeId,
            },
        );

        if (!attachment) {
            return notFound();
        }

        const headers = leaveAttachmentHeaders(attachment.contentType);
        if (!headers) {
            console.error("ชนิดไฟล์หลักฐานการลาในฐานข้อมูลไม่ถูกต้อง");
            return serverError();
        }

        try {
            const file = await readLeaveAttachment(attachment.storageKey);

            return new NextResponse(new Uint8Array(file), {
                status: 200,
                headers,
            });
        } catch (error) {
            if (getErrorCode(error) === "ENOENT") {
                return notFound();
            }

            logReadError(error);
            return serverError();
        }
    } catch (error) {
        logReadError(error);
        return serverError();
    }
}
