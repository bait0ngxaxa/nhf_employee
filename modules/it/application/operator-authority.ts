import type { Prisma } from "@prisma/client";

import {
    ITCapabilityDeniedError,
    resolveITCapabilityInTransaction,
    type ITAuthorizationContext,
    type ITCapability,
} from "./authorization";

/** Requires one exact scope of a capability, resolved again inside the transaction. */
export async function assertITCapabilityScope(
    tx: Prisma.TransactionClient,
    context: ITAuthorizationContext,
    capability: ITCapability,
    scope: "OWN" | "ALL",
): Promise<void> {
    const authorization = await resolveITCapabilityInTransaction(context, capability, tx);
    if (!authorization.scopes.includes(scope)) {
        throw new ITCapabilityDeniedError(
            capability,
            authorization.decision.reason ?? "NO_APPLICABLE_GRANT",
        );
    }
}

/** An operator message needs read ALL and comment ALL; manage ALL implies neither. */
export async function assertITOperatorCommentAuthority(
    tx: Prisma.TransactionClient,
    context: ITAuthorizationContext,
): Promise<void> {
    await assertITCapabilityScope(tx, context, "it.ticket.read", "ALL");
    await assertITCapabilityScope(tx, context, "it.ticket.comment", "ALL");
}
