import { withTrustedMutation } from "@/lib/auth/csrf";
import type { NextRequest, NextResponse } from "next/server";

import { triageITTicket, triageITTicketBodySchema } from "@/modules/it";

import { patchITOperatorTicket } from "../../../_lib/mutation";

interface OperatorTicketRouteContext {
    readonly params: Promise<{ readonly ticketId: string }>;
}

export const PATCH = withTrustedMutation(async (
    request: NextRequest,
    routeContext: OperatorTicketRouteContext,
): Promise<NextResponse> => {
    const { ticketId } = await routeContext.params;
    return patchITOperatorTicket(request, ticketId, triageITTicketBodySchema, triageITTicket);
});
