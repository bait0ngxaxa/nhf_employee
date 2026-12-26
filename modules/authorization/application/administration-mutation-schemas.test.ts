import { describe, expect, it } from "vitest";

import {
    AUTHORIZATION_GRANT_CHANGES_MAX,
    authorizationCapabilityGrantChangesSchema,
} from "./administration-mutation-schemas";

const GRANT = { capabilityKey: "audit.read", scope: "ALL" };

function grants(count: number): readonly { capabilityKey: string; scope: string }[] {
    return Array.from({ length: count }, (_, index) => ({
        capabilityKey: `test.capability_${index}`,
        scope: "ALL",
    }));
}

function accepts(input: unknown): boolean {
    return authorizationCapabilityGrantChangesSchema.safeParse(input).success;
}

describe("Authorization grant batch schema", () => {
    it("accepts one change and the maximum across both lists", () => {
        const maximum = grants(AUTHORIZATION_GRANT_CHANGES_MAX);

        expect(AUTHORIZATION_GRANT_CHANGES_MAX).toBe(100);
        expect(accepts({ add: [GRANT], remove: [] })).toBe(true);
        expect(accepts({ add: maximum.slice(0, 40), remove: maximum.slice(40) })).toBe(true);
    });

    it("accepts two scopes of one capability", () => {
        expect(accepts({ add: [GRANT], remove: [{ ...GRANT, scope: "OWN" }] })).toBe(true);
    });

    it.each([
        ["an empty change", { add: [], remove: [] }],
        ["101 changes", { add: grants(101), remove: [] }],
        ["101 changes across both lists", { add: grants(101).slice(0, 50), remove: grants(101).slice(50) }],
        ["a duplicate in add", { add: [GRANT, GRANT], remove: [] }],
        ["a duplicate in remove", { add: [], remove: [GRANT, GRANT] }],
        ["the same pair in both lists", { add: [GRANT], remove: [GRANT] }],
        ["an unknown field", { add: [GRANT], remove: [], role: "ADMIN" }],
        ["an unknown grant field", { add: [{ ...GRANT, teamId: 1 }], remove: [] }],
        ["a missing remove array", { add: [GRANT] }],
        ["a missing add array", { remove: [GRANT] }],
    ])("rejects %s", (_label, input) => {
        expect(accepts(input)).toBe(false);
    });
});
