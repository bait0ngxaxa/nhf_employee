import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/prisma", () => ({
    prisma: new Proxy({}, {
        get(_target, property): never {
            throw new Error(`Unexpected database access: ${String(property)}`);
        },
    }),
}));

import {
    authorizationAdministrationEffectiveAccessProvider,
} from "@/app/_lib/authorization/effective-access";

import {
    getAuthorizationAdministrationOverview,
    type AuthorizationAdministrationOverviewCapability,
} from "../../";
import { PermissionEditor } from "./components/PermissionEditor";
import { UnsavedChangesProvider } from "./components/UnsavedChanges";
import { getGrantableScopes } from "./permission-model";
import { getCapabilityPresentation } from "./permission-presentation";

let capabilities: readonly AuthorizationAdministrationOverviewCapability[];

beforeAll(async () => {
    const overview = await getAuthorizationAdministrationOverview(
        { userId: 41, systemRole: "ADMIN" },
        {
            repository: {
                listTeams: async () => [],
                findTeamById: async () => null,
                findUserById: async () => null,
                searchUsers: async () => [],
            },
            effectiveAccessProvider: authorizationAdministrationEffectiveAccessProvider,
        },
    );
    capabilities = overview.capabilities;
});

describe("Permission checklist wording", () => {
    it("has a grant label for every capability with grantable scopes, and only for those", () => {
        const grantable = capabilities
            .filter((capability) => getGrantableScopes(capability, "TEAM").length > 0)
            .map(({ key }) => key);
        const labelled = capabilities
            .filter(({ key }) => getCapabilityPresentation(key)?.grantLabel)
            .map(({ key }) => key);

        expect(grantable.length).toBeGreaterThan(0);
        expect([...labelled].sort()).toEqual([...grantable].sort());
    });

    it("does not reuse a grant label, because the checklist has no other identifier", () => {
        const labels = capabilities.flatMap(({ key }) => getCapabilityPresentation(key)?.grantLabel ?? []);

        expect(new Set(labels).size).toBe(labels.length);
    });

    it("renders every capability of the real overview exactly once", () => {
        render(
            <UnsavedChangesProvider>
                <PermissionEditor
                    audience="TEAM"
                    targetName="ทีมทดสอบ"
                    affected=""
                    capabilities={capabilities}
                    grants={[]}
                    inheritedGrants={[]}
                    onSave={async () => undefined}
                    onRefresh={async () => undefined}
                />
            </UnsavedChangesProvider>,
        );
        fireEvent.click(screen.getByRole("button", { name: /อย่างที่พนักงานทุกคนทำได้อยู่แล้ว/ }));

        for (const capability of capabilities) {
            const presentation = getCapabilityPresentation(capability.key);
            if (getGrantableScopes(capability, "TEAM").length > 0) {
                expect(screen.getAllByRole("checkbox", { name: presentation?.grantLabel })).toHaveLength(1);
            } else {
                expect(screen.getAllByText(presentation?.actionLabel ?? "")).toHaveLength(1);
            }
        }
    });
});
