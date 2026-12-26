import {
    CAPABILITY_REGISTRY,
    composeAuthorizationAuthority,
    projectAuthorizationAdministrationEffectiveAccess,
    type AuthorizationActor,
    type AuthorizationAdministrationEffectiveAccessInspection,
    type AuthorizationAdministrationEffectiveAccessLimitation,
    type AuthorizationAdministrationInspectionContext,
    type AuthorizationDecision,
} from "@/modules/authorization";

import {
    applyITChannelPolicy,
    defaultITScopes,
    IT_CAPABILITIES,
    type ITAuthorizationActor,
    type ITCapability,
} from "./authorization";

const DASHBOARD_CONTEXT: AuthorizationAdministrationInspectionContext = Object.freeze({
    key: "dashboard",
    label: "Dashboard",
    channel: "DASHBOARD",
});

const LIFF_CONTEXT: AuthorizationAdministrationInspectionContext = Object.freeze({
    key: "liff.self-service",
    label: "LIFF · Self service",
    channel: "LIFF_SELF_SERVICE",
});

const REQUESTER_LIMITATION: AuthorizationAdministrationEffectiveAccessLimitation = Object.freeze({
    code: "it.ticket.requester",
    label: "Ticket ยังขึ้นอยู่กับผู้แจ้ง",
});

const WORKFLOW_LIMITATION: AuthorizationAdministrationEffectiveAccessLimitation = Object.freeze({
    code: "it.ticket.workflow",
    label: "การทำงานกับ Ticket ยังขึ้นอยู่กับสถานะ",
});

const OPERATOR_LIMITATION: AuthorizationAdministrationEffectiveAccessLimitation = Object.freeze({
    code: "it.ticket.operator",
    label: "การรับงานต้องมีครบสามสิทธิ์",
});

const LIMITATIONS: Readonly<
    Record<ITCapability, readonly AuthorizationAdministrationEffectiveAccessLimitation[]>
> = Object.freeze({
    "it.ticket.read": Object.freeze([REQUESTER_LIMITATION]),
    "it.ticket.create": Object.freeze([REQUESTER_LIMITATION]),
    "it.ticket.comment": Object.freeze([REQUESTER_LIMITATION, WORKFLOW_LIMITATION]),
    "it.ticket.manage": Object.freeze([WORKFLOW_LIMITATION, OPERATOR_LIMITATION]),
    "it.analytics.read": Object.freeze([]),
});

function asITActor(actor: AuthorizationActor): ITAuthorizationActor {
    const channel = actor.channel;
    if (channel === "SYSTEM") {
        throw new Error("IT effective-access inspection does not support SYSTEM channel");
    }
    return Object.freeze({ ...actor, channel });
}

function getDecision(
    decisions: ReadonlyMap<string, AuthorizationDecision>,
    capability: ITCapability,
): AuthorizationDecision {
    const decision = decisions.get(capability);
    if (decision === undefined) {
        throw new Error(`Authorization resolver omitted IT capability: ${capability}`);
    }
    return decision;
}

function inspectITCapability(
    actor: ITAuthorizationActor,
    decisions: ReadonlyMap<string, AuthorizationDecision>,
    capability: ITCapability,
    context: AuthorizationAdministrationInspectionContext,
): AuthorizationAdministrationEffectiveAccessInspection {
    const authority = composeAuthorizationAuthority(
        actor,
        capability,
        defaultITScopes(actor, capability),
        getDecision(decisions, capability),
    );
    return projectAuthorizationAdministrationEffectiveAccess(
        capability,
        context,
        authority,
        LIMITATIONS[capability],
        authority.allowed
            ? applyITChannelPolicy(actor, capability, authority.scopes)
            : authority.scopes,
    );
}

export function inspectITEffectiveAccess(
    actor: AuthorizationActor,
    decisions: ReadonlyMap<string, AuthorizationDecision>,
): readonly AuthorizationAdministrationEffectiveAccessInspection[] {
    const itActor = asITActor(actor);
    const context = itActor.channel === "LIFF_SELF_SERVICE"
        ? LIFF_CONTEXT
        : DASHBOARD_CONTEXT;
    const capabilities = IT_CAPABILITIES.filter((capability) =>
        CAPABILITY_REGISTRY.get(capability)?.channels.includes(itActor.channel) === true,
    );

    return Object.freeze(capabilities.map((capability) =>
        inspectITCapability(itActor, decisions, capability, context),
    ));
}
