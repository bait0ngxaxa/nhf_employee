import { describe, expect, it } from "vitest";

import type { AuthorizationActor } from "@/modules/authorization";

import { inspectITEffectiveAccess } from "./effective-access";

const ACTOR: AuthorizationActor = {
    userId: 7,
    employeeId: 1007,
    systemRole: "USER",
    channel: "DASHBOARD",
};

describe("IT effective-access inspection", () => {
    it("rejects the SYSTEM channel", () => {
        expect(() => inspectITEffectiveAccess({ ...ACTOR, channel: "SYSTEM" }, new Map()))
            .toThrow("does not support SYSTEM channel");
    });

    it("fails loudly when the resolver omitted a capability", () => {
        expect(() => inspectITEffectiveAccess(ACTOR, new Map()))
            .toThrow("Authorization resolver omitted IT capability: it.ticket.read");
    });
});
